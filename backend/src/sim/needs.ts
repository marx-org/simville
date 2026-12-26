import '../../../shared/contracts/index.ts';

export type Needs = {
  hunger: number; energy: number; loneliness: number; curiosity: number; boredom: number; conscience: number;
};

export const clampNeed = (value: number): number => Math.max(0, Math.min(100, value));

/** Coin is an integer ≥ 0 (13 §13.2 invariant 3). */
export const boundedCoin = (value: number): number => Math.max(0, Math.trunc(value));

export type DriftInput = {
  hungerRate: number;
  foodIntake: number;
  socialContact: number;
  discoveryMade: number;
  novelActivity: number;
  wakeCost: number;
  sleepGain: number;
  bereavement: number;
  sociability?: number;
  anxiety?: number;
};

/** 04 §4.2 need dynamics with temperament modulation; rates come from versioned config. */
export function driftNeeds(needs: Needs, input: DriftInput): Needs {
  const lonelinessGain = 1.5 * (1 - 0.5 * (input.sociability ?? 0)) * (1 + 0.5 * (input.anxiety ?? 0));
  return {
    hunger: clampNeed(needs.hunger + input.hungerRate - input.foodIntake),
    energy: clampNeed(needs.energy - input.wakeCost + input.sleepGain),
    loneliness: clampNeed(needs.loneliness + lonelinessGain - 18 * input.socialContact + 6 * input.bereavement),
    curiosity: clampNeed(needs.curiosity + 1.2 - 25 * input.discoveryMade),
    boredom: clampNeed(needs.boredom + 1.2 - 12 * input.novelActivity),
    conscience: clampNeed(needs.conscience),
  };
}
