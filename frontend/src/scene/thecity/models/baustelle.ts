// [Wohnen] construction sites (server/wohnen.ts):
//   buildBaustelle — a new house growing with Building.construction (0..1): staked plot + dug pit → stone foundation →
//                    timber frame rising storey by storey → rafters → partly closed walls and a roof being laid;
//                    around it a material yard (stacked boards, stones, a brick pallet, a sawhorse) and a ladder.
//   addScaffold    — pole scaffolding with planks around an existing house that is extended/renovated
//                    (house.ts draws the house itself; this only adds the scaffold, a hoist and material).
// Local frame as in kinds.ts: origin = footprint centre on the ground, front (+Z) faces the door, footprint W × D.
import * as THREE from "three";
import { box, cyl } from "./kit.ts";
import type { BCtx } from "./kinds.ts";

const TIMBER = 0x8a6038, FRESH = 0xc89a62, STONE = 0x9a9488, BRICK = 0xa65a44, EARTH = 0x6a5238;

function yard(c: BCtx, W: number, D: number, p: number, stufe: number) {
  const { kit, rnd } = c;
  // stacked boards on two sleepers
  const bx = W / 2 - 0.05, bz = D / 2 - 0.12;
  for (const s of [-0.12, 0.12]) kit.add("wood", box(0.05, 0.04, 0.34), { pos: [bx + s, 0.02, bz], color: 0x5e3f27 });
  const nb = Math.max(1, Math.round(6 * (1 - p * 0.8)));
  for (let i = 0; i < nb; i++) kit.add("planks", box(0.38, 0.025, 0.07), { pos: [bx, 0.055 + i * 0.026, bz - 0.12 + (i % 3) * 0.08], color: i % 2 ? FRESH : 0xb88a52 });
  // stone pile
  const ns = Math.max(2, Math.round(9 * (1 - p)));
  for (let i = 0; i < ns; i++) {
    const a = i * 2.4, r = 0.1 * Math.sqrt((i + 0.5) / ns);
    kit.add("stone", new THREE.DodecahedronGeometry(0.05 + rnd() * 0.025, 0), { pos: [-W / 2 + 0.05 + Math.cos(a) * r, 0.04, D / 2 - 0.1 + Math.sin(a) * r], rot: [rnd() * 3, rnd() * 3, 0], color: STONE });
  }
  // bricks for the better houses
  if (stufe >= 3) for (let i = 0; i < 3; i++) kit.add("brick", box(0.22, 0.06, 0.12), { pos: [W / 2 - 0.15, 0.03 + i * 0.062, -D / 2 + 0.12], color: BRICK });
  // sawhorse with a board
  kit.add("timber", box(0.03, 0.14, 0.03), { pos: [-W / 2 + 0.25, 0.07, -D / 2 + 0.05], rot: [0, 0, 0.3], color: TIMBER });
  kit.add("timber", box(0.03, 0.14, 0.03), { pos: [-W / 2 + 0.05, 0.07, -D / 2 + 0.05], rot: [0, 0, -0.3], color: TIMBER });
  kit.add("wood", box(0.4, 0.02, 0.06), { pos: [-W / 2 + 0.15, 0.15, -D / 2 + 0.05], color: FRESH });
}

/** a new house under construction */
export function buildBaustelle(c: BCtx, b: { construction?: number; stufe?: number }, W: number, D: number) {
  const { kit } = c;
  const p = Math.max(0, Math.min(1, b.construction ?? 0));
  const stufe = b.stufe ?? 2;
  const w = W - 0.6, d = D - 0.75, cz = -0.05;
  // pegs and string around the plot
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.add("timber", box(0.03, 0.16, 0.03), { pos: [sx * (w / 2 + 0.08), 0.08, cz + sz * (d / 2 + 0.08)], color: FRESH });
  kit.add("cloth", box(w + 0.16, 0.006, 0.006), { pos: [0, 0.14, cz + d / 2 + 0.08], color: 0xe8e0c8 });
  kit.add("cloth", box(w + 0.16, 0.006, 0.006), { pos: [0, 0.14, cz - d / 2 - 0.08], color: 0xe8e0c8 });
  // dug ground / foundation
  if (p < 0.12) { kit.add("stone", box(w, 0.03, d), { pos: [0, 0.005, cz], color: EARTH }); }
  const fh = Math.min(1, p / 0.2) * 0.22;
  if (fh > 0.02) kit.add("stone", box(w + 0.06, fh, d + 0.06, 0.01), { pos: [0, fh / 2 - 0.04, cz], color: STONE });
  const base = Math.max(0.02, fh - 0.04);
  // timber frame: corner posts + intermediate posts rising 0.2 → 0.55
  const storeys = stufe >= 4 ? 3 : stufe >= 3 ? 2 : 1;
  const sh = 0.6;
  const frameP = Math.max(0, Math.min(1, (p - 0.2) / 0.35));
  const H = frameP * sh * storeys;
  if (H > 0.02) {
    const posts: [number, number][] = [];
    const nx = 3, nz = 2;
    for (let i = 0; i <= nx; i++) { posts.push([-w / 2 + (i * w) / nx, cz - d / 2]); posts.push([-w / 2 + (i * w) / nx, cz + d / 2]); }
    for (let j = 1; j < nz; j++) { posts.push([-w / 2, cz - d / 2 + (j * d) / nz]); posts.push([w / 2, cz - d / 2 + (j * d) / nz]); }
    for (const [x, z] of posts) kit.add("timber", box(0.05, H, 0.05), { pos: [x, base + H / 2, z], color: FRESH });
    // sills and plates at each finished storey
    for (let s = 0; s <= storeys; s++) {
      const y = base + s * sh;
      if (y > base + H + 0.01) break;
      kit.add("timber", box(w + 0.05, 0.05, 0.05), { pos: [0, y, cz - d / 2], color: TIMBER });
      kit.add("timber", box(w + 0.05, 0.05, 0.05), { pos: [0, y, cz + d / 2], color: TIMBER });
      kit.add("timber", box(0.05, 0.05, d + 0.05), { pos: [-w / 2, y, cz], color: TIMBER });
      kit.add("timber", box(0.05, 0.05, d + 0.05), { pos: [w / 2, y, cz], color: TIMBER });
    }
    // braces
    if (frameP > 0.5) for (const sx of [-1, 1]) kit.add("timber", box(0.035, Math.min(H, sh) * 1.1, 0.035), { pos: [sx * (w / 2 - 0.12), base + Math.min(H, sh) / 2, cz + d / 2], rot: [0, 0, sx * 0.55], color: TIMBER });
  }
  const top = base + sh * storeys;
  // walls being closed (infill) 0.55 → 0.8
  const wallP = Math.max(0, Math.min(1, (p - 0.55) / 0.25));
  if (wallP > 0) {
    const wh = top - base;
    // [Gebäude] wall material of the future tier: loam (Hütte), plaster (Fachwerk), sandstone (Bürgerhaus), brick (Stadthaus)
    const col = stufe >= 4 ? 0xb8684a : stufe >= 3 ? 0xdccaa8 : stufe === 1 ? 0xc0a078 : 0xeadfca;
    const key = stufe >= 4 ? "brick" as const : stufe >= 3 ? "ashlar" as const : stufe === 1 ? "loam" as const : "plaster" as const;
    kit.add(key, box(w * wallP, wh, 0.03), { pos: [-w / 2 + (w * wallP) / 2, base + wh / 2, cz - d / 2 + 0.02], color: col });
    kit.add(key, box(0.03, wh, d * wallP), { pos: [-w / 2 + 0.02, base + wh / 2, cz - d / 2 + (d * wallP) / 2], color: col });
    if (wallP > 0.5) kit.add(key, box(w * (wallP - 0.5) * 2, wh, 0.03), { pos: [w / 2 - (w * (wallP - 0.5) * 2) / 2, base + wh / 2, cz + d / 2 - 0.02], color: col });
  }
  // rafters 0.6 → 0.85, roof cover 0.8 → 1
  const rafP = Math.max(0, Math.min(1, (p - 0.6) / 0.25));
  if (rafP > 0) {
    const rise = (d / 2) * 1.15, len = Math.hypot(d / 2 + 0.1, rise);
    const n = Math.max(2, Math.round(6 * rafP));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i * w) / 5;
      for (const sz of [-1, 1]) kit.add("timber", box(0.035, len, 0.035), { pos: [x, top + rise / 2, cz + sz * (d / 4 + 0.02)], rot: [sz * -Math.atan2(d / 2 + 0.1, rise), 0, 0], color: FRESH });
    }
    if (rafP > 0.4) kit.add("timber", box(w + 0.1, 0.05, 0.05), { pos: [0, top + rise, cz], color: TIMBER });
    const roofP = Math.max(0, Math.min(1, (p - 0.8) / 0.2));
    if (roofP > 0) {
      const key = stufe === 1 ? "thatch" as const : stufe >= 4 ? "slate" as const : "roof" as const;
      const ang = Math.atan2(rise, d / 2 + 0.1);
      kit.add(key, box(w + 0.2, 0.05, len * roofP), { pos: [0, top + (rise * roofP) / 2, cz - d / 2 - 0.1 + ((d / 2 + 0.1) * roofP) / 2], rot: [ang, 0, 0], color: stufe === 1 ? 0xb8a060 : stufe >= 4 ? 0x5e6a78 : 0xa0523a });
    }
  }
  // ladder leaning against the frame
  if (H > 0.25) {
    const lh = Math.min(H + 0.15, 1.1);
    for (const s of [-0.06, 0.06]) kit.add("wood", box(0.02, lh, 0.02), { pos: [w / 2 - 0.3 + s, lh / 2, cz + d / 2 + 0.16], rot: [-0.25, 0, 0], color: TIMBER });
    for (let i = 1; i < lh / 0.12; i++) kit.add("wood", box(0.14, 0.015, 0.015), { pos: [w / 2 - 0.3, i * 0.12, cz + d / 2 + 0.16 + Math.sin(0.25) * (lh / 2 - i * 0.12)], color: TIMBER });
  }
  yard(c, W, D, p, stufe);
}

/** pole scaffold around a house that is being extended or renovated */
export function addScaffold(c: BCtx, b: { construction?: number; stufe?: number; wohnen?: { ziel?: number } }, W: number, D: number) {
  const { kit } = c;
  const p = Math.max(0, Math.min(1, b.construction ?? 0));
  const ziel = b.wohnen?.ziel ?? b.stufe ?? 2;
  const h = ziel >= 4 ? 2.0 : ziel >= 3 ? 1.5 : 1.0;
  const w = W - 0.2, d = D - 0.25;
  const xs = [-w / 2, 0, w / 2];
  for (const x of xs) for (const sz of [-1, 1]) kit.add("timber", cyl(0.018, 0.022, h, 5), { pos: [x, h / 2, sz * d / 2], color: 0x9a7a50 });
  for (let y = 0.45; y < h; y += 0.45) for (const sz of [-1, 1]) {
    kit.add("planks", box(w + 0.1, 0.02, 0.14), { pos: [0, y, sz * (d / 2 + 0.02)], color: FRESH });
    kit.add("timber", box(w + 0.1, 0.015, 0.015), { pos: [0, y + 0.25, sz * (d / 2 + 0.07)], color: 0x9a7a50 });
  }
  // diagonal brace and a hoist with a bucket
  kit.add("timber", cyl(0.012, 0.012, Math.hypot(w, h) * 0.9, 4), { pos: [0, h / 2, d / 2 + 0.08], rot: [0, 0, Math.atan2(w, h)], color: 0x9a7a50 });
  kit.add("timber", box(0.4, 0.03, 0.03), { pos: [w / 2 + 0.12, h + 0.02, d / 2], color: 0x9a7a50 });
  kit.add("metal", cyl(0.002, 0.002, h * (1 - p * 0.6), 3), { pos: [w / 2 + 0.3, h - (h * (1 - p * 0.6)) / 2, d / 2], color: 0xd8d0b8 });
  kit.add("wood", cyl(0.04, 0.035, 0.06, 8), { pos: [w / 2 + 0.3, h - h * (1 - p * 0.6), d / 2], color: 0x7a5232 });
  yard(c, W + 0.6, D + 0.7, p, ziel);
}
