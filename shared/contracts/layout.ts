interface LayoutDef {
  version: 1; bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  gridMetres: 2; agentRadius: number; clearance: number;
  places: { id: PlaceId; kind: PlaceKind; position: Point2; width: number; depth: number;
    rotation: number; capacity: number; anchor: Point2; solid: boolean }[];
  river: { centre: Point2[]; halfWidth: number };
  bridges: { minX: number; maxX: number; minZ: number; maxZ: number }[];
  roads: { points: Point2[]; width: number }[];
  props: { id: string; kind: 'tree' | 'rock' | 'well' | 'stall'; position: Point2; radius: number; width: number; depth: number }[];
  stableDoorAnchors: Record<HouseId, Point2>; patrolRoutes: Record<string, Point2[]>;
}
interface AssetEntry { id: string; kind: 'model' | 'texture' | 'font' | 'decoder'; path: string; sha256: string; bytes: number; license: string; provenance: string }
