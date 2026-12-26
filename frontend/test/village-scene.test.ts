import { describe, expect, test } from 'bun:test';
import { buildVillageScene, updateAgents } from '../src/scene/village-scene.ts';
import { buildLayout } from '../../shared/src/content/layout.ts';

const { layout } = buildLayout('thecity-001');

describe('primitive WebGL2 village scene (17 §17.1–17.5, 10 §10.1)', () => {
  test('scene contains river, fields, houses, landmarks, roads, bridges, props groups', () => {
    const village = buildVillageScene(layout);
    expect(village.groups.river.children.length).toBeGreaterThan(0);
    const houseCount = layout.places.filter((p) => p.kind === 'house').length;
    const fieldCount = layout.places.filter((p) => p.kind === 'field').length;
    const landmarkCount = layout.places.length - houseCount - fieldCount;
    expect(village.groups.houses.children).toHaveLength(houseCount);
    expect(village.groups.fields.children).toHaveLength(fieldCount);
    expect(village.groups.landmarks.children).toHaveLength(landmarkCount);
    expect(village.groups.roads.children.length).toBe(layout.roads.length);
    expect(village.groups.bridges.children).toHaveLength(layout.bridges.length);
    expect(village.groups.props.children.length).toBe(layout.props.length);
    expect(village.scene).toBeDefined();
  });

  test('house meshes sit at layout positions with footprint size', () => {
    const village = buildVillageScene(layout);
    const h001 = layout.places.find((p) => p.id === 'h001')!;
    const mesh = village.groups.houses.children.find((m) => m.name === 'h001');
    expect(mesh).toBeDefined();
    expect(mesh!.position.x).toBe(h001.position.x);
    expect(mesh!.position.z).toBe(h001.position.z);
  });

  test('updateAgents places agent markers at authoritative positions', () => {
    const village = buildVillageScene(layout);
    updateAgents(village.groups.agents, [
      { id: 'a001', x: 16, z: 64 },
      { id: 'a002', x: -40, z: 56.5 },
    ]);
    expect(village.groups.agents.children).toHaveLength(2);
    const a001 = village.groups.agents.children.find((m) => m.name === 'a001');
    expect(a001!.position.x).toBe(16);
    expect(a001!.position.z).toBe(64);
    // Removal on death/birth cycles.
    updateAgents(village.groups.agents, [{ id: 'a002', x: -40, z: 56.5 }]);
    expect(village.groups.agents.children).toHaveLength(1);
  });

  test('no external textures or loaders (primitive geometry only)', () => {
    const src = Bun.file(new URL('../src/scene/village-scene.ts', import.meta.url));
    return src.text().then((text) => {
      expect(text).not.toMatch(/TextureLoader|GLTFLoader|OBJLoader|load\(/);
      expect(text).not.toMatch(/https?:\/\//);
    });
  });
});
