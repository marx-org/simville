/** #51 transport: production-chain sites and bounded cart movement (06 §6.1). */
export const SITE_KINDS = ['mine', 'kiln', 'smelter'] as const;
export const MAX_ACTIVE_CARTS = 7;

/** At most 7 concurrent carts; no simulation RNG is touched. */
export function canStartCart(activeCount: number): boolean {
  return activeCount < MAX_ACTIVE_CARTS;
}

/** Hand cart 1.15 / ox cart 0.8 tiles per village minute; presentation-only speed. */
export function cartSpeed(kind: 'hand' | 'ox'): number {
  return kind === 'hand' ? 1.15 : 0.8;
}
