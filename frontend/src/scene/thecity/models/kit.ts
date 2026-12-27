// Geometry kit for the procedural 3D models.
// Pieces are added per material key, get world-scaled UVs, baked vertex colours (tint + soft AO towards the ground)
// and are merged per building: [Gebäude] all opaque parts share ONE material (texture arrays, models/surface.ts),
// so a building is ~3–5 draw calls (body, far-detail, glass, glow/cloth/water if any). Small parts can be marked
// `detail` (opts.detail or kit.detail = true): they go into a separate mesh that is hidden at a distance (THREE.LOD).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import type { ModelCtx } from "../api.ts";
import { LAYER_INDEX, glassMaterial, setGlassNight, surfaceMaterial, type Layer } from "./surface.ts";
import { quality } from "../quality.ts";

export type MatKey =
  | "plaster" | "timber" | "wood" | "roof" | "slate" | "thatch" | "stone" | "brick"
  | "paint" | "cloth" | "glassLit" | "glassDark" | "snow" | "metal" | "glow" | "water" | "foliage"
  // [Gebäude] new surfaces
  | "loam" | "ashlar" | "shingle" | "planks" | "gold";

type Group = "surface" | "glass" | "glow" | "cloth" | "water";
interface MatDef {
  layer: Layer;
  uv: number;            // texture repeats per world unit
  tintTex: number;       // how strongly the piece colour tints the texture (0 = none, 1 = full)
  rough: number;
  metal?: number;
  nrm?: number;          // normal map strength
  ao?: boolean;          // bake ground AO
  group?: Group;
}
const DEFS: Record<MatKey, MatDef> = {
  plaster: { layer: "plaster", uv: 0.8, tintTex: 0.92, rough: 0.92, nrm: 0.8, ao: true },
  loam: { layer: "loam", uv: 1.1, tintTex: 0.55, rough: 0.95, nrm: 1.0, ao: true },
  timber: { layer: "timber_frame", uv: 3.0, tintTex: 0.8, rough: 0.85, nrm: 0.9, ao: true },
  wood: { layer: "timber_frame", uv: 2.2, tintTex: 0.6, rough: 0.85, nrm: 0.8, ao: true },
  planks: { layer: "wood_planks", uv: 1.4, tintTex: 0.5, rough: 0.9, nrm: 1.0, ao: true },
  roof: { layer: "roof_tiles", uv: 1.5, tintTex: 0.72, rough: 0.78, nrm: 1.2, ao: false },
  slate: { layer: "roof_slate", uv: 1.8, tintTex: 0.6, rough: 0.6, nrm: 1.0, ao: false },
  thatch: { layer: "roof_thatch", uv: 1.2, tintTex: 0.45, rough: 1, nrm: 1.2, ao: false },
  shingle: { layer: "roof_shingle", uv: 1.7, tintTex: 0.5, rough: 0.9, nrm: 1.1, ao: false },
  stone: { layer: "stone_wall", uv: 1.25, tintTex: 0.45, rough: 0.95, nrm: 1.2, ao: true },
  ashlar: { layer: "ashlar", uv: 1.1, tintTex: 0.55, rough: 0.9, nrm: 1.0, ao: true },
  brick: { layer: "brick", uv: 1.7, tintTex: 0.55, rough: 0.92, nrm: 1.1, ao: true },
  paint: { layer: "flat", uv: 1, tintTex: 1, rough: 0.75, nrm: 0, ao: true },
  metal: { layer: "flat", uv: 1, tintTex: 1, rough: 0.42, metal: 0.65, nrm: 0 },
  gold: { layer: "flat", uv: 1, tintTex: 1, rough: 0.3, metal: 0.9, nrm: 0 },
  foliage: { layer: "foliage", uv: 1.6, tintTex: 0.8, rough: 0.9, nrm: 0.8, ao: true },
  snow: { layer: "snow", uv: 1, tintTex: 0.2, rough: 1, nrm: 0.5 },
  cloth: { layer: "flat", uv: 1, tintTex: 1, rough: 0.95, group: "cloth" },
  glassLit: { layer: "flat", uv: 1, tintTex: 1, rough: 0.3, group: "glass" },
  glassDark: { layer: "flat", uv: 1, tintTex: 1, rough: 0.3, group: "glass" },
  glow: { layer: "flat", uv: 1, tintTex: 1, rough: 1, group: "glow" },
  water: { layer: "flat", uv: 1, tintTex: 1, rough: 0.15, group: "water" },
};

/** texture repeats per world unit of a material key (for geometry that brings its own UVs) */
export const uvScale = (k: MatKey) => DEFS[k].uv;

/** Far distance at which small detail parts disappear (quality-scaled). */
export const DETAIL_DIST = quality === "hoch" ? 42 : quality === "mittel" ? 24 : 16;
/** Distance at which small (but not "detail") surface parts disappear too: quoins, sills, frames, small beams. */
export const MID_DIST = quality === "hoch" ? 90 : quality === "mittel" ? 45 : 30;
/** pieces smaller than this (largest extent, world units) count as "mid" parts */
const MID_SIZE = 0.3;

// ---------------------------------------------------------------- shared materials
const mats = new Map<string, THREE.Material>();

/** kept for compatibility: every key is "textured" (texture arrays always exist, with placeholders) */
export function hasTex(_key: MatKey, _ctx?: ModelCtx): boolean { return true; }

export function material(key: MatKey, _ctx?: ModelCtx): THREE.Material {
  const g = DEFS[key].group ?? "surface";
  if (g === "surface") return surfaceMaterial();
  if (g === "glass") return glassMaterial();
  let m = mats.get(g);
  if (m) return m;
  if (g === "glow") {
    const s = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, emissive: 0xff7a2a, emissiveIntensity: 1.4 });
    m = s;
  } else if (g === "water") {
    m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.15, transparent: true, opacity: 0.85 });
  } else {
    m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  }
  m.name = `city-${g}`;
  mats.set(g, m);
  return m;
}

/** Window glow for all buildings (they share the material). n: 0 day … 1 night. */
export function setWindowsNight(n: number) {
  setGlassNight(n);
  const g = mats.get("glow") as THREE.MeshStandardMaterial | undefined;
  if (g) { g.userData.base = 1.2 + n * 1.5; g.emissiveIntensity = g.userData.base; }
}

// ---------------------------------------------------------------- small helpers
export function rng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
export function strSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const tmpN = new THREE.Vector3();
/** Box-projected UVs in the geometry's local space (call before placing the piece). */
export function projectUV(geo: THREE.BufferGeometry, scale: number) {
  const pos = geo.getAttribute("position"), nor = geo.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    tmpN.fromBufferAttribute(nor, i);
    const ax = Math.abs(tmpN.x), ay = Math.abs(tmpN.y), az = Math.abs(tmpN.z);
    let u: number, v: number;
    if (ay >= ax && ay >= az) { u = pos.getX(i); v = pos.getZ(i); }
    else if (ax >= az) { u = pos.getZ(i); v = pos.getY(i); }
    else { u = pos.getX(i); v = pos.getY(i); }
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

export interface PieceOpts {
  pos?: [number, number, number];
  rot?: [number, number, number];     // Euler XYZ
  scale?: [number, number, number];
  color?: THREE.ColorRepresentation;
  /** keep the geometry's own UVs (already scaled to world units × repeats) */
  keepUV?: boolean;
  /** extra matrix applied after pos/rot/scale */
  matrix?: THREE.Matrix4;
  /** small part: hidden at a distance (LOD) */
  detail?: boolean;
  /** glass only: [glow level when lit, night level at which it switches on] */
  win?: [number, number];
  /** glass only: coloured lead glass */
  stained?: boolean;
}

const tmpC = new THREE.Color();
const white = new THREE.Color(1, 1, 1);
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
const v0 = new THREE.Vector3(), s0 = new THREE.Vector3();

export class Kit {
  parts = new Map<MatKey, THREE.BufferGeometry[]>();
  detailParts = new Map<MatKey, THREE.BufferGeometry[]>();
  midParts = new Map<MatKey, THREE.BufferGeometry[]>();
  /** sort small surface pieces into the "mid" LOD (off for snow etc.) */
  autoMid = true;
  /** while true, every added piece is a detail piece */
  detail = false;
  private wr: () => number;
  constructor(public ctx: ModelCtx, public aoHeight = 0.55, seed = 1) { this.wr = rng(seed * 7 + 3); }

  /** run fn with detail mode on */
  details(fn: () => void) { const d = this.detail; this.detail = true; try { fn(); } finally { this.detail = d; } }

  add(key: MatKey, geo: THREE.BufferGeometry, o: PieceOpts = {}): this {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g === geo) g = geo.clone();
    geo.dispose();
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const d = DEFS[key];
    if (!o.keepUV || !g.getAttribute("uv")) projectUV(g, d.uv);
    m4.compose(v0.set(...(o.pos ?? [0, 0, 0])), q.setFromEuler(e.set(...(o.rot ?? [0, 0, 0]))), s0.set(...(o.scale ?? [1, 1, 1])));
    if (o.matrix) m4.premultiply(o.matrix);
    g.applyMatrix4(m4);
    const pos = g.getAttribute("position");
    const n = pos.count;
    const col = new Float32Array(n * 3);
    const group = d.group ?? "surface";
    if (group === "glass") {
      // raw data, not a colour: r glow level, g switch-on night level, b random (hue/flicker)
      const lit = key === "glassLit";
      const lvl = lit ? (o.win?.[0] ?? 0.7 + this.wr() * 0.6) : 0;
      const thr = o.win?.[1] ?? 0.15 + this.wr() * 0.55;
      const rnd = this.wr() + (o.stained ? 2 : 0);
      for (let i = 0; i < n; i++) { col[i * 3] = lvl; col[i * 3 + 1] = thr; col[i * 3 + 2] = rnd; }
    } else {
      // colour: tint (weaker on textured materials) × soft ambient occlusion near the ground.
      // Color.set() already converts sRGB hex to the linear working space.
      tmpC.set(o.color ?? 0xffffff);
      if (group === "surface") tmpC.lerp(white, 1 - d.tintTex);
      for (let i = 0; i < n; i++) {
        let f = 1;
        if (d.ao) f = 0.72 + 0.28 * THREE.MathUtils.smoothstep(pos.getY(i), 0, this.aoHeight);
        col[i * 3] = tmpC.r * f; col[i * 3 + 1] = tmpC.g * f; col[i * 3 + 2] = tmpC.b * f;
      }
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (group === "surface") {
      const s = new Float32Array(n * 4);
      const L = LAYER_INDEX[d.layer], R = d.rough, M = d.metal ?? 0, N = d.nrm ?? 1;
      for (let i = 0; i < n; i++) { s[i * 4] = L; s[i * 4 + 1] = R; s[i * 4 + 2] = M; s[i * 4 + 3] = N; }
      g.setAttribute("aSurf", new THREE.BufferAttribute(s, 4));
    }
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color", "aSurf"].includes(name)) g.deleteAttribute(name);
    g.morphAttributes = {};
    let map = (o.detail ?? this.detail) ? this.detailParts : this.parts;
    if (map === this.parts && this.autoMid && group === "surface") {
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      if (Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) < MID_SIZE) map = this.midParts;
    }
    let arr = map.get(key);
    if (!arr) map.set(key, (arr = []));
    arr.push(g);
    return this;
  }

  private static mergeGroups(src: Map<MatKey, THREE.BufferGeometry[]>): Map<Group, THREE.BufferGeometry> {
    const by = new Map<Group, THREE.BufferGeometry[]>();
    for (const [key, geos] of src) {
      const gname = DEFS[key].group ?? "surface";
      let a = by.get(gname);
      if (!a) by.set(gname, (a = []));
      a.push(...geos);
    }
    const out = new Map<Group, THREE.BufferGeometry>();
    for (const [gname, geos] of by) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      out.set(gname, merged);
    }
    return out;
  }

  /** Merge everything into a group of meshes (one per material group, detail parts behind a LOD). */
  build(shadows = true): THREE.Group {
    const grp = new THREE.Group();
    for (const [gname, geo] of Kit.mergeGroups(this.parts)) {
      const mesh = new THREE.Mesh(geo, material(keyOf(gname)));
      mesh.name = gname;
      mesh.castShadow = shadows && (gname === "surface" || gname === "cloth");
      mesh.receiveShadow = true;
      grp.add(mesh);
    }
    const lodOf = (src: Map<MatKey, THREE.BufferGeometry[]>, name: string, dist: number) => {
      if (!src.size) return;
      const near = new THREE.Group();
      for (const [gname, geo] of Kit.mergeGroups(src)) {
        const mesh = new THREE.Mesh(geo, material(keyOf(gname)));
        mesh.name = name + "-" + gname;
        // small parts stay out of the shadow pass (except mid parts on "hoch")
        mesh.castShadow = shadows && name === "mid" && quality === "hoch" && gname === "surface";
        mesh.receiveShadow = true;
        near.add(mesh);
      }
      const lod = new THREE.LOD();
      lod.name = name;
      lod.addLevel(near, 0);
      lod.addLevel(new THREE.Object3D(), dist);
      grp.add(lod);
    };
    lodOf(this.midParts, "mid", MID_DIST);
    lodOf(this.detailParts, "detail", DETAIL_DIST);
    this.parts.clear();
    this.midParts.clear();
    this.detailParts.clear();
    return grp;
  }
}
const keyOf = (g: Group): MatKey => (g === "surface" ? "plaster" : g === "glass" ? "glassLit" : g);

// ---------------------------------------------------------------- primitive shortcuts
// chamfered box: convex hull template (values ±1 = outer face, ±0.5 = chamfer line), mapped to w/h/d/c per call
let chamferTpl: Float32Array | null = null;
function chamferBox(w: number, h: number, d: number, c: number): THREE.BufferGeometry {
  if (!chamferTpl) {
    const pts: THREE.Vector3[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      pts.push(new THREE.Vector3(sx * 0.5, sy, sz * 0.5), new THREE.Vector3(sx, sy * 0.5, sz * 0.5), new THREE.Vector3(sx * 0.5, sy * 0.5, sz));
    }
    chamferTpl = (new ConvexGeometry(pts).getAttribute("position").array as Float32Array).slice();
  }
  const t = chamferTpl;
  const p = new Float32Array(t.length);
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const map = (v: number, half: number) => (Math.abs(v) > 0.75 ? Math.sign(v) * half : Math.sign(v) * (half - c));
  for (let i = 0; i < t.length; i += 3) { p[i] = map(t[i]!, hw); p[i + 1] = map(t[i + 1]!, hh); p[i + 2] = map(t[i + 2]!, hd); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

/** Box; r > 0 gives chamfered edges (catch the light like hand-made parts, cheap: 44 triangles). */
const CHAMFER_MIN = quality === "hoch" ? 0 : quality === "mittel" ? 0.0095 : 0.02;
export const box = (w: number, h: number, d: number, r = 0) =>
  r > CHAMFER_MIN ? chamferBox(w, h, d, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)) : new THREE.BoxGeometry(w, h, d);
export const cyl = (rt: number, rb: number, h: number, seg = 12, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
export const sphere = (r: number, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);

/** Triangular prism (gable): base width w along X, height h, depth d along Z, apex at top centre. */
export function gable(w: number, h: number, d: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return g;
}

/** Profile → lathe, convenient for round things. pts: [radius, y][] */
export function lathe(pts: [number, number][], seg = 16) {
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}

export function disposeObject(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
  });
}
