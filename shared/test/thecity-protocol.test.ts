import { describe, expect, test } from 'bun:test';
import { tileToPoint, tilePathToPoints, facingToHeading } from '../src/protocol/thecity.ts';

const map = { width: 128, height: 96 };
const bounds = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };

describe('TheCity protocol + coordinate adaptation (#52)', () => {
  test('tile origin and far corner map to target bounds', () => {
    expect(tileToPoint({ x: 0, y: 0 }, map, bounds)).toEqual({ x: -100, z: -100 });
    expect(tileToPoint({ x: 127, y: 95 }, map, bounds)).toEqual({ x: 100, z: 100 });
  });

  test('fractional agent coordinates stay authoritative', () => {
    const point = tileToPoint({ x: 26.5, y: 22.25 }, map, bounds);
    expect(point.x).toBeCloseTo(-100 + (26.5 / 127) * 200, 6);
    expect(point.z).toBeCloseTo(-100 + (22.25 / 95) * 200, 6);
  });

  test('flat cart path converts pairwise', () => {
    expect(tilePathToPoints([0, 0, 127, 95], map, bounds)).toEqual([
      { x: -100, z: -100 },
      { x: 100, z: 100 },
    ]);
  });

  test('facing maps to authoritative heading radians', () => {
    expect(facingToHeading('e')).toBe(0);
    expect(facingToHeading('s')).toBeCloseTo(Math.PI / 2, 6);
    expect(facingToHeading('w')).toBeCloseTo(Math.PI, 6);
    expect(facingToHeading('n')).toBeCloseTo(-Math.PI / 2, 6);
  });

  test('invalid map and odd path are rejected', () => {
    expect(() => tileToPoint({ x: 0, y: 0 }, { width: 1, height: 96 }, bounds)).toThrow();
    expect(() => tilePathToPoints([0], map, bounds)).toThrow();
  });
});
