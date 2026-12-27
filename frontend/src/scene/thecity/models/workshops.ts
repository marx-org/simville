// [Wirtschaft] 3D models of the workshops the Dorfrat can build (server/economy.ts registers them as buildings, 2×2):
//   brickworks — Ziegelei: open drying shed with rows of green bricks, round brick kiln with chimney, stacks of fired bricks, clay pit
//   limekiln   — Kalkbrennerei: stone shaft kiln built into a slope, lime pile, stone heap, small hut
//   glassworks — Glashütte: low workshop with a domed glass furnace and glowing port, wood stack, sand heap
// Local frame as in kinds.ts: origin = footprint centre on the ground, front (+Z) faces the door, footprint W × D.
import * as THREE from "three";
import type { BuildingKind } from "../protocol.ts";
import { box, cyl, lathe, sphere } from "./kit.ts";
import { barrel, boxFaces, chimney, crate, door, gableRoof, lantern } from "./parts.ts";
import type { BCtx } from "./kinds.ts";

export function isWorkshopKind(k: BuildingKind): boolean { return k === "brickworks" || k === "limekiln" || k === "glassworks"; }

export function buildWorkshop(kind: BuildingKind, c: BCtx, W: number, D: number) {
  if (kind === "brickworks") return brickworks(c, W, D);
  if (kind === "limekiln") return limekiln(c, W, D);
  return glassworks(c, W, D);
}

function brickStack(c: BCtx, x: number, z: number, rows: number, cols: number, layers: number, col: number) {
  for (let l = 0; l < layers; l++) for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const along = l % 2 === 0;
    c.kit.add("brick", box(along ? 0.1 : 0.05, 0.035, along ? 0.05 : 0.1), { pos: [x + (i - (cols - 1) / 2) * 0.11, 0.02 + l * 0.037, z + (j - (rows - 1) / 2) * 0.11], color: col });
  }
}

// ---------------------------------------------------------------- Ziegelei
function brickworks(c: BCtx, W: number, D: number) {
  const { kit, snow } = c;
  // drying shed (Trockenschuppen): roof on posts over the back half, green bricks in rows beneath
  const sw = W * 0.9, sd = D * 0.42, sz = -D / 2 + sd / 2 + 0.05, h = 0.5;
  for (const sx of [-1, 0, 1]) for (const zz of [-1, 1]) kit.add("timber", box(0.05, h, 0.05), { pos: [sx * sw / 2 * 0.95, h / 2, sz + zz * sd / 2], color: 0x5a3c26 });
  gableRoof(kit, snow, { key: "thatch", color: 0xb89a5a, length: sw + 0.1, span: sd + 0.1, eaveY: h, pitch: 0.7, cx: 0, cz: sz, gableKey: "wood", gableColor: 0x7a5232, gableTimber: null, overhang: 0.1, thick: 0.05 });
  for (let r = 0; r < 3; r++) brickStack(c, -sw / 2 + 0.3 + r * 0.42, sz, 2, 3, 2, 0x9a7a5a); // unfired (grey-brown)
  // round kiln (Feldbrandofen) at the front left with a short chimney
  const kx = -W / 2 + 0.42, kz = D / 2 - 0.42;
  kit.add("brick", lathe([[0.34, 0], [0.33, 0.3], [0.27, 0.48], [0.14, 0.58], [0, 0.6]], 16), { pos: [kx, 0, kz], color: 0xa4553a });
  kit.add("paint", box(0.16, 0.16, 0.02), { pos: [kx, 0.1, kz + 0.33], color: 0x1a0f0a });
  c.chimneys.push(chimney(kit, snow, kx + 0.08, kz - 0.05, 0.45, 0.85, "brick", 0x8e4a32));
  // fired bricks stacked by the door, red
  brickStack(c, W / 2 - 0.35, D / 2 - 0.3, 2, 2, 4, 0xb45a3a);
  brickStack(c, W / 2 - 0.35, D / 2 - 0.62, 2, 2, 3, 0xa8503a);
  // clay heap and a mould table
  kit.add("stone", sphere(0.2, 10, 6), { pos: [0.05, -0.04, D / 2 - 0.15], scale: [1.3, 0.55, 1], color: 0x8a5a3a });
  kit.add("wood", box(0.34, 0.03, 0.18), { pos: [0.1, 0.26, 0.15], color: 0x7a5232 });
  for (const s of [-1, 1]) kit.add("wood", box(0.03, 0.25, 0.03), { pos: [0.1 + s * 0.15, 0.125, 0.15], color: 0x5a3c26 });
  barrel(kit, 0.45, D / 2 - 0.1, 0, 1);
  const F = boxFaces(sw, sd, 0, 0, sz);
  lantern(kit, F.front, 0, 0.42);
}

// ---------------------------------------------------------------- Kalkbrennerei
function limekiln(c: BCtx, W: number, D: number) {
  const { kit, snow } = c;
  // stone shaft kiln (Schachtofen): square tower, tapering, with an arched draw hole at the front
  const kx = 0.1, kz = -0.15;
  kit.add("stone", box(0.85, 0.7, 0.85, 0.04), { pos: [kx, 0.35, kz], color: 0x9a948a });
  kit.add("stone", box(0.68, 0.35, 0.68, 0.03), { pos: [kx, 0.87, kz], color: 0x8f897e });
  kit.add("paint", cyl(0.2, 0.2, 0.01, 12), { pos: [kx, 1.05, kz], color: 0x2a221c });
  kit.add("stone", box(0.3, 0.3, 0.06), { pos: [kx, 0.17, kz + 0.43], color: 0x7a746a });
  kit.add("paint", box(0.18, 0.2, 0.02), { pos: [kx, 0.14, kz + 0.465], color: 0x120c08 });
  c.chimneys.push(new THREE.Vector3(kx, 1.08, kz));
  // white lime heap and a pile of limestone
  kit.add("plaster", sphere(0.22, 10, 6), { pos: [W / 2 - 0.3, -0.05, D / 2 - 0.25], scale: [1.2, 0.6, 1], color: 0xf2efe6 });
  for (let i = 0; i < 9; i++) kit.add("stone", new THREE.DodecahedronGeometry(0.06 + c.rnd() * 0.04, 0), { pos: [-W / 2 + 0.3 + (i % 3) * 0.13, 0.05 + Math.floor(i / 3) * 0.05, D / 2 - 0.3 + (c.rnd() - 0.5) * 0.12], rot: [c.rnd() * 3, c.rnd() * 3, 0], color: 0xc8c2b4 });
  // a small lean-to hut at the back left
  const hx = -W / 2 + 0.32, hz = -D / 2 + 0.3;
  kit.add("wood", box(0.5, 0.36, 0.42, 0.01), { pos: [hx, 0.18, hz], color: 0x7a5a3a });
  gableRoof(kit, snow, { key: "wood", color: 0x6a4a30, length: 0.56, span: 0.48, eaveY: 0.36, pitch: 0.8, cx: hx, cz: hz, gableKey: "wood", gableColor: 0x7a5232, gableTimber: null, overhang: 0.06, thick: 0.04 });
  const F = boxFaces(0.5, 0.42, 0, hx, hz);
  door(kit, F.front, 0, 0.16, 0.28, 0x5b3a22, 0x3f2a1d);
  // wheelbarrow-ish wood stack for the fire, sacks of lime
  for (let i = 0; i < 6; i++) kit.add("wood", cyl(0.04, 0.04, 0.4, 6), { pos: [W / 2 - 0.25, 0.04 + Math.floor(i / 3) * 0.08, -D / 2 + 0.3 + (i % 3) * 0.09], rot: [0, 0, Math.PI / 2], color: 0x7d5434 });
  for (let i = 0; i < 3; i++) kit.add("cloth", sphere(0.08, 8, 6), { pos: [0.55 - i * 0.17, 0.08, D / 2 - 0.05], scale: [0.9, 1.15, 0.85], color: 0xe6e0d0 });
}

// ---------------------------------------------------------------- Glashütte
function glassworks(c: BCtx, W: number, D: number) {
  const { kit, snow } = c;
  // the hut: low timber walls, steep roof with a smoke hole, wide door
  const hw = W * 0.86, hd = D * 0.7, hz = -D / 2 + hd / 2 + 0.05, h = 0.55;
  kit.add("stone", box(hw + 0.06, 0.08, hd + 0.06), { pos: [0, 0.03, hz], color: 0x8f877a });
  kit.add("wood", box(hw, h, hd, 0.015), { pos: [0, h / 2 + 0.06, hz], color: 0x6e4a2e });
  gableRoof(kit, snow, { key: "roof", color: 0x5a4636, length: hw + 0.08, span: hd + 0.08, eaveY: h + 0.06, pitch: 1.0, cx: 0, cz: hz, gableKey: "wood", gableColor: 0x6e4a2e, gableTimber: null, overhang: 0.1, thick: 0.05 });
  const F = boxFaces(hw + 0.02, hd + 0.02, 0.06, 0, hz);
  door(kit, F.front, -hw * 0.2, 0.3, 0.44, 0x5b3a22, 0x3f2a1d);
  kit.add("glassLit", box(0.18, 0.14, 0.02), { pos: [hw * 0.22, 0.42, hz + hd / 2 + 0.012], color: 0xffc070 }); // glowing window: the furnace inside
  c.chimneys.push(chimney(kit, snow, 0.15, hz, h, h + 0.75, "brick", 0x9a5a3e));
  // the domed furnace outside at the side (Hafenofen) with a glowing port
  const fx = W / 2 - 0.2, fz = D / 2 - 0.3;
  kit.add("brick", lathe([[0.26, 0], [0.26, 0.18], [0.2, 0.34], [0.1, 0.42], [0, 0.44]], 14), { pos: [fx, 0, fz], color: 0xa0603e });
  kit.add("glow", sphere(0.05, 8, 6), { pos: [fx, 0.16, fz + 0.24], color: 0xffa040 });
  // sand heap, wood stack, crate of glass panes
  kit.add("stone", sphere(0.2, 10, 6), { pos: [-W / 2 + 0.25, -0.05, D / 2 - 0.2], scale: [1.2, 0.5, 1], color: 0xe0d0a0 });
  for (let i = 0; i < 8; i++) kit.add("wood", cyl(0.04, 0.04, 0.45, 6), { pos: [-W / 2 + 0.1, 0.04 + Math.floor(i / 4) * 0.08, -D / 2 + 0.25 + (i % 4) * 0.09], rot: [0, 0, Math.PI / 2], color: 0x7d5434 });
  crate(kit, 0.15, 0, D / 2 - 0.05, 0.12, 0.3);
  kit.add("glassLit", box(0.1, 0.12, 0.01), { pos: [0.15, 0.2, D / 2 - 0.05], color: 0xbfe0e8 });
}
