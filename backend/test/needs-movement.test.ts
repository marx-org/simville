import { describe, expect, test } from 'bun:test';
import { driftNeeds, clampNeed, boundedCoin } from '../src/sim/needs.ts';
import { PathFinder, validatePosition, NAV_GRID_MAX_CELLS, PATH_QUOTA_PER_FRAME, WALK_M_PER_STEP } from '../src/sim/movement.ts';
import { buildLayout } from '../../shared/src/content/layout.ts';

describe('needs and physiology (04 §4.2)', () => {
  const base = { hunger: 20, energy: 80, loneliness: 20, curiosity: 30, boredom: 10, conscience: 32 };

  test('all need fields stay bounded [0,100] under extremes', () => {
    let needs = { ...base };
    for (let i = 0; i < 1000; i++) {
      needs = driftNeeds(needs, { hungerRate: 5, foodIntake: 0, socialContact: 0, discoveryMade: 0, novelActivity: 0, wakeCost: 2, sleepGain: 0, bereavement: 0 });
      for (const value of Object.values(needs)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
    }
    expect(needs.hunger).toBe(100);
  });

  test('formula follows 04 §4.2 with temperament modulation', () => {
    const one = driftNeeds({ ...base }, { hungerRate: 1, foodIntake: 0, socialContact: 1, discoveryMade: 0, novelActivity: 1, wakeCost: 1, sleepGain: 0, bereavement: 0 });
    expect(one.hunger).toBe(base.hunger + 1);
    expect(one.loneliness).toBe(base.loneliness + 1.5 - 18);
    expect(one.curiosity).toBe(base.curiosity + 1.2 - 25 * 0);
    expect(one.boredom).toBe(Math.max(0, base.boredom + 1.2 - 12 * 1));
    expect(one.energy).toBe(base.energy - 1);
    const sociable = driftNeeds({ ...base }, { hungerRate: 0, foodIntake: 0, socialContact: 0, discoveryMade: 0, novelActivity: 0, wakeCost: 0, sleepGain: 0, bereavement: 0, sociability: 1 });
    expect(sociable.loneliness).toBeLessThan(base.loneliness + 1.5);
  });

  test('clampNeed and boundedCoin enforce bounds', () => {
    expect(clampNeed(-5)).toBe(0);
    expect(clampNeed(105)).toBe(100);
    expect(boundedCoin(-3)).toBe(0);
    expect(boundedCoin(3.7)).toBe(3);
    expect(Number.isInteger(boundedCoin(10))).toBe(true);
  });
});

describe('authoritative movement (18 §18.6)', () => {
  const { layout } = buildLayout('thecity-001');
  const finder = new PathFinder(layout);

  test('walking speed constant and quota deterministic', () => {
    expect(WALK_M_PER_STEP).toBe(2.5);
    expect(NAV_GRID_MAX_CELLS).toBeLessThanOrEqual(40000);
    expect(PATH_QUOTA_PER_FRAME).toBe(16);
  });

  test('A* finds path from bridge to every home door anchor', () => {
    const start = { x: 0, z: 0 };
    for (const place of layout.places.filter((p) => p.kind === 'house')) {
      const path = finder.findPath(start, place.anchor);
      expect(path).not.toBeNull();
      expect(path!.length).toBeGreaterThan(0);
      expect(path![0]!.x).toBeCloseTo(start.x, 5);
      expect(path!.at(-1)!.x).toBeCloseTo(place.anchor.x, 5);
      expect(path!.at(-1)!.z).toBeCloseTo(place.anchor.z, 5);
    }
  });

  test('path stays on clearance grid and outside inflated static footprints', () => {
    const path = finder.findPath({ x: 0, z: 0 }, layout.places.find((p) => p.id === 'h001')!.anchor)!;
    for (const point of path) {
      expect(validatePosition(layout, point, 0.28).ok).toBe(true);
    }
  });

  test('geometry revision invalidates cached flow fields', () => {
    const local = new PathFinder(layout);
    const path1 = local.findPath({ x: 0, z: 0 }, { x: -80, z: -35.5 });
    expect(local.cachedFlowFields()).toBe(1);
    local.invalidateGeometry(1);
    expect(local.cachedFlowFields()).toBe(0);
    const path2 = local.findPath({ x: 0, z: 0 }, { x: -80, z: -35.5 });
    expect(path1).not.toBeNull();
    expect(path2).not.toBeNull();
  });

  test('occupancy validation rejects inside-building and river positions', () => {
    const house = layout.places.find((p) => p.id === 'h001')!;
    expect(validatePosition(layout, { x: house.position.x, z: house.position.z }, 0.28).ok).toBe(false);
    expect(validatePosition(layout, { x: 0, z: 50 }, 0.28).ok).toBe(false); // river
    expect(validatePosition(layout, { x: 16, z: 64 }, 0.28).ok).toBe(true); // market non-solid
  });

  test('path quota is deterministic by priority then ID with no wall-time cutoff', () => {
    const requests = [
      { id: 'r2', priority: 1, from: { x: 0, z: 0 }, to: { x: -80, z: -35.5 } },
      { id: 'r1', priority: 0, from: { x: 0, z: 0 }, to: { x: 80, z: -35.5 } },
    ];
    const first = finder.requestPaths(requests);
    const second = new PathFinder(layout).requestPaths(requests);
    expect(first.map((r) => r.id)).toEqual(second.map((r) => r.id));
    expect(first.filter((r) => r.path !== null)).toHaveLength(2);
  });
});
