// [Entwicklung] 3D models of the Dorfrat's large projects (server/entwicklung.ts places them as buildings):
//   schulhaus    — two-storey school with a bell-cote on the ridge and a schoolyard
//   kornhaus     — tall granary: three low storeys with ventilation hatches, hoist dormer, sacks and ramp
//   gerberei     — tannery: small stone house, open drying shed with hides, tanning pits (Lohgruben), bark heap
//   wassermuehle — big stone water mill with a red-hubbed wheel and a flume
//   badehaus     — tall bath house with arched windows, a steam lantern on the roof, trough and towels
//   buecherei    — library with tall arched windows and an open book over the door
//   spital       — long hospital with a bell-cote, the red cross roundel and a herb garden
//   rathaus      — town hall: open stone arcade, council floor with banners, clock tower with bell and flag,
//                  flag poles at the corners
// [Optik2] All council buildings share the civic style of models/civic.ts (light dressed stone, red quoins, ochre
// bands and window surrounds, red shutters, slate hip roofs with red eaves boards and gilded finials) and its marks:
// a pedimented front gable with the painted name board and the Dorfwappen, flags, banners and bells.
// Under construction (b.construction < 0.5) the shared Baustelle model is used, then the building with a scaffold.
// Local frame as in kinds.ts: origin = footprint centre on the ground, front (+Z) faces the door, footprint W × D.
import * as THREE from "three";
import type { Building, BuildingKind } from "../protocol.ts";
import { Kit, box, cyl, sphere } from "./kit.ts";
import { barrel, bench, boxFaces, chimney, crate, doorway, faceFrame, fence, gableRoof, lantern, windowAt } from "./parts.ts";
import type { BCtx } from "./kinds.ts";
import { addScaffold, buildBaustelle } from "./baustelle.ts";
import {
  CIV, Deco, R_FLAG, R_PENNANT, bell, bellCote, civStyle, civicBlock, civicDoor, civicWindows, facadeBanner, finial,
  flagPole, flagU, hangingSign, hipRoof, nameBoard, quoins, stringCourse, wappen,
} from "./civic.ts";

const KINDS: BuildingKind[] = ["schulhaus", "kornhaus", "gerberei", "wassermuehle", "badehaus", "steinbruecke", "buecherei", "spital", "rathaus"];
export function isEntwKind(k: BuildingKind): boolean { return KINDS.includes(k); }

export function buildEntw(c: BCtx, b: Building, W: number, D: number) {
  if (b.construction !== undefined && b.construction < 0.5) return buildBaustelle(c, { construction: b.construction * 2, stufe: 3 }, W, D);
  const deco = new Deco();
  switch (b.kind) {
    case "schulhaus": schulhaus(c, deco, W, D); break;
    case "kornhaus": kornhaus(c, deco, W, D); break;
    case "gerberei": gerberei(c, deco, W, D); break;
    case "wassermuehle": wassermuehle(c, deco, W, D); break;
    case "badehaus": badehaus(c, deco, W, D); break;
    case "buecherei": buecherei(c, deco, W, D); break;
    case "spital": spital(c, deco, W, D); break;
    case "rathaus": rathaus(c, deco, W, D); break;
    default: kornhaus(c, deco, W, D);
  }
  if (b.construction !== undefined) addScaffold(c, { construction: b.construction, stufe: 3 }, W, D);
  c.extra.push(...deco.build());
  c.anims.push((_dt, t) => { flagU.uFlagT.value = t; });
}

/** [Optik2] pedimented front gable over the entrance: name board at its foot, the coat of arms above it */
function civicGable(c: BCtx, deco: Deco, kind: string, o: { x?: number; w: number; eave: number; zFront: number; depth: number; pitch?: number; arms?: boolean }) {
  const { kit, snow } = c;
  const x = o.x ?? 0, pitch = o.pitch ?? 1.1;
  const rise = (o.w / 2) * pitch;
  gableRoof(kit, snow, {
    key: "slate", color: CIV.slate, length: o.depth, span: o.w, eaveY: o.eave, pitch, alongZ: true, cx: x, cz: o.zFront - o.depth / 2,
    gableKey: "plaster", gableColor: CIV.wall, gableTimber: null, trim: CIV.red, overhang: 0.07, gableOverhang: 0.04,
  });
  const F = faceFrame(x, 0, o.zFront, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1));
  // ochre base cornice of the pediment
  kit.add("paint", box(o.w + 0.06, 0.035, 0.05), { pos: [0, o.eave + 0.0, 0.02], color: CIV.ochre, matrix: F });
  const bw = Math.min(0.56, o.w * 0.66);
  nameBoard(kit, deco, F, kind, 0, o.eave + 0.035 + bw * (120 / 504) / 2 + 0.03, bw);
  if (o.arms ?? true) {
    const s = Math.min(0.2, rise * 0.42);
    wappen(kit, deco, F, 0, o.eave + rise * 0.62, s);
  }
  finial(kit, x, o.eave + rise + 0.05, o.zFront + 0.02, 0.8);
  return { rise, ridge: o.eave + rise };
}

// ------------------------------------------------------------------ Schulhaus
function schulhaus(c: BCtx, deco: Deco, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const w = W - 0.5, d = D - 0.72, cz = -0.08, y0 = 0.1, f1 = 0.66, f2 = 0.58, H = f1 + f2;
  const F = civicBlock(kit, { w, d, h: H, cz });
  stringCourse(kit, w, d, y0 + f1, 0, cz);
  const st = civStyle(rnd);
  const F2 = boxFaces(w, d, y0 + f1, 0, cz);
  civicDoor(kit, F.front, 0);
  for (const x of [-0.48, 0.48]) { windowAt(kit, F.front, x, f1 * 0.55, st); windowAt(kit, F2.front, x, f2 * 0.52, st); }
  windowAt(kit, F2.front, 0, f2 * 0.52, st);
  civicWindows(kit, F.back, w, f1 * 0.55, 3, st); civicWindows(kit, F2.back, w, f2 * 0.52, 3, st);
  for (const f of [F.left, F.right]) civicWindows(kit, f, d, f1 * 0.55, 2, st);
  for (const f of [F2.left, F2.right]) civicWindows(kit, f, d, f2 * 0.52, 2, st);
  const eave = y0 + H;
  const roof = hipRoof(kit, snow, { w, d, eaveY: eave, cz, pitch: 0.95 });
  civicGable(c, deco, "schulhaus", { w: 0.82, eave, zFront: cz + d / 2, depth: 0.55 });
  bellCote(kit, snow, 0, roof.ridgeY - 0.04, cz, 1.05);
  c.chimneys.push(chimney(kit, snow, w * 0.3, cz - d * 0.22, roof.ridgeY - 0.35, roof.ridgeY + 0.1, "ashlar", CIV.stone2));
  // schoolyard: slate board, benches, a fence with a gate gap, a skipping chalk game is drawn elsewhere
  const fz = cz + d / 2;
  kit.add("wood", box(0.36, 0.24, 0.03, 0.01), { pos: [-0.62, 0.32, fz + 0.32], color: 0x5a3c26 });
  kit.add("paint", box(0.3, 0.18, 0.01), { pos: [-0.62, 0.33, fz + 0.34], color: 0x2e3a34 });
  for (const sx of [-0.78, -0.46]) kit.add("wood", box(0.025, 0.24, 0.025), { pos: [sx, 0.12, fz + 0.31], color: 0x5a3c26 });
  bench(kit, 0.6, fz + 0.3, 0, 0.36);
  fence(kit, -W / 2 + 0.1, D / 2 - 0.04, -0.28, D / 2 - 0.04, 0x8a5a3a);
  fence(kit, 0.28, D / 2 - 0.04, W / 2 - 0.1, D / 2 - 0.04, 0x8a5a3a);
  kit.add("paint", box(0.05, 0.3, 0.05), { pos: [-0.26, 0.15, D / 2 - 0.04], color: CIV.red });
  kit.add("paint", box(0.05, 0.3, 0.05), { pos: [0.26, 0.15, D / 2 - 0.04], color: CIV.red });
}

// ------------------------------------------------------------------ Kornhaus
function kornhaus(c: BCtx, deco: Deco, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const w = W - 0.45, d = D - 0.62, cz = -0.08, y0 = 0.16, fl = 0.46, H = fl * 3;
  const F = civicBlock(kit, { w, d, h: H, cz, y0 });
  for (let i = 1; i < 3; i++) stringCourse(kit, w, d, y0 + fl * i, 0, cz);
  // vents in the plinth (keep mice and damp out)
  for (const f of [boxFaces(w + 0.08, d + 0.08, 0, 0, cz).front, boxFaces(w + 0.08, d + 0.08, 0, 0, cz).back])
    for (const x of [-0.45, 0, 0.45]) kit.add("paint", box(0.12, 0.06, 0.01), { pos: [x, 0.09, 0.002], color: 0x1c1712, matrix: f });
  const vent = civStyle(rnd, { winW: 0.11, winH: 0.15, keystone: false, litChance: 0.15 });
  doorway(kit, F.front, -0.3, { w: 0.36, h: 0.4, col: CIV.door, frame: CIV.stone2, frameKey: "ashlar", double: true, steps: 1 });
  // loading hatches stacked over the door column on the right, vents elsewhere
  for (let i = 0; i < 3; i++) {
    const Fi = boxFaces(w, d, y0 + fl * i, 0, cz);
    if (i > 0) {
      kit.add("paint", box(0.24, 0.3, 0.025, 0.005), { pos: [0.38, fl * 0.48, 0.012], color: CIV.red, matrix: Fi.front });
      kit.add("ashlar", box(0.3, 0.035, 0.05), { pos: [0.38, fl * 0.48 - 0.17, 0.02], color: CIV.stone2, matrix: Fi.front });
    } else windowAt(kit, Fi.front, 0.38, fl * 0.55, vent);
    civicWindows(kit, Fi.back, w, fl * 0.55, 3, vent);
    civicWindows(kit, Fi.left, d, fl * 0.55, 2, vent);
    civicWindows(kit, Fi.right, d, fl * 0.55, 2, vent);
  }
  const F2 = boxFaces(w, d, y0 + fl, 0, cz), F3 = boxFaces(w, d, y0 + fl * 2, 0, cz);
  nameBoard(kit, deco, F2.front, "kornhaus", -0.2, fl * 0.5, 0.62);
  wappen(kit, deco, F3.front, -0.2, fl * 0.42, 0.24);
  const eave = y0 + H;
  const roof = hipRoof(kit, snow, { w, d, eaveY: eave, cz, pitch: 1.25 });
  // hoist dormer over the hatch column with beam, rope and a sack
  const zf = cz + d / 2;
  gableRoof(kit, snow, { key: "slate", color: CIV.slate, length: 0.5, span: 0.38, eaveY: eave, pitch: 1.3, alongZ: true, cx: 0.38, cz: zf - 0.25, gableKey: "plaster", gableColor: CIV.wall, gableTimber: null, trim: CIV.red, overhang: 0.06, gableOverhang: 0.05 });
  const Fd = faceFrame(0.38, eave, zf, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1));
  kit.add("paint", box(0.18, 0.17, 0.02), { pos: [0, 0.1, 0.012], color: CIV.red, matrix: Fd });
  kit.add("timber", box(0.05, 0.05, 0.42), { pos: [0.38, eave + 0.3, zf + 0.16], color: 0x4a3020 });
  kit.add("cloth", box(0.006, 0.62, 0.006), { pos: [0.38, eave - 0.02, zf + 0.34], color: 0xd8c8a0 });
  kit.add("cloth", sphere(0.07, 8, 6), { pos: [0.38, eave - 0.36, zf + 0.34], scale: [1, 1.3, 0.85], color: 0xe8dcc0 });
  finial(kit, 0, roof.ridgeY + 0.03, cz - (roof.ridgeY > 0 ? 0 : 0), 1.1);
  // ramp and sacks, a cart wheel
  kit.add("planks", box(0.4, 0.03, 0.34), { pos: [-0.3, 0.08, zf + 0.2], rot: [-0.35, 0, 0], color: 0x9a7650 });
  for (let i = 0; i < 5; i++) kit.add("cloth", sphere(0.07, 8, 6), { pos: [0.25 + (i % 3) * 0.13, 0.07 + Math.floor(i / 3) * 0.12, zf + 0.22 + rnd() * 0.05], scale: [1, 1.25, 0.85], color: 0xefe6d2 });
  kit.add("wood", new THREE.TorusGeometry(0.13, 0.02, 5, 14), { pos: [w / 2 + 0.06, 0.14, cz + 0.2], rot: [0, Math.PI / 2, 0.1], color: 0x6b4a2e });
}

// ------------------------------------------------------------------ Gerberei
function gerberei(c: BCtx, deco: Deco, W: number, D: number) {
  const { kit, snow, rnd } = c;
  // small stone house at the back left
  const hw = W * 0.5, hd = D * 0.46, hx = -W / 2 + hw / 2 + 0.1, hz = -D / 2 + hd / 2 + 0.08, f1 = 0.6;
  const F = civicBlock(kit, { w: hw, d: hd, h: f1, cx: hx, cz: hz });
  const st = civStyle(rnd, { winW: 0.13, winH: 0.2 });
  doorway(kit, F.front, -0.12, { w: 0.24, h: 0.42, col: CIV.door, frame: CIV.stone2, frameKey: "ashlar", steps: 1 });
  windowAt(kit, F.front, 0.22, f1 * 0.58, st);
  windowAt(kit, F.left, 0, f1 * 0.58, st);
  const roof = hipRoof(kit, snow, { w: hw, d: hd, eaveY: 0.1 + f1, cx: hx, cz: hz, pitch: 1.0 });
  c.chimneys.push(chimney(kit, snow, hx - hw * 0.25, hz - 0.05, roof.ridgeY - 0.3, roof.ridgeY + 0.08, "ashlar", CIV.stone2));
  nameBoard(kit, deco, F.front, "gerberei", 0.0, f1 - 0.06, 0.4);
  hangingSign(kit, deco, F.right, "gerberei", 0.12, 0.5, 0.3);
  // open drying shed at the back right, slate roof on red posts
  const sw = W * 0.4, sd = D * 0.46, sx = W / 2 - sw / 2 - 0.08, sz = hz, h = 0.55;
  for (const px of [-1, 1]) for (const pz of [-1, 1]) kit.add("paint", box(0.05, h, 0.05), { pos: [sx + px * (sw / 2 - 0.03), h / 2, sz + pz * (sd / 2 - 0.03)], color: CIV.red });
  gableRoof(kit, snow, { key: "slate", color: CIV.slate, length: sw, span: sd, eaveY: h, pitch: 0.7, cx: sx, cz: sz, gableKey: "wood", gableColor: 0x6a4a2e, gableTimber: null, overhang: 0.08, thick: 0.04, trim: CIV.red });
  for (let i = 0; i < 2; i++) {
    const x = sx - sw / 4 + i * sw / 2;
    kit.add("wood", box(0.28, 0.025, 0.025), { pos: [x, 0.46, sz], color: 0x5a3c26 });
    kit.add("cloth", box(0.22, 0.3, 0.01), { pos: [x, 0.29, sz], color: [0xb08060, 0x8a5a3a][i]! });
  }
  // hides stretched on frames in the yard
  for (let i = 0; i < 2; i++) {
    const x = sx - 0.12 + i * 0.3, z = sz + sd / 2 + 0.25;
    kit.add("wood", box(0.26, 0.022, 0.022), { pos: [x, 0.36, z], color: 0x5a3c26 });
    for (const s of [-1, 1]) kit.add("wood", box(0.022, 0.36, 0.022), { pos: [x + s * 0.12, 0.18, z], color: 0x5a3c26 });
    kit.add("cloth", box(0.2, 0.24, 0.008), { pos: [x, 0.22, z], color: [0xc09070, 0xa07050][i]! });
  }
  // tanning pits (Lohgruben) at the front: stone curbs with brown liquor
  for (let i = 0; i < 3; i++) {
    const x = -W / 2 + 0.32 + i * 0.4, z = D / 2 - 0.3;
    kit.add("ashlar", box(0.34, 0.08, 0.3, 0.01), { pos: [x, 0.04, z], color: CIV.stone2 });
    kit.add("water", box(0.27, 0.01, 0.23), { pos: [x, 0.075, z], color: [0x6a4a2a, 0x5a3a1e, 0x7a5a30][i]! });
  }
  kit.add("wood", sphere(0.18, 10, 6), { pos: [W / 2 - 0.22, -0.04, D / 2 - 0.22], scale: [1.3, 0.55, 1], color: 0x7a4a2a });
  barrel(kit, W / 2 - 0.12, 0.05, 0, 1); barrel(kit, W / 2 - 0.12, 0.22, 0, 0.9);
  void rnd;
}

// ------------------------------------------------------------------ Wassermühle
function wassermuehle(c: BCtx, deco: Deco, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const w = W - 0.75, d = D - 0.6, cx = -0.22, cz = -0.06, y0 = 0.1, f1 = 0.68, f2 = 0.56, H = f1 + f2;
  const F = civicBlock(kit, { w, d, h: H, cx, cz });
  stringCourse(kit, w, d, y0 + f1, cx, cz);
  const st = civStyle(rnd);
  const F2 = boxFaces(w, d, y0 + f1, cx, cz);
  civicDoor(kit, F.front, -0.12, 0.28, 0.48);
  windowAt(kit, F.front, 0.3, f1 * 0.55, st);
  civicWindows(kit, F2.front, w, f2 * 0.52, 2, st);
  for (const f of [F.left, F2.left, F.back, F2.back]) civicWindows(kit, f, d, 0.32, 2, st);
  windowAt(kit, F2.right, 0, f2 * 0.52, st);
  const eave = y0 + H;
  const roof = hipRoof(kit, snow, { w, d, eaveY: eave, cx, cz, pitch: 1.05 });
  civicGable(c, deco, "wassermuehle", { x: cx, w: 0.74, eave, zFront: cz + d / 2, depth: 0.5 });
  c.chimneys.push(chimney(kit, snow, cx - w * 0.3, cz - 0.12, roof.ridgeY - 0.4, roof.ridgeY + 0.08, "ashlar", CIV.stone2));
  // millstone, sacks
  kit.add("stone", cyl(0.16, 0.16, 0.06, 16), { pos: [cx - w / 2 - 0.05, 0.16, cz + 0.2], rot: [0, 0, Math.PI / 2 - 0.2], color: 0xa29a8e });
  for (let i = 0; i < 3; i++) kit.add("cloth", sphere(0.07, 10, 8), { pos: [cx + 0.2 + i * 0.12, 0.07, cz + d / 2 + 0.3], scale: [1, 1.25, 0.85], color: 0xefe6d2 });
  // big water wheel on the +X side with a red hub
  const wheel = new Kit(c.ctx, 0);
  const R = 0.6, wx = cx + w / 2 + 0.16;
  for (const s of [-1, 1]) wheel.add("wood", new THREE.TorusGeometry(R, 0.03, 6, 26), { pos: [s * 0.11, 0, 0], rot: [0, Math.PI / 2, 0], color: 0x6b4a2e });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    for (const s of [-1, 1]) wheel.add("wood", box(0.026, R * 2, 0.026), { pos: [s * 0.11, 0, 0], rot: [a, 0, 0], color: 0x5e3f26 });
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    wheel.add("wood", box(0.28, 0.15, 0.025), { pos: [0, Math.cos(a) * (R - 0.04), Math.sin(a) * (R - 0.04)], rot: [-a, 0, 0], color: 0x7d5434 });
  }
  wheel.add("paint", cyl(0.08, 0.08, 0.3, 12), { rot: [0, 0, Math.PI / 2], color: CIV.red });
  wheel.add("metal", cyl(0.04, 0.04, 0.36, 10), { rot: [0, 0, Math.PI / 2], color: 0x3a3a3a });
  const wg = wheel.build();
  const pivot = new THREE.Group();
  pivot.position.set(wx, 0.44, cz);
  pivot.add(wg);
  c.extra.push(pivot);
  c.anims.push((dt) => { wg.rotation.x -= dt * 0.7; });
  kit.add("ashlar", box(0.14, 0.14, 0.14), { pos: [cx + w / 2 + 0.03, 0.44, cz], color: CIV.stone2 });
  // stone race wall + flume to the top of the wheel + sluice board
  kit.add("ashlar", box(0.1, 0.26, D * 0.95), { pos: [wx + 0.22, 0.13, 0], color: CIV.stone2 });
  kit.add("wood", box(0.3, 0.06, 0.9), { pos: [wx, 0.44 + R + 0.12, cz - 0.5], color: 0x7a5232 });
  kit.add("water", box(0.22, 0.02, 0.88), { pos: [wx, 0.44 + R + 0.155, cz - 0.5], color: 0x5f8fa8 });
  for (const s of [-1, 1]) kit.add("wood", box(0.04, 0.44 + R + 0.1, 0.04), { pos: [wx + s * 0.14, (0.44 + R + 0.1) / 2, cz - 0.9], color: 0x5e3f26 });
  crate(kit, cx - w / 2 + 0.1, 0.06, cz + d / 2 + 0.2, 0.12, 0.3);
}

// ------------------------------------------------------------------ Badehaus
function badehaus(c: BCtx, deco: Deco, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const w = W - 0.5, d = D - 0.7, cz = -0.08, y0 = 0.1, f1 = 0.9;
  const F = civicBlock(kit, { w, d, h: f1, cz });
  const st = civStyle(rnd, { arched: true, winW: 0.18, winH: 0.34, surround: CIV.ochre, litChance: 0.9 });
  civicDoor(kit, F.front, 0, 0.3, 0.5);
  for (const x of [-0.46, 0.46]) windowAt(kit, F.front, x, f1 * 0.5, st);
  civicWindows(kit, F.back, w, f1 * 0.5, 3, st);
  for (const f of [F.left, F.right]) civicWindows(kit, f, d, f1 * 0.5, 2, st);
  const eave = y0 + f1;
  const roof = hipRoof(kit, snow, { w, d, eaveY: eave, cz, pitch: 0.8 });
  civicGable(c, deco, "badehaus", { w: 0.82, eave, zFront: cz + d / 2, depth: 0.5, pitch: 1.0 });
  // roof lantern for the steam + two chimneys
  const ly = roof.ridgeY - 0.05;
  kit.add("ashlar", box(0.3, 0.18, 0.22, 0.01), { pos: [0, ly + 0.09, cz], color: CIV.stone });
  for (const s of [-1, 1]) kit.add("paint", box(0.2, 0.08, 0.01), { pos: [0, ly + 0.1, cz + s * 0.112], color: 0x1c1712 });
  kit.add("slate", new THREE.ConeGeometry(0.24, 0.16, 4), { pos: [0, ly + 0.26, cz], rot: [0, Math.PI / 4, 0], scale: [1.2, 1, 0.9], color: CIV.slate });
  finial(kit, 0, ly + 0.33, cz, 0.9);
  c.chimneys.push(new THREE.Vector3(0, ly + 0.2, cz));
  c.chimneys.push(chimney(kit, snow, -w * 0.32, cz - 0.1, roof.ridgeY - 0.3, roof.ridgeY + 0.12, "ashlar", CIV.stone2));
  c.chimneys.push(chimney(kit, snow, w * 0.32, cz - 0.1, roof.ridgeY - 0.3, roof.ridgeY + 0.12, "ashlar", CIV.stone2));
  // stone trough with water, buckets, towels on a line, bench
  const fz = cz + d / 2;
  kit.add("ashlar", box(0.5, 0.15, 0.2, 0.01), { pos: [-0.55, 0.075, fz + 0.32], color: CIV.stone2 });
  kit.add("water", box(0.44, 0.01, 0.14), { pos: [-0.55, 0.145, fz + 0.32], color: 0x6a9ab8 });
  for (let i = 0; i < 2; i++) kit.add("wood", cyl(0.05, 0.04, 0.09, 10), { pos: [0.45 + i * 0.13, 0.045, fz + 0.3], color: 0x7a5232 });
  for (const s of [-1, 1]) kit.add("wood", box(0.02, 0.4, 0.02), { pos: [0.55 + s * 0.22, 0.2, fz + 0.42], color: 0x5a3c26 });
  kit.add("cloth", box(0.44, 0.004, 0.004), { pos: [0.55, 0.38, fz + 0.42], color: 0xd8d0b8 });
  for (let i = 0; i < 3; i++) kit.add("cloth", box(0.1, 0.16, 0.005), { pos: [0.41 + i * 0.14, 0.3, fz + 0.42], color: [0xf0ece0, 0xe8c8b0, 0xf0ece0][i]! });
  bench(kit, -0.55, fz + 0.56, 0, 0.4);
}

// ------------------------------------------------------------------ Bücherei
function buecherei(c: BCtx, deco: Deco, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const w = W - 0.5, d = D - 0.66, cz = -0.06, y0 = 0.1, f1 = 1.12;
  const F = civicBlock(kit, { w, d, h: f1, cz });
  const st = civStyle(rnd, { arched: true, winW: 0.15, winH: 0.46, litChance: 0.9 });
  civicDoor(kit, F.front, 0, 0.3, 0.52);
  for (const x of [-0.46, 0.46]) windowAt(kit, F.front, x, 0.55, st);
  civicWindows(kit, F.back, w, 0.55, 3, st);
  for (const f of [F.left, F.right]) civicWindows(kit, f, d, 0.55, 2, st);
  // an open book carved over the door, between the door arch and the cornice
  kit.add("paint", box(0.11, 0.08, 0.02), { pos: [-0.058, 0.83, 0.012], rot: [0, 0, -0.12], color: 0xf4ecd4, matrix: F.front });
  kit.add("paint", box(0.11, 0.08, 0.02), { pos: [0.058, 0.83, 0.012], rot: [0, 0, 0.12], color: 0xf4ecd4, matrix: F.front });
  kit.add("paint", box(0.012, 0.09, 0.025), { pos: [0, 0.82, 0.015], color: CIV.red, matrix: F.front });
  const eave = y0 + f1;
  const roof = hipRoof(kit, snow, { w, d, eaveY: eave, cz, pitch: 1.05 });
  civicGable(c, deco, "buecherei", { w: 0.84, eave, zFront: cz + d / 2, depth: 0.5 });
  c.chimneys.push(chimney(kit, snow, w * 0.3, cz - 0.1, roof.ridgeY - 0.3, roof.ridgeY + 0.1, "ashlar", CIV.stone2));
  lantern(kit, F.front, -0.26, 0.6); lantern(kit, F.front, 0.26, 0.6);
  bench(kit, 0.55, cz + d / 2 + 0.3, 0, 0.36);
}

// ------------------------------------------------------------------ Spital
function spital(c: BCtx, deco: Deco, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const w = W - 0.36, d = D - 0.8, cz = -0.14, y0 = 0.1, f1 = 0.74, f2 = 0.46, H = f1 + f2;
  const F = civicBlock(kit, { w, d, h: H, cz });
  stringCourse(kit, w, d, y0 + f1, 0, cz);
  const st = civStyle(rnd, { shutterCol: 0x3e6a5a, litChance: 0.85 });
  const F2 = boxFaces(w, d, y0 + f1, 0, cz);
  civicDoor(kit, F.front, 0, 0.3, 0.5);
  for (const x of [-0.6, -0.34, 0.34, 0.6]) windowAt(kit, F.front, x, f1 * 0.55, st);
  for (const x of [-0.6, -0.34, 0.34, 0.6]) windowAt(kit, F2.front, x, f2 * 0.5, { ...st, winH: 0.18 });
  civicWindows(kit, F.back, w, f1 * 0.55, 4, st);
  for (const f of [F.left, F.right]) civicWindows(kit, f, d, f1 * 0.55, 1, st);
  // red cross roundels on both short sides
  for (const f of [F2.left, F2.right]) {
    kit.add("paint", cyl(0.11, 0.11, 0.015, 18), { pos: [0, f2 * 0.5, 0.008], rot: [Math.PI / 2, 0, 0], color: CIV.white, matrix: f });
    kit.add("paint", box(0.045, 0.15, 0.01), { pos: [0, f2 * 0.5, 0.02], color: 0xc0302a, matrix: f });
    kit.add("paint", box(0.15, 0.045, 0.01), { pos: [0, f2 * 0.5, 0.02], color: 0xc0302a, matrix: f });
  }
  const eave = y0 + H;
  const roof = hipRoof(kit, snow, { w, d, eaveY: eave, cz, pitch: 1.0 });
  civicGable(c, deco, "spital", { w: 0.8, eave, zFront: cz + d / 2, depth: 0.5 });
  bellCote(kit, snow, -w * 0.25, roof.ridgeY - 0.04, cz, 0.85);
  c.chimneys.push(chimney(kit, snow, w * 0.3, cz - 0.08, roof.ridgeY - 0.3, roof.ridgeY + 0.1, "ashlar", CIV.stone2));
  // herb garden with a low fence and a bench
  const gz = cz + d / 2;
  for (let i = 0; i < 7; i++) kit.add("foliage", sphere(0.06, 6, 5), { pos: [-0.75 + i * 0.25, 0.04, gz + 0.36], scale: [1, 0.7, 1], color: [0x5a8a4a, 0x7a9a5a, 0x8aa06a, 0x6a8a5a, 0x9ab07a, 0x5a7a4a, 0x7a8a4a][i]! });
  fence(kit, -W / 2 + 0.08, D / 2 - 0.03, -0.25, D / 2 - 0.03, 0xa08060);
  fence(kit, 0.25, D / 2 - 0.03, W / 2 - 0.08, D / 2 - 0.03, 0xa08060);
  bench(kit, 0.7, gz + 0.16, 0, 0.36);
}

// ------------------------------------------------------------------ Rathaus
function rathaus(c: BCtx, deco: Deco, W: number, D: number) {
  const { kit, snow, rnd } = c;
  const w = W - 0.5, d = D - 0.62, cz = -0.06, y0 = 0.12, f1 = 0.62, f2 = 0.66;
  // open arcade ground floor (market hall): stone piers with round arches on the front and the sides
  kit.add("ashlar", box(w + 0.12, 0.14, d + 0.12, 0.015), { pos: [0, 0.05, cz], color: CIV.plinth });
  const n = 5;
  const step = w / n;
  for (let i = 0; i <= n; i++) {
    const x = -w / 2 + i * step;
    kit.add("ashlar", box(0.12, f1, 0.12, 0.01), { pos: [x, y0 + f1 / 2, cz + d / 2 - 0.06], color: CIV.stone });
    kit.add("paint", box(0.13, 0.035, 0.13), { pos: [x, y0 + f1 - 0.17, cz + d / 2 - 0.06], color: CIV.ochre });
  }
  const Fa = boxFaces(w, d, y0, 0, cz);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * step, r = step / 2 - 0.06;
    kit.add("ashlar", new THREE.TorusGeometry(r + 0.02, 0.035, 5, 12, Math.PI), { pos: [x, f1 - 0.17, -0.02], color: CIV.stone2, matrix: Fa.front });
    // spandrel wall above the arch
    kit.add("ashlar", box(step, 0.17 - 0.0, 0.1), { pos: [x, f1 - 0.085 + 0.0, -0.05], color: CIV.stone, matrix: Fa.front });
  }
  for (const f of [Fa.left, Fa.right]) {
    kit.add("ashlar", box(d, 0.17, 0.1), { pos: [0, f1 - 0.085, -0.05], color: CIV.stone, matrix: f });
    kit.add("ashlar", new THREE.TorusGeometry(d / 2 - 0.12, 0.035, 5, 12, Math.PI), { pos: [0, f1 - 0.17, -0.02], color: CIV.stone2, matrix: f });
    kit.add("ashlar", box(0.12, f1, 0.12, 0.01), { pos: [-d / 2 + 0.06, f1 / 2, -0.06], color: CIV.stone, matrix: f });
  }
  // back half: closed stair room with a door
  const bd = d * 0.45;
  const Fb = civicBlock(kit, { w: w - 0.1, d: bd, h: f1, cz: cz - d / 2 + bd / 2, y0, plinth: false, band: false });
  civicDoor(kit, Fb.front, 0, 0.28, 0.46);
  windowAt(kit, Fb.front, -0.6, f1 * 0.55, civStyle(rnd));
  windowAt(kit, Fb.front, 0.6, f1 * 0.55, civStyle(rnd));
  // council floor
  const y1 = y0 + f1;
  kit.add("paint", box(w + 0.08, 0.05, d + 0.08, 0.008), { pos: [0, y1 + 0.025, cz], color: CIV.red });
  const F2 = civicBlock(kit, { w: w + 0.04, d: d + 0.04, h: f2, cz, y0: y1 + 0.05, plinth: false });
  const st = civStyle(rnd, { winH: 0.3, litChance: 0.9 });
  const xs = [-0.95, -0.58, 0.58, 0.95].map((x) => x * (w / 2.5));
  for (const x of xs) windowAt(kit, F2.front, x, f2 * 0.52, st);
  windowAt(kit, F2.front, 0, f2 * 0.52, { ...st, winW: 0.2, winH: 0.36 });
  civicWindows(kit, F2.back, w, f2 * 0.52, 5, st);
  for (const f of [F2.left, F2.right]) civicWindows(kit, f, d, f2 * 0.52, 2, st);
  // banners between the windows
  for (const x of [-0.77, 0.77]) facadeBanner(kit, deco, F2.front, x * (w / 2.5), f2 - 0.08, 0.11, 0.38, x);
  // little balcony in front of the middle window
  kit.add("ashlar", box(0.46, 0.04, 0.16, 0.008), { pos: [0, 0.03, 0.08], color: CIV.stone2, matrix: F2.front });
  for (let i = 0; i <= 6; i++) kit.add("metal", box(0.01, 0.14, 0.01), { pos: [-0.21 + i * 0.07, 0.11, 0.15], color: CIV.iron, matrix: F2.front });
  kit.add("metal", box(0.46, 0.015, 0.015), { pos: [0, 0.18, 0.15], color: CIV.iron, matrix: F2.front });
  const eave = y1 + 0.05 + f2;
  const roof = hipRoof(kit, snow, { w: w + 0.04, d: d + 0.04, eaveY: eave, cz, pitch: 1.1 });
  civicGable(c, deco, "rathaus", { w: 0.95, eave, zFront: cz + (d + 0.04) / 2, depth: 0.55, pitch: 1.1 });
  // clock tower on the ridge (behind the gable): square stone shaft, clock faces, open bell stage, slate spire, flag
  const tx = 0, tz = cz - 0.08, tb = roof.ridgeY - 0.35, ts = 0.34, th = 0.5;
  kit.add("plaster", box(ts, th, ts, 0.01), { pos: [tx, tb + th / 2, tz], color: CIV.wall });
  quoins(kit, ts, ts, tb + 0.05, th - 0.05, tx, tz);
  const Ft = boxFaces(ts, ts, tb, tx, tz);
  // [Optik2] the clock face itself is the endowment „Ratsuhr“ (geld3d.ts puts it on the tower front: rathausClockSpot);
  // until then the tower shows the coat of arms on the sides and blind round windows
  for (const f of [Ft.left, Ft.right]) wappen(kit, deco, f, 0, th * 0.6, 0.18);
  for (const f of [Ft.front, Ft.back]) kit.add("paint", cyl(0.075, 0.075, 0.012, 14), { pos: [0, th * 0.62, 0.004], rot: [Math.PI / 2, 0, 0], color: 0x2a2420, matrix: f });
  const by = tb + th;
  kit.add("paint", box(ts + 0.05, 0.04, ts + 0.05), { pos: [tx, by, tz], color: CIV.ochre });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.add("ashlar", box(0.06, 0.24, 0.06), { pos: [tx + sx * (ts / 2 - 0.03), by + 0.14, tz + sz * (ts / 2 - 0.03)], color: CIV.stone });
  bell(kit, tx, by + 0.24, tz, 1.1);
  kit.add("paint", box(ts + 0.06, 0.04, ts + 0.06), { pos: [tx, by + 0.27, tz], color: CIV.red });
  const sy = by + 0.29;
  kit.add("slate", new THREE.ConeGeometry(ts * 0.78, 0.55, 4), { pos: [tx, sy + 0.275, tz], rot: [0, Math.PI / 4, 0], color: CIV.slate });
  snow.add("snow", new THREE.ConeGeometry(ts * 0.76, 0.26, 4, 1, true), { pos: [tx, sy + 0.18, tz], rot: [0, Math.PI / 4, 0], color: 0xffffff });
  flagPole(kit, deco, tx, sy + 0.5, tz, 0.4, 0, 0.3, 0.2, R_PENNANT, 1.3);
  // flag poles at both front corners
  const fz = cz + d / 2 + 0.2;
  flagPole(kit, deco, -w / 2 - 0.05, 0, fz, 1.75, 0.2, 0.42, 0.28, R_FLAG, 0);
  flagPole(kit, deco, w / 2 + 0.05, 0, fz, 1.75, 0.2, 0.42, 0.28, R_FLAG, 2.1);
  for (const s of [-1, 1]) kit.add("ashlar", box(0.12, 0.08, 0.12, 0.01), { pos: [s * (w / 2 + 0.05), 0.04, fz], color: CIV.stone2 });
  lantern(kit, Fa.front, -w / 2 + 0.02, 0.42); lantern(kit, Fa.front, w / 2 - 0.02, 0.42);
  bench(kit, -0.4, cz - d / 2 + bd + 0.18, 0, 0.4); bench(kit, 0.4, cz - d / 2 + bd + 0.18, 0, 0.4);
}

/** [Optik2] local spot (building frame, front = +Z) of the clock on the town hall tower, for the endowment „Ratsuhr“ */
export function rathausClockSpot(W: number, D: number): { y: number; z: number; r: number } {
  const w = W - 0.5 + 0.04, d = D - 0.62 + 0.04;
  const ridge = 0.12 + 0.62 + 0.05 + 0.66 + (Math.min(w, d) / 2) * 1.1;
  return { y: ridge - 0.04, z: -0.06 - 0.08 + 0.17 + 0.012, r: 0.1 };
}
