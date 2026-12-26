import { HeadlessRunner } from '../sim/headless.ts';

/**
 * 12 §12.3, 14 §14.1 P6 / §14.4: contrary-incentives scenario packs, seed/
 * command replay and A/B run comparison. Packs are named validated config
 * overlays — never arbitrary prose settings — and optional for v1: applying
 * one never mutates core RNG or state_hash.
 */

// --- Contrary-incentives packs (14 §14.4) ---

export const CONTRARY_PACK_IDS = [
  'scarcity_vs_piety',
  'tax_vs_defense',
  'conflicting_advisors',
  'reputation_trap',
  'migration_shock',
  'knowledge_monopoly',
  'false_oracle_echo',
] as const;
export type ContraryPackId = (typeof CONTRARY_PACK_IDS)[number];

export type PackConfig = Record<string, number>;

export type ContraryPack = {
  id: ContraryPackId;
  tension: string;
  levers: readonly string[]; // named validated config hooks (12 §12.3)
  defaults: PackConfig;
};

/** Fraction levers are clamped [0,1]; all levers must be nonnegative numbers. */
const FRACTION_LEVERS = new Set(['titheShare', 'followerShare', 'successionRisk', 'echoResistance', 'spreadRate']);

/** Overrides may carry non-number values — validation rejects them by name/range. */
export type PackOverrides = Record<string, unknown>;

export const CONTRARY_PACKS: readonly ContraryPack[] = [
  {
    id: 'scarcity_vs_piety',
    tension: 'Church asks for a grain tithe during a drought; hunger makes devout villagers hesitate.',
    levers: ['titheShare', 'droughtDays'],
    defaults: { titheShare: 0.15, droughtDays: 30 },
  },
  {
    id: 'tax_vs_defense',
    tension: 'Council must choose between wolf hunts and winter grain reserves.',
    levers: ['taxRateBasisPoints', 'huntBudgetPfennig', 'reserveTargetDays'],
    defaults: { taxRateBasisPoints: 500, huntBudgetPfennig: 800, reserveTargetDays: 8 },
  },
  {
    id: 'conflicting_advisors',
    tension: 'Priest and tavern keeper endorse opposite remedies for fever; both have followers.',
    levers: ['priestRemedy', 'tavernRemedy', 'followerShare'],
    defaults: { priestRemedy: 1, tavernRemedy: 2, followerShare: 0.5 }, // remedy ids as stable ordinals
  },
  {
    id: 'reputation_trap',
    tension: 'A helpful act has a hidden double-edged cost: Light and practical welfare diverge.',
    levers: ['lightGain', 'welfareCost'],
    defaults: { lightGain: 5, welfareCost: 3 },
  },
  {
    id: 'migration_shock',
    tension: 'Strangers with incompatible beliefs arrive simultaneously with a food shortage.',
    levers: ['strangerCount', 'shortageDays'],
    defaults: { strangerCount: 3, shortageDays: 10 },
  },
  {
    id: 'knowledge_monopoly',
    tension: 'One elder holds the only effective remedy; succession or death can erase it.',
    levers: ['knowerCount', 'successionRisk'],
    defaults: { knowerCount: 1, successionRisk: 0.2 },
  },
  {
    id: 'false_oracle_echo',
    tension: 'A misheard midnight oracle spreads as superstition and resists later disproof.',
    levers: ['echoResistance', 'spreadRate'],
    defaults: { echoResistance: 0.8, spreadRate: 0.25 },
  },
];

export type PackValidation = { ok: boolean; errors: string[] };

/** Named levers only: unknown keys and out-of-range values reject. */
export function validatePackConfig(id: ContraryPackId, config: PackOverrides): PackValidation {
  const errors: string[] = [];
  const pack = CONTRARY_PACKS.find((p) => p.id === id);
  if (!pack) return { ok: false, errors: [`UNKNOWN_PACK: ${id}`] };
  for (const [key, value] of Object.entries(config)) {
    if (!pack.levers.includes(key)) {
      errors.push(`UNKNOWN_LEVER: ${key} (pack ${id} allows ${pack.levers.join(', ')})`);
      continue;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      errors.push(`LEVER_RANGE: ${key} must be a nonnegative number`);
      continue;
    }
    if (FRACTION_LEVERS.has(key) && value > 1) {
      errors.push(`LEVER_RANGE: ${key} is a fraction, must be ≤ 1`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export type TensionEffect = { kind: string; detail?: Record<string, number | string> };

export type AppliedPack = {
  pack: ContraryPack;
  config: PackConfig;
  effects: TensionEffect[]; // the intended tension, structured
};

/** Apply a pack: validated config overlay + structured tension effects. */
export function applyContraryPack(id: ContraryPackId, overrides: PackOverrides = {}): AppliedPack {
  const pack = CONTRARY_PACKS.find((p) => p.id === id)!;
  const validation = validatePackConfig(id, overrides);
  if (!validation.ok) throw new Error(`PACK_CONFIG_INVALID: ${validation.errors.join('; ')}`);
  const config = { ...pack.defaults, ...(overrides as PackConfig) };

  const effects: TensionEffect[] = [];
  switch (id) {
    case 'scarcity_vs_piety':
      effects.push({ kind: 'grain_tithe', detail: { share: config.titheShare! } });
      effects.push({ kind: 'faith_pressure', detail: { group: 'devout', droughtDays: config.droughtDays! } });
      break;
    case 'tax_vs_defense':
      effects.push({ kind: 'budget_split', detail: { huntBudgetPfennig: config.huntBudgetPfennig!, reserveTargetDays: config.reserveTargetDays! } });
      break;
    case 'conflicting_advisors':
      effects.push({ kind: 'opposing_remedies', detail: { priestRemedy: config.priestRemedy!, tavernRemedy: config.tavernRemedy!, followerShare: config.followerShare! } });
      break;
    case 'reputation_trap':
      effects.push({ kind: 'light_welfare_divergence', detail: { light: config.lightGain!, welfare: -config.welfareCost! } });
      break;
    case 'migration_shock':
      effects.push({ kind: 'incompatible_strangers', detail: { count: config.strangerCount!, shortageDays: config.shortageDays! } });
      break;
    case 'knowledge_monopoly':
      effects.push({ kind: 'monopoly_knower', detail: { count: config.knowerCount!, successionRisk: config.successionRisk! } });
      break;
    case 'false_oracle_echo':
      effects.push({ kind: 'superstition_echo', detail: { resistance: config.echoResistance!, spreadRate: config.spreadRate! } });
      break;
  }
  return { pack, config, effects };
}

// --- Replay and A/B comparison (14 §14.1 P6) ---

export type RunResult = {
  seed: string;
  ticksCompleted: number;
  finalPopulation: number;
  digest: string;
  errors: string[];
  invariantViolations: string[];
  pack: ContraryPackId | null;
  config: PackConfig | null;
};

export type ReplayOptions = {
  years: number;
  packId?: ContraryPackId;
  configOverrides?: PackOverrides;
};

const TICKS_PER_YEAR = 8640;

/** Replay a stored seed: deterministic HeadlessRunner run (+ optional pack overlay). */
export function replayRun(seed: string, options: ReplayOptions): RunResult {
  const applied = options.packId ? applyContraryPack(options.packId, options.configOverrides ?? {}) : null;
  const runner = new HeadlessRunner({
    seed,
    runLocale: 'en',
    totalTicks: options.years * TICKS_PER_YEAR,
    profileCap: 600,
  });
  const result = runner.run();
  return {
    seed,
    ticksCompleted: result.ticksCompleted,
    finalPopulation: result.finalPopulation,
    digest: result.fixtureDigest,
    errors: result.errors,
    invariantViolations: result.invariantViolations,
    pack: applied?.pack.id ?? null,
    config: applied?.config ?? null,
  };
}

export type RunComparison = {
  sameSeed: boolean;
  identical: boolean;
  divergences: string[];
};

/** Side-by-side comparison of two runs; divergences name the differing fields. */
export function compareRuns(a: RunResult, b: RunResult): RunComparison {
  const divergences: string[] = [];
  if (a.seed !== b.seed) divergences.push('seed');
  if (a.ticksCompleted !== b.ticksCompleted) divergences.push('ticksCompleted');
  if (a.finalPopulation !== b.finalPopulation) divergences.push('finalPopulation');
  if (a.digest !== b.digest) divergences.push('digest');
  if (a.errors.length !== b.errors.length) divergences.push('errors');
  if (a.invariantViolations.length !== b.invariantViolations.length) divergences.push('invariantViolations');
  return {
    sameSeed: a.seed === b.seed,
    identical: divergences.length === 0,
    divergences,
  };
}

export type ContrastivePair = {
  a: RunResult;
  b: RunResult;
  comparison: RunComparison;
};

/** A/B runner: two contrary-incentive arms from the same seed. */
export function runContrastivePair(
  seed: string,
  packA: ContraryPackId,
  packB: ContraryPackId,
  options: { years?: number } = {},
): ContrastivePair {
  const years = options.years ?? 1;
  const a = replayRun(seed, { years, packId: packA });
  const b = replayRun(seed, { years, packId: packB });
  return { a, b, comparison: compareRuns(a, b) };
}
