import { describe, expect, test } from 'bun:test';
import { interpolateTickPos } from '../src/sim/publish-interp.ts';
import { Scheduler, type Speed } from '../src/sim/scheduler.ts';

/**
 * #48: the agents channel publishes tick-interpolated positions at drain
 * cadence so clients glide instead of being yanked back at every sample
 * arrival (server truth is a per-tick staircase).
 */
describe('tick-interpolated publication (#48)', () => {
  test('interpolateTickPos lerps between tick positions', () => {
    const p = interpolateTickPos({ x: 0, z: 0 }, { x: 6, z: 2 }, 0.5);
    expect(p).toEqual({ x: 3, z: 1 });
  });

  test('frac clamps outside [0,1]', () => {
    expect(interpolateTickPos({ x: 0, z: 0 }, { x: 6, z: 0 }, -1)).toEqual({ x: 0, z: 0 });
    expect(interpolateTickPos({ x: 0, z: 0 }, { x: 6, z: 0 }, 3)).toEqual({ x: 6, z: 0 });
  });

  test('scheduler exposes fractional progress within the tick interval', () => {
    const clock = { now: 0 };
    const s = new Scheduler({
      speed: 10 as Speed, clock, maxSpeed: 600, onTick: () => { /* noop */ },
    });
    s.start();
    clock.now = 3000; // 3 s into a 6 s interval at 10×
    expect(s.runDue()).toBe(0);
    expect(s.tickFrac()).toBeCloseTo(0.5, 5);
    clock.now = 6000; // tick boundary: tick fires, frac resets toward 0
    expect(s.runDue()).toBe(1);
    expect(s.tickFrac()).toBeCloseTo(0, 5);
  });
});
