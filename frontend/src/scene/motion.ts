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

/** Mirrors the sim's per-tick walk cap (backend sim/commute.ts). */
export const MAX_SAMPLE_VELOCITY_M = 6;

export type MotionTracker = {
  /** Record an authoritative position sample (tick = client sim clock at arrival). */
  sample(id: string, tick: number, pos: Vec2): void;
  /**
   * Move the tracker's anchor to the currently rendered position while keeping
   * tick/velocity: callers call this right after `sample` so a new sample
   * never teleports the render — velocity absorbs the correction instead.
   */
  rebase(id: string, pos: Vec2): void;
  /** Rendered position at a sim tick, or undefined for unknown ids. */
  render(id: string, simTick: number): Vec2 | undefined;
  /** Current tracked velocity (m per tick) for facing/bob. */
  velocity(id: string): Vec2 | undefined;
  /** Debug snapshot of tracked state (e2e hooks, #46). */
  debug(): { id: string; tick: number; vel: Vec2; pos: Vec2 }[];
};

export function createMotionTracker(): MotionTracker {
  const state = new Map<string, { pos: Vec2; vel: Vec2; tick: number }>();
  return {
    sample(id, tick, pos) {
      const prev = state.get(id);
      let vel: Vec2 = { x: 0, z: 0 };
      if (prev && tick > prev.tick) {
        const dt = tick - prev.tick;
        const vx = (pos.x - prev.pos.x) / dt;
        const vz = (pos.z - prev.pos.z) / dt;
        const mag = Math.hypot(vx, vz);
        const scale = mag > MAX_SAMPLE_VELOCITY_M ? MAX_SAMPLE_VELOCITY_M / mag : 1;
        vel = { x: vx * scale, z: vz * scale };
      }
      state.set(id, { pos: { ...pos }, vel, tick });
    },
    rebase(id, pos) {
      const s = state.get(id);
      if (!s) return;
      s.pos = { ...pos };
    },
    velocity(id) {
      return state.get(id)?.vel;
    },
    render(id, simTick) {
      const s = state.get(id);
      if (!s) return undefined;
      const ahead = Math.max(0, Math.min(simTick - s.tick, MAX_DEAD_RECKON_TICKS));
      return { x: s.pos.x + s.vel.x * ahead, z: s.pos.z + s.vel.z * ahead };
    },
    debug() {
      return [...state.entries()].slice(0, 5).map(([id, s]) => ({ id, tick: s.tick, vel: s.vel, pos: s.pos }));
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

export function createSimClock(): SimClock {
  // Anchor at creation, not epoch 0: before the first status sync the clock
  // must extrapolate from "now", otherwise it carries ~10^7 phantom ticks
  // that poison the correction anchor and freeze the tracker (#46).
  const startWall = Date.now();
  let anchorWall = startWall;
  let anchorTick = 0;
  let speed = 1;
  let paused = false;
  return {
    sync(status, wallMs) {
      if (status.paused) {
        anchorTick = status.tick;
        anchorWall = wallMs;
        speed = status.speed;
        paused = true;
        return;
      }
      const now = paused ? status.tick : anchorTick + ((wallMs - anchorWall) * speed) / 60000;
      anchorTick = now + (status.tick - now) * CLOCK_CORRECTION;
      anchorWall = wallMs;
      speed = status.speed;
      paused = false;
    },
    simTick(wallMs) {
      if (paused) return anchorTick;
      return anchorTick + ((wallMs - anchorWall) * speed) / 60000;
    },
    speed: () => speed,
  };
}
