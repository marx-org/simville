import { describe, expect, test } from 'bun:test';
import {
  BEING_FADE_TICKS, PRESENT_WORSHIPPER_MIN, WORSHIPPER_FAITH_FLOOR, WORSHIP_RECENCY_TICKS,
  activeWorshippers, activeFaithSum, computePower, computeGlow,
  initialBeingState, updateBeingPhase, recordSighting, awakenBeing, applyOperatorPowerOffset, recoverWishCosts,
  ORACLE_BOUNDARY_TICKS, isOracleBoundary, isOracleNarrativeDue, oracleAtBoundary, deliverLateOracleProse, ORACLE_TEMPLATE_LINE,
  resolveAltarVote, buildAltar,
  grantWish, WISH_POWER_COST, TICKS_PER_DAY,
  checkPriestArrival, PRIEST_ARRIVAL_FRAME, FAITH_SHARE_PRIEST_THRESHOLD,
  updateScenarioPriestMood, scenarioPriestDeparts, SCENARIO_PRIEST_VISIT_TICKS,
  recordVanishing,
  type FaithAgent, type BeingState,
} from '../src/sim/faith.ts';
import { loadStarterLaws, assertPromptClean, type Hypothesis } from '../src/sim/hidden-laws.ts';

const worshipper = (id: string, frame: number, confidence = 0.9): FaithAgent => ({
  id, alive: true, faithConfidence: confidence, lastWorshipFrame: frame,
});

describe('T-FAITH worshippers and phases (05 §5.4)', () => {
  test('worshipper counting: faith ≥.7, worship in last 30 days, alive', () => {
    const now = 1000;
    const agents: FaithAgent[] = [
      worshipper('w1', now),
      worshipper('w2', now, 0.69), // below floor
      worshipper('w3', now - WORSHIP_RECENCY_TICKS - 1), // stale worship
      { id: 'w4', alive: false, faithConfidence: 0.9, lastWorshipFrame: now },
      worshipper('w5', now - WORSHIP_RECENCY_TICKS), // exactly 30 days: still counts
    ];
    const active = activeWorshippers(agents, now);
    expect(active.map((a) => a.id)).toEqual(['w1', 'w5']);
    expect(activeFaithSum(active)).toBeCloseTo(1.8, 9);
  });

  test('≤4 worshippers stay rumored; 5 worshippers form present', () => {
    let state = initialBeingState();
    const four = [1, 2, 3, 4].map((i) => worshipper(`w${i}`, 100));
    let r = updateBeingPhase(state, four.length, 100);
    expect(r.state.phase).toBe('rumored'); // ≥1 but <5 → rumor level, never present
    state = r.state;

    r = updateBeingPhase(state, 4, 200); // still 4 → stays rumored
    expect(r.state.phase).toBe('rumored');

    r = updateBeingPhase(state, PRESENT_WORSHIPPER_MIN, 300); // 5 → present
    expect(r.state.phase).toBe('present');
    expect(r.events.some((e) => e.kind === 'PresentFormed')).toBe(true);
    expect(r.state.noWorshipperTicks).toBe(0);
  });

  test('first sighting moves latent → rumored; natural phases never vanish early', () => {
    let state = initialBeingState();
    expect(state.phase).toBe('latent');
    const r = recordSighting(state, 50);
    expect(r.state.phase).toBe('rumored');
    expect(r.events[0]!.kind).toBe('SightingRumored');
    // Rumored with zero worshippers for a long time: no instant vanish.
    const late = updateBeingPhase(r.state, 0, 50 + BEING_FADE_TICKS);
    expect(late.state.phase).toBe('rumored');
    expect(late.state.noWorshipperTicks).toBe(0);
  });

  test('glow and power are safe at zero population', () => {
    expect(computeGlow(2, 0)).toBeLessThanOrEqual(1);
    expect(Number.isFinite(computeGlow(2, 0))).toBe(true);
    expect(computePower(0, 0, 0)).toBe(0);
    expect(computePower(30, 100, 0.2)).toBeCloseTo(30 / 60 - 0.2, 9); // 0.3, unclamped
    expect(computePower(10, 100, 0.2)).toBe(0); // 0.167 − 0.2 clamps at 0
    expect(computePower(100, 10, 0)).toBe(1); // clamped
  });

  test('operator offset ±.2 per command clamped [−1,1] and persists; costs recover .01/day', () => {
    let s = initialBeingState();
    s = applyOperatorPowerOffset(s, 1);
    expect(s.operatorPowerOffset).toBeCloseTo(0.2, 9);
    for (let i = 0; i < 10; i++) s = applyOperatorPowerOffset(s, 1);
    expect(s.operatorPowerOffset).toBe(1); // clamped
    for (let i = 0; i < 20; i++) s = applyOperatorPowerOffset(s, -1);
    expect(s.operatorPowerOffset).toBe(-1);

    const withCosts: BeingState = { ...initialBeingState(), outstandingWishCosts: 0.5 };
    expect(recoverWishCosts(withCosts, 10).outstandingWishCosts).toBeCloseTo(0.4, 9);
    expect(recoverWishCosts({ ...withCosts, outstandingWishCosts: 0.005 }, 10).outstandingWishCosts).toBe(0); // floor

    // Awaken: rumored + power floor .2 for 24h.
    const aw = awakenBeing(initialBeingState(), 100);
    expect(aw.phase).toBe('rumored');
    expect(aw.power).toBeGreaterThanOrEqual(0.2);
    expect(aw.awakenUntilFrame).toBe(124);
  });
});

describe('T-FAITH altar vote (05 §5.4, 06 §6.4)', () => {
  test('funded altar vote can oppose the priest; priest never vetoes', () => {
    // Priest votes against, but the council passes with quorum and majority.
    const result = resolveAltarVote({
      funded: true, siteValid: true, siteReachable: true,
      priestVote: 'against', forCount: 60, againstCount: 52, quorumMet: true,
    });
    expect(result.passed).toBe(true);
    expect(result.built).toBe(true);
    expect(result.priestOpposed).toBe(true); // opposition recorded, not authoritative

    // Unfunded or invalid site → never built regardless of votes.
    expect(resolveAltarVote({ funded: false, siteValid: true, siteReachable: true, priestVote: 'for', forCount: 60, againstCount: 0, quorumMet: true }).built).toBe(false);
    expect(resolveAltarVote({ funded: true, siteValid: false, siteReachable: true, priestVote: 'for', forCount: 60, againstCount: 0, quorumMet: true }).built).toBe(false);
    // No quorum → no construction even with majority.
    expect(resolveAltarVote({ funded: true, siteValid: true, siteReachable: true, priestVote: 'for', forCount: 30, againstCount: 10, quorumMet: false }).built).toBe(false);
    // Tie fails.
    expect(resolveAltarVote({ funded: true, siteValid: true, siteReachable: true, priestVote: 'for', forCount: 30, againstCount: 30, quorumMet: true }).built).toBe(false);
  });

  test('built altar carries place, zero glow and no oracle yet', () => {
    const altar = buildAltar('p-church', 500);
    expect(altar.built).toBe(true);
    expect(altar.glow).toBe(0);
    expect(altar.lastOracleTick).toBeNull();
    expect(altar.placeId).toBe('p-church');
  });
});

describe('T-FAITH midnight oracle (05 §5.4, 18 §18.1)', () => {
  test('boundary ticks are the 23→0 transitions after days 90/180/270/360', () => {
    expect(ORACLE_BOUNDARY_TICKS).toEqual([2160, 4320, 6480, 8640]);
    expect(isOracleBoundary(2160)).toBe(true);
    expect(isOracleBoundary(2159)).toBe(false); // not yet midnight
    expect(isOracleBoundary(2161)).toBe(false); // past the boundary
    expect(isOracleBoundary(1080)).toBe(false); // mid-season
    // Narrative request due at hour 22 of the last day.
    expect(isOracleNarrativeDue(2160 - 2)).toBe(true);
    expect(isOracleNarrativeDue(2160)).toBe(false);
  });

  test('oracle fires only at midnight with an eligible worshipper at the altar', () => {
    // No worshipper present → silent that season.
    expect(oracleAtBoundary(2160, false, true).spoken).toBe(false);
    // Not a boundary → silent even with worshippers.
    expect(oracleAtBoundary(2159, true, true).spoken).toBe(false);
    // Boundary + worshipper + narrative ready → spoken.
    const spoken = oracleAtBoundary(2160, true, true);
    expect(spoken.spoken).toBe(true);
    expect(spoken.template).toBe(false);
  });

  test('outage uses the template line', () => {
    const outage = oracleAtBoundary(4320, true, false);
    expect(outage.spoken).toBe(true);
    expect(outage.template).toBe(true);
    expect(outage.text).toBe(ORACLE_TEMPLATE_LINE);
  });

  test('late prose cannot create a later oracle', () => {
    const boundary = 6480;
    // Prose arriving after the boundary is discarded — decision fixed at midnight.
    const late = deliverLateOracleProse(boundary + 5, boundary, 'an oracle line');
    expect(late.spoken).toBe(false);
    expect(late.text).toBeNull();
    // Prose delivered exactly at the boundary counts.
    const timely = deliverLateOracleProse(boundary, boundary, 'an oracle line');
    expect(timely.spoken).toBe(true);
  });
});

describe('T-FAITH wishes (05 §5.4)', () => {
  const presentCtx = (over: Partial<Parameters<typeof grantWish>[1]> = {}) => ({
    being: { ...initialBeingState(), lastWishFrame: null },
    phase: 'present' as const,
    population: 100,
    activeFaith: 60, // power = 60/60 = 1 ≥ .2
    outstandingWishCosts: 0,
    ...over,
  });

  test('requires present phase and power ≥ .2; spends .2 and caps at one per day', () => {
    const notPresent = grantWish({ type: 'rain', petitionerId: 'a001', frame: 100 }, presentCtx({ phase: 'rumored' }));
    expect(notPresent.granted).toBe(false);
    expect(notPresent.errors).toContain('BEING_NOT_PRESENT');

    const weak = grantWish({ type: 'rain', petitionerId: 'a001', frame: 100 }, presentCtx({ activeFaith: 5 })); // power 5/60 < .2
    expect(weak.granted).toBe(false);
    expect(weak.errors).toContain('POWER_TOO_LOW');

    const ok = grantWish({ type: 'rain', petitionerId: 'a001', frame: 100 }, presentCtx());
    expect(ok.granted).toBe(true);
    expect(ok.powerSpent).toBe(WISH_POWER_COST);
    expect(ok.newOutstandingWishCosts).toBe(WISH_POWER_COST);

    // Second wish the same day → rejected.
    const sameDay = grantWish(
      { type: 'rain', petitionerId: 'a001', frame: 100 + TICKS_PER_DAY - 1 },
      presentCtx({ being: { ...initialBeingState(), lastWishFrame: 100 } }),
    );
    expect(sameDay.granted).toBe(false);
    expect(sameDay.errors).toContain('WISH_ALREADY_GRANTED_TODAY');
  });

  test('defined outcomes: rain, healing, reunion, prosperity', () => {
    const rain = grantWish({ type: 'rain', petitionerId: 'a001', frame: 100 }, presentCtx());
    expect(rain.effects.rain24h).toBe(true);
    expect(rain.effects.floodRiskMultiplier).toBe(2);

    const healing = grantWish({ type: 'healing', petitionerId: 'a001', frame: 100 }, presentCtx({ petitionerHealth: 50, petitionerEnergy: 80 }));
    expect(healing.effects.healthDelta).toBe(20);
    expect(healing.effects.energyDelta).toBe(-20);

    // Reunion without a lost child → rejected, not invented.
    const noChild = grantWish({ type: 'reunion', petitionerId: 'a001', frame: 100 }, presentCtx({ lostChildExists: false }));
    expect(noChild.granted).toBe(false);
    expect(noChild.errors).toContain('NO_LOST_CHILD');
    const reunion = grantWish({ type: 'reunion', petitionerId: 'a001', frame: 100, lostChildId: 'child-1' }, presentCtx({ lostChildExists: true }));
    expect(reunion.effects.childRelocated).toBe(true);
    expect(reunion.effects.sicknessExposure).toBe(true);

    // Prosperity transfers at most 20 existing grain — no minting.
    const big = grantWish({ type: 'prosperity', petitionerId: 'a001', frame: 100 }, presentCtx({ abandonedStoreGrain: 500 }));
    expect(big.effects.grainTransferred).toBe(20);
    const none = grantWish({ type: 'prosperity', petitionerId: 'a001', frame: 100 }, presentCtx({ abandonedStoreGrain: 0 }));
    expect(none.granted).toBe(false);
    expect(none.errors).toContain('NO_ABANDONED_STORE');
  });

  test('malice is double-edged: −20 health, seeded 5% lightning (−80), Shadow+5, once only', () => {
    const base = presentCtx({ targetExists: true, targetHealth: 100 });
    // No lightning (roll ≥ .05).
    const mild = grantWish({ type: 'malice', petitionerId: 'a001', frame: 100, targetId: 'a002' }, { ...base, rngNext: () => 0.5 });
    expect(mild.granted).toBe(true);
    expect(mild.effects.targetFear).toBe(true);
    expect(mild.effects.lightningStrike).toBeUndefined();
    expect(mild.effects.targetKilled).toBe(false); // 100 − 20 = 80 alive
    expect(mild.effects.shadowDelta).toBe(5);
    expect(mild.effects.conscienceSeverity).toBe(0.8);

    // Lightning (roll < .05): −80 on top → 100−20−80 = 0 → killed.
    const strike = grantWish({ type: 'malice', petitionerId: 'a001', frame: 100, targetId: 'a002' }, { ...base, rngNext: () => 0.01 });
    expect(strike.effects.lightningStrike).toBe(true);
    expect(strike.effects.targetKilled).toBe(true);

    // Missing target → rejected.
    const noTarget = grantWish({ type: 'malice', petitionerId: 'a001', frame: 100 }, base);
    expect(noTarget.granted).toBe(false);
    expect(noTarget.errors).toContain('NO_TARGET');

    // Once only: a second malice ever → rejected.
    const used = grantWish({ type: 'malice', petitionerId: 'a001', frame: 200, targetId: 'a003' }, { ...base, maliceAlreadyUsed: true });
    expect(used.granted).toBe(false);
    expect(used.errors).toContain('MALICE_ONCE_ONLY');
  });

  test('prose has no direct effects on core: wish state changes only via grantWish', () => {
    // A "wish text" never touches power or the fade clock — only the structured call does.
    const before = initialBeingState();
    const after = recoverWishCosts(before, 0);
    expect(after.outstandingWishCosts).toBe(0);
    expect(after.power).toBe(before.power);
  });
});

describe('T-FAITH priest scheduling and scenario visits (05 §5.4, 13 §13.8)', () => {
  test('new priest arrives once at year2/day1 or faith share ≥.2, whichever first', () => {
    let s = { arrivalFired: false, oldPriestRetired: false };
    // Neither condition yet.
    expect(checkPriestArrival(s, 100, 0.1).arrived).toBe(false);
    // Faith share crosses .2 early.
    const early = checkPriestArrival(s, 500, FAITH_SHARE_PRIEST_THRESHOLD);
    expect(early.arrived).toBe(true);
    expect(early.state.oldPriestRetired).toBe(true); // role retired, not killed
    s = early.state;
    // Scheduled exactly once: later frames/thresholds never re-fire.
    expect(checkPriestArrival(s, PRIEST_ARRIVAL_FRAME, 0.9).arrived).toBe(false);
    expect(checkPriestArrival(s, 99999, 0.9).arrived).toBe(false);
    // Date-only trigger also works.
    const late = checkPriestArrival({ arrivalFired: false, oldPriestRetired: false }, PRIEST_ARRIVAL_FRAME, 0);
    expect(late.arrived).toBe(true);
  });

  test('Rafael/Bartmäus: moods display-only, depart after 7 days', () => {
    const visit = { name: 'Rafael' as const, startFrame: 0, moodDisplay: 'warm' };
    const updated = updateScenarioPriestMood(visit, 'angry');
    expect(updated.moodDisplay).toBe('warm'); // core never changes
    expect(scenarioPriestDeparts(visit, SCENARIO_PRIEST_VISIT_TICKS - 1)).toBe(false);
    expect(scenarioPriestDeparts(visit, SCENARIO_PRIEST_VISIT_TICKS)).toBe(true);
    const bart = { name: 'Bartmäus' as const, startFrame: 100, moodDisplay: 'somber' };
    expect(scenarioPriestDeparts(bart, 100 + 7 * 24)).toBe(true);
  });
});

describe('T-FAITH fade and secrecy (13 §13.8)', () => {
  test('no worshippers for 8,640 ticks → vanished with visible fade; altar remains', () => {
    let state = initialBeingState();
    // Reach present first.
    state = updateBeingPhase(state, 5, 0).state;
    expect(state.phase).toBe('present');
    // Worshippers leave.
    const fading = updateBeingPhase(state, 0, 10);
    expect(fading.state.phase).toBe('fading');
    expect(fading.events[0]!.kind).toBe('FadingStarted');
    expect(fading.state.noWorshipperTicks).toBe(1);

    // Clock advances one tick at a time; no vanish before 8,640.
    let s = fading.state;
    for (let t = 11; t < 9 + BEING_FADE_TICKS; t++) {
      s = updateBeingPhase(s, 0, t).state;
    }
    expect(s.phase).toBe('fading');
    expect(s.noWorshipperTicks).toBe(BEING_FADE_TICKS - 1);

    // The 8,640th zero-worshipper tick vanishes the being.
    const vanished = updateBeingPhase(s, 0, 9 + BEING_FADE_TICKS);
    expect(vanished.state.phase).toBe('vanished');
    expect(vanished.events.some((e) => e.kind === 'BeingVanished')).toBe(true);

    // Visible fade: altar remains as ruin + chronicle entry.
    const record = recordVanishing(vanished.state, 10 + BEING_FADE_TICKS - 1);
    expect(record).not.toBeNull();
    expect(record!.altarRemains).toBe(true);
    expect(record!.chronicleEntry).toContain('faded');
    // Vanished is terminal without a new sighting/awaken.
    expect(updateBeingPhase(vanished.state, 5, 999999).state.phase).toBe('vanished');
    expect(awakenBeing(vanished.state, 999999).phase).toBe('rumored');
  });

  test('renewed worship before vanishing restores present; fade clock resets', () => {
    let state = initialBeingState();
    state = updateBeingPhase(state, 5, 0).state;
    state = updateBeingPhase(state, 0, 10).state; // fading
    for (let t = 11; t < 100; t++) state = updateBeingPhase(state, 0, t).state;
    expect(state.phase).toBe('fading');
    const renewed = updateBeingPhase(state, 5, 100);
    expect(renewed.state.phase).toBe('present');
    expect(renewed.state.noWorshipperTicks).toBe(0);
    expect(renewed.events.some((e) => e.kind === 'WorshipRenewed')).toBe(true);
  });

  test('no hidden truth leaks into faith prompts', () => {
    const laws = loadStarterLaws();
    const cleanOracle = `The priest reads: ${ORACLE_TEMPLATE_LINE}`;
    expect(() => assertPromptClean(cleanOracle, laws, [])).not.toThrow();
    const h: Hypothesis = {
      id: 'claim-f', agentId: 'a001', origin: 'observation',
      when: { all: [{ k: 'item', v: 'ash' }] }, effect: { outcome: { k: 'wolfAttack' }, deltaP: -0.4 },
      status: 'candidate', truthValue: 'false',
    };
    expect(() => assertPromptClean('the being says truth_value: false', laws, [h])).toThrow(/truth_value/);
    expect(() => assertPromptClean(`about ${laws[3]!.id}`, laws, [])).toThrow(/law id/);
  });
});
