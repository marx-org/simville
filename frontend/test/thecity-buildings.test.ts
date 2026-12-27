import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { buildLayout } from '../../shared/src/content/layout.ts';
import { adaptLayoutToTheCityBuildings, TILE_M, TILE_ORIGIN } from '../src/scene/thecity/adapt-layout.ts';

describe('TheCity non-character building port (#56)', () => {
  test('layout places adapt to TheCity Building inputs with metre-aligned centres', () => {
    const { layout } = buildLayout('thecity-001');
    const buildings = adaptLayoutToTheCityBuildings(layout);
    expect(buildings.length).toBeGreaterThan(60);
    const house = buildings.find((b) => b.id === 'h001')!;
    const place = layout.places.find((p) => p.id === 'h001')!;
    expect(house.kind).toBe('house');
    expect(house.look).toBeDefined();
    expect((house.x + house.w / 2) * TILE_M - TILE_ORIGIN.x * TILE_M).toBeCloseTo(place.position.x, 6);
    expect((house.y + house.h / 2) * TILE_M - TILE_ORIGIN.y * TILE_M).toBeCloseTo(place.position.z, 6);
  });

  test('no TheCity character code copied', () => {
    const files = readdirSync(new URL('../src/scene/thecity/models', import.meta.url));
    expect(files.some((f) => /people/.test(f))).toBe(false);
  });
});
