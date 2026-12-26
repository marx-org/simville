import * as THREE from 'three';
import type { LayoutBuild } from '../../../shared/src/content/layout.ts';

export type AgentMarker = { id: string; x: number; z: number };

export type VillageGroups = {
  river: THREE.Group;
  fields: THREE.Group;
  houses: THREE.Group;
  landmarks: THREE.Group;
  roads: THREE.Group;
  bridges: THREE.Group;
  props: THREE.Group;
  agents: THREE.Group;
};

export type VillageScene = { scene: THREE.Scene; groups: VillageGroups };

const mat = (color: number): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color });

const LANDMARK_HEIGHT: Record<string, number> = {
  council_hall: 5, market: 2.5, tavern: 4, church: 9, bakery: 3.5, forge: 3.5,
  smelter: 5, kiln: 3, mine: 2.5, clinic: 3.5, meadow: 0.1, forest: 0.1,
  forest_edge: 0.1, altar: 1.2, riverbank: 0.1, shelter: 3,
};

/**
 * 17 §17.1–17.5 primitive scene: river ribbon, fields, houses, landmarks,
 * roads, bridges and props from the exact starter layout. Primitive geometry
 * only — no external textures, models or runtime asset downloads (02 A10).
 */
export function buildVillageScene(layout: LayoutBuild['layout']): VillageScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8fae74);

  const groups: VillageGroups = {
    river: new THREE.Group(), fields: new THREE.Group(), houses: new THREE.Group(),
    landmarks: new THREE.Group(), roads: new THREE.Group(), bridges: new THREE.Group(),
    props: new THREE.Group(), agents: new THREE.Group(),
  };
  for (const g of Object.values(groups)) scene.add(g);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), mat(0x6b8f4e));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // River: flat ribbon per centreline segment.
  const centre = layout.river.centre;
  for (let i = 0; i < centre.length - 1; i++) {
    const a = centre[i]!, b = centre[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(layout.river.halfWidth * 2, 0.04, len), mat(0x3d6e8f));
    strip.position.set((a.x + b.x) / 2, 0.02, (a.z + b.z) / 2);
    strip.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    groups.river.add(strip);
  }

  // Bridges.
  for (const [i, bridge] of layout.bridges.entries()) {
    const w = bridge.maxX - bridge.minX;
    const d = bridge.maxZ - bridge.minZ;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), mat(0x7a5c3e));
    mesh.position.set((bridge.minX + bridge.maxX) / 2, 0.15, (bridge.minZ + bridge.maxZ) / 2);
    mesh.name = `bridge-${i}`;
    groups.bridges.add(mesh);
  }

  // Roads.
  for (const [i, road] of layout.roads.entries()) {
    for (let j = 0; j < road.points.length - 1; j++) {
      const a = road.points[j]!, b = road.points[j + 1]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const seg = new THREE.Mesh(new THREE.BoxGeometry(road.width, 0.03, len), mat(0x9a8f7f));
      seg.position.set((a.x + b.x) / 2, 0.015, (a.z + b.z) / 2);
      seg.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      seg.name = `road-${i}-${j}`;
      groups.roads.add(seg);
    }
  }

  // Places: houses, fields, landmarks.
  for (const place of layout.places) {
    if (place.kind === 'house') {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(place.width, 3, place.depth), mat(0xb0926a));
      mesh.position.set(place.position.x, 1.5, place.position.z);
      mesh.rotation.y = place.rotation;
      mesh.name = place.id;
      groups.houses.add(mesh);
    } else if (place.kind === 'field') {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(place.width, 0.06, place.depth), mat(0x8a7442));
      mesh.position.set(place.position.x, 0.03, place.position.z);
      mesh.name = place.id;
      groups.fields.add(mesh);
    } else {
      const height = LANDMARK_HEIGHT[place.kind] ?? 3;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(place.width, height, place.depth), mat(0x8f8577));
      mesh.position.set(place.position.x, height / 2, place.position.z);
      mesh.name = place.id;
      groups.landmarks.add(mesh);
    }
  }

  // Props: trees, rocks, well, stalls.
  for (const prop of layout.props) {
    let mesh: THREE.Mesh;
    if (prop.kind === 'tree') {
      mesh = new THREE.Mesh(new THREE.ConeGeometry(prop.radius * 2, 3, 6), mat(0x3f6b35));
      mesh.position.set(prop.position.x, 1.5, prop.position.z);
    } else if (prop.kind === 'rock') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(prop.width, 0.8, prop.depth), mat(0x777777));
      mesh.position.set(prop.position.x, 0.4, prop.position.z);
    } else if (prop.kind === 'well') {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(prop.radius, prop.radius, 1, 8), mat(0x666655));
      mesh.position.set(prop.position.x, 0.5, prop.position.z);
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(prop.width, 1.2, prop.depth), mat(0xa08050));
      mesh.position.set(prop.position.x, 0.6, prop.position.z);
    }
    mesh.name = prop.id;
    groups.props.add(mesh);
  }

  return { scene, groups };
}

/** Sync agent markers with authoritative positions; removed agents disappear. */
export function updateAgents(group: THREE.Group, agents: AgentMarker[]): void {
  const seen = new Set<string>();
  for (const agent of agents) {
    seen.add(agent.id);
    let mesh = group.children.find((m) => m.name === agent.id) as THREE.Mesh | undefined;
    if (!mesh) {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.7, 0.6), mat(0xc9a27e));
      mesh.name = agent.id;
      group.add(mesh);
    }
    mesh.position.set(agent.x, 0.85, agent.z);
  }
  for (const child of [...group.children]) {
    if (!seen.has(child.name)) group.remove(child);
  }
}
