// [Optik2] Civic style of the Dorfrat's buildings (Großprojekte) and their marks:
//   • a recognisable look shared by all council buildings: light dressed stone, red painted corner quoins and cornice
//     bands, ochre window surrounds with keystones, red shutters and doors, dark blue-grey slate hip roofs with red
//     eaves boards and gilded finials – clearly different from the half-timbered houses with red tile roofs;
//   • marks: a painted name board over the door, the coat of arms of the village (Dorfwappen), waving flags and long
//     facade banners, bells in a bell-cote.
// Dorfwappen (own invention): in Rot ein silberner Wellenbalken (der Bach), darüber eine goldene Ähre, darunter ein
// goldenes Mühlrad. Village colours: red and gold.
// Text, coat of arms and flags come from ONE canvas atlas; per building they are merged into at most two extra meshes
// (signs; waving flags with a tiny vertex shader), so a council building costs ~2 more draw calls.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { Kit, box, cyl, lathe, sphere, uvScale, type MatKey } from "./kit.ts";
import { boxFaces, doorway, windowAt, type Faces, type WallStyle } from "./parts.ts";

export const CIV = {
  stone: 0xf0e8d6, wall: 0xf4eee0, stone2: 0xdcd0b8, plinth: 0xa89c88, red: 0xa83a2c, redDark: 0x7e2a20, ochre: 0xd29a32,
  slate: 0x3e4a5c, door: 0x7a2a20, gold: 0xdcb44a, white: 0xf7f1e3, iron: 0x2a2826, bronze: 0xb08a3a,
};

// ------------------------------------------------------------------ atlas
const A = 1024;
/** name boards: slot per kind */
export const SIGN_SLOT: Record<string, number> = {
  schulhaus: 0, kornhaus: 1, gerberei: 2, wassermuehle: 3, badehaus: 4, buecherei: 5, spital: 6, rathaus: 7, marktplatz: 8, steinbruecke: 9,
};
const SIGN_TEXT = ["Schulhaus", "Kornspeicher", "Gerberei", "Wassermühle", "Badehaus", "Bücherei", "Spital", "Rathaus", "Marktplatz", "Steinbrücke"];
type Rect = [number, number, number, number]; // u0 v0 u1 v1
const rect = (px: number, py: number, pw: number, ph: number): Rect => [px / A, 1 - (py + ph) / A, (px + pw) / A, 1 - py / A];
export const R_SIGN = (slot: number) => rect((slot % 2) * 512 + 4, Math.floor(slot / 2) * 128 + 4, 504, 120);
export const R_WAPPEN = rect(0, 640, 256, 320);
export const R_FLAG = rect(256, 640, 384, 256);
export const R_BANNER = rect(640, 640, 128, 384);
export const R_PENNANT = rect(768, 640, 256, 160);
export const R_CLOCK = rect(784, 800, 224, 224);

function shieldPath(x: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number) {
  x.beginPath();
  x.moveTo(ox, oy);
  x.lineTo(ox + w, oy);
  x.lineTo(ox + w, oy + h * 0.55);
  x.quadraticCurveTo(ox + w, oy + h * 0.88, ox + w / 2, oy + h);
  x.quadraticCurveTo(ox, oy + h * 0.88, ox, oy + h * 0.55);
  x.closePath();
}
/** the coat of arms into a box (ox, oy, w, h) */
function drawWappen(x: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number) {
  x.save();
  shieldPath(x, ox, oy, w, h);
  x.fillStyle = "#b3362a"; x.fill();
  x.clip();
  // wavy silver band (the brook)
  const by = oy + h * 0.47, bh = h * 0.13;
  x.beginPath();
  x.moveTo(ox, by);
  for (let i = 0; i <= 24; i++) x.lineTo(ox + (i / 24) * w, by + Math.sin(i / 24 * Math.PI * 4) * bh * 0.28);
  for (let i = 24; i >= 0; i--) x.lineTo(ox + (i / 24) * w, by + bh + Math.sin(i / 24 * Math.PI * 4) * bh * 0.28);
  x.closePath(); x.fillStyle = "#f2f0ea"; x.fill();
  // golden ear of wheat
  const ex = ox + w / 2, ey0 = oy + h * 0.1, ey1 = oy + h * 0.42;
  x.strokeStyle = "#f0c040"; x.fillStyle = "#f0c040"; x.lineWidth = w * 0.03;
  x.beginPath(); x.moveTo(ex, ey0 + h * 0.04); x.lineTo(ex, ey1); x.stroke();
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
    x.beginPath();
    x.ellipse(ex + s * w * 0.055, ey0 + h * 0.06 + i * h * 0.05, w * 0.05, h * 0.024, s * 0.6, 0, Math.PI * 2);
    x.fill();
  }
  x.beginPath(); x.ellipse(ex, ey0 + h * 0.03, w * 0.035, h * 0.03, 0, 0, Math.PI * 2); x.fill();
  // golden mill wheel
  const wx = ox + w / 2, wy = oy + h * 0.76, wr = w * 0.17;
  x.lineWidth = w * 0.035;
  x.beginPath(); x.arc(wx, wy, wr, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.arc(wx, wy, wr * 0.25, 0, Math.PI * 2); x.fill();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    x.beginPath(); x.moveTo(wx, wy); x.lineTo(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr); x.stroke();
    x.fillRect(wx + Math.cos(a) * wr * 1.12 - w * 0.025, wy + Math.sin(a) * wr * 1.12 - w * 0.025, w * 0.05, w * 0.05);
  }
  x.restore();
  // rim
  shieldPath(x, ox, oy, w, h);
  x.lineWidth = w * 0.045; x.strokeStyle = "#d8b048"; x.stroke();
}

let atlasTex: THREE.CanvasTexture | null = null;
function drawAtlas(c: HTMLCanvasElement) {
  const x = c.getContext("2d")!;
  x.clearRect(0, 0, A, A);
  const serif = `"Yrsa", "Palatino Linotype", Palatino, Georgia, serif`;
  // name boards: deep red, gold border, cream letters
  SIGN_TEXT.forEach((t, i) => {
    const px = (i % 2) * 512, py = Math.floor(i / 2) * 128;
    const g = x.createLinearGradient(0, py, 0, py + 128);
    g.addColorStop(0, "#9a3226"); g.addColorStop(1, "#7a241c");
    x.fillStyle = g; x.fillRect(px, py, 512, 128);
    x.strokeStyle = "#e2b850"; x.lineWidth = 7; x.strokeRect(px + 10, py + 10, 492, 108);
    x.lineWidth = 2; x.strokeRect(px + 19, py + 19, 474, 90);
    x.fillStyle = "#e2b850";
    for (const dx of [34, 478]) { x.beginPath(); x.arc(px + dx, py + 64, 7, 0, Math.PI * 2); x.fill(); }
    let fs = 76;
    x.font = `700 ${fs}px ${serif}`;
    while (x.measureText(t).width > 400 && fs > 40) { fs -= 4; x.font = `700 ${fs}px ${serif}`; }
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillStyle = "rgba(0,0,0,.35)"; x.fillText(t, px + 258, py + 70);
    x.fillStyle = "#fbefd0"; x.fillText(t, px + 256, py + 67);
  });
  // coat of arms
  drawWappen(x, 14, 650, 228, 300);
  // village flag 3:2: red over gold, coat of arms in the middle
  {
    const px = 256, py = 640;
    x.fillStyle = "#b3362a"; x.fillRect(px, py, 384, 128);
    x.fillStyle = "#e8b83c"; x.fillRect(px, py + 128, 384, 128);
    drawWappen(x, px + 152, py + 40, 110, 150);
  }
  // long facade banner: red with gold edges and the coat of arms, swallow tail cut by alpha
  {
    const px = 640, py = 640;
    x.save();
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + 128, py); x.lineTo(px + 128, py + 384); x.lineTo(px + 64, py + 330); x.lineTo(px, py + 384); x.closePath();
    x.clip();
    x.fillStyle = "#b3362a"; x.fillRect(px, py, 128, 384);
    x.fillStyle = "#e8b83c"; x.fillRect(px, py, 14, 384); x.fillRect(px + 114, py, 14, 384); x.fillRect(px, py, 128, 18);
    drawWappen(x, px + 22, py + 60, 84, 112);
    x.fillStyle = "#e8b83c"; x.fillRect(px + 30, py + 200, 68, 10); x.fillRect(px + 30, py + 222, 68, 10);
    x.restore();
  }
  // pennant: gold/red swallow tail
  {
    const px = 768, py = 640;
    x.save();
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + 256, py + 30); x.lineTo(px + 180, py + 80); x.lineTo(px + 256, py + 130); x.lineTo(px, py + 160); x.closePath();
    x.clip();
    x.fillStyle = "#e8b83c"; x.fillRect(px, py, 256, 80);
    x.fillStyle = "#b3362a"; x.fillRect(px, py + 80, 256, 80);
    x.restore();
  }
  // clock face
  {
    const cx = 896, cy = 912, r = 106;
    x.fillStyle = "#f4ead0"; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    x.lineWidth = 10; x.strokeStyle = "#c89a34"; x.stroke();
    x.fillStyle = "#2a2420";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      x.save(); x.translate(cx + Math.sin(a) * r * 0.8, cy - Math.cos(a) * r * 0.8); x.rotate(a);
      x.fillRect(-4, -12, 8, i % 3 === 0 ? 26 : 16); x.restore();
    }
    x.lineCap = "round"; x.strokeStyle = "#2a2420";
    x.lineWidth = 9; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + r * 0.32, cy - r * 0.35); x.stroke();
    x.lineWidth = 6; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx - r * 0.1, cy - r * 0.7); x.stroke();
    x.fillStyle = "#c89a34"; x.beginPath(); x.arc(cx, cy, 9, 0, Math.PI * 2); x.fill();
  }
}
export function civicAtlas(): THREE.CanvasTexture {
  if (atlasTex) return atlasTex;
  const c = document.createElement("canvas");
  c.width = c.height = A;
  drawAtlas(c);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  atlasTex = t;
  // redraw once the serif web font is there (first draw may use a fallback font)
  try { void document.fonts?.load(`700 40px "Yrsa"`).then(() => { drawAtlas(c); t.needsUpdate = true; }); } catch { /* no font API */ }
  return t;
}

let signMat: THREE.MeshStandardMaterial | null = null;
export function signMaterial(): THREE.MeshStandardMaterial {
  if (signMat) return signMat;
  signMat = new THREE.MeshStandardMaterial({ map: civicAtlas(), roughness: 0.8, alphaTest: 0.5, side: THREE.FrontSide });
  signMat.name = "civic-sign";
  return signMat;
}

/** shared wind clock of all flags */
export const flagU = { uFlagT: { value: 0 } };
let flagMat: THREE.MeshStandardMaterial | null = null;
export function flagMaterial(): THREE.MeshStandardMaterial {
  if (flagMat) return flagMat;
  const m = new THREE.MeshStandardMaterial({ map: civicAtlas(), roughness: 0.9, alphaTest: 0.5, side: THREE.DoubleSide });
  m.name = "civic-flag";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, flagU);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aWave;\nattribute vec3 aWDir;\nuniform float uFlagT;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        {
          float u = aWave.x;
          float w = sin( u * 5.5 - uFlagT * 4.2 + aWave.y ) * 0.8 + sin( u * 11.0 - uFlagT * 7.1 + aWave.y * 1.7 ) * 0.25;
          transformed += aWDir * ( w * aWave.z * u );
        }`);
  };
  m.customProgramCacheKey = () => "civic-flag-v1";
  flagMat = m;
  return m;
}

const tmpV = new THREE.Vector3();
/** Collects textured quads (signs, coat of arms) and waving cloth (flags, banners) of one building. */
export class Deco {
  private signs: THREE.BufferGeometry[] = [];
  private flags: THREE.BufferGeometry[] = [];

  /** flat textured quad, w × h, centred at the matrix origin, facing local +Z (back side optional, mirrored readable) */
  quad(r: Rect, w: number, h: number, m: THREE.Matrix4, back = false) {
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, r[0] + uv.getX(i) * (r[2] - r[0]), r[1] + uv.getY(i) * (r[3] - r[1]));
    const f = g.clone().applyMatrix4(m);
    this.signs.push(f);
    if (back) {
      const b = g.clone();
      b.rotateY(Math.PI);
      this.signs.push(b.applyMatrix4(m));
    }
    g.dispose();
  }

  /** waving cloth: w along local +X from the pole/rod (x = 0 at the fixed edge), h down from y = 0 (top edge) */
  cloth(r: Rect, w: number, h: number, m: THREE.Matrix4, amp: number, phase: number, hanging = false) {
    const sx = hanging ? 2 : 8, sy = hanging ? 8 : 3;
    const g = new THREE.PlaneGeometry(w, h, sx, sy);
    g.translate(w / 2, -h / 2, 0);
    const pos = g.getAttribute("position"), uv = g.getAttribute("uv") as THREE.BufferAttribute;
    const wave = new Float32Array(pos.count * 3), dir = new Float32Array(pos.count * 3);
    tmpV.set(0, 0, 1).transformDirection(m);
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, r[0] + uv.getX(i) * (r[2] - r[0]), r[1] + uv.getY(i) * (r[3] - r[1]));
      // hanging banners swing from the top edge, flags from the pole
      wave[i * 3] = hanging ? -pos.getY(i) / h : pos.getX(i) / w;
      wave[i * 3 + 1] = phase + (hanging ? pos.getX(i) * 3 : -pos.getY(i) * 2);
      wave[i * 3 + 2] = amp;
      dir[i * 3] = tmpV.x; dir[i * 3 + 1] = tmpV.y; dir[i * 3 + 2] = tmpV.z;
    }
    g.setAttribute("aWave", new THREE.BufferAttribute(wave, 3));
    g.setAttribute("aWDir", new THREE.BufferAttribute(dir, 3));
    g.applyMatrix4(m);
    this.flags.push(g);
  }

  build(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    if (this.signs.length) {
      const g = mergeGeometries(this.signs, false)!; for (const s of this.signs) s.dispose();
      const mesh = new THREE.Mesh(g, signMaterial()); mesh.name = "civic-signs"; out.push(mesh);
    }
    if (this.flags.length) {
      const g = mergeGeometries(this.flags, false)!; for (const s of this.flags) s.dispose();
      g.computeBoundingSphere(); g.boundingSphere!.radius += 0.2;
      const mesh = new THREE.Mesh(g, flagMaterial()); mesh.name = "civic-flags"; out.push(mesh);
    }
    this.signs = []; this.flags = [];
    return out;
  }
}

// ------------------------------------------------------------------ geometry helpers
/** window style of the council buildings */
export function civStyle(rnd: () => number, o: Partial<WallStyle> = {}): WallStyle {
  return {
    timber: false, timberCol: 0x4a3020, frameCol: CIV.white, shutterCol: CIV.red, flowerBoxes: false, litChance: 0.75, rnd,
    winW: 0.16, winH: 0.25, sill: "stone", surround: CIV.ochre, surroundKey: "paint", keystone: true, ...o,
  };
}

/** painted corner quoins (alternating long/short blocks) on the four vertical edges of a w × d block */
export function quoins(kit: Kit, w: number, d: number, y0: number, h: number, cx = 0, cz = 0, col = CIV.red) {
  const n = Math.max(2, Math.round(h / 0.11)), bh = h / n;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i < n; i++) {
    const long = i % 2 === 0;
    const y = y0 + bh * (i + 0.5);
    const lx = long ? 0.13 : 0.08, lz = long ? 0.08 : 0.13;
    kit.add("paint", box(lx, bh - 0.012, 0.012), { pos: [cx + sx * (w / 2 - lx / 2 + 0.004), y, cz + sz * (d / 2 + 0.004)], color: col });
    kit.add("paint", box(0.012, bh - 0.012, lz), { pos: [cx + sx * (w / 2 + 0.004), y, cz + sz * (d / 2 - lz / 2 + 0.004)], color: col });
  }
}

/** a stone block of the civic style: plinth, light ashlar walls, red quoins, ochre cornice band. Returns the faces. */
export function civicBlock(kit: Kit, o: { w: number; d: number; h: number; cx?: number; cz?: number; y0?: number; plinth?: boolean; band?: boolean; key?: MatKey; col?: number }): Faces {
  const cx = o.cx ?? 0, cz = o.cz ?? 0, y0 = o.y0 ?? 0.1;
  if (o.plinth ?? true) kit.add("ashlar", box(o.w + 0.08, y0 + 0.1, o.d + 0.08, 0.015), { pos: [cx, (y0 + 0.1) / 2 - 0.1, cz], color: CIV.plinth });
  kit.add(o.key ?? "plaster", box(o.w, o.h, o.d, 0.015), { pos: [cx, y0 + o.h / 2, cz], color: o.col ?? CIV.wall });
  quoins(kit, o.w, o.d, y0, o.h, cx, cz);
  if (o.band ?? true) {
    kit.add("paint", box(o.w + 0.05, 0.05, o.d + 0.05, 0.008), { pos: [cx, y0 + o.h - 0.025, cz], color: CIV.ochre });
    kit.add("paint", box(o.w + 0.03, 0.022, o.d + 0.03), { pos: [cx, y0 + o.h - 0.062, cz], color: CIV.red });
  }
  return boxFaces(o.w, o.d, y0, cx, cz);
}

/** storey cornice between floors */
export function stringCourse(kit: Kit, w: number, d: number, y: number, cx = 0, cz = 0) {
  kit.add("ashlar", box(w + 0.05, 0.045, d + 0.05, 0.008), { pos: [cx, y, cz], color: CIV.stone2 });
  kit.add("paint", box(w + 0.02, 0.02, d + 0.02), { pos: [cx, y - 0.035, cz], color: CIV.red });
}

/** windows evenly along a face */
export function civicWindows(kit: Kit, F: THREE.Matrix4, w: number, y: number, n: number, st: WallStyle, skipCentre = 0) {
  if (n <= 0) return;
  const m = 0.16;
  const xs: number[] = [];
  for (let i = 0; i < n; i++) xs.push(n === 1 ? 0 : -w / 2 + m + (i * (w - 2 * m)) / (n - 1));
  for (const x of xs) if (Math.abs(x) >= skipCentre) windowAt(kit, F, x, y, st);
}

/** civic entrance: arched door with stone frame, steps, lanterns */
export function civicDoor(kit: Kit, F: THREE.Matrix4, x = 0, w = 0.3, h = 0.5) {
  doorway(kit, F, x, { w, h, col: CIV.door, frame: CIV.stone2, frameKey: "ashlar", arch: true, steps: 2, lantern: false });
}

/** hip roof (Walmdach) as one solid; slate by default with red eaves boards and gilded finials. Returns ridge height. */
export function hipRoof(kit: Kit, snow: Kit, o: { w: number; d: number; eaveY: number; pitch?: number; ov?: number; th?: number; cx?: number; cz?: number; key?: MatKey; color?: number; trim?: number | null; finials?: boolean; pyramid?: boolean }) {
  const ov = o.ov ?? 0.11, th = o.th ?? 0.06, cx = o.cx ?? 0, cz = o.cz ?? 0;
  const along = o.w >= o.d;
  const L = (along ? o.w : o.d) / 2 + ov, S = (along ? o.d : o.w) / 2 + ov;
  const pitch = o.pitch ?? 1.0;
  const rise = (S - ov) * pitch;
  const ye = o.eaveY - ov * pitch, yr = o.eaveY + rise;
  const rl = o.pyramid ? 0.001 : Math.max(0.02, L - S); // half ridge length
  const P = (a: number, b: number, y: number) => (along ? new THREE.Vector3(cx + a, y, cz + b) : new THREE.Vector3(cx + b, y, cz + a));
  const pts = [P(-L, -S, ye), P(L, -S, ye), P(L, S, ye), P(-L, S, ye), P(-L, -S, ye - th), P(L, -S, ye - th), P(L, S, ye - th), P(-L, S, ye - th), P(-rl, 0, yr), P(rl, 0, yr)];
  const mk = (lift: number, grow: number) => {
    const q = pts.map((p) => new THREE.Vector3(cx + (p.x - cx) * grow, p.y + lift, cz + (p.z - cz) * grow));
    const g = new ConvexGeometry(q);
    const pos = g.getAttribute("position");
    const uv = new Float32Array(pos.count * 2);
    const sc = uvScale(o.key ?? "slate");
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), ue = new THREE.Vector3(), uu = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
      n.subVectors(b, a).cross(c.clone().sub(a)).normalize();
      if (Math.abs(n.y) > 0.98) { ue.set(1, 0, 0); uu.set(0, 0, 1); }
      else { ue.set(0, 1, 0).cross(n).normalize(); uu.crossVectors(n, ue).normalize(); }
      for (let k = 0; k < 3; k++) { const p = k === 0 ? a : k === 1 ? b : c; uv[(i + k) * 2] = p.dot(ue) * sc; uv[(i + k) * 2 + 1] = p.dot(uu) * sc; }
    }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return g;
  };
  kit.add(o.key ?? "slate", mk(0, 1), { keepUV: true, color: o.color ?? CIV.slate });
  snow.add("snow", mk(0.022, 1.005), { keepUV: true, color: 0xffffff });
  // red eaves boards
  if (o.trim !== null) {
    const tc = o.trim ?? CIV.red;
    const ex = along ? L : S, ez = along ? S : L;
    kit.add("paint", box(ex * 2 + 0.02, 0.045, 0.02), { pos: [cx, ye - 0.01, cz + ez + 0.006], color: tc });
    kit.add("paint", box(ex * 2 + 0.02, 0.045, 0.02), { pos: [cx, ye - 0.01, cz - ez - 0.006], color: tc });
    kit.add("paint", box(0.02, 0.045, ez * 2 + 0.02), { pos: [cx + ex + 0.006, ye - 0.01, cz], color: tc });
    kit.add("paint", box(0.02, 0.045, ez * 2 + 0.02), { pos: [cx - ex - 0.006, ye - 0.01, cz], color: tc });
  }
  // ridge cap + gilded finials
  if (!o.pyramid) kit.add("metal", cyl(0.03, 0.03, rl * 2 + 0.04, 8), { pos: [cx, yr + th * 0.4, cz], rot: along ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0], color: 0x4a4e54 });
  if (o.finials ?? true) for (const s of o.pyramid ? [0] : [-1, 1]) {
    const p = P(s * rl, 0, yr + th * 0.5);
    finial(kit, p.x, p.y, p.z, 1);
  }
  return { ridgeY: yr, eaveY: ye, rise };
}

/** gilded ball with a spike on a roof point */
export function finial(kit: Kit, x: number, y: number, z: number, s = 1) {
  kit.add("metal", cyl(0.008 * s, 0.012 * s, 0.1 * s, 6), { pos: [x, y + 0.05 * s, z], color: CIV.iron });
  kit.add("gold", sphere(0.03 * s, 10, 8), { pos: [x, y + 0.1 * s, z], color: CIV.gold });
  kit.add("gold", new THREE.ConeGeometry(0.01 * s, 0.07 * s, 6), { pos: [x, y + 0.16 * s, z], color: CIV.gold });
}

/** a bronze bell hanging from (x, y, z) (top of the crown) */
export function bell(kit: Kit, x: number, y: number, z: number, s = 1) {
  kit.add("gold", lathe([[0, 0], [0.02 * s, -0.005 * s], [0.035 * s, -0.04 * s], [0.045 * s, -0.09 * s], [0.07 * s, -0.12 * s], [0.07 * s, -0.13 * s], [0, -0.125 * s]], 14), { pos: [x, y, z], color: CIV.bronze });
  kit.add("metal", sphere(0.015 * s, 6, 5), { pos: [x, y - 0.13 * s, z], color: CIV.iron });
}

/** open bell-cote (Dachreiter) standing on a roof point: four posts, bell, small pyramid slate roof with finial */
export function bellCote(kit: Kit, snow: Kit, x: number, y: number, z: number, s = 1) {
  const a = 0.13 * s, h = 0.26 * s;
  kit.add("ashlar", box(a * 2 + 0.04, 0.08 * s, a * 2 + 0.04, 0.01), { pos: [x, y + 0.04 * s, z], color: CIV.stone });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.add("paint", box(0.03 * s, h, 0.03 * s), { pos: [x + sx * a, y + 0.08 * s + h / 2, z + sz * a], color: CIV.red });
  kit.add("paint", box(a * 2 + 0.05, 0.03 * s, a * 2 + 0.05), { pos: [x, y + 0.08 * s + h, z], color: CIV.ochre });
  bell(kit, x, y + 0.06 * s + h, z, s * 0.9);
  const ry = y + 0.1 * s + h;
  kit.add("slate", new THREE.ConeGeometry(a * 1.75, 0.32 * s, 4), { pos: [x, ry + 0.16 * s, z], rot: [0, Math.PI / 4, 0], color: CIV.slate });
  snow.add("snow", new THREE.ConeGeometry(a * 1.7, 0.16 * s, 4, 1, true), { pos: [x, ry + 0.12 * s, z], rot: [0, Math.PI / 4, 0], color: 0xffffff });
  finial(kit, x, ry + 0.3 * s, z, s);
}

/** painted name board over a door on face F (board frame in the kit, painted text in deco) */
export function nameBoard(kit: Kit, deco: Deco, F: THREE.Matrix4, kind: string, x: number, y: number, w = 0.58) {
  const slot = SIGN_SLOT[kind];
  if (slot === undefined) return;
  const h = w * (120 / 504);
  kit.add("wood", box(w + 0.04, h + 0.04, 0.025, 0.006), { pos: [x, y, 0.012], color: 0x4a2c1c, matrix: F });
  const m = new THREE.Matrix4().makeTranslation(x, y, 0.026).premultiply(F);
  deco.quad(R_SIGN(slot), w, h, m);
}

/** hanging sign on an iron bracket sticking out of face F (readable from both sides along the wall) */
export function hangingSign(kit: Kit, deco: Deco, F: THREE.Matrix4, kind: string, x: number, y: number, w = 0.36) {
  const slot = SIGN_SLOT[kind];
  if (slot === undefined) return;
  const h = w * (120 / 504), out = w / 2 + 0.07;
  kit.add("metal", box(0.014, 0.014, out + 0.04), { pos: [x, y, (out + 0.04) / 2], color: CIV.iron, matrix: F });
  kit.add("metal", box(0.01, 0.01, out * 0.8), { pos: [x, y - 0.06, out * 0.4], rot: [0.45, 0, 0], color: CIV.iron, matrix: F });
  for (const s of [-1, 1]) kit.add("metal", box(0.004, 0.04, 0.004), { pos: [x, y - 0.02, out / 2 + 0.04 + s * w * 0.38], color: CIV.iron, matrix: F });
  kit.add("wood", box(0.014, h + 0.03, w + 0.03, 0.004), { pos: [x, y - 0.04 - h / 2, out / 2 + 0.04], color: 0x4a2c1c, matrix: F });
  // both sides of the board (board plane = local YZ of the face)
  for (const s of [-1, 1]) {
    const m = new THREE.Matrix4().makeRotationY(s * Math.PI / 2).setPosition(x + s * 0.0085, y - 0.04 - h / 2, out / 2 + 0.04).premultiply(F);
    deco.quad(R_SIGN(slot), w, h, m);
  }
}

/** the coat of arms on face F, centred at (x, y), height s */
export function wappen(kit: Kit, deco: Deco, F: THREE.Matrix4, x: number, y: number, s = 0.22) {
  const w = s * (256 / 320);
  kit.add("ashlar", box(w + 0.05, s + 0.05, 0.02, 0.006), { pos: [x, y, 0.01], color: CIV.stone2, matrix: F });
  deco.quad(R_WAPPEN, w, s, new THREE.Matrix4().makeTranslation(x, y, 0.022).premultiply(F));
}

/** flag pole standing at (x, y, z) of height h; flag of size fw × fh flies along the direction yaw (local) */
export function flagPole(kit: Kit, deco: Deco, x: number, y: number, z: number, h: number, yaw: number, fw = 0.36, fh = 0.24, r: Rect = R_FLAG, phase = 0) {
  kit.add("wood", cyl(0.011, 0.016, h, 6), { pos: [x, y + h / 2, z], color: 0x5a3e28 });
  kit.add("gold", sphere(0.022, 8, 6), { pos: [x, y + h + 0.015, z], color: CIV.gold });
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y + h - 0.02, z);
  deco.cloth(r, fw, fh, m, fh * 0.22, phase);
}

/** long banner hanging from a short rod out of face F, top at (x, y) */
export function facadeBanner(kit: Kit, deco: Deco, F: THREE.Matrix4, x: number, y: number, w = 0.12, h = 0.36, phase = 0) {
  kit.add("metal", box(0.012, 0.012, 0.08), { pos: [x, y + 0.01, 0.04], color: CIV.iron, matrix: F });
  kit.add("wood", cyl(0.007, 0.007, w + 0.04, 5), { pos: [x, y, 0.07], rot: [0, 0, Math.PI / 2], color: CIV.gold, matrix: F });
  const m = new THREE.Matrix4().makeTranslation(x - w / 2, y, 0.075).premultiply(F);
  deco.cloth(R_BANNER, w, h, m, 0.02, phase, true);
}

/** clock face on face F */
export function clockFace(kit: Kit, deco: Deco, F: THREE.Matrix4, x: number, y: number, r = 0.1) {
  kit.add("ashlar", cyl(r + 0.02, r + 0.02, 0.02, 16), { pos: [x, y, 0.01], rot: [Math.PI / 2, 0, 0], color: CIV.stone2, matrix: F });
  deco.quad(R_CLOCK, r * 2, r * 2, new THREE.Matrix4().makeTranslation(x, y, 0.022).premultiply(F));
}
