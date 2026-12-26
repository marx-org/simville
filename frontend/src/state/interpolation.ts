export type Point = { x: number; z: number };

/** 18 §18.6: walking speed 2.5 m per tick; interpolation never exceeds it. */
export const MAX_INTERP_STEP_M = 2.5;

export function pathLength(path: Point[]): number {
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!, b = path[i + 1]!;
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

/**
 * 10 §10.5: client-side interpolation walks the authoritative path segment by
 * segment — never a straight chord between waypoints (no chord cutting).
 */
export function sampleAlongPath(path: Point[], distanceM: number): Point {
  if (path.length === 0) throw new Error('INTERP: empty path');
  if (path.length === 1) return { ...path[0]! };
  let remaining = Math.max(0, distanceM);
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!, b = path[i + 1]!;
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    if (remaining <= seg) {
      const t = seg === 0 ? 0 : remaining / seg;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    remaining -= seg;
  }
  return { ...path[path.length - 1]! };
}

/**
 * Interpolate an agent between authoritative states. Without a valid path the
 * agent snaps to the target instead of lerping through solids.
 */
export function interpolateAgent(prev: Point, target: Point, path: Point[] | null, alpha: number): Point {
  void prev;
  if (!path || path.length < 2) return { ...target };
  const a = Math.max(0, Math.min(1, alpha));
  return sampleAlongPath(path, pathLength(path) * a);
}
