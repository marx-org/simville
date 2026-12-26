/**
 * 17 §17.2 two-clock animation: the authoritative backend tick (sampled ≤10Hz
 * by WS frames) drives interpolation on the 60fps render clock. ≥60× snaps
 * positions to avoid smearing; ≤10× lerps smoothly.
 */

export type Vec2 = { x: number; z: number };

/** Speeds at or above this snap instead of interpolating (17 §17.2). */
export const SNAP_SPEED = 60;

/** Authoritative sampling rate: one sim sample per 100ms (≤10Hz). */
export const SAMPLE_INTERVAL_MS = 100;

export function shouldSnapPositions(speed: number): boolean {
  return speed >= SNAP_SPEED;
}

export function lerpPosition(prev: Vec2, next: Vec2, alpha: number): Vec2 {
  return {
    x: prev.x + (next.x - prev.x) * alpha,
    z: prev.z + (next.z - prev.z) * alpha,
  };
}

/** Shortest signed angle difference in (−π, π]: 350°→10° is +20°, not −340°. */
export function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Shortest-angle slerp for heading. */
export function slerpHeading(from: number, to: number, alpha: number): number {
  return from + shortestAngleDelta(from, to) * alpha;
}

export type TwoClock = {
  simTick(): number;
  advanceRender(nowMs: number): void;
  alpha(): number;
  previous(id: string): Vec2 | undefined;
  current(id: string): Vec2 | undefined;
  sampleSim(tick: number, positions: Record<string, Vec2>): void;
};

/**
 * Two clocks: `sampleSim` records authoritative positions (≤10Hz),
 * `advanceRender` moves the render clock; `alpha()` is the interpolation
 * factor between the last two samples, clamped to [0,1].
 */
export function createTwoClock(): TwoClock {
  let tick = 0;
  let prev: Record<string, Vec2> = {};
  let curr: Record<string, Vec2> = {};
  let lastSampleMs = 0;
  let renderMs = 0;

  return {
    simTick: () => tick,
    advanceRender(nowMs) {
      renderMs = nowMs;
    },
    alpha() {
      const elapsed = renderMs - lastSampleMs;
      return Math.max(0, Math.min(1, elapsed / SAMPLE_INTERVAL_MS));
    },
    previous: (id) => prev[id],
    current: (id) => curr[id],
    sampleSim(nextTick, positions) {
      tick = nextTick;
      prev = curr;
      curr = positions;
      lastSampleMs = renderMs;
    },
  };
}
