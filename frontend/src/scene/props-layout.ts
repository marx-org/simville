export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TreeProp { x: number; z: number; scale: number; rot: number; h: number; s: number; l: number }
export interface RockProp { x: number; z: number; scale: number; rx: number; ry: number; rz: number }
export interface CropProp { x: number; z: number; scale: number; h: number; l: number }
export interface PropLayout { trees: TreeProp[]; rocks: RockProp[]; crops: CropProp[] }

/** Single source of truth for prop positions: renderer and colliders share this layout. */
export function generateProps(treeCount = 220, rockCount = 90, cropCap = 420): PropLayout {
  const rng = mulberry32(4242);
  const trees: TreeProp[] = [];
  const rocks: RockProp[] = [];
  const crops: CropProp[] = [];

  for (let attempt = 0; trees.length < treeCount && attempt < treeCount * 8; attempt++) {
    const x = -68 + rng() * 136;
    const z = -55 + rng() * 110;
    if (Math.hypot(x + 18, z) < 40 || Math.abs(x - (19 + Math.sin(z * 0.07) * 4.5)) < 5.5) continue;
    trees.push({
      x, z,
      scale: 0.7 + rng() * 0.9,
      rot: rng() * 6.28,
      h: 0.28 + rng() * 0.06,
      s: 0.42 + rng() * 0.2,
      l: 0.27 + rng() * 0.14,
    });
  }

  for (let i = 0; i < rockCount; i++) {
    const x = -60 + rng() * 120;
    const z = -50 + rng() * 100;
    if (Math.hypot(x + 18, z) < 38) continue;
    rocks.push({ x, z, scale: 0.4 + rng() * 1.3, rx: rng(), ry: rng() * 6, rz: rng() });
  }

  for (const [fx, fz, cols, rows] of [[34, -18, 14, 12], [36, 18, 12, 12], [-38, -30, 10, 8]] as Array<[number, number, number, number]>) {
    for (let cx = 0; cx < cols && crops.length < cropCap; cx++) {
      for (let cz = 0; cz < rows && crops.length < cropCap; cz++) {
        crops.push({ x: fx + cx * 1.4, z: fz + cz * 1.4, scale: 0.8 + rng() * 0.4, h: 0.24 + rng() * 0.06, l: 0.38 + rng() * 0.14 });
      }
    }
  }
  return { trees, rocks, crops };
}

export function riverCenterX(z: number): number { return 19 + Math.sin(z * 0.07) * 4.5; }
