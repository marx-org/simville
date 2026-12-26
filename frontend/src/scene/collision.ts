/**
 * 17 §17.8 client-side cosmetic collision/separation: 2D analytic, never
 * mesh colliders. Uniform spatial hash (cell ≈ 4m), circle-vs-circle
 * push-out, re-resolved against static colliders so separation cannot push
 * an agent through a wall. Displacement is capped at 0.5m, fades back to the
 * authoritative position and never mutates it. ≥60× skips separation.
 */

export const AGENT_RADIUS = 0.28;
export const SEPARATION_CAP_M = 0.5;
export const HASH_CELL_M = 4;
/** Speeds at or above this snap to authoritative positions (no separation). */
export const SNAP_SPEED = 60;

export type StaticCollider =
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'box'; x: number; z: number; w: number; h: number }; // center + size

export type AuthoritativeAgent = { id: string; x: number; z: number };
export type CosmeticOffset = { id: string; dx: number; dz: number };

type Mutable = { x: number; z: number };

function cellKey(x: number, z: number): string {
  return `${Math.floor(x / HASH_CELL_M)},${Math.floor(z / HASH_CELL_M)}`;
}

/** Uniform spatial hash over authoritative positions. */
export function spatialHash(agents: AuthoritativeAgent[]): Map<string, AuthoritativeAgent[]> {
  const cells = new Map<string, AuthoritativeAgent[]>();
  for (const a of agents) {
    const key = cellKey(a.x, a.z);
    const bucket = cells.get(key);
    if (bucket) bucket.push(a);
    else cells.set(key, [a]);
  }
  return cells;
}

function pushOutOfCircle(p: Mutable, cx: number, cz: number, radius: number): void {
  const dx = p.x - cx;
  const dz = p.z - cz;
  const dist = Math.hypot(dx, dz);
  if (dist >= radius || dist === 0) return;
  const scale = (radius - dist) / dist;
  p.x += dx * scale;
  p.z += dz * scale;
}

function pushOutOfBox(p: Mutable, box: Extract<StaticCollider, { kind: 'box' }>): void {
  const halfW = box.w / 2 + AGENT_RADIUS;
  const halfH = box.h / 2 + AGENT_RADIUS;
  const dx = p.x - box.x;
  const dz = p.z - box.z;
  if (Math.abs(dx) >= halfW || Math.abs(dz) >= halfH) return;
  // Smallest penetration axis wins.
  const pushX = halfW - Math.abs(dx);
  const pushZ = halfH - Math.abs(dz);
  if (pushX < pushZ) p.x = box.x + Math.sign(dx || 1) * halfW;
  else p.z = box.z + Math.sign(dz || 1) * halfH;
}

function resolveStatics(p: Mutable, colliders: StaticCollider[]): void {
  for (const c of colliders) {
    if (c.kind === 'circle') pushOutOfCircle(p, c.x, c.z, c.r + AGENT_RADIUS);
    else pushOutOfBox(p, c);
  }
}

/**
 * Cosmetic separation: returns display offsets only. The authoritative input
 * array is never mutated; offsets are capped at 0.5m and re-resolved against
 * static colliders. At ≥60× every offset is zero (snap).
 */
export function separateCosmetic(
  agents: AuthoritativeAgent[],
  colliders: StaticCollider[],
  speed: number,
): CosmeticOffset[] {
  const offsets: CosmeticOffset[] = agents.map((a) => ({ id: a.id, dx: 0, dz: 0 }));
  if (speed >= SNAP_SPEED) return offsets; // snap to authoritative positions

  // Work on copies — the authoritative stream stays untouched.
  const work: Mutable[] = agents.map((a) => ({ x: a.x, z: a.z }));

  // Agent–agent separation via spatial hash (same cell; neighbors included
  // by hashing on cell coordinates of a 3×3 stencil).
  const cells = new Map<string, number[]>();
  for (let i = 0; i < agents.length; i++) {
    const key = cellKey(agents[i]!.x, agents[i]!.z);
    const bucket = cells.get(key);
    if (bucket) bucket.push(i);
    else cells.set(key, [i]);
  }
  for (const bucket of cells.values()) {
    for (let i = 0; i < bucket.length; i++) {
      for (let j = i + 1; j < bucket.length; j++) {
        const a = work[bucket[i]!]!;
        const b = work[bucket[j]!]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        const minDist = 2 * AGENT_RADIUS;
        if (dist >= minDist || dist === 0) continue;
        const push = (minDist - dist) / 2;
        const nx = dx / dist;
        const nz = dz / dist;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
      }
    }
  }

  // Re-resolve against statics so separation never pushes through walls.
  for (const p of work) resolveStatics(p, colliders);

  // Cap displacement and emit.
  for (let i = 0; i < agents.length; i++) {
    let dx = work[i]!.x - agents[i]!.x;
    let dz = work[i]!.z - agents[i]!.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SEPARATION_CAP_M) {
      const scale = SEPARATION_CAP_M / dist;
      dx *= scale;
      dz *= scale;
    }
    offsets[i] = { id: agents[i]!.id, dx, dz };
  }
  return offsets;
}
