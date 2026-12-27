// TheCity 3D — shared contract between the scene core (scene*.ts, terrain3d.ts, …)
// and the model factories (buildings.ts, people.ts, props.ts).
//
// World space: 1 unit = 1 tile. Tile (x, y) of the protocol maps to world (X = x, Z = y).
// A tile's centre is (x + 0.5, y + 0.5). Agent positions (AgentState.x/y) are already points.
// Y is up. Terrain height at a point comes from ctx.heightAt(X, Z).
//
// Art direction (all parts): a cozy, hand-painted-looking miniature diorama of a
// German village. Smooth, rounded, soft — NO pixel art, NO voxels/blocky look.
// Warm natural colours, soft shadows, gentle fog, ACES tone mapping, sRGB.
// Half-timbered houses with steep tiled roofs, a church with a spire, a watermill.
// Own original design — do not imitate any existing game's assets.
import type * as THREE from "three";
import type { AgentInfo, AgentState, Building, Prop, Season } from "./protocol.ts";

/** Elevation 0..1 from the protocol is multiplied by this (world units). */
export const HEIGHT_SCALE = 2.2;

/** Texture names produced by the texture pipeline in client/assets/tex/<name>.jpg (seamless, sRGB). */
export type TexName =
  | "grass" | "meadow" | "forest_floor" | "dirt_road" | "cobble" | "field_soil" | "field_wheat"
  | "sand" | "rock" | "snow" | "riverbed"
  | "roof_tiles" | "roof_slate" | "roof_thatch" | "plaster" | "timber_frame" | "wood_planks"
  | "stone_wall" | "bark" | "foliage";

export interface ModelCtx {
  /** Returns a ready (maybe still loading) texture with RepeatWrapping + sRGB set, or null if unavailable. */
  tex(name: TexName): THREE.Texture | null;
  /** Terrain surface height (world Y) at world point (X, Z). Building footprints are flattened. */
  heightAt(x: number, z: number): number;
  season: Season;
}

export interface BuildingModel {
  /** Positioned in world space already (footprint at b.x..b.x+b.w, b.y..b.y+b.h, base on terrain). */
  root: THREE.Object3D;
  /** 0 = day, 1 = deep night: windows glow, lanterns. */
  setNight(n: number): void;
  setSeason(s: Season): void;   // e.g. snow on roofs in winter
  /** Animation: mill sails / water wheel, chimney smoke, flags. dt in seconds (real time). */
  update(dt: number, timeSec: number): void;
  dispose(): void;
}

export interface PersonModel {
  root: THREE.Object3D;           // scene core sets root.position each frame
  /** Height (world units) above root origin for labels / emotion icons / speech bubbles. */
  headHeight: number;
  setInfo(info: AgentInfo): void; // look/job/age changed (agentAdded upsert)
  /** Pose/animation from current state: walking cycle when moving, sitting/praying/working gestures,
   *  carried item, facing. dt in real seconds. The scene core handles position + interpolation. */
  update(st: AgentState, dt: number, timeSec: number): void;
  setHighlight(on: boolean): void;
  dispose(): void;
}

export interface PropsModel {
  root: THREE.Object3D;            // instanced meshes for all props (trees, bushes, stones, flowers, wheat, stumps)
  setSeason(s: Season): void;      // foliage colour, bare trees/snow in winter, wheat growth
  update(dt: number, timeSec: number): void; // gentle wind sway (optional, cheap)
  /** [Land] tint props on unexplored tiles (null = everything known) */
  setKnown?(known: ((x: number, y: number) => boolean) | null): void;
  /** [Land] per-frame level of detail from the camera position */
  view?(camPos: THREE.Vector3): void;
  /** [Wirtschaft] per-tile field state (EconomyView.fields char) for the wheat on that tile; null = by season only */
  setFields?(state: ((x: number, y: number) => string | undefined) | null): void;
  dispose(): void;
}

export type CreateBuilding = (b: Building, ctx: ModelCtx) => BuildingModel;
export type CreatePerson = (info: AgentInfo, ctx: ModelCtx) => PersonModel;
export type CreateProps = (props: Prop[], ctx: ModelCtx) => PropsModel;
