import { RIVER_CENTRE } from '../../../shared/src/content/layout.ts';

/**
 * Diorama heightfield (#56): flat village core (buildings/agents stay at y=0),
 * carved river channel, and smooth outer hills. Deterministic — pure function
 * of (x, z), no wall time or RNG streams.
 */
export const RIVER_HALF_WIDTH = 3.6;
export const CORE_X = 92;
export const CORE_Z = 52;
const CHANNEL_DEPTH = 0.45;

function segmentDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

export function riverDistance(x: number, z: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < RIVER_CENTRE.length - 1; i++) {
    best = Math.min(best, segmentDistance(x, z, RIVER_CENTRE[i]!.x, RIVER_CENTRE[i]!.z, RIVER_CENTRE[i + 1]!.x, RIVER_CENTRE[i + 1]!.z));
  }
  return best;
}

const smooth = (t: number): number => Math.max(0, Math.min(1, t));
const smoothstep = (t: number): number => { const s = smooth(t); return s * s * (3 - 2 * s); };

/** Deterministic value noise from integer lattice hashing. */
export function hashNoise(x: number, z: number): number {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

export function terrainHeight(x: number, z: number): number {
  const d = riverDistance(x, z);
  // Channel: full depth inside half-width, easing to 0 at +2.5m beyond.
  if (d < RIVER_HALF_WIDTH + 2.5) {
    return -CHANNEL_DEPTH * (1 - smoothstep((d - RIVER_HALF_WIDTH) / 2.5));
  }
  const ox = smooth((Math.abs(x) - CORE_X) / 8);
  const oz = smooth((Math.abs(z) - CORE_Z) / 8);
  const outer = Math.max(ox, oz);
  if (outer <= 0) return 0;
  const hill = 3.2 * outer * outer + 0.9 * hashNoise(x / 14, z / 14) * outer;
  return hill;
}

/** Vertex colour: grass variation, field soil patches, sandy banks, forest tint. */
export function terrainColor(x: number, z: number): [number, number, number] {
  const d = riverDistance(x, z);
  if (d <= RIVER_HALF_WIDTH) return [0.45, 0.55, 0.5];
  if (d < RIVER_HALF_WIDTH + 2.5) return [0.72, 0.64, 0.48];
  const n = hashNoise(Math.round(x / 7), Math.round(z / 7));
  const field = hashNoise(Math.round(x / 24), Math.round(z / 24)) > 0.62 && Math.abs(z) < 52;
  if (field) return [0.5 + 0.06 * n, 0.4 + 0.05 * n, 0.26];
  const forest = (Math.abs(x) > CORE_X || Math.abs(z) > CORE_Z) && n > 0.45;
  if (forest) return [0.32 + 0.08 * n, 0.45 + 0.09 * n, 0.24];
  return [0.42 + 0.12 * n, 0.6 + 0.1 * n, 0.3 + 0.06 * n];
}
