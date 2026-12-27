import { createRngSubstream, uniformUnit } from '../../../shared/src/determinism/rng.ts';
import { PathFinder, validatePosition } from './movement.ts';

/**
 * Server-authoritative villager commute (18 §18.6, #45): the backend owns
 * positions; clients only render deltas. Schedule-based commute — workplace
 * during work hours, home otherwise — with tiny deterministic jitter from the
 * existing RNG substreams (no new streams: 18 determinism contract).
 *
 * Distinct from movement.ts (grid PathFinder, quota-planned routes): this is
 * the cheap live-loop walk used by the P0 runner; path-accurate navigation
 * can adopt PathFinder later without changing the delta protocol.
 */

export type Movable = {
  id: string;
  alive: boolean;
  workplaceId: string | null;
  position: { x: number; z: number };
  heading: number;
};

export type MovementContext = {
  homeOf(id: string): { x: number; z: number };
  workplacePos(id: string | null): { x: number; z: number } | null;
};

/** Meters per tick cap (tick = 1h); keeps a single rule pass cheap. */
export const MAX_MOVE_PER_TICK = 6;

const WORK_HOUR_START = 6;
const WORK_HOUR_END = 19;
/** Lateral jitter amplitude in meters — liveliness, never authority. */
const JITTER_AMPLITUDE = 0.8;
/** Layout bounds (17 §17.10 starter village). */
const BOUNDS = 100;

const clamp = (v: number): number => Math.max(-BOUNDS, Math.min(BOUNDS, v));

export function movementTarget(
  agent: Movable,
  time: { hour: number },
  ctx: MovementContext,
): { x: number; z: number } {
  if (time.hour >= WORK_HOUR_START && time.hour < WORK_HOUR_END) {
    const work = ctx.workplacePos(agent.workplaceId);
    if (work) return work;
  }
  return ctx.homeOf(agent.id);
}

export function stepMovement(
  agent: Movable,
  target: { x: number; z: number },
  seed: string,
  tick: number,
): void {
  const dx = target.x - agent.position.x;
  const dz = target.z - agent.position.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) return;

  // Deterministic lateral jitter keyed by (seed, id, tick): same inputs, same
  // path, replay-safe (18 §18.5).
  const jitter = (uniformUnit(createRngSubstream([seed, 'move', agent.id, tick])) - 0.5) * JITTER_AMPLITUDE;
  const ux = dx / dist;
  const uz = dz / dist;
  const ang = (jitter / MAX_MOVE_PER_TICK) * 0.5; // radians, bounded
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const rx = ux * ca - uz * sa;
  const rz = ux * sa + uz * ca;

  const step = Math.min(dist, MAX_MOVE_PER_TICK);
  agent.position = {
    x: clamp(agent.position.x + rx * step),
    z: clamp(agent.position.z + rz * step),
  };
  agent.heading = Math.atan2(rz, rx);
}

export type Point = { x: number; z: number };
export type Route = { target: string; waypoints: Point[]; idx: number };

/** Plan a clearance-grid route (A*, river/solids excluded) to a commute target. */
export function planRoute(from: Point, target: Point, finder: PathFinder): Route | null {
  const waypoints = finder.findPath(from, target);
  if (!waypoints || waypoints.length < 2) return null;
  return { target: `${target.x},${target.z}`, waypoints, idx: 1 };
}

/** Follow a planned route for up to MAX_MOVE_PER_TICK; never enter invalid geometry. */
export function stepRoute(
  agent: Movable,
  route: Route,
  layout: LayoutDef,
  seed: string,
  tick: number,
): void {
  let remaining = MAX_MOVE_PER_TICK;
  while (remaining > 1e-6 && route.idx < route.waypoints.length) {
    const next = route.waypoints[route.idx]!;
    const dx = next.x - agent.position.x;
    const dz = next.z - agent.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) { route.idx++; continue; }
    const step = Math.min(dist, remaining);
    const ux = dx / dist;
    const uz = dz / dist;
    let candidate: Point = { x: agent.position.x + ux * step, z: agent.position.z + uz * step };
    // Deterministic lateral jitter only when mid-segment and still inside valid geometry.
    if (step < dist - 1e-6) {
      const jitter = (uniformUnit(createRngSubstream([seed, 'move', agent.id, tick])) - 0.5) * JITTER_AMPLITUDE;
      const jittered = { x: candidate.x - uz * jitter, z: candidate.z + ux * jitter };
      if (validatePosition(layout, jittered).ok) candidate = jittered;
    }
    if (!validatePosition(layout, candidate).ok) break;
    agent.heading = Math.atan2(candidate.z - agent.position.z, candidate.x - agent.position.x);
    agent.position = candidate;
    remaining -= step;
    if (step >= dist - 1e-6) route.idx++;
  }
}
