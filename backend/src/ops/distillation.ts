/**
 * 07 §7.9 distillation path + 07 §7.10 quality gates: collection filtering,
 * conversation-level holdout, diversity/schema gates, shadow evaluation and
 * the promotion gate for `dialogue-distilled-4b`. Distillation is optional
 * for v1 and registered via capability slots only — zero code changes at
 * rollout. Training itself runs on the operator's GPU; this module is the
 * pure pipeline and gate logic around it.
 */

// --- 07 §7.9 rule 1: collection ---

export type InferenceLogEntry = {
  promptHash: string;
  systemPreamble: string;
  context: string;
  response: string;
  category: string; // dialogue | whisper | oracle | newspaper | narrative
  modelId: string;
  adapter: string;
  locale: 'en' | 'pl';
  latencyMs: number;
  tick: number;
  shadow: boolean;
  fallback: boolean;
};

export type TrainingPair = {
  context: string;
  response: string;
  turns: { speaker: string; text: string }[];
  locale: 'en' | 'pl';
  category: string;
  tick: number;
};

export const MIN_TURNS = 3;
export const MAX_TURNS = 6;
export const MAX_TURN_CHARS = 160;

/** Parse a response into turns, or null when malformed/off-contract. */
function parseTurns(response: string): { speaker: string; text: string }[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(response);
  } catch {
    return null;
  }
  const turns = (parsed as { turns?: unknown }).turns;
  if (!Array.isArray(turns) || turns.length < MIN_TURNS || turns.length > MAX_TURNS) return null;
  for (const turn of turns) {
    const t = turn as { speaker?: unknown; text?: unknown };
    if (typeof t.speaker !== 'string' || typeof t.text !== 'string') return null;
    if (t.text.length > MAX_TURN_CHARS) return null;
  }
  return turns as { speaker: string; text: string }[];
}

/**
 * 07 §7.9 rule 2: drop malformed JSON, fallback templates, shadow rows,
 * duplicate contexts and repetitive lines (identical context+response).
 */
export function filterTrainingPairs(entries: readonly InferenceLogEntry[]): TrainingPair[] {
  const seen = new Set<string>();
  const pairs: TrainingPair[] = [];
  for (const entry of entries) {
    if (entry.fallback) continue; // fallback templates are not teacher output
    if (entry.shadow) continue; // shadow rows are A/B logs, never committed
    const turns = parseTurns(entry.response);
    if (!turns) continue; // malformed JSON or off-contract turn count
    const key = `${entry.context}:${entry.response}`;
    if (seen.has(key)) continue; // duplicate/repetitive
    seen.add(key);
    pairs.push({
      context: entry.context,
      response: entry.response,
      turns,
      locale: entry.locale,
      category: entry.category,
      tick: entry.tick,
    });
  }
  return pairs;
}

// --- 07 §7.9 rule 3: dataset with whole-conversation + season holdout ---

export type DatasetOptions = {
  holdoutSeason: 'spring' | 'summer' | 'autumn' | 'winter';
  holdoutFraction: number; // 0..1 of whole conversation groups
};

export type DistillationDataset = {
  total: number;
  train: TrainingPair[];
  holdout: TrainingPair[];
  holdoutSeason: DatasetOptions['holdoutSeason'];
  separate: { categoryHeads: string[] }; // oracle/whisper stay separate datasets/heads
};

const SEASON_WINDOWS: Record<DatasetOptions['holdoutSeason'], [number, number]> = {
  spring: [0, 90 * 24],
  summer: [90 * 24, 180 * 24],
  autumn: [180 * 24, 270 * 24],
  winter: [270 * 24, 360 * 24],
};

/**
 * Holdout is whole conversations/agent pairs and a season — never individual
 * adjacent turns. Dialogue trains; whisper/oracle are routed to separate
 * category heads (07 §7.9 rule 3).
 */
export function buildDataset(pairs: readonly TrainingPair[], options: DatasetOptions): DistillationDataset {
  const dialogue = pairs.filter((p) => p.category === 'dialogue');
  const separateHeads = [...new Set(pairs.filter((p) => p.category !== 'dialogue').map((p) => p.category))].sort();

  const [seasonStart, seasonEnd] = SEASON_WINDOWS[options.holdoutSeason];
  const train: TrainingPair[] = [];
  const holdout: TrainingPair[] = [];

  // Season holdout first: pairs inside the held season never train.
  const inSeasonWindow = (tick: number): boolean => {
    const dayTick = ((tick % 8640) + 8640) % 8640;
    return dayTick >= seasonStart && dayTick < seasonEnd;
  };

  // Group the rest by conversation context; hold out whole groups.
  const groups = new Map<string, TrainingPair[]>();
  for (const pair of dialogue) {
    if (inSeasonWindow(pair.tick)) {
      holdout.push(pair);
      continue;
    }
    const bucket = groups.get(pair.context);
    if (bucket) bucket.push(pair);
    else groups.set(pair.context, [pair]);
  }

  const sortedContexts = [...groups.keys()].sort();
  const stride = Math.max(1, Math.round(1 / Math.max(0.0001, options.holdoutFraction)));
  sortedContexts.forEach((context, index) => {
    const bucket = groups.get(context)!;
    if (index % stride === 0) holdout.push(...bucket);
    else train.push(...bucket);
  });

  return {
    total: dialogue.length,
    train,
    holdout,
    holdoutSeason: options.holdoutSeason,
    separate: { categoryHeads: separateHeads },
  };
}

// --- 07 §7.10 diversity + schema gates ---

/** Lexical diversity: unique words / total words. Gate: TTR > 0.35. */
export function typeTokenRatio(texts: readonly string[]): number {
  const words: string[] = [];
  for (const text of texts) {
    for (const word of text.toLowerCase().split(/\s+/)) {
      if (word.length > 0) words.push(word);
    }
  }
  if (words.length === 0) return 0;
  return new Set(words).size / words.length;
}

/** Zero duplicate consecutive quotes: identical text in consecutive turns. */
export function duplicateConsecutiveQuotes(turns: readonly { speaker: string; text: string }[]): { index: number; text: string }[] {
  const violations: { index: number; text: string }[] = [];
  for (let i = 1; i < turns.length; i++) {
    if (turns[i]!.text === turns[i - 1]!.text) {
      violations.push({ index: i, text: turns[i]!.text });
    }
  }
  return violations;
}

/** Schema compliance share: valid JSON, 3–6 turns, ≤160 chars/turn. Gate: ≥99%. */
export function schemaPassRate(responses: readonly string[]): number {
  if (responses.length === 0) return 0;
  const passing = responses.filter((r) => parseTurns(r) !== null).length;
  return passing / responses.length;
}

// --- Secret-string scan (21 §21.8): training data never carries law material ---

const SECRET_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\bL\d{3}\b/, label: 'hidden law id' },
  { pattern: /hidden_laws/, label: 'hidden_laws reference' },
  { pattern: /truth_value|truthValue/, label: 'truth_value field' },
];

export function scanDatasetForSecrets(pairs: readonly { context: string; response: string; tick?: number }[]): string[] {
  const violations: string[] = [];
  for (const pair of pairs) {
    const text = `${pair.context}\n${pair.response}`;
    for (const { pattern, label } of SECRET_PATTERNS) {
      if (pattern.test(text)) violations.push(`${label} in training pair (tick ${pair.tick ?? '?'})`);
    }
  }
  return violations;
}

// --- 07 §7.9 rule 5: shadow evaluation ---

export type ShadowSample = {
  input: string;
  primary: { output: string; latencyMs: number };
  candidate: { output: string; latencyMs: number };
};

export type ShadowReport = {
  committedOutputs: string[]; // the primary result only — candidate never replaces it
  agreementRate: number;
  candidateP95Ms: number;
};

const p95Of = (values: readonly number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]!;
};

/**
 * Shadow mode: the candidate executes asynchronously and both results are
 * logged; only the primary result is committed (07 §7.5 shadow semantics).
 */
export function shadowEvaluate(samples: readonly ShadowSample[]): ShadowReport {
  const committed = samples.map((s) => s.primary.output);
  const agreements = samples.filter((s) => s.candidate.output === s.primary.output).length;
  const latencies = samples.map((s) => s.candidate.latencyMs);
  return {
    committedOutputs: committed,
    agreementRate: samples.length === 0 ? 0 : agreements / samples.length,
    candidateP95Ms: p95Of(latencies),
  };
}

// --- 07 §7.9 rule 6 + acceptance: promotion gate ---

export const PROMOTION_TARGETS = {
  minFilteredPairs: 100000, // ≥100k filtered pairs (~4 days at 1,000/h)
  p95DialogueMs: 800, // promoted model p95 ≤ 800 ms
  maxFallbackRate: 0.2, // fallback < 0.2 at 10×
  minTypeTokenRatio: 0.35, // diversity holdout gate
  minSchemaPassRate: 0.99, // ≥99% after one repair pass
  maxLocaleLeakage: 0.02, // < 2% (07 §7.10)
  minParityEnPl: 0.98, // EN/PL parity
} as const;

export type PromotionMetrics = {
  p95DialogueMs: number;
  fallbackRate: number;
  typeTokenRatio: number;
  duplicateConsecutive: number;
  schemaPassRate: number;
  localeLeakage: number;
  filteredPairs: number;
  parityEnPl: number;
};

export type PromotionResult = { promote: boolean; violations: string[] };

export function promotionGate(metrics: PromotionMetrics): PromotionResult {
  const violations: string[] = [];
  if (metrics.p95DialogueMs > PROMOTION_TARGETS.p95DialogueMs) violations.push(`P95_LATENCY ${metrics.p95DialogueMs}ms > ${PROMOTION_TARGETS.p95DialogueMs}ms`);
  if (!(metrics.fallbackRate < PROMOTION_TARGETS.maxFallbackRate)) violations.push(`FALLBACK_RATE ${metrics.fallbackRate} ≥ ${PROMOTION_TARGETS.maxFallbackRate}`);
  if (!(metrics.typeTokenRatio > PROMOTION_TARGETS.minTypeTokenRatio)) violations.push(`TTR ${metrics.typeTokenRatio} ≤ ${PROMOTION_TARGETS.minTypeTokenRatio}`);
  if (metrics.duplicateConsecutive !== 0) violations.push(`DUPLICATE_CONSECUTIVE ${metrics.duplicateConsecutive} > 0`);
  if (metrics.schemaPassRate < PROMOTION_TARGETS.minSchemaPassRate) violations.push(`SCHEMA_PASS ${metrics.schemaPassRate} < ${PROMOTION_TARGETS.minSchemaPassRate}`);
  if (metrics.localeLeakage >= PROMOTION_TARGETS.maxLocaleLeakage) violations.push(`LOCALE_LEAKAGE ${metrics.localeLeakage} ≥ ${PROMOTION_TARGETS.maxLocaleLeakage}`);
  if (metrics.filteredPairs < PROMOTION_TARGETS.minFilteredPairs) violations.push(`PAIRS ${metrics.filteredPairs} < ${PROMOTION_TARGETS.minFilteredPairs}`);
  if (metrics.parityEnPl < PROMOTION_TARGETS.minParityEnPl) violations.push(`PARITY ${metrics.parityEnPl} < ${PROMOTION_TARGETS.minParityEnPl}`);
  return { promote: violations.length === 0, violations };
}

// --- Training manifest: teacher license recorded before distilling ---

export type TrainingManifestInput = {
  teacherModel: string;
  teacherLicense: string;
  baseModel: string;
  loraRank: number;
  locales: ('en' | 'pl')[];
};

export type TrainingManifest = TrainingManifestInput & {
  note: string;
  createdAt: string;
};

/**
 * 07 §7.9 licensing check: a model distilled from a non-commercial teacher
 * inherits that uncertainty — record the teacher's license in the manifest.
 * Jeff is a decision model and never a prose teacher.
 */
export function trainingManifest(input: TrainingManifestInput): TrainingManifest {
  if (input.teacherModel.startsWith('jeff')) {
    throw new Error('JEFF_NOT_A_PROSE_TEACHER: Jeff is a decision model, not a teacher for prose');
  }
  return {
    ...input,
    note: 'Licensing record is a design note, not legal advice (07 §7.9); keep NOTICE attribution when redistributing.',
    createdAt: new Date().toISOString(),
  };
}
