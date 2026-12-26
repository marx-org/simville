import { HeadlessRunner } from '../src/sim/headless.ts';
import {
  evaluateCalibration, populationChangePct, type CalibrationMetrics,
} from '../src/ops/calibration.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 20 §20.9 calibration sweep: multi-seed headless runs recording every
 * measurable target. Economy telemetry the runner does not expose yet is
 * recorded `not_measured` — calibration defaults are starting points, not
 * pre-passed claims (13 §13.7, 14 §14.7).
 *
 * Usage: bun backend/scripts/calibration-sweep.ts [--seeds 3] [--years 10]
 */

const args = process.argv.slice(2);
const argValue = (name: string, fallback: number): number => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
};

const seeds = argValue('seeds', 3);
const years = argValue('years', 10);
const TICKS_PER_YEAR = 8640;

const reportsDir = resolve(import.meta.dir, '../../reports');
mkdirSync(reportsDir, { recursive: true });

const started = Date.now();
const perSeed: {
  seed: string;
  ticksCompleted: number;
  finalPopulation: number;
  populationChangePct: number;
  errors: number;
  invariantViolations: number;
  ticksPerSecond: number;
}[] = [];

let totalErrors = 0;
let totalInvariantViolations = 0;

// Genesis pins the canonical fixture seeds (shared/src/genesis.ts); the sweep
// rotates across all three for multi-seed coverage.
const CANONICAL_SEEDS = ['thecity-001', 'thecity-002', 'thecity-003'];

for (let s = 0; s < seeds; s++) {
  const seed = CANONICAL_SEEDS[s % CANONICAL_SEEDS.length]!;
  const t0 = performance.now();
  const runner = new HeadlessRunner({
    seed,
    runLocale: 'en',
    totalTicks: years * TICKS_PER_YEAR,
    profileCap: 600,
  });
  const result = runner.run();
  const elapsedS = (performance.now() - t0) / 1000;

  totalErrors += result.errors.length;
  totalInvariantViolations += result.invariantViolations.length;
  perSeed.push({
    seed,
    ticksCompleted: result.ticksCompleted,
    finalPopulation: result.finalPopulation,
    populationChangePct: populationChangePct(140, result.finalPopulation),
    errors: result.errors.length,
    invariantViolations: result.invariantViolations.length,
    ticksPerSecond: Math.round(result.ticksCompleted / Math.max(0.001, elapsedS)),
  });
  console.log(`seed ${seed}: ${result.ticksCompleted} ticks in ${elapsedS.toFixed(1)}s → ${perSeed[s]!.ticksPerSecond} ticks/s`);
}

// Metrics the runner telemetries today; economy metrics stay not_measured.
const avgPopulationChange = perSeed.reduce((sum, p) => sum + p.populationChangePct, 0) / perSeed.length;
const metrics: CalibrationMetrics = {
  foodRatio: null, // economy telemetry pending
  winterCoverAvgDays: null,
  winterCoverBadDays: null,
  starvationShare: null,
  unemploymentShare: null,
  gini: null,
  priceBandShare: null,
  populationChangePct: avgPopulationChange,
};

const evaluation = evaluateCalibration(metrics);
const report = {
  generatedAt: new Date().toISOString(),
  config: { seeds, years, ticksPerYear: TICKS_PER_YEAR, profileCap: 600 },
  durationMs: Date.now() - started,
  perSeed,
  totals: { errors: totalErrors, invariantViolations: totalInvariantViolations },
  metrics,
  evaluation,
  note: 'not_measured metrics are honest gaps, never estimates (13 §13.7).',
};

const path = resolve(reportsDir, `calibration-${Date.now()}.json`);
writeFileSync(path, JSON.stringify(report, null, 2));
console.log(`\nsweep report: ${path}`);
console.log(`population change (avg): ${(avgPopulationChange * 100).toFixed(2)}%`);
console.log(`not measured: ${evaluation.notMeasured.join(', ') || 'none'}`);
if (totalErrors > 0 || totalInvariantViolations > 0) {
  console.error(`SWEEP FAILED: ${totalErrors} errors, ${totalInvariantViolations} invariant violations`);
  process.exit(1);
}
