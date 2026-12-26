import * as THREE from 'three';

/**
 * 3D→screen projection for landmark name tags (#47, prototype overlay.ts).
 * Pure function so the render loop stays thin and the maths is testable.
 */
const PROJECT = new THREE.Vector3();

export type ProjectedLabel = { x: number; y: number; visible: boolean };

export function projectLabel(
  x: number, y: number, z: number,
  camera: THREE.Camera, width: number, height: number,
): ProjectedLabel {
  PROJECT.set(x, y, z).project(camera);
  const visible = PROJECT.z < 1 && Math.abs(PROJECT.x) < 1.05 && Math.abs(PROJECT.y) < 1.05;
  return {
    x: (PROJECT.x * 0.5 + 0.5) * width,
    y: (-PROJECT.y * 0.5 + 0.5) * height,
    visible,
  };
}

/** Place kinds that get a floating name tag (prototype landmark set). */
export const LANDMARK_KINDS: ReadonlySet<string> = new Set([
  'tavern', 'church', 'smelter', 'mine', 'council_hall', 'market',
]);
