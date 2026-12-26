import '../../../shared/contracts/index.ts';
import { roundHalfUp } from './ledger.ts';
import { createRngSubstream, inclusiveInt } from '../../../shared/src/determinism/rng.ts';
import * as detmath from '../../../shared/src/determinism/detmath.ts';

export type ResourceId = 'grain' | 'feverHerb' | 'wood' | 'charcoal' | 'ore' | 'iron'
  | 'nails' | 'bread' | 'wildFood' | 'salt' | 'ash' | 'oakBark' | 'ravenFeather' | 'water';

export type PriceSpec = { basePrice: number; targetCoverDays: number; dailyConsumption: number; initialStockSubunits?: number };

/** 20 §20.4 price update: pressure = ln(targetCover/max(cover,0.5)), EMA(0.2), exp clamp, integer round. */
export class PriceEngine {
  private specs = new Map<ResourceId, PriceSpec>();
  private stock = new Map<ResourceId, number>();
  private emaValues = new Map<ResourceId, number>();

  constructor(specs: Partial<Record<ResourceId, PriceSpec>>) {
    for (const [resource, spec] of Object.entries(specs)) {
      this.specs.set(resource as ResourceId, spec!);
      this.emaValues.set(resource as ResourceId, 0);
      this.stock.set(resource as ResourceId, spec!.initialStockSubunits ?? 0);
    }
  }

  setStock(resource: ResourceId, subunits: number): void { this.stock.set(resource, subunits); }
  ema(resource: ResourceId): number { return this.emaValues.get(resource) ?? 0; }

  price(resource: ResourceId): number {
    const spec = this.specs.get(resource);
    if (!spec) throw new Error(`MARKETS: unknown resource ${resource}`);
    const stockUnits = (this.stock.get(resource) ?? 0) / 8;
    const cover = stockUnits / Math.max(spec.dailyConsumption, 0.0001);
    const pressure = detmath.log(spec.targetCoverDays / Math.max(cover, 0.5));
    const prevEma = this.emaValues.get(resource) ?? 0;
    const newEma = 0.2 * pressure + 0.8 * prevEma;
    this.emaValues.set(resource, newEma);
    const clampedExponent = Math.max(-0.9, Math.min(1.4, newEma * 0.6));
    const raw = spec.basePrice * detmath.exp(clampedExponent);
    const clamped = Math.max(0.4 * spec.basePrice, Math.min(4 * spec.basePrice, raw));
    return Math.max(1, roundHalfUp(clamped));
  }
}

/** 20 §20.10 household demand: 3 rations/adult + 1.5/child, rounded up. */
export function householdDemand(adultCount: number, childCount: number): number {
  return Math.ceil(3 * adultCount + 1.5 * childCount);
}

export type FoodContract = {
  id: string; familyId: string; authorizedAdultIds: string[];
  targetDays: number; dailyLimitRations: number; ceilingPfennig: number; status: 'active' | 'suspended';
};

/** 20 §20.15 one standing food contract per occupied family. */
export function foodContractFor(familyId: string, authorizedAdultIds: string[]): FoodContract {
  return {
    id: `food-${familyId}`, familyId, authorizedAdultIds: [...authorizedAdultIds].sort(),
    targetDays: 2, dailyLimitRations: 50, ceilingPfennig: 16, status: 'active',
  };
}

export const PROVISIONER = { dailyQuota: 450, annualQuota: 120000, pricePerBread: 16 } as const;

export function provisionerDelivery(quota: { dailyRemaining: number; annualRemaining: number },
  rations: number): { bread: number; costPfennig: number } {
  const bread = Math.min(rations, quota.dailyRemaining, quota.annualRemaining);
  return { bread, costPfennig: bread * PROVISIONER.pricePerBread };
}

export function familyFoodOrder(args: {
  adultCount: number; childCount: number; breadStock: number; wildFoodStock: number;
  dailyLimitRations: number; ceilingPfennig: number; pricePerBread: number;
}): { rationsNeeded: number; costPfennig: number } {
  const demand = householdDemand(args.adultCount, args.childCount);
  const target = demand * 2; // 2-day reserve
  const accessible = args.breadStock + args.wildFoodStock;
  const needed = Math.max(0, Math.min(target - accessible, args.dailyLimitRations));
  return { rationsNeeded: needed, costPfennig: needed * args.pricePerBread };
}

export const CARAVAN = {
  intervalDays: 90, jitterDays: 30, minDays: 2, maxDays: 4,
  grainStock: 10000, woodStock: 2000, ironSlots: 200, pursePfennig: 300000,
  grainMultiplier: 1.6, woodMultiplier: 1.3, ironBuyMultiplier: 0.9,
} as const;

/** 20 §20.7 caravan arrival: every 90 days ± seeded 30-day jitter. */
export function caravanArrival(seed: string, fromDay: number): number {
  const rng = createRngSubstream([seed, fromDay, 'caravan:arrival', null, 0]);
  const jitter = inclusiveInt(rng, -CARAVAN.jitterDays, CARAVAN.jitterDays);
  return fromDay + CARAVAN.intervalDays + jitter;
}
