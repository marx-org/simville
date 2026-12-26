import { describe, expect, test } from 'bun:test';
import { buildComparisonView, buildPackCards, type RunResultLike } from '../src/panels/experiments.ts';

const run = (over: Partial<RunResultLike> = {}): RunResultLike => ({
  seed: 'thecity-001',
  ticksCompleted: 8640,
  finalPopulation: 140,
  digest: 'abc123',
  errors: 0,
  invariantViolations: 0,
  pack: null,
  ...over,
});

describe('T-EXP experiment panel model (14 §14.1 P6)', () => {
  test('identical runs compare clean', () => {
    const view = buildComparisonView(run(), run());
    expect(view.identical).toBe(true);
    expect(view.sameSeed).toBe(true);
    expect(view.divergences).toEqual([]);
    expect(view.rows).toHaveLength(7);
    expect(view.rows.every((r) => !r.diverged)).toBe(true);
  });

  test('divergences name the differing fields', () => {
    const view = buildComparisonView(run(), run({ finalPopulation: 138, digest: 'xyz789', pack: 'tax_vs_defense' }));
    expect(view.identical).toBe(false);
    expect(view.divergences.sort()).toEqual(['digest', 'finalPopulation', 'pack']);
    const popRow = view.rows.find((r) => r.field === 'finalPopulation')!;
    expect(popRow.a).toBe('140');
    expect(popRow.b).toBe('138');
    expect(popRow.diverged).toBe(true);
  });

  test('different seeds are flagged', () => {
    const view = buildComparisonView(run(), run({ seed: 'thecity-002' }));
    expect(view.sameSeed).toBe(false);
    expect(view.divergences).toContain('seed');
  });

  test('pack cards copy defensively', () => {
    const packs = [{ id: 'p1', tension: 'tension text', levers: ['a', 'b'], defaults: { a: 1 } }];
    const cards = buildPackCards(packs);
    expect(cards[0]!.levers).toEqual(['a', 'b']);
    cards[0]!.levers.push('c');
    expect(packs[0]!.levers).toEqual(['a', 'b']); // original untouched
  });
});
