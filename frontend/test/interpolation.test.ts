import { describe, expect, test } from 'bun:test';
import { sampleAlongPath, interpolateAgent, pathLength, MAX_INTERP_STEP_M } from '../src/state/interpolation.ts';

type Point = { x: number; z: number };

function distanceToPolyline(p: Point, path: Point[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!, b = path[i + 1]!;
    const vx = b.x - a.x, vz = b.z - a.z;
    const len2 = vx * vx + vz * vz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / len2));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * vx), p.z - (a.z + t * vz)));
  }
  return best;
}

describe('T-UI client-side interpolation (10 §10.5, 18 §18.6)', () => {
  test('sampleAlongPath walks segments, never cuts chords', () => {
    const path: Point[] = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }];
    expect(sampleAlongPath(path, 5)).toEqual({ x: 5, z: 0 });
    expect(sampleAlongPath(path, 10)).toEqual({ x: 10, z: 0 }); // corner
    expect(sampleAlongPath(path, 15)).toEqual({ x: 10, z: 5 });
    // Chord-cutting would put the midpoint at (5,5); walking gives (10,0)→(10,5).
    const mid = sampleAlongPath(path, 15);
    expect(mid.x).toBe(10);
  });

  test('samples clamp at path ends', () => {
    const path: Point[] = [{ x: 0, z: 0 }, { x: 10, z: 0 }];
    expect(sampleAlongPath(path, -5)).toEqual({ x: 0, z: 0 });
    expect(sampleAlongPath(path, 999)).toEqual({ x: 10, z: 0 });
  });

  test('pathLength sums segments', () => {
    expect(pathLength([{ x: 0, z: 0 }, { x: 3, z: 4 }, { x: 3, z: 9 }])).toBe(10); // 5 + 5
  });

  test('interpolateAgent without valid path snaps to target (no chord cutting)', () => {
    const prev: Point = { x: 0, z: 0 };
    const target: Point = { x: 10, z: 10 };
    expect(interpolateAgent(prev, target, null, 0.5)).toEqual(target);
    expect(interpolateAgent(prev, target, [], 0.5)).toEqual(target);
    expect(interpolateAgent(prev, target, [prev], 0.5)).toEqual(target);
  });

  test('interpolateAgent walks the authoritative path', () => {
    const path: Point[] = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }];
    const p = interpolateAgent({ x: 0, z: 0 }, { x: 10, z: 10 }, path, 0.25); // 25% of 20 m = 5 m
    expect(p).toEqual({ x: 5, z: 0 });
  });

  test('every sampled point stays on the path (never inside solids)', () => {
    const path: Point[] = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 20, z: -20 }, { x: 40, z: -20 }];
    const total = pathLength(path);
    for (let d = 0; d <= total; d += 0.5) {
      const p = sampleAlongPath(path, d);
      expect(distanceToPolyline(p, path)).toBeLessThan(1e-9);
    }
  });

  test('MAX_INTERP_STEP_M matches walking speed 2.5 m/tick', () => {
    expect(MAX_INTERP_STEP_M).toBe(2.5);
  });
});
