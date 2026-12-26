import { describe, expect, test } from 'bun:test';
import {
  CALIBRATION_TARGETS, foodRatio, winterCoverReport, starvationShare, unemploymentShare,
  giniCoefficient, priceBandShare, populationChangePct, evaluateCalibration,
  type CalibrationMetrics,
} from '../src/ops/calibration.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '../..');

describe('T-SOAK calibration metrics (20 §20.9)', () => {
  test('food ratio: edible available / demand', () => {
    expect(foodRatio(950, 1000)).toBeCloseTo(0.95, 9);
    expect(foodRatio(1100, 1000)).toBeCloseTo(1.10, 9);
    expect(CALIBRATION_TARGETS.foodRatio).toEqual({ min: 0.95, max: 1.10 });
  });

  test('winter cover: ≥8 days average years, <3 days bad years, not zero every year', () => {
    const avg = winterCoverReport(12, 2);
    expect(avg.avgPass).toBe(true);
    expect(avg.badPass).toBe(true);
    const poor = winterCoverReport(5, 2);
    expect(poor.avgPass).toBe(false);
    const zeroEveryYear = winterCoverReport(0, 0);
    expect(zeroEveryYear.badPass).toBe(false); // <3 required, but "not zero every year" fails
    expect(CALIBRATION_TARGETS.winterCoverAvgDays.min).toBe(8);
    expect(CALIBRATION_TARGETS.winterCoverBadDays.max).toBe(3);
  });

  test('starvation: 0–6% of population in bad years; >15% too harsh', () => {
    expect(starvationShare(30, 1000)).toBeCloseTo(0.03, 9);
    expect(starvationShare(0, 1000)).toBe(0);
    expect(CALIBRATION_TARGETS.starvationShare).toEqual({ min: 0, max: 0.06 });
    expect(CALIBRATION_TARGETS.tooHarsh).toBe(0.15);
  });

  test('unemployment: willing working-age 18–64 without role; elders/children excluded', () => {
    const villagers = [
      { ageYears: 30, hasRole: false }, // unemployed
      { ageYears: 45, hasRole: true },
      { ageYears: 22, hasRole: false }, // unemployed
      { ageYears: 70, hasRole: false }, // elder: excluded
      { ageYears: 12, hasRole: false }, // child: excluded
    ];
    expect(unemploymentShare(villagers)).toBeCloseTo(2 / 3, 9);
    expect(CALIBRATION_TARGETS.unemploymentShare.max).toBe(0.05);
  });

  test('coin Gini: 0.35–0.50 target band', () => {
    expect(giniCoefficient([])).toBe(0);
    expect(giniCoefficient([100, 100, 100])).toBeCloseTo(0, 9); // perfect equality
    expect(giniCoefficient([0, 0, 0, 1000])).toBeCloseTo(0.75, 9); // known fixture
    expect(CALIBRATION_TARGETS.gini).toEqual({ min: 0.35, max: 0.50 });
  });

  test('grain price band: 0.6–2.5× base on 90% of days', () => {
    const base = 10;
    const prices = Array.from({ length: 100 }, (_, i) => (i < 92 ? base * (0.6 + (i % 10) * 0.18) : base * 3));
    expect(priceBandShare(prices, base)).toBeCloseTo(0.92, 9);
    expect(CALIBRATION_TARGETS.priceBand).toEqual({ min: 0.6, max: 2.5, dayShare: 0.9 });
  });

  test('population change ±15% over 10 years without God mode', () => {
    expect(populationChangePct(140, 150)).toBeCloseTo(10 / 140, 9);
    expect(Math.abs(populationChangePct(140, 162))).toBeGreaterThan(0.15); // 15.7% > 15%
    expect(Math.abs(populationChangePct(140, 161))).toBeCloseTo(0.15, 9); // boundary: within
    expect(CALIBRATION_TARGETS.populationChange.maxAbs).toBe(0.15);
  });
});

describe('T-SOAK calibration evaluation (20 §20.9, 14 §14.7)', () => {
  const measured: CalibrationMetrics = {
    foodRatio: 1.02,
    winterCoverAvgDays: 11,
    winterCoverBadDays: 2,
    starvationShare: 0.02,
    unemploymentShare: 0.03,
    gini: 0.42,
    priceBandShare: 0.94,
    populationChangePct: 0.05,
  };

  test('all targets met → pass', () => {
    const result = evaluateCalibration(measured);
    expect(result.allPass).toBe(true);
    expect(Object.values(result.targets).every((v) => v === 'pass')).toBe(true);
    expect(result.notMeasured).toEqual([]);
  });

  test('one violation → fail with the named metric', () => {
    const result = evaluateCalibration({ ...measured, gini: 0.6 });
    expect(result.allPass).toBe(false);
    expect(result.targets.gini).toBe('fail');
    expect(result.targets.foodRatio).toBe('pass');
  });

  test('unmeasured metrics stay not_measured — never silently passed', () => {
    const partial: CalibrationMetrics = { ...measured, foodRatio: null, gini: null };
    const result = evaluateCalibration(partial);
    expect(result.targets.foodRatio).toBe('not_measured');
    expect(result.targets.gini).toBe('not_measured');
    expect(result.notMeasured.sort()).toEqual(['foodRatio', 'gini']);
    expect(result.allPass).toBe(false); // incomplete is not a pass
    expect(result.complete).toBe(false);
  });

  test('calibration defaults are starting points, not pre-passed claims', () => {
    // The evaluator never invents values: null input → not_measured output.
    const empty: CalibrationMetrics = {
      foodRatio: null, winterCoverAvgDays: null, winterCoverBadDays: null,
      starvationShare: null, unemploymentShare: null, gini: null,
      priceBandShare: null, populationChangePct: null,
    };
    const result = evaluateCalibration(empty);
    expect(result.complete).toBe(false);
    expect(result.allPass).toBe(false);
    expect(result.notMeasured).toHaveLength(8);
  });
});

describe('T-SOAK v1 acceptance trace (13 §13.7)', () => {
  test('every mandatory FR/NFR ID from 13.7 occurs exactly once in the acceptance doc', () => {
    const traceability = readFileSync(resolve(ROOT, 'docs/13-testing-and-validation.md'), 'utf8');
    const acceptance = readFileSync(resolve(ROOT, 'docs/v1-acceptance.md'), 'utf8');

    // Collect IDs from the 13.7 table rows.
    const ids = new Set<string>();
    for (const line of traceability.split('\n')) {
      if (!line.startsWith('| FR-') && !line.startsWith('| NFR-')) continue;
      const matches = line.match(/\b(FR-[A-D]\d+|NFR-\d+)\b/g);
      for (const id of matches ?? []) ids.add(id);
    }
    expect(ids.size).toBe(42); // 11 FR-A + 6 FR-B + 7 FR-C + 9 FR-D + 9 NFR

    for (const id of ids) {
      const occurrences = acceptance.split(id).length - 1;
      expect(occurrences).toBeGreaterThanOrEqual(1);
      // Exactly once as a row anchor (avoid substring double counts like FR-A1 in FR-A10).
      const anchored = acceptance.match(new RegExp(`\\| ${id} \\|`, 'g'));
      expect(anchored?.length ?? 0).toBe(1);
    }
  });
});
