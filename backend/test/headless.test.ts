import { describe, expect, test } from 'bun:test';
import { HeadlessRunner, type RunnerConfig } from '../src/sim/headless.ts';
import { createGenesis } from '../../shared/src/genesis.ts';
import { coreStateHash } from '../../shared/src/determinism/hash.ts';

const config: RunnerConfig = {
  seed: 'thecity-001',
  runLocale: 'en',
  totalTicks: 25920, // 3 sim years = 3 * 8640 ticks
  profileCap: 600,
};

describe('rules-only 3-year headless fixture (P0 exit)', () => {
  test('runs 3 sim years with ≥130 residents and 0 errors', () => {
    const runner = new HeadlessRunner(config);
    const result = runner.run();
    expect(result.errors).toEqual([]);
    expect(result.finalPopulation).toBeGreaterThanOrEqual(130);
    expect(result.ticksCompleted).toBe(25920);
    expect(result.fixtureDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(result.measuredProfileCap).toBe(600);
  }, 30000);

  test('invariants hold continuously (conservation, bounds, population, calendar)', () => {
    const runner = new HeadlessRunner(config);
    const result = runner.run();
    expect(result.invariantViolations).toEqual([]);
    expect(result.finalTick).toBe(25919);
    expect(result.finalTime.year).toBe(3); // tick 25919 is still year 3
    expect(result.finalTime.season).toBe('winter'); // day 360 of year 3
  }, 30000);

  test('deterministic: same seed produces identical digest', () => {
    const a = new HeadlessRunner(config).run();
    const b = new HeadlessRunner(config).run();
    expect(a.fixtureDigest).toBe(b.fixtureDigest);
    expect(a.finalPopulation).toBe(b.finalPopulation);
  }, 60000);

  test('P0 exit: no full lifecycle/faith calibration claim; later systems FEATURE_NOT_ENABLED', () => {
    const runner = new HeadlessRunner(config);
    const result = runner.run();
    expect(result.enabledSystems).toContain('survival');
    expect(result.enabledSystems).toContain('economy');
    expect(result.disabledSystems).toContain('lifecycle');
    expect(result.disabledSystems).toContain('faith');
    expect(result.disabledSystems).toContain('knowledge');
  }, 30000);

  test('genesis 001/002/003 all produce valid 3-year runs', () => {
    for (const seed of ['thecity-001', 'thecity-002', 'thecity-003']) {
      const runner = new HeadlessRunner({ ...config, seed });
      const result = runner.run();
      expect(result.errors).toEqual([]);
      expect(result.finalPopulation).toBeGreaterThanOrEqual(130);
    }
  }, 90000);
});
