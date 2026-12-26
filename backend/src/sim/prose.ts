import '../../../shared/contracts/index.ts';

/**
 * 07 §7.6/7.11/7.14, 15 §15.4/15.6, 18 §18.4 prose layer: locale prompt
 * presets, template-first dialogue/whisper, one budgeted repair pass, the
 * grounding guard, the slow-prose dispatcher and the display-only boundary.
 * Prose never touches core state, IDs, RNG or social outcomes.
 */

export type Locale = 'en' | 'pl';

// --- Locale prompt presets (07 §7.6, 15 §15.4) ---

export const PROMPT_PRESETS: Record<Locale, string> = {
  en: 'You are a villager in a medieval village. Speak briefly in an archaic but legible English register, short clauses, no modern idioms. Never mention simulation, models or AI. Reply only as strict JSON: {"topic", "turns": [{"speaker", "quote", "intent"}]} with at most 160 characters per quote.',
  pl: 'Jesteś mieszkańcem średniowiecznej wsi. Mów krótko, w archaicznej ale zrozumiałej polszczyźnie, bez zwrotów współczesnych. Nie wspominaj o symulacji ani modelach. Odpowiedz wyłącznie w formacie JSON: {"topic", "turns": [{"speaker", "quote", "intent"}]}, najwyżej 160 znaków na wypowiedź.',
};

export function promptPreset(locale: Locale): string {
  const preset = PROMPT_PRESETS[locale];
  if (!preset) throw new Error(`LOCALE_UNKNOWN: ${String(locale)}`);
  return preset;
}

// --- Templates (same-language terminal, 15 §15.6) ---

export type DialogueTurn = { speaker: string; quote: string; intent: string };
export type DialogueResult = { slot: 'dialogue'; topic: string; turns: DialogueTurn[] };
export type WhisperResult = { slot: 'whisper'; quote: string };

export const PROSE_TEMPLATES: Record<Locale, Record<string, string>> = {
  en: {
    whisper: 'Keep the grain close, neighbour, for lean days approach.',
    dialogue1: 'The grain runs low, neighbour.',
    dialogue2: 'Then let us share what remains.',
    dialogue3: 'Come to my house at dusk.',
  },
  pl: {
    whisper: 'Utrzymaj zboże blisko, sąsiedzie, bo głodne dni nadchodzą.',
    dialogue1: 'Zboża ubywa, sąsiedzie.',
    dialogue2: 'Podzielmy się tym, co został.',
    dialogue3: 'Przyjdź do mnie z zachodem słońca.',
  },
};

const DIALOGUE_SOURCES: Record<Locale, [string, string, string]> = {
  en: [PROSE_TEMPLATES.en.dialogue1!, PROSE_TEMPLATES.en.dialogue2!, PROSE_TEMPLATES.en.dialogue3!],
  pl: [PROSE_TEMPLATES.pl.dialogue1!, PROSE_TEMPLATES.pl.dialogue2!, PROSE_TEMPLATES.pl.dialogue3!],
};

const DIALOGUE_INTENTS = ['inform', 'agree', 'propose'] as const;

/** Template dialogue: 3 turns, alternating supplied speakers, same language always. */
export function templateDialogue(locale: Locale, topicKey: string, participantIds: string[]): DialogueResult {
  const sources = DIALOGUE_SOURCES[locale];
  if (!sources) throw new Error(`LOCALE_UNKNOWN: ${String(locale)}`);
  const speakers = participantIds.length > 0 ? participantIds : ['a001', 'a002'];
  const turns: DialogueTurn[] = sources.map((quote, i) => ({
    speaker: speakers[i % speakers.length]!,
    quote,
    intent: DIALOGUE_INTENTS[i]!,
  }));
  return { slot: 'dialogue', topic: topicKey, turns };
}

/** Template whisper: one line, same language always — never English in a Polish run. */
export function templateWhisper(locale: Locale, topicKey: string): WhisperResult {
  const template = PROSE_TEMPLATES[locale]?.whisper;
  if (!template) throw new Error(`LOCALE_UNKNOWN: ${String(locale)}`);
  void topicKey;
  return { slot: 'whisper', quote: template.slice(0, 160) };
}

/** Fallback after failed generation: the same-run-language template, never another language. */
export function dialogueFallback(locale: Locale, topicKey: string, participantIds: string[]): DialogueResult {
  return templateDialogue(locale, topicKey, participantIds);
}

export function whisperFallback(locale: Locale, topicKey: string): WhisperResult {
  return templateWhisper(locale, topicKey);
}

// --- Schema validation (07 §7.6, §7.16) ---

export type ValidateResult = { ok: boolean; errors?: string[] };

const codePoints = (s: string): number => [...s].length;

/** Dialogue: topic matches the selected topicKey, 3–6 alternating supplied speakers, ≤160/quote, intent ≤64. */
export function validateDialogue(value: unknown, expected: { topicKey: string; participantIds: string[] }): ValidateResult {
  const errors: string[] = [];
  const obj = value as { topic?: unknown; turns?: unknown } | null;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, errors: ['DIALOGUE_NOT_OBJECT'] };
  }
  if (obj.topic !== expected.topicKey) errors.push('DIALOGUE_TOPIC_MISMATCH');
  const turns = obj.turns;
  if (!Array.isArray(turns) || turns.length < 3 || turns.length > 6) {
    errors.push('DIALOGUE_TURN_COUNT');
    return { ok: false, errors };
  }
  const allowed = new Set(expected.participantIds);
  let previousSpeaker: string | null = null;
  for (const [i, raw] of turns.entries()) {
    const turn = raw as { speaker?: unknown; quote?: unknown; intent?: unknown } | null;
    if (!turn || typeof turn !== 'object') { errors.push(`TURN_${i}_NOT_OBJECT`); continue; }
    if (typeof turn.speaker !== 'string' || !allowed.has(turn.speaker)) errors.push(`TURN_${i}_SPEAKER`);
    if (typeof turn.speaker === 'string' && turn.speaker === previousSpeaker) errors.push(`TURN_${i}_NOT_ALTERNATING`);
    if (typeof turn.quote !== 'string' || turn.quote.length === 0 || codePoints(turn.quote) > 160) errors.push(`TURN_${i}_QUOTE`);
    if (typeof turn.intent !== 'string' || codePoints(turn.intent) > 64) errors.push(`TURN_${i}_INTENT`);
    if (typeof turn.speaker === 'string') previousSpeaker = turn.speaker;
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/** Whisper: one line ≤160 codepoints, no newlines, never mood deltas. */
export function validateWhisper(value: unknown): ValidateResult {
  const quote = (value as { quote?: unknown } | null)?.quote;
  if (typeof quote !== 'string' || quote.length === 0) return { ok: false, errors: ['WHISPER_EMPTY'] };
  if (codePoints(quote) > 160) return { ok: false, errors: ['WHISPER_TOO_LONG'] };
  if (quote.includes('\n')) return { ok: false, errors: ['WHISPER_MULTILINE'] };
  return { ok: true };
}

// --- One budgeted repair pass (07 §7.11.6) ---

/** Extract the first balanced JSON object (string-aware); strip code fences. */
export function repairDialogueJson(raw: string): unknown | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const direct = tryParse(raw);
  if (direct !== undefined) return direct;
  const unfenced = raw.replace(/```(?:json)?\s*/gi, '').replace(/```/g, '').trim();
  const afterFence = tryParse(unfenced);
  if (afterFence !== undefined) return afterFence;
  const start = unfenced.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < unfenced.length; i++) {
    const ch = unfenced[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return tryParse(unfenced.slice(start, i + 1));
    }
  }
  return null;
}

function tryParse(text: string): unknown | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export type ParseOutcome = { result: DialogueResult | null; repaired: boolean };

/** Parse → validate; on failure exactly one repair pass → validate; else null (caller falls back). */
export function parseDialogue(raw: string, expected: { topicKey: string; participantIds: string[] }): ParseOutcome {
  const direct = tryParse(raw);
  if (direct !== undefined) {
    const check = validateDialogue(direct, expected);
    if (check.ok) return { result: direct as DialogueResult, repaired: false };
  }
  const repaired = repairDialogueJson(raw);
  if (repaired !== null) {
    const check = validateDialogue(repaired, expected);
    if (check.ok) return { result: repaired as DialogueResult, repaired: true };
  }
  return { result: null, repaired: true };
}

// --- Grounding guard (07 §7.11: heuristic filtering, not trust) ---

export type GroundingDigest = { allowedNames: string[]; allowedNumbers: number[] };

const META_EN = /\b(simulation|simulated|model|models|AI|robot|algorithm|computer)\b/i;
const META_PL = /symulacj|sztuczn|modeli|modelem|modele|robot|algorithmie/i;
const NUMBER_RE = /\d+(?:[.,]\d+)?/g;
// Entity heuristic: runs of two or more consecutive capitalized words.
const ENTITY_RUN_RE = /\b([A-ZŁŚĆŃÓŻŹ][\wŁŚĆŃÓŻŹ]*(?:\s+[A-ZŁŚĆŃÓŻŹ][\wŁŚĆŃÓŻŹ]*)+)\b/g;

export function groundingGuard(text: string, digest: GroundingDigest): { ok: boolean; reason?: string } {
  if (META_EN.test(text) || META_PL.test(text)) {
    return { ok: false, reason: 'GROUNDING_META: modern or meta reference in prose' };
  }
  for (const match of text.match(NUMBER_RE) ?? []) {
    const value = Number(match.replace(',', '.'));
    if (!digest.allowedNumbers.includes(value)) {
      return { ok: false, reason: `GROUNDING_NUMBER: ${match} not in the structured digest` };
    }
  }
  const allowed = new Set(digest.allowedNames);
  for (const match of text.match(ENTITY_RUN_RE) ?? []) {
    if (!allowed.has(match)) {
      return { ok: false, reason: `GROUNDING_ENTITY: unknown entity reference "${match}"` };
    }
  }
  return { ok: true };
}

// --- Slow-prose dispatcher (07 §7.14, 18 §18.4) ---

export const SLOW_PROSE_FRAME_CAP = 32;
export const SLOW_PROSE_WINDOW_FRACTION = 0.8; // first 80% of the hour at 1×

export type SlowProseJob = { id: string; slot: 'dialogue' | 'narrative' | 'whisper'; estimatedLatencyMs: number };
export type ScheduledJob = { id: string; slot: string; notBeforeMs: number; frame: number };
export type SlowProsePlan = { scheduled: ScheduledJob[]; templated: string[] };

/**
 * At 1× stagger slow jobs across the first 80% of the hour (≤32 per frame),
 * leaving completion margin. At faster speeds a job is admitted only if its
 * estimated latency fits the time to the next boundary — otherwise the
 * template terminal publishes instead of a burst queue.
 */
export function planSlowProseHour(jobs: SlowProseJob[], opts: {
  speed: number;
  timeToBoundaryMs?: number;
  windowMs?: number;
}): SlowProsePlan {
  const boundaryMs = opts.timeToBoundaryMs ?? 60000 / opts.speed;
  const hourWindowMs = opts.speed === 1 ? 60000 : 60000 / opts.speed;
  const window = opts.windowMs ?? SLOW_PROSE_WINDOW_FRACTION * hourWindowMs;
  const admitted = jobs.filter((job) => job.estimatedLatencyMs < boundaryMs);
  const templated = jobs.filter((job) => job.estimatedLatencyMs >= boundaryMs).map((job) => job.id);
  const spacing = admitted.length > 0 ? window / admitted.length : 0;
  const scheduled: ScheduledJob[] = admitted.map((job, i) => ({
    id: job.id,
    slot: job.slot,
    notBeforeMs: spacing >= 1 ? Math.floor(i * spacing) : i,
    frame: Math.floor(i / SLOW_PROSE_FRAME_CAP),
  }));
  return { scheduled, templated };
}

// --- Display-only boundary (07 §7.14: prose never changes state) ---

export type DisplayEntry = {
  kind: 'dialogue' | 'whisper';
  locale: Locale;
  topic: string;
  turns: number;
  quoteLength: number;
};

/**
 * Apply a validated prose result to the presentation buffer only. Words, turn
 * counts and locale differences change display text — never core effects,
 * IDs, RNG, transmissions or social outcomes.
 */
export function applyToDisplay(buffer: DisplayEntry[], result: DialogueResult | WhisperResult, locale: Locale): void {
  if (result.slot === 'dialogue') {
    buffer.push({
      kind: 'dialogue',
      locale,
      topic: result.topic,
      turns: result.turns.length,
      quoteLength: result.turns.length > 0 ? codePoints(result.turns[0]!.quote) : 0,
    });
    return;
  }
  buffer.push({
    kind: 'whisper',
    locale,
    topic: 'whisper',
    turns: 1,
    quoteLength: codePoints(result.quote),
  });
}
