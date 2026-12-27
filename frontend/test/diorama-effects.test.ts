import { describe, expect, test } from 'bun:test';
import {
  EFFECT_BUDGETS,
  effectBudget,
  selectBubbles,
  seasonLight,
  assertNoCharacterAssets,
} from '../src/scene/effects-overlay.ts';

describe('3D non-character diorama effects/overlay (#56)', () => {
  test('effects and particles scale with quality tier; no character assets', () => {
    expect(EFFECT_BUDGETS.low.particles).toBeLessThan(EFFECT_BUDGETS.medium.particles);
    expect(EFFECT_BUDGETS.medium.particles).toBeLessThan(EFFECT_BUDGETS.high.particles);
    expect(effectBudget('low').shadows).toBe(false);
    expect(effectBudget('high').shadows).toBe(true);
    expect(() => assertNoCharacterAssets([{ path: 'frontend/public/textures/atlas.ktx2' }])).not.toThrow();
    expect(() => assertNoCharacterAssets([{ path: 'frontend/public/characters/villager.glb' }]))
      .toThrow(/CHARACTER_ASSET_EXCLUDED/);
    expect(() => assertNoCharacterAssets([{ path: 'client/three/people-look.ts' }]))
      .toThrow(/CHARACTER_ASSET_EXCLUDED/);
  });

  test('overlay bubble cap by tier, expiry and priority', () => {
    const candidates = Array.from({ length: 8 }, (_, i) => ({
      id: `b${i}`, untilSimMinute: 200 + i, priority: i === 7 ? 10 : 0, text: `quote ${i}`,
    }));
    candidates.push({ id: 'expired', untilSimMinute: 100, priority: 99, text: 'old' });
    const low = selectBubbles(candidates, 'low', 150);
    expect(low).toHaveLength(6);
    expect(low[0]!.id).toBe('b7');
    expect(low.some((b) => b.id === 'expired')).toBe(false);
    expect(selectBubbles(candidates, 'high', 150)).toHaveLength(8);
  });

  test('seasonal sky/water lighting drives dayness, ice and snow', () => {
    expect(seasonLight('winter', 12).dayness).toBe(1);
    expect(seasonLight('winter', 0).dayness).toBe(0);
    expect(seasonLight('winter', 12).ice).toBeGreaterThan(0);
    expect(seasonLight('winter', 12).snowing).toBeGreaterThan(0);
    expect(seasonLight('spring', 12).ice).toBe(0);
    expect(seasonLight('autumn', 12).tint[0]).toBeGreaterThan(seasonLight('spring', 12).tint[0]);
  });

  test('SceneView wires effects/overlay into live 3D rendering', async () => {
    const view = await Bun.file(new URL('../src/SceneView.tsx', import.meta.url)).text();
    expect(view).toContain("from './scene/effects-overlay.ts'");
    expect(view).toContain('seasonLight(');
    expect(view).toContain('selectBubbles(');
    expect(view).toContain('effectBudget(');
    const css = await Bun.file(new URL('../src/style.css', import.meta.url)).text();
    expect(css).toContain('.bubble-layer');
    expect(css).toContain('.speech-bubble');
  });
});
