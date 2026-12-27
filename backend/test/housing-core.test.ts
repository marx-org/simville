import { describe, expect, test } from 'bun:test';
import {
  capacityForLevel,
  tierForWealth,
  repairHouse,
  repaintHouse,
  extendHouse,
} from '../src/sim/housing.ts';

describe('backend core housing (#50, 06 §6.2)', () => {
  test('capacity derives from house level', () => {
    expect(capacityForLevel(1)).toBe(4);
    expect(capacityForLevel(2)).toBe(6);
    expect(capacityForLevel(3)).toBe(8);
  });

  test('wealth tier uses 0/1000/5000/20000 pfennig thresholds', () => {
    expect(tierForWealth(0)).toBe(1);
    expect(tierForWealth(999)).toBe(1);
    expect(tierForWealth(1000)).toBe(2);
    expect(tierForWealth(5000)).toBe(3);
    expect(tierForWealth(20000)).toBe(4);
  });

  test('basic repair consumes 2 nails + 2 wood and reduces decay by .15', () => {
    expect(repairHouse({ nails: 5, wood: 5, decay: 0.5, adultResident: true })).toEqual({
      ok: true, nails: 3, wood: 3, decay: 0.35,
    });
  });

  test('repair rejects insufficient stock or no adult resident', () => {
    expect(repairHouse({ nails: 1, wood: 5, decay: 0.5, adultResident: true }).ok).toBe(false);
    expect(repairHouse({ nails: 5, wood: 5, decay: 0.5, adultResident: false }).ok).toBe(false);
  });

  test('repaint consumes 2 nails + 1 wood + 200 pfennig with contractor consent', () => {
    expect(repaintHouse({
      nails: 5, wood: 5, coinPfennig: 250, contractorConsent: true, paint: 'ochre',
    })).toEqual({
      ok: true, nails: 3, wood: 4, coinPfennig: 50, paint: 'ochre',
    });
  });

  test('extension consumes 20 nails + 40 wood + 1000 pfennig and raises level/capacity', () => {
    expect(extendHouse({
      nails: 25, wood: 45, coinPfennig: 1500, level: 1, geometryValid: true,
    })).toEqual({
      ok: true, nails: 5, wood: 5, coinPfennig: 500, level: 2, capacity: 6,
    });
  });

  test('extension rejects level 3 or unsafe geometry', () => {
    expect(extendHouse({
      nails: 25, wood: 45, coinPfennig: 1500, level: 3, geometryValid: true,
    }).ok).toBe(false);
    expect(extendHouse({
      nails: 25, wood: 45, coinPfennig: 1500, level: 1, geometryValid: false,
    }).ok).toBe(false);
  });
});
