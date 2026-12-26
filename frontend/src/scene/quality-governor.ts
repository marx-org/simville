import type { QualityTier } from './lod.ts';

/**
 * 17 §17.6 adaptive quality governor: EMA frame time over ~60 frames with
 * hysteresis; steps down above 26ms and up below 16ms sustained for 3s.
 * Manual override pins the tier. The governor is observable (Übersicht debug
 * view exposes EMA, active tier/mode and the bubble cap).
 */

export type GovernorMode = 'auto' | QualityTier;

/** Bubble caps per tier — single source for all docs (17 §17.6). */
export const BUBBLE_CAPS: Record<QualityTier, number> = { low: 6, medium: 10, high: 12 };

export const EMA_FRAMES = 60;
export const STEP_DOWN_MS = 26;
export const STEP_UP_MS = 16;
export const HYSTERESIS_MS = 3000;

const TIER_ORDER: readonly QualityTier[] = ['low', 'medium', 'high'];

export type QualitySnapshot = {
  tier: QualityTier;
  mode: GovernorMode;
  emaMs: number;
  bubbleCap: number;
};

export type QualityGovernor = {
  observe(frameMs: number, nowMs: number): void;
  tier(): QualityTier;
  mode(): GovernorMode;
  setMode(mode: GovernorMode): void;
  emaMs(): number;
  observable(): QualitySnapshot;
};

export function createQualityGovernor(mode: GovernorMode = 'auto', initialTier?: QualityTier): QualityGovernor {
  let currentMode = mode;
  // Manual override pins the tier from creation; auto starts from the probe.
  let tier = mode === 'auto' ? (initialTier ?? 'medium') : mode;
  const alpha = 2 / (EMA_FRAMES + 1);
  let ema = 16.7; // start at 60fps assumption
  let downSince: number | null = null;
  let upSince: number | null = null;

  const stepDown = () => {
    const i = TIER_ORDER.indexOf(tier);
    if (i > 0) tier = TIER_ORDER[i - 1]!;
  };
  const stepUp = () => {
    const i = TIER_ORDER.indexOf(tier);
    if (i < TIER_ORDER.length - 1) tier = TIER_ORDER[i + 1]!;
  };

  return {
    observe(frameMs, nowMs) {
      ema += (frameMs - ema) * alpha;
      if (currentMode !== 'auto') return; // manual override pins the tier

      // Hysteresis: thresholds must hold for 3s before stepping.
      if (ema > STEP_DOWN_MS) {
        downSince = downSince ?? nowMs;
        upSince = null;
        if (nowMs - downSince >= HYSTERESIS_MS) {
          stepDown();
          downSince = null;
        }
      } else if (ema < STEP_UP_MS) {
        upSince = upSince ?? nowMs;
        downSince = null;
        if (nowMs - upSince >= HYSTERESIS_MS) {
          stepUp();
          upSince = null;
        }
      } else {
        downSince = null;
        upSince = null;
      }
    },
    tier: () => tier,
    mode: () => currentMode,
    setMode(next) {
      currentMode = next;
      if (next !== 'auto') tier = next;
    },
    emaMs: () => ema,
    observable: () => ({ tier, mode: currentMode, emaMs: ema, bubbleCap: BUBBLE_CAPS[tier] }),
  };
}
