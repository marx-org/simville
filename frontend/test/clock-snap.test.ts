import { describe, expect, test } from 'bun:test';
import { createSimClock, CLOCK_CORRECTION } from '../src/scene/motion.ts';

/**
 * #48: the anchor must snap to server truth on first sync / big gap, and keep
 * the smooth 25% correction for normal drift. The convergence crawl made the
 * scene strobe day↔night while the REST clock sat still.
 */
describe('sim clock anchor snapping (#48)', () => {
  test('first sync snaps to the server tick instead of crawling 25%', () => {
    const c = createSimClock();
    c.sync({ tick: 100, speed: 1, paused: false }, 1000);
    expect(c.simTick(1000)).toBeCloseTo(100, 6);
  });

  test('gap above the threshold snaps; sub-threshold drift stays smooth', () => {
    const c = createSimClock();
    c.sync({ tick: 10, speed: 1, paused: false }, 0); // first: snap to 10
    // Sub-threshold drift: 25% correction, never the raw server value.
    const extrapolated = c.simTick(1000); // 10 + 1000*1/6000 ≈ 10.1667 (#49 base)
    c.sync({ tick: extrapolated + 1, speed: 1, paused: false }, 1000);
    const smoothed = c.simTick(1000);
    expect(smoothed).not.toBeCloseTo(extrapolated + 1, 6);
    expect(smoothed).toBeGreaterThan(extrapolated);
    // Big gap: instant snap.
    c.sync({ tick: extrapolated + 50, speed: 1, paused: false }, 1000);
    expect(c.simTick(1000)).toBeCloseTo(extrapolated + 50, 6);
  });

  test('speed change does not resurrect a stale anchor gap (#49 base)', () => {
    const c = createSimClock();
    c.sync({ tick: 5, speed: 1, paused: false }, 0);
    c.sync({ tick: 5, speed: 10, paused: false }, 3000); // 0.5-tick drift < snap threshold
    const t0 = c.simTick(3000);
    const t1 = c.simTick(4000);
    expect(t0).toBeGreaterThanOrEqual(5);
    expect(t1 - t0).toBeCloseTo(10 / 6, 5); // 1 s at 10× = 10/6 ticks on the 6000 ms base
  });

  test('correction fraction constant unchanged (smooth path intact)', () => {
    expect(CLOCK_CORRECTION).toBe(0.25);
  });
});
