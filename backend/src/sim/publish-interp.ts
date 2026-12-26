/**
 * Publish-time tick interpolation (#48): simulation truth moves once per tick
 * (a staircase), so clients dead-reckoning between sparse samples get yanked
 * back at every arrival. The live server publishes positions lerped between
 * the previous and current tick truth at drain cadence (10 Hz), which is a
 * pure deterministic function of (prevTickPos, tickPos, tickFrac) — replay
 * and snapshots keep the per-tick truth untouched.
 */
export type TickPos = { x: number; z: number };

export function interpolateTickPos(prev: TickPos, cur: TickPos, frac: number): TickPos {
  const f = Math.max(0, Math.min(1, frac));
  return { x: prev.x + (cur.x - prev.x) * f, z: prev.z + (cur.z - prev.z) * f };
}
