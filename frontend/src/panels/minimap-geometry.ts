/**
 * World→minimap normalization (#47): the map must show real village
 * positions, not a synthetic grid. Pure so it is testable without DOM.
 */
export function normalizePoint(x: number, z: number, width: number, height: number): { nx: number; nz: number } {
  return {
    nx: Math.max(0, Math.min(1, (x + width / 2) / width)),
    nz: Math.max(0, Math.min(1, (z + height / 2) / height)),
  };
}
