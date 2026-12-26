/**
 * 17 §17.3 instanced villagers: preallocated typed arrays, one matrix/color
 * slot per agent per part, dynamic usage, single upload per frame. Never
 * allocate per-frame JS objects; 138 agents × 6 parts ≈ 828 matrix writes.
 */

/** Shared part geometries: body/head/hat/cloak/emotion billboard/prop. */
export const VILLAGER_PARTS = ['body', 'head', 'hat', 'cloak', 'emotion', 'prop'] as const;
export type VillagerPart = (typeof VILLAGER_PARTS)[number];

/** 138 agents ≈ 6–10 draw calls, not 138 × 6. */
export const INSTANCED_MATRIX_BUDGET = 138 * 6;

export type InstancePool = {
  capacity: number;
  parts: readonly VillagerPart[];
  matrices: Float32Array; // capacity × parts × 16
  colors: Float32Array; // capacity × parts × 3
  usage: 'dynamic';
  dirty: boolean;
};

export function createInstancePool(capacity: number, parts: readonly VillagerPart[]): InstancePool {
  return {
    capacity,
    parts,
    matrices: new Float32Array(capacity * parts.length * 16),
    colors: new Float32Array(capacity * parts.length * 3),
    usage: 'dynamic', // instanceMatrix.setUsage(DynamicDrawUsage)
    dirty: false,
  };
}

/** Bounds-checked matrix write into the preallocated buffer; no growth. */
export function setInstanceMatrix(pool: InstancePool, part: VillagerPart, index: number, matrix16: Float32Array): boolean {
  const partIndex = pool.parts.indexOf(part);
  if (partIndex < 0 || index < 0 || index >= pool.capacity) return false;
  const offset = (index * pool.parts.length + partIndex) * 16;
  pool.matrices.set(matrix16.subarray(0, 16), offset);
  pool.dirty = true;
  return true;
}

export function setInstanceColor(pool: InstancePool, part: VillagerPart, index: number, rgb: Float32Array): boolean {
  const partIndex = pool.parts.indexOf(part);
  if (partIndex < 0 || index < 0 || index >= pool.capacity) return false;
  const offset = (index * pool.parts.length + partIndex) * 3;
  pool.colors.set(rgb.subarray(0, 3), offset);
  pool.dirty = true;
  return true;
}

/**
 * `instanceMatrix.needsUpdate` uploads once per frame: the first write flags
 * the upload; passing `consume=true` clears the flag after the upload.
 */
export function uploadOncePerFrame(pool: InstancePool, consume = false): boolean {
  if (!pool.dirty) return false;
  if (consume) pool.dirty = false;
  return true;
}
