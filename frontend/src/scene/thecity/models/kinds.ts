// One builder per BuildingKind. Everything in the local building frame:
// origin = footprint centre on the ground, front (door side) = +Z, footprint W (x) × D (z).
import * as THREE from "three";
import type { BuildingKind } from "../protocol.ts";
import type { ModelCtx } from "../api.ts";
import { Kit, box, cyl, gable, lathe, material, sphere, type MatKey } from "./kit.ts";
import {
  barrel, bench, boxFaces, chimney, crate, door, doorway, fence, flowerBox, gableRoof, lantern, wallStorey, windowAt,
  type WallStyle,
} from "./parts.ts";

export interface BCtx {
  kit: Kit;
  snow: Kit;
  rnd: () => number;
  ctx: ModelCtx;
  chimneys: THREE.Vector3[];
  anims: ((dt: number, t: number) => void)[];
  extra: THREE.Object3D[];
}

const PLASTER = [0xf4ead2, 0xf1dfb8, 0xeccfb0, 0xf2e3c9, 0xe3d6c0, 0xf0d9c4, 0xdfe0d2, 0xf3e8dc, 0xead2a8];
const TIMBER = [0x5a3a24, 0x4b3020, 0x6a4128, 0x3f2a1d, 0x734a2e];
const SHUTTER = [0x3f6e4a, 0x2f5878, 0x8a3a2e, 0x6b4a2e, 0x4f7a7a, 0xb0683a];
const ROOF = [0xb4532f, 0xa1442c, 0xc0623a, 0x8e4a33, 0x9f5838];
const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)]!;

export function style(c: BCtx, o: Partial<WallStyle> = {}): WallStyle {
  return {
    timber: true, timberCol: pick(c.rnd, TIMBER), frameCol: 0xf1e6cc,
    shutterCol: c.rnd() < 0.75 ? pick(c.rnd, SHUTTER) : null, flowerBoxes: c.rnd() < 0.7,
    litChance: 0.7, rnd: c.rnd, ...o,
  };
}

export interface HouseOpts {
  wallW: number; wallD: number;
  cx?: number; cz?: number;
  floors?: 1 | 2;
  f1?: number; f2?: number;
  jetty?: number;
  plaster?: number;
  roofKey?: MatKey; roofCol?: number; pitch?: number;
  alongZ?: boolean;
  chimneys?: number;
  style?: Partial<WallStyle>;
  door?: boolean;
  groundKey?: MatKey; groundCol?: number; groundTimber?: boolean;
  sideWindows?: number;
}

/** Generic half-timbered house body + roof. Returns eave and ridge heights. */
export function houseBody(c: BCtx, o: HouseOpts) {
  const { kit, snow, rnd } = c;
  const cx = o.cx ?? 0, cz = o.cz ?? 0;
  const floors = o.floors ?? 2, f1 = o.f1 ?? 0.64, f2 = o.f2 ?? 0.56;
  const jet = floors === 2 ? (o.jetty ?? 0.05) : 0;
  const plaster = o.plaster ?? pick(rnd, PLASTER);
  const st = style(c, o.style);
  const base = 0.1;
  kit.add("stone", box(o.wallW + 0.08, 0.2, o.wallD + 0.08, 0.02), { pos: [cx, 0.0, cz], color: 0xb3a998 });
  const gk = o.groundKey ?? "plaster";
  kit.add(gk, box(o.wallW, f1, o.wallD, 0.02), { pos: [cx, base + f1 / 2, cz], color: o.groundCol ?? plaster });
  const F = boxFaces(o.wallW, o.wallD, base, cx, cz);
  const gs = { ...st, timber: o.groundTimber ?? st.timber };
  wallStorey(kit, F.front, o.wallW, f1, gs, { door: o.door ?? true });
  wallStorey(kit, F.back, o.wallW, f1, gs);
  wallStorey(kit, F.left, o.wallD, f1, gs, { windows: o.sideWindows });
  wallStorey(kit, F.right, o.wallD, f1, gs, { windows: o.sideWindows });
  let eave = base + f1;
  let depth = o.wallD;
  if (floors === 2) {
    depth = o.wallD + jet * 2;
    kit.add("plaster", box(o.wallW + jet * 0.5, f2, depth, 0.02), { pos: [cx, eave + f2 / 2, cz], color: plaster });
    // jetty beam ends
    if (jet > 0) for (const side of [1, -1]) {
      const n = Math.round(o.wallW / 0.16);
      for (let i = 0; i <= n; i++) {
        kit.add("timber", box(0.04, 0.04, jet + 0.03), {
          pos: [cx - o.wallW / 2 + (i / n) * o.wallW, eave - 0.01, cz + side * (o.wallD / 2 + jet / 2)], color: st.timberCol,
        });
      }
    }
    const F2 = boxFaces(o.wallW + jet * 0.5, depth, eave, cx, cz);
    wallStorey(kit, F2.front, o.wallW + jet * 0.5, f2, st, { flowers: true });
    wallStorey(kit, F2.back, o.wallW + jet * 0.5, f2, st);
    wallStorey(kit, F2.left, depth, f2, st, { windows: o.sideWindows });
    wallStorey(kit, F2.right, depth, f2, st, { windows: o.sideWindows });
    eave += f2;
  }
  const alongZ = o.alongZ ?? false;
  const wallW = o.wallW + jet * 0.5;
  const roof = gableRoof(kit, snow, {
    key: o.roofKey ?? "roof", color: o.roofCol ?? pick(rnd, ROOF),
    length: alongZ ? depth : wallW, span: alongZ ? wallW : depth,
    eaveY: eave, pitch: o.pitch ?? 1.15 + rnd() * 0.35, alongZ, cx, cz,
    gableColor: plaster,
    gableTimber: st.timber ? { col: st.timberCol, frame: st.frameCol, rnd, litChance: 0.5 } : null,
  });
  const nCh = o.chimneys ?? 1;
  for (let i = 0; i < nCh; i++) {
    const along = (i === 0 ? 0.28 : -0.3) * (alongZ ? depth : wallW);
    const off = -0.14;
    const x = cx + (alongZ ? off : along), z = cz + (alongZ ? along : off);
    const halfSpan = (alongZ ? wallW : depth) / 2;
    const yAtRoof = roof.ridgeY - (Math.abs(off) / halfSpan) * roof.rise;
    c.chimneys.push(chimney(kit, snow, x, z, yAtRoof - 0.15, roof.ridgeY + 0.22));
  }
  return { eave, ridge: roof.ridgeY, depth, wallW, st, plaster };
}

// ---------------------------------------------------------------- kinds
function house(c: BCtx, W: number, D: number) {
  const r = c.rnd;
  const wallW = W - 0.34 - r() * 0.12, wallD = D - 0.46 - r() * 0.1;
  const h = houseBody(c, {
    wallW, wallD, cz: -0.05, floors: r() < 0.8 ? 2 : 1, jetty: r() < 0.6 ? 0.05 : 0,
    alongZ: r() < 0.45, f1: 0.62 + r() * 0.05, f2: 0.52 + r() * 0.06,
  });
  const fz = -0.05 + wallD / 2;
  if (r() < 0.6) bench(c.kit, wallW * 0.3, fz + 0.12, 0, 0.32);
  if (r() < 0.5) barrel(c.kit, -wallW / 2 + 0.08, fz + 0.1);
  if (r() < 0.5) {
    // little garden fence on one side
    const sx = r() < 0.5 ? -1 : 1;
    const x0 = sx * (wallW / 2 + 0.06), x1 = sx * (W / 2 - 0.04);
    fence(c.kit, x0, fz + 0.15, x1, fz + 0.15);
    fence(c.kit, x1, fz + 0.15, x1, -D / 2 + 0.1);
  }
  void h;
}

function tavern(c: BCtx, W: number, D: number) {
  const wallW = W - 0.5, wallD = D - 0.55;
  const h = houseBody(c, {
    wallW, wallD, cz: -0.1, floors: 2, jetty: 0.06, plaster: 0xf0d6a8, roofCol: 0xa0452b,
    pitch: 1.05, chimneys: 2, f1: 0.7, f2: 0.6, style: { flowerBoxes: true, shutterCol: 0x2f5a3c, litChance: 0.95 },
  });
  const kit = c.kit, fz = -0.1 + wallD / 2;
  // hanging sign on a bracket
  const sx = -wallW / 2 + 0.35;
  kit.add("metal", box(0.02, 0.02, 0.32), { pos: [sx, 0.1 + 0.7 + 0.22, fz + 0.2], color: 0x2a2a2a });
  kit.add("metal", box(0.012, 0.012, 0.22), { pos: [sx, 0.1 + 0.7 + 0.12, fz + 0.13], rot: [-0.8, 0, 0], color: 0x2a2a2a });
  kit.add("wood", box(0.03, 0.2, 0.24, 0.01), { pos: [sx, 0.1 + 0.7 + 0.08, fz + 0.26], color: 0x7b4a28 });
  kit.add("paint", box(0.035, 0.09, 0.07, 0.008), { pos: [sx, 0.1 + 0.7 + 0.07, fz + 0.27], color: 0xe2a83a });
  kit.add("paint", sphere(0.04, 8, 6), { pos: [sx, 0.1 + 0.7 + 0.125, fz + 0.27], scale: [0.7, 0.5, 1], color: 0xfaf3e0 });
  // tables & benches in front
  for (const x of [-0.35, 0.75]) {
    kit.add("wood", box(0.42, 0.03, 0.2, 0.006), { pos: [x, 0.17, fz + 0.42], color: 0x8b5e3a });
    kit.add("wood", box(0.04, 0.17, 0.04), { pos: [x - 0.15, 0.085, fz + 0.42], color: 0x6e4a2e });
    kit.add("wood", box(0.04, 0.17, 0.04), { pos: [x + 0.15, 0.085, fz + 0.42], color: 0x6e4a2e });
    bench(kit, x, fz + 0.27, 0, 0.42);
    bench(kit, x, fz + 0.57, 0, 0.42);
    kit.add("paint", cyl(0.018, 0.016, 0.05, 8), { pos: [x - 0.08, 0.21, fz + 0.42], color: 0xd9a441 });
  }
  barrel(kit, wallW / 2 + 0.05, fz - 0.1);
  barrel(kit, wallW / 2 + 0.05, fz - 0.28);
  barrel(kit, wallW / 2 + 0.05, fz - 0.19, 0.14, 0.9);
  const F = boxFaces(wallW, wallD, 0.1, 0, -0.1).front;
  lantern(kit, F, -0.24, 0.45);
  lantern(kit, F, 0.24, 0.45);
  // [Gebäude] beer garden: two poles with a sagging string of lights over the tables, potted bay trees
  const px = wallW / 2 - 0.12, pz = fz + 0.7, ly = 0.8;
  for (const s of [-1, 1]) {
    kit.add("wood", cyl(0.02, 0.025, ly + 0.05, 6), { pos: [s * px, (ly + 0.05) / 2, pz], color: 0x5a3c26 });
    kit.add("planks", cyl(0.06, 0.05, 0.1, 8), { pos: [s * (px + 0.12), 0.05, pz - 0.1], color: 0x7a5232 });
    kit.add("foliage", sphere(0.09, 8, 6), { pos: [s * (px + 0.12), 0.2, pz - 0.1], color: 0x3f7a34 });
  }
  kit.details(() => {
    const n = 14;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const y0 = ly - Math.sin(t0 * Math.PI) * 0.12, y1 = ly - Math.sin(t1 * Math.PI) * 0.12;
      const x0 = -px + t0 * px * 2, x1 = -px + t1 * px * 2;
      kit.add("metal", box(Math.hypot(x1 - x0, y1 - y0), 0.006, 0.006), { pos: [(x0 + x1) / 2, (y0 + y1) / 2, pz], rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)], color: 0x2a2a2a });
      if (i > 0) kit.add("glassLit", sphere(0.016, 6, 4), { pos: [x0, y0 - 0.02, pz], win: [1.8, 0.05] });
    }
  });
  void h;
}

function church(c: BCtx, W: number, D: number) {
  // [Gebäude] plastered nave on an ashlar plinth with buttresses and stained-glass windows, apse, west tower with
  // louvred belfry, four clock faces, octagonal spire with golden ball and cross
  const { kit, snow } = c;
  const white = 0xf3eee2, stoneCol = 0xe2d8c4, plinth = 0xc8bca4;
  const naveW = Math.min(2.1, W - 0.6), naveL = 2.9, naveZ = -0.3, naveH = 1.55;
  kit.add("ashlar", box(naveW + 0.12, 0.26, naveL + 0.12, 0.02), { pos: [0, 0.03, naveZ], color: plinth });
  kit.add("plaster", box(naveW, naveH, naveL, 0.02), { pos: [0, 0.1 + naveH / 2, naveZ], color: white });
  // eaves cornice
  kit.add("ashlar", box(naveW + 0.08, 0.06, naveL + 0.04, 0.01), { pos: [0, 0.1 + naveH - 0.03, naveZ], color: stoneCol });
  // corner quoins
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const big = i % 2 === 0;
      kit.add("ashlar", box(big ? 0.18 : 0.12, 0.13, big ? 0.12 : 0.18, 0.01), {
        pos: [sx * (naveW / 2 - (big ? 0.07 : 0.04)), 0.18 + i * 0.25, naveZ + sz * (naveL / 2 - (big ? 0.04 : 0.07))], color: stoneCol,
      });
    }
  }
  const F = boxFaces(naveW, naveL, 0.1, 0, naveZ);
  const st: WallStyle = { timber: false, timberCol: 0, frameCol: 0xcfc6b4, shutterCol: null, flowerBoxes: false, litChance: 1, rnd: c.rnd, winW: 0.2, winH: 0.5, arched: true, stained: true, sill: "stone", surround: stoneCol };
  for (const f of [F.left, F.right]) {
    for (const z of [-0.95, 0, 0.95]) windowAt(kit, f, z, 0.85, st);
    // stepped buttresses between the windows
    for (const z of [-1.42, -0.48, 0.48]) {
      kit.add("ashlar", box(0.14, 0.95, 0.16, 0.01), { pos: [z, 0.475, 0.08], color: stoneCol, matrix: f });
      kit.add("ashlar", box(0.14, 0.18, 0.1, 0.01), { pos: [z, 1.0, 0.05], rot: [0.5, 0, 0], color: stoneCol, matrix: f });
    }
  }
  gableRoof(kit, snow, {
    key: "slate", color: 0x5e6a78, length: naveL, span: naveW, eaveY: 0.1 + naveH, pitch: 1.3, alongZ: true,
    cx: 0, cz: naveZ, gableColor: white, gableTimber: null, overhang: 0.1, gableOverhang: 0.06, trim: 0x8a8070, gutter: true,
  });
  // apse (half round)
  const az = naveZ - naveL / 2;
  kit.add("plaster", new THREE.CylinderGeometry(0.62, 0.62, naveH * 0.85, 16, 1, false, Math.PI / 2, Math.PI), {
    pos: [0, 0.1 + naveH * 0.425, az], color: white,
  });
  kit.add("ashlar", new THREE.CylinderGeometry(0.66, 0.66, 0.24, 16, 1, false, Math.PI / 2, Math.PI), { pos: [0, 0.04, az], color: plinth });
  for (const a of [-0.9, 0, 0.9]) {
    const AF = new THREE.Matrix4().makeRotationY(Math.PI + a).setPosition(Math.sin(Math.PI + a) * 0.62, 0.1, az + Math.cos(Math.PI + a) * 0.62);
    windowAt(kit, AF, 0, 0.6, { ...st, winW: 0.14, winH: 0.34 });
  }
  kit.add("slate", new THREE.ConeGeometry(0.7, 0.8, 16, 1, false, Math.PI / 2, Math.PI), {
    pos: [0, 0.1 + naveH * 0.85 + 0.4, az], color: 0x5e6a78,
  });
  snow.add("snow", new THREE.ConeGeometry(0.66, 0.72, 16, 1, false, Math.PI / 2, Math.PI), {
    pos: [0, 0.1 + naveH * 0.85 + 0.43, az], color: 0xffffff,
  });
  // tower at the front
  const tS = 1.0, tH = 3.2, tz = naveZ + naveL / 2 + tS / 2 - 0.15;
  kit.add("ashlar", box(tS + 0.14, 0.3, tS + 0.14, 0.02), { pos: [0, 0.05, tz], color: plinth });
  kit.add("plaster", box(tS, tH, tS, 0.02), { pos: [0, tH / 2 + 0.1, tz], color: white });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i < 12; i++) {
    const big = i % 2 === 0;
    kit.add("ashlar", box(big ? 0.16 : 0.11, 0.12, big ? 0.11 : 0.16, 0.008), {
      pos: [sx * (tS / 2 - (big ? 0.06 : 0.035)), 0.2 + i * 0.26, tz + sz * (tS / 2 - (big ? 0.035 : 0.06))], color: stoneCol,
    });
  }
  // string courses + cornice
  for (const y of [1.15, tH - 0.95]) kit.add("ashlar", box(tS + 0.06, 0.05, tS + 0.06, 0.01), { pos: [0, y, tz], color: stoneCol });
  kit.add("ashlar", box(tS + 0.12, 0.08, tS + 0.12, 0.012), { pos: [0, tH + 0.1, tz], color: stoneCol });
  const TF = boxFaces(tS, tS, 0.1, 0, tz);
  // portal: arched double door with steps, rose window above
  doorway(kit, TF.front, 0, { w: 0.34, h: 0.62, col: 0x5a3420, frame: stoneCol, frameKey: "ashlar", arch: true, steps: 3, double: true });
  windowAt(kit, TF.front, 0, 1.45, { ...st, winW: 0.14, winH: 0.3 });
  const roseY = 2.0;
  kit.add("glassLit", cyl(0.14, 0.14, 0.01, 16), { pos: [0, roseY, -0.004], rot: [Math.PI / 2, 0, 0], matrix: TF.front, stained: true, win: [1.1, 0.1] });
  kit.add("ashlar", new THREE.TorusGeometry(0.155, 0.03, 6, 18), { pos: [0, roseY, 0.01], color: stoneCol, matrix: TF.front });
  kit.details(() => { for (let i = 0; i < 4; i++) kit.add("metal", box(0.008, 0.28, 0.01), { pos: [0, roseY, 0.002], rot: [0, 0, i * Math.PI / 4], color: 0x2a2a2a, matrix: TF.front }); });
  const clockY = tH - 0.55;
  for (const f of [TF.front, TF.left, TF.right, TF.back]) {
    kit.add("paint", cyl(0.2, 0.2, 0.03, 24), { pos: [0, clockY, 0.012], rot: [Math.PI / 2, 0, 0], color: 0xf7f2e4, matrix: f });
    kit.add("gold", new THREE.TorusGeometry(0.205, 0.022, 5, 24), { pos: [0, clockY, 0.03], color: 0xd9b44a, matrix: f });
    kit.details(() => {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        kit.add("paint", box(0.012, i % 3 === 0 ? 0.045 : 0.025, 0.006), { pos: [Math.sin(a) * 0.16, clockY + Math.cos(a) * 0.16, 0.03], rot: [0, 0, -a], color: 0x2a2620, matrix: f });
      }
    });
    kit.add("gold", box(0.018, 0.13, 0.008), { pos: [0, clockY + 0.05, 0.036], color: 0xd9b44a, matrix: f });
    kit.add("gold", box(0.1, 0.016, 0.008), { pos: [0.04, clockY, 0.038], color: 0xd9b44a, matrix: f });
    // belfry: arched opening with wooden louvres
    const by = tH - 0.18;
    kit.add("paint", box(0.22, 0.3, 0.01), { pos: [0, by, -0.004], color: 0x1c1712, matrix: f });
    kit.add("ashlar", new THREE.TorusGeometry(0.125, 0.025, 5, 12, Math.PI), { pos: [0, by + 0.15, 0.008], color: stoneCol, matrix: f });
    kit.add("paint", new THREE.CylinderGeometry(0.11, 0.11, 0.01, 12, 1, false, -Math.PI / 2, Math.PI), { pos: [0, by + 0.15, -0.004], rot: [Math.PI / 2, 0, 0], color: 0x1c1712, matrix: f });
    for (let i = 0; i < 5; i++) kit.add("planks", box(0.22, 0.02, 0.05), { pos: [0, by - 0.12 + i * 0.06, 0.0], rot: [-0.6, 0, 0], color: 0x5a3c26, matrix: f });
    kit.add("ashlar", box(0.3, 0.03, 0.06, 0.006), { pos: [0, by - 0.16, 0.02], color: stoneCol, matrix: f });
  }
  // octagonal spire with a ring of small gables at the foot
  const spH = 1.9;
  kit.add("slate", new THREE.ConeGeometry(tS * 0.72, spH, 8, 1), { pos: [0, tH + 0.14 + spH / 2, tz], rot: [0, Math.PI / 8, 0], color: 0x4f6a6a });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const gm = new THREE.Matrix4().makeRotationY(a).setPosition(Math.sin(a) * tS * 0.4, tH + 0.14, tz + Math.cos(a) * tS * 0.4);
    kit.add("plaster", gable(0.3, 0.34, 0.12), { pos: [0, 0, 0], color: white, matrix: gm });
    kit.add("slate", box(0.24, 0.025, 0.18), { pos: [-0.08, 0.2, -0.02], rot: [0, 0, 0.85], color: 0x4f6a6a, matrix: gm });
    kit.add("slate", box(0.24, 0.025, 0.18), { pos: [0.08, 0.2, -0.02], rot: [0, 0, -0.85], color: 0x4f6a6a, matrix: gm });
  }
  snow.add("snow", new THREE.ConeGeometry(tS * 0.73, spH * 0.4, 8, 1, true), { pos: [0, tH + 0.14 + spH * 0.2, tz], rot: [0, Math.PI / 8, 0], color: 0xffffff });
  const top = tH + 0.14 + spH;
  kit.add("gold", sphere(0.065, 12, 8), { pos: [0, top + 0.03, tz], color: 0xe0bc52 });
  kit.add("gold", box(0.03, 0.34, 0.03), { pos: [0, top + 0.21, tz], color: 0xe0bc52 });
  kit.add("gold", box(0.18, 0.03, 0.03), { pos: [0, top + 0.27, tz], color: 0xe0bc52 });
  void D;
}

function school(c: BCtx, W: number, D: number) {
  const wallW = W - 0.6, wallD = D - 0.6;
  const h = houseBody(c, {
    wallW, wallD, cz: -0.05, floors: 1, f1: 0.82, plaster: 0xf1e2b0, roofKey: "slate", roofCol: 0x66707c,
    pitch: 1.0, chimneys: 1, style: { timber: false, shutterCol: 0x2f5878, winW: 0.2, winH: 0.32, flowerBoxes: false, litChance: 0.4 },
  });
  const { kit, snow } = c;
  // bell turret on the ridge
  const ty = h.ridge - 0.05, tx = -wallW * 0.15;
  kit.add("wood", box(0.26, 0.08, 0.26), { pos: [tx, ty + 0.04, -0.05], color: 0x7a5232 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.add("wood", box(0.03, 0.26, 0.03), { pos: [tx + sx * 0.11, ty + 0.2, -0.05 + sz * 0.11], color: 0x6b4a2e });
  kit.add("metal", lathe([[0, 0.12], [0.03, 0.11], [0.05, 0.06], [0.075, 0.0], [0, 0]], 12), { pos: [tx, ty + 0.13, -0.05], color: 0xc59a42 });
  kit.add("slate", new THREE.ConeGeometry(0.22, 0.25, 4), { pos: [tx, ty + 0.45, -0.05], rot: [0, Math.PI / 4, 0], color: 0x5c6672 });
  snow.add("snow", new THREE.ConeGeometry(0.21, 0.12, 4, 1, true), { pos: [tx, ty + 0.4, -0.05], rot: [0, Math.PI / 4, 0], color: 0xffffff });
  // sign above door + little fence/yard
  const fz = -0.05 + wallD / 2;
  kit.add("wood", box(0.5, 0.1, 0.03, 0.01), { pos: [0, 0.1 + 0.64, fz + 0.03], color: 0x3e5a3a });
  kit.add("paint", box(0.4, 0.02, 0.01), { pos: [0, 0.1 + 0.64, fz + 0.05], color: 0xf3ead8 });
  bench(kit, -0.7, fz + 0.15, 0, 0.4);
  bench(kit, 0.7, fz + 0.15, 0, 0.4);
}

function bakery(c: BCtx, W: number, D: number) {
  const wallW = W - 0.7, wallD = D - 0.45;
  const cx = -0.18;
  houseBody(c, {
    wallW, wallD, cx, cz: -0.05, floors: 2, f1: 0.64, f2: 0.5, plaster: 0xf3dcb4, roofCol: 0xb85a32, pitch: 1.2, chimneys: 0,
    style: { shutterCol: 0x8a3a2e, litChance: 0.9 },
  });
  const { kit, snow } = c;
  // brick oven bulging out of the right wall, with a tall chimney
  const ox = cx + wallW / 2 + 0.2;
  kit.add("brick", box(0.42, 0.42, 0.62, 0.04), { pos: [ox, 0.21, -0.1], color: 0xb96a4c });
  kit.add("brick", new THREE.SphereGeometry(0.26, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), { pos: [ox, 0.42, -0.1], scale: [0.8, 0.7, 1.15], color: 0xb96a4c });
  snow.add("snow", new THREE.SphereGeometry(0.265, 14, 8, 0, Math.PI * 2, 0, Math.PI / 3), { pos: [ox, 0.43, -0.1], scale: [0.8, 0.7, 1.15], color: 0xffffff });
  c.chimneys.push(chimney(kit, snow, ox + 0.02, -0.3, 0.3, 1.75, "brick", 0xa65a44));
  // pretzel sign on a bracket
  const fz = -0.05 + wallD / 2;
  const sx = cx + wallW / 2 - 0.15;
  kit.add("metal", box(0.015, 0.015, 0.24), { pos: [sx, 0.85, fz + 0.12], color: 0x2a2a2a });
  kit.add("paint", new THREE.TorusGeometry(0.06, 0.018, 6, 14), { pos: [sx, 0.76, fz + 0.22], rot: [0, Math.PI / 2, 0], color: 0xa8642c });
  kit.add("paint", box(0.018, 0.08, 0.02), { pos: [sx, 0.74, fz + 0.22], rot: [0.6, 0, 0], color: 0xa8642c });
  // bread display
  kit.add("wood", box(0.4, 0.05, 0.14, 0.01), { pos: [cx + 0.42, 0.2, fz + 0.1], color: 0x8b5e3a });
  kit.add("wood", box(0.03, 0.2, 0.03), { pos: [cx + 0.25, 0.1, fz + 0.1], color: 0x6e4a2e });
  kit.add("wood", box(0.03, 0.2, 0.03), { pos: [cx + 0.59, 0.1, fz + 0.1], color: 0x6e4a2e });
  for (let i = 0; i < 4; i++) kit.add("paint", new THREE.CapsuleGeometry(0.025, 0.05, 3, 8), { pos: [cx + 0.28 + i * 0.09, 0.245, fz + 0.1], rot: [0, 0, Math.PI / 2], color: 0xc58a46 });
  barrel(kit, cx - wallW / 2 - 0.05, fz);
}

function smithy(c: BCtx, W: number, D: number) {
  const { kit, snow } = c;
  const wallD = D - 0.45, stoneCol = 0xa89f90;
  const closedW = 1.35, openW = W - 0.35 - closedW;
  const x0 = -(W - 0.35) / 2;
  const cxClosed = x0 + closedW / 2;
  const wallH = 0.82;
  kit.add("stone", box(closedW, wallH, wallD, 0.02), { pos: [cxClosed, wallH / 2, -0.05], color: stoneCol });
  const F = boxFaces(closedW, wallD, 0, cxClosed, -0.05);
  door(kit, F.front, 0, 0.26, 0.5, 0x5b3a22, 0x4a3020);
  const st: WallStyle = { timber: false, timberCol: 0, frameCol: 0x6b4a2e, shutterCol: 0x5b3a22, flowerBoxes: false, litChance: 0.6, rnd: c.rnd };
  windowAt(kit, F.left, 0, 0.5, st);
  windowAt(kit, F.back, 0, 0.5, st);
  // open forge shed: posts + low back wall
  const ox0 = x0 + closedW, ocx = ox0 + openW / 2;
  for (const px of [ox0 + openW - 0.05]) for (const pz of [-0.05 + wallD / 2 - 0.04, -0.05 - wallD / 2 + 0.04]) {
    kit.add("timber", box(0.07, wallH, 0.07), { pos: [px, wallH / 2, pz], color: 0x4b3020 });
  }
  kit.add("stone", box(openW, 0.35, 0.1), { pos: [ocx, 0.175, -0.05 - wallD / 2 + 0.05], color: stoneCol });
  kit.add("timber", box(openW, 0.07, 0.07), { pos: [ocx, wallH - 0.035, -0.05 + wallD / 2 - 0.04], color: 0x4b3020 });
  // roof over everything
  const roof = gableRoof(kit, snow, {
    key: "roof", color: 0x7d4a36, length: W - 0.35, span: wallD, eaveY: wallH, pitch: 0.9, cx: 0, cz: -0.05,
    gableKey: "stone", gableColor: stoneCol, gableTimber: null,
  });
  // forge: stone hearth with glowing coals, hood and chimney
  const fx = ocx + 0.1, fz = -0.05 - wallD / 2 + 0.3;
  kit.add("stone", box(0.42, 0.3, 0.36, 0.02), { pos: [fx, 0.15, fz], color: 0x8c8378 });
  kit.add("glow", box(0.3, 0.03, 0.24, 0.01), { pos: [fx, 0.31, fz], color: 0xffa040 });
  // [Gebäude] heaped glowing coals, bellows, tongs; the shared glow material flickers like a fire
  for (let i = 0; i < 7; i++) kit.add("glow", sphere(0.035, 5, 4), { pos: [fx + (c.rnd() - 0.5) * 0.22, 0.33, fz + (c.rnd() - 0.5) * 0.16], scale: [1, 0.6, 1], color: i % 2 ? 0xff7a20 : 0xffc060 });
  kit.add("planks", box(0.22, 0.05, 0.14, 0.01), { pos: [fx - 0.3, 0.32, fz], rot: [0, 0, 0.2], color: 0x6a4428 });
  kit.add("cloth", box(0.18, 0.06, 0.13), { pos: [fx - 0.3, 0.27, fz], rot: [0, 0, 0.2], color: 0x5a3a28 });
  kit.add("metal", box(0.2, 0.012, 0.012), { pos: [fx + 0.12, 0.34, fz + 0.17], rot: [0, 0.4, 0.1], color: 0x303236 });
  c.anims.push((_dt, t) => { const g = material("glow") as THREE.MeshStandardMaterial; g.emissiveIntensity = (g.userData.base ?? 1.6) * (0.85 + 0.12 * Math.sin(t * 7.3) + 0.08 * Math.sin(t * 13.1 + 1.3)); });
  kit.add("brick", new THREE.CylinderGeometry(0.08, 0.24, 0.25, 4, 1), { pos: [fx, 0.62, fz], rot: [0, Math.PI / 4, 0], color: 0x8a5a44 });
  c.chimneys.push(chimney(kit, snow, fx, fz, 0.7, roof.ridgeY + 0.25, "brick", 0x8a5a44));
  // anvil on a stump
  const ax = ocx - 0.05, az = -0.05 + 0.15;
  kit.add("wood", cyl(0.07, 0.08, 0.14, 10), { pos: [ax, 0.07, az], color: 0x6e4a2e });
  kit.add("metal", box(0.16, 0.05, 0.07, 0.01), { pos: [ax, 0.17, az], color: 0x3a3d42 });
  kit.add("metal", new THREE.ConeGeometry(0.035, 0.08, 6), { pos: [ax + 0.11, 0.175, az], rot: [0, 0, -Math.PI / 2], color: 0x3a3d42 });
  kit.add("metal", box(0.08, 0.04, 0.05), { pos: [ax, 0.13, az], color: 0x3a3d42 });
  // water tub & horseshoes on the wall
  kit.add("wood", cyl(0.09, 0.08, 0.12, 12), { pos: [ox0 + 0.15, 0.06, -0.05 + wallD / 2 - 0.1], color: 0x7a5232 });
  kit.add("water", cyl(0.08, 0.08, 0.01, 12), { pos: [ox0 + 0.15, 0.115, -0.05 + wallD / 2 - 0.1], color: 0x3c5d6e });
  for (let i = 0; i < 3; i++) kit.add("metal", new THREE.TorusGeometry(0.03, 0.008, 4, 10, Math.PI * 1.4), {
    pos: [x0 + 0.25 + i * 0.12, 0.62, -0.05 + wallD / 2 + 0.01], rot: [0, 0, -Math.PI * 0.2], color: 0x4a4a4a,
  });
}

function woodcutter(c: BCtx, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const cabW = 1.45, cabD = D - 0.5, cx = -(W / 2) + 0.2 + cabW / 2, cz = -0.05, h = 0.68;
  kit.add("stone", box(cabW + 0.08, 0.14, cabD + 0.08), { pos: [cx, 0, cz], color: 0x9d9486 });
  kit.add("wood", box(cabW, h, cabD, 0.02), { pos: [cx, h / 2 + 0.05, cz], color: 0x8a5d38 });
  // log courses
  for (let i = 0; i < 6; i++) {
    const y = 0.1 + i * 0.105;
    for (const sz of [-1, 1]) kit.add("wood", cyl(0.052, 0.052, cabW + 0.14, 8), { pos: [cx, y, cz + sz * cabD / 2], rot: [0, 0, Math.PI / 2], color: 0x93633b });
    for (const sx of [-1, 1]) kit.add("wood", cyl(0.052, 0.052, cabD + 0.14, 8), { pos: [cx + sx * cabW / 2, y + 0.05, cz], rot: [Math.PI / 2, 0, 0], color: 0x8a5a34 });
  }
  const F = boxFaces(cabW + 0.1, cabD + 0.1, 0.05, cx, cz);
  door(kit, F.front, 0.15, 0.25, 0.48, 0x6b4426, 0x4a3020);
  const st: WallStyle = { timber: false, timberCol: 0, frameCol: 0x5b3a22, shutterCol: 0x3f6e4a, flowerBoxes: false, litChance: 0.7, rnd };
  windowAt(kit, F.front, -0.4, 0.38, st);
  windowAt(kit, F.left, 0, 0.38, st);
  const roof = gableRoof(kit, snow, {
    key: "thatch", color: 0xc9a764, length: cabW + 0.1, span: cabD + 0.1, eaveY: h + 0.05, pitch: 1.15, cx, cz,
    gableKey: "wood", gableColor: 0x8a5d38, gableTimber: null, overhang: 0.16, thick: 0.1,
  });
  c.chimneys.push(chimney(kit, snow, cx - 0.35, cz - 0.12, roof.ridgeY - 0.3, roof.ridgeY + 0.18, "stone", 0x9d9486));
  // log pile
  const px = W / 2 - 0.45, pz = -0.15;
  const rows = [5, 4, 3, 2];
  rows.forEach((n, ri) => {
    for (let i = 0; i < n; i++) {
      const x = px - (n - 1) * 0.06 + i * 0.12 + (rnd() - 0.5) * 0.01;
      const y = 0.06 + ri * 0.1;
      kit.add("wood", cyl(0.058, 0.058, 0.62, 9), { pos: [x, y, pz], rot: [Math.PI / 2, 0, 0], color: 0x7d5434 });
      kit.add("paint", cyl(0.05, 0.05, 0.005, 9), { pos: [x, y, pz + 0.312], rot: [Math.PI / 2, 0, 0], color: 0xe2c08a });
    }
  });
  // chopping block with an axe
  const bx = W / 2 - 0.35, bz = D / 2 - 0.25;
  kit.add("wood", cyl(0.1, 0.11, 0.16, 12), { pos: [bx, 0.08, bz], color: 0x8a5d38 });
  kit.add("paint", cyl(0.095, 0.095, 0.004, 12), { pos: [bx, 0.162, bz], color: 0xdcb886 });
  kit.add("wood", box(0.02, 0.24, 0.02), { pos: [bx + 0.03, 0.26, bz], rot: [0, 0, -0.35], color: 0x6b4a2e });
  kit.add("metal", box(0.08, 0.05, 0.012), { pos: [bx - 0.01, 0.17, bz], rot: [0, 0, -0.35], color: 0x8c9096 });
  // saw horse
  for (const s of [-1, 1]) kit.add("wood", box(0.025, 0.22, 0.025), { pos: [bx - 0.45 + s * 0.04, 0.1, bz], rot: [0, 0, s * 0.35], color: 0x7a5232 });
}

export function mill(c: BCtx, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const wallW = W - 0.95, wallD = D - 0.55, cx = -0.25, cz = -0.05;
  const f1 = 0.72, f2 = 0.6;
  kit.add("stone", box(wallW, f1 + 0.1, wallD, 0.02), { pos: [cx, (f1 + 0.1) / 2 - 0.02, cz], color: 0xb0a690 });
  const F = boxFaces(wallW, wallD, 0.08, cx, cz);
  door(kit, F.front, -0.15, 0.27, 0.5, 0x5b3a22, 0x4a3020);
  const st: WallStyle = { timber: true, timberCol: 0x553723, frameCol: 0xeee2c8, shutterCol: 0x2f5878, flowerBoxes: true, litChance: 0.7, rnd };
  windowAt(kit, F.front, 0.4, 0.45, { ...st, timber: false });
  windowAt(kit, F.left, 0, 0.45, { ...st, timber: false });
  kit.add("plaster", box(wallW + 0.06, f2, wallD + 0.06, 0.02), { pos: [cx, 0.08 + f1 + f2 / 2, cz], color: 0xf1e3c8 });
  const F2 = boxFaces(wallW + 0.06, wallD + 0.06, 0.08 + f1, cx, cz);
  wallStorey(kit, F2.front, wallW + 0.06, f2, st, { flowers: true });
  wallStorey(kit, F2.back, wallW + 0.06, f2, st);
  wallStorey(kit, F2.left, wallD + 0.06, f2, st);
  wallStorey(kit, F2.right, wallD + 0.06, f2, st, { windows: 1 });
  const roof = gableRoof(kit, snow, {
    key: "roof", color: 0x9c4d30, length: wallW + 0.06, span: wallD + 0.06, eaveY: 0.08 + f1 + f2, pitch: 1.2, cx, cz,
    gableColor: 0xf1e3c8, gableTimber: { col: 0x553723, frame: 0xeee2c8, rnd, litChance: 0.4 },
  });
  c.chimneys.push(chimney(kit, snow, cx - 0.3, cz - 0.15, roof.ridgeY - 0.35, roof.ridgeY + 0.2));
  // flour sacks
  for (let i = 0; i < 3; i++) kit.add("cloth", sphere(0.075, 10, 8), { pos: [cx + 0.25 + i * 0.12, 0.07, cz + wallD / 2 + 0.14], scale: [1, 1.25, 0.85], color: 0xefe6d2 });
  // millstone leaning on the wall
  kit.add("stone", cyl(0.17, 0.17, 0.06, 16), { pos: [cx - wallW / 2 - 0.05, 0.17, cz + 0.2], rot: [0, 0, Math.PI / 2 - 0.2], color: 0xa29a8e });
  // water wheel on the +X side (the river side)
  const wheel = new Kit(c.ctx, 0);
  const R = 0.55, wx = cx + wallW / 2 + 0.14;
  for (const s of [-1, 1]) wheel.add("wood", new THREE.TorusGeometry(R, 0.03, 6, 24), { pos: [s * 0.1, 0, 0], rot: [0, Math.PI / 2, 0], color: 0x6b4a2e });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    for (const s of [-1, 1]) wheel.add("wood", box(0.025, R * 2, 0.025), { pos: [s * 0.1, 0, 0], rot: [a, 0, 0], color: 0x5e3f26 });
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    wheel.add("wood", box(0.26, 0.15, 0.025), { pos: [0, Math.cos(a) * (R - 0.04), Math.sin(a) * (R - 0.04)], rot: [-a, 0, 0], color: 0x7d5434 });
  }
  wheel.add("metal", cyl(0.05, 0.05, 0.32, 10), { rot: [0, 0, Math.PI / 2], color: 0x3a3a3a });
  const wg = wheel.build();
  const pivot = new THREE.Group();
  pivot.position.set(wx, 0.42, cz);
  pivot.add(wg);
  c.extra.push(pivot);
  c.anims.push((dt) => { wg.rotation.x -= dt * 0.7; });
  // axle housing + wooden flume bringing water to the top of the wheel
  kit.add("wood", box(0.12, 0.12, 0.12), { pos: [cx + wallW / 2 + 0.02, 0.42, cz], color: 0x5e3f26 });
  kit.add("wood", box(0.3, 0.06, 1.0), { pos: [wx, 0.42 + R + 0.12, cz - 0.55], color: 0x7a5232 });
  kit.add("water", box(0.22, 0.02, 0.98), { pos: [wx, 0.42 + R + 0.155, cz - 0.55], color: 0x5f8fa8 });
  for (const s of [-1, 1]) kit.add("wood", box(0.04, 0.42 + R + 0.1, 0.04), { pos: [wx + s * 0.14, (0.42 + R + 0.1) / 2, cz - 0.95], color: 0x5e3f26 });
}

function farm(c: BCtx, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const wallW = W - 0.4, wallD = 1.25, cz = -D / 2 + 0.2 + wallD / 2;
  const plaster = 0xf0e2c6;
  houseBody(c, {
    wallW, wallD, cz, floors: 1, f1: 0.72, plaster, roofKey: "thatch", roofCol: 0xc6a25e, pitch: 1.25, chimneys: 1,
    style: { shutterCol: 0x3f6e4a, timberCol: 0x5a3a24 }, sideWindows: 1,
  });
  // barn doors on the right part of the front
  const fz = cz + wallD / 2;
  kit.add("wood", box(0.5, 0.55, 0.04), { pos: [wallW / 2 - 0.4, 0.1 + 0.275, fz + 0.01], color: 0x8a4a2e });
  kit.add("wood", box(0.03, 0.5, 0.02), { pos: [wallW / 2 - 0.4, 0.1 + 0.275, fz + 0.035], color: 0x6b3a24 });
  for (const s of [-1, 1]) kit.add("wood", box(0.03, 0.6, 0.02), { pos: [wallW / 2 - 0.4, 0.1 + 0.275, fz + 0.035], rot: [0, 0, s * 0.75], color: 0x6b3a24 });
  // yard fence
  const yz = D / 2 - 0.08;
  fence(c.kit, -W / 2 + 0.08, fz + 0.1, -W / 2 + 0.08, yz);
  fence(c.kit, W / 2 - 0.08, fz + 0.1, W / 2 - 0.08, yz);
  fence(c.kit, -W / 2 + 0.08, yz, -0.25, yz);
  fence(c.kit, 0.25, yz, W / 2 - 0.08, yz);
  // hay bales
  for (let i = 0; i < 3; i++) {
    const x = -W / 2 + 0.4 + i * 0.25, z = yz - 0.3 - (i % 2) * 0.05;
    kit.add("thatch", cyl(0.11, 0.11, 0.17, 14), { pos: [x, 0.11, z], rot: [Math.PI / 2, 0, rnd() * 0.3], color: 0xd9b45e });
  }
  kit.add("thatch", cyl(0.11, 0.11, 0.17, 14), { pos: [-W / 2 + 0.52, 0.31, yz - 0.32], rot: [Math.PI / 2, 0, 0], color: 0xd9b45e });
  // hand cart
  const kx = W / 2 - 0.55, kz = yz - 0.35;
  kit.add("wood", box(0.4, 0.06, 0.28, 0.01), { pos: [kx, 0.17, kz], color: 0x8b5e3a });
  for (const s of [-1, 1]) {
    kit.add("wood", box(0.4, 0.08, 0.02), { pos: [kx, 0.23, kz + s * 0.13], color: 0x7a5232 });
    kit.add("wood", new THREE.TorusGeometry(0.1, 0.018, 5, 12), { pos: [kx, 0.1, kz + s * 0.16], color: 0x5e3f26 });
  }
  kit.add("wood", box(0.35, 0.02, 0.02), { pos: [kx - 0.35, 0.16, kz], rot: [0, 0, 0.3], color: 0x7a5232 });
  kit.add("paint", sphere(0.06, 8, 6), { pos: [kx, 0.25, kz], scale: [1.3, 0.8, 1], color: 0xd9b45e });
  // trough
  kit.add("wood", box(0.4, 0.1, 0.14, 0.01), { pos: [0.1, 0.05, yz - 0.25], color: 0x7a5232 });
  kit.add("water", box(0.36, 0.01, 0.1), { pos: [0.1, 0.095, yz - 0.25], color: 0x4f7a8a });
  void snow;
}

function well(c: BCtx) {
  const { kit, snow } = c;
  kit.add("stone", lathe([[0.2, 0], [0.3, 0], [0.31, 0.04], [0.3, 0.26], [0.32, 0.28], [0.32, 0.31], [0.22, 0.31], [0.21, 0.28], [0.2, 0.05]], 18), { color: 0xb8af9e });
  kit.add("water", cyl(0.205, 0.205, 0.01, 18), { pos: [0, 0.12, 0], color: 0x2d4a5a });
  for (const s of [-1, 1]) kit.add("wood", box(0.05, 0.62, 0.05), { pos: [s * 0.27, 0.42, 0], color: 0x6b4a2e });
  kit.add("wood", cyl(0.025, 0.025, 0.6, 8), { pos: [0, 0.6, 0], rot: [0, 0, Math.PI / 2], color: 0x7a5232 });
  kit.add("metal", box(0.015, 0.012, 0.1), { pos: [0.31, 0.6, 0.05], color: 0x3a3a3a });
  kit.add("metal", box(0.005, 0.3, 0.005), { pos: [0, 0.44, 0], color: 0x8a7a60 });
  kit.add("wood", cyl(0.05, 0.04, 0.08, 10), { pos: [0, 0.28, 0], color: 0x7a5232 });
  gableRoof(kit, snow, { key: "roof", color: 0xa84c2e, length: 0.6, span: 0.42, eaveY: 0.74, pitch: 1.0, gableKey: "wood", gableColor: 0x7a5232, gableTimber: null, overhang: 0.08, gableOverhang: 0.06, thick: 0.04 });
}

const AWNING = [[0xc8463c, 0xf4eadb], [0x3d6ea8, 0xf4eadb], [0x4c8a4a, 0xf1e6b8], [0xd99a2b, 0xf4eadb]];
function market(c: BCtx, W: number, D: number) {
  const { kit, rnd } = c;
  const n = Math.max(1, Math.round(W / 1.0));
  const sw = W / n - 0.1;
  for (let s = 0; s < n; s++) {
    const x = -W / 2 + (s + 0.5) * (W / n);
    const cols = AWNING[(s + Math.floor(rnd() * 4)) % AWNING.length]!;
    const dz = Math.min(0.6, D - 0.2);
    for (const px of [-1, 1]) for (const pz of [-1, 1]) {
      const h = pz < 0 ? 0.68 : 0.56;
      kit.add("wood", box(0.035, h, 0.035), { pos: [x + px * (sw / 2 - 0.03), h / 2, pz * dz / 2], color: 0x6e4a2e });
    }
    // table
    kit.add("wood", box(sw - 0.04, 0.04, dz * 0.8, 0.008), { pos: [x, 0.28, 0.02], color: 0x9b6d44 });
    kit.add("cloth", box(sw - 0.02, 0.12, 0.01), { pos: [x, 0.22, dz * 0.42], color: cols[0] });
    // striped awning, slanted to the front
    const stripes = 7, stw = sw / stripes;
    for (let i = 0; i < stripes; i++) {
      kit.add("cloth", box(stw + 0.002, 0.012, dz + 0.2), { pos: [x - sw / 2 + (i + 0.5) * stw, 0.66, 0.02], rot: [0.22, 0, 0], color: cols[i % 2]! });
    }
    // scalloped front valance
    for (let i = 0; i < stripes; i++) {
      kit.add("cloth", new THREE.CylinderGeometry(stw / 2, stw / 2, 0.01, 8, 1, false, Math.PI / 2, Math.PI), {
        pos: [x - sw / 2 + (i + 0.5) * stw, 0.57, dz / 2 + 0.11], rot: [Math.PI / 2, 0, 0], color: cols[i % 2]!,
      });
    }
    // goods
    const goods = s % 4;
    for (let i = 0; i < 3; i++) {
      const gx = x - sw / 2 + 0.15 + i * ((sw - 0.3) / 2);
      crate(kit, gx, 0.3, 0.02, 0.14, rnd() * 0.3);
      const col = goods === 0 ? [0xc8342c, 0xd9532a, 0x9cbf3a][i]! : goods === 1 ? 0x6aa040 : goods === 2 ? 0xe07a24 : 0xc58a46;
      for (let k = 0; k < 5; k++) {
        const r = goods === 1 ? 0.035 : goods === 2 ? 0.04 : 0.026;
        kit.add("paint", sphere(r, 8, 6), {
          pos: [gx + (rnd() - 0.5) * 0.08, 0.38 + rnd() * 0.02, 0.02 + (rnd() - 0.5) * 0.08],
          scale: goods === 2 ? [1.2, 0.8, 1.2] : goods === 3 ? [1.6, 0.8, 1] : [1, 1, 1], color: col,
        });
      }
    }
    // baskets / sacks beside
    kit.add("thatch", cyl(0.08, 0.06, 0.1, 10), { pos: [x + sw / 2 - 0.05, 0.05, dz / 2 + 0.12], color: 0xb48a50 });
    kit.add("cloth", sphere(0.07, 8, 6), { pos: [x - sw / 2 + 0.06, 0.07, dz / 2 + 0.1], scale: [1, 1.2, 0.9], color: 0xd8c8a2 });
  }
}

function graveyard(c: BCtx, W: number, D: number) {
  const { kit, rnd } = c;
  const wc = 0xa9a092, h = 0.2, t = 0.09;
  const x0 = -W / 2 + 0.06, x1 = W / 2 - 0.06, z0 = -D / 2 + 0.06, z1 = D / 2 - 0.06;
  const wall = (ax: number, az: number, bx: number, bz: number) => {
    const L = Math.hypot(bx - ax, bz - az);
    kit.add("stone", box(L + t, h, t, 0.015), { pos: [(ax + bx) / 2, h / 2, (az + bz) / 2], rot: [0, -Math.atan2(bz - az, bx - ax), 0], color: wc });
    kit.add("stone", box(L + t + 0.03, 0.035, t + 0.03, 0.01), { pos: [(ax + bx) / 2, h + 0.017, (az + bz) / 2], rot: [0, -Math.atan2(bz - az, bx - ax), 0], color: 0x958c80 });
  };
  wall(x0, z0, x1, z0); wall(x0, z0, x0, z1); wall(x1, z0, x1, z1);
  wall(x0, z1, -0.28, z1); wall(0.28, z1, x1, z1);
  for (const s of [-1, 1]) {
    kit.add("stone", box(0.12, 0.42, 0.12, 0.015), { pos: [s * 0.3, 0.21, z1], color: 0x958c80 });
    kit.add("stone", sphere(0.06, 8, 6), { pos: [s * 0.3, 0.47, z1], color: 0x958c80 });
  }
  kit.add("metal", new THREE.TorusGeometry(0.24, 0.012, 4, 16, Math.PI), { pos: [0, 0.36, z1], color: 0x2e2e2e });
  for (let i = -3; i <= 3; i++) kit.add("metal", box(0.01, 0.3, 0.01), { pos: [i * 0.07, 0.15, z1], color: 0x2e2e2e });
  // graves in rows
  const rows = Math.max(1, Math.floor((D - 0.6) / 0.62)), cols = Math.max(1, Math.floor((W - 0.4) / 0.42));
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    if (rnd() < 0.15) continue;
    const gx = -((cols - 1) * 0.42) / 2 + k * 0.42 + (rnd() - 0.5) * 0.04;
    const gz = z0 + 0.32 + r * 0.62;
    kit.add("paint", box(0.2, 0.06, 0.36, 0.03), { pos: [gx, 0.02, gz + 0.2], color: 0x6f8a4a });
    const typ = rnd();
    if (typ < 0.45) {
      kit.add("stone", box(0.18, 0.2, 0.05, 0.01), { pos: [gx, 0.1, gz], color: 0xb9b2a6 });
      kit.add("stone", new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12, 1, false, -Math.PI / 2, Math.PI), { pos: [gx, 0.2, gz], rot: [Math.PI / 2, 0, 0], color: 0xb9b2a6 });
    } else if (typ < 0.8) {
      kit.add("wood", box(0.03, 0.3, 0.03), { pos: [gx, 0.15, gz], color: 0x5e3f26 });
      kit.add("wood", box(0.16, 0.03, 0.03), { pos: [gx, 0.22, gz], color: 0x5e3f26 });
    } else {
      kit.add("metal", box(0.022, 0.3, 0.022), { pos: [gx, 0.15, gz], color: 0x2e2e2e });
      kit.add("metal", box(0.14, 0.022, 0.022), { pos: [gx, 0.22, gz], color: 0x2e2e2e });
      kit.add("metal", new THREE.TorusGeometry(0.04, 0.006, 4, 10), { pos: [gx, 0.22, gz], color: 0x2e2e2e });
    }
    if (rnd() < 0.5) kit.add("paint", sphere(0.025, 6, 4), { pos: [gx + 0.04, 0.07, gz + 0.12], color: [0xd8434f, 0xf5d04a, 0xffffff][Math.floor(rnd() * 3)]! });
  }
  // memorial cross in the middle back
  kit.add("stone", box(0.2, 0.1, 0.2, 0.01), { pos: [x1 - 0.25, 0.05, z0 + 0.25], color: 0x958c80 });
  kit.add("stone", box(0.06, 0.55, 0.06, 0.01), { pos: [x1 - 0.25, 0.37, z0 + 0.25], color: 0xb9b2a6 });
  kit.add("stone", box(0.28, 0.06, 0.06, 0.01), { pos: [x1 - 0.25, 0.5, z0 + 0.25], color: 0xb9b2a6 });
}

export function buildKind(kind: BuildingKind, c: BCtx, W: number, D: number) {
  switch (kind) {
    case "house": return house(c, W, D);
    case "tavern": return tavern(c, W, D);
    case "church": return church(c, W, D);
    case "school": return school(c, W, D);
    case "bakery": return bakery(c, W, D);
    case "smithy": return smithy(c, W, D);
    case "woodcutter": return woodcutter(c, W, D);
    case "mill": return mill(c, W, D);
    case "farm": return farm(c, W, D);
    case "well": return well(c);
    case "market": return market(c, W, D);
    case "graveyard": return graveyard(c, W, D);
    default: return house(c, W, D);
  }
}
// unused import guard
void flowerBox;
