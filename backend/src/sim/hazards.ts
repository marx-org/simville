import '../../../shared/contracts/index.ts';

/**
 * 03 §3.8, 06 §6.5, 19 §19.5, 20 §20.12, 13 §13.8 T-HAZARD: hazards,
 * sickness and medical care. Hazards are events with severity, duration,
 * affected zone/agents and an explicit resolution log. Flood loss is once-only
 * per event; care/treatment never fabricate recovered outcomes.
 */

const clamp01to100 = (v: number): number => Math.max(0, Math.min(100, v));

// --- Hazard events (03 §3.8) ---

export type HazardKind = 'flood' | 'fire' | 'wolves' | 'sickness';
export type ZoneRef = { kind: 'place' | 'zone'; id: string };

export const HAZARD_MIN_DURATION_HOURS = 24;
export const HAZARD_MAX_DURATION_HOURS = 72;

export type HazardEvent = {
  id: string;
  kind: HazardKind;
  startedTick: number;
  endsTick: number;
  severity: number; // [0,1]
  zone: ZoneRef;
  affectedAgentIds: string[];
  resolution: string; // explicit resolution log
};

/** Duration 24–72 h, deterministic on the seeded stream. */
export function drawHazardDuration(rngNext: () => number): number {
  const span = HAZARD_MAX_DURATION_HOURS - HAZARD_MIN_DURATION_HOURS + 1;
  return HAZARD_MIN_DURATION_HOURS + Math.floor(rngNext() * span);
}

export function createHazard(
  id: string,
  kind: HazardKind,
  startedTick: number,
  rngNext: () => number,
  zone: ZoneRef,
  affectedAgentIds: string[],
  severity: number,
): HazardEvent {
  const duration = drawHazardDuration(rngNext);
  return {
    id, kind, startedTick,
    endsTick: startedTick + duration,
    severity: Math.max(0, Math.min(1, severity)),
    zone,
    affectedAgentIds: [...affectedAgentIds],
    resolution: '',
  };
}

// --- Flood: once-only 40% exposed loss (03 §3.8, 20 §20.12) ---

/** 4000 basis points = 40%, applied once per flood event, daily carry untouched. */
export const FLOOD_LOSS_BASIS_POINTS = 4000;

export class FloodLossLedger {
  private appliedEvents = new Set<string>();

  apply(eventId: string, exposedLots: { id: string; quantitySubunits: number }[]):
    { losses: { lotId: string; lostSubunits: number }[]; totalLostSubunits: number; onceOnly: boolean } {
    if (this.appliedEvents.has(eventId)) {
      return { losses: [], totalLostSubunits: 0, onceOnly: true };
    }
    this.appliedEvents.add(eventId);
    const losses = exposedLots.map((lot) => ({
      lotId: lot.id,
      lostSubunits: Math.floor(lot.quantitySubunits * FLOOD_LOSS_BASIS_POINTS / 10000),
    }));
    return {
      losses,
      totalLostSubunits: losses.reduce((a, l) => a + l.lostSubunits, 0),
      onceOnly: false,
    };
  }
}

// --- Fire / wolves (19 §19.5 rates) ---

export const FIRE_DAILY_RATE_PER_HEATED_PLACE = 0.0001;
export const WOLF_INJURY_RATE_PER_TRIP = 0.01;
export const WOLF_INJURY_RATE_WINTER = 0.02;

/** Fire exposure rolls only inside heated-place zones (zone filter first). */
export function fireExposure(isHeatedPlace: boolean, rngNext: () => number): boolean {
  if (!isHeatedPlace) return false;
  return rngNext() < FIRE_DAILY_RATE_PER_HEATED_PLACE;
}

export function wolfInjury(isWinter: boolean, rngNext: () => number): boolean {
  return rngNext() < (isWinter ? WOLF_INJURY_RATE_WINTER : WOLF_INJURY_RATE_PER_TRIP);
}

// --- Sickness: fever vs gout (03 §3.8, 04 §4.1 infection record) ---

export type Strain = 'fever' | 'gout';

export type Infection = {
  strain: Strain;
  contagious: boolean;
  sinceTick: number;
  untilTick: number;
};

export const INFECTION_DRAIN_PER_HOUR = 0.1;
export const PLAGUE_DRAIN_PER_HOUR = 0.5; // severe plague
export const INFECTION_DURATION_HOURS = 7 * 24;
export const INFECTION_SPREAD_RATE = 0.1;

/** Fever is contagious via the contact graph; gout is constitutional — never spread, never conflated. */
export function startInfection(strain: Strain, tick: number): Infection {
  return {
    strain,
    contagious: strain === 'fever',
    sinceTick: tick,
    untilTick: tick + INFECTION_DURATION_HOURS,
  };
}

export function activeInfection(infection: Infection | null, nowTick: number): boolean {
  return infection !== null && nowTick >= infection.sinceTick && nowTick < infection.untilTick;
}

export function infectionDrainPerDay(strain: Strain, severePlague: boolean): number {
  void strain; // fever and gout drain alike; strain changes treatment, not drain
  return (severePlague ? PLAGUE_DRAIN_PER_HOUR : INFECTION_DRAIN_PER_HOUR) * 24;
}

/** Natural daily recovery: +5 health, clamped 100. */
export function naturalRecovery(health: number, days: number): number {
  return clamp01to100(health + 5 * days);
}

export function tickInfection(health: number, infection: Infection | null, nowTick: number, daysElapsed: number, severePlague = false):
  { health: number; infection: Infection | null } {
  if (!infection || !activeInfection(infection, nowTick)) {
    return { health: naturalRecovery(health, daysElapsed), infection: null };
  }
  const drained = health - infectionDrainPerDay(infection.strain, severePlague) * daysElapsed;
  return { health: clamp01to100(drained), infection };
}

export function canTransmit(infection: Infection): boolean {
  return infection.contagious && infection.strain === 'fever';
}

export function tryTransmit(infection: Infection, rngNext: () => number): boolean {
  if (!canTransmit(infection)) return false;
  return rngNext() < INFECTION_SPREAD_RATE;
}

/**
 * Contact-graph spread: only close contacts roll; noncontact transmission
 * never happens for any strain. Gout sources infect nobody.
 */
export function transmitToContacts(infection: Infection, contactIds: string[], nonContactIds: string[], rngNext: () => number):
  { contacts: string[]; nonContacts: string[] } {
  const contacts = contactIds.filter(() => tryTransmit(infection, rngNext));
  void nonContactIds;
  return { contacts, nonContacts: [] };
}

// --- Medical care and herb treatment (19 §19.5, 03 §3.8) ---

export const CARE_BASE_HEALTH = 2;      // healing without herb +2 health
export const HERB_SUCCESS_HEALTH = 20;  // provenanced herb roll may add 20
export const HERB_SUCCESS_RATE = 0.5;   // fixed rate pending law calibration

export type HerbOffer = { available: boolean; provenance: boolean } | null;

export type CareOutcome = {
  health: number;
  infectionCleared: boolean;
  recoveredOutcome: boolean; // emitted only by a successful provenanced herb treatment
};

/**
 * Care adds at most 2 health and never emits a recovered outcome. A successful
 * provenanced herb roll adds 20 (clamped 100) and clears the infection the
 * herb's invented law covers — fever only; gout is never conflated with fever.
 */
export function applyCare(health: number, infection: Infection | null, herb: HerbOffer, rngNext: () => number): CareOutcome {
  let next = clamp01to100(health + CARE_BASE_HEALTH);
  let infectionCleared = false;
  let recoveredOutcome = false;
  if (herb && herb.available && herb.provenance && rngNext() < HERB_SUCCESS_RATE) {
    next = clamp01to100(next + HERB_SUCCESS_HEALTH);
    if (infection && infection.strain === 'fever') {
      infectionCleared = true;
      recoveredOutcome = true;
    }
  }
  return { health: next, infectionCleared, recoveredOutcome };
}

// --- Death cancellation and post-death guards (13 §13.8) ---

export type CareRequestRecord = {
  id: string;
  patientId: string;
  caregiverId: string;
  status: 'pending' | 'inProgress' | 'completed' | 'cancelled';
};

export type TrialRecord = {
  id: string;
  caseAgentIds: string[];
  status: 'pending' | 'active' | 'concluded' | 'cancelled';
};

/**
 * Death once cancels pending care/trials — no extra effects: no RNG rolls,
 * no health/coin changes, other records untouched.
 */
export function cancelPendingCare(care: CareRequestRecord[], deadAgentIds: Set<string>):
  { care: CareRequestRecord[]; cancelledIds: string[] } {
  const cancelledIds: string[] = [];
  const next = care.map((record) => {
    if (record.status !== 'pending') return record;
    if (deadAgentIds.has(record.patientId) || deadAgentIds.has(record.caregiverId)) {
      cancelledIds.push(record.id);
      return { ...record, status: 'cancelled' as const };
    }
    return record;
  });
  return { care: next, cancelledIds };
}

export function cancelPendingTrials(trials: TrialRecord[], deadAgentIds: Set<string>):
  { trials: TrialRecord[]; cancelledIds: string[] } {
  const cancelledIds: string[] = [];
  const next = trials.map((record) => {
    if (record.status === 'concluded' || record.status === 'cancelled') return record;
    if (record.caseAgentIds.some((id) => deadAgentIds.has(id))) {
      cancelledIds.push(record.id);
      return { ...record, status: 'cancelled' as const };
    }
    return record;
  });
  return { trials: next, cancelledIds };
}

/** No post-death movement: diedTick wins over alive flag. */
export function canMove(agent: { alive: boolean; diedTick: number | null }): boolean {
  return agent.alive && agent.diedTick === null;
}

/** Emergency care may override a trial protocol — visibly, in the resolution log. */
export function emergencyCareOverride(trial: { id: string; status: string }): { allowed: boolean; log: string } {
  return { allowed: true, log: `emergency-care-override:${trial.id}` };
}
