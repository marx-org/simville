// Reusable building parts: walls with half-timbering, windows, doors, gable roofs, chimneys, gutters.
// All parts are built in a local building frame: origin = footprint centre on the ground, front = +Z.
// [Gebäude] windows with recessed glass, frames, sills, lintels, muntins and plank shutters; doorways with frames,
// steps, fanlights and canopies; roofs with per-slope UVs, barge boards, fascia and gutters. Small pieces go into the
// kit's far-detail mesh (hidden at a distance).
import * as THREE from "three";
import { Kit, box, cyl, gable, sphere, uvScale, type MatKey } from "./kit.ts";

export const UP = new THREE.Vector3(0, 1, 0);

/** A wall face frame: x along the wall, y up from `y0`, z out of the wall surface. */
export function faceFrame(cx: number, y0: number, cz: number, t: THREE.Vector3, n: THREE.Vector3): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(t, UP, n).setPosition(cx, y0, cz);
}

export interface Faces { front: THREE.Matrix4; back: THREE.Matrix4; left: THREE.Matrix4; right: THREE.Matrix4 }
/** Frames for the 4 faces of a w×d box at height y0, centred at (cx, cz). Face widths: front/back = w, sides = d. */
export function boxFaces(w: number, d: number, y0: number, cx = 0, cz = 0): Faces {
  return {
    front: faceFrame(cx, y0, cz + d / 2, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)),
    back: faceFrame(cx, y0, cz - d / 2, new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1)),
    right: faceFrame(cx + w / 2, y0, cz, new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)),
    left: faceFrame(cx - w / 2, y0, cz, new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)),
  };
}

export interface WallStyle {
  timber: boolean;
  timberCol: number;
  frameCol: number;      // window frame colour
  shutterCol: number | null;
  flowerBoxes: boolean;
  litChance: number;     // share of windows lit at night
  rnd: () => number;
  winW?: number;
  winH?: number;
  arched?: boolean;      // tall arched windows (church)
  // [Gebäude] optional finer details
  /** sill below the window: stone ledge, wooden board or none (default: wood on timber walls, else stone) */
  sill?: "stone" | "wood" | "none";
  /** painted / stone surround band around the window (Bürgerhaus), colour */
  surround?: number | null;
  surroundKey?: MatKey;
  /** keystone above the surround */
  keystone?: boolean;
  /** glazing bars (default true) */
  cross?: boolean;
  /** simple hut window: thick plank frame, no glazing bars, plank shutters */
  hut?: boolean;
  /** coloured lead glass (church) */
  stained?: boolean;
}

const FLOWER_COLS = [0xd8434f, 0xf2a7c3, 0xf5d04a, 0xe86f2c, 0xffffff, 0xa86fd8];

export function windowAt(kit: Kit, F: THREE.Matrix4, x: number, y: number, s: WallStyle) {
  const ww = s.winW ?? 0.17, wh = s.winH ?? 0.22;
  const lit = s.rnd() < s.litChance;
  const gk: MatKey = lit ? "glassLit" : "glassDark";
  const fb = s.hut ? 0.035 : 0.026, fc = s.frameCol;
  const fk: MatKey = s.hut ? "wood" : "paint";
  // glass sits a little behind the frame; dark reveal around it gives depth
  const sg = s.stained ? { stained: true, win: [1.1, 0.1] as [number, number] } : {};
  kit.add(gk, box(ww, wh, 0.01), { pos: [x, y, -0.004], matrix: F, ...sg });
  kit.add("paint", box(ww + 0.01, wh + 0.01, 0.006), { pos: [x, y, -0.012], color: 0x2a2620, matrix: F });
  if (s.arched) {
    const arch = new THREE.CylinderGeometry(ww / 2, ww / 2, 0.01, 12, 1, false, -Math.PI / 2, Math.PI);
    kit.add(gk, arch, { pos: [x, y + wh / 2, -0.004], rot: [Math.PI / 2, 0, 0], matrix: F, ...sg });
    const ring = new THREE.TorusGeometry(ww / 2 + 0.014, 0.02, 5, 12, Math.PI);
    kit.add("ashlar", ring, { pos: [x, y + wh / 2, 0.01], color: s.surround ?? 0xd9d2c2, matrix: F });
    if (s.stained) kit.details(() => {
      // lead came: vertical + two horizontal bars and a ring in the arch
      kit.add("metal", box(0.008, wh, 0.012), { pos: [x, y, 0.002], color: 0x2a2a2a, matrix: F });
      for (const t of [-0.25, 0.2]) kit.add("metal", box(ww, 0.008, 0.012), { pos: [x, y + wh * t, 0.002], color: 0x2a2a2a, matrix: F });
      kit.add("metal", new THREE.TorusGeometry(ww * 0.22, 0.005, 3, 10), { pos: [x, y + wh / 2 + ww * 0.08, 0.002], color: 0x2a2a2a, matrix: F });
    });
  }
  // frame
  const fr = (gw: number, gh: number, px: number, py: number) =>
    kit.add(fk, box(gw, gh, 0.032, 0.004), { pos: [px, py, 0.008], color: fc, matrix: F });
  fr(ww + fb * 2, fb, x, y - wh / 2 - fb / 2);
  if (!s.arched) fr(ww + fb * 2, fb, x, y + wh / 2 + fb / 2);
  fr(fb, wh, x - ww / 2 - fb / 2, y);
  fr(fb, wh, x + ww / 2 + fb / 2, y);
  // sill / lintel
  const sill = s.sill ?? (s.timber ? "wood" : "stone");
  if (sill !== "none") {
    kit.add(sill === "stone" ? "ashlar" : "wood", box(ww + fb * 2 + 0.05, 0.022, 0.055, 0.006), {
      pos: [x, y - wh / 2 - fb - 0.009, 0.022], color: sill === "stone" ? 0xd8d0c0 : 0x6e5038, matrix: F,
    });
  }
  if (s.surround != null && !s.arched) {
    const sk = s.surroundKey ?? "paint", sc = s.surround, bw = 0.03, o = fb + bw / 2;
    kit.add(sk, box(ww + (fb + bw) * 2, bw, 0.02), { pos: [x, y + wh / 2 + o, 0.006], color: sc, matrix: F });
    kit.add(sk, box(bw, wh + fb * 2, 0.02), { pos: [x - ww / 2 - o, y, 0.006], color: sc, matrix: F });
    kit.add(sk, box(bw, wh + fb * 2, 0.02), { pos: [x + ww / 2 + o, y, 0.006], color: sc, matrix: F });
    // cornice cap over the window
    kit.add(sk, box(ww + (fb + bw) * 2 + 0.04, 0.022, 0.04, 0.005), { pos: [x, y + wh / 2 + fb + bw + 0.012, 0.014], color: sc, matrix: F });
    if (s.keystone) kit.add(sk, box(0.04, 0.05, 0.03, 0.004), { pos: [x, y + wh / 2 + fb + bw * 0.4, 0.016], color: sc, matrix: F });
  } else if (!s.timber && !s.hut && !s.arched) {
    // plain wooden lintel over the opening
    kit.add("wood", box(ww + fb * 2 + 0.04, 0.03, 0.02), { pos: [x, y + wh / 2 + fb + 0.015, 0.004], color: 0x5a4030, matrix: F });
  }
  // glazing bars (far detail)
  if (s.cross ?? (!s.arched && !s.hut)) kit.details(() => {
    kit.add("paint", box(0.012, wh, 0.016), { pos: [x, y, 0.002], color: fc, matrix: F });
    kit.add("paint", box(ww, 0.012, 0.016), { pos: [x, y + wh * 0.14, 0.002], color: fc, matrix: F });
  });
  if (s.shutterCol !== null) {
    const sw = ww * 0.52 + 0.005;
    for (const side of [-1, 1]) {
      const sx = x + side * (ww / 2 + fb + sw / 2 + 0.006);
      kit.add("planks", box(sw, wh + fb, 0.016, 0.004), { pos: [sx, y, 0.012], color: s.shutterCol, matrix: F });
      kit.details(() => {
        // battens + a little heart/diamond cut-out
        for (const t of [-0.3, 0.3]) kit.add("planks", box(sw * 0.9, 0.018, 0.008), { pos: [sx, y + wh * t, 0.022], color: s.shutterCol!, matrix: F });
        kit.add("paint", box(0.018, 0.018, 0.004), { pos: [sx, y + wh * 0.05, 0.022], rot: [0, 0, Math.PI / 4], color: 0x1e1a16, matrix: F });
      });
    }
  }
}

export function flowerBox(kit: Kit, F: THREE.Matrix4, x: number, y: number, w: number, rnd: () => number) {
  kit.details(() => {
    kit.add("planks", box(w, 0.045, 0.06, 0.006), { pos: [x, y, 0.04], color: 0x7a4b2a, matrix: F });
    const n = Math.max(3, Math.round(w / 0.05));
    for (let i = 0; i < n; i++) {
      const fx = x - w / 2 + (i + 0.5) * (w / n);
      kit.add("foliage", sphere(0.024, 5, 4), { pos: [fx, y + 0.035 + rnd() * 0.012, 0.045], color: 0x4f8a3a, matrix: F });
      kit.add("paint", sphere(0.017, 5, 3), {
        pos: [fx + (rnd() - 0.5) * 0.02, y + 0.06, 0.05 + rnd() * 0.01],
        color: FLOWER_COLS[Math.floor(rnd() * FLOWER_COLS.length)]!, matrix: F,
      });
    }
  });
}

export interface DoorOpts {
  w?: number; h?: number; col?: number; frame?: number;
  /** frame material: timber posts (default), stone surround, brick */
  frameKey?: MatKey;
  arch?: boolean;            // round-arched opening with fanlight
  steps?: number;            // number of stone steps (default 1)
  canopy?: boolean;          // small roof over the door
  canopyKey?: MatKey; canopyCol?: number;
  transom?: boolean;         // glass pane above the door
  lantern?: boolean;
  double?: boolean;          // two leaves
}

/** Doorway with frame, panels, hardware and steps. */
export function doorway(kit: Kit, F: THREE.Matrix4, x: number, o: DoorOpts = {}) {
  const w = o.w ?? 0.26, h = o.h ?? 0.5, col = o.col ?? 0x6b3f22, frame = o.frame ?? 0x4a3020;
  const fk = o.frameKey ?? "timber";
  const leafH = o.transom || o.arch ? h * 0.82 : h;
  // dark recess + leaf
  kit.add("paint", box(w + 0.01, h, 0.008), { pos: [x, h / 2, -0.012], color: 0x1c1712, matrix: F });
  kit.add("planks", box(w, leafH, 0.03, 0.004), { pos: [x, leafH / 2, -0.004], color: col, matrix: F });
  kit.details(() => {
    // raised panels / planks + iron bands + knob
    if (o.double) kit.add("paint", box(0.008, leafH, 0.01), { pos: [x, leafH / 2, 0.012], color: 0x1c1712, matrix: F });
    const pw = o.double ? w / 2 - 0.035 : w - 0.06;
    for (const px of o.double ? [x - w / 4, x + w / 4] : [x]) {
      kit.add("planks", box(pw, leafH * 0.36, 0.008), { pos: [px, leafH * 0.7, 0.012], color: col, matrix: F });
      kit.add("planks", box(pw, leafH * 0.36, 0.008), { pos: [px, leafH * 0.27, 0.012], color: col, matrix: F });
    }
    kit.add("metal", sphere(0.013, 6, 4), { pos: [x + w * (o.double ? 0.08 : 0.32), leafH * 0.48, 0.022], color: 0xc9a54a, matrix: F });
    kit.add("metal", box(w * 0.4, 0.012, 0.01), { pos: [x - w * 0.25, leafH * 0.82, 0.016], color: 0x2e2e2e, matrix: F });
    kit.add("metal", box(w * 0.4, 0.012, 0.01), { pos: [x - w * 0.25, leafH * 0.18, 0.016], color: 0x2e2e2e, matrix: F });
  });
  if (o.transom && !o.arch) {
    kit.add("glassLit", box(w, h - leafH - 0.02, 0.01), { pos: [x, leafH + (h - leafH) / 2, -0.004], matrix: F });
    kit.add("paint", box(w, 0.02, 0.03), { pos: [x, leafH + 0.005, 0.004], color: frame, matrix: F });
  }
  if (o.arch) {
    const r = w / 2;
    kit.add("glassLit", new THREE.CylinderGeometry(r, r, 0.01, 12, 1, false, -Math.PI / 2, Math.PI), { pos: [x, h, -0.006], rot: [Math.PI / 2, 0, 0], matrix: F });
    kit.add("paint", box(w, 0.02, 0.03), { pos: [x, leafH + 0.005, 0.004], color: frame, matrix: F });
    kit.add("paint", box(w, h - leafH, 0.008), { pos: [x, (leafH + h) / 2, -0.014], color: 0x1c1712, matrix: F });
    kit.add(fk, new THREE.TorusGeometry(r + 0.025, 0.03, 5, 12, Math.PI), { pos: [x, h, 0.008], color: frame, matrix: F });
    kit.add(fk, box(0.045, 0.06, 0.04, 0.005), { pos: [x, h + r + 0.02, 0.014], color: frame, matrix: F }); // keystone
  }
  // frame
  kit.add(fk, box(0.045, h + 0.03, 0.045, 0.006), { pos: [x - w / 2 - 0.022, (h + 0.03) / 2, 0.01], color: frame, matrix: F });
  kit.add(fk, box(0.045, h + 0.03, 0.045, 0.006), { pos: [x + w / 2 + 0.022, (h + 0.03) / 2, 0.01], color: frame, matrix: F });
  if (!o.arch) kit.add(fk, box(w + 0.13, 0.055, 0.055, 0.008), { pos: [x, h + 0.04, 0.014], color: frame, matrix: F });
  // steps
  const n = o.steps ?? 1;
  for (let i = 0; i < n; i++) {
    const sw = w + 0.18 + (n - 1 - i) * 0.06, sd = 0.11 + (n - 1 - i) * 0.09;
    kit.add("ashlar", box(sw, 0.06, sd, 0.008), { pos: [x, -0.03 - i * 0.055, sd / 2 + 0.005], color: 0xc2b9a8, matrix: F });
  }
  if (o.canopy) {
    const cw = w + 0.24, cd = 0.2, top = h + (o.arch ? w / 2 + 0.1 : 0.12);
    kit.add(o.canopyKey ?? "roof", box(cw / 2 / Math.cos(0.45) + 0.02, 0.025, cd, 0.006), { pos: [x - cw / 4, top + 0.045, cd / 2], rot: [0, 0, 0.45], color: o.canopyCol ?? 0xa4503a, matrix: F });
    kit.add(o.canopyKey ?? "roof", box(cw / 2 / Math.cos(0.45) + 0.02, 0.025, cd, 0.006), { pos: [x + cw / 4, top + 0.045, cd / 2], rot: [0, 0, -0.45], color: o.canopyCol ?? 0xa4503a, matrix: F });
    for (const sx of [-1, 1]) kit.add("wood", box(0.022, 0.022, cd * 1.2, 0.004), { pos: [x + sx * cw * 0.4, top - 0.06, cd * 0.45], rot: [0.7, 0, 0], color: 0x5a3c26, matrix: F });
  }
  if (o.lantern) lantern(kit, F, x + w / 2 + 0.1, h * 0.85);
}

/** compatibility wrapper (old signature) */
export function door(kit: Kit, F: THREE.Matrix4, x: number, w = 0.26, h = 0.5, col = 0x6b3f22, frame = 0x4a3020) {
  doorway(kit, F, x, { w, h, col, frame });
}

/** Even window positions in the free spans of a wall (doors occupy ±0.2 around their x). */
export function layoutWindows(w: number, n: number, doors: number[], margin = 0.08): number[] {
  if (n <= 0 || w < 0.42) return [];
  const spans: [number, number][] = [];
  let a = -w / 2 + margin;
  for (const d of [...doors].sort((p, q) => p - q)) { spans.push([a, d - 0.2]); a = d + 0.2; }
  spans.push([a, w / 2 - margin]);
  const ok = spans.filter(([p, q]) => q - p >= 0.26);
  if (!ok.length) return [];
  const total = ok.reduce((s, [p, q]) => s + (q - p), 0);
  const cnt = ok.map(([p, q]) => Math.floor(n * (q - p) / total));
  let rest = n - cnt.reduce((s, c) => s + c, 0);
  const order = ok.map((sp, i) => [i, n * (sp[1] - sp[0]) / total - cnt[i]!] as [number, number]).sort((p, q) => q[1] - p[1]);
  for (const [i] of order) { if (rest <= 0) break; cnt[i]!++; rest--; }
  const xs: number[] = [];
  ok.forEach(([p, q], i) => {
    const c = Math.min(cnt[i]!, Math.floor((q - p) / 0.26));
    for (let k = 0; k < c; k++) xs.push(p + (k + 0.5) * ((q - p) / c));
  });
  return xs;
}

/**
 * One storey of one wall face: timber frame, windows, optional door.
 * F: face frame at the bottom of this storey. w: face width. h: storey height.
 */
export function wallStorey(kit: Kit, F: THREE.Matrix4, w: number, h: number, s: WallStyle, opt: { door?: boolean; flowers?: boolean; windows?: number } = {}) {
  const ww = s.winW ?? 0.17;
  let n = opt.windows ?? Math.max(1, Math.round(w / 0.48));
  if (w < 0.45) n = 0;
  const xs = layoutWindows(w, n + (opt.door && n > 1 ? 0 : 0), opt.door ? [0] : []);
  const wy = h * 0.56;
  const bt = 0.045, bd = 0.026, tc = s.timberCol;
  if (s.timber) {
    const T = (gw: number, gh: number, x: number, y: number, rz = 0) =>
      kit.add("timber", box(gw, gh, bd, 0.006), { pos: [x, y, bd / 2 - 0.006], rot: [0, 0, rz], color: tc, matrix: F });
    T(bt, h, -w / 2 + bt / 2, h / 2);
    T(bt, h, w / 2 - bt / 2, h / 2);
    T(w, bt, 0, bt / 2);
    T(w, bt, 0, h - bt / 2);
    const studs: number[] = [];
    for (const x of xs) { studs.push(x - ww / 2 - 0.075, x + ww / 2 + 0.075); }
    if (opt.door) studs.push(-0.2, 0.2);
    for (const x of studs) if (Math.abs(x) < w / 2 - 0.06) T(bt * 0.85, h, x, h / 2);
    for (const x of xs) T(ww + 0.15, bt * 0.8, x, wy - (s.winH ?? 0.22) / 2 - 0.05);
    const inner = [...studs.filter((x) => Math.abs(x) < w / 2 - 0.06)].sort((a, b) => a - b);
    const leftGap = (inner[0] ?? w / 2) - (-w / 2 + bt);
    const rightGap = (w / 2 - bt) - (inner[inner.length - 1] ?? -w / 2);
    if (leftGap > 0.12) {
      const x0 = -w / 2 + bt, x1 = x0 + leftGap, L = Math.hypot(leftGap, h - bt * 2);
      T(bt * 0.8, L, (x0 + x1) / 2, h / 2, -Math.atan2(leftGap, h - bt * 2));
    }
    if (rightGap > 0.12) {
      const x1 = w / 2 - bt, x0 = x1 - rightGap, L = Math.hypot(rightGap, h - bt * 2);
      T(bt * 0.8, L, (x0 + x1) / 2, h / 2, Math.atan2(rightGap, h - bt * 2));
    }
  }
  for (const x of xs) {
    windowAt(kit, F, x, wy, s);
    if (opt.flowers && s.flowerBoxes) flowerBox(kit, F, x, wy - (s.winH ?? 0.22) / 2 - 0.05, ww + 0.06, s.rnd);
  }
  if (opt.door) doorway(kit, F, 0, { steps: 1 });
}

/** UVs for a slab whose local +Z runs down the slope: u along X, v up the slope (rows of tiles hang down). */
function slabUV(geo: THREE.BufferGeometry, scale: number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute("position"), nor = g.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(nor.getY(i)), nx = Math.abs(nor.getX(i));
    uv[i * 2] = (nx > ny ? pos.getY(i) : pos.getX(i)) * scale;
    uv[i * 2 + 1] = -pos.getZ(i) * scale;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

export interface RoofSpec {
  key: MatKey;          // roof | slate | thatch | shingle
  color: number;
  length: number;       // along ridge (without overhang)
  span: number;         // across ridge (wall to wall)
  eaveY: number;        // height of the wall top
  pitch: number;        // rise / half-span
  overhang?: number;    // eaves
  gableOverhang?: number;
  thick?: number;
  alongZ?: boolean;     // ridge runs along Z (gables face front/back)
  cx?: number; cz?: number;
  gableKey?: MatKey;    // material of the gable triangles
  gableColor?: number;
  gableTimber?: { col: number; frame: number; rnd: () => number; litChance: number } | null;
  hip?: boolean;        // hipped roof (no gables)
  /** [Gebäude] barge boards along the gable edges + fascia (default true) */
  trim?: number | null;
  gutter?: boolean;
}

export interface RoofInfo { ridgeY: number; frame: THREE.Matrix4; rise: number; halfSpan: number }

/** Gable roof with overhang, ridge cap, gable walls; snow layer goes into `snow` kit. */
export function gableRoof(kit: Kit, snow: Kit, r: RoofSpec): RoofInfo {
  const thatch = r.key === "thatch";
  const ov = r.overhang ?? 0.12, gov = r.gableOverhang ?? 0.1, th = r.thick ?? (thatch ? 0.1 : 0.06);
  const half = r.span / 2, rise = half * r.pitch;
  const a = Math.atan2(rise, half);
  const L = (half + ov) / Math.cos(a);
  const len = r.length + gov * 2;
  const frame = new THREE.Matrix4().makeRotationY(r.alongZ ? Math.PI / 2 : 0).setPosition(r.cx ?? 0, 0, r.cz ?? 0);
  const ridgeY = r.eaveY + rise;
  const sc = uvScale(r.key);
  for (const side of [1, -1]) {
    const d = new THREE.Vector3(0, -Math.sin(a), side * Math.cos(a));
    const nrm = new THREE.Vector3(0, Math.cos(a), side * Math.sin(a));
    const c = new THREE.Vector3(0, ridgeY, 0).addScaledVector(d, L / 2).addScaledVector(nrm, th / 2);
    // local +Z = down the slope for both sides (rotate the back slab half a turn around Y)
    const geo = slabUV(box(len, th, L, thatch ? 0.03 : 0.008), sc);
    const rot = side > 0 ? new THREE.Euler(a, 0, 0) : new THREE.Euler(a, Math.PI, 0, "YXZ");
    const mm = new THREE.Matrix4().makeRotationFromEuler(rot).setPosition(c).premultiply(frame);
    kit.add(r.key, geo, { keepUV: true, color: r.color, matrix: mm });
    const cs = c.clone().addScaledVector(nrm, th / 2 + 0.018).addScaledVector(d, 0.02);
    snow.add("snow", box(len - 0.04, 0.035, L - 0.06, 0.015), { pos: [cs.x, cs.y, cs.z], rot: [side * a, 0, 0], color: 0xffffff, matrix: frame });
    const eave = new THREE.Vector3(0, ridgeY, 0).addScaledVector(d, L);
    if (thatch) {
      // rolled, rounded thatch eave
      kit.add("thatch", cyl(th * 0.62, th * 0.62, len + 0.02, 8), { pos: [0, eave.y + th * 0.2, eave.z], rot: [0, 0, Math.PI / 2], color: r.color, matrix: frame });
    } else if (r.trim !== null) {
      // fascia board under the eave
      kit.add("wood", box(len, 0.045, 0.018), { pos: [0, eave.y - 0.01, eave.z + side * 0.004], color: r.trim ?? 0x5a3c26, matrix: frame });
      if (r.gutter) gutter(kit, frame, len, eave.y - 0.03, eave.z + side * 0.03, side, r.length / 2 - 0.04, 0x8a8f94, side * half);
    }
  }
  // ridge cap
  const capCol = new THREE.Color(r.color).multiplyScalar(thatch ? 0.8 : 0.7).getHex();
  if (thatch) kit.add("thatch", cyl(0.08, 0.08, len + 0.04, 8), { pos: [0, ridgeY + th * 0.6, 0], rot: [0, 0, Math.PI / 2], scale: [1, 1, 0.75], color: capCol, matrix: frame });
  else kit.add(r.key === "slate" ? "metal" : r.key, cyl(0.04, 0.04, len + 0.02, 8), { pos: [0, ridgeY + th * 0.85, 0], rot: [0, 0, Math.PI / 2], color: r.key === "slate" ? 0x4a4e54 : capCol, matrix: frame });
  snow.add("snow", cyl(0.05, 0.05, len, 8), { pos: [0, ridgeY + th * 0.75 + 0.02, 0], rot: [0, 0, Math.PI / 2], color: 0xffffff, matrix: frame });
  // gables (triangles at both ridge ends)
  for (const side of [1, -1]) {
    const gx = side * (r.length / 2 - 0.0);
    const gmat = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, 0, -side), UP, new THREE.Vector3(side, 0, 0),
    ).setPosition(gx, r.eaveY, 0).premultiply(frame);
    kit.add(r.gableKey ?? "plaster", gable(r.span, rise * 0.98, 0.06), { pos: [0, 0, -0.03], color: r.gableColor ?? 0xf3ead8, matrix: gmat });
    // barge boards along the rakes
    if (!thatch && r.trim !== null) {
      const bm = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -side), UP, new THREE.Vector3(side, 0, 0))
        .setPosition(side * (r.length / 2 + gov - 0.005), 0, 0).premultiply(frame);
      for (const s2 of [-1, 1]) {
        const ex = s2 * (half + ov), ey = r.eaveY - ov * Math.tan(a);
        const l = Math.hypot(ex, ridgeY - ey);
        kit.add("wood", box(l + 0.04, 0.05, 0.02), { pos: [ex / 2, (ey + ridgeY) / 2 + 0.005, 0], rot: [0, 0, Math.atan2(ridgeY - ey, -ex)], color: r.trim ?? 0x5a3c26, matrix: bm });
      }
    }
    // timber on the gable
    const gt = r.gableTimber;
    if (gt) {
      const bt = 0.04, bd = 0.026;
      const T = (gw: number, gh: number, x: number, y: number, rz = 0) =>
        kit.add("timber", box(gw, gh, bd, 0.005), { pos: [x, y, bd / 2 - 0.006], rot: [0, 0, rz], color: gt.col, matrix: gmat });
      T(r.span, bt, 0, bt / 2);
      const collarY = rise * 0.42, collarW = r.span * (1 - 0.42) - 0.02;
      T(collarW, bt, 0, collarY);
      T(bt, rise * 0.96, 0, rise * 0.48);
      const edge = Math.hypot(half, rise);
      T(edge, bt, -half / 2, rise / 2, a);
      T(edge, bt, half / 2, rise / 2, -a);
      for (const sx of [-1, 1]) {
        const bx = sx * r.span * 0.25;
        T(bt * 0.8, Math.hypot(r.span * 0.12, collarY), bx, collarY / 2, sx * Math.atan2(r.span * 0.12, collarY));
      }
      windowAt(kit, gmat, 0, collarY + (rise - collarY) * 0.32, {
        timber: false, timberCol: gt.col, frameCol: gt.frame, shutterCol: null, flowerBoxes: false,
        litChance: gt.litChance, rnd: gt.rnd, winW: 0.1, winH: 0.13, sill: "none", cross: false,
      });
    }
  }
  return { ridgeY, frame, rise, halfSpan: half };
}

/** Half-round gutter along an eave (frame: x along the eave) + a downpipe at one end. */
export function gutter(kit: Kit, frame: THREE.Matrix4, len: number, y: number, z: number, side: number, pipeX: number, col = 0x8a8f94, wallZ = z - side * 0.1) {
  kit.details(() => {
    kit.add("metal", new THREE.CylinderGeometry(0.028, 0.028, len, 6, 1, true, Math.PI / 2, Math.PI), { pos: [0, y, z], rot: [0, 0, Math.PI / 2], color: col, matrix: frame });
    // downpipe: short drop, swan-neck back to the wall, down the wall corner, shoe at the bottom
    const wz = wallZ + side * 0.025, dz = z - wz, yb = y - 0.06 - Math.abs(dz);
    kit.add("metal", cyl(0.014, 0.014, 0.05, 6), { pos: [pipeX, y - 0.03, z], color: col, matrix: frame });
    kit.add("metal", cyl(0.014, 0.014, Math.hypot(dz, dz) + 0.01, 6), { pos: [pipeX, y - 0.055 - Math.abs(dz) / 2, (z + wz) / 2], rot: [side * Math.PI / 4, 0, 0], color: col, matrix: frame });
    kit.add("metal", cyl(0.014, 0.014, yb - 0.06, 6), { pos: [pipeX, (yb + 0.06) / 2, wz], color: col, matrix: frame });
    kit.add("metal", cyl(0.016, 0.016, 0.07, 6), { pos: [pipeX, 0.05, wz + side * 0.02], rot: [0.7 * side, 0, 0], color: col, matrix: frame });
  });
}

/** Chimney rising through a roof; returns its top (local building frame). */
export function chimney(kit: Kit, snow: Kit, x: number, z: number, fromY: number, toY: number, key: MatKey = "brick", col = 0xa65a44): THREE.Vector3 {
  const h = toY - fromY;
  kit.add(key, box(0.15, h, 0.15, 0.006), { pos: [x, fromY + h / 2, z], color: col });
  // corbelled cap + flue pot
  kit.add(key, box(0.19, 0.04, 0.19, 0.006), { pos: [x, toY - 0.05, z], color: col });
  kit.add("ashlar", box(0.2, 0.03, 0.2, 0.008), { pos: [x, toY + 0.012, z], color: 0x9a9286 });
  kit.add("brick", cyl(0.035, 0.042, 0.06, 8), { pos: [x, toY + 0.055, z], color: 0xa0583c });
  snow.add("snow", box(0.17, 0.02, 0.17, 0.008), { pos: [x, toY + 0.04, z], color: 0xffffff });
  return new THREE.Vector3(x, toY + 0.09, z);
}

/** Simple wooden barrel. */
export function barrel(kit: Kit, x: number, z: number, y = 0, s = 1) {
  kit.details(() => {
    kit.add("planks", new THREE.LatheGeometry([
      new THREE.Vector2(0.0, 0), new THREE.Vector2(0.06 * s, 0), new THREE.Vector2(0.072 * s, 0.07 * s),
      new THREE.Vector2(0.06 * s, 0.14 * s), new THREE.Vector2(0.0, 0.14 * s),
    ], 10), { pos: [x, y, z], color: 0x8a5a33 });
    kit.add("metal", cyl(0.068 * s, 0.068 * s, 0.012, 10, true), { pos: [x, y + 0.035 * s, z], color: 0x3c3c3c });
    kit.add("metal", cyl(0.068 * s, 0.068 * s, 0.012, 10, true), { pos: [x, y + 0.105 * s, z], color: 0x3c3c3c });
  });
}

export function bench(kit: Kit, x: number, z: number, rotY = 0, len = 0.4) {
  const m = new THREE.Matrix4().makeRotationY(rotY).setPosition(x, 0, z);
  kit.details(() => {
    kit.add("wood", box(len, 0.025, 0.09, 0.006), { pos: [0, 0.12, 0], color: 0x8b5e3a, matrix: m });
    kit.add("wood", box(0.025, 0.12, 0.08), { pos: [-len / 2 + 0.04, 0.06, 0], color: 0x6e4a2e, matrix: m });
    kit.add("wood", box(0.025, 0.12, 0.08), { pos: [len / 2 - 0.04, 0.06, 0], color: 0x6e4a2e, matrix: m });
  });
}

export function fence(kit: Kit, x0: number, z0: number, x1: number, z1: number, col = 0x9b7650, y = 0) {
  const L = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.round(L / 0.09));
  const ang = Math.atan2(z1 - z0, x1 - x0);
  kit.details(() => {
    // pickets with pointed tops
    for (let i = 0; i <= n; i++) {
      const t = i / n, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
      const post = i % 4 === 0;
      const h = post ? 0.22 : 0.18;
      kit.add("wood", box(post ? 0.03 : 0.022, h, post ? 0.03 : 0.012), { pos: [px, y + h / 2, pz], rot: [0, -ang, 0], color: col });
      if (!post) kit.add("wood", new THREE.ConeGeometry(0.014, 0.03, 4), { pos: [px, y + h + 0.012, pz], rot: [0, -ang + Math.PI / 4, 0], color: col });
    }
    for (const yy of [0.06, 0.14]) {
      kit.add("wood", box(L, 0.02, 0.014), { pos: [(x0 + x1) / 2, y + yy, (z0 + z1) / 2], rot: [0, -ang, 0], color: new THREE.Color(col).multiplyScalar(0.8).getHex() });
    }
  });
}

export function crate(kit: Kit, x: number, y: number, z: number, s = 0.12, rot = 0) {
  kit.add("planks", box(s, s * 0.7, s, 0.006), { pos: [x, y + s * 0.35, z], rot: [0, rot, 0], color: 0xa07448 });
}

export function lantern(kit: Kit, F: THREE.Matrix4, x: number, y: number) {
  kit.add("metal", box(0.012, 0.012, 0.09), { pos: [x, y + 0.06, 0.045], color: 0x2e2e2e, matrix: F });
  kit.add("metal", cyl(0.006, 0.03, 0.03, 6), { pos: [x, y + 0.058, 0.09], color: 0x2e2e2e, matrix: F });
  kit.add("glassLit", cyl(0.022, 0.022, 0.06, 6), { pos: [x, y + 0.015, 0.09], matrix: F, win: [1.6, 0.12] });
  kit.add("metal", cyl(0.026, 0.02, 0.012, 6), { pos: [x, y - 0.02, 0.09], color: 0x2e2e2e, matrix: F });
}
