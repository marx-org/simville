import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { projectLabel, LANDMARK_KINDS } from '../src/scene/label-project.ts';

describe('label projection (#47 landmark labels)', () => {
  // Camera above and in front (+z), looking at the origin.
  const camera = new THREE.PerspectiveCamera(48, 1280 / 800, 0.1, 600);
  camera.position.set(0, 56, 66);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  test('a point at the focus projects to screen centre', () => {
    const p = projectLabel(0, 0, 0, camera, 1280, 800);
    expect(p.visible).toBe(true);
    expect(p.x).toBeCloseTo(640, 0);
    expect(p.y).toBeCloseTo(400, 0);
  });

  test('points behind the camera are hidden', () => {
    const p = projectLabel(0, 0, 120, camera, 1280, 800); // behind (camera looks -z)
    expect(p.visible).toBe(false);
  });

  test('points far off to the side are hidden', () => {
    const p = projectLabel(400, 0, 0, camera, 1280, 800);
    expect(p.visible).toBe(false);
  });

  test('screen coords scale with viewport size', () => {
    const small = projectLabel(0, 0, 0, camera, 640, 400);
    expect(small.x).toBeCloseTo(320, 0);
    expect(small.y).toBeCloseTo(200, 0);
  });

  test('landmark kinds match the prototype label set', () => {
    expect([...LANDMARK_KINDS].sort()).toEqual(['church', 'council_hall', 'market', 'mine', 'smelter', 'tavern']);
  });
});
