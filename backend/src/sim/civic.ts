import '../../../shared/contracts/index.ts';
import { taxRemainder } from './ledger.ts';

/**
 * 06 §6.4/6.5/6.7, 20 §20.5/20.12: civic systems — bounded equal adult vote
 * sessions, tax collection with exact remainders and no negative balances,
 * material-reserved wolf hunts and festivals with garlands/feast/parade/
 * chronicle. Funds and materials are reserved before execution; nothing is
 * free (no food → no feast).
 */

// --- Council (06 §6.4) ---

export const COUNCIL_PERIOD_TICKS = 7 * 24; // session every 7 sim days
export const MAX_MOTIONS_PER_SESSION = 3;
export const SESSION_HOURS = 2;

export type Voter = {
  id: string;
  ageYears: number;
  alive: boolean;
  isPriest: boolean;
  sociability?: number;
};

export type Ballot = { motionId: string; voterId: string; vote: 'for' | 'against' | 'abstain'; submitted: boolean };

export type CouncilSession = {
  id: string;
  openedFrame: number;
  eligibleAdultIds: string[]; // frozen at open; births never expand the denominator
  motions: string[];
  ballots: Ballot[];
  status: 'open' | 'collecting' | 'tallied';
};

export type MotionTally = {
  motionId: string;
  for: number;
  against: number;
  abstainSubmitted: number;
  missing: number;
  quorumMet: boolean;
  passed: boolean;
};

export const isCouncilDue = (frameTick: number): boolean => frameTick % COUNCIL_PERIOD_TICKS === 0;

/** All living adults ≥18; the priest holds one equal vote, no weighted seats. */
export function eligibleElectorate(voters: Voter[]): string[] {
  return voters
    .filter((v) => v.alive && v.ageYears >= 18)
    .map((v) => v.id)
    .sort();
}

/** Quorum = ceil(.5 × eligibleAdults) → 112 adults ⇒ 56. */
export const quorumOf = (eligibleCount: number): number => Math.ceil(0.5 * eligibleCount);

export function openCouncilSession(frameTick: number, voters: Voter[], motions: string[]): CouncilSession | null {
  if (motions.length === 0 || motions.length > MAX_MOTIONS_PER_SESSION) return null;
  return {
    id: `council-${frameTick}`,
    openedFrame: frameTick,
    eligibleAdultIds: eligibleElectorate(voters),
    motions: [...motions],
    ballots: [],
    status: 'open',
  };
}

/** Phase 4 collection: store ballots; duplicates by motion+voter keep the last. */
export function collectBallots(session: CouncilSession, ballots: Ballot[]): CouncilSession {
  const byKey = new Map<string, Ballot>();
  for (const b of session.ballots) byKey.set(`${b.motionId}:${b.voterId}`, b);
  for (const b of ballots) byKey.set(`${b.motionId}:${b.voterId}`, b);
  return { ...session, ballots: [...byKey.values()], status: 'collecting' };
}

/**
 * Closing phase 9 tally: submitted abstentions count toward quorum; missing/
 * nonparticipating ballots do not, even if stored as abstain. Pass for >
 * against with quorum; ties fail.
 */
export function tallyCouncil(session: CouncilSession): MotionTally[] {
  const eligible = new Set(session.eligibleAdultIds);
  const quorum = quorumOf(session.eligibleAdultIds.length);
  return session.motions.map((motionId) => {
    const mine = session.ballots.filter((b) => b.motionId === motionId && b.submitted && eligible.has(b.voterId));
    const forCount = mine.filter((b) => b.vote === 'for').length;
    const againstCount = mine.filter((b) => b.vote === 'against').length;
    const abstainSubmitted = mine.filter((b) => b.vote === 'abstain').length;
    const submitted = mine.length;
    const missing = Math.max(0, session.eligibleAdultIds.length - submitted);
    const quorumMet = submitted >= quorum;
    return {
      motionId,
      for: forCount,
      against: againstCount,
      abstainSubmitted,
      missing,
      quorumMet,
      passed: quorumMet && forCount > againstCount,
    };
  });
}

/** Participation p = clamp(.5 + .3·sociability − .3·urgentNeed, 0, 1), once per session. */
export function participationProbability(sociability: number, urgentNeed: number): number {
  return Math.max(0, Math.min(1, 0.5 + 0.3 * sociability - 0.3 * urgentNeed));
}

/** Dissent metric: share of votes against the majority. */
export function dissentShare(forCount: number, againstCount: number): number {
  const total = forCount + againstCount;
  return total === 0 ? 0 : againstCount / total;
}

// --- Tax collection (20 §20.5/20.12) ---

export const HEAD_TAX_PFENNIG = 10;

export function collectHeadTax(taxpayerIds: string[], exemptIds: Set<string>):
  { collectedPfennig: number; exemptedIds: string[] } {
  const exempted = taxpayerIds.filter((id) => exemptIds.has(id)).sort();
  const exemptSet = new Set(exempted);
  const taxable = taxpayerIds.filter((id) => !exemptSet.has(id));
  return { collectedPfennig: taxable.length * HEAD_TAX_PFENNIG, exemptedIds: exempted };
}

/**
 * Income tax with the persisted integer remainder r ∈ [0,9999]:
 * n = x·rate + r; liability += floor(n/10000); keep n mod 10000.
 * Gifts/inheritance/internal pooling are not taxable receipts.
 */
export function collectIncomeTax(receiptPfennig: number, rateBasisPoints: number, previousRemainder: number):
  { liabilityPfennig: number; remainder: number } {
  return taxRemainder(receiptPfennig, rateBasisPoints, previousRemainder);
}

/** Refusal does not erase debt and balances never go negative. */
export function applyTaxPayment(balancePfennig: number, liabilityPfennig: number):
  { paidPfennig: number; newBalancePfennig: number; remainingLiabilityPfennig: number } {
  const paid = Math.min(Math.max(0, balancePfennig), Math.max(0, liabilityPfennig));
  return {
    paidPfennig: paid,
    newBalancePfennig: balancePfennig - paid,
    remainingLiabilityPfennig: liabilityPfennig - paid,
  };
}

// --- Material-reserved wolf hunt (06 §6.7) ---

export const HUNT_MAX_VOLUNTEERS = 10;
export const HUNT_WAGE_PFENNIG_DEFAULT = 100;
export const HUNT_INJURY_RATE = 0.01;
export const HUNT_INJURY_RATE_WINTER = 0.02;

export type HuntMotion = { id: string; volunteers: string[]; wagePfennigPerHead?: number };
export type HuntResources = { spearsAvailable: number; wagesAvailablePfennig: number };
export type HuntReservation = {
  id: string;
  volunteers: string[];
  spearsReserved: number;
  wagesReservedPfennig: number;
};

/** Funding/material checks apply even after a yes vote: reserve before execution. */
export function reserveHunt(motion: HuntMotion, resources: HuntResources):
  { ok: boolean; errors: string[]; reservation: HuntReservation | null } {
  const errors: string[] = [];
  if (motion.volunteers.length === 0) errors.push('HUNT_NO_VOLUNTEERS');
  if (motion.volunteers.length > HUNT_MAX_VOLUNTEERS) errors.push('HUNT_OVER_CAP');
  const wages = motion.wagePfennigPerHead ?? HUNT_WAGE_PFENNIG_DEFAULT;
  const wagesNeeded = motion.volunteers.length * wages;
  if (motion.volunteers.length > resources.spearsAvailable) errors.push('HUNT_SPEARS_UNAVAILABLE');
  if (wagesNeeded > resources.wagesAvailablePfennig) errors.push('HUNT_WAGES_UNAVAILABLE');
  if (errors.length > 0) return { ok: false, errors, reservation: null };
  return {
    ok: true,
    errors: [],
    reservation: {
      id: motion.id,
      volunteers: [...motion.volunteers],
      spearsReserved: motion.volunteers.length, // one spear each
      wagesReservedPfennig: wagesNeeded,
    },
  };
}

/** .01 injury per trip, .02 in winter; deterministic on the seeded stream. */
export function executeHunt(reservation: HuntReservation, rngNext: () => number, isWinter: boolean):
  { injuries: number; rate: number } {
  const rate = isWinter ? HUNT_INJURY_RATE_WINTER : HUNT_INJURY_RATE;
  let injuries = 0;
  for (const _volunteer of reservation.volunteers) {
    if (rngNext() < rate) injuries++;
  }
  return { injuries, rate };
}

// --- Festival (06 §6.5) ---

export const FESTIVAL_MAX_TALER = 159;
export const PFENNIG_PER_TALER = 100;
export const FESTIVAL_MAX_GARLANDS = 25;
export const FESTIVAL_MAX_RUNNERS = 5;
export const FESTIVAL_HOURS = 6;
export const PARADE_HOURS = 1;
export const GARLAND_DAYS = 1;
export const GARLAND_HOURS = GARLAND_DAYS * 24;

export type FestivalRunner = { id: string; skill: number; energy: number };
export type Point2 = { x: number; z: number };

export type FestivalPlanInput = {
  treasuryPfennig: number;
  attendeeCount: number;
  breadStockUnits: number;
  pricePerBreadPfennig: number;
  houses: string[];
  runners: FestivalRunner[];
  frameTick: number;
  paradeRoute: Point2[] | null;
};

export type FestivalReservation = {
  budgetPfennig: number;
  breadUnits: number;
  breadFromStock: number;
  breadToPurchase: number;
};

export type FestivalPlan = {
  ok: boolean;
  errors: string[];
  reservation: FestivalReservation | null;
  garlandHouseIds: string[];
  paradeRoute: Point2[] | null;
  paradeHours: number;
  durationHours: number;
  frameTick: number;
  raceWinnerId: string | null;
};

/**
 * Seeded skill/energy score selects the winner among ≤5 consenting runners;
 * ties break by ID (lowest first, strict improvement keeps it).
 */
export function raceWinner(runners: FestivalRunner[], rngNext: () => number): string | null {
  const capped = [...runners].sort((a, b) => a.id.localeCompare(b.id)).slice(0, FESTIVAL_MAX_RUNNERS);
  if (capped.length === 0) return null;
  let best: { id: string; score: number } | null = null;
  for (const runner of capped) {
    const score = runner.skill + runner.energy + rngNext() * 0.5;
    if (!best || score > best.score) best = { id: runner.id, score };
  }
  return best!.id;
}

/**
 * Reserve up to 159 Talers and one bread per attendee, purchasing missing
 * bread from actual stock/imports. No funds/stock → reject, not free meals.
 */
export function planFestival(input: FestivalPlanInput, rngNext: () => number): FestivalPlan {
  const errors: string[] = [];
  const capPfennig = FESTIVAL_MAX_TALER * PFENNIG_PER_TALER;
  const breadFromStock = Math.min(input.breadStockUnits, input.attendeeCount);
  const breadToPurchase = input.attendeeCount - breadFromStock;
  const purchaseCost = breadToPurchase * input.pricePerBreadPfennig;

  if (purchaseCost > input.treasuryPfennig) errors.push('FESTIVAL_NO_FUNDS');
  if (purchaseCost > capPfennig) errors.push('FESTIVAL_BREAD_OVER_BUDGET_CAP');
  if (input.attendeeCount <= 0) errors.push('FESTIVAL_NO_ATTENDEES');
  const paradeValid = input.paradeRoute !== null && input.paradeRoute.length >= 2;
  if (!paradeValid) errors.push('FESTIVAL_NO_VALID_PARADE_ROUTE');

  if (errors.length > 0) {
    return {
      ok: false, errors, reservation: null, garlandHouseIds: [],
      paradeRoute: input.paradeRoute, paradeHours: PARADE_HOURS, durationHours: FESTIVAL_HOURS,
      frameTick: input.frameTick, raceWinnerId: null,
    };
  }

  const garlandHouseIds = [...input.houses].sort().slice(0, FESTIVAL_MAX_GARLANDS);
  return {
    ok: true,
    errors: [],
    reservation: {
      budgetPfennig: purchaseCost,
      breadUnits: input.attendeeCount,
      breadFromStock,
      breadToPurchase,
    },
    garlandHouseIds,
    paradeRoute: input.paradeRoute,
    paradeHours: PARADE_HOURS,
    durationHours: FESTIVAL_HOURS,
    frameTick: input.frameTick,
    raceWinnerId: raceWinner(input.runners, rngNext),
  };
}

export type FestivalLedger = {
  treasuryPfennig: number;
  breadStockUnits: number;
  pricePerBreadPfennig: number;
};

export type FestivalExecution = {
  ok: boolean;
  errors: string[];
  garlands: { houseId: string; untilTick: number }[];
  feast: { attendees: number; breadConsumed: number; costPfennig: number } | null;
  parade: { hours: number; routeValid: boolean } | null;
  chronicleEntries: { kind: 'festival'; frameTick: number; agentIds: string[] }[];
  treasury: { before: number; reserved: number; spent: number; released: number; after: number };
  bread: { before: number; purchased: number; consumed: number; after: number };
};

/**
 * Execute a planned festival: reserve, then spend. The meal consumes reserved
 * bread; the ledger conserves (before − spent + released = after).
 */
export function executeFestival(plan: FestivalPlan, ledger: FestivalLedger): FestivalExecution {
  if (!plan.ok || !plan.reservation) {
    return {
      ok: false, errors: plan.errors, garlands: [], feast: null, parade: null, chronicleEntries: [],
      treasury: { before: ledger.treasuryPfennig, reserved: 0, spent: 0, released: 0, after: ledger.treasuryPfennig },
      bread: { before: ledger.breadStockUnits, purchased: 0, consumed: 0, after: ledger.breadStockUnits },
    };
  }
  const reservation = plan.reservation;
  const reserved = reservation.budgetPfennig;
  if (reserved > ledger.treasuryPfennig) {
    return {
      ok: false, errors: ['FESTIVAL_NO_FUNDS'], garlands: [], feast: null, parade: null, chronicleEntries: [],
      treasury: { before: ledger.treasuryPfennig, reserved: 0, spent: 0, released: 0, after: ledger.treasuryPfennig },
      bread: { before: ledger.breadStockUnits, purchased: 0, consumed: 0, after: ledger.breadStockUnits },
    };
  }

  // Reservation converts to spend on completion (purchase of missing bread).
  const spent = reserved;
  const released = 0;
  const treasuryAfter = ledger.treasuryPfennig - spent + released;

  const purchased = reservation.breadToPurchase;
  const consumed = reservation.breadUnits;
  const breadAfter = ledger.breadStockUnits - reservation.breadFromStock + purchased - consumed;

  return {
    ok: true,
    errors: [],
    garlands: plan.garlandHouseIds.map((houseId) => ({ houseId, untilTick: plan.frameTick + GARLAND_HOURS })),
    feast: { attendees: consumed, breadConsumed: consumed, costPfennig: spent },
    parade: { hours: plan.paradeHours, routeValid: plan.paradeRoute !== null && plan.paradeRoute.length >= 2 },
    chronicleEntries: [{ kind: 'festival', frameTick: plan.frameTick, agentIds: [] }],
    treasury: { before: ledger.treasuryPfennig, reserved, spent, released, after: treasuryAfter },
    bread: { before: ledger.breadStockUnits, purchased, consumed, after: breadAfter },
  };
}

/** Cancellation releases the unused remainder of a reservation. */
export function releaseFestivalReservation(plan: FestivalPlan, spentPfennig: number): number {
  if (!plan.reservation) return 0;
  return Math.max(0, plan.reservation.budgetPfennig - Math.max(0, spentPfennig));
}
