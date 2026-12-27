// [Transport] 3D models of the production-chain work sites (server/transport.ts registers them as buildings):
//   mine    — Grubenhaus (Kaue) with a timber headframe + Haspel over the shaft, Halde (spoil heap), ore bins, Hunt on rails
//   kiln    — Köhlerei: Köhlerhütte of poles and sods, Holzmieten (wood stacks), coal sacks, rake and ladder
//             (the Meiler itself in the middle is drawn by smithy3d.ts, it changes with the burn phase)
//   smelter — Schmelzofen: clay shaft furnace with bellows, tuyere, slag heap, baskets (glow/smoke: transport3d.ts)
// Local frame as in kinds.ts: origin = footprint centre on the ground, front (+Z) faces the door, footprint W × D.
import * as THREE from "three";
import type { BuildingKind } from "../protocol.ts";
import { box, cyl, lathe, sphere } from "./kit.ts";
import { barrel, boxFaces, crate, door, gableRoof, lantern } from "./parts.ts";
import type { BCtx } from "./kinds.ts";

/** set every frame by transport3d.ts: are miners at work / is the furnace lit (drives small animations) */
export const SITE_ENV = { mining: false };
/** agent ids that push a hand cart right now (people.ts hides the carried item, transport3d.ts draws the load in the cart) */
export const HAND_CART = new Set<string>();

export function isSiteKind(k: BuildingKind): boolean { return k === "mine" || k === "kiln" || k === "smelter"; }

export function buildSite(kind: BuildingKind, c: BCtx, W: number, D: number) {
  if (kind === "mine") return mine(c, W, D);
  if (kind === "kiln") return kiln(c, W, D);
  return smelter(c, W, D);
}

const ORE = [0x7a4a30, 0x8a5a38, 0x5a4436, 0x6e3f2a];

function oreLumps(c: BCtx, x: number, y: number, z: number, n: number, spread: number) {
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, r = spread * Math.sqrt((i + 0.5) / n);
    c.kit.add("stone", new THREE.DodecahedronGeometry(0.045 + c.rnd() * 0.03, 0), {
      pos: [x + Math.cos(a) * r, y + 0.03 + c.rnd() * 0.02, z + Math.sin(a) * r], rot: [c.rnd() * 3, c.rnd() * 3, 0], color: ORE[i % ORE.length],
    });
  }
}

// ---------------------------------------------------------------- Erzgrube: Grubenhaus + Haspel + Halde
function mine(c: BCtx, W: number, D: number) {
  const { kit, snow, rnd } = c;
  // Kaue (miners' hut): plank walls, shingled roof, on the left half
  const hw = Math.min(1.05, W * 0.5), hd = Math.min(0.85, D * 0.55), hx = -W / 2 + 0.12 + hw / 2, hz = -D / 2 + 0.15 + hd / 2, h = 0.58;
  kit.add("stone", box(hw + 0.08, 0.1, hd + 0.08), { pos: [hx, 0.02, hz], color: 0x8f877a });
  kit.add("wood", box(hw, h, hd, 0.015), { pos: [hx, h / 2 + 0.06, hz], color: 0x7a5232 });
  for (let i = 0; i < 7; i++) kit.add("timber", box(0.012, h, 0.01), { pos: [hx - hw / 2 + 0.07 + i * (hw - 0.14) / 6, h / 2 + 0.06, hz + hd / 2 + 0.006], color: 0x4e3420 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.add("timber", box(0.05, h + 0.02, 0.05), { pos: [hx + sx * hw / 2, h / 2 + 0.06, hz + sz * hd / 2], color: 0x4b3020 });
  const F = boxFaces(hw + 0.02, hd + 0.02, 0.06, hx, hz);
  door(kit, F.front, -hw * 0.18, 0.22, 0.42, 0x5b3a22, 0x3f2a1d);
  kit.add("glassDark", box(0.16, 0.14, 0.02), { pos: [hx + hw * 0.2, 0.42, hz - hd / 2 - 0.01], color: 0x2a3036 });
  kit.add("timber", box(0.2, 0.02, 0.03), { pos: [hx + hw * 0.2, 0.34, hz - hd / 2 - 0.02], color: 0x4e3420 });
  lantern(kit, F.front, hw * 0.05, 0.42);
  const roof = gableRoof(kit, snow, {
    key: "wood", color: 0x6a4a30, length: hw + 0.06, span: hd + 0.06, eaveY: h + 0.06, pitch: 1.05, cx: hx, cz: hz,
    gableKey: "wood", gableColor: 0x7a5232, gableTimber: null, overhang: 0.12, thick: 0.05,
  });
  void roof;
  // a sign above the door: crossed hammer and pick (Schlägel und Eisen)
  kit.add("wood", box(0.26, 0.14, 0.02), { pos: [hx + hw * 0.25, h + 0.0, hz + hd / 2 + 0.05], color: 0xd8c098 });
  for (const s of [-1, 1]) kit.add("metal", box(0.16, 0.018, 0.01), { pos: [hx + hw * 0.25, h, hz + hd / 2 + 0.065], rot: [0, 0, s * 0.75], color: 0x2a2a2a });

  // shaft (Schacht) with collar, on the right half
  const sx = W / 2 - 0.5, sz = 0.05;
  for (const [dx, dz, w, d] of [[0, -0.27, 0.62, 0.08], [0, 0.27, 0.62, 0.08], [-0.27, 0, 0.08, 0.46], [0.27, 0, 0.08, 0.46]] as const)
    kit.add("timber", box(w, 0.08, d), { pos: [sx + dx, 0.04, sz + dz], color: 0x5a3c26 });
  kit.add("paint", box(0.46, 0.01, 0.46), { pos: [sx, 0.012, sz], color: 0x0a0806 });
  // headframe (Fördergerüst): two A-frames + crown beam with a rope pulley — tall enough to be seen from afar
  const H = 1.55;
  for (const side of [-1, 1]) {
    const z = sz + side * 0.36;
    for (const lean of [-1, 1]) kit.add("timber", box(0.06, H + 0.06, 0.06), { pos: [sx + lean * 0.2, H / 2, z], rot: [0, 0, -lean * 0.14], color: 0x5e3f27 });
    kit.add("timber", box(0.5, 0.05, 0.05), { pos: [sx, 0.62, z], color: 0x5e3f27 });
    // diagonal strut
    kit.add("timber", box(0.04, 0.85, 0.04), { pos: [sx, 0.95, z], rot: [0, 0, 0.5], color: 0x5e3f27 });
  }
  kit.add("timber", box(0.1, 0.08, 0.86), { pos: [sx, H, sz], color: 0x4e3420 });
  kit.add("wood", box(0.22, 0.05, 0.22), { pos: [sx, H + 0.065, sz], color: 0x6a4a30 }); // little cap
  kit.add("metal", new THREE.TorusGeometry(0.11, 0.02, 6, 16), { pos: [sx + 0.02, H - 0.11, sz], color: 0x3a3a3a });
  kit.add("cloth", cyl(0.006, 0.006, H - 0.32, 4), { pos: [sx + 0.13, (H - 0.11) / 2 + 0.12, sz], color: 0x8a7a5a });
  // pennant on top (findable from far away)
  kit.add("wood", cyl(0.012, 0.012, 0.42, 5), { pos: [sx, H + 0.3, sz], color: 0x4e3420 });
  kit.add("cloth", new THREE.PlaneGeometry(0.26, 0.13), { pos: [sx + 0.14, H + 0.43, sz], color: 0xb43a2a });
  // Haspel (windlass) beside the shaft: two posts, the drum turns while miners work
  const hx2 = sx - 0.02, hz2 = sz + 0.02;
  for (const s of [-1, 1]) kit.add("timber", box(0.06, 0.5, 0.06), { pos: [hx2 + s * 0.33, 0.25, hz2], color: 0x5a3c26 });
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x8a6038, roughness: 0.9 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.5, metalness: 0.5 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x9c8a62, roughness: 1 });
  const drum = new THREE.Group(); drum.position.set(hx2, 0.47, hz2);
  const dm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 10), drumMat); dm.rotation.z = Math.PI / 2; drum.add(dm);
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.02), ironMat); arm.position.set(s * 0.37, 0.07, 0); drum.add(arm);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.02), ironMat); grip.position.set(s * 0.42, 0.15, 0); drum.add(grip);
  }
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 4), ropeMat);
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.055, 0.11, 10), new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 }));
  const grp = new THREE.Group(); grp.add(drum, rope, bucket);
  c.extra.push(grp);
  let ph = rnd() * 10, spin = 0;
  c.anims.push((dt) => {
    const on = SITE_ENV.mining;
    spin += ((on ? 1 : 0) - spin) * Math.min(1, dt * 2);
    ph += dt * spin * 0.35;
    const k = 0.5 + 0.5 * Math.sin(ph);          // bucket height 0..1
    drum.rotation.x = ph * 6;
    const by = 0.08 + k * 0.3;
    bucket.position.set(hx2 + 0.1, by, hz2 + 0.06);
    const top = 0.47, len = Math.max(0.02, top - by - 0.05);
    rope.scale.y = len; rope.position.set(hx2 + 0.1, by + 0.055 + len / 2, hz2 + 0.06);
  });

  // ore bins (Erzkästen) at the front with rust-brown lumps
  for (let i = 0; i < 2; i++) {
    const bx = W / 2 - 0.25 - i * 0.42, bz = D / 2 - 0.12;
    kit.add("wood", box(0.36, 0.05, 0.28), { pos: [bx, 0.03, bz], color: 0x6b4a2e });
    for (const [dx, dz, w, d] of [[0, -0.13, 0.36, 0.03], [0, 0.13, 0.36, 0.03], [-0.17, 0, 0.03, 0.28], [0.17, 0, 0.03, 0.28]] as const)
      kit.add("wood", box(w, 0.2, d), { pos: [bx + dx, 0.12, bz + dz], color: 0x7d5434 });
    oreLumps(c, bx, 0.12, bz, 9, 0.11);
  }
  // Hunt (mine cart) on a short track from the shaft to the bins
  const rz = D / 2 - 0.42;
  for (const s of [-1, 1]) kit.add("metal", box(0.9, 0.02, 0.02), { pos: [W / 2 - 0.55, 0.03, rz + s * 0.08], color: 0x4a4a4a });
  for (let i = 0; i < 5; i++) kit.add("wood", box(0.04, 0.02, 0.26), { pos: [W / 2 - 0.95 + i * 0.2, 0.012, rz], color: 0x5a3c26 });
  kit.add("wood", box(0.3, 0.14, 0.2, 0.01), { pos: [W / 2 - 0.75, 0.13, rz], color: 0x7d5434 });
  oreLumps(c, W / 2 - 0.75, 0.17, rz, 6, 0.08);
  for (const s of [-1, 1]) for (const t of [-1, 1]) kit.add("metal", cyl(0.04, 0.04, 0.03, 10), { pos: [W / 2 - 0.75 + t * 0.09, 0.05, rz + s * 0.1], rot: [Math.PI / 2, 0, 0], color: 0x2e2e2e });
  // Halde (spoil heap) behind, outside the footprint, grey-brown with loose stones
  const hx3 = W / 2 + 0.15, hz3 = -D / 2 - 0.05;
  kit.add("stone", new THREE.ConeGeometry(0.62, 0.62, 12, 2), { pos: [hx3, 0.28, hz3], scale: [1.2, 1, 0.9], color: 0x7a7266 });
  kit.add("stone", new THREE.ConeGeometry(0.36, 0.34, 10, 1), { pos: [hx3 - 0.6, 0.16, hz3 + 0.25], color: 0x6e665a });
  kit.add("wood", box(0.06, 0.04, 0.9), { pos: [hx3 - 0.25, 0.32, hz3 + 0.45], rot: [0.62, 0.5, 0], color: 0x6a4a30 }); // plank ramp up the heap
  for (let i = 0; i < 8; i++) kit.add("stone", new THREE.DodecahedronGeometry(0.04 + rnd() * 0.04, 0), { pos: [hx3 - 0.7 + rnd() * 1.3, 0.03, hz3 + 0.35 + rnd() * 0.25], color: 0x8a8278 });
  // pit props (Grubenholz) stacked by the hut
  for (let i = 0; i < 6; i++) kit.add("wood", cyl(0.035, 0.035, 0.7, 7), { pos: [-W / 2 + 0.12 + (i % 3) * 0.075, 0.04 + Math.floor(i / 3) * 0.065, D / 2 - 0.25], rot: [0, 0, Math.PI / 2 + 0.02], color: 0x8a6038 });
  barrel(kit, hx + hw / 2 + 0.12, hz + hd / 2 + 0.1);
}

// ---------------------------------------------------------------- Köhlerei around the Meiler
function kiln(c: BCtx, W: number, D: number) {
  const { kit, rnd } = c;
  // Köhlerhütte: cone of poles covered with bark and sods (back-left, just outside the Meiler's plate)
  const kx = -W / 2 - 0.15, kz = -D / 2 + 0.05;
  kit.add("wood", new THREE.ConeGeometry(0.62, 1.25, 9, 1), { pos: [kx, 0.62, kz], color: 0x6a5038 });
  kit.add("foliage", new THREE.ConeGeometry(0.66, 0.42, 9, 1, true), { pos: [kx, 0.2, kz], color: 0x6a7a40 });
  for (let i = 0; i < 4; i++) { const a = i * 1.7 + 0.3; kit.add("wood", cyl(0.018, 0.018, 0.4, 5), { pos: [kx + Math.cos(a) * 0.05, 1.33, kz + Math.sin(a) * 0.05], rot: [Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5], color: 0x4e3420 }); }
  // door opening toward the Meiler
  const da = Math.atan2(-kz, -kx);
  kit.add("paint", new THREE.PlaneGeometry(0.26, 0.42), { pos: [kx + Math.cos(da) * 0.46, 0.22, kz + Math.sin(da) * 0.46], rot: [-0.3, Math.PI / 2 - da, 0], color: 0x14100c, keepUV: true });
  kit.add("wood", box(0.36, 0.03, 0.08), { pos: [kx + Math.cos(da) * 0.58, 0.12, kz + Math.sin(da) * 0.58], rot: [0, Math.PI / 2 - da, 0], color: 0x7a5232 }); // threshold log / bench
  // Holzmieten: long stacks of split billets on the right side and at the back
  const stack = (x: number, z: number, len: number, rows: number, alongZ: boolean) => {
    for (let r = 0; r < rows; r++) {
      const n = Math.max(2, Math.round(len / 0.12) - r);
      for (let i = 0; i < n; i++) {
        const off = -len / 2 + 0.06 + i * (len - 0.12) / Math.max(1, n - 1) + (r % 2) * 0.03;
        const y = 0.06 + r * 0.1;
        const pos: [number, number, number] = alongZ ? [x, y, z + off] : [x + off, y, z];
        kit.add("wood", cyl(0.052, 0.052, 0.46, 7), { pos, rot: alongZ ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0], color: i % 3 ? 0x7d5434 : 0x8a6038 });
      }
    }
    // end posts
    for (const s of [-1, 1]) kit.add("wood", box(0.04, rows * 0.1 + 0.12, 0.04), { pos: alongZ ? [x, (rows * 0.1 + 0.12) / 2, z + s * (len / 2 + 0.02)] : [x + s * (len / 2 + 0.02), (rows * 0.1 + 0.12) / 2, z], color: 0x4e3420 });
    // bark cover on top
    kit.add("wood", box(alongZ ? 0.5 : len, 0.03, alongZ ? len : 0.5), { pos: [x, rows * 0.1 + 0.08, z], rot: alongZ ? [0, 0, 0.05] : [0.05, 0, 0], color: 0x5e4630 });
  };
  stack(W / 2 + 0.05, -0.2, 1.7, 4, true);
  stack(0.35, -D / 2 - 0.1, 1.3, 3, false);
  // coal sacks at the front-left (filled, dark jute), one open
  for (let i = 0; i < 5; i++) {
    const x = -W / 2 + 0.2 + (i % 3) * 0.2, z = D / 2 - 0.05 + Math.floor(i / 3) * 0.18;
    kit.add("cloth", sphere(0.11, 10, 7), { pos: [x, 0.11 + Math.floor(i / 3) * 0.0, z], scale: [0.9, 1.15, 0.85], color: i === 4 ? 0x3a332a : 0x5a4a38 });
    kit.add("cloth", cyl(0.035, 0.05, 0.06, 6), { pos: [x, 0.25, z], color: 0x4a3e30 });
  }
  kit.add("paint", sphere(0.07, 8, 5), { pos: [-W / 2 + 0.6, 0.2, D / 2 + 0.13], scale: [1, 0.5, 1], color: 0x161412 }); // coal showing in the open sack
  // charcoal basket and a long rake (Kohlrechen) leaning on the wood stack
  kit.add("wood", lathe([[0, 0], [0.13, 0], [0.16, 0.14], [0.155, 0.15], [0, 0.15]], 12), { pos: [W / 2 - 0.35, 0, D / 2 + 0.05], color: 0x9a7a4a });
  kit.add("paint", cyl(0.14, 0.14, 0.01, 12), { pos: [W / 2 - 0.35, 0.145, D / 2 + 0.05], color: 0x1a1816 });
  kit.add("wood", cyl(0.012, 0.012, 1.1, 5), { pos: [W / 2 - 0.15, 0.5, 0.55], rot: [0.35, 0, -0.25], color: 0x8a6a44 });
  kit.add("metal", box(0.22, 0.02, 0.04), { pos: [W / 2 - 0.29, 0.02, 0.37], color: 0x3a3a3a });
  // ladder (Meilerleiter) lying ready
  for (const s of [-1, 1]) kit.add("wood", box(0.025, 0.025, 1.0), { pos: [-0.2 + s * 0.09, 0.02, D / 2 + 0.25], rot: [0, 0.2, 0], color: 0x8a6a44 });
  for (let i = 0; i < 5; i++) kit.add("wood", box(0.2, 0.02, 0.02), { pos: [-0.2 + Math.sin(0.2) * (-0.4 + i * 0.2), 0.03, D / 2 + 0.25 + Math.cos(0.2) * (-0.4 + i * 0.2)], rot: [0, 0.2, 0], color: 0x7a5a38 });
  barrel(kit, kx + 0.55, kz + 0.55, 0, 1.2); // water against sparks
  crate(kit, W / 2 - 0.1, 0, D / 2 + 0.25, 0.14, rnd());
}

// ---------------------------------------------------------------- Schmelzofen beside the smithy
function smelter(c: BCtx, W: number, D: number) {
  const { kit } = c;
  void W; void D;
  // clay shaft furnace (≈ man-high), slightly swollen, on a stone base
  kit.add("stone", cyl(0.36, 0.4, 0.08, 12), { pos: [0, 0.04, 0], color: 0x8c8378 });
  kit.add("brick", lathe([[0.3, 0], [0.31, 0.2], [0.27, 0.5], [0.2, 0.74], [0.17, 0.78], [0.12, 0.78], [0.15, 0.74], [0.21, 0.5], [0, 0.5]], 14), { pos: [0, 0.07, 0], color: 0xa4643e });
  kit.add("paint", cyl(0.12, 0.12, 0.01, 12), { pos: [0, 0.84, 0], color: 0x1c1410 }); // dark throat (lit by transport3d when smelting)
  // tapping arch at the front (slag runs out here)
  kit.add("brick", box(0.26, 0.24, 0.1, 0.03), { pos: [0, 0.18, 0.27], color: 0x8e5434 });
  kit.add("paint", box(0.13, 0.13, 0.02), { pos: [0, 0.15, 0.325], color: 0x120c08 });
  // slag heap and a cooled bloom (Luppe) on a stone
  kit.add("stone", sphere(0.16, 10, 6), { pos: [0.33, -0.02, 0.36], scale: [1.2, 0.5, 1], color: 0x2e2a2c });
  kit.add("stone", new THREE.DodecahedronGeometry(0.07, 0), { pos: [-0.34, 0.12, 0.32], color: 0x4a4440 });
  kit.add("stone", box(0.16, 0.06, 0.14), { pos: [-0.34, 0.03, 0.32], color: 0x8c8378 });
  // bellows (Blasebalg) on the left side with the tuyere into the furnace
  const bx = -0.42, bz = -0.05;
  kit.add("wood", box(0.34, 0.025, 0.2), { pos: [bx, 0.22, bz], rot: [0, 0, 0.12], color: 0x7a5232 });
  kit.add("wood", box(0.34, 0.025, 0.2), { pos: [bx, 0.1, bz], color: 0x7a5232 });
  kit.add("cloth", box(0.3, 0.1, 0.17), { pos: [bx + 0.01, 0.16, bz], color: 0x6a4a2e });
  kit.add("wood", cyl(0.015, 0.015, 0.3, 5), { pos: [bx - 0.25, 0.25, bz], rot: [0, 0, 1.2], color: 0x6b4a2e }); // handle
  kit.add("brick", cyl(0.035, 0.035, 0.2, 8), { pos: [bx + 0.22, 0.16, bz], rot: [0, 0, Math.PI / 2], color: 0x8e5434 }); // tuyere
  // baskets: charcoal and ore
  kit.add("wood", lathe([[0, 0], [0.1, 0], [0.12, 0.11], [0, 0.11]], 10), { pos: [0.36, 0, -0.25], color: 0x9a7a4a });
  kit.add("paint", cyl(0.105, 0.105, 0.01, 10), { pos: [0.36, 0.11, -0.25], color: 0x161412 });
  kit.add("wood", lathe([[0, 0], [0.1, 0], [0.12, 0.11], [0, 0.11]], 10), { pos: [0.1, 0, -0.42], color: 0x9a7a4a });
  oreLumps(c, 0.1, 0.08, -0.42, 6, 0.07);
  // windbreak of planks behind
  kit.add("wood", box(0.9, 0.5, 0.04), { pos: [0, 0.25, -0.5], color: 0x6e4a2e });
  for (const s of [-1, 1]) kit.add("timber", box(0.05, 0.56, 0.05), { pos: [s * 0.45, 0.28, -0.5], color: 0x4b3020 });
}
