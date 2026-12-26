/**
 * 20 §20.9 calibration targets + 14 §14.7 resolved boundaries: pure metric
 * evaluators for the 10-year/140-agent headless sweeps. Calibration defaults
 * are starting points, not pre-passed claims — unmeasured metrics stay
 * `not_measured` and never silently pass (13 §13.7).
 */

export const CALIBRATION_TARGETS = {
  foodRatio: { min: 0.95, max: 1.10 }, // annual edible available / demand
  winterCoverAvgDays: { min: 8 }, // day-360 granary cover, average years
  winterCoverBadDays: { max: 3 }, // < 3 days in bad years (not zero every year)
  starvationShare: { min: 0, max: 0.06 }, // bad-year deaths / population
  tooHarsh: 0.15, // > 15% starvation means the calibration is too harsh
  unemploymentShare: { max: 0.05 }, // willing working-age 18–64 without role
  gini: { min: 0.35, max: 0.50 }, // coin Gini
  priceBand: { min: 0.6, max: 2.5, dayShare: 0.9 }, // grain price × base on 90% of days
  populationChange: { maxAbs: 0.15 }, // ±15% over 10 years without God mode
} as const;

/** Annual edible food available / demand, including imports and spoilage. */
export function foodRatio(availableEdible: number, demand: number): number {
  if (demand <= 0) return 0;
  return availableEdible / demand;
}

export type WinterCoverReport = { avgPass: boolean; badPass: boolean };

/**
 * Winter-end granary cover: ≥8 days in average years, <3 days in bad years —
 * and never zero every year (that means the cover metric is dead, not harsh).
 */
export function winterCoverReport(averageDays: number, badYearDays: number): WinterCoverReport {
  return {
    avgPass: averageDays >= CALIBRATION_TARGETS.winterCoverAvgDays.min,
    badPass: badYearDays < CALIBRATION_TARGETS.winterCoverBadDays.max && !(averageDays === 0 && badYearDays === 0),
  };
}

/** Bad-year starvation deaths as a share of population. */
export function starvationShare(deaths: number, population: number): number {
  if (population <= 0) return 0;
  return deaths / population;
}

/**
 * Unemployment: willing working-age (18–64) villagers without a role.
 * Retired elders, children and visitors are excluded by the age window.
 */
export function unemploymentShare(villagers: { ageYears: number; hasRole: boolean }[]): number {
  const workingAge = villagers.filter((v) => v.ageYears >= 18 && v.ageYears <= 64);
  if (workingAge.length === 0) return 0;
  return workingAge.filter((v) => !v.hasRole).length / workingAge.length;
}

/** Coin Gini coefficient; 0 for empty or perfectly equal distributions. */
export function giniCoefficient(values: number[]): number {
  const n = values.length;
  if (n === 0) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (mean === 0) return 0;
  // Mean absolute difference / (2 × mean).
  let sum = 0;
  for (const a of values) {
    for (const b of values) {
      sum += Math.abs(a - b);
    }
  }
  return sum / (2 * n * n * mean);
}

/** Share of days with grain price inside [min×base, max×base]. */
export function priceBandShare(prices: number[], base: number): number {
  if (prices.length === 0 || base <= 0) return 0;
  const low = CALIBRATION_TARGETS.priceBand.min * base;
  const high = CALIBRATION_TARGETS.priceBand.max * base;
  const inBand = prices.filter((p) => p >= low && p <= high).length;
  return inBand / prices.length;
}

/** Population change as a fraction of the initial population. */
export function populationChangePct(initial: number, final: number): number {
  if (initial <= 0) return 0;
  return (final - initial) / initial;
}

export type CalibrationMetrics = {
  foodRatio: number | null;
  winterCoverAvgDays: number | null;
  winterCoverBadDays: number | null;
  starvationShare: number | null;
  unemploymentShare: number | null;
  gini: number | null;
  priceBandShare: number | null;
  populationChangePct: number | null;
};

export type TargetStatus = 'pass' | 'fail' | 'not_measured';

export type CalibrationEvaluation = {
  targets: Record<string, TargetStatus>;
  notMeasured: string[];
  complete: boolean; // every metric measured
  allPass: boolean; // complete AND no violations
};

const inBand = (value: number, min: number, max: number): boolean => value >= min && value <= max;

/**
 * Evaluate every §20.9 target. `null` metrics are `not_measured` — the
 * evaluation is incomplete and never a silent pass.
 */
export function evaluateCalibration(metrics: CalibrationMetrics): CalibrationEvaluation {
  const targets: Record<string, TargetStatus> = {};
  const notMeasured: string[] = [];

  const check = (name: string, measured: boolean, ok: boolean) => {
    if (!measured) {
      targets[name] = 'not_measured';
      notMeasured.push(name);
      return;
    }
    targets[name] = ok ? 'pass' : 'fail';
  };

  check('foodRatio', metrics.foodRatio !== null,
    metrics.foodRatio !== null && inBand(metrics.foodRatio, CALIBRATION_TARGETS.foodRatio.min, CALIBRATION_TARGETS.foodRatio.max));

  const cover = metrics.winterCoverAvgDays !== null && metrics.winterCoverBadDays !== null
    ? winterCoverReport(metrics.winterCoverAvgDays, metrics.winterCoverBadDays)
    : null;
  check('winterCoverAvgDays', cover !== null, cover?.avgPass ?? false);
  check('winterCoverBadDays', cover !== null, cover?.badPass ?? false);

  check('starvationShare', metrics.starvationShare !== null,
    metrics.starvationShare !== null && inBand(metrics.starvationShare, CALIBRATION_TARGETS.starvationShare.min, CALIBRATION_TARGETS.starvationShare.max));

  check('unemploymentShare', metrics.unemploymentShare !== null,
    metrics.unemploymentShare !== null && metrics.unemploymentShare <= CALIBRATION_TARGETS.unemploymentShare.max);

  check('gini', metrics.gini !== null,
    metrics.gini !== null && inBand(metrics.gini, CALIBRATION_TARGETS.gini.min, CALIBRATION_TARGETS.gini.max));

  check('priceBandShare', metrics.priceBandShare !== null,
    metrics.priceBandShare !== null && metrics.priceBandShare >= CALIBRATION_TARGETS.priceBand.dayShare);

  check('populationChangePct', metrics.populationChangePct !== null,
    metrics.populationChangePct !== null && Math.abs(metrics.populationChangePct) <= CALIBRATION_TARGETS.populationChange.maxAbs);

  const complete = notMeasured.length === 0;
  return {
    targets,
    notMeasured,
    complete,
    allPass: complete && Object.values(targets).every((s) => s === 'pass'),
  };
}
