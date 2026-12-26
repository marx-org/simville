import { createRngSubstream, inclusiveInt, uniformUnit } from '../determinism/rng.ts';
import '../../contracts/index.ts';

// 17 §17.10 exact starter layout generator contract.
export const LAYOUT_BOUNDS = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
export const HOME_X = [-80, -64, -48, -32, -16, 16, 32, 48, 64, 80] as const;
export const HOME_Z = [-40, -24, -8, 8, 24, 40] as const;
export const PLOT_X = [-84, -70, -56, -42, -28, -14, 14, 28, 42, 56, 70, 84] as const;
export const PLOT_Z = [-88, -76, -64, -52] as const;
export const ROAD_X = [-88, -72, -56, -40, -24, -8, 8, 24, 40, 56, 72, 88] as const;
export const ROAD_Z = [-48, -32, -16, 0, 16, 32, 48] as const;
export const RIVER_CENTRE = [
  { x: 0, z: -100 }, { x: 2, z: -50 }, { x: -1, z: 0 }, { x: 1, z: 50 }, { x: 0, z: 100 },
] as const;

type SiteSpec = { id: string; kind: LayoutDef['places'][number]['kind']; x: number; z: number;
  width: number; depth: number; capacity: number; ax: number; az: number; solid: boolean };

const SITES: readonly SiteSpec[] = [
  { id: 'council', kind: 'council_hall', x: -16, z: 64, width: 12, depth: 10, capacity: 120, ax: -16, az: 57.5, solid: true },
  { id: 'market', kind: 'market', x: 16, z: 64, width: 16, depth: 14, capacity: 50, ax: 16, az: 68, solid: false },
  { id: 'tavern', kind: 'tavern', x: 40, z: 64, width: 12, depth: 10, capacity: 20, ax: 40, az: 57.5, solid: true },
  { id: 'church', kind: 'church', x: -40, z: 64, width: 12, depth: 12, capacity: 40, ax: -40, az: 56.5, solid: true },
  { id: 'bakery', kind: 'bakery', x: 64, z: 64, width: 10, depth: 8, capacity: 4, ax: 64, az: 58.5, solid: true },
  { id: 'forge', kind: 'forge', x: -64, z: 64, width: 10, depth: 8, capacity: 4, ax: -64, az: 58.5, solid: true },
  { id: 'smelter', kind: 'smelter', x: -84, z: 64, width: 8, depth: 8, capacity: 4, ax: -84, az: 58.5, solid: true },
  { id: 'kiln', kind: 'kiln', x: -84, z: 82, width: 6, depth: 6, capacity: 4, ax: -84, az: 77.5, solid: true },
  { id: 'mine', kind: 'mine', x: -64, z: 84, width: 10, depth: 10, capacity: 6, ax: -64, az: 77.5, solid: true },
  { id: 'healer', kind: 'clinic', x: 40, z: 84, width: 8, depth: 8, capacity: 4, ax: 40, az: 78.5, solid: true },
  { id: 'meadow', kind: 'meadow', x: -20, z: 84, width: 18, depth: 12, capacity: 20, ax: -20, az: 84, solid: false },
  { id: 'forest', kind: 'forest', x: 64, z: 84, width: 28, depth: 20, capacity: 20, ax: 64, az: 74, solid: false },
  { id: 'edge', kind: 'forest_edge', x: 48, z: 76, width: 8, depth: 4, capacity: 20, ax: 48, az: 76, solid: false },
  { id: 'altar', kind: 'altar', x: 0, z: 84, width: 2, depth: 2, capacity: 20, ax: 0, az: 81.5, solid: false },
  { id: 'bank', kind: 'riverbank', x: 7, z: 24, width: 4, depth: 8, capacity: 10, ax: 7, az: 24, solid: false },
  { id: 'shelter', kind: 'shelter', x: -40, z: 84, width: 12, depth: 8, capacity: 200, ax: -40, az: 84, solid: false },
];

const inRect = (x: number, z: number, cx: number, cz: number, w: number, d: number, margin: number): boolean =>
  Math.abs(x - cx) <= w / 2 + margin && Math.abs(z - cz) <= d / 2 + margin;

function riverDistance(x: number, z: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < RIVER_CENTRE.length - 1; i++) {
    const a = RIVER_CENTRE[i]!, b = RIVER_CENTRE[i + 1]!;
    const vx = b.x - a.x, vz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz)));
    const px = a.x + t * vx, pz = a.z + t * vz;
    best = Math.min(best, Math.hypot(x - px, z - pz));
  }
  return best;
}

const inBridge = (x: number, z: number, margin = 0): boolean =>
  x >= -6 - margin && x <= 6 + margin && z >= -3.2 - margin && z <= 3.2 + margin;

export type LayoutBuild = { layout: LayoutDef; omittedProps: string[] };

export function buildLayout(seed = 'thecity-001'): LayoutBuild {
  const places: LayoutDef['places'] = [];
  const stableDoorAnchors: Record<string, { x: number; z: number }> = {};

  for (const z of HOME_Z) {
    for (const x of HOME_X) {
      const id = `h${String(places.length + 1).padStart(3, '0')}`;
      places.push({ id, kind: 'house', position: { x, z }, width: 8, depth: 6,
        rotation: 0, capacity: 4, anchor: { x, z: z + 4.5 }, solid: true });
      if (places.length % 5 === 0) stableDoorAnchors[id] = { x: x + 6, z: z + 5 };
    }
  }
  let plotNo = 0;
  for (const z of PLOT_Z) {
    for (const x of PLOT_X) {
      plotNo++;
      places.push({ id: `p${String(plotNo).padStart(3, '0')}`, kind: 'field', position: { x, z },
        width: 10, depth: 8, rotation: 0, capacity: 0, anchor: { x, z }, solid: false });
    }
  }
  for (const s of SITES) {
    places.push({ id: s.id, kind: s.kind, position: { x: s.x, z: s.z }, width: s.width, depth: s.depth,
      rotation: 0, capacity: s.capacity, anchor: { x: s.ax, z: s.az }, solid: s.solid });
  }

  const roads: { points: { x: number; z: number }[]; width: number }[] = [];
  for (const x of ROAD_X) roads.push({ points: [{ x, z: -48 }, { x, z: 48 }], width: 4 });
  for (const z of ROAD_Z) {
    if (z === 0) {
      roads.push({ points: [{ x: -100, z: 0 }, { x: -6, z: 0 }], width: 4 });
      roads.push({ points: [{ x: -6, z: 0 }, { x: 6, z: 0 }], width: 4 });
      roads.push({ points: [{ x: 6, z: 0 }, { x: 100, z: 0 }], width: 4 });
    } else {
      roads.push({ points: [{ x: -100, z }, { x: -6, z }], width: 4 });
      roads.push({ points: [{ x: 6, z }, { x: 100, z }], width: 4 });
    }
  }

  const requiredAnchors = [...places.map((p: LayoutDef['places'][number]) => p.anchor), ...Object.values(stableDoorAnchors),
    { x: 16, z: 67 } /* well */, { x: 10, z: 60 }, { x: 16, z: 60 }, { x: 22, z: 60 } /* stalls */,
    { x: -8, z: 0 }, { x: 8, z: 0 } /* bridge */];

  const props: LayoutDef['props'] = [
    { id: 'well-1', kind: 'well', position: { x: 16, z: 64 }, radius: 0.8, width: 1.6, depth: 1.6 },
    ...([10, 16, 22] as const).map((x, i) => ({
      id: `stall-${i + 1}`, kind: 'stall' as const, position: { x, z: 60 },
      radius: 1.8, width: 3, depth: 2,
    })),
  ];

  const blocked = (x: number, z: number, radius: number, margin = 2): boolean => {
    if (x < -100 || x > 100 || z < -100 || z > 100) return true;
    if (inRect(x, z, 0, 0, 12, 6.4, 0)) return false; // bridge safe footprint overrides river
    if (riverDistance(x, z) <= 3.6 + margin) return true;
    for (const p of places) {
      if (p.solid && inRect(x, z, p.position.x, p.position.z, p.width, p.depth, margin + radius)) return true;
    }
    for (const r of roads) {
      const [a, b] = r.points;
      if (!a || !b) continue;
      if (a.z === b.z && Math.abs(z - a.z) <= r.width / 2 + margin) {
        if (x >= Math.min(a.x, b.x) - margin && x <= Math.max(a.x, b.x) + margin) return true;
      }
      if (a.x === b.x && Math.abs(x - a.x) <= r.width / 2 + margin) {
        if (z >= Math.min(a.z, b.z) - margin && z <= Math.max(a.z, b.z) + margin) return true;
      }
    }
    for (const a of requiredAnchors) {
      if (Math.hypot(x - a.x, z - a.z) <= margin + radius) return true;
    }
    for (const prop of props) {
      if (Math.hypot(x - prop.position.x, z - prop.position.z) <= 0.5 + radius + prop.radius) return true;
    }
    return false;
  };

  const omittedProps: string[] = [];
  for (const [kind, count] of [['tree', 128], ['rock', 32]] as const) {
    for (let ordinal = 0; ordinal < count; ordinal++) {
      const rng = createRngSubstream([seed, 0, `layout:prop:${kind}`, null, ordinal]);
      let placed = false;
      for (let attempt = 0; attempt < 32; attempt++) {
        const x = inclusiveInt(rng, -50, 50) * 2;
        const z = inclusiveInt(rng, -50, 50) * 2;
        const scale = 0.8 + uniformUnit(rng) * 0.4;
        const radius = (kind === 'tree' ? 0.34 : 0.72) * scale;
        if (blocked(x, z, radius)) continue;
        props.push({ id: `${kind}-${ordinal + 1}`, kind, position: { x, z }, radius,
          width: radius * 2, depth: radius * 2 });
        placed = true;
        break;
      }
      if (!placed) omittedProps.push(`${kind}-${ordinal + 1}`);
    }
  }

  // Verify connectivity from bridge to every required anchor on the 2 m clearance grid.
  isConnected(places, props, stableDoorAnchors);

  return {
    layout: {
      version: 1, bounds: LAYOUT_BOUNDS, gridMetres: 2, agentRadius: 0.28, clearance: 0.5,
      places, river: { centre: RIVER_CENTRE.map((p) => ({ ...p })), halfWidth: 3.6 },
      bridges: [{ minX: -6, maxX: 6, minZ: -3.2, maxZ: 3.2 }],
      roads, props, stableDoorAnchors,
      patrolRoutes: {
        bridge_market_church: [{ x: -8, z: 0 }, { x: 8, z: 0 }, { x: 16, z: 68 }, { x: -40, z: 56.5 }, { x: -8, z: 0 }],
      },
    },
    omittedProps,
  };
}

function isConnected(places: LayoutDef['places'], props: LayoutDef['props'], stableDoorAnchors: Record<string, { x: number; z: number }>): void {
  const inflated = 0.28 + 0.5;
  const idx = (gx: number, gz: number) => (gx + 50) * 101 + (gz + 50);
  const blocked = new Uint8Array(101 * 101);
  for (let gx = -50; gx <= 50; gx++) {
    for (let gz = -50; gz <= 50; gz++) {
      const x = gx * 2, z = gz * 2;
      if (inBridge(x, z, 0)) continue;
      if (riverDistance(x, z) <= 3.6 + inflated) { blocked[idx(gx, gz)] = 1; continue; }
      for (const p of places) {
        if (p.solid && inRect(x, z, p.position.x, p.position.z, p.width, p.depth, inflated)) {
          blocked[idx(gx, gz)] = 1; break;
        }
      }
      if (!blocked[idx(gx, gz)]) {
        for (const prop of props) {
          if (prop.kind !== 'tree' && prop.kind !== 'rock') continue;
          if (Math.hypot(x - prop.position.x, z - prop.position.z) <= prop.radius + inflated) {
            blocked[idx(gx, gz)] = 1; break;
          }
        }
      }
    }
  }
  const seen = new Uint8Array(101 * 101);
  const queue: [number, number][] = [[0, 0]];
  seen[idx(0, 0)] = 1;
  while (queue.length > 0) {
    const [gx, gz] = queue.pop()!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = gx + dx, nz = gz + dz;
      if (nx < -50 || nx > 50 || nz < -50 || nz > 50 || blocked[idx(nx, nz)] || seen[idx(nx, nz)]) continue;
      seen[idx(nx, nz)] = 1;
      queue.push([nx, nz]);
    }
  }
  // Required anchors: all non-field places + home door anchors + stable doors + bridge ends.
  const unreachable: string[] = [];
  for (const p of places) {
    if (p.kind === 'field') continue;
    const gx = Math.round(p.anchor.x / 2), gz = Math.round(p.anchor.z / 2);
    if (p.kind === 'altar') {
      // Altar anchor is a non-solid trigger centre; approach from a reachable safe cell within 8 m.
      let near = false;
      for (let ax = Math.max(-50, gx - 4); ax <= Math.min(50, gx + 4) && !near; ax++) {
        for (let az = Math.max(-50, gz - 4); az <= Math.min(50, gz + 4) && !near; az++) {
          if (Math.hypot(ax * 2 - p.anchor.x, az * 2 - p.anchor.z) <= 8 && seen[idx(ax, az)]) near = true;
        }
      }
      if (!near) unreachable.push(p.id);
    } else if (!seen[idx(gx, gz)]) unreachable.push(p.id);
  }
  for (const [id, a] of Object.entries(stableDoorAnchors)) {
    if (!seen[idx(Math.round(a.x / 2), Math.round(a.z / 2))]) unreachable.push(`stable:${id}`);
  }
  if (!seen[idx(-4, 0)]) unreachable.push('bridge:-8,0');
  if (!seen[idx(4, 0)]) unreachable.push('bridge:8,0');
  if (unreachable.length > 0) throw new Error(`GENESIS_INVALID: unreachable anchors: ${unreachable.join(', ')}`);
}
