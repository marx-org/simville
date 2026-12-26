/**
 * Scene type contracts for the prototype-parity renderer port (#47).
 * Mirrors the prototype's world.ts shapes, adapted to string agent ids and
 * the shared layout's place kinds.
 */

export type PlaceKind =
  | 'house' | 'tavern' | 'church' | 'market' | 'council_hall' | 'bakery'
  | 'forge' | 'smelter' | 'kiln' | 'mine' | 'clinic' | 'meadow' | 'forest'
  | 'forest_edge' | 'altar' | 'riverbank' | 'shelter' | 'field';

/** Flat render contract consumed by BuildingsRenderer (prototype world.ts PlaceDef). */
export type PlaceDef = {
  id: string;
  name: string;
  kind: PlaceKind;
  x: number;
  z: number;
  w: number;
  h: number;
  level: number;
  tier: number;
  paint: string;
  roof: string;
};

/** Per-agent visual constants derived deterministically from the agent id. */
export type AgentVisual = {
  id: string;
  palette: number;
  phase: number;
};

/** Render-loop interpolation input (prototype InterpolatedAgent). */
export type InterpAgent = { x: number; z: number; heading: number; speed: number };

export type QualityPreset = {
  tier: 'low' | 'medium' | 'high';
  shadows: boolean;
  shadowMapSize: number;
  foliageScale: number;
};

/** Decoration anchors taken from the shared layout so smoke/altar/square
 *  sit on real buildings instead of prototype-only coordinates. */
export type VisualAnchors = {
  square: { x: number; z: number };
  altar: { x: number; z: number };
  smelter: { x: number; z: number };
  woodYard: { x: number; z: number };
};
