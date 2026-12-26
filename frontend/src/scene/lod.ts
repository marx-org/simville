/**
 * 17 §17.3/17.6 LOD: far crowds collapse to colored dots + household badges,
 * mid stays instanced primitives, near/selected upgrades to detailed meshes.
 * Quality tiers widen the bands (17 §17.6 LOD distance column).
 */

export type QualityTier = 'low' | 'medium' | 'high';
export type LodBucket = 'far' | 'mid' | 'near';

/** Distances in meters: far boundary and near (detailed) boundary per tier. */
export const LOD_DISTANCES: Record<QualityTier, { far: number; near: number }> = {
  low: { far: 40, near: 12 },
  medium: { far: 70, near: 20 },
  high: { far: 110, near: 30 },
};

export function lodForDistance(distance: number, tier: QualityTier): LodBucket {
  const { far, near } = LOD_DISTANCES[tier];
  if (distance >= far) return 'far';
  if (distance <= near) return 'near';
  return 'mid';
}
