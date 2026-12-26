import type { LayoutBuild } from '../../../shared/src/content/layout.ts';
import type { AgentVisual, PlaceDef, PlaceKind, VisualAnchors } from './scene-types.ts';

/**
 * Shared-layout → render-contract adapter (#47). The prototype renderer
 * consumes flat PlaceDef/AgentVisual shapes; the shared layout is the single
 * source of truth for positions, so this maps without inventing geometry.
 */

const WALL = ['#c9b391', '#b7a184', '#d4c3a3', '#a89172'];
const ROOF = ['#7a4a32', '#5d3a28', '#8a5a3a', '#4a3325'];

/** Kinds that are terrain/vegetation, not built structures. */
const SKIP: ReadonlySet<string> = new Set(['field', 'meadow', 'forest', 'forest_edge', 'riverbank']);

const KIND_NAMES: Record<string, string> = {
  house: 'House', tavern: 'The Golden Jug Tavern', church: 'Church', market: 'Market',
  council_hall: 'Council Hall', bakery: 'Bakery', forge: 'Forge', smelter: 'Smelter',
  kiln: 'Kiln', mine: 'Ore Mine', clinic: 'Healer', shelter: 'Shelter', altar: 'Altar',
};

/** FNV-1a: deterministic per-id cosmetics without pulling crypto into the bundle. */
export function hashId(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function placeDefsFromLayout(layout: LayoutBuild['layout']): PlaceDef[] {
  const out: PlaceDef[] = [];
  for (const p of layout.places) {
    if (SKIP.has(p.kind)) continue;
    const h = hashId(p.id);
    const big = p.kind === 'church' || p.kind === 'council_hall' || p.kind === 'market' || p.kind === 'tavern';
    out.push({
      id: p.id,
      name: KIND_NAMES[p.kind] ?? p.kind,
      kind: p.kind as PlaceKind,
      x: p.position.x,
      z: p.position.z,
      w: p.width ?? (big ? 10 : 6),
      h: p.depth ?? (big ? 8 : 5),
      level: big ? 2 : 1 + (h % 2),
      tier: 1,
      paint: WALL[h % WALL.length]!,
      roof: ROOF[(h >> 3) % ROOF.length]!,
    });
  }
  return out;
}

export function agentVisuals(ids: string[]): AgentVisual[] {
  return ids.map((id) => {
    const h = hashId(id);
    return { id, palette: h % 8, phase: ((h >> 4) % 628) / 100 };
  });
}

export function anchorsFromLayout(layout: LayoutBuild['layout']): VisualAnchors {
  const find = (kind: string): { x: number; z: number } => {
    const p = layout.places.find((q) => q.kind === kind);
    return p ? { x: p.position.x, z: p.position.z } : { x: 0, z: 0 };
  };
  return {
    square: { x: 0, z: 0 }, // road crossroads at village centre
    altar: find('altar'),
    smelter: find('smelter'),
    woodYard: find('forge'),
  };
}
