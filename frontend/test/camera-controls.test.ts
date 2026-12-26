import { describe, expect, test } from 'bun:test';
import { orbitFromPointer, cameraPositionFromOrbit, applyCameraKey, DEFAULT_ORBIT, ORBIT_LIMITS } from '../src/scene/camera-controls.ts';

describe('primitive camera controls (17 §17.4)', () => {
  test('orbit starts at a high overview', () => {
    const state = { theta: 0, phi: 0.9, radius: 120, target: { x: 0, z: 0 } };
    const pos = cameraPositionFromOrbit(state);
    expect(pos.y).toBeGreaterThan(0);
  });

  test('pointer drag rotates theta/phi within limits', () => {
    const state = { theta: 0, phi: 0.9, radius: 120, target: { x: 0, z: 0 } };
    const rotated = orbitFromPointer(state, 100, 50, 0);
    expect(rotated.theta).not.toBe(state.theta);
    expect(rotated.phi).toBeGreaterThanOrEqual(ORBIT_LIMITS.minPhi);
    expect(rotated.phi).toBeLessThanOrEqual(ORBIT_LIMITS.maxPhi);
  });

  test('phi clamped at both limits', () => {
    const low = { theta: 0, phi: 0.9, radius: 120, target: { x: 0, z: 0 } };
    let s = low;
    for (let i = 0; i < 100; i++) s = orbitFromPointer(s, 0, 1000, 0);
    expect(s.phi).toBeLessThanOrEqual(ORBIT_LIMITS.maxPhi);
    s = low;
    for (let i = 0; i < 100; i++) s = orbitFromPointer(s, 0, -1000, 0);
    expect(s.phi).toBeGreaterThanOrEqual(ORBIT_LIMITS.minPhi);
  });

  test('wheel zoom clamped to min/max radius', () => {
    const state = { theta: 0, phi: 0.9, radius: 120, target: { x: 0, z: 0 } };
    let zoomed = state;
    for (let i = 0; i < 100; i++) zoomed = orbitFromPointer(zoomed, 0, 0, -500);
    expect(zoomed.radius).toBeGreaterThanOrEqual(ORBIT_LIMITS.minRadius);
    let out = state;
    for (let i = 0; i < 100; i++) out = orbitFromPointer(out, 0, 0, 500);
    expect(out.radius).toBeLessThanOrEqual(ORBIT_LIMITS.maxRadius);
  });

  test('camera position orbits the target', () => {
    const state = { theta: Math.PI / 2, phi: Math.PI / 4, radius: 50, target: { x: 10, z: 20 } };
    const pos = cameraPositionFromOrbit(state);
    const dist = Math.hypot(pos.x - state.target.x, pos.y, pos.z - state.target.z);
    expect(dist).toBeCloseTo(50, 6);
  });

  test('normative key actions rotate, tilt, move and reset within limits', () => {
    const base = { theta: 0, phi: 0.9, radius: 120, target: { x: 0, z: 0 } };
    expect(applyCameraKey(base, 'rotate-left').theta).toBeLessThan(base.theta);
    expect(applyCameraKey(base, 'rotate-right').theta).toBeGreaterThan(base.theta);
    expect(applyCameraKey(base, 'tilt-up').phi).toBeLessThan(base.phi);
    expect(applyCameraKey(base, 'tilt-down').phi).toBeGreaterThan(base.phi);

    // Tilt clamps at both limits.
    let up = base;
    for (let i = 0; i < 100; i++) up = applyCameraKey(up, 'tilt-up');
    expect(up.phi).toBeGreaterThanOrEqual(ORBIT_LIMITS.minPhi);
    let down = base;
    for (let i = 0; i < 100; i++) down = applyCameraKey(down, 'tilt-down');
    expect(down.phi).toBeLessThanOrEqual(ORBIT_LIMITS.maxPhi);

    // Movement translates the target; reset returns to the default view.
    const moved = applyCameraKey(base, 'move-forward');
    expect(moved.target).not.toEqual(base.target);
    expect(applyCameraKey(moved, 'reset-view')).toEqual(DEFAULT_ORBIT);

    // Non-visual actions leave the orbit untouched.
    expect(applyCameraKey(base, 'pause')).toBe(base);
    expect(applyCameraKey(base, 'collider-debug')).toBe(base);
    expect(applyCameraKey(base, 'close-modal')).toBe(base);
  });
});
