/** #51 development: workshop population gates and prerequisite buildings. */
export type WorkshopKind = 'brickworks' | 'limekiln' | 'glassworks';

export const WORKSHOP_POP: Record<WorkshopKind, number> = {
  brickworks: 55,
  limekiln: 70,
  glassworks: 90,
};

/** limekiln requires brickworks; glassworks requires limekiln. */
export function canBuildWorkshop(kind: WorkshopKind, population: number, built: WorkshopKind[]): boolean {
  if (population < WORKSHOP_POP[kind]) return false;
  if (kind === 'limekiln' && !built.includes('brickworks')) return false;
  if (kind === 'glassworks' && !built.includes('limekiln')) return false;
  return true;
}
