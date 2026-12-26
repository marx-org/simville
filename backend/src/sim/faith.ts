import '../../../shared/contracts/index.ts';

/**
 * 05 §5.3–5.5, 12 §12, 18 §18.1, 13 §13.8 T-FAITH: church/tavern institutions,
 * the higher-being state machine, midnight season-boundary oracle, typed wishes
 * with costs/caps and defined outcomes, altar votes (priest may oppose but
 * never vetoes), one-time priest arrival and being fade after 8,640 ticks.
 *
 * Prose is display-only: no oracle line, wish text or priest mood ever
 * changes core state, power or the fade clock.
 */

// --- Constants (12 §12, 18 §18.1) ---

export const BEING_FADE_TICKS = 8640; // exactly 1 sim year (360 days) without worshippers
export const TICKS_PER_DAY = 24;
export const PRESENT_WORSHIPPER_MIN = 5;
export const WORSHIPPER_FAITH_FLOOR = 0.7;
export const WORSHIP_RECENCY_TICKS = 30 * TICKS_PER_DAY; // worship in last 30 days
export const WISH_POWER_COST = 0.2;
export const WISH_MAX_PER_DAY = 1;
export const WISH_POWER_MIN = 0.2;
export const WISH_COST_RECOVERY_PER_DAY = 0.01;
export const HEALING_HEALTH = 20;
export const HEALING_CASTER_ENERGY = -20;
export const PROSPERITY_MAX_TRANSFER = 20;
export const MALICE_HEALTH = -20;
export const MALICE_LIGHTNING_CHANCE = 0.05; // seeded
export const MALICE_LIGHTNING_HEALTH = -80; // can kill
export const MALICE_SHADOW = 5;
export const MALICE_CONSCIENCE_SEVERITY = 0.8;
export const OPERATOR_OFFSET_PER_COMMAND = 0.2;
export const AWAKEN_POWER_FLOOR = 0.2;
export const AWAKEN_DURATION_TICKS = 24;
export const FAITH_SHARE_PRIEST_THRESHOLD = 0.2;
export const PRIEST_ARRIVAL_FRAME = 8640; // year 2 day 1 (year 1 = ticks 0..8639)
export const SCENARIO_PRIEST_VISIT_TICKS = 7 * TICKS_PER_DAY; // Rafael/Bartmäus: depart 7 days

/** Midnight boundaries: the 23→0 transition after days 90/180/270/360 (18 §18.1). */
export const ORACLE_BOUNDARY_TICKS: readonly number[] = [90, 180, 270, 360].map((d) => d * TICKS_PER_DAY);
/** The narrative request is issued at hour 22 of the last day of the season. */
export const ORACLE_NARRATIVE_HOUR = 22;

// --- Worshipper counting (05 §5.4) ---

export type FaithAgent = {
  id: string;
  alive: boolean;
  faithConfidence: number;
  lastWorshipFrame: number | null;
};

/** Living agents with faith confidence ≥ .7 who worshipped in the last 30 days. */
export function activeWorshippers(agents: FaithAgent[], nowFrame: number): FaithAgent[] {
  return agents.filter(
    (a) =>
      a.alive &&
      a.faithConfidence >= WORSHIPPER_FAITH_FLOOR &&
      a.lastWorshipFrame !== null &&
      nowFrame - a.lastWorshipFrame <= WORSHIP_RECENCY_TICKS,
  );
}

export function activeFaithSum(worshippers: FaithAgent[]): number {
  return worshippers.reduce((sum, w) => sum + w.faithConfidence, 0);
}

/** power = clamp(sum(activeFaith)/(.6·max(population,1)) − outstandingWishCosts, 0, 1). */
export function computePower(activeFaith: number, population: number, outstandingWishCosts: number): number {
  const base = activeFaith / (0.6 * Math.max(population, 1));
  return Math.max(0, Math.min(1, base - outstandingWishCosts));
}

/** glow = clamp(sum(activeFaith)/(.6·max(population,1)), 0, 1); safe at population 0. */
export function computeGlow(activeFaith: number, population: number): number {
  return Math.max(0, Math.min(1, activeFaith / (0.6 * Math.max(population, 1))));
}

// --- Being phase machine (05 §5.4) ---

export type BeingPhase = 'latent' | 'rumored' | 'present' | 'fading' | 'vanished';

export type BeingState = {
  phase: BeingPhase;
  power: number;
  wishPowerCost: number;
  noWorshipperTicks: number;
  operatorPowerOffset: number;
  operatorOffsetUntilFrame: number | null;
  outstandingWishCosts: number;
  lastWishFrame: number | null;
  awakenUntilFrame: number | null;
};

export function initialBeingState(): BeingState {
  return {
    phase: 'latent',
    power: 0,
    wishPowerCost: WISH_POWER_COST,
    noWorshipperTicks: 0,
    operatorPowerOffset: 0,
    operatorOffsetUntilFrame: null,
    outstandingWishCosts: 0,
    lastWishFrame: null,
    awakenUntilFrame: null,
  };
}

export type PhaseEvent = { kind: 'SightingRumored' | 'PresentFormed' | 'FadingStarted' | 'BeingVanished' | 'WorshipRenewed'; frame: number };

/**
 * Transition the phase from the active worshipper count:
 * first sighting → rumored; ≥5 worshippers → present; zero → fading;
 * 8,640 continuous zero-worshipper ticks → vanished. Renewed worship before
 * vanishing restores present; after vanishing a new sighting/awaken is required.
 */
export function updateBeingPhase(state: BeingState, worshipperCount: number, nowFrame: number): { state: BeingState; events: PhaseEvent[] } {
  const events: PhaseEvent[] = [];
  let next: BeingState = { ...state };

  if (next.phase === 'vanished') {
    // Vanished is terminal without a new sighting or awaken_being.
    return { state: next, events };
  }

  if (worshipperCount >= PRESENT_WORSHIPPER_MIN) {
    if (next.phase === 'latent') {
      next.phase = 'rumored';
      events.push({ kind: 'SightingRumored', frame: nowFrame });
    }
    if (next.phase !== 'present') {
      next.phase = 'present';
      events.push({ kind: next.noWorshipperTicks > 0 && state.phase === 'fading' ? 'WorshipRenewed' : 'PresentFormed', frame: nowFrame });
    }
    next.noWorshipperTicks = 0;
    return { state: next, events };
  }

  if (worshipperCount === 0) {
    if (next.phase === 'latent' || next.phase === 'rumored') {
      // Natural latent/rumored phases never instantly vanish just because
      // worship has not formed yet (05 §5.4).
      return { state: next, events };
    }
    if (next.phase === 'present') {
      next.phase = 'fading';
      events.push({ kind: 'FadingStarted', frame: nowFrame });
    }
    next.noWorshipperTicks += 1;
    if (next.noWorshipperTicks >= BEING_FADE_TICKS) {
      next.phase = 'vanished';
      events.push({ kind: 'BeingVanished', frame: nowFrame });
    }
    return { state: next, events };
  }

  // 1–4 worshippers: rumor/gossip level — never present, never fading.
  // Worshipping implies a witnessed sighting, so latent becomes rumored.
  if (next.phase === 'latent') {
    next.phase = 'rumored';
    events.push({ kind: 'SightingRumored', frame: nowFrame });
  }
  if (next.phase === 'present') {
    next.phase = 'fading'; // dropped below the present threshold but still worshipping
    next.noWorshipperTicks = 0;
    events.push({ kind: 'FadingStarted', frame: nowFrame });
  }
  return { state: next, events };
}

/** First witnessed sighting: latent → rumored (one seeded opportunity per explorer/day). */
export function recordSighting(state: BeingState, nowFrame: number): { state: BeingState; events: PhaseEvent[] } {
  if (state.phase !== 'latent') return { state, events: [] };
  return { state: { ...state, phase: 'rumored' }, events: [{ kind: 'SightingRumored', frame: nowFrame }] };
}

/** awaken_being: enters rumored and offsets power to at least .2 for 24h. */
export function awakenBeing(state: BeingState, nowFrame: number): BeingState {
  return {
    ...state,
    phase: state.phase === 'vanished' || state.phase === 'latent' ? 'rumored' : state.phase,
    power: Math.max(state.power, AWAKEN_POWER_FLOOR),
    operatorPowerOffset: Math.max(state.operatorPowerOffset, AWAKEN_POWER_FLOOR),
    awakenUntilFrame: nowFrame + AWAKEN_DURATION_TICKS,
  };
}

/** God strength/weakness: ±.2 per command, clamped [−1,1]; persists, never overwritten by faith updates. */
export function applyOperatorPowerOffset(state: BeingState, delta: number): BeingState {
  const step = Math.sign(delta) * OPERATOR_OFFSET_PER_COMMAND;
  const offset = Math.max(-1, Math.min(1, state.operatorPowerOffset + step));
  return { ...state, operatorPowerOffset: offset, operatorOffsetUntilFrame: state.operatorOffsetUntilFrame };
}

/** Wish costs recover .01/day with worshippers present. */
export function recoverWishCosts(state: BeingState, daysWithWorshippers: number): BeingState {
  const recovered = WISH_COST_RECOVERY_PER_DAY * Math.max(0, daysWithWorshippers);
  return { ...state, outstandingWishCosts: Math.max(0, state.outstandingWishCosts - recovered) };
}

// --- Altar (05 §5.4, 06 §6.4) ---

export type AltarVoteInput = {
  funded: boolean;
  siteValid: boolean;
  siteReachable: boolean;
  priestVote: 'for' | 'against' | 'abstain';
  forCount: number;
  againstCount: number;
  quorumMet: boolean;
};

export type AltarVoteResult = { built: boolean; passed: boolean; priestOpposed: boolean; errors: string[] };

/**
 * Ordinary altar construction: funded assembly motion + valid reachable site.
 * The priest holds one equal vote and may oppose, but never vetoes — passage
 * follows the council tally (06 §6.4), construction never forces opposition.
 */
export function resolveAltarVote(vote: AltarVoteInput): AltarVoteResult {
  const errors: string[] = [];
  if (!vote.funded) errors.push('ALTAR_NOT_FUNDED');
  if (!vote.siteValid || !vote.siteReachable) errors.push('ALTAR_SITE_INVALID');
  const passed = errors.length === 0 && vote.quorumMet && vote.forCount > vote.againstCount;
  return {
    built: passed,
    passed,
    priestOpposed: vote.priestVote === 'against',
    errors,
  };
}

export function buildAltar(placeId: string, nowFrame: number): AltarState {
  return { built: true, glow: 0, wishCount: 0, lastOracleTick: null, placeId };
}

// --- Oracle (05 §5.4, 18 §18.1) ---

/** The oracle fires only at the midnight boundary itself (frame ≡ 0 mod 24 on a season-end day). */
export function isOracleBoundary(frame: number): boolean {
  return ORACLE_BOUNDARY_TICKS.includes(frame);
}

/** The narrative request is due at hour 22 of the last day of the season. */
export function isOracleNarrativeDue(frame: number): boolean {
  return ORACLE_BOUNDARY_TICKS.some((boundary) => frame === boundary - (TICKS_PER_DAY - ORACLE_NARRATIVE_HOUR));
}

export const ORACLE_TEMPLATE_LINE = 'What was, is. What is, shall be. The edge remembers.';

export type OracleUtterance = { spoken: boolean; text: string | null; template: boolean; frame: number };

/**
 * One oracle utterance at the midnight boundary when at least one worshipper
 * is present at the altar. If the narrative request is not ready, the template
 * line is used. Otherwise the being stays silent that season.
 */
export function oracleAtBoundary(frame: number, worshipperPresentAtAltar: boolean, narrativeReady: boolean): OracleUtterance {
  if (!isOracleBoundary(frame) || !worshipperPresentAtAltar) {
    return { spoken: false, text: null, template: false, frame };
  }
  if (narrativeReady) {
    return { spoken: true, text: null, template: false, frame }; // model narrative fills text at issue time
  }
  return { spoken: true, text: ORACLE_TEMPLATE_LINE, template: true, frame };
}

/**
 * Late prose cannot create a later oracle: an utterance delivered after the
 * boundary frame is discarded — the decision was fixed at midnight.
 */
export function deliverLateOracleProse(proseArrivalFrame: number, boundaryFrame: number, text: string): OracleUtterance {
  if (proseArrivalFrame > boundaryFrame) {
    return { spoken: false, text: null, template: false, frame: proseArrivalFrame };
  }
  return { spoken: true, text, template: false, frame: proseArrivalFrame };
}

// --- Wishes (05 §5.4) ---

export type WishType = 'rain' | 'healing' | 'reunion' | 'prosperity' | 'malice';

export type WishRequest = {
  type: WishType;
  petitionerId: string;
  frame: number;
  targetId?: string; // required for malice
  lostChildId?: string; // required for reunion
};

export type WishContext = {
  being: BeingState;
  phase: BeingPhase;
  population: number;
  activeFaith: number;
  outstandingWishCosts: number;
  petitionerHealth?: number;
  petitionerEnergy?: number;
  petitionerShadow?: number;
  targetHealth?: number;
  targetExists?: boolean;
  lostChildExists?: boolean;
  abandonedStoreGrain?: number;
  maliceAlreadyUsed?: boolean;
  rngNext?: () => number;
};

export type WishOutcome = {
  granted: boolean;
  errors: string[];
  effects: {
    rain24h?: boolean;
    floodRiskMultiplier?: number;
    healthDelta?: number;
    energyDelta?: number;
    shadowDelta?: number;
    conscienceSeverity?: number;
    grainTransferred?: number;
    childRelocated?: boolean;
    sicknessExposure?: boolean;
    lightningStrike?: boolean;
    targetKilled?: boolean;
    targetFear?: boolean;
  };
  powerSpent: number;
  newOutstandingWishCosts: number;
};

/**
 * Typed petition, never prose interpretation. Requires present phase,
 * power ≥ .2, one wish per day; spends .2 power. Outcomes are rule-defined:
 * good and double-edged, never model-chosen deaths.
 */
export function grantWish(request: WishRequest, ctx: WishContext): WishOutcome {
  const errors: string[] = [];
  const effects: WishOutcome['effects'] = {};

  if (ctx.phase !== 'present') errors.push('BEING_NOT_PRESENT');
  const power = computePower(ctx.activeFaith, ctx.population, ctx.outstandingWishCosts);
  if (power < WISH_POWER_MIN) errors.push('POWER_TOO_LOW');
  if (ctx.being.lastWishFrame !== null && request.frame - ctx.being.lastWishFrame < TICKS_PER_DAY) {
    errors.push('WISH_ALREADY_GRANTED_TODAY');
  }
  if (request.type === 'malice' && ctx.maliceAlreadyUsed) errors.push('MALICE_ONCE_ONLY');

  if (request.type === 'reunion' && !ctx.lostChildExists) errors.push('NO_LOST_CHILD');
  if (request.type === 'malice' && (!ctx.targetExists || request.targetId === undefined)) errors.push('NO_TARGET');
  if (request.type === 'prosperity' && (ctx.abandonedStoreGrain ?? 0) <= 0) errors.push('NO_ABANDONED_STORE');

  if (errors.length > 0) {
    return { granted: false, errors, effects, powerSpent: 0, newOutstandingWishCosts: ctx.outstandingWishCosts };
  }

  switch (request.type) {
    case 'rain':
      effects.rain24h = true;
      effects.floodRiskMultiplier = 2;
      break;
    case 'healing':
      effects.healthDelta = HEALING_HEALTH;
      effects.energyDelta = HEALING_CASTER_ENERGY;
      break;
    case 'reunion':
      effects.childRelocated = true;
      effects.sicknessExposure = true;
      break;
    case 'prosperity': {
      const available = ctx.abandonedStoreGrain ?? 0;
      effects.grainTransferred = Math.min(PROSPERITY_MAX_TRANSFER, available); // no minting
      break;
    }
    case 'malice': {
      effects.targetFear = true;
      let targetHealth = (ctx.targetHealth ?? 100) + MALICE_HEALTH;
      const roll = ctx.rngNext ? ctx.rngNext() : 1;
      if (roll < MALICE_LIGHTNING_CHANCE) {
        targetHealth += MALICE_LIGHTNING_HEALTH; // seeded lightning, can kill
        effects.lightningStrike = true;
      }
      effects.targetKilled = targetHealth <= 0;
      effects.shadowDelta = MALICE_SHADOW;
      effects.conscienceSeverity = MALICE_CONSCIENCE_SEVERITY;
      break;
    }
  }

  return {
    granted: true,
    errors: [],
    effects,
    powerSpent: WISH_POWER_COST,
    newOutstandingWishCosts: ctx.outstandingWishCosts + WISH_POWER_COST,
  };
}

// --- Priest scheduling (05 §5.4, 06 §6.x) ---

export type PriestScheduleState = {
  arrivalFired: boolean;
  oldPriestRetired: boolean;
};

/**
 * A new priest arrives once at year 2 day 1 or when faith share ≥ .2,
 * whichever comes first; retires the old priest's role without killing them.
 * The arrival is scheduled exactly once per world.
 */
export function checkPriestArrival(state: PriestScheduleState, nowFrame: number, faithShare: number): { arrived: boolean; state: PriestScheduleState } {
  if (state.arrivalFired) return { arrived: false, state };
  const due = nowFrame >= PRIEST_ARRIVAL_FRAME || faithShare >= FAITH_SHARE_PRIEST_THRESHOLD;
  if (!due) return { arrived: false, state };
  return {
    arrived: true,
    state: { arrivalFired: true, oldPriestRetired: true }, // role retired, not killed
  };
}

// --- Scenario priest visits (Rafael/Bartmäus: moods display-only, depart 7 days) ---

export type ScenarioPriestVisit = {
  name: 'Rafael' | 'Bartmäus';
  startFrame: number;
  moodDisplay: string; // display-only; never core state
};

/** Mood updates are presentation: the core visit state is unchanged. */
export function updateScenarioPriestMood(visit: ScenarioPriestVisit, mood: string): ScenarioPriestVisit {
  void mood;
  return visit; // moods live in prose only
}

export function scenarioPriestDeparts(visit: ScenarioPriestVisit, nowFrame: number): boolean {
  return nowFrame - visit.startFrame >= SCENARIO_PRIEST_VISIT_TICKS;
}

// --- Fade visibility (13 §13.8: vanished with visible fade) ---

export type FadeRecord = {
  vanishedFrame: number;
  altarRemains: true; // the altar remains as a physical ruin
  chronicleEntry: string;
};

export function recordVanishing(state: BeingState, nowFrame: number): FadeRecord | null {
  if (state.phase !== 'vanished') return null;
  return {
    vanishedFrame: nowFrame,
    altarRemains: true,
    chronicleEntry: `the being faded beyond the forest edge at tick ${nowFrame}; the altar stands empty`,
  };
}
