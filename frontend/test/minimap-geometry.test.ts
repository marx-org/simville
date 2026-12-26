import { describe, expect, test } from 'bun:test';
import { normalizePoint } from '../src/panels/minimap-geometry.ts';

describe('minimap geometry (#47 real-position map)', () => {
  test('world centre maps to 0.5/0.5', () => {
    expect(normalizePoint(0, 0, 200, 160)).toEqual({ nx: 0.5, nz: 0.5 });
  });

  test('world corners map to 0/1 and clamping holds out-of-bounds', () => {
    expect(normalizePoint(-100, -80, 200, 160)).toEqual({ nx: 0, nz: 0 });
    expect(normalizePoint(100, 80, 200, 160)).toEqual({ nx: 1, nz: 1 });
    expect(normalizePoint(-500, 500, 200, 160)).toEqual({ nx: 0, nz: 1 });
  });

  test('offset centres map proportionally', () => {
    const p = normalizePoint(50, -40, 200, 160);
    expect(p.nx).toBeCloseTo(0.75);
    expect(p.nz).toBeCloseTo(0.25);
  });
});
