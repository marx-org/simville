import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { terrainHeight, terrainColor, RIVER_HALF_WIDTH } from '../src/scene/terrain-height.ts';
import { skyColors } from '../src/scene/atmosphere.ts';
import { VillagerRenderer } from '../src/scene/villagers.ts';

describe('diorama terrain + sky (#56)', () => {
  test('village core is flat, river channel is lower, outer hills rise', () => {
    expect(terrainHeight(20, 0)).toBeCloseTo(0, 6);
    expect(terrainHeight(40, -16)).toBeCloseTo(0, 6);
    const river = terrainHeight(0, -35.5);
    expect(river).toBeLessThan(-0.2);
    expect(terrainHeight(10, -35.5)).toBeCloseTo(0, 6);
    expect(terrainHeight(99, 79)).toBeGreaterThan(2);
    expect(terrainHeight(-99, -79)).toBeGreaterThan(2);
    expect(terrainHeight(50, 60)).toBeGreaterThan(0);
    expect(terrainHeight(50, 60)).toBe(terrainHeight(50, 60));
  });

  test('vertex colours vary by grass, fields and sandy banks', () => {
    const core = terrainColor(20, 20);
    const bank = terrainColor(5, -35.5);
    expect(bank).not.toEqual(core);
    expect(terrainColor(20, 20)).not.toEqual(terrainColor(27, 20));
    expect(terrainColor(20, 20).length).toBe(3);
  });

  test('sky gradient follows daylight: day bright, night dark', () => {
    const day = skyColors(12);
    const night = skyColors(0);
    expect(day.zenith[2]).toBeGreaterThan(night.zenith[2]);
    expect(day.horizon[0]).toBeGreaterThan(night.horizon[0]);
    expect(day.daylight).toBeGreaterThan(0.8);
    expect(night.daylight).toBe(0);
    expect(skyColors(6).daylight).toBeGreaterThan(0);
    expect(skyColors(6).daylight).toBeLessThan(0.5);
  });

  test('villager raycast picking returns the clicked agent id', () => {
    const renderer = new VillagerRenderer(4);
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 600);
    camera.position.set(0, 2, 8);
    camera.lookAt(0, 0.8, 0);
    camera.updateMatrixWorld();
    renderer.update(
      [{ id: 'a001', palette: 0, phase: 0 }],
      [{ x: 0, z: 0, heading: Math.PI, speed: 0 }],
      0, camera, 70, null,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0.1), camera);
    expect(renderer.pickAt(raycaster)).toBe('a001');
    raycaster.setFromCamera(new THREE.Vector2(0.9, 0.9), camera);
    expect(renderer.pickAt(raycaster)).toBeNull();
  });
});
