import { BUBBLE_CAPS } from './quality-governor.ts';
import type { QualityTier } from './lod.ts';

/** #56 non-character effects/overlay budgets; no villager rigs or people-look code. */
export type DioramaEffectBudget = { particles: number; effects: number; shadows: boolean };

export const EFFECT_BUDGETS: Record<QualityTier, DioramaEffectBudget> = {
  low: { particles: 48, effects: 3, shadows: false },
  medium: { particles: 96, effects: 5, shadows: true },
  high: { particles: 160, effects: 7, shadows: true },
};

export function effectBudget(tier: QualityTier): DioramaEffectBudget {
  return EFFECT_BUDGETS[tier];
}

export type BubbleCandidate = {
  id: string;
  untilSimMinute: number;
  priority: number;
  text: string;
};

/** Pooled overlay: same-language bubbles capped by quality tier, expired dropped, priority first. */
export function selectBubbles(
  candidates: readonly BubbleCandidate[],
  tier: QualityTier,
  nowSimMinute: number,
): BubbleCandidate[] {
  const cap = BUBBLE_CAPS[tier];
  return candidates
    .filter((c) => c.untilSimMinute > nowSimMinute)
    .sort((a, b) => b.priority - a.priority || b.untilSimMinute - a.untilSimMinute || a.id.localeCompare(b.id))
    .slice(0, cap);
}

const SEASON_LIGHT = {
  spring: { tint: [0.98, 1.07, 0.9] as const, ice: 0, snowing: 0 },
  summer: { tint: [1.03, 1.01, 0.84] as const, ice: 0, snowing: 0 },
  autumn: { tint: [1.22, 0.92, 0.6] as const, ice: 0, snowing: 0 },
  winter: { tint: [0.86, 0.9, 0.92] as const, ice: 0.8, snowing: 0.4 },
};

/** Season/day sky and water parameters derived from village hour (no wall time). */
export function seasonLight(
  season: keyof typeof SEASON_LIGHT,
  hour: number,
): { dayness: number; ice: number; snowing: number; tint: readonly [number, number, number] } {
  const elevation = Math.sin(((hour - 6) / 12) * Math.PI);
  const dayness = Math.max(0, Math.min(1, elevation));
  return { dayness, ...SEASON_LIGHT[season] };
}

/** Character assets stay excluded from the non-character diorama (#41). */
export function assertNoCharacterAssets(entries: readonly { path: string }[]): void {
  for (const entry of entries) {
    if (/characters\/|people(?:-look)?\.ts|villager\.glb/i.test(entry.path)) {
      throw new Error(`CHARACTER_ASSET_EXCLUDED: ${entry.path}`);
    }
  }
}
