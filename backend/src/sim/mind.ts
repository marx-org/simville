import '../../../shared/contracts/index.ts';
import * as detmath from '../../../shared/src/determinism/detmath.ts';

/**
 * 04 §4.1–4.9 numeric mind: code-executed temperament vectors, the
 * non-linear conscience curve, Light/Shadow/Intentionality, felt vs shown
 * emotion projection, belief inertia/pressure and directed relationships.
 * All functions are pure; bounded fields clamp to their declared ranges.
 */

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

// --- Temperament (04 §4.1) ---

export type TemperamentVector = {
  curiosity: number; anxiety: number; sociability: number; stubbornness: number;
  empathy: number; boldness: number; piety: number; temper: number;
  authorityRespect: number; fearlessness: number;
};

const TRAIT_KEYS = ['curiosity', 'anxiety', 'sociability', 'stubbornness', 'empathy',
  'boldness', 'piety', 'temper', 'authorityRespect', 'fearlessness'] as const;

/** Numeric temperament is enforced in code: 0..1 per trait, authorityRespect −1..1. */
export function clampTemperament(t: TemperamentVector): TemperamentVector {
  const out = { ...t };
  for (const key of TRAIT_KEYS) {
    const range: [number, number] = key === 'authorityRespect' ? [-1, 1] : [0, 1];
    out[key] = clamp(Number.isFinite(out[key]) ? out[key] : range[0], range[0], range[1]);
  }
  return out;
}

export function validateTemperament(t: TemperamentVector): { ok: boolean; errors?: string[] } {
  const errors: string[] = [];
  for (const key of TRAIT_KEYS) {
    const v = t[key];
    const [lo, hi] = key === 'authorityRespect' ? [-1, 1] : [0, 1];
    if (!Number.isFinite(v)) errors.push(`TEMPERAMENT_NON_FINITE:${key}`);
    else if (v < lo || v > hi) errors.push(`TEMPERAMENT_RANGE:${key}`);
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/** 19 §19.4: RulePrior softmax temperature τ = 0.35 + 0.5·(1 − stubbornness). */
export const softmaxTau = (stubbornness: number): number => 0.35 + 0.5 * (1 - stubbornness);

// --- Conscience (04 §4.3) ---

export type Transgression = { severity: number; remorse: boolean };
export type ConscienceAgent = {
  temperament: { empathy: number; piety: number; temper: number };
  needs: { hunger: number };
  recentTransgressions: number;
};

export function conscienceBaseline(a: { temperament: { empathy: number; piety: number; temper: number } }): number {
  return clamp(30 + 40 * a.temperament.empathy + 25 * a.temperament.piety - 20 * a.temperament.temper, 10, 90);
}

export function updateConscience(c: number, act: Transgression, agent: ConscienceAgent): number {
  // Trivial acts below an empathy-scaled threshold are ignored.
  const threshold = 0.15 + 0.30 * (1 - agent.temperament.empathy);
  if (act.severity < threshold && !act.remorse) return c;

  // Repeated transgressions dull sensitivity (diminishing guilt).
  const repeatFactor = 1 / (1 + 0.6 * agent.recentTransgressions);

  // Desperation can flip the curve: near-starvation removes restraint.
  const desperation = detmath.sigmoid((agent.needs.hunger - 72) / 8);
  const guilt = act.severity * 22 * repeatFactor * (1 - 0.9 * desperation);

  let next = c - guilt;
  if (desperation > 0.7 && act.severity > 0.5) next -= 15 * desperation; // sudden moral tip-over
  if (act.remorse) next += 8 + 6 * agent.temperament.empathy; // remorse only partly restores
  return clamp(next, 0, 100);
}

/** Daily recovery: good conduct slowly restores restraint toward the baseline. */
export function recoverConscience(c: number, agent: ConscienceAgent): number {
  const rate = 0.4 / (1 + agent.recentTransgressions); // dull consciences recover slowly
  return clamp(c + (conscienceBaseline(agent) - c) * rate / 10, 0, 100);
}

/** recentTransgressions: +1 per transgression, ×0.97 per sim day (half-life ≈ 23 days). */
export const decayTransgressions = (count: number, simDays: number): number =>
  count * detmath.pow(0.97, simDays);

// --- Light / Shadow / Intentionality (04 §4.4) ---

export type MoralEvent = 'charity' | 'care' | 'comfort' | 'theft' | 'harm' | 'truthfulTestimony'
  | 'cruelLie' | 'confession' | 'templeAttendance' | 'helpingNeighbor' | 'protectingChildren'
  | 'withholdingAid' | 'maliciousGossip' | 'darkPact';

// Authored weights (04 §4.4): charity/care/comfort Light+2; theft/harm Shadow+3/+5;
// truthful testimony Light+1; cruel lie Shadow+2; confession Light+1/Shadow−1.
// Listed-but-unweighted behaviors use a conservative +1.
const LIGHT_DELTA: Partial<Record<MoralEvent, number>> = {
  charity: 2, care: 2, comfort: 2, truthfulTestimony: 1, confession: 1,
  templeAttendance: 1, helpingNeighbor: 1, protectingChildren: 1,
};
const SHADOW_DELTA: Partial<Record<MoralEvent, number>> = {
  theft: 3, harm: 5, cruelLie: 2, confession: -1,
  withholdingAid: 1, maliciousGossip: 1, darkPact: 1,
};

export type MoralAxes = { light: number; shadow: number };

export function applyMoralEvent(axes: MoralAxes, event: MoralEvent): MoralAxes {
  return {
    light: clamp(axes.light + (LIGHT_DELTA[event] ?? 0), 0, 100),
    shadow: clamp(axes.shadow + (SHADOW_DELTA[event] ?? 0), 0, 100),
  };
}

/** Social forgetting: .1% toward 50 per day. Not a single alignment scale. */
export const dailyDecayToward50 = (v: number): number => v + (50 - v) * 0.001;

export function intentionalityOf(ratios: {
  goalProgress: number; chosenFraction: number; forcedFraction: number; whisperInfluence: number;
}): number {
  return clamp(50 + 25 * ratios.goalProgress + 20 * ratios.chosenFraction
    - 25 * ratios.forcedFraction - 10 * ratios.whisperInfluence, 0, 100);
}

// --- Felt vs shown emotion (04 §4.5) ---

export const EMOTIONS = ['calm', 'joy', 'fear', 'anger', 'grief', 'shame', 'wonder', 'suspicion', 'devotion'] as const;
export type Emotion = (typeof EMOTIONS)[number];

export type ExpressionAgent = {
  temperament: { stubbornness: number; empathy: number };
  needs: { conscience: number };
};

export function hideSkill(agent: ExpressionAgent): number {
  return 0.25 + 0.45 * agent.temperament.stubbornness + 0.2 * (agent.needs.conscience / 100);
}

/** Disguise: pretend calm when afraid, etc. */
function disguise(felt: Emotion): Emotion {
  return felt === 'calm' ? 'calm' : 'calm';
}

export function chooseShownEmotion(felt: Emotion, agent: ExpressionAgent, rngNext: () => number): Emotion {
  if (rngNext() < hideSkill(agent)) return disguise(felt);
  return felt;
}

function misread(shown: Emotion): Emotion {
  return shown === 'calm' ? 'joy' : 'calm';
}

/** Observers perceive the shown (not felt) emotion in observer-specific streams. */
export function perceiveEmotion(shown: Emotion, observer: ExpressionAgent, rngNext: () => number): Emotion {
  const readSkill = 0.15 + 0.5 * observer.temperament.empathy;
  return rngNext() < 0.18 * (1 - readSkill) ? misread(shown) : shown;
}

export type FeltEvent = 'bereavement' | 'harm' | 'hazard' | 'socialAid' | 'discovery' | 'worship';

/** Felt event priority (04 §4.5). */
export function feltEmotionForEvent(event: FeltEvent): Emotion {
  switch (event) {
    case 'bereavement': return 'grief';
    case 'harm': return 'anger';
    case 'hazard': return 'fear';
    case 'socialAid': return 'joy';
    case 'discovery': return 'wonder';
    case 'worship': return 'devotion';
  }
}

/** After 24h (24 ticks — one tick is a sim hour) without a new event → calm. */
export function feltAfterQuiet(last: Emotion | null, lastEventTick: number, nowTick: number): Emotion {
  if (last === null) return 'calm';
  return nowTick - lastEventTick >= 24 ? 'calm' : last;
}

// --- Belief inertia (04 §4.6) ---

export type BeliefState = {
  confidence: number; inertia: number; pressure: number; lastTick: number; contradictions: number;
};

export type Evidence = { supports: boolean; strength: number; shock: boolean };
export type BeliefAgent = { ageYears: number | null; stubbornness: number };

/** New heard claims: confidence .3; inertia = clamp(.10+.20·stubbornness+.10·age/90, .1, .4). */
export function newBelief(stubbornness: number, ageYears: number | null): BeliefState {
  return {
    confidence: 0.3,
    inertia: clamp(0.10 + 0.20 * stubbornness + 0.10 * (ageYears ?? 0) / 90, 0.1, 0.4),
    pressure: 0,
    lastTick: 0,
    contradictions: 0,
  };
}

/** Pure: returns a new Belief. Evidence strength must be finite [0,1]. */
export function updateBelief(b: BeliefState, e: Evidence, agent: BeliefAgent, nowTick: number): BeliefState {
  if (!Number.isFinite(e.strength) || e.strength < 0 || e.strength > 1) {
    throw new Error('BELIEF_STRENGTH_INVALID: evidence strength must be finite [0,1]');
  }
  const malleability = clamp(1.1 - (agent.ageYears ?? 0) / 90, 0.15, 1.0) * (1 - 0.55 * agent.stubbornness);
  const contradictions = e.supports ? Math.max(0, b.contradictions - 1) : b.contradictions + 1;
  const repeated = 1 + 0.35 * Math.min(contradictions, 5);
  const shockBonus = e.shock ? 3.5 : 1.0;

  const delta = e.strength * malleability * shockBonus * repeated * (e.supports ? 1 : -1);
  const decayed = b.pressure * detmath.pow(0.5, (nowTick - b.lastTick) / (24 * 10));
  const pressure = decayed + delta;

  if (!e.shock && Math.abs(pressure) < b.inertia) {
    return { ...b, pressure, lastTick: nowTick, contradictions }; // nudge stored, not applied
  }
  return { ...b, confidence: clamp(b.confidence + pressure, 0, 1), pressure: 0, lastTick: nowTick, contradictions };
}

// --- Relationships (04 §4.9): directed, kinship survives grief ---

export type RelationshipKinship = 'none' | 'spouse' | 'parent' | 'child' | 'sibling';
export type RelationshipStatus = 'stranger' | 'acquaintance' | 'friend' | 'rival';

export type Relationship = {
  a: string; b: string;
  trust: number;       // -1..1
  affection: number;   // -1..1
  familiarity: number; // 0..1
  debt: number;
  status: RelationshipStatus;
  kinship: RelationshipKinship;
  bereaved: boolean;
};

export function relationshipStatus(affection: number, familiarity: number): RelationshipStatus {
  if (affection >= 0.5 && familiarity >= 0.3) return 'friend';
  if (affection <= -0.3) return 'rival';
  if (familiarity >= 0.1) return 'acquaintance';
  return 'stranger';
}

export function strangerRelationship(a: string, b: string): Relationship {
  return { a, b, trust: 0, affection: 0, familiarity: 0, debt: 0, status: 'stranger', kinship: 'none', bereaved: false };
}

/** Genesis family links: .7/.7/1/0. */
export function familyRelationship(a: string, b: string, kinship: Exclude<RelationshipKinship, 'none'>): Relationship {
  return {
    a, b, trust: 0.7, affection: 0.7, familiarity: 1, debt: 0,
    status: relationshipStatus(0.7, 1), kinship, bereaved: false,
  };
}

export type RelationshipEvent = 'chat' | 'fairTrade' | 'gift' | 'help' | 'harm' | 'apology' | 'witnessedLie';

const REL_DELTAS: Record<RelationshipEvent, { trust?: number; affection?: number; familiarity?: number }> = {
  chat: { familiarity: 0.02 },
  fairTrade: { trust: 0.01 },
  gift: { trust: 0.05, affection: 0.03 },
  help: { trust: 0.05, affection: 0.03 },
  harm: { trust: -0.2, affection: -0.2 },
  apology: { trust: 0.03 },
  witnessedLie: { trust: -0.1 },
};

export function applyRelationshipEvent(rel: Relationship, event: RelationshipEvent): Relationship {
  const delta = REL_DELTAS[event];
  const trust = clamp(rel.trust + (delta.trust ?? 0), -1, 1);
  const affection = clamp(rel.affection + (delta.affection ?? 0), -1, 1);
  const familiarity = clamp(rel.familiarity + (delta.familiarity ?? 0), 0, 1);
  return { ...rel, trust, affection, familiarity, status: relationshipStatus(affection, familiarity) };
}

/** Grief sets the bereaved flag only — kinship survives grief (04 §4.9). */
export function bereaveRelationship(rel: Relationship): Relationship {
  return { ...rel, bereaved: true };
}

// --- Age (04 §4.1) ---

export const TICKS_PER_YEAR = 8640;

/** ageYears = max(0, floor((elapsedTick − bornTick)/8640)); never negative. */
export const ageYearsOf = (elapsedTick: number, bornTick: number): number =>
  Math.max(0, Math.floor((elapsedTick - bornTick) / TICKS_PER_YEAR));

// --- Group differentiate checks (04 §4.12) ---

/** Shannon entropy in bits over a probability vector (target > 0.6 mean across agents). */
export function choiceEntropyBits(probs: number[]): number {
  if (probs.length === 0) throw new Error('ENTROPY_EMPTY');
  let sum = 0;
  for (const p of probs) {
    if (!Number.isFinite(p) || p < 0) throw new Error('ENTROPY_INVALID');
    sum += p;
  }
  if (Math.abs(sum - 1) > 1e-9) throw new Error('ENTROPY_SUM_NOT_ONE');
  let entropy = 0;
  for (const p of probs) {
    if (p > 0) entropy -= p * (detmath.log(p) / detmath.LN2);
  }
  return entropy;
}
