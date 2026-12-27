import '../../../shared/contracts/index.ts';

/** #51 production chain + fields; backend-authoritative rules mapped to existing catalogs (20 §20.2/20.10, 06 §6.1). */
export type ResourceId = 'grain' | 'wood' | 'charcoal' | 'ore' | 'iron' | 'nails' | 'bread' | 'wildFood' | 'feverHerb' | 'salt' | 'ash' | 'oakBark' | 'ravenFeather' | 'water';
export type ForgeKind = 'tool' | 'axe' | 'pick' | 'hammer' | 'bellows' | 'spear' | 'nails';
export type RecipeAction = 'burn_charcoal' | 'mine_ore' | 'smelt_iron' | 'forge_item' | 'bake_bread';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type Recipe = {
  inputs: Partial<Record<ResourceId, number>>;
  outputs: { resource?: ResourceId; itemKind?: ForgeKind; quantity: number }[];
};

/** 06 §6.1 / 20 §20.10 recipes; durable items stay items, nails stay resource stock. */
export function recipeFor(action: RecipeAction, forgeKind?: ForgeKind): Recipe {
  switch (action) {
    case 'burn_charcoal':
      return { inputs: { wood: 2 }, outputs: [{ resource: 'charcoal', quantity: 1 }] };
    case 'mine_ore':
      return { inputs: {}, outputs: [{ resource: 'ore', quantity: 1 }] };
    case 'smelt_iron':
      return { inputs: { ore: 2, charcoal: 2 }, outputs: [{ resource: 'iron', quantity: 1 }] };
    case 'bake_bread':
      return { inputs: { grain: 4, wood: 1 }, outputs: [{ resource: 'bread', quantity: 8 }] };
    case 'forge_item': {
      const kind = forgeKind ?? 'tool';
      if (kind === 'nails') return { inputs: { iron: 0.5 }, outputs: [{ resource: 'nails', quantity: 4 }] };
      if (kind === 'bellows') return { inputs: { wood: 2, iron: 1 }, outputs: [{ itemKind: kind, quantity: 1 }] };
      if (kind === 'spear') return { inputs: { iron: 1, wood: 1 }, outputs: [{ itemKind: kind, quantity: 1 }] };
      return { inputs: { iron: 1, charcoal: 1 }, outputs: [{ itemKind: kind, quantity: 1 }] };
    }
  }
}

type ApplyResult =
  | { ok: true; stock: Partial<Record<ResourceId, number>>; items?: Partial<Record<ForgeKind, number>> }
  | { ok: false; code: string };

/** Apply one recipe atomically; insufficient stock rejects before mutation. */
export function applyRecipe(
  action: RecipeAction,
  forgeKind: ForgeKind | undefined,
  stock: Partial<Record<ResourceId, number>>,
  items: Partial<Record<ForgeKind, number>> = {},
): ApplyResult {
  const recipe = recipeFor(action, forgeKind);
  for (const [resource, qty] of Object.entries(recipe.inputs)) {
    if ((stock[resource as ResourceId] ?? 0) < qty!) return { ok: false, code: 'INSUFFICIENT_STOCK' };
  }
  const nextStock = { ...stock };
  const nextItems = { ...items };
  for (const [resource, qty] of Object.entries(recipe.inputs)) {
    nextStock[resource as ResourceId] = (nextStock[resource as ResourceId] ?? 0) - qty!;
  }
  let hasItemOutput = false;
  for (const output of recipe.outputs) {
    if (output.resource) {
      nextStock[output.resource] = (nextStock[output.resource] ?? 0) + output.quantity;
    } else if (output.itemKind) {
      nextItems[output.itemKind] = (nextItems[output.itemKind] ?? 0) + output.quantity;
      hasItemOutput = true;
    }
  }
  return hasItemOutput ? { ok: true, stock: nextStock, items: nextItems } : { ok: true, stock: nextStock };
}

const PLOT_BASE_YIELD = 1800;
const SEED_COST = PLOT_BASE_YIELD * 0.1; // 180 grain/plot (20 §20.2)

type SowResult = { ok: true; phase: 'sown'; grainStock: number } | { ok: false; code: string };
type TendResult = { ok: true; tended: number } | { ok: false; code: string };
type HarvestResult = { ok: true; phase: 'harvested'; yieldSubunits: number } | { ok: false; code: string };

/** Sowing window: spring days 20–70; seed cost 180 grain/plot. */
export function sowField(input: { season: Season; dayOfYear: number; grainStock: number }): SowResult {
  if (input.season !== 'spring' || input.dayOfYear < 20 || input.dayOfYear > 70) {
    return { ok: false, code: 'SOW_WINDOW' };
  }
  if (input.grainStock < SEED_COST) return { ok: false, code: 'INSUFFICIENT_SEED' };
  return { ok: true, phase: 'sown', grainStock: input.grainStock - SEED_COST };
}

/** Summer tending raises tended by .05, capped at 1. */
export function tendField(input: { season: Season; tended: number }): TendResult {
  if (input.season !== 'summer') return { ok: false, code: 'TEND_WINDOW' };
  return { ok: true, tended: Math.min(1, input.tended + 0.05) };
}

/** Autumn harvest days 200–260; yield multiplier + eighth-unit rounding (20 §20.2). */
export function harvestField(input: {
  season: Season; dayOfYear: number; phase: 'ripe'; tended: number; moisture: number;
  health: number; farmerSkill: number; goodHarvestFactor: number; cropFailureFactor: number; daysSinceRipe: number;
}): HarvestResult {
  if (input.season !== 'autumn' || input.dayOfYear < 200 || input.dayOfYear > 260 || input.phase !== 'ripe') {
    return { ok: false, code: 'HARVEST_WINDOW' };
  }
  const moistureFactor = Math.max(0.6, Math.min(1.15, 1 - Math.abs(input.moisture - 0.6)));
  const multiplier = (0.5 + 0.5 * input.tended) * moistureFactor * input.health *
    (0.5 + input.farmerSkill) * input.goodHarvestFactor * input.cropFailureFactor;
  const rotLossFactor = input.daysSinceRipe > 20 ? Math.max(0, 1 - 0.02 * (input.daysSinceRipe - 20)) : 1;
  const yieldSubunits = Math.floor(PLOT_BASE_YIELD * multiplier * rotLossFactor * 8);
  return { ok: true, phase: 'harvested', yieldSubunits };
}
