import { describe, expect, test } from 'bun:test';
import {
  HAZARD_MIN_DURATION_HOURS, HAZARD_MAX_DURATION_HOURS, drawHazardDuration, createHazard,
  FLOOD_LOSS_BASIS_POINTS, FloodLossLedger,
  FIRE_DAILY_RATE_PER_HEATED_PLACE, fireExposure,
  WOLF_INJURY_RATE_PER_TRIP, WOLF_INJURY_RATE_WINTER, wolfInjury,
  INFECTION_DRAIN_PER_HOUR, PLAGUE_DRAIN_PER_HOUR, INFECTION_DURATION_HOURS,
  startInfection, activeInfection, tickInfection, naturalRecovery, infectionDrainPerDay,
  canTransmit, tryTransmit, transmitToContacts,
  CARE_BASE_HEALTH, HERB_SUCCESS_HEALTH, applyCare,
  cancelPendingCare, cancelPendingTrials, canMove, emergencyCareOverride,
  type Infection,
} from '../src/sim/hazards.ts';

describe('T-HAZARD flood once-only 40% exposed loss (03 §3.8, 20 §20.12)', () => {
  test('40% (4000 bp) of exposed stores lost exactly once per event', () => {
    const ledger = new FloodLossLedger();
    const first = ledger.apply('flood-1', [
      { id: 'g1', quantitySubunits: 100 },
      { id: 'g2', quantitySubunits: 50 },
    ]);
    expect(FLOOD_LOSS_BASIS_POINTS).toBe(4000);
    expect(first.onceOnly).toBe(false);
    expect(first.losses).toEqual([
      { lotId: 'g1', lostSubunits: 40 },
      { lotId: 'g2', lostSubunits: 20 },
    ]);
    expect(first.totalLostSubunits).toBe(60);

    // Same event again → nothing (once-only).
    const second = ledger.apply('flood-1', [{ id: 'g1', quantitySubunits: 100 }]);
    expect(second.onceOnly).toBe(true);
    expect(second.totalLostSubunits).toBe(0);
    expect(second.losses).toEqual([]);

    // A different flood event applies again.
    const third = ledger.apply('flood-2', [{ id: 'g1', quantitySubunits: 100 }]);
    expect(third.totalLostSubunits).toBe(40);
  });

  test('unexposed stores are untouched (caller filters; loss stays integer)', () => {
    const ledger = new FloodLossLedger();
    const result = ledger.apply('flood-3', [{ id: 'g1', quantitySubunits: 7 }]);
    expect(result.losses[0]!.lostSubunits).toBe(2); // floor(7*0.4)
  });
});

describe('T-HAZARD fire/wolf zones, duration and injury (03 §3.8, 19 §19.5)', () => {
  test('hazard duration draws within 24–72 hours, deterministic', () => {
    expect(drawHazardDuration(() => 0)).toBe(24);
    expect(drawHazardDuration(() => 0.999)).toBe(72);
    for (const u of [0.1, 0.5, 0.9]) {
      const d = drawHazardDuration(() => u);
      expect(d).toBeGreaterThanOrEqual(HAZARD_MIN_DURATION_HOURS);
      expect(d).toBeLessThanOrEqual(HAZARD_MAX_DURATION_HOURS);
    }
    expect(drawHazardDuration(() => 0.42)).toBe(drawHazardDuration(() => 0.42));
  });

  test('hazard events carry severity, zone, duration and resolution log', () => {
    const event = createHazard('fire-1', 'fire', 100, () => 0.5, { kind: 'place', id: 'forge' }, ['a001'], 1.7);
    expect(event.severity).toBe(1); // clamped [0,1]
    expect(event.zone).toEqual({ kind: 'place', id: 'forge' });
    expect(event.affectedAgentIds).toEqual(['a001']);
    expect(event.endsTick - event.startedTick).toBe(drawHazardDuration(() => 0.5));
    expect(typeof event.resolution).toBe('string');
  });

  test('fire exposure: .0001 per heated place per day; unheated never', () => {
    expect(FIRE_DAILY_RATE_PER_HEATED_PLACE).toBe(0.0001);
    expect(fireExposure(true, () => 0.00005)).toBe(true);
    expect(fireExposure(true, () => 0.5)).toBe(false);
    expect(fireExposure(false, () => 0)).toBe(false); // zone filter first
  });

  test('wolf injury: .01 per trip, .02 in winter', () => {
    expect(WOLF_INJURY_RATE_PER_TRIP).toBe(0.01);
    expect(WOLF_INJURY_RATE_WINTER).toBe(0.02);
    expect(wolfInjury(false, () => 0.005)).toBe(true);
    expect(wolfInjury(false, () => 0.015)).toBe(false); // summer: above .01
    expect(wolfInjury(true, () => 0.015)).toBe(true); // winter: below .02
    expect(wolfInjury(true, () => 0.5)).toBe(false);
  });
});

describe('T-HAZARD fever vs gout, contact vs noncontact (03 §3.8)', () => {
  const fever = startInfection('fever', 0);
  const gout = startInfection('gout', 0);

  test('strains differ at the source: fever contagious, gout constitutional', () => {
    expect(fever.strain).toBe('fever');
    expect(fever.contagious).toBe(true);
    expect(gout.strain).toBe('gout');
    expect(gout.contagious).toBe(false);
    expect(fever.untilTick - fever.sinceTick).toBe(INFECTION_DURATION_HOURS); // 7 days
  });

  test('fever spreads through contacts; gout never spreads; noncontact never spreads', () => {
    expect(canTransmit(fever)).toBe(true);
    expect(canTransmit(gout)).toBe(false);
    // Contact graph: deterministic rolls per contact.
    const contacts = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'];
    const result = transmitToContacts(fever, contacts, ['far1', 'far2'], () => 0.05); // .05 < .1 → all contacts
    expect(result.contacts).toEqual(contacts);
    expect(result.nonContacts).toEqual([]); // noncontact transmission never
    const noSpread = transmitToContacts(fever, contacts, ['far1'], () => 0.9);
    expect(noSpread.contacts).toEqual([]);
    // Gout source: nobody infected, ever.
    const goutSpread = transmitToContacts(gout, contacts, ['far1'], () => 0);
    expect(goutSpread.contacts).toEqual([]);
    expect(goutSpread.nonContacts).toEqual([]);
  });

  test('gout and fever are never conflated in treatment or records', () => {
    // Fever herb (the invented law) clears fever only.
    const curedFever = applyCare(50, fever, { available: true, provenance: true }, () => 0.1);
    expect(curedFever.infectionCleared).toBe(true);
    const goutTreated = applyCare(50, gout, { available: true, provenance: true }, () => 0.1);
    expect(goutTreated.infectionCleared).toBe(false); // herb success does not clear gout
    expect(goutTreated.recoveredOutcome).toBe(false);
  });

  test('drain rates: .1/h fever-gout, .5/h severe plague; duration window enforced', () => {
    expect(INFECTION_DRAIN_PER_HOUR).toBe(0.1);
    expect(PLAGUE_DRAIN_PER_HOUR).toBe(0.5);
    expect(infectionDrainPerDay('fever', false)).toBeCloseTo(2.4, 9);
    expect(infectionDrainPerDay('gout', false)).toBeCloseTo(2.4, 9);
    expect(infectionDrainPerDay('fever', true)).toBeCloseTo(12, 9);
    expect(activeInfection(fever, 0)).toBe(true);
    expect(activeInfection(fever, INFECTION_DURATION_HOURS)).toBe(false); // untilTick exclusive
    expect(activeInfection(null, 0)).toBe(false);
  });

  test('tickInfection drains while active, then clears with natural recovery', () => {
    const during = tickInfection(80, fever, 10, 1, false);
    expect(during.health).toBeCloseTo(80 - 2.4, 9);
    expect(during.infection).not.toBeNull();
    const after = tickInfection(80, fever, INFECTION_DURATION_HOURS + 1, 1, false);
    expect(after.infection).toBeNull();
    expect(after.health).toBe(85); // natural recovery +5/day
  });
});

describe('T-HAZARD medical care and herb treatment (19 §19.5, 03 §3.8)', () => {
  const fever = startInfection('fever', 0);
  const gout = startInfection('gout', 0);

  test('mere treatment adds ≤2 care health and never emits a recovered outcome', () => {
    const plain = applyCare(50, null, null, () => { throw new Error('no rng without herb'); });
    expect(plain.health).toBe(52);
    expect(plain.recoveredOutcome).toBe(false);
    expect(plain.infectionCleared).toBe(false);
    const withInfection = applyCare(50, fever, null, () => { throw new Error('no rng without herb'); });
    expect(withInfection.health).toBe(52);
    expect(withInfection.recoveredOutcome).toBe(false);
  });

  test('care clamps at 100', () => {
    expect(applyCare(99, null, null, () => 0.9).health).toBe(100);
  });

  test('herb success clears infection and restores 20 health (clamped 100)', () => {
    expect(CARE_BASE_HEALTH).toBe(2);
    expect(HERB_SUCCESS_HEALTH).toBe(20);
    const cured = applyCare(50, fever, { available: true, provenance: true }, () => 0.1);
    expect(cured.health).toBe(72); // 50 + 2 + 20
    expect(cured.infectionCleared).toBe(true);
    expect(cured.recoveredOutcome).toBe(true);
    const clamped = applyCare(90, fever, { available: true, provenance: true }, () => 0.1);
    expect(clamped.health).toBe(100); // never above 100
  });

  test('herb failure (roll above rate) or missing provenance → care only', () => {
    const failed = applyCare(50, fever, { available: true, provenance: true }, () => 0.9);
    expect(failed.health).toBe(52);
    expect(failed.infectionCleared).toBe(false);
    const noProvenance = applyCare(50, fever, { available: true, provenance: false }, () => { throw new Error('no roll without provenance'); });
    expect(noProvenance.health).toBe(52);
    expect(noProvenance.recoveredOutcome).toBe(false);
  });

  test('natural recovery is 5/day clamped at 100', () => {
    expect(naturalRecovery(50, 1)).toBe(55);
    expect(naturalRecovery(50, 3)).toBe(65);
    expect(naturalRecovery(98, 5)).toBe(100);
  });
});

describe('T-HAZARD death cancellation and post-death guards (13 §13.8)', () => {
  test('case/agent death cancels pending care and trials without extra effects', () => {
    const care = [
      { id: 'care-1', patientId: 'dead1', caregiverId: 'a001', status: 'pending' as const },
      { id: 'care-2', patientId: 'a002', caregiverId: 'dead2', status: 'pending' as const },
      { id: 'care-3', patientId: 'a003', caregiverId: 'a004', status: 'pending' as const },
      { id: 'care-4', patientId: 'a005', caregiverId: 'a006', status: 'completed' as const },
    ];
    const trials = [
      { id: 'trial-1', caseAgentIds: ['dead1', 'a002'], status: 'active' as const },
      { id: 'trial-2', caseAgentIds: ['a003', 'a004'], status: 'active' as const },
    ];
    const dead = new Set(['dead1', 'dead2']);

    // No RNG is consumed by cancellation (no extra effects).
    const noRng = (): never => { throw new Error('cancellation must not roll RNG'); };
    void noRng;

    const careResult = cancelPendingCare(care, dead);
    expect(careResult.cancelledIds).toEqual(['care-1', 'care-2']);
    expect(careResult.care.find((c) => c.id === 'care-1')!.status).toBe('cancelled');
    expect(careResult.care.find((c) => c.id === 'care-3')!.status).toBe('pending'); // untouched
    expect(careResult.care.find((c) => c.id === 'care-4')!.status).toBe('completed'); // completed stays
    expect(careResult.care.find((c) => c.id === 'care-1')!.caregiverId).toBe('a001'); // no other field changes

    const trialResult = cancelPendingTrials(trials, dead);
    expect(trialResult.cancelledIds).toEqual(['trial-1']);
    expect(trialResult.trials.find((t) => t.id === 'trial-2')!.status).toBe('active');
  });

  test('no post-death movement', () => {
    expect(canMove({ alive: true, diedTick: null })).toBe(true);
    expect(canMove({ alive: false, diedTick: 100 })).toBe(false);
    expect(canMove({ alive: true, diedTick: 100 })).toBe(false); // diedTick wins
  });

  test('emergency care may override a trial protocol visibly', () => {
    const override = emergencyCareOverride({ id: 'trial-9', status: 'active' });
    expect(override.allowed).toBe(true);
    expect(override.log).toContain('emergency-care-override');
    expect(override.log).toContain('trial-9');
  });
});
