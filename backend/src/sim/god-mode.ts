import '../../../shared/contracts/index.ts';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../../../shared/src/determinism/hash.ts';
import { initialBeingState, awakenBeing, applyOperatorPowerOffset, type BeingState } from './faith.ts';
import { taxRemainder } from './ledger.ts';

/**
 * 06 §6.5, 16 §16.4, 09 §9.10, 13 §13.8 T-GOD: the 28 reference God-mode
 * interventions with typed queued/durable receipts, scalar default resolution
 * once, per-command rejection and visible ripples. The 6 v1.1 extensions stay
 * disabled in v1 (FEATURE_NOT_ENABLED). Application is pure: a rejection
 * returns the identical state object and never rolls back other successes.
 */

// --- Catalog (16 §16.4: 7 + 10 + 4 + 4 + 3 = 28) ---

export const V1_GOD_ACTIONS: readonly string[] = [
  // Nature & Village (7)
  'crop_failure', 'bad_weather', 'plague', 'fine', 'spawn_stranger', 'festival', 'new_pastor',
  // Fate (10)
  'fire', 'wolves', 'merchant_caravan', 'itinerant_preacher', 'theft', 'flood', 'lost_child',
  'tax_collector', 'inheritance', 'call_council',
  // Special Figures (4)
  'spawn_juggler', 'spawn_reckoner', 'spawn_philosopher', 'spawn_astrologer',
  // Angel & Demon (4)
  'send_angel', 'angel_act', 'send_demon', 'demon_whisper',
  // Knowledge / Being (3)
  'awaken_being', 'strengthen_being', 'weaken_being',
];

export const EXTENSION_GOD_ACTIONS: readonly string[] = [
  'set_season', 'grain_relief', 'place_altar', 'bless', 'curse', 'levy_tax',
];

/** Destructive actions require confirm === true (09 §9.10). */
export const DESTRUCTIVE_ACTIONS: ReadonlySet<string> = new Set([
  'fine', 'theft', 'plague', 'fire', 'flood', 'lost_child',
]);

/** Strict-param actions: any unknown key rejects (no injected traits/coin/health). */
const STRICT_PARAM_ACTIONS: ReadonlySet<string> = new Set([
  'spawn_juggler', 'spawn_reckoner', 'spawn_philosopher', 'spawn_astrologer',
  'send_angel', 'send_demon', 'angel_act', 'demon_whisper',
  'new_pastor', 'itinerant_preacher', 'spawn_stranger', 'call_council',
]);

export const FESTIVAL_BUDGET_CAP_PFENNIG = 15900; // 159 Talers (06 §6.5)
export const CROP_FAILURE_MULTIPLIER = 0.35; // fixed (09 §9.10)
export const STRENGTH_OFFSET = 0.2; // fixed ±.2

// --- World state for God application ---

export type GodAgent = {
  id: string;
  alive: boolean;
  resident: boolean; // presence: departed is not dead (09 §9.10)
  kind: 'villager' | 'visitor';
  ageYears: number | null;
  health: number;
  balancePfennig: number;
  mood: string | null;
  light: number; // bless/curse nudge axes (06 §6.5)
  shadow: number;
};

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const TICKS_PER_SEASON = 90 * 24; // 2160

export type GodWorldState = {
  tick: number;
  population: number;
  treasuryPfennig: number;
  grainStockUnits: number;
  breadStockUnits: number;
  pricePerBreadPfennig: number;
  agents: GodAgent[];
  plots: { id: string }[];
  houses: { id: string }[];
  being: BeingState;
  pendingArrivals: { archetype: string; name?: string }[];
  pastorName: string | null;
  hazardEvents: string[]; // once-only hazard ledger (flood spoilage etc.)
  // v1.1 extension state (06 §6.5):
  season: Season;
  calendarOffsetTicks: number; // forward-only calendar offset
  cropRecruitmentHalted: boolean;
  cropSettled: boolean;
  cropSettleCount: number; // crops settle once per intervention
  altar: { built: boolean; placeId: string | null; costWaived: boolean };
  taxRemainder: number; // persisted income-tax remainder (20 §20.5)
};

export function defaultWorldState(): GodWorldState {
  const agents: GodAgent[] = [];
  for (let i = 1; i <= 10; i++) {
    agents.push({
      id: `a${String(i).padStart(3, '0')}`,
      alive: true, resident: true, kind: 'villager',
      ageYears: 30, health: 90, balancePfennig: 1000, mood: null,
      light: 50, shadow: 0,
    });
  }
  // A child (lost_child fixture) and a departed resident (presence ≠ alive).
  agents.push({ id: 'a120', alive: true, resident: true, kind: 'villager', ageYears: 12, health: 100, balancePfennig: 0, mood: null, light: 50, shadow: 0 });
  agents.push({ id: 'departed-1', alive: true, resident: false, kind: 'villager', ageYears: 45, health: 80, balancePfennig: 50, mood: null, light: 50, shadow: 0 });
  return {
    tick: 0,
    population: 140,
    treasuryPfennig: 100000,
    grainStockUnits: 1000,
    breadStockUnits: 0,
    pricePerBreadPfennig: 16,
    agents,
    plots: Array.from({ length: 48 }, (_, i) => ({ id: `plot-${String(i + 1).padStart(3, '0')}` })),
    houses: Array.from({ length: 40 }, (_, i) => ({ id: `h${String(i + 1).padStart(3, '0')}` })),
    being: initialBeingState(),
    pendingArrivals: [],
    pastorName: null,
    hazardEvents: [],
    season: 'spring',
    calendarOffsetTicks: 0,
    cropRecruitmentHalted: false,
    cropSettled: false,
    cropSettleCount: 0,
    altar: { built: false, placeId: null, costWaived: false },
    taxRemainder: 0,
  };
}

// --- Receipts (18 §18.10 durable) ---

export type LedgerEntry = {
  kind: 'coin' | 'goods' | 'grain';
  from: string;
  to: string;
  amount: number;
  item?: string;
  liabilityPfennig?: number; // unpaid remainder persists (20 §20.5)
};

export type WorldEvent = { kind: string; detail?: Record<string, unknown> };

export type Ripple = { kind: string; visible: true; detail?: Record<string, unknown> };

export type GodRejectionCode =
  | 'UNKNOWN_ACTION' | 'FEATURE_NOT_ENABLED' | 'INVALID_TARGET' | 'INVALID_STOCK'
  | 'CONFIRM_REQUIRED' | 'INVALID_PARAMS' | 'COMMAND_ID_REUSED';

export type GodReceipt = {
  commandId: string;
  action: string;
  tick: number;
  status: 'applied' | 'rejected';
  resolvedParams: Record<string, unknown>;
  ledger: LedgerEntry[];
  events: WorldEvent[];
  ripples: Ripple[];
  duplicate?: boolean;
  rejection?: { code: GodRejectionCode; message: string };
};

// --- Idempotency log (09 §9.10: different amounts/targets never share a key) ---

export type GodCommandLog = {
  record(commandId: string, payloadHash: string, receipt: GodReceipt): 'first';
  isDuplicate(commandId: string): boolean;
  get(commandId: string): { payloadHash: string; receipt: GodReceipt } | undefined;
};

export function createGodCommandLog(): GodCommandLog {
  const entries = new Map<string, { payloadHash: string; receipt: GodReceipt }>();
  return {
    record(commandId, payloadHash, receipt) {
      entries.set(commandId, { payloadHash, receipt });
      return 'first';
    },
    isDuplicate: (commandId) => entries.has(commandId),
    get: (commandId) => entries.get(commandId),
  };
}

const hashOf = (action: string, params: unknown): string =>
  createHash('sha256').update(canonicalJson([action, params]), 'utf8').digest('hex');

/** Sort ID arrays and drop undefined keys so equal commands share one key. */
export function normalizeGodParams(action: string, params: Record<string, unknown>): Record<string, unknown> {
  void action;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value) && value.every((v) => typeof v === 'string')) {
      out[key] = [...(value as string[])].sort();
    } else {
      out[key] = value;
    }
  }
  return out;
}

// --- Scalar defaults resolved once (09 §9.10) ---

export function resolveGodDefaults(action: string, params: Record<string, unknown>, state: GodWorldState): Record<string, unknown> {
  const resolved: Record<string, unknown> = { ...params };
  switch (action) {
    case 'fire':
    case 'wolves':
    case 'flood':
    case 'plague':
      resolved.severity = params.severity ?? 0.5;
      resolved.durationHours = params.durationHours ?? 24;
      resolved.zone = params.zone ?? { kind: 'village' };
      break;
    case 'bad_weather':
      resolved.weather = params.weather ?? 'storm';
      resolved.durationHours = params.durationHours ?? 24;
      resolved.severity = params.severity ?? 0.5;
      break;
    case 'crop_failure':
      resolved.cropMultiplier = CROP_FAILURE_MULTIPLIER;
      break;
    case 'fine':
      resolved.amountPfennig = params.amountPfennig ?? 500;
      break;
    case 'theft':
      resolved.amountPfennig = params.amountPfennig ?? 100;
      break;
    case 'inheritance':
      resolved.amountPfennig = params.amountPfennig ?? 1000;
      break;
    case 'tax_collector':
      resolved.amountPfennig = params.amountPfennig ?? 10;
      break;
    case 'festival':
      resolved.budgetPfennig = params.budgetPfennig ?? FESTIVAL_BUDGET_CAP_PFENNIG;
      resolved.attendeeLimit = params.attendeeLimit ?? state.population;
      break;
    case 'angel_act':
      resolved.suggestion = params.suggestion ?? 'gift_food';
      break;
    case 'demon_whisper':
      resolved.suggestion = params.suggestion ?? 'steal';
      break;
    case 'strengthen_being':
      resolved.offset = STRENGTH_OFFSET;
      break;
    case 'weaken_being':
      resolved.offset = -STRENGTH_OFFSET;
      break;
    case 'spawn_stranger':
      resolved.archetype = params.archetype ?? 'ordinary';
      break;
    // v1.1 extension defaults (09 §9.10).
    case 'grain_relief':
      resolved.quantity = params.quantity ?? 1000;
      break;
    case 'place_altar':
      resolved.costWaived = true; // treasury cost waived, explicitly (06 §6.5)
      break;
    case 'levy_tax':
      if (params.kind === 'income') resolved.rateBasisPoints = params.rateBasisPoints ?? 500;
      else resolved.amountPfennig = params.amountPfennig ?? 10;
      break;
    default:
      break;
  }
  return resolved;
}

// --- Validation gate ---

export type ValidationResult = { ok: true } | { ok: false; code: GodRejectionCode; message: string };

const residentTarget = (state: GodWorldState, id: unknown): GodAgent | undefined => {
  if (typeof id !== 'string') return undefined;
  const agent = state.agents.find((a) => a.id === id);
  if (!agent || !agent.alive || !agent.resident) return undefined;
  return agent;
};

/** v1.1 extension validation (06 §6.5): only reached when extensions are enabled. */
function validateExtension(action: string, params: Record<string, unknown>, state: GodWorldState): ValidationResult {
  switch (action) {
    case 'set_season': {
      if (!SEASONS.includes(params.season as Season)) {
        return { ok: false, code: 'INVALID_PARAMS', message: 'season must be spring/summer/autumn/winter' };
      }
      const current = SEASONS.indexOf(state.season);
      const target = SEASONS.indexOf(params.season as Season);
      const delta = ((target - current + 4) % 4) * TICKS_PER_SEASON;
      // Forward-only: the same season is not forward, and offsets never rewind.
      if (delta === 0) return { ok: false, code: 'INVALID_PARAMS', message: 'calendar offsets forward only' };
      return { ok: true };
    }
    case 'grain_relief': {
      const quantity = (params.quantity as number | undefined) ?? 1000;
      if (quantity <= 0) return { ok: false, code: 'INVALID_PARAMS', message: 'quantity must be positive' };
      return { ok: true };
    }
    case 'place_altar':
      return { ok: true };
    case 'bless':
    case 'curse': {
      const target = residentTarget(state, params.targetId);
      if (!target) return { ok: false, code: 'INVALID_TARGET', message: `${action} target must be a resident` };
      if (target.kind !== 'villager') {
        return { ok: false, code: 'INVALID_TARGET', message: 'visitor body rules are never bypassed' };
      }
      return { ok: true };
    }
    case 'levy_tax': {
      if (params.kind !== 'head' && params.kind !== 'income') {
        return { ok: false, code: 'INVALID_PARAMS', message: 'tax kind must be head or income' };
      }
      if (params.kind === 'head' && params.rateBasisPoints !== undefined) {
        return { ok: false, code: 'INVALID_PARAMS', message: 'head tax takes no rate' };
      }
      if (params.kind === 'income' && params.amountPfennig !== undefined) {
        return { ok: false, code: 'INVALID_PARAMS', message: 'income tax takes no amount' };
      }
      if (params.rateBasisPoints !== undefined) {
        const bp = params.rateBasisPoints as number;
        if (!Number.isInteger(bp) || bp < 0 || bp > 5000) {
          return { ok: false, code: 'INVALID_PARAMS', message: 'rate must be 0..5000 basis points' };
        }
      }
      if (Array.isArray(params.exemptAgentIds)) {
        for (const id of params.exemptAgentIds as unknown[]) {
          if (!residentTarget(state, id)) return { ok: false, code: 'INVALID_TARGET', message: `exempt ${String(id)} is not a resident` };
        }
      }
      return { ok: true };
    }
    default:
      return { ok: false, code: 'UNKNOWN_ACTION', message: `unknown extension ${action}` };
  }
}

export type GodApplyOptions = { extensionsEnabled?: boolean };

export function validateGodCommand(input: { commandId: string; action: string; params: Record<string, unknown>; confirm?: boolean }, state: GodWorldState, opts?: GodApplyOptions): ValidationResult {
  const { action, params, confirm } = input;

  if (!V1_GOD_ACTIONS.includes(action)) {
    if (EXTENSION_GOD_ACTIONS.includes(action)) {
      if (!opts?.extensionsEnabled) {
        return { ok: false, code: 'FEATURE_NOT_ENABLED', message: `${action} requires v1.1` };
      }
      // Extension-specific validation below.
      return validateExtension(action, params, state);
    }
    return { ok: false, code: 'UNKNOWN_ACTION', message: `unknown action ${action}` };
  }

  // Destructive confirm must be boolean true.
  if (DESTRUCTIVE_ACTIONS.has(action) && confirm !== true) {
    return { ok: false, code: 'CONFIRM_REQUIRED', message: `${action} is destructive and requires confirm=true` };
  }

  // Strict param sets reject injected traits/coin/health (06 §6.9, 09 §9.10).
  if (STRICT_PARAM_ACTIONS.has(action)) {
    const allowed: Record<string, readonly string[]> = {
      spawn_juggler: [], spawn_reckoner: [], spawn_philosopher: [], spawn_astrologer: [],
      send_angel: [], send_demon: [],
      angel_act: ['targetId', 'suggestion'], demon_whisper: ['targetId', 'suggestion'],
      new_pastor: ['name'], itinerant_preacher: ['name'],
      spawn_stranger: ['name', 'archetype'], call_council: ['motion'],
    };
    for (const key of Object.keys(params)) {
      if (!allowed[action]!.includes(key)) {
        return { ok: false, code: 'INVALID_PARAMS', message: `${action} does not accept ${key}` };
      }
    }
  }

  // call_council motion cannot inject a core id.
  if (action === 'call_council' && params.motion && typeof params.motion === 'object' && 'id' in (params.motion as object)) {
    return { ok: false, code: 'INVALID_PARAMS', message: 'motion id is server-assigned' };
  }

  // Target validation: financial/health/lost-child targets require resident villagers.
  // bless/curse (v1.1) also target residents — visitor body rules are never bypassed.
  const targetActions: Record<string, string> = { fine: 'targetId', theft: 'victimId', inheritance: 'targetId', lost_child: 'childId', angel_act: 'targetId', demon_whisper: 'targetId', bless: 'targetId', curse: 'targetId' };
  const targetKey = targetActions[action];
  if (targetKey) {
    const target = residentTarget(state, params[targetKey]);
    if (!target) return { ok: false, code: 'INVALID_TARGET', message: `${action} target ${String(params[targetKey])} is not a resident` };
    if (action === 'lost_child' && (target.ageYears ?? 99) >= 18) {
      return { ok: false, code: 'INVALID_TARGET', message: 'lost_child requires a child' };
    }
    if (action === 'theft') {
      const amount = (params.amountPfennig as number | undefined) ?? 100;
      if (amount > target.balancePfennig) return { ok: false, code: 'INVALID_STOCK', message: 'victim balance too low' };
    }
  }

  if (action === 'plague' && Array.isArray(params.targetIds)) {
    for (const id of params.targetIds as unknown[]) {
      if (!residentTarget(state, id)) return { ok: false, code: 'INVALID_TARGET', message: `plague target ${String(id)} is not a resident` };
    }
  }

  if (action === 'crop_failure' && Array.isArray(params.plotIds)) {
    for (const id of params.plotIds as unknown[]) {
      if (!state.plots.some((p) => p.id === id)) return { ok: false, code: 'INVALID_TARGET', message: `unknown plot ${String(id)}` };
    }
  }

  if (action === 'festival') {
    const budget = (params.budgetPfennig as number | undefined) ?? FESTIVAL_BUDGET_CAP_PFENNIG;
    if (budget > FESTIVAL_BUDGET_CAP_PFENNIG) return { ok: false, code: 'INVALID_PARAMS', message: 'festival budget above 159 Talers' };
    if (budget > state.treasuryPfennig) return { ok: false, code: 'INVALID_STOCK', message: 'treasury cannot fund the festival' };
  }

  if (action === 'merchant_caravan') {
    const purse = (params.pursePfennig as number | undefined) ?? 0;
    if (purse > 10000) return { ok: false, code: 'INVALID_STOCK', message: 'purse above caravan cap' };
  }

  if (action === 'angel_act' && params.suggestion !== undefined && !['gift_food', 'comfort'].includes(params.suggestion as string)) {
    return { ok: false, code: 'INVALID_PARAMS', message: 'angel suggestions are gift_food/comfort' };
  }
  if (action === 'demon_whisper' && params.suggestion !== undefined && !['steal', 'refuse_tax'].includes(params.suggestion as string)) {
    return { ok: false, code: 'INVALID_PARAMS', message: 'demon suggestions are steal/refuse_tax' };
  }

  return { ok: true };
}

// --- Ripples (06 §6.5 table) ---

const RIPPLES: Record<string, Ripple[]> = {
  crop_failure: [{ kind: 'harvest_reduction', visible: true }, { kind: 'price_spike', visible: true }, { kind: 'council_debate', visible: true }],
  bad_weather: [{ kind: 'travel_risk', visible: true }, { kind: 'heating_need', visible: true }],
  plague: [{ kind: 'sickness_spread', visible: true }, { kind: 'herb_demand', visible: true }],
  fine: [{ kind: 'resentment', visible: true }],
  spawn_stranger: [{ kind: 'gossip_wave', visible: true }],
  festival: [
    { kind: 'garlands', visible: true }, { kind: 'feast', visible: true },
    { kind: 'parade', visible: true }, { kind: 'chronicle', visible: true },
  ],
  new_pastor: [{ kind: 'doctrinal_conflict', visible: true }],
  fire: [{ kind: 'house_damage', visible: true }, { kind: 'repair_need', visible: true }],
  wolves: [{ kind: 'travel_injury', visible: true }, { kind: 'hunt_vote', visible: true }],
  merchant_caravan: [{ kind: 'goods', visible: true }, { kind: 'scale_risk', visible: true }],
  itinerant_preacher: [{ kind: 'competing_faith', visible: true }],
  theft: [{ kind: 'suspicion', visible: true }, { kind: 'conscience_test', visible: true }],
  flood: [{ kind: 'house_damage', visible: true }, { kind: 'grain_spoil', visible: true }, { kind: 'displacement', visible: true }],
  lost_child: [{ kind: 'bereavement_wave', visible: true }, { kind: 'search_action', visible: true }],
  tax_collector: [{ kind: 'resentment', visible: true }, { kind: 'dissent', visible: true }],
  inheritance: [{ kind: 'wealth_transfer', visible: true }, { kind: 'family_dispute', visible: true }],
  call_council: [{ kind: 'immediate_session', visible: true }],
  spawn_juggler: [{ kind: 'newcomer_gossip', visible: true }],
  spawn_reckoner: [{ kind: 'newcomer_gossip', visible: true }],
  spawn_philosopher: [{ kind: 'newcomer_gossip', visible: true }],
  spawn_astrologer: [{ kind: 'newcomer_gossip', visible: true }],
  send_angel: [{ kind: 'arrival', visible: true }],
  send_demon: [{ kind: 'arrival', visible: true }],
  angel_act: [{ kind: 'mood_push', visible: true }],
  demon_whisper: [{ kind: 'mood_push', visible: true }],
  awaken_being: [{ kind: 'being_visible', visible: true }],
  strengthen_being: [{ kind: 'being_visible', visible: true }],
  weaken_being: [{ kind: 'being_visible', visible: true }],
  // v1.1 extensions (06 §6.5).
  set_season: [{ kind: 'calendar_shift', visible: true }],
  grain_relief: [{ kind: 'famine_relief', visible: true }],
  place_altar: [{ kind: 'faith_arc_started', visible: true }],
  bless: [{ kind: 'mood_push', visible: true }],
  curse: [{ kind: 'mood_push', visible: true }],
  levy_tax: [{ kind: 'resentment', visible: true }, { kind: 'dissent', visible: true }],
};

const EVENT_FOR: Record<string, string> = {
  crop_failure: 'crop_failed', bad_weather: 'hazard_started', plague: 'plague_started',
  fine: 'fine_issued', spawn_stranger: 'stranger_arrived', festival: 'festival_held',
  new_pastor: 'pastor_arrived', fire: 'hazard_started', wolves: 'hazard_started',
  merchant_caravan: 'caravan_arrived', itinerant_preacher: 'preacher_arrived',
  theft: 'theft_occurred', flood: 'hazard_started', lost_child: 'child_lost',
  tax_collector: 'tax_levied', inheritance: 'inheritance_settled', call_council: 'council_called',
  spawn_juggler: 'stranger_arrived', spawn_reckoner: 'stranger_arrived',
  spawn_philosopher: 'stranger_arrived', spawn_astrologer: 'stranger_arrived',
  send_angel: 'visitor_arrived', send_demon: 'visitor_arrived',
  angel_act: 'mood_pushed', demon_whisper: 'mood_pushed',
  awaken_being: 'being_awakened', strengthen_being: 'being_offset', weaken_being: 'being_offset',
  // v1.1 extensions.
  set_season: 'calendar_adjusted', grain_relief: 'grain_relief_delivered', place_altar: 'altar_placed',
  bless: 'blessed', curse: 'cursed', levy_tax: 'tax_decree',
};

// --- Application (pure) ---

export type GodCommandInput = { commandId: string; action: string; params: Record<string, unknown>; confirm?: boolean };
export type GodApplyResult = { receipt: GodReceipt; state: GodWorldState };

const rejection = (commandId: string, action: string, tick: number, code: GodRejectionCode, message: string): GodApplyResult => ({
  receipt: {
    commandId, action, tick, status: 'rejected', resolvedParams: {},
    ledger: [], events: [], ripples: [], rejection: { code, message },
  },
  // Rejection returns the identical state object: no effects at all.
  state: undefined as never,
});

export function applyGodCommand(input: GodCommandInput, state: GodWorldState, log?: GodCommandLog, opts?: GodApplyOptions): GodApplyResult {
  const { commandId, action, params } = input;

  // Idempotency: duplicate before/after commit applies exactly once.
  if (log) {
    const entry = log.get(commandId);
    if (entry) {
      const hash = hashOf(action, normalizeGodParams(action, params));
      if (entry.payloadHash === hash) {
        return { receipt: { ...entry.receipt, duplicate: true }, state }; // no second effect
      }
      const reused = rejection(commandId, action, state.tick, 'COMMAND_ID_REUSED', 'commandId reused with different payload');
      return { receipt: reused.receipt, state };
    }
  }

  const validation = validateGodCommand(input, state, opts);
  if (!validation.ok) {
    const rejected = rejection(commandId, action, state.tick, validation.code, validation.message);
    if (log) log.record(commandId, hashOf(action, normalizeGodParams(action, params)), rejected.receipt);
    return { receipt: rejected.receipt, state };
  }

  const resolved = resolveGodDefaults(action, params, state);
  let next: GodWorldState = { ...state, agents: state.agents.map((a) => ({ ...a })), being: { ...state.being }, pendingArrivals: [...state.pendingArrivals] };
  const ledger: LedgerEntry[] = [];
  const events: WorldEvent[] = [{ kind: EVENT_FOR[action] ?? action, detail: resolved }];
  const ripples: Ripple[] = RIPPLES[action] ? RIPPLES[action]!.map((r) => ({ ...r })) : [];

  switch (action) {
    case 'fine': {
      const amount = resolved.amountPfennig as number;
      const target = next.agents.find((a) => a.id === params.targetId)!;
      target.balancePfennig -= amount;
      next.treasuryPfennig += amount;
      ledger.push({ kind: 'coin', from: target.id, to: 'treasury', amount });
      break;
    }
    case 'theft': {
      const amount = resolved.amountPfennig as number;
      const victim = next.agents.find((a) => a.id === params.victimId)!;
      victim.balancePfennig -= amount;
      const thief = (params.thiefId as string | undefined) ?? 'unknown-thief';
      ledger.push({ kind: 'coin', from: victim.id, to: thief, amount });
      break;
    }
    case 'inheritance': {
      const amount = resolved.amountPfennig as number;
      next.treasuryPfennig -= 0; // estate transfer does not touch the treasury
      ledger.push({ kind: 'coin', from: 'estate', to: params.targetId as string, amount });
      break;
    }
    case 'tax_collector': {
      const amount = resolved.amountPfennig as number;
      next.treasuryPfennig += amount;
      ledger.push({ kind: 'coin', from: 'village', to: 'treasury', amount });
      break;
    }
    case 'festival': {
      const budget = resolved.budgetPfennig as number;
      next.treasuryPfennig -= budget;
      ledger.push({ kind: 'coin', from: 'treasury', to: 'festival', amount: budget });
      // Visible festival: garlands ≤25 houses, feast, parade, chronicle.
      const garlandRipple = ripples.find((r) => r.kind === 'garlands');
      if (garlandRipple) {
        const houseCount = Math.min(next.houses.length, 25);
        garlandRipple.detail = { houseCount, untilTick: next.tick + 24 };
      }
      const feast = ripples.find((r) => r.kind === 'feast');
      if (feast) feast.detail = { attendees: Math.min(resolved.attendeeLimit as number, next.population) };
      break;
    }
    case 'flood': {
      // 40% exposed grain spoilage, once per flood event (03 §3.8).
      const eventId = commandId;
      if (!next.hazardEvents.includes(eventId)) {
        next.hazardEvents = [...next.hazardEvents, eventId];
        const spoiled = Math.floor(next.grainStockUnits * 0.4);
        next.grainStockUnits -= spoiled;
        ledger.push({ kind: 'grain', from: 'village_stores', to: 'spoiled', amount: spoiled });
      }
      break;
    }
    case 'new_pastor':
      next.pastorName = (params.name as string | undefined) ?? 'pastor';
      break;
    case 'spawn_stranger':
      next.pendingArrivals = [...next.pendingArrivals, { archetype: (resolved.archetype as string) ?? 'ordinary', name: params.name as string | undefined }];
      break;
    case 'spawn_juggler':
      next.pendingArrivals = [...next.pendingArrivals, { archetype: 'juggler' }];
      break;
    case 'spawn_reckoner':
      next.pendingArrivals = [...next.pendingArrivals, { archetype: 'reckoner' }];
      break;
    case 'spawn_philosopher':
      next.pendingArrivals = [...next.pendingArrivals, { archetype: 'philosopher' }];
      break;
    case 'spawn_astrologer':
      next.pendingArrivals = [...next.pendingArrivals, { archetype: 'astrologer' }];
      break;
    case 'send_angel':
      next.pendingArrivals = [...next.pendingArrivals, { archetype: 'angel', name: 'Rafael' }];
      break;
    case 'send_demon':
      next.pendingArrivals = [...next.pendingArrivals, { archetype: 'demon', name: 'Bartmäus' }];
      break;
    case 'angel_act': {
      const target = next.agents.find((a) => a.id === params.targetId)!;
      target.mood = resolved.suggestion === 'comfort' ? 'calm' : 'joy'; // mood push only
      break;
    }
    case 'demon_whisper': {
      const target = next.agents.find((a) => a.id === params.targetId)!;
      target.mood = resolved.suggestion === 'refuse_tax' ? 'suspicion' : 'anger';
      break;
    }
    case 'awaken_being':
      next.being = awakenBeing(next.being, next.tick);
      break;
    case 'strengthen_being':
    case 'weaken_being':
      next.being = applyOperatorPowerOffset(next.being, resolved.offset as number);
      break;
    // --- v1.1 extensions (06 §6.5) ---
    case 'set_season': {
      // Forward-only calendar offset: ages/actions/pregnancy keep using
      // elapsed ticks, so no agent field changes here (06 §6.5).
      const current = SEASONS.indexOf(state.season);
      const target = SEASONS.indexOf(params.season as Season);
      const delta = ((target - current + 4) % 4) * TICKS_PER_SEASON;
      next.season = params.season as Season;
      next.calendarOffsetTicks = state.calendarOffsetTicks + delta;
      // Seasonal crop recruitment stops; crops settle once per intervention.
      if (!next.cropSettled) {
        next.cropRecruitmentHalted = true;
        next.cropSettled = true;
        next.cropSettleCount = 1;
      }
      break;
    }
    case 'grain_relief': {
      const quantity = resolved.quantity as number;
      const placeId = (params.placeId as string | undefined) ?? 'village_granary';
      next.grainStockUnits += quantity;
      // External delivery — ledger `external`, never minted (06 §6.5).
      ledger.push({ kind: 'grain', from: 'external', to: placeId, amount: quantity });
      break;
    }
    case 'place_altar': {
      const position = params.position as { x: number; z: number } | undefined;
      next.altar = { built: true, placeId: position ? 'custom-site' : 'forest-edge-reserved', costWaived: true };
      // Treasury cost waived explicitly: no coin ledger entry (06 §6.5).
      break;
    }
    case 'bless': {
      const target = next.agents.find((a) => a.id === params.targetId)!;
      target.light = Math.min(100, target.light + 5); // Light nudge, no resources
      target.mood = 'calm';
      break;
    }
    case 'curse': {
      const target = next.agents.find((a) => a.id === params.targetId)!;
      target.shadow = Math.min(100, target.shadow + 5); // Shadow nudge, no resources
      target.mood = 'anger';
      break;
    }
    case 'levy_tax': {
      // Immediate decree without a council vote — same tax accounting (20 §20.5).
      const exempt = new Set((params.exemptAgentIds as string[] | undefined) ?? []);
      const adults = next.agents.filter((a) => a.alive && a.resident && a.kind === 'villager' && (a.ageYears ?? 0) >= 18 && !exempt.has(a.id));
      let carry = next.taxRemainder;
      for (const agent of adults) {
        let liability: number;
        if (params.kind === 'income') {
          const result = taxRemainder(agent.balancePfennig, resolved.rateBasisPoints as number, carry);
          liability = result.liabilityPfennig;
          carry = result.remainder;
        } else {
          liability = resolved.amountPfennig as number;
        }
        const paid = Math.min(Math.max(0, agent.balancePfennig), liability);
        agent.balancePfennig -= paid; // never negative
        next.treasuryPfennig += paid;
        ledger.push({
          kind: 'coin', from: agent.id, to: 'treasury', amount: paid,
          ...(liability - paid > 0 ? { liabilityPfennig: liability - paid } : {}),
        });
      }
      next.taxRemainder = carry;
      break;
    }
    default:
      // Hazards and remaining commands: typed event + ripples, no material transfer here.
      break;
  }

  const receipt: GodReceipt = {
    commandId, action, tick: state.tick, status: 'applied',
    resolvedParams: resolved, ledger, events, ripples,
  };
  if (log) log.record(commandId, hashOf(action, normalizeGodParams(action, params)), receipt);
  return { receipt, state: next };
}
