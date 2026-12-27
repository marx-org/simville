// [Gilden] 3D model of the tower of the "Kollegium im Nebel" (server/gilden.ts, BuildingKind "kollegium", 2×2):
//   a slim round stone tower with a corbelled top storey, a steep slate cone with a small brass star,
//   narrow lit windows (a cold blue light in the top window) and a low study annex at its foot.
//   Mist: a few soft, pale translucent puffs drift slowly around the foot and the top of the tower
//   (stronger at night). b.construction < 1: only the lower part of the tower stands, with scaffolding.
// Local frame as in kinds.ts: origin = footprint centre on the ground, front (+Z) faces the door.
import * as THREE from "three";
import type { Building } from "../protocol.ts";
import { box, cyl, sphere } from "./kit.ts";
import { gableRoof } from "./parts.ts";
import type { BCtx } from "./kinds.ts";
import { addScaffold } from "./baustelle.ts";

const STONE = 0x8f9096, STONE2 = 0x7d7f88, SLATE = 0x3e4552, WOOD = 0x4e3626;
/** 0 day … 1 night, set by client/three/gilden3d.ts (mist and the top light get stronger at night) */
let night = 0;
export function setKollegNight(n: number) { night = n; }

export function buildKollegium(c: BCtx, b: Building, W: number, D: number) {
  const { kit, snow } = c;
  const prog = b.construction !== undefined && b.construction < 1 ? Math.max(0.08, b.construction) : 1;
  const R = Math.min(W, D) * 0.2, H = 2.3;
  const tz = -0.12; // tower stands a little back, the annex in front-left
  kit.add("ashlar", cyl(R + 0.08, R + 0.1, 0.12, 18), { pos: [0, 0.06, tz], color: 0x8a867c });
  const hb = H * prog;
  kit.add("stone", cyl(R, R + 0.03, hb, 18), { pos: [0, 0.12 + hb / 2, tz], color: STONE });
  if (prog < 1) { addScaffold(c, b, W, D); return; }
  // string course + corbelled top storey
  kit.add("ashlar", cyl(R + 0.04, R + 0.04, 0.05, 18), { pos: [0, 0.12 + H * 0.55, tz], color: 0xa6a49c });
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; kit.add("ashlar", box(0.06, 0.07, 0.06), { pos: [Math.sin(a) * (R + 0.03), 0.12 + H - 0.04, tz + Math.cos(a) * (R + 0.03)], rot: [0, a, 0], color: 0x9a978e, detail: true }); }
  kit.add("stone", cyl(R + 0.07, R + 0.05, 0.5, 18), { pos: [0, 0.12 + H + 0.25, tz], color: STONE2 });
  // conical slate roof + brass star
  const roofY = 0.12 + H + 0.5;
  kit.add("slate", cyl(0.01, R + 0.16, 0.95, 18), { pos: [0, roofY + 0.475, tz], color: SLATE });
  snow.add("snow", cyl(0.01, R + 0.17, 0.5, 18), { pos: [0, roofY + 0.25 + 0.02, tz], color: 0xffffff });
  kit.add("gold", cyl(0.008, 0.008, 0.18, 6), { pos: [0, roofY + 1.02, tz], color: 0xc8a050 });
  kit.add("gold", new THREE.OctahedronGeometry(0.045, 0), { pos: [0, roofY + 1.13, tz], color: 0xe0c060 });
  // narrow windows on the tower, the door at the front
  const win = (a: number, y: number, w: number, h: number, lit: boolean) => {
    const x = Math.sin(a) * (R + 0.012), z = tz + Math.cos(a) * (R + 0.012);
    kit.add("ashlar", box(w + 0.04, h + 0.04, 0.02), { pos: [x, y, z], rot: [0, a, 0], color: 0xb0aca2 });
    kit.add(lit ? "glassLit" : "glassDark", box(w, h, 0.03), { pos: [Math.sin(a) * (R + 0.02), y, tz + Math.cos(a) * (R + 0.02)], rot: [0, a, 0], color: lit ? 0xffe2a0 : 0x2a3040 });
  };
  for (const [a, y] of [[0.5, 0.75], [-1.6, 1.05], [2.4, 1.35], [0.9, 1.7], [-0.7, 1.95]] as const) win(a, 0.12 + y, 0.07, 0.17, c.rnd() < 0.6);
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) win(a, 0.12 + H + 0.25, 0.08, 0.16, true);
  kit.add("wood", box(0.16, 0.3, 0.03), { pos: [0, 0.27, tz + R + 0.015], color: WOOD });
  kit.add("ashlar", box(0.22, 0.04, 0.05), { pos: [0, 0.44, tz + R + 0.02], color: 0xa8a49a });
  // low study annex with a shingle roof (front left)
  const ax = -0.48, az = 0.42, aw = 0.5, ad = 0.4, ah = 0.42;
  kit.add("stone", box(aw, ah, ad, 0.01), { pos: [ax, ah / 2, az], color: 0x9a968c });
  gableRoof(kit, snow, { key: "shingle", color: 0x5a4a44, length: aw, span: ad, eaveY: ah, pitch: 0.9, cx: ax, cz: az, gableKey: "stone", gableColor: 0x9a968c, gableTimber: null, overhang: 0.05, thick: 0.03 });
  kit.add("glassLit", box(0.1, 0.12, 0.02), { pos: [ax, 0.24, az + ad / 2 + 0.01], color: 0xffe2a0 });
  // a few books / a lectern by the door
  kit.add("wood", box(0.08, 0.18, 0.06), { pos: [0.3, 0.09, 0.62], rot: [0, 0.3, 0], color: 0x6a4a30, detail: true });
  kit.add("paint", box(0.1, 0.02, 0.07), { pos: [0.3, 0.19, 0.62], rot: [0.3, 0.3, 0], color: 0x7a2a2a, detail: true });

  // ---- the mist and the cold light at the top (own materials, animated)
  const g = new THREE.Group();
  const mistMat = new THREE.SpriteMaterial({ map: mistTex(), color: 0xd8e4f0, transparent: true, opacity: 0.12, depthWrite: false, fog: true });
  const puffs: { m: THREE.Sprite; a: number; r: number; y: number; s: number; sp: number }[] = [];
  for (let i = 0; i < 9; i++) {
    const top = i >= 6;
    const m = new THREE.Sprite(mistMat);
    const p = { m, a: (i / 6) * Math.PI * 2 + c.rnd(), r: top ? R + 0.25 : 0.55 + c.rnd() * 0.35, y: top ? 0.12 + H + 0.1 + c.rnd() * 0.3 : 0.12 + c.rnd() * 0.25, s: top ? 0.22 + c.rnd() * 0.1 : 0.32 + c.rnd() * 0.18, sp: (0.05 + c.rnd() * 0.05) * (c.rnd() < 0.5 ? 1 : -1) };
    m.scale.set(p.s * 3.2, p.s * 1.3, 1);
    m.renderOrder = 3;
    puffs.push(p); g.add(m);
  }
  const orbMat = new THREE.MeshBasicMaterial({ color: 0x9cc8ff, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), orbMat);
  orb.position.set(0, 0.12 + H + 0.25, tz);
  g.add(orb);
  g.traverse((o) => { o.userData.dramaFx = true; (o as THREE.Mesh).castShadow = false; });
  // extra meshes get castShadow from buildings.ts; mist must not cast shadows
  const keep = g; c.extra.push(keep);
  c.anims.push((_dt, t) => {
    for (const p of puffs) {
      const a = p.a + t * p.sp;
      p.m.position.set(Math.sin(a) * p.r, p.y + Math.sin(t * 0.3 + p.a) * 0.04, tz + Math.cos(a) * p.r);
    }
    mistMat.opacity = 0.22 + night * 0.18 + Math.sin(t * 0.2) * 0.04;
    orbMat.opacity = 0.15 + night * 0.65 + Math.sin(t * 1.3) * 0.08 * night;
    orb.castShadow = false;
  });
}

let tex: THREE.Texture | undefined;
/** soft round puff (radial gradient), shared by all towers */
function mistTex() {
  if (tex) return tex;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,0.9)"); g.addColorStop(0.45, "rgba(255,255,255,0.4)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
