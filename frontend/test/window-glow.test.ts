import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { BuildingsRenderer } from '../src/scene/buildings.ts';
import type { PlaceDef, VisualAnchors } from '../src/scene/scene-types.ts';

/**
 * #48: window glow follows sim daylight — lit at night, dim by day. The old
 * free-running wall-clock sine made a frozen clock strobe day↔night.
 */
describe('daylight-driven window glow (#48)', () => {
  const places: PlaceDef[] = [
    { id: 'h1', name: 'House', kind: 'house', x: 0, z: 0, w: 6, h: 5, level: 1, tier: 1, paint: '#c9b391', roof: '#7a4a32' },
  ];
  const anchors: VisualAnchors = { square: { x: 0, z: 0 }, altar: { x: 4, z: 0 }, smelter: { x: 8, z: 0 }, woodYard: { x: -8, z: 0 } };
  const camera = new THREE.PerspectiveCamera(48, 1.6, 0.1, 600);
  camera.position.set(0, 60, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  test('night hours keep windows lit, noon hours dim them', () => {
    const b = new BuildingsRenderer(places, anchors);
    b.update(0, 100, false, 70, camera); // 00:00 midnight
    const night = b.windowEmissive;
    b.update(12, 100, false, 70, camera); // noon
    const day = b.windowEmissive;
    expect(night).toBeGreaterThan(0.6);
    expect(day).toBeLessThan(0.3);
  });

  test('same sim hour at different wall times gives identical glow (frozen clock = frozen sky)', () => {
    const b = new BuildingsRenderer(places, anchors);
    b.update(22, 100, false, 70, camera);
    const a = b.windowEmissive;
    b.update(22, 9999, false, 70, camera);
    expect(b.windowEmissive).toBe(a);
  });
});
