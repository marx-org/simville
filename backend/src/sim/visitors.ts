import '../../../shared/contracts/index.ts';

/**
 * 06 §6.9, 21 §21.10, 13 §13.8: supernatural visitor packs (Rafael/Bartmäus).
 * Mood-only actors: they never eat, die, reproduce, vote, trade, work, marry,
 * conceive, run material tests or grant wishes. Core body stats are inert
 * placeholders; departure after 168 frames emits AgentDeparted — never
 * death/estate — and population scopes count kind=villager only.
 */

export type VisitorKind = 'angel' | 'demon';
export type VisitorName = 'Rafael' | 'Bartmäus';

export const VISITOR_NAMES: Record<VisitorKind, VisitorName> = { angel: 'Rafael', demon: 'Bartmäus' };
export const VISITOR_DEPARTURE_TICKS = 168; // 7 days
export const VISITOR_RECORD_RETENTION_TICKS = 30 * 24; // departed records kept 30 days, unprocessed
export const MAX_LIVE_ANGELS = 1;
export const MAX_LIVE_DEMONS = 1;
export const PERSUASION_RANGE_M = 20;
export const MAX_PERSUASIONS_PER_DAY = 1;
export const TICKS_PER_DAY = 24;

/**
 * Allowed actions (06 §6.9): wander/chat/gossip/tell_hypothesis/
 * observe_closely/explore_edge/rest_idle/persuade — nothing material.
 */
export const ALLOWED_VISITOR_ACTIONS = [
  'wander', 'chat', 'gossip', 'tell_hypothesis', 'observe_closely', 'explore_edge', 'rest_idle', 'persuade',
] as const;
export type VisitorAction = (typeof ALLOWED_VISITOR_ACTIONS)[number];

/** Actions visitors never enter their option sets for (06 §6.9). */
export const FORBIDDEN_VISITOR_ACTIONS = [
  'eat', 'cook', 'forage', 'hunt', 'vote', 'trade', 'work', 'marry', 'conceive',
  'run_material_test', 'grant_wish', 'die_naturally', 'harvest', 'build', 'repair',
  'smith', 'bake', 'brew', 'tax', 'banish',
] as const;

export type VisitorCore = { hunger: 0; energy: 100; health: 100; warmth: 100 }; // inert placeholders

export type VisitorSocial = {
  curiosity: number;
  sociability: number;
  empathy: number;
  piety: number;
  temper: number;
};

export type VisitorState = {
  id: string;
  kind: VisitorKind;
  name: VisitorName;
  presence: 'present' | 'departed';
  alive: boolean; // visitors do not die naturally; departure keeps alive=true
  age: null;
  naturalDeathTick: null;
  familyId: null;
  parents: readonly [];
  guardians: readonly [];
  cashPfennig: 0;
  hiddenCashPfennig: 0;
  inventory: readonly [];
  core: VisitorCore;
  social: VisitorSocial;
  spawnedFrame: number;
  lastPersuasionFrame: number | null;
  jobsCancelled: boolean;
  carriedValueExported: boolean;
};

const VISITOR_SOCIAL: Record<VisitorKind, VisitorSocial> = {
  angel: { curiosity: 0.5, sociability: 0.5, empathy: 0.95, piety: 0.95, temper: 0.05 },
  demon: { curiosity: 0.5, sociability: 0.5, empathy: 0.05, piety: 0.05, temper: 0.8 },
};

/**
 * Spawn at a safe gate. At most one live angel and one live demon; the pack
 * bypasses ordinary arrival probability but not housing/ID/stock rules —
 * visitors carry no cash, inventory, family or estate.
 */
export function spawnVisitor(
  kind: VisitorKind,
  gateId: string,
  frame: number,
  live: { angels: number; demons: number },
): VisitorState | null {
  if (kind === 'angel' && live.angels >= MAX_LIVE_ANGELS) return null;
  if (kind === 'demon' && live.demons >= MAX_LIVE_DEMONS) return null;
  return {
    id: `visitor-${kind}-${gateId}-${frame}`,
    kind,
    name: VISITOR_NAMES[kind],
    presence: 'present',
    alive: true,
    age: null,
    naturalDeathTick: null,
    familyId: null,
    parents: [],
    guardians: [],
    cashPfennig: 0,
    hiddenCashPfennig: 0,
    inventory: [],
    core: { hunger: 0, energy: 100, health: 100, warmth: 100 },
    social: { ...VISITOR_SOCIAL[kind] },
    spawnedFrame: frame,
    lastPersuasionFrame: null,
    jobsCancelled: false,
    carriedValueExported: false,
  };
}

/** UI marks body/age needs not applicable for visitors — never literal immortals. */
export function needsApplicable(visitor: VisitorState): { body: false; age: false; social: true } {
  void visitor;
  return { body: false, age: false, social: true };
}

export type PersuadeTarget = {
  id: string;
  alive: boolean;
  kind: 'villager' | 'visitor';
  distanceM: number;
};

export type PersuadeOutcome = {
  ok: boolean;
  errors: string[];
  /** Mood-only effect: joy/calm (angel) or anger/suspicion (demon). Never core state. */
  mood?: 'joy' | 'calm' | 'anger' | 'suspicion';
  suggestion?: 'gift_food' | 'comfort' | 'steal' | 'refuse_tax';
  /** Updated visitor: a successful persuasion stamps lastPersuasionFrame. */
  visitor: VisitorState;
};

const ANGEL_SUGGESTIONS = { gift_food: 'joy', comfort: 'calm' } as const;
const DEMON_SUGGESTIONS = { steal: 'anger', refuse_tax: 'suspicion' } as const;

/**
 * Persuade: target must be a living villager within 20 m and reachable;
 * at most one persuasion per visitor/day. Suggestions are fixed structured
 * context; the human chooses whether to act — no direct Light/Shadow/
 * resource/health change, mood only.
 */
export function persuade(visitor: VisitorState, target: PersuadeTarget, frame: number, suggestion: 'gift_food' | 'comfort' | 'steal' | 'refuse_tax'): PersuadeOutcome {
  const errors: string[] = [];
  if (visitor.presence !== 'present') errors.push('VISITOR_DEPARTED');
  if (visitor.lastPersuasionFrame !== null && frame - visitor.lastPersuasionFrame < TICKS_PER_DAY) {
    errors.push('PERSUASION_DAILY_LIMIT');
  }
  if (!target.alive) errors.push('TARGET_DEAD');
  if (target.kind !== 'villager') errors.push('TARGET_NOT_VILLAGER');
  if (target.distanceM > PERSUASION_RANGE_M) errors.push('TARGET_UNREACHABLE');

  const expectedKind = visitor.kind === 'angel' ? ['gift_food', 'comfort'] : ['steal', 'refuse_tax'];
  if (!expectedKind.includes(suggestion)) errors.push('SUGGESTION_KIND_MISMATCH');

  if (errors.length > 0) return { ok: false, errors, visitor };

  const mood = visitor.kind === 'angel' ? ANGEL_SUGGESTIONS[suggestion as 'gift_food' | 'comfort'] : DEMON_SUGGESTIONS[suggestion as 'steal' | 'refuse_tax'];
  return { ok: true, errors: [], mood, suggestion, visitor: { ...visitor, lastPersuasionFrame: frame } };
}

/** Option-set guard: forbidden actions never enter a visitor's option set. */
export function visitorActionAllowed(visitor: VisitorState, action: string): boolean {
  if (visitor.presence !== 'present') return false;
  return (ALLOWED_VISITOR_ACTIONS as readonly string[]).includes(action);
}

export type DepartureEvent = {
  kind: 'AgentDeparted'; // not death, not estate
  agentId: string;
  frame: number;
  carriedValueExported: boolean;
  estateProcessed: false;
  bereavement: false;
};

/**
 * Departure after 168 frames: presence=departed with alive=true, jobs and
 * reservations cancelled, carried value exported exactly once, no
 * estate/bereavement. No automatic re-entry/resurrection route in v1.
 */
export function departVisitor(visitor: VisitorState, frame: number): { visitor: VisitorState; event: DepartureEvent | null } {
  if (visitor.presence === 'departed') return { visitor, event: null };
  const due = frame - visitor.spawnedFrame >= VISITOR_DEPARTURE_TICKS;
  if (!due) return { visitor, event: null };
  const exported = !visitor.carriedValueExported;
  return {
    visitor: {
      ...visitor,
      presence: 'departed',
      alive: true, // departure is not death
      jobsCancelled: true,
      carriedValueExported: true,
    },
    event: {
      kind: 'AgentDeparted',
      agentId: visitor.id,
      frame,
      carriedValueExported: exported,
      estateProcessed: false,
      bereavement: false,
    },
  };
}

/** Departed records are retained 30 days without processing. */
export function retainDepartedRecord(record: { departedFrame: number }, nowFrame: number): boolean {
  return nowFrame - record.departedFrame <= VISITOR_RECORD_RETENTION_TICKS;
}

/**
 * Population/adult count/food demand/quorum count kind=villager only; the
 * separate visitor count is exposed but never mixed in.
 */
export function inPopulationScopes(agent: { kind: string }): boolean {
  return agent.kind === 'villager';
}

/**
 * Visitors can hold only witnessed/told/introduced claims — never hidden-law
 * knowledge (06 §6.9). Origin gate mirrors the hypothesis provenance rules.
 */
export function visitorClaimOriginAllowed(origin: string): boolean {
  return ['observation', 'told', 'tested', 'tradition'].includes(origin);
}
