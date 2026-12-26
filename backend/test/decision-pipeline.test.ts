import { describe, expect, test } from 'bun:test';
import {
  effectiveDeadlineMs, tickIntervalMs, validateProbabilityVector, maskIllegal,
  applyCategoricalModifiers, blendProbabilityVectors, sampleDecision,
  buildDecisionContext, RULE_BLEND_LAMBDA,
} from '../src/sim/decision-pipeline.ts';

describe('T-CLOCK effective deadline (18 §18.4)', () => {
  test('tick interval: 1× = 1 sim minute per wall second → 60000ms per tick', () => {
    expect(tickIntervalMs(1)).toBe(60000);
    expect(tickIntervalMs(10)).toBe(6000);
    expect(tickIntervalMs(60)).toBe(1000);
    expect(tickIntervalMs(600)).toBe(100);
  });

  test('effective = min(slot.deadlineMs, tickFraction × tickIntervalMs)', () => {
    const decision = { deadlineMs: 200, tickFraction: 0.5 };
    expect(effectiveDeadlineMs(decision, 1)).toBe(200);
    expect(effectiveDeadlineMs(decision, 10)).toBe(200);
    expect(effectiveDeadlineMs(decision, 60)).toBe(200);
    expect(effectiveDeadlineMs(decision, 600)).toBe(50); // 0.5 × 100
    const dialogue = { deadlineMs: 6000, tickFraction: 1 };
    expect(effectiveDeadlineMs(dialogue, 60)).toBe(1000);
    expect(effectiveDeadlineMs(dialogue, 600)).toBe(100);
    const narrative = { deadlineMs: 20000 }; // no tickFraction
    expect(effectiveDeadlineMs(narrative, 600)).toBe(20000);
  });
});

describe('probability vector validation (07 §7.2.1, 19 §19.5)', () => {
  const ids = ['a', 'b', 'c'];

  test('valid vector passes', () => {
    expect(validateProbabilityVector({ a: 0.2, b: 0.3, c: 0.5 }, ids).ok).toBe(true);
  });

  test('missing options fail safely', () => {
    const result = validateProbabilityVector({ a: 0.5, b: 0.5 }, ids);
    expect(result.ok).toBe(false);
  });

  test('NaN, negative and nonfinite entries fail safely', () => {
    expect(validateProbabilityVector({ a: NaN, b: 0.5, c: 0.5 }, ids).ok).toBe(false);
    expect(validateProbabilityVector({ a: -0.1, b: 0.6, c: 0.5 }, ids).ok).toBe(false);
    expect(validateProbabilityVector({ a: Infinity, b: 0.5, c: 0.5 }, ids).ok).toBe(false);
  });

  test('extra keys fail; zero sum fails', () => {
    expect(validateProbabilityVector({ a: 0.5, b: 0.5, c: 0, extra: 0.1 }, ids).ok).toBe(false);
    expect(validateProbabilityVector({ a: 0, b: 0, c: 0 }, ids).ok).toBe(false);
  });
});

describe('legality masking and categorical modifiers (19 §19.5)', () => {
  test('mask zeroes illegal options and renormalizes', () => {
    const masked = maskIllegal({ a: 0.5, b: 0.3, c: 0.2 }, new Set(['a', 'c']), 'c');
    expect(masked['b']).toBe(0);
    expect(masked['a']).toBeCloseTo(0.5 / 0.7, 9);
    expect(masked['c']).toBeCloseTo(0.2 / 0.7, 9);
    expect(masked['a']! + masked['b']! + masked['c']!).toBeCloseTo(1, 9);
  });

  test('all-masked falls back to the situation default option', () => {
    const masked = maskIllegal({ a: 0.5, b: 0.5 }, new Set(), 'default');
    expect(masked['default']).toBe(1);
  });

  test('zero modifiers preserve probabilities within 1e-12', () => {
    const p: Record<string, number> = { a: 0.25, b: 0.25, c: 0.5 };
    const out = applyCategoricalModifiers(p, {});
    for (const k of Object.keys(p)) {
      expect(Math.abs(out[k]! - p[k]!)).toBeLessThan(1e-12);
    }
  });

  test('conscience-style modifier shifts in log space; p=0 stays exactly 0', () => {
    const p = { transgress: 0.5, safe: 0.5, dead: 0 };
    const out = applyCategoricalModifiers(p, { transgress: -3.0 });
    expect(out['dead']).toBe(0); // no log0/Infinity persisted
    expect(out['transgress']!).toBeLessThan(p['transgress']!);
    expect(out['safe']!).toBeGreaterThan(p['safe']!);
    expect(out['transgress']! + out['safe']! + out['dead']!).toBeCloseTo(1, 9);
  });

  test('blend λ=0.25; λ=1 (no model) returns pRules', () => {
    const model = { a: 1, b: 0 };
    const rules = { a: 0, b: 1 };
    const blended = blendProbabilityVectors(model, rules, RULE_BLEND_LAMBDA);
    expect(blended['a']).toBeCloseTo(0.75, 9);
    expect(blended['b']).toBeCloseTo(0.25, 9);
    const noModel = blendProbabilityVectors(null, rules, 1);
    expect(noModel).toEqual(rules);
  });

  test('sampleDecision rolls the agent decision RNG substream deterministically', () => {
    const p = { a: 0.25, b: 0.25, c: 0.5 };
    expect(sampleDecision(p, 0.1)).toBe('a');
    expect(sampleDecision(p, 0.3)).toBe('b');
    expect(sampleDecision(p, 0.6)).toBe('c');
    expect(sampleDecision(p, 0.999)).toBe('c');
    expect(sampleDecision(p, 0)).toBe('a');
  });
});

describe('adapter-neutral English decision context (07 §7.5, 19 §19.5)', () => {
  test('context carries profile, mood, needs and question; English only; no hidden-law ids', () => {
    const context = buildDecisionContext({
      profile: {
        name: 'Cäcilia Wolf', ageYears: 36, profession: 'night watchwoman',
        traits: { curiosity: 0.62, anxiety: 0.31, sociability: 0.44, stubbornness: 0.71 },
      },
      mood: { felt: 'calm', shown: 'calm' },
      needs: { hunger: 4, energy: 35, loneliness: 44, curiosity: 16, boredom: 14, conscience: 32 },
      question: 'Does she confront the merchant about the missing grain?',
    });
    const serialized = JSON.stringify(context);
    expect(serialized).toContain('Does she confront the merchant');
    expect(serialized).toContain('Cäcilia Wolf');
    expect(serialized).toContain('"hunger":4');
    expect(serialized).toContain('calm');
    expect(serialized).not.toMatch(/truthValue|hiddenLaw|hypothesisId/i);
    expect(serialized).not.toMatch(/[ąćęłńóśźż]{2,}/); // no Polish diacritic prose (English context)
  });
});
