import { describe, expect, test } from 'bun:test';
import { inheritTemperament, drawLifespan } from '../src/sim/lifecycle.ts';
import { eligibleElectorate, quorumOf } from '../src/sim/civic.ts';
import { createHazard, FloodLossLedger } from '../src/sim/hazards.ts';
import { computePower } from '../src/sim/faith.ts';
import {
  GUILD_MAX_MEMBERS,
  canAddGuildMember,
  canMurder,
  spellAllowed,
} from '../src/sim/guilds.ts';
import { monthlyUpkeep, canPayFestival } from '../src/sim/money.ts';

describe('society / lifecycle / civic / fate / guilds / higher being (#58)', () => {
  test('lifecycle inheritance and lifespan drawing', () => {
    const parentA = { curiosity: 0.2, anxiety: 0.4, sociability: 0.6, stubbornness: 0.8, empathy: 0.5, boldness: 0.3, piety: 0.7, temper: 0.1, authorityRespect: -0.5, fearlessness: 0.6 };
    const parentB = { curiosity: 0.4, anxiety: 0.2, sociability: 0.8, stubbornness: 0.6, empathy: 0.7, boldness: 0.5, piety: 0.9, temper: 0.3, authorityRespect: 0.5, fearlessness: 0.4 };
    const mutation = { curiosity: 0, anxiety: 0, sociability: 0, stubbornness: 0, empathy: 0, boldness: 0, piety: 0, temper: 0, authorityRespect: -0.2, fearlessness: 0 };
    expect(inheritTemperament(parentA, parentB, mutation).authorityRespect).toBe(-0.2);
    expect(drawLifespan(70, () => 0.5)).toBe(81);
  });

  test('council electorate and quorum', () => {
    const voters = [
      { id: 'a1', ageYears: 20, alive: true, isPriest: false },
      { id: 'a2', ageYears: 17, alive: true, isPriest: false },
      { id: 'a3', ageYears: 30, alive: false, isPriest: true },
    ];
    expect(eligibleElectorate(voters)).toEqual(['a1']);
    expect(quorumOf(112)).toBe(56);
  });

  test('hazard duration and once-only flood loss', () => {
    const hazard = createHazard('h1', 'flood', 100, () => 0.5, { kind: 'place', id: 'p1' }, ['a1'], 0.5);
    expect(hazard.endsTick).toBe(148);
    expect(hazard.severity).toBe(0.5);
    const ledger = new FloodLossLedger();
    expect(ledger.apply('flood-1', [{ id: 'lot1', quantitySubunits: 800 }]).totalLostSubunits).toBe(320);
    expect(ledger.apply('flood-1', [{ id: 'lot1', quantitySubunits: 800 }]).totalLostSubunits).toBe(0);
  });

  test('higher-being power formula', () => {
    expect(computePower(30, 100, 0)).toBe(0.5);
    expect(computePower(10, 100, 0.2)).toBe(0);
  });

  test('guild caps, murder hard limits and spell rules', () => {
    expect(GUILD_MAX_MEMBERS).toEqual({ handwerk: 40, haendler: 9, diebe: 7, nachtwache: 12, witwen: 3, kollegium: 9 });
    expect(canAddGuildMember('handwerk', 39)).toBe(true);
    expect(canAddGuildMember('handwerk', 40)).toBe(false);
    expect(canMurder(60, 18, 0)).toBe(true);
    expect(canMurder(59, 18, 0)).toBe(false);
    expect(canMurder(60, 17, 0)).toBe(false);
    expect(canMurder(60, 18, 1)).toBe(false);
    expect(spellAllowed('irrlicht', { night: true, dawn: false, full: false, season: 'spring', fasting: false, group: 0 })).toBe(true);
    expect(spellAllowed('gold', { night: false, dawn: false, full: false, season: 'spring', fasting: false, group: 0 })).toBe(false);
  });

  test('money upkeep and festival funding', () => {
    expect(monthlyUpkeep(1200, 0.05)).toBe(5);
    expect(canPayFestival(20000, 15900)).toBe(true);
    expect(canPayFestival(10000, 15900)).toBe(false);
  });
});
