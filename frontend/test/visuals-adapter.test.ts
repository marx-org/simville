import { describe, expect, test } from 'bun:test';
import { buildLayout } from '../../shared/src/content/layout.ts';
import { placeDefsFromLayout, agentVisuals, anchorsFromLayout, hashId } from '../src/scene/visuals-adapter.ts';
import { generateProps } from '../src/scene/props-layout.ts';

describe('visuals adapter (#47 prototype parity)', () => {
  const layout = buildLayout('thecity-001').layout;

  test('houses map 1:1 with layout positions and sizes; vegetation kinds skipped', () => {
    const defs = placeDefsFromLayout(layout);
    const houses = defs.filter((d) => d.kind === 'house');
    const layoutHouses = layout.places.filter((p) => p.kind === 'house');
    expect(houses.length).toBe(layoutHouses.length);
    for (const d of defs) {
      expect(SKIP_CHECK(d.kind)).toBe(true);
      expect(d.w).toBeGreaterThan(0);
      expect(d.h).toBeGreaterThan(0);
      const src = layout.places.find((p) => p.id === d.id)!;
      expect(d.x).toBe(src.position.x);
      expect(d.z).toBe(src.position.z);
    }
    expect(defs.some((d) => d.kind === 'field' || d.kind === 'forest')).toBe(false);
  });

  test('cosmetics are deterministic per id', () => {
    expect(placeDefsFromLayout(layout)).toEqual(placeDefsFromLayout(layout));
    const a = agentVisuals(['a001', 'a002']);
    expect(a).toEqual(agentVisuals(['a001', 'a002']));
    for (const v of a) {
      expect(v.palette).toBeGreaterThanOrEqual(0);
      expect(v.palette).toBeLessThan(8);
    }
    expect(hashId('a001')).not.toBe(hashId('a002'));
  });

  test('anchors point at real layout places', () => {
    const anchors = anchorsFromLayout(layout);
    const altar = layout.places.find((p) => p.kind === 'altar')!;
    const smelter = layout.places.find((p) => p.kind === 'smelter')!;
    expect(anchors.altar).toEqual({ x: altar.position.x, z: altar.position.z });
    expect(anchors.smelter).toEqual({ x: smelter.position.x, z: smelter.position.z });
    expect(anchors.square).toEqual({ x: 0, z: 0 });
  });

  test('props layout is deterministic and in bounds', () => {
    const p1 = generateProps();
    const p2 = generateProps();
    expect(p1.trees.length).toBe(p2.trees.length);
    expect(p1.trees.length).toBeGreaterThan(100);
    for (const t of p1.trees) {
      expect(Math.abs(t.x)).toBeLessThanOrEqual(70);
      expect(Math.abs(t.z)).toBeLessThanOrEqual(60);
    }
  });
});

function SKIP_CHECK(kind: string): boolean {
  return !['field', 'meadow', 'forest', 'forest_edge', 'riverbank'].includes(kind);
}
