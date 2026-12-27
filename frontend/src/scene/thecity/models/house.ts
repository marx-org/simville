// [Häuser] Individual houses. Every house gets a deterministic style from its id/name (seed) and the
// household's wealth class (look.tier from server/houses.ts): roof shape (Satteldach, Walmdach, Krüppelwalm,
// Schleppdach), roof material (Ziegel, Schiefer, Stroh, Schindeln), walls (Fachwerk patterns, Putz colours, Stein),
// storeys, dormers, chimneys, window count, door colour, annexes, plot details. On top come the changes the
// inhabitants made (look: annex, plot, sign, flowers, paint, floors, roof) and temporary decorations (Trauerflor,
// Kranz, Girlanden) and the state of repair (moss, darker colours, a crooked shutter).
// [Gebäude] The housing tier (Building.stufe, server/wohnen.ts) decides the building type:
//   1 Hütte – low loam/wattle walls between rough log posts, thick thatch (or shingles), tiny shuttered windows
//   2 Fachwerkhaus – timber frame patterns (Mann, Andreaskreuz, dicht), plaster or brick infill, oriel windows
//   3 Bürgerhaus – two storeys, stone/brick ground floor, plaster with window surrounds, string course, quoins,
//     arched door with steps and canopy, gutters, dormers
//   4 Stadthaus – three storeys, several doors, balconies, pilaster quoins, cornice, many dormers
// Local frame like kinds.ts: origin = footprint centre on the ground, front (door side) = +Z.
// Everything goes through the Kit (one shared material, small parts in the far-detail mesh).
import * as THREE from "three";
import type { Building, HouseLook } from "../protocol.ts";
import { box, cyl, gable, lathe, sphere, strSeed, rng, uvScale, type Kit, type MatKey } from "./kit.ts";
import { barrel, bench, boxFaces, chimney, doorway, fence, flowerBox as partsFlowerBox, gutter, layoutWindows, windowAt, type DoorOpts, type WallStyle } from "./parts.ts";

export interface HouseCtx {
  kit: Kit;
  snow: Kit;
  chimneys: THREE.Vector3[];
  /** terrain height offset at a local point relative to the footprint centre (clamped) */
  gy: (x: number, z: number) => number;
}

type Shape = "sattel" | "walm" | "krueppel" | "schlepp";
type Pattern = "mann" | "kreuz" | "dicht" | "none";

const PLASTER = [0xf7f1e3, 0xf0d090, 0xe9b496, 0xd2e2c4, 0xf3dcc0, 0xcdd8e6, 0xead2a8, 0xe8ac80, 0xc4dab8];
const LOAM = [0xcdb08a, 0xc49c78, 0xd8c090, 0xb89878, 0xc8a870];
const COLOR_PUTZ = [0xe0a640, 0xe38a72, 0x8fb88a, 0xb99ad0, 0xf2c94c, 0x8fb4d8, 0xd9773f, 0xc25a4a, 0x7fae9a, 0xe8a0b4, 0xa8c46a, 0xd4b28c];
const TIMBER = [0x5a3a24, 0x2a211b, 0x6a4128, 0x7d7468, 0x8a3a26, 0x3f2a1d];
const TIMBER_RICH = [0x7a2e22, 0x3a2a22, 0x2b3a4a, 0x5a3a24];
const SHUTTER = [0x3f6e4a, 0x2f5878, 0x8a3a2e, 0x6b4a2e, 0x4f7a7a, 0xb0683a, 0xd4b24a, 0x6e5a8a, 0x3a3a3a];
const DOOR = [0x6b3f22, 0x4f3420, 0x2f5a3c, 0x8a3a2e, 0x2f4f78, 0x7a5a32, 0x5a2a2a, 0x3e5e5a];
const TILE = [0xb4532f, 0xc8703a, 0x8e3a28, 0x6e4636, 0xd88a4a, 0x5a3a30, 0xa86a3a, 0x7a2e24];
const SHINGLE = [0x8a7a68, 0x9a8466, 0x6f6458, 0xa89070];
const SLATE = [0x5e6a78, 0x4f5a66, 0x66707c];
const THATCH = [0xc9a868, 0xb8975a, 0xd1b274, 0xa88a52];
const FLOWERS = [0xd8434f, 0xf2a7c3, 0xf5d04a, 0xe86f2c, 0xffffff, 0xa86fd8];
const PENNANT = [0xd8434f, 0xf5d04a, 0xffffff, 0x2f5878, 0x3f8a4a];
const BRICK = [0xc07050, 0xb0603e, 0xc8805a, 0xa8584a];
const SANDSTONE = [0xe0d2b4, 0xd8c4a0, 0xcfc0a8, 0xe6dcc8, 0xc9a88a];
const STUCCO = [0xf6efe0, 0xefe6d2, 0xfaf4e8, 0xe8dcc4];

const pick = <T,>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)]!;
function wpick<T>(r: () => number, items: [T, number][]): T {
  let s = 0; for (const [, w] of items) s += w;
  let x = r() * s;
  for (const [t, w] of items) { x -= w; if (x <= 0) return t; }
  return items[items.length - 1]![0];
}
const tmpA = new THREE.Color(), tmpB = new THREE.Color();
/** blend colour a towards b by t (sRGB hex) */
function mix(a: number, b: number, t: number): number { return tmpA.setHex(a).lerp(tmpB.setHex(b), THREE.MathUtils.clamp(t, 0, 1)).getHex(); }

/** default storeys when look.floors is unset — MUST match server/houses.ts defaultFloors */
export function defaultFloors(b: Building, L: HouseLook): 1 | 2 {
  if (L.tier === 0) return 1;
  return (strSeed(b.id + b.name) % 100) < (L.tier >= 2 ? 80 : 55) ? 2 : 1;
}

// ------------------------------------------------------------------ roof solid
interface RoofOpts {
  key: MatKey; color: number;
  L: number; S: number;        // along ridge / span (walls)
  eaveY: number; rise: number;
  shape: Shape;
  ov?: number; gov?: number; th?: number;
  backExt?: number; backDrop?: number; // Schleppdach: back slope continues over a lean-to
  frame: THREE.Matrix4;        // roof frame (ridge along local X) → building frame
}
interface Roof {
  ridgeY: number; zr: number;
  /** top-surface height above a roof-frame point (ignores hips) */
  yAt(z: number): number;
  /** gable infill polygon at the wall (roof-frame z, y), null for hips */
  gablePoly: [number, number][] | null;
  slopeAng: { front: number; back: number };
  E: { f: [number, number]; b: [number, number] };
  /** half length of the roof at the eaves (incl. gable overhang) */
  X: number;
  /** Krüppelwalm knee points (roof-frame z, y) */
  K?: { f: [number, number]; b: [number, number] };
}

function roofGeo(o: RoofOpts, lift = 0): { geo: THREE.BufferGeometry; roof: Roof } {
  const ov = o.ov ?? 0.12, gov = o.gov ?? 0.1, th = o.th ?? 0.07;
  const S2 = o.S / 2, L2 = o.L / 2;
  const backExt = o.backExt ?? 0, backDrop = o.backDrop ?? 0;
  const zr = o.shape === "schlepp" ? S2 * 0.35 : 0;
  const yr = o.eaveY + o.rise + lift;
  const tf = (yr - (o.eaveY + lift)) / (S2 - zr);
  const pbz = -(S2 + backExt), pby = o.eaveY - backDrop + lift;
  const tb = (yr - pby) / (zr - pbz);
  const Ef: [number, number] = [S2 + ov, o.eaveY + lift - ov * tf];
  const Eb: [number, number] = [pbz - ov, pby - ov * tb];
  const V = (x: number, zy: [number, number]) => new THREE.Vector3(x, zy[1], zy[0]);
  const R = (x: number) => new THREE.Vector3(x, yr, zr);
  const polys: THREE.Vector3[][] = [];
  let gablePoly: [number, number][] | null = null;
  let X = L2 + gov;
  let K: Roof["K"];
  if (o.shape === "walm") {
    const Xe = L2 + ov, Xr = Math.max(0.04, L2 - S2 * 0.55);
    X = Xe;
    polys.push([V(-Xe, Ef), V(Xe, Ef), R(Xr), R(-Xr)]);
    polys.push([V(Xe, Eb), V(-Xe, Eb), R(-Xr), R(Xr)]);
    polys.push([V(Xe, Ef), V(Xe, Eb), R(Xr)]);
    polys.push([V(-Xe, Eb), V(-Xe, Ef), R(-Xr)]);
  } else if (o.shape === "krueppel") {
    const k = 0.62;
    const yk = o.eaveY + lift + o.rise * k;
    const Kf: [number, number] = [zr + (yr - yk) / tf, yk], Kb: [number, number] = [zr - (yr - yk) / tb, yk];
    K = { f: Kf, b: Kb };
    const Xr = Math.max(0.05, X - Math.min(0.32, o.S * 0.2));
    polys.push([V(-X, Ef), V(X, Ef), V(X, Kf), R(Xr), R(-Xr), V(-X, Kf)]);
    polys.push([V(X, Eb), V(-X, Eb), V(-X, Kb), R(-Xr), R(Xr), V(X, Kb)]);
    polys.push([V(X, Kf), V(X, Kb), R(Xr)]);
    polys.push([V(-X, Kb), V(-X, Kf), R(-Xr)]);
    const ykw = o.eaveY + o.rise * k;
    gablePoly = [[S2, o.eaveY], [zr + (o.eaveY + o.rise - ykw) / tf, ykw], [zr - (o.eaveY + o.rise - ykw) / tb, ykw], [-S2, o.eaveY]];
  } else {
    polys.push([V(-X, Ef), V(X, Ef), R(X), R(-X)]);
    polys.push([V(X, Eb), V(-X, Eb), R(-X), R(X)]);
    gablePoly = backExt > 0
      ? [[S2, o.eaveY], [zr, o.eaveY + o.rise], [pbz, o.eaveY - backDrop], [-S2, o.eaveY - backDrop], [-S2, o.eaveY]]
      : [[S2, o.eaveY], [zr, o.eaveY + o.rise], [-S2, o.eaveY]];
  }
  // shell: top polygons, bottom (lowered by th), rim around boundary edges.
  // [Gebäude] per-slope UVs: u along the eave, v up the slope (tile rows hang down on every slope and hip)
  const sc = uvScale(o.key);
  const pos: number[] = [], uvs: number[] = [];
  const centre = new THREE.Vector3(0, o.eaveY + lift + o.rise * 0.4, zr);
  let ue = new THREE.Vector3(1, 0, 0), uu = new THREE.Vector3(0, 1, 0);
  const uvOf = (p: THREE.Vector3) => [p.dot(ue) * sc, p.dot(uu) * sc];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, out: THREE.Vector3 | "down") => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    let flip: boolean;
    if (out === "down") flip = n.y > 0;
    else {
      const m = new THREE.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3).sub(out);
      flip = n.dot(m) < 0;
    }
    const seq = flip ? [a, c, b] : [a, b, c];
    for (const v of seq) { pos.push(v.x, v.y, v.z); uvs.push(...uvOf(v)); }
  };
  const down = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.y - th, v.z);
  const key = (v: THREE.Vector3) => `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
  const edges = new Map<string, { a: THREE.Vector3; b: THREE.Vector3; n: number; ue: THREE.Vector3; uu: THREE.Vector3 }>();
  for (const p of polys) {
    const n = new THREE.Vector3().subVectors(p[1]!, p[0]!).cross(new THREE.Vector3().subVectors(p[2]!, p[0]!)).normalize();
    if (n.y < 0) n.negate();
    ue = new THREE.Vector3(0, 1, 0).cross(n);
    if (ue.lengthSq() < 1e-6) ue.set(1, 0, 0);
    ue.normalize();
    uu = new THREE.Vector3().crossVectors(n, ue).normalize();
    for (let i = 1; i < p.length - 1; i++) {
      tri(p[0]!, p[i]!, p[i + 1]!, centre);
      tri(down(p[0]!), down(p[i]!), down(p[i + 1]!), "down");
    }
    for (let i = 0; i < p.length; i++) {
      const a = p[i]!, b = p[(i + 1) % p.length]!;
      const k1 = key(a), k2 = key(b);
      const k = k1 < k2 ? k1 + "|" + k2 : k2 + "|" + k1;
      const e = edges.get(k);
      if (e) e.n++; else edges.set(k, { a, b, n: 1, ue: ue.clone(), uu: uu.clone() });
    }
  }
  const mid = new THREE.Vector3(0, o.eaveY + lift - 5, zr); // rim normals point away from a point far below
  for (const e of edges.values()) {
    if (e.n !== 1) continue;
    ue = e.ue; uu = e.uu;
    const a = e.a, b = e.b, a2 = down(a), b2 = down(b);
    const out = new THREE.Vector3((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    const ref = new THREE.Vector3(out.x * 0.5, mid.y, zr + (out.z - zr) * 0.5);
    tri(a, b, b2, ref);
    tri(a, b2, a2, ref);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  const roof: Roof = {
    ridgeY: yr, zr,
    yAt: (z) => (z >= zr ? yr - (z - zr) * tf : yr - (zr - z) * tb),
    gablePoly,
    slopeAng: { front: Math.atan(tf), back: Math.atan(tb) },
    E: { f: Ef, b: Eb },
    X, K,
  };
  return { geo, roof };
}

/** fascia boards, barge boards, gutters, thatch rolls – the edges that make a roof look built */
function roofTrim(kit: Kit, o: RoofOpts, roof: Roof, opt: { trimCol: number; gutter: boolean; thatch: boolean; level: number }) {
  const th = o.th ?? 0.07, F = o.frame, X = roof.X;
  const eaves: [[number, number], number][] = [[roof.E.f, 1], [roof.E.b, -1]];
  for (const [[z, y], side] of eaves) {
    if (opt.thatch) {
      kit.add("thatch", cyl(th * 0.62, th * 0.62, X * 2 + 0.02, 8), { pos: [0, y - th * 0.45, z - side * 0.01], rot: [0, 0, Math.PI / 2], color: o.color, matrix: F });
    } else {
      kit.add("wood", box(X * 2, 0.05, 0.02, 0.004), { pos: [0, y - th * 0.75, z + side * 0.004], color: opt.trimCol, matrix: F });
      if (opt.gutter) gutter(kit, F, X * 2, y - th - 0.012, z + side * 0.028, side, o.L / 2 - 0.04, 0x8a8f94, side > 0 ? o.S / 2 : -(o.S / 2 + (o.backExt ?? 0)));
    }
  }
  if (opt.thatch || o.shape === "walm") return;
  // barge boards along the rakes of both gable ends
  const rakeTop = (side: number): [number, number] => (roof.K ? (side > 0 ? roof.K.f : roof.K.b) : [roof.zr, roof.ridgeY]);
  for (const sx of [-1, 1]) {
    for (const [[ez, ey], side] of eaves) {
      const [tz, ty] = rakeTop(side);
      const l = Math.hypot(tz - ez, ty - ey);
      const ang = Math.atan2(ty - ey, tz - ez);
      kit.add("wood", box(0.022, 0.055, l + 0.03, 0.004), { pos: [sx * (X + 0.006), (ey + ty) / 2 - th * 0.55, (ez + tz) / 2], rot: [-ang, 0, 0], color: opt.trimCol, matrix: F });
    }
  }
}

// ------------------------------------------------------------------ walls
interface Style extends WallStyle { pattern: Pattern; doorCol: number; broken?: boolean; level: number; post?: number }

interface StoreyOpt { door?: boolean; doors?: number[]; doorOpts?: DoorOpts; flowers?: boolean; rnd: () => number; bigWin?: boolean }

function storey(kit: Kit, F: THREE.Matrix4, w: number, h: number, s: Style, nWin: number, opt: StoreyOpt) {
  const ww = s.winW ?? 0.17, wh = (s.winH ?? 0.22) * (opt.bigWin ? 1.35 : 1);
  const doors = opt.doors ?? (opt.door ? [0] : []);
  const xs = layoutWindows(w, nWin, doors);
  const wy = opt.bigWin ? h * 0.5 : h * 0.56;
  const bt = 0.045, bd = 0.026, tc = s.timberCol;
  if (s.hut) {
    // rough log posts at the corners and beside openings, sill and top plate, one brace
    const P = (x: number) => kit.add("wood", cyl(0.032, 0.036, h - 0.04, 6), { pos: [x, (h - 0.04) / 2, 0.012], color: tc, matrix: F });
    P(-w / 2 + 0.03); P(w / 2 - 0.03);
    for (const d of doors) { P(d - 0.17); P(d + 0.17); }
    kit.add("wood", box(w + 0.04, 0.05, 0.05, 0.012), { pos: [0, h - 0.07, 0.012], color: tc, matrix: F });
    kit.add("wood", box(w + 0.02, 0.045, 0.045, 0.01), { pos: [0, 0.02, 0.012], color: mix(tc, 0x3a3020, 0.3), matrix: F });
    if (w > 0.7 && !xs.some((x) => x < -w / 2 + 0.4)) {
      const L = Math.hypot(0.3, h - 0.1);
      kit.add("wood", box(0.035, L, 0.03, 0.008), { pos: [-w / 2 + 0.2, h / 2, 0.01], rot: [0, 0, -Math.atan2(0.3, h - 0.1)], color: tc, matrix: F });
    }
  } else if (s.timber) {
    const T = (gw: number, gh: number, x: number, y: number, rz = 0) =>
      kit.add("timber", box(gw, gh, bd, 0.006), { pos: [x, y, bd / 2 - 0.006], rot: [0, 0, rz], color: tc, matrix: F });
    T(bt * 1.1, h, -w / 2 + bt / 2, h / 2);
    T(bt * 1.1, h, w / 2 - bt / 2, h / 2);
    T(w, bt * 1.2, 0, bt * 0.6);
    T(w, bt, 0, h - bt / 2 - 0.025);
    const studs: number[] = [];
    if (s.pattern === "dicht") {
      const n = Math.max(2, Math.round(w / 0.15));
      for (let i = 1; i < n; i++) {
        const x = -w / 2 + (i / n) * w;
        if (xs.some((wx) => Math.abs(wx - x) < ww / 2 + 0.02) || doors.some((d) => Math.abs(x - d) < 0.17)) continue;
        studs.push(x);
      }
    } else {
      for (const x of xs) studs.push(x - ww / 2 - 0.075, x + ww / 2 + 0.075);
      for (const d of doors) studs.push(d - 0.2, d + 0.2);
    }
    for (const x of studs) if (Math.abs(x) < w / 2 - 0.06) T(bt * 0.85, h, x, h / 2);
    const sill = wy - wh / 2 - 0.05;
    for (const x of xs) T(ww + 0.15, bt * 0.8, x, sill);
    // lintel rail over the windows
    for (const x of xs) T(ww + 0.15, bt * 0.7, x, Math.min(h - bt * 1.5, wy + wh / 2 + 0.05));
    if (s.pattern === "kreuz") {
      // Andreaskreuz under every window
      for (const x of xs) {
        const cw = ww + 0.1, ch = sill - bt;
        if (ch < 0.1) continue;
        const L = Math.hypot(cw, ch), a = Math.atan2(ch, cw);
        T(L, bt * 0.6, x, bt + ch / 2 - 0.01, a);
        T(L, bt * 0.6, x, bt + ch / 2 - 0.01, -a);
      }
    }
    if (s.pattern === "mann" || s.pattern === "kreuz") {
      const inner = studs.filter((x) => Math.abs(x) < w / 2 - 0.06).sort((a, b) => a - b);
      const leftGap = (inner[0] ?? w / 2) - (-w / 2 + bt);
      const rightGap = (w / 2 - bt) - (inner[inner.length - 1] ?? -w / 2);
      // "Mann": two braces from the sill up to the corner post, and short head braces
      if (leftGap > 0.12) {
        const x0 = -w / 2 + bt, L = Math.hypot(leftGap, h - bt * 2);
        T(bt * 0.8, L, x0 + leftGap / 2, h / 2, -Math.atan2(leftGap, h - bt * 2));
        if (s.pattern === "mann") { const l2 = Math.hypot(leftGap * 0.5, h * 0.3); T(bt * 0.7, l2, x0 + leftGap * 0.25, h - h * 0.15 - bt, Math.atan2(leftGap * 0.5, h * 0.3)); }
      }
      if (rightGap > 0.12) {
        const x1 = w / 2 - bt, L = Math.hypot(rightGap, h - bt * 2);
        T(bt * 0.8, L, x1 - rightGap / 2, h / 2, Math.atan2(rightGap, h - bt * 2));
        if (s.pattern === "mann") { const l2 = Math.hypot(rightGap * 0.5, h * 0.3); T(bt * 0.7, l2, x1 - rightGap * 0.25, h - h * 0.15 - bt, -Math.atan2(rightGap * 0.5, h * 0.3)); }
      }
    }
    // peg heads along the sill and top plate (far detail)
    kit.details(() => {
      for (const x of studs) if (Math.abs(x) < w / 2 - 0.06) for (const y of [bt * 0.6, h - bt / 2]) kit.add("wood", cyl(0.007, 0.007, 0.01, 5), { pos: [x, y, bd], rot: [Math.PI / 2, 0, 0], color: mix(tc, 0x000000, 0.35), matrix: F });
    });
  }
  xs.forEach((x, i) => {
    const crooked = s.broken && i === 0 && s.shutterCol !== null;
    windowAt(kit, F, x, wy, { ...(crooked ? { ...s, shutterCol: null } : s), winH: wh });
    if (crooked) {
      // one shutter hangs askew, the other is missing
      const sw = ww * 0.52;
      kit.add("planks", box(sw, wh + 0.02, 0.016), { pos: [x - ww / 2 - 0.03 - sw / 2, wy - 0.03, 0.03], rot: [0.15, 0.3, 0.35], color: mix(s.shutterCol!, 0x6a6258, 0.5), matrix: F });
    }
    if (opt.flowers) flowerBox(kit, F, x, wy - wh / 2 - 0.05, ww + 0.06, opt.rnd);
  });
  for (const d of doors) doorway(kit, F, d, { w: 0.26, h: Math.min(0.5, h - 0.08), col: s.doorCol, frame: mix(s.timberCol, 0x4a3020, 0.5), ...opt.doorOpts });
  return xs;
}

/** flower box with a few blossoms (far detail) */
function flowerBox(kit: Kit, F: THREE.Matrix4, x: number, y: number, w: number, rnd: () => number) {
  partsFlowerBox(kit, F, x, y, w, rnd);
}

/** alternating corner stones up a storey (quoins / pilaster strips) */
function quoins(kit: Kit, w: number, d: number, cz: number, y0: number, y1: number, key: MatKey, col: number) {
  const n = Math.max(2, Math.round((y1 - y0) / 0.11));
  const hh = (y1 - y0) / n;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const big = i % 2 === 0;
      const a = big ? 0.15 : 0.1, b = big ? 0.1 : 0.15;
      kit.add(key, box(a, hh - 0.012, b, 0.008), {
        pos: [sx * (w / 2 - a / 2 + 0.012), y0 + hh * (i + 0.5), cz + sz * (d / 2 - b / 2 + 0.012)], color: mix(col, 0x8a8070, ((i * 37) % 5) * 0.03),
      });
    }
  }
}

/** a moulded band around the body (string course / eaves cornice) */
function band(kit: Kit, w: number, d: number, cz: number, y: number, hgt: number, out: number, key: MatKey, col: number) {
  kit.add(key, box(w + out * 2, hgt, d + out * 2, Math.min(0.012, hgt / 3)), { pos: [0, y, cz], color: col });
}

// ------------------------------------------------------------------ the house
export function buildHouse(c: HouseCtx, b: Building, W: number, D: number) {
  const { kit, snow } = c;
  const L: HouseLook = b.look ?? { tier: 1, condition: 0.85 };
  const r = rng(strSeed(b.id + b.name));
  const r2 = rng(strSeed(b.id + "|gebaeude"));     // [Gebäude] new decisions; keeps the old seed sequence intact
  const tier = L.tier;
  const level = THREE.MathUtils.clamp(b.stufe ?? tier + 1, 1, 4);
  const cond = THREE.MathUtils.clamp(L.condition ?? 0.85, 0, 1);
  const paint = L.paint ?? 0;
  const dirt = THREE.MathUtils.clamp((0.85 - cond) / 0.7, 0, 1);       // 0 clean … 1 grimy
  const moss = THREE.MathUtils.clamp((0.62 - cond) / 0.45, 0, 1);      // roof moss

  // ---- style from seed + wealth (draw order kept from the original so every house keeps its colours)
  let shape: Shape = wpick<Shape>(r, tier === 0 ? [["sattel", 5], ["schlepp", 3.5], ["krueppel", 1.5]]
    : tier === 1 ? [["sattel", 4.5], ["krueppel", 2.5], ["schlepp", 2], ["walm", 1]]
    : tier === 2 ? [["sattel", 3.5], ["krueppel", 3], ["walm", 2.5], ["schlepp", 1]]
    : [["walm", 4.5], ["krueppel", 3], ["sattel", 2.5]]);
  let roofKey: MatKey = tier === 0 ? "thatch" : tier === 3 && r() < 0.6 ? "slate" : "roof";
  const roofVar = r();
  if (roofKey === "roof" && tier === 2 && roofVar < 0.3) roofKey = "slate";
  const shingle = roofKey === "roof" && tier <= 2 && roofVar > 0.72;
  if (L.roof === "ziegel" && roofKey === "thatch") roofKey = "roof";
  if (L.roof === "schiefer") roofKey = "slate";
  let roofCol = roofKey === "thatch" ? pick(r, THATCH) : roofKey === "slate" ? pick(r, SLATE) : pick(r, TILE);
  if (shingle && L.roof !== "ziegel") { roofCol = SHINGLE[Math.floor(roofVar * 97) % SHINGLE.length]!; roofKey = "shingle"; }
  const timberYes = tier === 0 ? r() < 0.75 : tier === 1 ? r() < 0.6 : tier === 2 ? r() < 0.5 : r() < 0.45;
  const pattern: Pattern = !timberYes ? "none" : wpick<Pattern>(r, tier >= 2 ? [["kreuz", 3], ["mann", 2], ["dicht", 1.5]] : [["mann", 3], ["dicht", 2], ["kreuz", 1]]);
  let plaster = tier === 0 ? pick(r, LOAM) : !timberYes ? (r() < 0.8 ? pick(r, COLOR_PUTZ) : pick(r, PLASTER)) : r() < 0.65 ? pick(r, COLOR_PUTZ) : pick(r, PLASTER);
  let timberCol = tier >= 2 && r() < 0.35 ? pick(r, TIMBER_RICH) : pick(r, TIMBER);
  const stoneGround = tier === 3 ? r() < 0.75 : tier === 2 ? r() < 0.4 : tier === 1 ? r() < 0.15 : false;
  const floorsLook = L.floors ?? defaultFloors(b, L);
  let alongZ = shape === "schlepp" ? false : r() < 0.42;
  const jetty0 = floorsLook === 2 && timberYes && r() < 0.55 ? 0.05 : 0;
  const shutIdx = Math.floor(r() * SHUTTER.length), doorIdx = Math.floor(r() * DOOR.length);
  let shutterCol: number | null = tier === 0 && r() < 0.6 ? null : SHUTTER[(shutIdx + paint * 4) % SHUTTER.length]!;
  if (tier !== 0) r();
  let doorCol = DOOR[(doorIdx + paint * 3) % DOOR.length]!;
  let nFront = tier === 0 ? 2 : r() < 0.25 + tier * 0.15 ? 4 : 2;
  let nUp = tier === 0 ? 2 : 2 + (r() < 0.3 + tier * 0.15 ? 1 : 0);
  const nSide = tier === 0 ? (r() < 0.5 ? 1 : 0) : r() < 0.4 ? 2 : 1;
  const nBack = r() < 0.5 ? 1 : 2;
  const dormers0 = shape === "schlepp" || alongZ ? 0 : tier >= 2 ? (r() < 0.6 ? (r() < 0.4 ? 2 : 1) : 0) : tier === 1 && r() < 0.25 ? 1 : 0;
  const chimneyPos = wpick(r, [["left", 3], ["right", 3], ["mid", 2], ["two", tier >= 2 ? 2 : 0.3]] as [string, number][]);
  const fenceKind = wpick(r, [["staketen", 3], ["flecht", tier <= 1 ? 2.5 : 0.5], ["stein", tier >= 2 ? 2.5 : 0.3], ["none", 1.5]] as [string, number][]);
  const preferSide = r() < 0.5 ? -1 : 1;
  const seedPlot: string[] = [];
  if (r() < 0.5) seedPlot.push("bank");
  if (r() < 0.45) seedPlot.push("fass");
  if (r() < (tier === 0 ? 0.5 : 0.3)) seedPlot.push("garten");
  if (r() < 0.25) seedPlot.push("obstbaum");

  // ---- [Gebäude] the building type follows the housing tier
  const floors = level === 1 ? 1 : level === 2 ? floorsLook : level === 3 ? 2 : 3;
  if (level === 1) {
    if (shape === "walm") shape = "sattel";
    if (!L.roof) { roofKey = r2() < 0.3 ? "shingle" : "thatch"; roofCol = roofKey === "thatch" ? pick(r2, THATCH) : pick(r2, SHINGLE); }
    shutterCol = shutterCol ?? 0x6b5038;
    nFront = Math.min(nFront, 2); nUp = 2;
  } else if (level >= 3 && roofKey === "thatch") { roofKey = "roof"; roofCol = pick(r2, TILE); }
  if (level === 4) { if (shape === "schlepp") shape = "walm"; nFront = 3; nUp = Math.max(3, nUp); }
  const hutWalls = level === 1;
  // wall materials per storey
  const brickInfill = level === 2 && timberYes && r2() < 0.22;
  const groundKind: "loam" | "plaster" | "stone" | "ashlar" | "brick" = hutWalls ? "loam"
    : level === 2 ? (stoneGround ? "stone" : "plaster")
    : level === 3 ? wpick(r2, [["ashlar", 5], ["brick", 2.5], ["plaster", 2], ["stone", stoneGround ? 1.5 : 0]])
    : wpick(r2, [["ashlar", 6], ["brick", 4]]);
  const upperTimber = level === 2 ? timberYes : level === 3 ? timberYes && r2() < 0.45 : false;
  const upperBrick = level === 4 && r2() < 0.35;
  const stucco = pick(r2, STUCCO), sand = pick(r2, SANDSTONE), brickCol = pick(r2, BRICK);
  const erker = (level === 2 && floors === 2 && timberYes && r2() < 0.45) || (level === 3 && r2() < 0.35);
  const balcony = level === 4 || (level === 3 && !erker && r2() < 0.3);
  const gutters = level >= 3 || (level === 2 && r2() < 0.35);
  const trimCol = level >= 3 ? mix(stucco, 0x7a6a58, 0.15) : mix(timberCol, 0x3a2a1c, 0.2);
  const jetty = floors >= 2 && upperTimber ? (jetty0 || (r2() < 0.4 ? 0.05 : 0)) : 0;
  if (erker) nUp = 2;

  // ---- condition: grime and moss
  plaster = mix(plaster, 0x857c6a, dirt * 0.55);
  timberCol = mix(timberCol, 0x2e261f, dirt * 0.4);
  roofCol = mix(roofCol, roofKey === "thatch" ? 0x6f6a48 : 0x56603a, moss * 0.5 + dirt * 0.2);
  if (shutterCol !== null) shutterCol = mix(shutterCol, 0x8a8478, dirt * 0.5);
  doorCol = mix(doorCol, 0x5a5048, dirt * 0.35);

  // ---- dimensions
  const shrink = level === 1 ? 0.56 : level === 4 ? 0.26 : level === 3 ? 0.32 : 0.38;
  const wallW = W - shrink - r() * (level === 4 ? 0.12 : 0.38);
  let wallD = D - (level >= 3 ? 0.42 : 0.48) - r() * 0.3 - (level === 1 ? 0.1 : 0);
  const cz0 = -0.05;
  const backExt = shape === "schlepp" ? Math.min(0.34, wallD * 0.25) : 0;
  if (backExt) wallD -= backExt;
  const cz = cz0 + backExt / 2;     // main body centre (lean-to behind it)
  const f1r = r(), f2r = r();
  const f1 = level === 1 ? 0.56 + f1r * 0.08 : level === 2 ? 0.6 + f1r * 0.14 : 0.7 + f1r * 0.06, f2 = level === 2 ? 0.5 + f2r * 0.1 : 0.6 + f2r * 0.04;
  const base = level >= 3 ? 0.14 : 0.1;
  const winW = level === 1 ? 0.13 : level === 4 ? 0.15 : 0.17, winH = level === 1 ? 0.16 : level === 2 ? 0.22 : 0.26;
  const st: Style = {
    timber: upperTimber, timberCol, frameCol: level >= 3 ? 0xf6efe0 : mix(0xf1e6cc, 0x9a9080, dirt * 0.5),
    shutterCol, flowerBoxes: false, litChance: 0.72, rnd: r, pattern, doorCol, broken: cond < 0.42,
    winW, winH, level,
    sill: level >= 3 ? "stone" : level === 1 ? "wood" : undefined,
    surround: level >= 3 && !upperTimber ? stucco : null, keystone: level >= 3 && !upperTimber,
    hut: hutWalls,
  };
  if (hutWalls) Object.assign(st, { timber: false, frameCol: mix(0x6b5038, 0x4a4038, dirt * 0.5), litChance: 0.6 });
  const flowers = !!L.flowers;
  const sideFree = (sx: number) => !annexSide.has(sx);

  // ---- annex placement (big ones go to the sides, preferred side first)
  const ann = L.annex ?? [];
  const big = ann.filter((a) => a === "schuppen" || a === "stall" || a === "anbau");
  const annexSide = new Map<number, string>();
  big.slice(0, 2).forEach((a, i) => annexSide.set(i === 0 ? preferSide : -preferSide, a));

  // ---- body: plinth + ground storey
  const plinthKey: MatKey = level >= 3 ? "ashlar" : "stone";
  const plinthCol = level >= 3 ? mix(sand, 0x8a8478, 0.2 + dirt * 0.3) : mix(0xb3a998, 0x7d776c, dirt * 0.5);
  kit.add(plinthKey, box(wallW + 0.1, base + 0.26, wallD + 0.1, 0.02), { pos: [0, (base + 0.26) / 2 - 0.26, cz], color: plinthCol });
  const gKey: MatKey = groundKind;
  const gCol = groundKind === "loam" ? mix(plaster, 0xa88a60, 0.2)
    : groundKind === "stone" ? mix(0xc8bfae, 0x8a8478, dirt * 0.4)
    : groundKind === "ashlar" ? mix(sand, 0x8a8478, dirt * 0.4)
    : groundKind === "brick" ? mix(brickCol, 0x5a4a40, dirt * 0.4)
    : brickInfill ? mix(brickCol, 0x5a4a40, dirt * 0.4) : plaster;
  kit.add(gKey === "plaster" && brickInfill ? "brick" : gKey, box(wallW, f1, wallD, 0.015), { pos: [0, base + f1 / 2, cz], color: gCol });
  const F = boxFaces(wallW, wallD, base, 0, cz);
  const gs: Style = {
    ...st, timber: groundKind === "plaster" && level === 2 ? st.timber || false : false,
    surround: level >= 3 ? (groundKind === "plaster" ? stucco : null) : null,
    sill: level >= 3 ? "stone" : st.sill,
  };
  if (level === 2 && groundKind === "plaster") gs.timber = timberYes;
  const oneFloor = floors === 1;
  const frontDoors = level === 4 ? [-wallW * 0.3, wallW * 0.3] : [0];
  const doorOpts: DoorOpts = level === 1 ? { w: 0.24, h: 0.44, frameKey: "wood", steps: 1 }
    : level === 2 ? { steps: 1, transom: r2() < 0.4 }
    : level === 3 ? { steps: 2, arch: groundKind !== "plaster" || r2() < 0.5, frameKey: groundKind === "brick" ? "brick" : "ashlar", frame: groundKind === "brick" ? mix(brickCol, 0x000000, 0.15) : mix(sand, 0xffffff, 0.2), canopy: r2() < 0.5, canopyKey: roofKey === "slate" ? "slate" : "roof", canopyCol: roofCol, lantern: true }
    : { steps: 2, transom: true, frameKey: "ashlar", frame: mix(sand, 0xffffff, 0.25), lantern: true };
  storey(kit, F.front, wallW, f1, gs, level === 4 ? 3 : nFront, { doors: frontDoors, doorOpts, flowers: flowers && (oneFloor || level >= 3), rnd: r });
  storey(kit, F.back, wallW, f1, { ...gs, broken: false }, backExt ? 0 : nBack, { rnd: r, doors: level === 4 && r2() < 0.5 ? [wallW * 0.25] : [], doorOpts: { steps: 1 } });
  if (sideFree(-1)) storey(kit, F.left, wallD, f1, { ...gs, broken: false }, nSide, { rnd: r });
  if (sideFree(1)) storey(kit, F.right, wallD, f1, { ...gs, broken: false }, nSide, { rnd: r });
  let eave = base + f1;
  let depth = wallD;
  const groundTop = eave;
  let bodyW = wallW;
  const bandCol = mix(sand, 0xfaf4e8, 0.3);
  if (level >= 3 && groundKind !== "plaster") quoins(kit, wallW, wallD, cz, base, groundTop - 0.02, "ashlar", mix(sand, 0xffffff, 0.15));
  // ---- upper storeys
  for (let k = 2; k <= floors; k++) {
    const fh = k === 2 ? f2 : f2 * 0.95;
    depth = wallD + jetty * 2;
    const w2 = wallW + jetty * 0.5;
    bodyW = w2;
    const upKey: MatKey = upperBrick ? "brick" : upperTimber && brickInfill ? "brick" : "plaster";
    const upCol = upKey === "brick" ? mix(brickCol, 0x5a4a40, dirt * 0.4) : plaster;
    kit.add(upKey, box(w2, fh, depth, 0.015), { pos: [0, eave + fh / 2, cz], color: upCol });
    if (jetty > 0 && k === 2) for (const side of [1, -1]) {
      const n = Math.round(wallW / 0.18);
      kit.details(() => {
        for (let i = 0; i <= n; i++) kit.add("timber", box(0.04, 0.04, jetty + 0.03, 0.005), { pos: [-wallW / 2 + (i / n) * wallW, eave - 0.01, cz + side * (wallD / 2 + jetty / 2)], color: timberCol });
      });
    }
    if (level >= 3) band(kit, w2, depth, cz, eave + 0.012, 0.04, 0.025, "ashlar", bandCol);   // string course
    else if (!upperTimber) band(kit, w2, depth, cz, eave + 0.01, 0.03, 0.012, "wood", timberCol);
    const Fk = boxFaces(w2, depth, eave, 0, cz);
    const us: Style = { ...st, broken: false };
    const onBalcony = balcony && k === 2;
    const nF = k === 2 ? nUp : Math.max(3, nUp);
    const xs = storey(kit, Fk.front, w2, fh, us, onBalcony && level === 3 ? 0 : nF, { flowers: flowers && !onBalcony, rnd: r, bigWin: onBalcony && level === 4, doors: onBalcony && level === 3 ? [0] : [], doorOpts: { steps: 0, transom: true, col: doorCol } });
    storey(kit, Fk.back, w2, fh, k === 2 ? st : { ...st, broken: false }, Math.max(nBack, k >= 3 ? 2 : 1), { rnd: r });
    storey(kit, Fk.left, depth, fh, us, nSide, { rnd: r });
    storey(kit, Fk.right, depth, fh, us, nSide, { rnd: r });
    if (level >= 3 && upKey !== "brick" || upperBrick) quoins(kit, w2, depth, cz, eave + 0.04, eave + fh, "ashlar", mix(sand, 0xffffff, 0.15));
    if (onBalcony) balconyAt(kit, Fk.front, level === 4 ? w2 * 0.86 : 0.5, level === 4 ? "iron" : "wood", level, xs, r2);
    if (erker && k === 2) oriel(kit, snow, Fk.front, fh, plaster, timberCol, st, roofKey, roofCol, r);
    eave += fh;
  }
  // knee wall under the roof + eaves cornice tucked under the overhang (Bürgerhaus / Stadthaus)
  const knee = level >= 3 ? 0.12 : 0;
  if (knee) {
    const kKey: MatKey = upperBrick ? "brick" : "plaster";
    kit.add(kKey, box(bodyW, knee - 0.02, depth), { pos: [0, eave + (knee - 0.02) / 2, cz], color: upperBrick ? mix(brickCol, 0x5a4a40, dirt * 0.4) : plaster });
  }

  // lean-to behind (Schleppdach)
  const backDrop = backExt ? Math.min(eave - 0.42, 0.3 + (floors >= 2 ? f2 : 0)) : 0;
  if (backExt) {
    const hb = eave - backDrop - base;
    kit.add(gKey === "plaster" && brickInfill ? "brick" : gKey, box(bodyW, hb, backExt + 0.02, 0.015), { pos: [0, base + hb / 2, cz - wallD / 2 - backExt / 2], color: gCol });
    const FB = boxFaces(bodyW, backExt, base, 0, cz - wallD / 2 - backExt / 2);
    storey(kit, FB.back, bodyW, Math.max(0.3, hb), { ...gs, broken: false }, 1, { rnd: r });
  }

  // ---- roof
  const span = alongZ ? bodyW : depth, len = alongZ ? depth : bodyW;
  const pitch = roofKey === "thatch" ? 1.12 + r() * 0.25 : shape === "walm" ? 0.95 + r() * 0.2 : 1.1 + r() * 0.35;
  const rise = (span / 2) * pitch * (shape === "schlepp" ? 0.85 : 1);
  const rframe = new THREE.Matrix4().makeRotationY(alongZ ? Math.PI / 2 : 0).setPosition(0, 0, cz);
  const thatch = roofKey === "thatch";
  const ro: RoofOpts = {
    key: roofKey, color: roofCol, L: len, S: span, eaveY: eave + knee, rise, shape,
    ov: thatch ? 0.12 : level >= 3 ? 0.14 : 0.12, gov: shape === "walm" ? 0.12 : thatch ? 0.1 : 0.1, th: thatch ? 0.13 : 0.07,
    backExt, backDrop, frame: rframe,
  };
  const { geo, roof } = roofGeo(ro);
  kit.add(roofKey, geo, { matrix: rframe, color: roofCol, keepUV: true });
  const sg = roofGeo(ro, 0.035).geo;
  snow.add("snow", sg, { matrix: rframe, scale: [0.985, 1, 0.97], color: 0xffffff });
  roofTrim(kit, ro, roof, { trimCol, gutter: gutters, thatch, level });
  if (knee) {
    // cornice: its outer top edge touches the underside of the overhang
    const out = 0.035, hgt = 0.05, tf = Math.tan(roof.slopeAng.front);
    const top = ro.eaveY - (ro.th ?? 0.07) - out * tf - 0.004;
    band(kit, bodyW, depth, cz, top - hgt / 2, hgt, out, "ashlar", bandCol);
  }
  // ridge cap
  const ridgeLen = shape === "walm" ? Math.max(0.08, len - span * 1.1) : shape === "krueppel" ? len + 0.2 - Math.min(0.64, span * 0.4) : len + 0.2;
  const capCol = mix(roofCol, 0x000000, 0.3);
  if (thatch) kit.add("thatch", cyl(0.09, 0.09, ridgeLen, 8), { pos: [0, roof.ridgeY - 0.005, roof.zr], rot: [0, 0, Math.PI / 2], scale: [1, 1, 0.8], color: mix(roofCol, 0x5a4a2a, 0.3), matrix: rframe });
  else if (roofKey === "slate") kit.add("metal", cyl(0.032, 0.032, ridgeLen, 6), { pos: [0, roof.ridgeY + 0.03, roof.zr], rot: [0, 0, Math.PI / 2], color: 0x4f555c, matrix: rframe });
  else {
    kit.add(roofKey, cyl(0.042, 0.042, ridgeLen, 8), { pos: [0, roof.ridgeY + 0.035, roof.zr], rot: [0, 0, Math.PI / 2], color: capCol, matrix: rframe });
    // individual ridge tile joints (far detail)
    kit.details(() => {
      const n = Math.max(2, Math.round(ridgeLen / 0.12));
      for (let i = 0; i <= n; i++) kit.add(roofKey, cyl(0.046, 0.046, 0.012, 8), { pos: [-ridgeLen / 2 + (i / n) * ridgeLen, roof.ridgeY + 0.035, roof.zr], rot: [0, 0, Math.PI / 2], color: mix(capCol, 0x000000, 0.2), matrix: rframe });
    });
  }
  // hut: crossed gable boards above the ridge ends ("Giebelpferde")
  if (hutWalls && shape !== "walm") for (const sx of [-1, 1]) {
    const x = sx * (len / 2 + 0.1);
    for (const s2 of [-1, 1]) kit.add("wood", box(0.025, 0.05, 0.34, 0.006), { pos: [x, roof.ridgeY + 0.02, roof.zr + s2 * 0.06], rot: [s2 * 0.75, 0, 0], color: mix(timberCol, 0x8a7050, 0.3), matrix: rframe });
  }
  // gable infill + timber
  if (roof.gablePoly) {
    for (const side of [1, -1]) {
      const gx = side * (len / 2);
      const gm = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -side), new THREE.Vector3(0, 1, 0), new THREE.Vector3(side, 0, 0))
        .setPosition(gx, 0, 0).premultiply(rframe);
      const sh = new THREE.Shape();
      roof.gablePoly.forEach(([z, y], i) => { const yy = y <= ro.eaveY + 1e-4 ? y - knee - 0.01 : y; if (i) sh.lineTo(-side * z, yy); else sh.moveTo(-side * z, yy); });
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: false, curveSegments: 1 });
      g.translate(0, 0, -0.035);
      const gableKey: MatKey = hutWalls ? "planks" : upperBrick ? "brick" : "plaster";
      kit.add(gableKey, g, { matrix: gm, color: hutWalls ? mix(timberCol, 0x8a7a60, 0.45) : upperBrick ? brickCol : plaster });
      // gable timber: base beam, edges, collar, king post
      const pts = roof.gablePoly.map(([z, y]) => [-side * z, y] as [number, number]);
      if (st.timber || (level === 2 && timberYes)) {
        const bt = 0.04, bd = 0.026;
        const beam = (p: [number, number], q: [number, number]) => {
          const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
          kit.add("timber", box(l, bt, bd, 0.005), { pos: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, bd / 2 - 0.006], rot: [0, 0, Math.atan2(q[1] - p[1], q[0] - p[0])], color: timberCol, matrix: gm });
        };
        for (let i = 0; i < pts.length; i++) beam(pts[i]!, pts[(i + 1) % pts.length]!);
        const top = Math.max(...pts.map((p) => p[1]));
        const yc = eave + (top - eave) * 0.42;
        const halfAt = (y: number) => { const w = (1 - (y - eave) / (roof.ridgeY - eave)) * (span / 2); return Math.max(0.02, w - 0.02); };
        beam([-halfAt(yc), yc], [halfAt(yc), yc]);
        if (shape !== "krueppel") beam([-side * roof.zr, eave], [-side * roof.zr, top - 0.04]);
        // braces between base and collar
        for (const s2 of [-1, 1]) beam([s2 * span * 0.12, eave + 0.02], [s2 * span * 0.28, yc - 0.02]);
      } else if (hutWalls) {
        // vertical boards on the hut gable
        kit.details(() => {
          const n = Math.round(span / 0.09);
          for (let i = 1; i < n; i++) { const x = -span / 2 + (i / n) * span; const yTop = roof.yAt(Math.abs(x) * (1)) - 0.04; if (yTop > eave + 0.05) kit.add("planks", box(0.012, yTop - eave, 0.01), { pos: [x, (eave + yTop) / 2, 0.008], color: mix(timberCol, 0x000000, 0.25), matrix: gm }); }
        });
      }
      const gw = level >= 3 ? 0.13 : 0.1, gh = level >= 3 ? 0.17 : 0.13;
      windowAt(kit, gm, -side * roof.zr * 0.5, eave + (roof.ridgeY - eave) * 0.3, { ...st, shutterCol: hutWalls ? st.shutterCol : null, winW: gw, winH: gh, litChance: 0.5, sill: level >= 3 ? "stone" : "none", surround: level >= 3 ? stucco : null, keystone: false });
      if (level === 4) windowAt(kit, gm, -side * roof.zr * 0.5 + 0.24 * (r2() < 0.5 ? 1 : -1), eave + (roof.ridgeY - eave) * 0.12, { ...st, winW: 0.12, winH: 0.15, litChance: 0.6, sill: "stone", surround: stucco, keystone: false });
    }
  }
  // moss & missing tiles
  if (moss > 0 && roofKey !== "thatch" || moss > 0.4) {
    const n = Math.round(1 + moss * 5);
    for (let i = 0; i < n; i++) {
      const front = i % 2 === 0;
      const t = 0.15 + r() * 0.55;
      const [ez, ey] = front ? roof.E.f : roof.E.b;
      const z = ez + (roof.zr - ez) * t, y = ey + (roof.ridgeY - ey) * t + 0.03;
      const ang = front ? roof.slopeAng.front : -roof.slopeAng.back;
      const x = (r() - 0.5) * (len * (shape === "walm" ? 0.4 : 0.8));
      kit.add("foliage", box(0.16 + r() * 0.12, 0.025, 0.1 + r() * 0.1, 0.01), { pos: [x, y, z], rot: [ang, 0, 0], color: 0x56703a, matrix: rframe });
    }
    if (cond < 0.38) {
      const t = 0.4, [ez, ey] = roof.E.f;
      kit.add("paint", box(0.14, 0.02, 0.12), { pos: [len * 0.2, ey + (roof.ridgeY - ey) * t + 0.012, ez + (roof.zr - ez) * t], rot: [roof.slopeAng.front, 0, 0.05], color: 0x1c1712, matrix: rframe });
    }
  }
  // dormers (front slope, roof frame +Z = building front when the ridge runs along X)
  const dormers = shape === "schlepp" || alongZ ? 0
    : level === 4 ? (shape === "walm" ? 2 : 3)
    : level === 3 ? Math.max(dormers0, r2() < 0.6 ? 1 : 0)
    : level === 2 ? Math.min(1, dormers0) : 0;
  for (let i = 0; i < dormers; i++) {
    const x = dormers === 1 ? (r() - 0.5) * 0.2 : (i - (dormers - 1) / 2) * Math.min(0.5, len * (dormers === 2 ? 0.44 : 0.3));
    const zf = depth / 2 - 0.1, yb = roof.yAt(zf);
    const dw = level >= 3 ? 0.3 : 0.28, dh = level >= 3 ? 0.27 : 0.24, dd = 0.46;
    const zc = zf - dd / 2;
    kit.add(level >= 3 ? "plaster" : "plaster", box(dw, dh + 0.06, dd, 0.01), { pos: [x, yb + dh / 2 - 0.02, zc], color: level >= 3 ? stucco : plaster, matrix: rframe });
    const DF = new THREE.Matrix4().makeTranslation(x, yb - 0.03, zf).premultiply(rframe);
    windowAt(kit, DF, 0, dh * 0.5, { ...st, winW: 0.13, winH: 0.15, shutterCol: null, sill: "none", surround: null });
    const dr = level >= 3 ? 0.13 : 0.12, a = Math.atan2(dr, dw / 2);
    for (const sd of [1, -1]) kit.add(roofKey === "thatch" ? "roof" : roofKey, box(dw / 2 / Math.cos(a) + 0.07, 0.035, dd + 0.08, 0.006), { pos: [x + sd * dw / 4, yb + dh + dr / 2 - 0.01, zc + 0.03], rot: [0, 0, -sd * a], color: roofCol, matrix: rframe });
    kit.add("plaster", gable(dw, dr, 0.02), { pos: [x, yb + dh - 0.01, zf], color: level >= 3 ? stucco : plaster, matrix: rframe });
    snow.add("snow", box(dw + 0.04, 0.03, dd), { pos: [x, yb + dh + dr * 0.75, zc], color: 0xffffff, matrix: rframe });
  }
  // chimneys
  const chimAt = (u: number) => {
    // u along the ridge (−0.5..0.5), slightly behind the ridge
    const lx = u * len * 0.8, lz = roof.zr - 0.12;
    const p = new THREE.Vector3(lx, 0, lz).applyMatrix4(rframe);
    const yRoof = roof.yAt(lz);
    const key: MatKey = level === 1 ? "stone" : level >= 3 ? (groundKind === "brick" || upperBrick ? "brick" : "ashlar") : tier >= 2 ? "stone" : "brick";
    const col = key === "brick" ? 0xa65a44 : key === "ashlar" ? mix(sand, 0x9a9080, 0.2) : 0xb0a898;
    c.chimneys.push(chimney(kit, snow, p.x, p.z, yRoof - 0.15, roof.ridgeY + (thatch ? 0.3 : 0.22), key, col));
  };
  if (level === 4) { chimAt(-0.35); chimAt(0.35); if (shape !== "walm") chimAt(0); }
  else if (chimneyPos === "left") chimAt(shape === "walm" ? -0.15 : -0.32);
  else if (chimneyPos === "right") chimAt(shape === "walm" ? 0.15 : 0.32);
  else if (chimneyPos === "mid") chimAt(0);
  else { chimAt(-0.3); chimAt(0.3); }

  // ---- annexes
  for (const [sx, a] of annexSide) annex(c, a, sx, wallW, wallD, cz, groundTop, roofKey, roofCol, plaster, timberCol, st, dirt, r);
  // woodpile against the back wall, bake oven in the back yard
  const backZ = cz - wallD / 2 - backExt;
  if (ann.includes("holz") || (level === 1 && sideFree(preferSide))) {
    if (ann.includes("holz")) woodpile(c, (r() - 0.5) * 0.4, backZ - 0.1);
    else woodpileSide(c, preferSide * (wallW / 2 + 0.1), cz);
  }
  const ovenX = -preferSide * (wallW / 2 - 0.15);
  if (ann.includes("backofen")) oven(c, ovenX, backZ - 0.38);

  // ---- plot (seed extras + what the family added)
  const plot = [...new Set([...seedPlot, ...(L.plot ?? [])])];
  const fz = cz + wallD / 2;
  const frontSpots: [number, number][] = level === 4 ? [[0, fz + 0.2]] : [[-(wallW / 2 - 0.2), fz + 0.2], [wallW / 2 - 0.2, fz + 0.2]];
  const backSpots: [number, number][] = [[preferSide * (wallW / 2 - 0.1), backZ - 0.4], [0, backZ - 0.42]];
  if (!ann.includes("backofen")) backSpots.push([ovenX, backZ - 0.4]);
  for (const p of plot) {
    switch (p) {
      case "bank": { const s = frontSpots.shift(); if (s) bench(kit, s[0], s[1], 0, 0.3); break; }
      case "fass": { const s = frontSpots.shift(); if (s) barrel(kit, s[0] + 0.05, s[1] - 0.05); break; }
      case "beet": { const s = frontSpots.shift(); if (s) bed(c, s[0], s[1], r); break; }
      case "garten": { const s = backSpots.shift(); if (s) garden(c, s[0], s[1], r); break; }
      case "obstbaum": { const s = backSpots.pop(); if (s) tree(c, s[0], s[1] - 0.05, r); break; }
      case "brunnen": { const s = backSpots.shift(); if (s) well(c, s[0], s[1]); break; }
    }
  }
  // [Gebäude] shrubs / flower strip along the front wall
  if (level >= 2 && r2() < 0.6) kit.details(() => {
    for (const sx of [-1, 1]) {
      if (level === 4 && Math.abs(sx * (wallW / 2 - 0.12) - frontDoors[sx > 0 ? 1 : 0]!) < 0.25) continue;
      const x = sx * (wallW / 2 - 0.1), z = fz + 0.07;
      kit.add("foliage", sphere(0.07, 6, 5), { pos: [x, 0.05, z], scale: [1.3, 0.9, 0.8], color: 0x4f7f36 });
      for (let i = 0; i < 3; i++) kit.add("paint", sphere(0.018, 5, 3), { pos: [x + (r2() - 0.5) * 0.12, 0.09 + r2() * 0.03, z + 0.03 + r2() * 0.03], color: pick(r2, FLOWERS) });
    }
  });
  // fence around the back yard (where no annex stands)
  if (fenceKind !== "none") {
    const zb = backZ - 0.72, xL = -(W / 2 - 0.02), xR = W / 2 - 0.02;
    const run = (x0: number, z0: number, x1: number, z1: number) => {
      const dy = c.gy((x0 + x1) / 2, (z0 + z1) / 2);
      if (fenceKind === "staketen") fence(kit, x0, z0, x1, z1, mix(level >= 3 ? 0xe8e0d0 : 0x9b7650, 0x6a645a, dirt * 0.6), dy);
      else if (fenceKind === "flecht") {
        const l = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(z1 - z0, x1 - x0);
        kit.details(() => {
          // woven wattle: three bands of alternating rods between stakes
          for (let k = 0; k < 3; k++) kit.add("wood", box(l, 0.045, 0.03, 0.012), { pos: [(x0 + x1) / 2, 0.04 + k * 0.05 + dy, (z0 + z1) / 2], rot: [0, -ang, 0], color: mix(k % 2 ? 0x8a6a42 : 0x7a5a38, 0x5a5448, dirt * 0.6) });
          const n = Math.max(2, Math.round(l / 0.2));
          for (let i = 0; i <= n; i++) kit.add("wood", cyl(0.012, 0.014, 0.24, 5), { pos: [x0 + (x1 - x0) * (i / n), 0.12 + dy, z0 + (z1 - z0) * (i / n)], color: 0x6e4a2e });
        });
      } else {
        const l = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(z1 - z0, x1 - x0);
        kit.add("stone", box(l, 0.13, 0.1, 0.03), { pos: [(x0 + x1) / 2, 0.045 + dy, (z0 + z1) / 2], rot: [0, -ang, 0], color: mix(0xaaa292, 0x7a776c, dirt * 0.5) });
        kit.add("stone", box(l + 0.01, 0.03, 0.11, 0.012), { pos: [(x0 + x1) / 2, 0.12 + dy, (z0 + z1) / 2], rot: [0, -ang, 0], color: mix(0xc0b8a8, 0x7a776c, dirt * 0.5) });
      }
    };
    run(xL, zb, xR, zb);
    if (sideFree(-1)) run(xL, backZ + 0.05, xL, zb);
    if (sideFree(1)) run(xR, backZ + 0.05, xR, zb);
  }

  // ---- Zunftzeichen, decorations, work in progress
  const sx = preferSide;
  if (L.sign) sign(c, F.front, L.sign, level === 4 ? 0 : -sx * 0.45, groundTop - base - 0.06);
  const deco = new Set((L.deco ?? []).map((d) => d.kind));
  const dx = frontDoors[0]!;
  if (deco.has("trauer")) {
    // black ribbons crossed over the door, black drapes over the front windows
    kit.add("cloth", box(0.4, 0.035, 0.012), { pos: [dx, 0.47, 0.05], rot: [0, 0, 0.5], color: 0x141414, matrix: F.front });
    kit.add("cloth", box(0.4, 0.035, 0.012), { pos: [dx, 0.47, 0.055], rot: [0, 0, -0.5], color: 0x141414, matrix: F.front });
    kit.add("cloth", box(0.07, 0.07, 0.03), { pos: [dx, 0.47, 0.06], rot: [0, 0, Math.PI / 4], color: 0x0c0c0c, matrix: F.front });
    for (const x of [-0.45, 0.45]) kit.add("cloth", box(0.22, 0.06, 0.012), { pos: [x, f1 * 0.56 + 0.17, 0.05], color: 0x141414, matrix: F.front });
  }
  if (deco.has("kranz") || deco.has("taufe")) {
    kit.add("foliage", new THREE.TorusGeometry(0.075, 0.025, 4, 10), { pos: [dx, 0.4, 0.06], color: 0x3f7a3a, matrix: F.front });
    const rib = deco.has("taufe") ? [0x7fa8e0, 0xf3f3f3] : [0xffffff, 0xd8434f];
    rib.forEach((col, i) => kit.add("cloth", box(0.02, 0.14, 0.01), { pos: [dx + (i - 0.5) * 0.04, 0.27, 0.07], rot: [0, 0, (i - 0.5) * 0.3], color: col, matrix: F.front }));
  }
  if (deco.has("girlande")) {
    const y = groundTop - base - 0.04, n = 11, w = wallW - 0.1;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = -w / 2 + t * w;
      const sag = Math.sin(t * Math.PI * 2) ** 2 * 0.07;
      kit.add("cloth", new THREE.ConeGeometry(0.035, 0.07, 3, 1), { pos: [x, y - sag - 0.04, 0.07], rot: [Math.PI, 0, 0], color: PENNANT[i % PENNANT.length]!, matrix: F.front });
    }
    kit.add("cloth", box(w, 0.008, 0.008), { pos: [0, y - 0.02, 0.07], color: 0x3a3a3a, matrix: F.front });
  }
  if (L.work) {
    // ladder against the front wall + bucket
    const lx = sx * (wallW / 2 - 0.22), h = Math.min(eave, 1.1);
    const lean = 0.25;
    for (const ddx of [-0.07, 0.07]) kit.add("wood", box(0.025, h, 0.025), { pos: [lx + ddx, h / 2, fz + lean / 2 + 0.02], rot: [-Math.atan2(lean, h), 0, 0], color: 0x9b7650 });
    for (let i = 1; i < 6; i++) { const t = i / 6; kit.add("wood", box(0.14, 0.018, 0.018), { pos: [lx, h * t, fz + lean * (1 - t) + 0.02], color: 0x8b6a48 }); }
    kit.add("metal", cyl(0.045, 0.035, 0.08, 6), { pos: [lx + sx * 0.18, 0.04, fz + 0.25], color: 0x7a7a72 });
  }
}

/** [Gebäude] oriel window (Erker) on the upper front storey, on a corbel, with its own little roof */
function oriel(kit: Kit, snow: Kit, F: THREE.Matrix4, fh: number, plaster: number, timberCol: number, st: Style, roofKey: MatKey, roofCol: number, r: () => number) {
  const ew = 0.44, ed = 0.14, eh = fh * 0.82, y0 = fh * 0.06;
  kit.add(st.timber ? "plaster" : "plaster", box(ew, eh, ed, 0.01), { pos: [0, y0 + eh / 2, ed / 2], color: plaster, matrix: F });
  // corbel: stepped timber brackets
  for (let i = 0; i < 3; i++) kit.add("timber", box(ew - i * 0.1, 0.035, ed - i * 0.035, 0.006), { pos: [0, y0 - 0.018 - i * 0.035, (ed - i * 0.035) / 2], color: timberCol, matrix: F });
  if (st.timber) {
    for (const x of [-ew / 2 + 0.02, ew / 2 - 0.02]) kit.add("timber", box(0.035, eh, 0.02, 0.005), { pos: [x, y0 + eh / 2, ed + 0.004], color: timberCol, matrix: F });
    kit.add("timber", box(ew, 0.035, 0.02), { pos: [0, y0 + 0.02, ed + 0.004], color: timberCol, matrix: F });
  }
  const FF = new THREE.Matrix4().makeTranslation(0, y0, ed).premultiply(F);
  windowAt(kit, FF, 0, eh * 0.55, { ...st, winW: 0.26, winH: eh * 0.5, shutterCol: null, sill: "wood", surround: null, rnd: r });
  for (const sx of [-1, 1]) {
    const SF = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -sx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(sx, 0, 0)).setPosition(sx * ew / 2, y0, ed / 2).premultiply(F);
    windowAt(kit, SF, 0, eh * 0.55, { ...st, winW: 0.07, winH: eh * 0.45, shutterCol: null, sill: "none", surround: null, cross: false, rnd: r });
  }
  // small sloped roof
  const rk: MatKey = roofKey === "thatch" ? "shingle" : roofKey;
  kit.add(rk, box(ew + 0.06, 0.03, ed + 0.08, 0.006), { pos: [0, y0 + eh + 0.035, ed / 2 + 0.02], rot: [0.5, 0, 0], color: roofCol, matrix: F });
  snow.add("snow", box(ew + 0.04, 0.02, ed + 0.06), { pos: [0, y0 + eh + 0.06, ed / 2 + 0.02], rot: [0.5, 0, 0], color: 0xffffff, matrix: F });
}

/** [Gebäude] balcony along the front of an upper storey (iron railing for the Stadthaus, wooden gallery otherwise) */
function balconyAt(kit: Kit, F: THREE.Matrix4, bw: number, kind: "iron" | "wood", level: number, _xs: number[], r: () => number) {
  const bd = 0.17, y = 0.02;
  kit.add(kind === "iron" ? "ashlar" : "wood", box(bw, 0.035, bd, 0.008), { pos: [0, y, bd / 2], color: kind === "iron" ? 0xd8cdb8 : 0x7a5638, matrix: F });
  // brackets
  const nb = Math.max(2, Math.round(bw / 0.35));
  for (let i = 0; i <= nb; i++) {
    const x = -bw / 2 + 0.04 + (i / nb) * (bw - 0.08);
    kit.add(kind === "iron" ? "metal" : "wood", box(0.025, 0.1, 0.02), { pos: [x, y - 0.06, bd * 0.4], rot: [0.75, 0, 0], color: kind === "iron" ? 0x2a2a2c : 0x5a3c26, matrix: F });
  }
  const railCol = kind === "iron" ? 0x26272a : 0x6a4a30;
  const rk: MatKey = kind === "iron" ? "metal" : "wood";
  kit.add(rk, box(bw, 0.018, 0.022), { pos: [0, y + 0.19, bd - 0.01], color: railCol, matrix: F });
  for (const sx of [-1, 1]) kit.add(rk, box(0.018, 0.018, bd), { pos: [sx * (bw / 2 - 0.01), y + 0.19, bd / 2], color: railCol, matrix: F });
  kit.details(() => {
    const n = Math.round(bw / 0.045);
    for (let i = 0; i <= n; i++) kit.add(rk, box(kind === "iron" ? 0.008 : 0.02, 0.17, kind === "iron" ? 0.008 : 0.012), { pos: [-bw / 2 + (i / n) * bw, y + 0.1, bd - 0.01], color: railCol, matrix: F });
    for (const sx of [-1, 1]) for (let i = 1; i < 4; i++) kit.add(rk, box(0.008, 0.17, 0.008), { pos: [sx * (bw / 2 - 0.01), y + 0.1, (i / 4) * bd], color: railCol, matrix: F });
    // potted plants on the balcony
    for (let i = 0; i < (level === 4 ? 3 : 1); i++) {
      const x = (r() - 0.5) * (bw - 0.15);
      kit.add("brick", cyl(0.03, 0.022, 0.05, 6), { pos: [x, y + 0.045, bd * 0.6], color: 0xb0603e, matrix: F });
      kit.add("foliage", sphere(0.045, 6, 4), { pos: [x, y + 0.09, bd * 0.6], color: 0x4f8a3a, matrix: F });
      kit.add("paint", sphere(0.015, 4, 3), { pos: [x + 0.02, y + 0.12, bd * 0.6 + 0.02], color: pick(r, FLOWERS), matrix: F });
    }
  });
}

function woodpileSide(c: HouseCtx, x: number, z: number) {
  const { kit } = c;
  const dy = c.gy(x, z);
  kit.details(() => {
    kit.add("wood", box(0.16, 0.3, 0.5, 0.01), { pos: [x, 0.15 + dy, z], color: 0x7a5a3a });
    for (let i = 0; i < 8; i++) {
      const row = Math.floor(i / 4), k = i % 4;
      kit.add("wood", cyl(0.035, 0.035, 0.02, 6), { pos: [x + Math.sign(x) * 0.08, 0.06 + row * 0.09 + dy, z - 0.18 + k * 0.12 + row * 0.05], rot: [0, 0, Math.PI / 2], color: 0xc9a06a });
    }
    kit.add("planks", box(0.22, 0.02, 0.58), { pos: [x, 0.33 + dy, z], rot: [0, 0, Math.sign(x) * 0.3], color: 0x6a5a48 });
  });
}

// ------------------------------------------------------------------ annexes & plot pieces
function annex(c: HouseCtx, kind: string, sx: number, wallW: number, wallD: number, cz: number, groundTop: number,
  roofKey: MatKey, roofCol: number, plaster: number, timberCol: number, st: Style, dirt: number, r: () => number) {
  const { kit, snow } = c;
  const aw = kind === "schuppen" ? 0.4 : 0.5;
  const ad = kind === "schuppen" ? 0.7 : kind === "stall" ? Math.min(1.05, wallD) : 0.85;
  const azc = kind === "schuppen" ? cz - wallD / 2 + ad / 2 + 0.02 : cz - (wallD - ad) / 2 + 0.02;
  const x0 = sx * wallW / 2, xc = sx * (wallW / 2 + aw / 2), xo = sx * (wallW / 2 + aw);
  const dy = Math.min(0, c.gy(xc, azc));
  // foundation reaching into the ground (sloped terrain)
  kit.add("stone", box(aw + 0.04, 0.3 - dy, ad + 0.04), { pos: [xc, (-0.2 + dy + 0.1) / 2, azc], color: 0xa8a090 });
  if (kind === "anbau") {
    const h = Math.min(groundTop - 0.1, 0.6);
    kit.add("plaster", box(aw, h, ad, 0.02), { pos: [xc, 0.1 + h / 2, azc], color: plaster });
    const FA = boxFaces(aw, ad, 0.1, xc, azc);
    storey(kit, FA.front, aw, h, { ...st, broken: false }, 1, { rnd: r });
    storey(kit, sx > 0 ? FA.right : FA.left, ad, h, { ...st, broken: false }, 1, { rnd: r });
    const ro: RoofOpts = { key: roofKey, color: roofCol, L: aw + 0.04, S: ad, eaveY: 0.1 + h, rise: ad / 2 * 1.0, shape: "sattel", ov: 0.08, gov: 0.06, th: 0.06, frame: new THREE.Matrix4() };
    // ridge perpendicular to the house wall: rotate so the roof ridge runs along X (outwards)
    const frame = new THREE.Matrix4().setPosition(xc + sx * 0.02, 0, azc);
    const { geo, roof } = roofGeo({ ...ro, frame });
    kit.add(roofKey, geo, { matrix: frame, color: roofCol, keepUV: true });
    snow.add("snow", roofGeo({ ...ro, frame }, 0.03).geo, { matrix: frame, color: 0xffffff });
    // outer gable
    const gm = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -sx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(sx, 0, 0)).setPosition(xo, 0, 0).premultiply(new THREE.Matrix4().makeTranslation(0, 0, azc));
    const sh = new THREE.Shape();
    roof.gablePoly!.forEach(([z, y], i) => (i ? sh.lineTo(-sx * z, y) : sh.moveTo(-sx * z, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false });
    g.translate(0, 0, -0.03);
    kit.add("plaster", g, { matrix: gm, color: plaster });
    if (st.timber) kit.add("timber", box(ad, 0.04, 0.02), { pos: [0, 0.1 + h + 0.02, 0.012], color: timberCol, matrix: gm });
    return;
  }
  // Schuppen / Stall: plank walls (stall: timber frame + plaster), lean-to roof
  const hIn = Math.min(groundTop - 0.04, kind === "stall" ? 0.62 : 0.52), hOut = kind === "stall" ? 0.42 : 0.36;
  const wallKey: MatKey = kind === "stall" ? "plaster" : "planks";
  const wallCol = kind === "stall" ? plaster : mix(0x8a6a48, 0x5e5850, dirt * 0.6);
  kit.add(wallKey, box(aw, hOut, ad), { pos: [xc, 0.1 + hOut / 2 - 0.05, azc], color: wallCol });
  // triangle above the low wall towards the house
  const wedge = new THREE.BufferGeometry();
  {
    const y0 = 0.05 + hOut, y1 = 0.1 + hIn;
    const zA = azc - ad / 2, zB = azc + ad / 2;
    const P = [
      [x0, y0, zA], [xo, y0, zA], [x0, y1, zA], // back
      [x0, y0, zB], [x0, y1, zB], [xo, y0, zB], // front
    ];
    const ix = [0, 2, 1, 3, 5, 4, 0, 1, 2, 3, 4, 5]; // both windings (cheap, avoids culling surprises)
    const p: number[] = [];
    for (const i of ix) p.push(...P[i]!);
    wedge.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    wedge.computeVertexNormals();
  }
  kit.add(wallKey, wedge, { color: wallCol });
  if (kind === "stall") {
    const FA = boxFaces(aw, ad, 0.05, xc, azc);
    kit.add("timber", box(aw, 0.04, 0.02), { pos: [0, hOut - 0.03, 0.01], color: timberCol, matrix: FA.front });
    kit.add("wood", box(0.22, 0.3, 0.02), { pos: [0, 0.16, 0.012], color: mix(0x6b4a2e, 0x4a4238, dirt * 0.5), matrix: FA.front });
    kit.add("wood", box(0.24, 0.02, 0.03), { pos: [0, 0.2, 0.02], color: 0x4a3020, matrix: FA.front });
    // hay hatch on the outer side
    kit.add("wood", box(0.16, 0.12, 0.02), { pos: [0, 0.3, 0.012], color: 0x7a5a38, matrix: sx > 0 ? FA.right : FA.left });
  } else {
    const FA = boxFaces(aw, ad, 0.05, xc, azc);
    kit.add("wood", box(0.18, 0.3, 0.02), { pos: [0, 0.15, 0.012], color: 0x5e4028, matrix: FA.front });
    kit.add("metal", box(0.12, 0.012, 0.012), { pos: [0, 0.22, 0.024], color: 0x333333, matrix: FA.front });
  }
  // lean-to roof slab
  const run = aw + 0.12, drop = hIn - hOut + 0.05;
  const a = Math.atan2(drop, run), l = Math.hypot(run, drop);
  const key: MatKey = roofKey === "thatch" ? "wood" : roofKey;
  const col = roofKey === "thatch" ? 0x7a6448 : roofCol;
  kit.add(key, box(l, 0.04, ad + 0.12), { pos: [x0 + sx * run / 2, 0.1 + hIn - drop / 2 + 0.03, azc], rot: [0, 0, -sx * a], color: col });
  snow.add("snow", box(l - 0.04, 0.03, ad + 0.08), { pos: [x0 + sx * run / 2, 0.1 + hIn - drop / 2 + 0.065, azc], rot: [0, 0, -sx * a], color: 0xffffff });
}

function woodpile(c: HouseCtx, x: number, z: number) {
  const { kit } = c;
  const dy = c.gy(x, z);
  kit.add("wood", box(0.62, 0.28, 0.16), { pos: [x, 0.14 + dy, z], color: 0x7a5a3a });
  for (let i = 0; i < 7; i++) {
    const row = i < 4 ? 0 : 1, k = row ? i - 4 : i;
    kit.add("wood", cyl(0.04, 0.04, 0.02, 6), { pos: [x - 0.21 + k * 0.14 + row * 0.07, 0.06 + row * 0.1 + dy, z - 0.08], rot: [Math.PI / 2, 0, 0], color: 0xc9a06a });
  }
  kit.add("wood", box(0.7, 0.025, 0.24), { pos: [x, 0.31 + dy, z - 0.01], rot: [-0.25, 0, 0], color: 0x6a4a30 });
}

function oven(c: HouseCtx, x: number, z: number) {
  const { kit, snow } = c;
  const dy = c.gy(x, z);
  kit.add("stone", box(0.36, 0.14, 0.34, 0.02), { pos: [x, 0.07 + dy, z], color: 0xa8a090 });
  kit.add("brick", lathe([[0.16, 0], [0.155, 0.06], [0.12, 0.13], [0.06, 0.17], [0, 0.18]], 8), { pos: [x, 0.14 + dy, z], color: 0xb5764a });
  snow.add("snow", lathe([[0.12, 0.1], [0.07, 0.16], [0, 0.19]], 8), { pos: [x, 0.145 + dy, z], color: 0xffffff });
  kit.add("glow", box(0.08, 0.06, 0.02), { pos: [x, 0.18 + dy, z + 0.155], color: 0x3a1a0a });
  kit.add("brick", box(0.05, 0.12, 0.05), { pos: [x, 0.36 + dy, z - 0.06], color: 0x9a5a3a });
  c.chimneys.push(new THREE.Vector3(x, 0.42 + dy, z - 0.06));
}

function garden(c: HouseCtx, x: number, z: number, r: () => number) {
  const { kit } = c;
  const dy = c.gy(x, z);
  kit.add("paint", box(0.62, 0.04, 0.42), { pos: [x, 0.01 + dy, z], color: 0x5a4030 });
  for (let i = 0; i < 3; i++) {
    const zz = z - 0.14 + i * 0.14;
    kit.add("foliage", box(0.54, 0.05 + r() * 0.03, 0.06, 0.01), { pos: [x, 0.05 + dy, zz], color: i === 1 ? 0x6a9a3a : 0x4f8a3a });
  }
  kit.add("paint", box(0.05, 0.05, 0.05), { pos: [x + 0.2, 0.07 + dy, z - 0.14], color: 0xe07a2a }); // a pumpkin
}

function bed(c: HouseCtx, x: number, z: number, r: () => number) {
  const { kit } = c;
  const dy = c.gy(x, z);
  kit.add("stone", box(0.32, 0.05, 0.14), { pos: [x, 0.02 + dy, z], color: 0xb3a998 });
  kit.add("foliage", box(0.28, 0.04, 0.1), { pos: [x, 0.06 + dy, z], color: 0x4f8a3a });
  for (let i = 0; i < 5; i++) kit.add("paint", box(0.03, 0.03, 0.03), { pos: [x - 0.12 + i * 0.06, 0.09 + dy, z + (r() - 0.5) * 0.05], rot: [0, r(), 0.6], color: pick(r, FLOWERS) });
}

function tree(c: HouseCtx, x: number, z: number, r: () => number) {
  const { kit, snow } = c;
  const dy = c.gy(x, z);
  kit.add("wood", cyl(0.025, 0.035, 0.36, 6), { pos: [x, 0.18 + dy, z], color: 0x5a4030 });
  kit.add("foliage", new THREE.IcosahedronGeometry(0.2, 0), { pos: [x, 0.46 + dy, z], scale: [1, 0.85, 1], rot: [r(), r(), 0], color: 0x5d8a3a });
  kit.add("foliage", new THREE.IcosahedronGeometry(0.13, 0), { pos: [x + 0.1, 0.56 + dy, z - 0.04], rot: [r(), 0, r()], color: 0x6a9a42 });
  for (let i = 0; i < 3; i++) kit.add("paint", box(0.035, 0.035, 0.035), { pos: [x + (r() - 0.5) * 0.3, 0.38 + r() * 0.15 + dy, z + 0.14 + r() * 0.04], color: 0xc8302a });
  snow.add("snow", new THREE.IcosahedronGeometry(0.15, 0), { pos: [x, 0.56 + dy, z], scale: [1, 0.4, 1], color: 0xffffff });
}

function well(c: HouseCtx, x: number, z: number) {
  const { kit, snow } = c;
  const dy = c.gy(x, z);
  kit.add("stone", cyl(0.13, 0.14, 0.18, 10, true), { pos: [x, 0.09 + dy, z], color: 0xa8a090 });
  kit.add("water", cyl(0.11, 0.11, 0.01, 8), { pos: [x, 0.12 + dy, z], color: 0x2a4a5a });
  for (const sx of [-1, 1]) kit.add("wood", box(0.025, 0.36, 0.025), { pos: [x + sx * 0.12, 0.26 + dy, z], color: 0x6e4a2e });
  kit.add("wood", cyl(0.015, 0.015, 0.26, 6), { pos: [x, 0.36 + dy, z], rot: [0, 0, Math.PI / 2], color: 0x5a3a24 });
  for (const sz of [-1, 1]) kit.add("roof", box(0.34, 0.025, 0.16), { pos: [x, 0.47 + dy, z + sz * 0.06], rot: [sz * 0.6, 0, 0], color: 0xa1442c });
  snow.add("snow", box(0.3, 0.02, 0.2), { pos: [x, 0.5 + dy, z], color: 0xffffff });
}

/** Zunftzeichen: iron bracket out of the front wall with a hanging symbol */
function sign(c: HouseCtx, F: THREE.Matrix4, kind: string, x: number, y: number) {
  const { kit } = c;
  const M = (geo: THREE.BufferGeometry, key: MatKey, col: number, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]) =>
    kit.add(key, geo, { pos, rot, color: col, matrix: F });
  const iron = 0x2a2a2a;
  M(box(0.018, 0.018, 0.3), "metal", iron, [x, y, 0.15]);
  M(box(0.012, 0.012, 0.2), "metal", iron, [x, y - 0.07, 0.08], [-0.75, 0, 0]);
  M(box(0.008, 0.05, 0.008), "metal", iron, [x, y - 0.03, 0.27]);
  const sy = y - 0.13, sz = 0.27;
  switch (kind) {
    case "schmied":
      M(new THREE.TorusGeometry(0.06, 0.016, 4, 10, Math.PI * 1.35), "metal", 0x55555a, [x, sy, sz], [0, Math.PI / 2, -Math.PI * 0.18 - Math.PI / 2]);
      break;
    case "baecker":
      for (const [dx, dyy] of [[-0.035, 0], [0.035, 0], [0, -0.04]] as [number, number][]) M(new THREE.TorusGeometry(0.035, 0.012, 4, 8), "paint", 0xb5763a, [x, sy + dyy, sz + dx], [0, Math.PI / 2, 0]);
      break;
    case "heiler":
      for (let i = 0; i < 4; i++) M(cyl(0.012, 0.02, 0.14, 5), "foliage", i % 2 ? 0x6a8a3a : 0x8aa04a, [x, sy, sz + (i - 1.5) * 0.02], [(i - 1.5) * 0.15, 0, 0]);
      M(box(0.03, 0.02, 0.07), "cloth", 0xc8302a, [x, sy + 0.04, sz]);
      break;
    case "weber":
      M(cyl(0.008, 0.008, 0.16, 5), "wood", 0x8b5e3a, [x, sy, sz]);
      M(cyl(0.035, 0.012, 0.07, 6), "cloth", 0xd8c8a0, [x, sy, sz]);
      M(box(0.01, 0.08, 0.1), "cloth", 0x2f5878, [x, sy - 0.02, sz + 0.07]);
      break;
    case "jaeger":
      M(box(0.02, 0.06, 0.08), "wood", 0x6e4a2e, [x, sy + 0.02, sz]);
      for (const s of [-1, 1]) {
        M(box(0.012, 0.13, 0.012), "paint", 0xd8c8a8, [x, sy + 0.08, sz + s * 0.04], [s * 0.5, 0, 0]);
        M(box(0.01, 0.06, 0.01), "paint", 0xd8c8a8, [x, sy + 0.08, sz + s * 0.075], [-s * 0.4, 0, 0]);
      }
      break;
    case "mueller":
      M(new THREE.TorusGeometry(0.055, 0.01, 4, 10), "wood", 0x8b5e3a, [x, sy, sz], [0, Math.PI / 2, 0]);
      for (let i = 0; i < 4; i++) M(box(0.01, 0.11, 0.018), "wood", 0x7a5232, [x, sy, sz], [i * Math.PI / 4, 0, 0]);
      break;
    case "haendler":
      M(box(0.01, 0.01, 0.16), "metal", 0xc9a543, [x, sy + 0.04, sz]);
      for (const s of [-1, 1]) {
        M(box(0.004, 0.06, 0.004), "metal", 0x888888, [x, sy + 0.01, sz + s * 0.07]);
        M(cyl(0.03, 0.02, 0.012, 8), "metal", 0xc9a543, [x, sy - 0.02, sz + s * 0.07]);
      }
      break;
    case "wirt":
      M(box(0.025, 0.12, 0.17, 0.008), "wood", 0x7b4a28, [x, sy, sz]);
      M(box(0.03, 0.05, 0.05), "paint", 0xe2a83a, [x, sy, sz]);
      break;
    case "holz":
      for (const s of [-1, 1]) {
        M(box(0.012, 0.16, 0.012), "wood", 0x8b5e3a, [x, sy, sz], [s * 0.6, 0, 0]);
        M(box(0.014, 0.04, 0.05), "metal", 0x6a6a6a, [x, sy + 0.06, sz + s * 0.05], [s * 0.6, 0, 0]);
      }
      break;
    case "gelehrt":
      M(box(0.02, 0.1, 0.07), "paint", 0x5a2a2a, [x, sy, sz - 0.035], [0.25, 0, 0]);
      M(box(0.02, 0.1, 0.07), "paint", 0x5a2a2a, [x, sy, sz + 0.035], [-0.25, 0, 0]);
      M(box(0.024, 0.09, 0.12), "paint", 0xf3ead8, [x, sy + 0.005, sz]);
      break;
    default:
      M(box(0.025, 0.1, 0.14, 0.008), "wood", 0x7b4a28, [x, sy, sz]);
  }
}
