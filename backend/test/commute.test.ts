import { describe, expect, test } from 'bun:test';
import { movementTarget, stepMovement, planRoute, stepRoute, MAX_MOVE_PER_TICK } from '../src/sim/commute.ts';
import { PathFinder, validatePosition } from '../src/sim/movement.ts';
import { buildLayout } from '../../shared/src/content/layout.ts';
import { HeadlessRunner } from '../src/sim/headless.ts';

const POS = { x: 10, z: 20 };
const HOME = { x: -40, z: -24 };
const WORK = { x: 40, z: 64 };

function agentStub(over: Partial<Parameters<typeof movementTarget>[0]> = {}) {
  return {
    id: 'a001', alive: true, familyId: 'f1', workplaceId: 'w1',
    position: { ...POS }, heading: 0,
    ...over,
  } as Parameters<typeof movementTarget>[0];
}

const ctx = {
  homeOf: (id: string) => (id === 'a001' ? HOME : { x: 0, z: 0 }),
  workplacePos: (id: string | null) => (id === 'w1' ? WORK : null),
};

describe('server-authoritative movement (18 §18.6, #45)', () => {
  test('schedule: workplace during work hours, home at night', () => {
    const a = agentStub();
    expect(movementTarget(a, { hour: 10 } as never, ctx)).toEqual(WORK);
    expect(movementTarget(a, { hour: 23 } as never, ctx)).toEqual(HOME);
    expect(movementTarget(a, { hour: 5 } as never, ctx)).toEqual(HOME);
    // No known workplace → home regardless of hour.
    const noWork = agentStub({ workplaceId: null });
    expect(movementTarget(noWork, { hour: 10 } as never, ctx)).toEqual(HOME);
  });

  test('stepMovement moves toward target, capped, sets heading, stays in bounds', () => {
    const a = agentStub({ position: { x: 0, z: 0 } });
    stepMovement(a, { x: 100, z: 0 }, 'seed', 0);
    expect(a.position.x).toBeCloseTo(MAX_MOVE_PER_TICK, 0);
    expect(a.position.z).toBeCloseTo(0, 0);
    expect(a.heading).toBeDefined();
    // Repeated steps converge to the target.
    for (let i = 0; i < 60; i++) stepMovement(a, { x: 100, z: 0 }, 'seed', i);
    expect(a.position.x).toBeCloseTo(100, 0);
    // Out-of-bounds target is clamped inside the layout bounds.
    const b = agentStub({ position: { x: 99, z: 0 } });
    stepMovement(b, { x: 500, z: 0 }, 'seed', 1);
    expect(b.position.x).toBeLessThanOrEqual(100);
  });

  test('jitter is deterministic per (seed, id, tick)', () => {
    const a = agentStub({ position: { x: 0, z: 0 } });
    const b = agentStub({ position: { x: 0, z: 0 } });
    stepMovement(a, { x: 0, z: 100 }, 'same-seed', 7);
    stepMovement(b, { x: 0, z: 100 }, 'same-seed', 7);
    expect(a.position).toEqual(b.position);
    const c = agentStub({ position: { x: 0, z: 0 } });
    stepMovement(c, { x: 0, z: 100 }, 'other-seed', 7);
    expect(c.position).not.toEqual(a.position);
  });

  test('live runner: same seed → identical positions; different seed → different', () => {
    const run = (seed: string) => {
      const r = new HeadlessRunner({ seed, runLocale: 'en', totalTicks: 0, profileCap: 1000 });
      const spawn = r.agentsSnapshot().map((a) => [a.x, a.z]);
      for (let i = 0; i < 40; i++) r.step();
      const after = r.agentsSnapshot().map((a) => [a.x, a.z]);
      return { spawn, after };
    };
    const r1 = run('thecity-001');
    const r2 = run('thecity-001');
    const r3 = run('thecity-002');
    expect(r1.after).toEqual(r2.after);
    expect(r1.after).not.toEqual(r3.after);
    // Village actually moved: not every agent frozen at spawn.
    const moved = r1.after.filter((p, i) => p[0] !== r1.spawn[i]![0] || p[1] !== r1.spawn[i]![1]).length;
    expect(moved).toBeGreaterThan(0);
  });

  test('positions stay within layout bounds after stepping', () => {
    const r = new HeadlessRunner({ seed: 'thecity-001' as never, runLocale: 'en', totalTicks: 0, profileCap: 1000 });
    for (let i = 0; i < 200; i++) r.step();
    for (const a of r.agentsSnapshot()) {
      expect(a.x).toBeGreaterThanOrEqual(-100);
      expect(a.x).toBeLessThanOrEqual(100);
      expect(a.z).toBeGreaterThanOrEqual(-100);
      expect(a.z).toBeLessThanOrEqual(100);
    }
  });

  test('planned clearance route crosses river via bridge and never enters water', () => {
    const { layout } = buildLayout('thecity-001');
    const finder = new PathFinder(layout);
    const target = { x: 80, z: -35.5 };
    const a = agentStub({ position: { x: -80, z: -35.5 } });
    const route = planRoute(a.position, target, finder);
    expect(route).not.toBeNull();
    for (let tick = 0; tick < 200 && route && route.idx < route.waypoints.length; tick++) {
      stepRoute(a, route, layout, 'thecity-001', tick);
      expect(validatePosition(layout, a.position).ok).toBe(true);
    }
    expect(Math.abs(a.position.x - target.x)).toBeLessThan(1);
    expect(Math.abs(a.position.z - target.z)).toBeLessThan(1);
  });
});
