import { describe, expect, test } from 'bun:test';
import { createMotionTracker, CORRECT_TAU_MS } from '../src/scene/motion.ts';

/**
 * #48: dense smooth server stream + eased anchor. Velocity changes (stop/
 * start/turn) must glide over ~CORRECT_TAU_MS, never collapse in one frame;
 * steady walking must advance uniformly at 60 fps.
 */
describe('eased motion tracker (#48)', () => {
  test('first sample anchors immediately (no ease-in from origin)', () => {
    const t = createMotionTracker();
    t.sample('a', 0, { x: 3, z: 4 });
    expect(t.render('a', 0)).toEqual({ x: 3, z: 4 });
  });

  test('velocity change glides: no single-frame collapse', () => {
    const t = createMotionTracker();
    t.sample('a', 0, { x: 0, z: 0 });
    t.sample('a', 1, { x: 6, z: 0 }); // walking at 6 m/tick
    for (let i = 0; i < 40; i++) t.render('a', 1 + (i + 1) * 0.0027, 16); // settle walking
    t.sample('a', 1.1, { x: 6.6, z: 0 }); // last walking step
    t.sample('a', 1.2, { x: 6.6, z: 0 }); // sudden stop: zero step
    let maxStep = 0;
    let prev = t.render('a', 1.2, 16)!;
    for (let i = 0; i < 40; i++) {
      const p = t.render('a', 1.2 + (i + 1) * 0.0027, 16)!;
      maxStep = Math.max(maxStep, Math.hypot(p.x - prev.x, p.z - prev.z));
      prev = p;
    }
    // A hard rebase would jump |Δvel|×ahead in one frame; easing spreads it.
    expect(maxStep).toBeLessThan(0.5);
  });

  test('steady dense stream advances uniformly at 60 fps', () => {
    const t = createMotionTracker();
    // Server lerp: +0.046 m per 100 ms = 0.0167 ticks at 10× (2.76 m/tick).
    let tick = 0;
    t.sample('a', tick, { x: 0, z: 0 });
    for (let i = 1; i <= 10; i++) {
      tick += 0.0167;
      t.sample('a', tick, { x: i * 0.046, z: 0 });
    }
    const steps: number[] = [];
    for (let i = 0; i < 10; i++) t.render('a', tick, 16); // settle anchor onto stream
    let prev = t.render('a', tick, 16)!;
    for (let i = 0; i < 6; i++) { // ~100 ms of frames between samples
      const p = t.render('a', tick + (i + 1) * 0.0027, 16)!;
      steps.push(Math.hypot(p.x - prev.x, p.z - prev.z));
      prev = p;
    }
    for (const s of steps) expect(s).toBeLessThan(0.02);
    expect(steps[0]!).toBeGreaterThan(0); // moving, not frozen
  });

  test('ease constant is exported and positive', () => {
    expect(CORRECT_TAU_MS).toBeGreaterThan(0);
  });
});
