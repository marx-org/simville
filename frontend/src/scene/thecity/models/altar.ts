// [Wesen] 3D model of the altar of the higher being (server/wesen.ts, BuildingKind "altar", footprint 2×2):
//   tier 1 Steinhaufen — a cairn of field stones with a single candle
//   tier 2 Schrein     — a small wooden wayside shrine on a post, candles inside, offerings and a ring of stones
//   tier 3 Altar       — a stone altar table on a step, candles, bowls with offerings, a standing stone behind
//   tier 4 Tempel      — a small open temple: stepped platform, six columns, stone roof, altar block inside
//   ruine              — toppled stones / broken columns, dark and mossy, no light
//   b.construction < 1 — the previous tier plus a pile of building material
// Local frame as in kinds.ts: origin = footprint centre on the ground, front (+Z) faces the door.
import * as THREE from "three";
import type { Building } from "../protocol.ts";
import { box, cyl, sphere } from "./kit.ts";
import { gableRoof } from "./parts.ts";
import type { BCtx } from "./kinds.ts";

const STONE = 0x8d877c, DARK = 0x5d5a52, MOSS = 0x5a6a40, WOOD = 0x6e4a2e, CANDLE = 0xefe6cc, FLAME = 0xffc060;

function stone(c: BCtx, x: number, y: number, z: number, r: number, col = STONE) {
  c.kit.add("stone", new THREE.DodecahedronGeometry(r, 0), { pos: [x, y, z], rot: [c.rnd() * 3, c.rnd() * 3, c.rnd() * 3], scale: [1, 0.75 + c.rnd() * 0.3, 1], color: col });
}
function candle(c: BCtx, x: number, y: number, z: number, h = 0.08) {
  c.kit.add("paint", cyl(0.016, 0.018, h, 6), { pos: [x, y + h / 2, z], color: CANDLE, detail: true });
  c.kit.add("glow", sphere(0.014, 6, 4), { pos: [x, y + h + 0.016, z], scale: [1, 1.6, 1], color: FLAME, detail: true });
}
function offering(c: BCtx, x: number, y: number, z: number) {
  c.kit.add("wood", cyl(0.05, 0.035, 0.025, 8), { pos: [x, y + 0.012, z], color: 0x7a5232, detail: true });
  c.kit.add("paint", sphere(0.03, 6, 4), { pos: [x, y + 0.035, z], scale: [1.2, 0.7, 1], color: c.rnd() < 0.5 ? 0xc89a5a : 0xb84a3a, detail: true });
}

function cairn(c: BCtx, s = 1, lit = true) {
  const rings = [[6, 0.24, 0.07], [4, 0.15, 0.06], [2, 0.07, 0.05]] as const;
  let y = 0.04;
  for (const [n, rad, r] of rings) {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + c.rnd(); stone(c, Math.cos(a) * rad * s, y, Math.sin(a) * rad * s, r * s); }
    y += r * 1.35 * s;
  }
  stone(c, 0, y + 0.02, 0, 0.05 * s, 0x9a948a);
  if (lit) { candle(c, 0.14 * s, 0, 0.3 * s); offering(c, -0.16 * s, 0, 0.3 * s); }
}

function shrine(c: BCtx) {
  const { kit, snow } = c;
  // ring of stones and the cairn behind it, then the post shrine in front
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; stone(c, Math.cos(a) * 0.62, 0.02, Math.sin(a) * 0.55, 0.05); }
  kit.add("wood", box(0.07, 0.42, 0.07), { pos: [0, 0.21, 0], color: WOOD });
  kit.add("planks", box(0.32, 0.26, 0.22, 0.01), { pos: [0, 0.55, 0], color: 0x7a5534 });
  kit.add("paint", box(0.24, 0.18, 0.01), { pos: [0, 0.55, 0.112], color: 0x1c140c }); // open front
  gableRoof(kit, snow, { key: "shingle", color: 0x5a4636, length: 0.38, span: 0.3, eaveY: 0.68, pitch: 1.0, cx: 0, cz: 0, gableKey: "wood", gableColor: WOOD, gableTimber: null, overhang: 0.06, thick: 0.03 });
  kit.add("glow", sphere(0.03, 8, 6), { pos: [0, 0.52, 0.06], scale: [1, 1.5, 1], color: FLAME }); // candle inside
  kit.add("wood", box(0.4, 0.03, 0.18), { pos: [0, 0.03, 0.4], color: 0x6a4a30 }); // offering board
  offering(c, -0.1, 0.045, 0.4); offering(c, 0.1, 0.045, 0.42);
  candle(c, 0.3, 0, 0.35); candle(c, -0.32, 0, 0.3, 0.06);
  cairn(c, 0.55, false);
}

function stoneAltar(c: BCtx) {
  const { kit } = c;
  kit.add("ashlar", box(1.1, 0.08, 0.8, 0.01), { pos: [0, 0.04, 0.05], color: 0x9a948a }); // step
  kit.add("ashlar", box(0.62, 0.34, 0.36, 0.02), { pos: [0, 0.25, 0], color: 0xa8a294 }); // altar block
  kit.add("ashlar", box(0.72, 0.05, 0.44, 0.01), { pos: [0, 0.445, 0], color: 0xb0aa9c }); // table slab
  // standing stone behind
  kit.add("stone", box(0.22, 0.85, 0.14, 0.04), { pos: [0, 0.42, -0.55], rot: [0.04, 0.1, 0.03], color: 0x7d786e });
  for (const x of [-0.24, -0.08, 0.1, 0.25]) candle(c, x, 0.47, -0.1 + c.rnd() * 0.06, 0.06 + c.rnd() * 0.06);
  offering(c, -0.15, 0.47, 0.1); offering(c, 0.16, 0.47, 0.12);
  for (let i = 0; i < 4; i++) candle(c, -0.45 + i * 0.3, 0.08, 0.38, 0.05);
  for (let i = 0; i < 6; i++) stone(c, -0.75 + c.rnd() * 1.5, 0.02, -0.75 + c.rnd() * 0.2, 0.05);
}

function temple(c: BCtx, W: number, D: number) {
  const { kit, snow } = c;
  const w = Math.min(W, 2) * 0.82, d = Math.min(D, 2) * 0.82;
  kit.add("ashlar", box(w + 0.16, 0.07, d + 0.16, 0.01), { pos: [0, 0.035, 0], color: 0x99938a });
  kit.add("ashlar", box(w, 0.07, d, 0.01), { pos: [0, 0.105, 0], color: 0xa8a294 });
  const colH = 0.82, y0 = 0.14;
  for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) {
    const x = sx * (w / 2 - 0.08), z = sz * (d / 2 - 0.08);
    kit.add("ashlar", cyl(0.05, 0.055, colH, 10), { pos: [x, y0 + colH / 2, z], color: 0xd8d2c2 });
    kit.add("ashlar", box(0.13, 0.04, 0.13), { pos: [x, y0 + colH + 0.02, z], color: 0xc8c2b2 });
  }
  kit.add("ashlar", box(w + 0.04, 0.06, d + 0.04, 0.01), { pos: [0, y0 + colH + 0.07, 0], color: 0xc0baaa }); // architrave
  gableRoof(kit, snow, { key: "slate", color: 0x6e6a64, length: d + 0.14, span: w + 0.14, eaveY: y0 + colH + 0.1, pitch: 0.42, cx: 0, cz: 0, gableKey: "ashlar", gableColor: 0xc8c2b2, gableTimber: null, overhang: 0.06, thick: 0.05, alongZ: true });
  // altar block inside with candles + a golden bowl
  kit.add("ashlar", box(0.36, 0.26, 0.24, 0.02), { pos: [0, y0 + 0.13, -0.1], color: 0xb8b2a4 });
  kit.add("gold", cyl(0.07, 0.04, 0.04, 12), { pos: [0, y0 + 0.28, -0.1], color: 0xd8b050 });
  kit.add("glow", sphere(0.04, 8, 6), { pos: [0, y0 + 0.33, -0.1], color: 0xffe0a0 });
  for (const x of [-0.13, 0.13]) candle(c, x, y0 + 0.26, -0.15, 0.07);
  for (const x of [-0.3, 0.3]) candle(c, x, 0.14, d / 2 - 0.05, 0.06);
  offering(c, -0.12, 0.14, d / 2 - 0.12); offering(c, 0.12, 0.14, d / 2 - 0.1);
}

function ruin(c: BCtx, stufe: number, W: number, D: number) {
  const { kit } = c;
  if (stufe >= 4) {
    const w = Math.min(W, 2) * 0.82, d = Math.min(D, 2) * 0.82;
    kit.add("ashlar", box(w + 0.16, 0.07, d + 0.16, 0.01), { pos: [0, 0.035, 0], color: 0x77736a });
    const stand = [[-1, -1, 0.55], [1, -1, 0.3], [-1, 1, 0.2]] as const;
    for (const [sx, sz, h] of stand) kit.add("ashlar", cyl(0.05, 0.055, h, 10), { pos: [sx * (w / 2 - 0.08), 0.07 + h / 2, sz * (d / 2 - 0.08)], rot: [0.03, 0, 0.05], color: 0xa8a294 });
    for (let i = 0; i < 3; i++) kit.add("ashlar", cyl(0.05, 0.05, 0.3, 10), { pos: [-0.3 + i * 0.3, 0.12, 0.25 + i * 0.12 - 0.2], rot: [0, i, Math.PI / 2], color: 0x9a948a });
  } else if (stufe >= 3) {
    kit.add("ashlar", box(1.1, 0.08, 0.8, 0.01), { pos: [0, 0.04, 0.05], color: 0x77736a });
    kit.add("ashlar", box(0.62, 0.3, 0.36, 0.02), { pos: [0.02, 0.2, 0], rot: [0, 0.1, 0.12], color: 0x8a857a });
    kit.add("stone", box(0.22, 0.85, 0.14, 0.04), { pos: [0.3, 0.1, -0.5], rot: [0, 0.4, Math.PI / 2 - 0.1], color: 0x67625a }); // toppled menhir
  } else if (stufe >= 2) {
    kit.add("wood", box(0.07, 0.3, 0.07), { pos: [0, 0.15, 0], rot: [0, 0, 0.2], color: 0x3e2e22 });
    kit.add("planks", box(0.32, 0.22, 0.2, 0.01), { pos: [0.3, 0.1, 0.2], rot: [0.4, 0.8, 1.2], color: 0x4a3a2a });
  }
  for (let i = 0; i < 9; i++) stone(c, -0.6 + c.rnd() * 1.2, 0.02, -0.6 + c.rnd() * 1.2, 0.04 + c.rnd() * 0.05, c.rnd() < 0.5 ? DARK : MOSS);
  for (let i = 0; i < 4; i++) kit.add("foliage", sphere(0.1 + c.rnd() * 0.06, 6, 4), { pos: [-0.6 + c.rnd() * 1.2, 0.03, -0.6 + c.rnd() * 1.2], scale: [1.2, 0.5, 1], color: 0x4e6a34 });
}

function materialPile(c: BCtx, D: number) {
  const { kit } = c;
  for (let i = 0; i < 6; i++) stone(c, 0.55 + (i % 3) * 0.1, 0.03 + Math.floor(i / 3) * 0.06, D / 2 - 0.25 + (c.rnd() - 0.5) * 0.08, 0.05);
  for (let i = 0; i < 4; i++) kit.add("planks", box(0.5, 0.025, 0.07), { pos: [-0.5, 0.015 + i * 0.026, D / 2 - 0.2 + (i % 2) * 0.02], rot: [0, 0.1 * (i % 2), 0], color: 0x9a7650 });
}

export function buildAltar(c: BCtx, b: Building, W: number, D: number) {
  const st = b.altar?.stufe ?? b.stufe ?? 1;
  if (b.altar?.ruine) return ruin(c, st, W, D);
  const building = b.construction !== undefined && b.construction < 1;
  const shown = building ? st - 1 : st;
  if (shown <= 0) { // the first stones of the cairn
    const n = Math.max(2, Math.round((b.construction ?? 0) * 10));
    for (let i = 0; i < n; i++) { const a = i * 2.4; stone(c, Math.cos(a) * (0.08 + i * 0.02), 0.04, Math.sin(a) * (0.08 + i * 0.02), 0.06); }
  } else if (shown === 1) cairn(c);
  else if (shown === 2) shrine(c);
  else if (shown === 3) stoneAltar(c);
  else temple(c, W, D);
  if (building) materialPile(c, D);
}
