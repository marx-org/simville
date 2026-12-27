/** #51 land: full map dimensions, field-clearing cost and discovery records. */
export const LAND_W = 128;
export const LAND_H = 96;

/** Worker-minutes to clear one tile: open 950 / forest 1900. */
export function clearFieldCost(terrain: 'open' | 'forest'): number {
  return terrain === 'open' ? 950 : 1900;
}

/** Discovery is a persisted record, not a prose claim. */
export function discoverPlace(id: string, day: number, by: string): { id: string; found: number; by: string } {
  return { id, found: day, by };
}
