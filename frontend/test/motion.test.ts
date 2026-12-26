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
    expect(c.simTick(now + 1000)).toBeCloseTo(10, 6); // 600× = 10 ticks per wall second
    c.sync({ tick: 0, speed: 1, paused: false }, now);
    expect(c.simTick(now + 60000)).toBeCloseTo(1, 6); // 1× = 1 tick per wall minute
    c.sync({ tick: 100, speed: 600, paused: true }, now);
    expect(c.simTick(now + 5000)).toBeCloseTo(100, 6); // paused: frozen
    c.sync({ tick: 100, speed: 1, paused: false }, now);
    expect(c.simTick(now + 1000)).toBeCloseTo(100 + 1 / 60, 6); // speed change: continuous
    expect(c.speed()).toBe(1);
  });

  test('rebase keeps render continuous across sample arrivals', () => {
    const t = createMotionTracker();
    t.sample('a', 0, { x: 0, z: 0 });
    t.sample('a', 1, { x: 6, z: 0 });
    const before = t.render('a', 1.99)!; // dead-reckoned ≈ 11.94
    const rendered = t.render('a', 2)!;
    t.sample('a', 2, { x: 6.5, z: 0 });  // lagging server sample
    t.rebase('a', rendered);
    const after = t.render('a', 2)!;
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.2);
  });

  test('status correction is smooth — poll lag never teleports the clock', () => {
    const c = createSimClock();
    const now = Date.now();
    c.sync({ tick: 0, speed: 600, paused: false }, now);
    expect(c.simTick(now + 1000)).toBeCloseTo(10, 6);
    c.sync({ tick: 8, speed: 600, paused: false }, now + 1000); // server "behind" by 2 ticks
    const t1 = c.simTick(now + 1000);
    expect(t1).toBeGreaterThan(9);
    expect(t1).toBeLessThan(10);
  });

  test('un-synced clock extrapolates from creation, never from epoch (#46)', () => {
    const c = createSimClock();
    const now = Date.now();
    expect(c.simTick(now)).toBe(0);
    expect(c.simTick(now + 5000)).toBeLessThan(0.2); // 1×: 5 s ≈ 0.083 ticks
    // First sync converges toward server truth from a sane anchor.
    c.sync({ tick: 900, speed: 10, paused: false }, now);
    expect(c.simTick(now)).toBeGreaterThan(200);
    expect(c.simTick(now)).toBeLessThan(900);
  });
});
