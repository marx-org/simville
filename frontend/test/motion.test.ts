import { describe, expect, test } from 'bun:test';
import { createMotionTracker, createSimClock, MAX_DEAD_RECKON_TICKS, MAX_SAMPLE_VELOCITY_M } from '../src/scene/motion.ts';

describe('motion tracker (17 §17.2 sparse-sample interpolation, #46)', () => {
  test('velocity from consecutive samples; dead-reckon stays continuous between them', () => {
    const t = createMotionTracker();
    t.sample('a', 0, { x: 0, z: 0 });
    t.sample('a', 1, { x: 6, z: 0 });
    expect(t.render('a', 1)).toEqual({ x: 6, z: 0 });
    expect(t.render('a', 1.5)).toEqual({ x: 9, z: 0 });
    expect(t.render('a', 2)).toEqual({ x: 12, z: 0 });
  });

  test('dead-reckoning is capped — position never runs away', () => {
    const t = createMotionTracker();
    t.sample('a', 0, { x: 0, z: 0 });
    t.sample('a', 1, { x: 6, z: 0 });
    const far = t.render('a', 1 + MAX_DEAD_RECKON_TICKS + 10)!;
    expect(far.x).toBeCloseTo(6 + MAX_SAMPLE_VELOCITY_M * MAX_DEAD_RECKON_TICKS, 5);
  });

  test('single sample holds still; unknown ids render undefined (caller falls back)', () => {
    const t = createMotionTracker();
    t.sample('a', 5, { x: 3, z: 4 });
    expect(t.render('a', 9)).toEqual({ x: 3, z: 4 });
    expect(t.render('ghost', 9)).toBeUndefined();
  });

  test('velocity capped at the sim walk speed — absurd deltas cannot produce teleport velocity', () => {
    const t = createMotionTracker();
    t.sample('a', 0, { x: 0, z: 0 });
    t.sample('a', 1, { x: 100, z: 0 }); // 100 m in one tick: position honored…
    expect(t.render('a', 2)).toEqual({ x: 106, z: 0 });   // …but extrapolation walks ≤6 m/tick
    expect(t.render('a', 9)).toEqual({ x: 100 + 6 * MAX_DEAD_RECKON_TICKS, z: 0 }); // capped
  });

  test('sim clock extrapolates at the selected speed and freezes on pause', () => {
    const c = createSimClock();
    const now = Date.now();
    c.sync({ tick: 0, speed: 600, paused: false }, now);
    expect(c.simTick(now + 1000)).toBeCloseTo(100, 6); // 600× = 100 ticks per wall second (#49 base)
    c.sync({ tick: 0, speed: 1, paused: false }, now);
    expect(c.simTick(now + 6000)).toBeCloseTo(1, 6); // 1× = 1 tick per 6 s (#49 base)
    c.sync({ tick: 100, speed: 600, paused: true }, now);
    expect(c.simTick(now + 5000)).toBeCloseTo(100, 6); // paused: frozen
    c.sync({ tick: 100, speed: 1, paused: false }, now);
    expect(c.simTick(now + 1000)).toBeCloseTo(100 + 1 / 6, 6); // speed change: continuous (#49 base)
    expect(c.speed()).toBe(1);
  });

  test('eased render keeps motion continuous across sample arrivals (#48)', () => {
    const t = createMotionTracker();
    t.sample('a', 0, { x: 0, z: 0 });
    t.sample('a', 1, { x: 6, z: 0 });
    let prev = t.render('a', 1.99, 16)!; // dead-reckoned ≈ 11.94
    t.sample('a', 2, { x: 6.5, z: 0 });  // lagging server sample
    let maxStep = 0;
    for (let i = 0; i < 30; i++) {
      const p = t.render('a', 2 + (i + 1) * 0.0027, 16)!;
      maxStep = Math.max(maxStep, Math.hypot(p.x - prev.x, p.z - prev.z));
      prev = p;
    }
    // A hard jump would collapse |render − truth| in one frame; the ease spreads it.
    expect(maxStep).toBeLessThan(0.5);
    expect(Math.abs(prev.x - 6.5)).toBeLessThan(1); // converges to truth
  });

  test('status correction is smooth — poll lag never teleports the clock (#49 base)', () => {
    const c = createSimClock();
    const now = Date.now();
    c.sync({ tick: 0, speed: 600, paused: false }, now);
    expect(c.simTick(now + 1000)).toBeCloseTo(100, 6); // 600× = 100 ticks per wall second
    // Small drift (< 2 ticks): smooth 25% correction, never a snap.
    const extrap = c.simTick(now + 1000);
    c.sync({ tick: extrap + 1, speed: 600, paused: false }, now + 1000);
    const t1 = c.simTick(now + 1000);
    expect(t1).toBeGreaterThan(extrap);
    expect(t1).not.toBeCloseTo(extrap + 1, 6);
  });

  test('un-synced clock extrapolates from creation, never from epoch (#46)', () => {
    const c = createSimClock();
    const now = Date.now();
    expect(c.simTick(now)).toBe(0);
    expect(c.simTick(now + 6000)).toBeCloseTo(1, 6); // 1×: 1 tick per 6 s (#49 base)
    // First sync snaps to server truth (#48): the old 25% crawl from a
    // phantom anchor made the scene strobe day↔night while the clock sat still.
    c.sync({ tick: 900, speed: 10, paused: false }, now);
    expect(c.simTick(now)).toBeCloseTo(900, 6);
  });
});
