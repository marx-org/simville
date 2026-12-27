// Soft chimney smoke: one Points object per building, particles simulated on the CPU.
import * as THREE from "three";

let smokeTex: THREE.Texture | null = null;
function texture(): THREE.Texture {
  if (smokeTex) return smokeTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grd.addColorStop(0, "rgba(255,255,255,0.9)");
  grd.addColorStop(0.45, "rgba(255,255,255,0.45)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  smokeTex = new THREE.CanvasTexture(c);
  smokeTex.colorSpace = THREE.SRGBColorSpace;
  return smokeTex;
}

let mat: THREE.PointsMaterial | null = null;
function material(): THREE.PointsMaterial {
  if (mat) return mat;
  mat = new THREE.PointsMaterial({
    size: 0.32, map: texture(), transparent: true, depthWrite: false,
    vertexColors: true, sizeAttenuation: true, color: 0xffffff,
  });
  return mat;
}

const PER = 7;
export class Smoke {
  points: THREE.Points;
  private ages: Float32Array;
  private seeds: Float32Array;
  private sources: THREE.Vector3[];
  /** 0..1 how much smoke (more in the evening, winter) */
  amount = 0.6;
  constructor(sources: THREE.Vector3[], rate = 1) {
    this.sources = sources;
    const n = sources.length * PER;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 4), 4));
    this.points = new THREE.Points(geo, material());
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.ages = new Float32Array(n);
    this.seeds = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.ages[i] = (i % PER) / PER; this.seeds[i] = Math.random(); }
    this.rate = rate;
  }
  rate: number;
  update(dt: number, time: number) {
    const pos = this.points.geometry.getAttribute("position") as THREE.BufferAttribute;
    const col = this.points.geometry.getAttribute("color") as THREE.BufferAttribute;
    const life = 4.5;
    for (let s = 0; s < this.sources.length; s++) {
      const src = this.sources[s]!;
      for (let k = 0; k < PER; k++) {
        const i = s * PER + k;
        let a = this.ages[i]! + (dt * this.rate) / life;
        if (a >= 1) { a -= 1; this.seeds[i] = Math.random(); }
        this.ages[i] = a;
        const sd = this.seeds[i]!;
        const rise = a * 1.1;
        const drift = a * a * 0.5;
        pos.setXYZ(i,
          src.x + drift * 0.8 + Math.sin(time * 0.9 + sd * 6 + a * 3) * 0.05 * a,
          src.y + rise,
          src.z + drift * 0.3 + Math.cos(time * 0.7 + sd * 5) * 0.04 * a);
        const alpha = Math.sin(Math.PI * Math.min(1, a * 1.15)) * 0.5 * this.amount;
        const g = 0.82 + sd * 0.12;
        col.setXYZW(i, g, g, g * 1.02, alpha);
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }
  dispose() { this.points.geometry.dispose(); }
}
