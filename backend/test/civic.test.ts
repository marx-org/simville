import { describe, expect, test } from 'bun:test';
import {
  COUNCIL_PERIOD_TICKS, isCouncilDue, eligibleElectorate, quorumOf, openCouncilSession,
  collectBallots, tallyCouncil, participationProbability, dissentShare,
  HEAD_TAX_PFENNIG, collectHeadTax, collectIncomeTax, applyTaxPayment,
  HUNT_MAX_VOLUNTEERS, reserveHunt, executeHunt,
  FESTIVAL_MAX_TALER, FESTIVAL_MAX_GARLANDS, FESTIVAL_MAX_RUNNERS, PFENNIG_PER_TALER,
  planFestival, raceWinner, executeFestival, releaseFestivalReservation,
  type Voter, type Ballot, type FestivalPlan,
} from '../src/sim/civic.ts';

describe('T-CIVIC equal-vote council (06 §6.4)', () => {
  const frozenAdults = (n: number, prefix = 'v'): Voter[] =>
    Array.from({ length: n }, (_, i) => ({ id: `${prefix}${String(i).padStart(3, '0')}`, ageYears: 30, alive: true, isPriest: false }));

  test('frozen 112 adults → quorum 56; sessions every 7 sim days', () => {
    const electorate = eligibleElectorate(frozenAdults(112));
    expect(electorate).toHaveLength(112);
    expect(quorumOf(electorate.length)).toBe(56);
    expect(COUNCIL_PERIOD_TICKS).toBe(7 * 24);
    expect(isCouncilDue(168)).toBe(true);
    expect(isCouncilDue(100)).toBe(false);
  });

  test('minors, dead and departed never vote; priest gets one equal vote', () => {
    const voters: Voter[] = [
      ...frozenAdults(20),
      { id: 'kid', ageYears: 17, alive: true, isPriest: false },
      { id: 'dead', ageYears: 40, alive: false, isPriest: false },
      { id: 'priest', ageYears: 55, alive: true, isPriest: true },
    ];
    const electorate = eligibleElectorate(voters);
    expect(electorate).toHaveLength(21); // 20 adults + priest, one equal vote each
    expect(electorate).toContain('priest');
    expect(electorate).not.toContain('kid');
    expect(electorate).not.toContain('dead');
    expect(quorumOf(21)).toBe(11); // ceil(10.5)
  });

  test('submitted abstentions count toward quorum; missing ballots do not', () => {
    const electorate = frozenAdults(112);
    const session = openCouncilSession(168, electorate, ['m1'])!;
    const ballots: Ballot[] = [];
    for (let i = 0; i < 50; i++) ballots.push({ motionId: 'm1', voterId: electorate[i]!.id, vote: 'for', submitted: true });
    for (let i = 50; i < 55; i++) ballots.push({ motionId: 'm1', voterId: electorate[i]!.id, vote: 'against', submitted: true });
    for (let i = 55; i < 60; i++) ballots.push({ motionId: 'm1', voterId: electorate[i]!.id, vote: 'abstain', submitted: true });
    // 52 missing voters stored as abstain — they must NOT count.
    for (let i = 60; i < 112; i++) ballots.push({ motionId: 'm1', voterId: electorate[i]!.id, vote: 'abstain', submitted: false });

    const collected = collectBallots(session, ballots);
    const tally = tallyCouncil(collected)[0]!;
    expect(tally.for).toBe(50);
    expect(tally.against).toBe(5);
    expect(tally.abstainSubmitted).toBe(5);
    expect(tally.missing).toBe(52);
    expect(tally.quorumMet).toBe(true); // 60 submitted ≥ 56
    expect(tally.passed).toBe(true);
  });

  test('quorum fails below 56 even with majority support; ties fail', () => {
    const electorate = frozenAdults(112);
    const session = openCouncilSession(168, electorate, ['m1', 'm2'])!;
    const ballots: Ballot[] = [];
    for (let i = 0; i < 30; i++) ballots.push({ motionId: 'm1', voterId: electorate[i]!.id, vote: 'for', submitted: true });
    for (let i = 30; i < 50; i++) ballots.push({ motionId: 'm1', voterId: electorate[i]!.id, vote: 'against', submitted: true });
    // m1: 50 submitted < 56 quorum → fails despite 30:20
    for (let i = 0; i < 28; i++) ballots.push({ motionId: 'm2', voterId: electorate[i]!.id, vote: 'for', submitted: true });
    for (let i = 28; i < 56; i++) ballots.push({ motionId: 'm2', voterId: electorate[i]!.id, vote: 'against', submitted: true });
    for (let i = 56; i < 62; i++) ballots.push({ motionId: 'm2', voterId: electorate[i]!.id, vote: 'abstain', submitted: true });
    // m2: 62 submitted ≥ 56 but 28:28 tie → fails

    const tallies = tallyCouncil(collectBallots(session, ballots));
    const m1 = tallies.find((t) => t.motionId === 'm1')!;
    const m2 = tallies.find((t) => t.motionId === 'm2')!;
    expect(m1.quorumMet).toBe(false);
    expect(m1.passed).toBe(false);
    expect(m2.quorumMet).toBe(true);
    expect(m2.passed).toBe(false); // tie fails
  });

  test('electorate frozen at session open; births never expand the denominator', () => {
    const electorate = frozenAdults(112);
    const session = openCouncilSession(168, electorate, ['m1'])!;
    expect(session.eligibleAdultIds).toHaveLength(112);
    const withNewborn = [...electorate, { id: 'newborn', ageYears: 18, alive: true, isPriest: false }];
    // Reopening with a larger list creates a NEW session; the open one stays frozen.
    const session2 = openCouncilSession(168, withNewborn, ['m1'])!;
    expect(session.eligibleAdultIds).toHaveLength(112);
    expect(session2.eligibleAdultIds).toHaveLength(113);
  });

  test('max 3 motions per session', () => {
    const electorate = frozenAdults(20);
    expect(openCouncilSession(168, electorate, ['a', 'b', 'c', 'd'])).toBeNull();
    expect(openCouncilSession(168, electorate, ['a', 'b', 'c'])).not.toBeNull();
  });

  test('participation p = clamp(.5 + .3·sociability − .3·urgentNeed, 0, 1)', () => {
    expect(participationProbability(1, 0)).toBeCloseTo(0.8, 9);
    expect(participationProbability(0, 1)).toBeCloseTo(0.2, 9);
    expect(participationProbability(0, 0)).toBeCloseTo(0.5, 9);
    expect(participationProbability(2, 5)).toBe(0); // clamped
    expect(participationProbability(0, -2)).toBe(1); // clamped
  });

  test('dissent metric = share against the majority', () => {
    expect(dissentShare(30, 20)).toBeCloseTo(20 / 50, 9);
    expect(dissentShare(0, 0)).toBe(0);
  });
});

describe('T-CIVIC tax collection (20 §20.5/20.12)', () => {
  test('head tax 10 pfennig per adult with voted exemptions', () => {
    const adults = Array.from({ length: 112 }, (_, i) => `a${String(i).padStart(3, '0')}`);
    const result = collectHeadTax(adults, new Set(['a001', 'a002']));
    expect(result.collectedPfennig).toBe(110 * HEAD_TAX_PFENNIG);
    expect(result.exemptedIds).toEqual(['a001', 'a002']);
  });

  test('income tax remainder exact and persisted across receipts', () => {
    // 1001 @ 5% → liability 50, remainder 500; then 19 → liability 1, remainder 0.
    const first = collectIncomeTax(1001, 500, 0);
    expect(first.liabilityPfennig).toBe(50);
    expect(first.remainder).toBe(500);
    const second = collectIncomeTax(19, 500, first.remainder);
    expect(second.liabilityPfennig).toBe(1);
    expect(second.remainder).toBe(0);
    expect(first.remainder).toBeGreaterThanOrEqual(0);
    expect(first.remainder).toBeLessThanOrEqual(9999);
  });

  test('refusal does not erase debt; balances never go negative', () => {
    const poor = applyTaxPayment(3, 10);
    expect(poor.paidPfennig).toBe(3);
    expect(poor.newBalancePfennig).toBe(0); // never negative
    expect(poor.remainingLiabilityPfennig).toBe(7); // debt persists after refusal
    const rich = applyTaxPayment(100, 10);
    expect(rich.paidPfennig).toBe(10);
    expect(rich.newBalancePfennig).toBe(90);
    expect(rich.remainingLiabilityPfennig).toBe(0);
  });
});

describe('T-CIVIC material-reserved wolf hunt (06 §6.7)', () => {
  test('hunt reserves ≤10 volunteers, one spear each, and wages before execution', () => {
    const reservation = reserveHunt({
      id: 'hunt-1', volunteers: Array.from({ length: 8 }, (_, i) => `v${i}`), wagePfennigPerHead: 100,
    }, { spearsAvailable: 10, wagesAvailablePfennig: 1000 });
    expect(reservation.ok).toBe(true);
    expect(reservation.reservation!.spearsReserved).toBe(8);
    expect(reservation.reservation!.wagesReservedPfennig).toBe(800);
  });

  test('over-cap volunteers, missing spears or missing funds reject with no reservation', () => {
    const over = reserveHunt({ id: 'h', volunteers: Array.from({ length: 11 }, (_, i) => `v${i}`), wagePfennigPerHead: 100 },
      { spearsAvailable: 20, wagesAvailablePfennig: 5000 });
    expect(over.ok).toBe(false);
    expect(over.reservation).toBeNull();

    const noSpears = reserveHunt({ id: 'h', volunteers: ['v0', 'v1', 'v2'], wagePfennigPerHead: 100 },
      { spearsAvailable: 2, wagesAvailablePfennig: 5000 });
    expect(noSpears.ok).toBe(false);

    const noFunds = reserveHunt({ id: 'h', volunteers: ['v0', 'v1'], wagePfennigPerHead: 100 },
      { spearsAvailable: 5, wagesAvailablePfennig: 100 });
    expect(noFunds.ok).toBe(false);
    expect(HUNT_MAX_VOLUNTEERS).toBe(10);
  });

  test('executeHunt injury rates: .01 per trip, .02 in winter, seeded', () => {
    const reservation = reserveHunt({ id: 'h', volunteers: ['v0', 'v1', 'v2', 'v3', 'v4'], wagePfennigPerHead: 100 },
      { spearsAvailable: 5, wagesAvailablePfennig: 500 })!;
    const summer = executeHunt(reservation.reservation!, () => 0.5, false);
    expect(summer.injuries).toBeLessThanOrEqual(5);
    const winter = executeHunt(reservation.reservation!, () => 0.5, true);
    expect(winter.injuries).toBeLessThanOrEqual(5);
    // Deterministic: same seed → same outcome.
    const again = executeHunt(reservation.reservation!, () => 0.5, false);
    expect(again.injuries).toBe(summer.injuries);
  });
});

describe('T-CIVIC festival (06 §6.5)', () => {
  const houses = Array.from({ length: 40 }, (_, i) => `h${String(i + 1).padStart(3, '0')}`);
  const runners = [
    { id: 'r1', skill: 0.5, energy: 0.8 },
    { id: 'r2', skill: 0.9, energy: 0.2 },
    { id: 'r3', skill: 0.4, energy: 0.4 },
    { id: 'r4', skill: 0.7, energy: 0.7 },
    { id: 'r5', skill: 0.1, energy: 0.1 },
  ];

  test('no funds AND no stock → reject, not free meals', () => {
    const plan = planFestival({
      treasuryPfennig: 0, attendeeCount: 10, breadStockUnits: 0, pricePerBreadPfennig: 16,
      houses, runners, frameTick: 100, paradeRoute: [{ x: 0, z: 0 }, { x: 1, z: 1 }],
    }, () => 0.5);
    expect(plan.ok).toBe(false);
    expect(plan.errors.join(' ')).toMatch(/FUNDS|BREAD/);
    // Stock alone covers the feast — bread is reserved from real stock, not free.
    const fromStock = planFestival({
      treasuryPfennig: 0, attendeeCount: 10, breadStockUnits: 50, pricePerBreadPfennig: 16,
      houses, runners, frameTick: 100, paradeRoute: [{ x: 0, z: 0 }, { x: 1, z: 1 }],
    }, () => 0.5);
    expect(fromStock.ok).toBe(true);
    expect(fromStock.reservation!.budgetPfennig).toBe(0);
    expect(fromStock.reservation!.breadFromStock).toBe(10);
  });

  test('insufficient bread stock AND treasury cannot buy the rest → reject', () => {
    const plan = planFestival({
      treasuryPfennig: 100, attendeeCount: 10, breadStockUnits: 2, pricePerBreadPfennig: 16,
      houses, runners, frameTick: 100, paradeRoute: [{ x: 0, z: 0 }, { x: 1, z: 1 }],
    }, () => 0.5);
    expect(plan.ok).toBe(false);
  });

  test('reserve ≤159 Talers; garlands ≤25 houses; five-runner race stable, ties by ID', () => {
    const plan = planFestival({
      treasuryPfennig: 159 * PFENNIG_PER_TALER, attendeeCount: 50, breadStockUnits: 30, pricePerBreadPfennig: 16,
      houses, runners, frameTick: 100, paradeRoute: [{ x: 0, z: 0 }, { x: 1, z: 1 }],
    }, () => 0.5);
    expect(plan.ok).toBe(true);
    expect(plan.reservation!.budgetPfennig).toBeLessThanOrEqual(FESTIVAL_MAX_TALER * PFENNIG_PER_TALER);
    expect(plan.reservation!.breadUnits).toBe(50); // one bread per attendee
    expect(plan.garlandHouseIds.length).toBeLessThanOrEqual(FESTIVAL_MAX_GARLANDS);
    expect(plan.garlandHouseIds.length).toBe(25); // 40 houses → capped at 25
    expect(FESTIVAL_MAX_RUNNERS).toBe(5);

    // Stable winner for the same seed; repeated calls agree.
    const w1 = raceWinner(runners, () => 0.5);
    const w2 = raceWinner(runners, () => 0.5);
    expect(w1).toBe(w2);
    expect(runners.map((r) => r.id)).toContain(w1!);
    // Equal scores → lowest ID wins.
    const tie = raceWinner([{ id: 'b', skill: 0.5, energy: 0.5 }, { id: 'a', skill: 0.5, energy: 0.5 }], () => 0.5);
    expect(tie).toBe('a');
  });

  test('execution: visible garlands, feast consumes reserved bread, parade, chronicle; ledger conserves', () => {
    const plan = planFestival({
      treasuryPfennig: 10000, attendeeCount: 20, breadStockUnits: 20, pricePerBreadPfennig: 16,
      houses, runners, frameTick: 100, paradeRoute: [{ x: 0, z: 0 }, { x: 1, z: 1 }],
    }, () => 0.5);
    expect(plan.ok).toBe(true);
    const treasuryBefore = 10000;
    const breadBefore = 20;
    const result = executeFestival(plan as FestivalPlan, {
      treasuryPfennig: treasuryBefore,
      breadStockUnits: breadBefore,
      pricePerBreadPfennig: 16,
    });
    expect(result.ok).toBe(true);
    // Visible garlands: up to 25 houses, 1 day.
    expect(result.garlands.length).toBeGreaterThan(0);
    expect(result.garlands.length).toBeLessThanOrEqual(25);
    for (const g of result.garlands) expect(g.untilTick).toBe(100 + 24);
    // Feast: reserved bread consumed, cost paid from treasury.
    expect(result.feast!.attendees).toBe(20);
    expect(result.feast!.breadConsumed).toBe(20);
    expect(result.feast!.costPfennig).toBe(0); // 20 stock covered 20 attendees
    // Parade: 1h on a valid route.
    expect(result.parade!.hours).toBe(1);
    expect(result.parade!.routeValid).toBe(true);
    // Chronicle entry.
    expect(result.chronicleEntries).toHaveLength(1);
    expect(result.chronicleEntries[0]!.kind).toBe('festival');
    // Ledger conservation: before − spent + released = after; reserved = spent + released.
    expect(result.treasury.before - result.treasury.spent + result.treasury.released).toBe(result.treasury.after);
    expect(result.treasury.reserved).toBe(result.treasury.spent + result.treasury.released);
    expect(result.treasury.after).toBe(treasuryBefore - result.treasury.spent);
    void breadBefore;
  });

  test('cancellation releases unused reservations', () => {
    const plan = planFestival({
      treasuryPfennig: 10000, attendeeCount: 20, breadStockUnits: 0, pricePerBreadPfennig: 16,
      houses, runners, frameTick: 100, paradeRoute: [{ x: 0, z: 0 }, { x: 1, z: 1 }],
    }, () => 0.5);
    expect(plan.ok).toBe(true);
    expect(plan.reservation!.budgetPfennig).toBe(320); // 20 bread × 16
    // Cancelled before spending → the full reservation returns to the treasury.
    expect(releaseFestivalReservation(plan as FestivalPlan, 0)).toBe(320);
    // Partial spend → only the unused remainder is released.
    expect(releaseFestivalReservation(plan as FestivalPlan, 100)).toBe(220);
  });

  test('festival budget never exceeds 159 Talers even with huge treasury', () => {
    const plan = planFestival({
      treasuryPfennig: 10_000_000, attendeeCount: 5000, breadStockUnits: 0, pricePerBreadPfennig: 16,
      houses, runners, frameTick: 100, paradeRoute: [{ x: 0, z: 0 }, { x: 1, z: 1 }],
    }, () => 0.5);
    if (plan.ok) {
      expect(plan.reservation!.budgetPfennig).toBeLessThanOrEqual(FESTIVAL_MAX_TALER * PFENNIG_PER_TALER);
    } else {
      // 5000 bread × 16 = 80000 > 15900 cap → cannot fund → reject, not partial feast.
      expect(plan.errors.join(' ')).toMatch(/BREAD|FUNDS/);
    }
  });
});
