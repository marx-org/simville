import { describe, expect, test } from 'bun:test';
import { orbitFromPointer, cameraPositionFromOrbit, ORBIT_LIMITS } from '../src/scene/camera-controls.ts';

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
});
