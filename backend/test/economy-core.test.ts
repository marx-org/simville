import { describe, expect, test } from 'bun:test';
import {
  recipeFor,
  applyRecipe,
  sowField,
  tendField,
  harvestField,
} from '../src/sim/economy.ts';
import { canHypothesize, knownMods } from '../src/sim/knowledge-tree.ts';
import { canStartCart, cartSpeed, SITE_KINDS } from '../src/sim/transport.ts';
import { clearFieldCost, discoverPlace, LAND_W, LAND_H } from '../src/sim/land.ts';
import { canBuildWorkshop, WORKSHOP_POP } from '../src/sim/development.ts';

describe('economy / transport / land / knowledge / development (#51)', () => {
  test('production recipes map to existing resource/item catalogs', () => {
    expect(recipeFor('burn_charcoal')).toEqual({
      inputs: { wood: 2 },
      outputs: [{ resource: 'charcoal', quantity: 1 }],
    });
    expect(applyRecipe('burn_charcoal', undefined, { wood: 5 })).toEqual({
      ok: true, stock: { wood: 3, charcoal: 1 },
    });
    expect(applyRecipe('smelt_iron', undefined, { ore: 3, charcoal: 3 })).toEqual({
      ok: true, stock: { ore: 1, charcoal: 1, iron: 1 },
    });
    expect(applyRecipe('forge_item', 'nails', { iron: 1 })).toEqual({
      ok: true, stock: { iron: 0.5, nails: 4 },
    });
    expect(applyRecipe('bake_bread', undefined, { grain: 5, wood: 2 })).toEqual({
      ok: true, stock: { grain: 1, wood: 1, bread: 8 },
    });
    expect(applyRecipe('burn_charcoal', undefined, { wood: 1 }).ok).toBe(false);
  });

  test('field sowing/tending/harvest follow seasonal windows and yield rounding', () => {
    expect(sowField({ season: 'spring', dayOfYear: 20, grainStock: 200 })).toEqual({
      ok: true, phase: 'sown', grainStock: 20,
    });
    expect(sowField({ season: 'winter', dayOfYear: 20, grainStock: 200 }).ok).toBe(false);
    expect(tendField({ season: 'summer', tended: 0.5 })).toEqual({ ok: true, tended: 0.55 });
    expect(harvestField({
      season: 'autumn', dayOfYear: 220, phase: 'ripe', tended: 1, moisture: 0.6,
      health: 1, farmerSkill: 0.5, goodHarvestFactor: 1.1, cropFailureFactor: 1, daysSinceRipe: 0,
    })).toEqual({ ok: true, phase: 'harvested', yieldSubunits: 15840 });
  });

  test('knowledge tree requires discovered prerequisites and applies known mods', () => {
    const node = { id: 'field_rotation', tier: 2, requires: ['L001', 'L002'], mods: { cropYield: 1.1 } };
    expect(canHypothesize(node, ['L001'])).toBe(false);
    expect(canHypothesize(node, ['L001', 'L002'])).toBe(true);
    expect(knownMods([node], ['field_rotation'])).toEqual([{ cropYield: 1.1 }]);
  });

  test('transport sites and cart caps/speeds', () => {
    expect(SITE_KINDS).toEqual(['mine', 'kiln', 'smelter']);
    expect(canStartCart(6)).toBe(true);
    expect(canStartCart(7)).toBe(false);
    expect(cartSpeed('hand')).toBe(1.15);
    expect(cartSpeed('ox')).toBe(0.8);
  });

  test('land dimensions, clearing costs and discovery records', () => {
    expect(LAND_W).toBe(128);
    expect(LAND_H).toBe(96);
    expect(clearFieldCost('open')).toBe(950);
    expect(clearFieldCost('forest')).toBe(1900);
    expect(discoverPlace('p1', 10, 'a001')).toEqual({ id: 'p1', found: 10, by: 'a001' });
  });

  test('development workshops require population and prerequisite buildings', () => {
    expect(WORKSHOP_POP).toEqual({ brickworks: 55, limekiln: 70, glassworks: 90 });
    expect(canBuildWorkshop('brickworks', 55, [])).toBe(true);
    expect(canBuildWorkshop('brickworks', 54, [])).toBe(false);
    expect(canBuildWorkshop('limekiln', 70, ['brickworks'])).toBe(true);
    expect(canBuildWorkshop('limekiln', 70, [])).toBe(false);
    expect(canBuildWorkshop('glassworks', 90, ['limekiln'])).toBe(true);
  });
});
