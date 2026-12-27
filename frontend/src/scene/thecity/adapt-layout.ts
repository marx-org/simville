import { placeName } from '../../../../shared/src/content/place-names.ts';
import type { Building, BuildingKind, HouseLook } from './protocol.ts';

/** Metre↔tile bridge for reusing TheCity procedural building factories on Simville's metre layout. */
export const TILE_M = 2;
export const TILE_ORIGIN = { x: 32, y: 24 };

const KIND_MAP: Partial<Record<PlaceKind, BuildingKind>> = {
  house: 'house',
  tavern: 'tavern',
  church: 'church',
  bakery: 'bakery',
  forge: 'smithy',
  smelter: 'smelter',
  kiln: 'kiln',
  mine: 'mine',
  market: 'market',
  well: 'well',
  council_hall: 'rathaus',
  altar: 'altar',
  shelter: 'house',
  clinic: 'house',
};

const hashId = (id: string): number => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Convert Simville layout places into TheCity Building inputs (tile centre aligned to metre position). */
export function adaptLayoutToTheCityBuildings(layout: LayoutDef): Building[] {
  const out: Building[] = [];
  for (const p of layout.places) {
    const kind = KIND_MAP[p.kind];
    if (!kind) continue;
    const h = hashId(p.id);
    const cx = TILE_ORIGIN.x + p.position.x / TILE_M;
    const cz = TILE_ORIGIN.y + p.position.z / TILE_M;
    const w = Math.max(2, p.width / TILE_M);
    const d = Math.max(2, p.depth / TILE_M);
    const look: HouseLook | undefined = kind === 'house' ? {
      tier: (h % 4) as 0 | 1 | 2 | 3,
      family: `Family ${p.id}`,
      built: 0,
      condition: 0.8 + (h % 20) / 100,
      floors: h % 3 === 0 ? 2 : 1,
      roof: h % 2 === 0 ? 'ziegel' : 'schiefer',
      flowers: h % 5 === 0,
    } : undefined;
    out.push({
      id: p.id,
      kind,
      name: placeName(p.kind, p.id),
      x: cx - w / 2,
      y: cz - d / 2,
      w,
      h: d,
      door: { x: TILE_ORIGIN.x + p.anchor.x / TILE_M, y: TILE_ORIGIN.y + p.anchor.z / TILE_M },
      residents: [],
      look,
      stufe: h % 5 === 0 ? 2 : 1,
      capacity: p.capacity,
    });
  }
  return out;
}
