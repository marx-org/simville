import type { Vec2 } from './two-clock.ts';

/**
 * Continuous villager motion on sparse authoritative samples (17 §17.2, #46).
 *
 * The server samples positions once per tick — 1/60 Hz at 1×, 1/6 Hz at 10× —
 * so a fixed-interval lerp (two-clock.ts) stop-gos. Instead: keep the last
 * sample plus a velocity, and dead-reckon forward on the 60 fps render clock
 * between samples, capped so nothing ever runs away. ≥60× snaps (17 §17.2).
 */

/** Ticks of dead-reckoning beyond the newest sample (bounded extrapolation). */
export const MAX_DEAD_RECKON_TICKS = 2;

/**
 * Ease time constant (ms) for pulling the rendered anchor toward the
 * authoritative target (#48). The server stream is smooth at 10 Hz; the ease
 * absorbs velocity changes (stop/start/turn) as short glides instead of the
 * single-frame collapses a hard rebase produced.
 */
export const CORRECT_TAU_MS = 180;

/** Mirrors the sim's per-tick walk cap (backend sim/commute.ts). */
export const MAX_SAMPLE_VELOCITY_M = 6;

export type MotionTracker = {
  /** Record an authoritative position sample (tick = server axis at arrival). */
  sample(id: string, tick: number, pos: Vec2): void;
  /**
   * Move the tracker's anchor to the currently rendered position while keeping
   * tick/velocity: callers call this right after `sample` so a new sample
   * never teleports the render — velocity absorbs the correction instead.
   * Kept for tests/legacy; the render loop no longer rebases (#48).
   */
  rebase(id: string, pos: Vec2): void;
  /**
   * Rendered position at a sim tick; `dtMs` eases the anchor toward the
   * authoritative target (0 = no ease, tests).
   */
  render(id: string, simTick: number, dtMs?: number): Vec2 | undefined;
  /** Current tracked velocity (m per tick) for facing/bob. */
  velocity(id: string): Vec2 | undefined;
  /** Debug snapshot of tracked state (e2e hooks, #46). */
  debug(): { id: string; tick: number; vel: Vec2; pos: Vec2 }[];
};

export function createMotionTracker(): MotionTracker {
  const state = new Map<string, { anchor: Vec2; target: Vec2; vel: Vec2; tick: number }>();
  return {
    sample(id, tick, pos) {
      const prev = state.get(id);
      let vel: Vec2 = { x: 0, z: 0 };
      if (prev && tick > prev.tick) {
        const dt = tick - prev.tick;
        const vx = (pos.x - prev.target.x) / dt;
        const vz = (pos.z - prev.target.z) / dt;
        const mag = Math.hypot(vx, vz);
        const scale = mag > MAX_SAMPLE_VELOCITY_M ? MAX_SAMPLE_VELOCITY_M / mag : 1;
        vel = { x: vx * scale, z: vz * scale };
        prev.vel = vel;
        prev.target = { ...pos };
        prev.tick = tick;
        return;
      }
      if (prev) return; // same-tick sample: velocity unchanged, target fresh
      state.set(id, { anchor: { ...pos }, target: { ...pos }, vel, tick });
    },
    rebase(id, pos) {
      const s = state.get(id);
      if (!s) return;
      s.anchor = { ...pos };
    },
    velocity(id) {
      return state.get(id)?.vel;
    },
    render(id, simTick, dtMs = 0) {
      const s = state.get(id);
      if (!s) return undefined;
      const ahead = Math.max(0, Math.min(simTick - s.tick, MAX_DEAD_RECKON_TICKS));
      const px = s.target.x + s.vel.x * ahead;
      const pz = s.target.z + s.vel.z * ahead;
      const k = dtMs > 0 ? 1 - Math.exp(-dtMs / CORRECT_TAU_MS) : 1;
      s.anchor = { x: s.anchor.x + (px - s.anchor.x) * k, z: s.anchor.z + (pz - s.anchor.z) * k };
      return { x: s.anchor.x, z: s.anchor.z };
    },
    debug() {
      return [...state.entries()].slice(0, 5).map(([id, s]) => ({ id, tick: s.tick, vel: s.vel, pos: s.anchor }));
    },
  };
}

export type SimClock = {
  /**
   * Re-anchor on every status poll. The anchor is corrected *smoothly*
   * (25% toward the server truth per poll) so poll lag never teleports the
   * render clock; paused clocks snap to the server tick (freeze at truth).
   */
  sync(status: { tick: number; speed: number; paused: boolean }, wallMs: number): void;
  /** Extrapolated sim tick at a wall-clock millisecond timestamp. */
  simTick(wallMs: number): number;
  speed(): number;
};

/** Fraction of the server-truth correction applied per status poll. */
export const CLOCK_CORRECTION = 0.25;

/** Wall ms per sim tick at 1× — must match the scheduler base (#49). */
export const CLOCK_BASE_TICK_MS = 6000;

/**
 * Gap (in ticks) above which the anchor snaps to server truth instead of
 * crawling (#48): the 25% correction is for normal drift; after page load or
 * a speed switch the crawl made the scene strobe day↔night.
 */
export const CLOCK_SNAP_GAP_TICKS = 2;

export function createSimClock(): SimClock {
  // Anchor at creation, not epoch 0: before the first status sync the clock
  // must extrapolate from "now", otherwise it carries ~10^7 phantom ticks
  // that poison the correction anchor and freeze the tracker (#46).
  const startWall = Date.now();
  let anchorWall = startWall;
  let anchorTick = 0;
  let speed = 1;
  let paused = false;
  let initialized = false;
  return {
    sync(status, wallMs) {
      if (status.paused) {
        anchorTick = status.tick;
        anchorWall = wallMs;
        speed = status.speed;
        paused = true;
        initialized = true;
        return;
      }
      const extrapolated = anchorTick + ((wallMs - anchorWall) * speed) / CLOCK_BASE_TICK_MS;
      const gap = Math.abs(status.tick - extrapolated);
      // First sync or large desync: snap to truth; normal drift: smooth 25%.
      if (!initialized || gap > CLOCK_SNAP_GAP_TICKS) anchorTick = status.tick;
      else anchorTick = extrapolated + (status.tick - extrapolated) * CLOCK_CORRECTION;
      anchorWall = wallMs;
      speed = status.speed;
      paused = false;
      initialized = true;
    },
    simTick(wallMs) {
      if (paused) return anchorTick;
      return anchorTick + ((wallMs - anchorWall) * speed) / CLOCK_BASE_TICK_MS;
    },
    speed: () => speed,
  };
}
