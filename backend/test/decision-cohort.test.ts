import { describe, expect, test } from 'bun:test';
import { DecisionPipeline, CohortCoordinator, type DecisionOutcome } from '../src/sim/decision-pipeline.ts';

const options = [{ id: 'a', legal: true }, { id: 'b', legal: true }];
const pRules = { a: 0.5, b: 0.5 };

function decideInput(i: number, extra: Record<string, unknown> = {}) {
  return {
    requestId: `req-${i}`,
    agentId: `a${String(i).padStart(3, '0')}`,
    cohortKey: 'hour-7',
    options,
    pRules,
    context: { question: 'q' },
    roll: () => 0.4,
    tick: 7,
    ...extra,
  };
}

describe('T-MODEL cohort admission, single budget and cognition log (07 §7.7–7.8, 18 §18.4)', () => {
  test('25 same-hour choices with cap 12: at most 12 model attempts, rest straight rules', async () => {
    let modelCalls = 0;
    const gateway = {
      run: async () => {
        modelCalls++;
        return { result: { slot: 'decision', probabilities: { a: 0.5, b: 0.5 } }, model: 'jeff-4b', fellBack: false };
      },
    };
    const pipeline = new DecisionPipeline({ gateway, slot: { deadlineMs: 200, tickFraction: 0.5 }, cap: 12 });
    const outcomes = await Promise.all(Array.from({ length: 25 }, (_, i) => pipeline.decide(decideInput(i))));
    expect(outcomes).toHaveLength(25);
    expect(outcomes.filter((o) => o.admitted)).toHaveLength(12);
    expect(modelCalls).toBe(12);
    for (const o of outcomes) {
      expect(o.chosen === 'a' || o.chosen === 'b').toBe(true);
      expect(o.final['a']! + o.final['b']!).toBeCloseTo(1, 9);
    }
    expect(pipeline.cognition().entries()).toHaveLength(25);
  });

  test('one 200 ms cohort budget: slow model → unfinished requests use rules; no repeated chain budgets', async () => {
    let modelCalls = 0;
    const gateway = {
      // Ignores abort: a genuine late answer arrives at 500 ms, past the 200 ms budget.
      run: async () => {
        modelCalls++;
        await new Promise((r) => setTimeout(r, 500));
        return { result: { slot: 'decision', probabilities: { a: 1, b: 0 } }, model: 'jeff-4b', fellBack: false };
      },
    };
    const pipeline = new DecisionPipeline({ gateway, slot: { deadlineMs: 200, tickFraction: 0.5 }, cap: 12 });
    const started = performance.now();
    const outcomes = await Promise.all(Array.from({ length: 25 }, (_, i) => pipeline.decide(decideInput(i))));
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(450); // single shared budget, not 25 × 200 ms
    expect(modelCalls).toBe(12);
    expect(outcomes.every((o) => o.source === 'rules')).toBe(true); // unfinished → rules
    // Late model answers log LateCognition and never apply.
    await new Promise((r) => setTimeout(r, 600));
    expect(pipeline.cognition().lateEvents()).toHaveLength(12);
    for (const o of outcomes) expect(o.source).toBe('rules');
  });

  test('late model answer never mutates the committed outcome', async () => {
    let resolveModel!: (v: { result: unknown; model: string; fellBack: boolean }) => void;
    const gateway = {
      run: () => new Promise<{ result: unknown; model: string; fellBack: boolean }>((res) => { resolveModel = res; }),
    };
    const pipeline = new DecisionPipeline({ gateway, slot: { deadlineMs: 20, tickFraction: 1 }, cap: 12 });
    const outcome = await pipeline.decide(decideInput(0));
    expect(outcome.source).toBe('rules');
    const committed = { ...outcome };
    resolveModel({ result: { slot: 'decision', probabilities: { a: 1, b: 0 } }, model: 'jeff-4b', fellBack: false });
    await new Promise((r) => setTimeout(r, 50));
    expect(pipeline.cognition().lateEvents()).toHaveLength(1);
    const after = await Promise.resolve(outcome);
    expect(after.final).toEqual(committed.final);
    expect(after.chosen).toBe(committed.chosen);
  });

  test('missing/NaN/negative/nonfinite option vectors fail safely to rules', async () => {
    for (const bad of [
      { a: NaN, b: 0.5 },
      { a: -1, b: 2 },
      { a: 0.5 }, // missing b
      { a: Infinity, b: 0.5 },
    ]) {
      const gateway = {
        run: async () => ({ result: { slot: 'decision', probabilities: bad }, model: 'jeff-4b', fellBack: false }),
      };
      const pipeline = new DecisionPipeline({ gateway, slot: { deadlineMs: 200, tickFraction: 0.5 }, cap: 12 });
      const outcome = await pipeline.decide(decideInput(0));
      expect(outcome.source).toBe('rules');
      expect(outcome.pModel).toBeNull();
      expect(outcome.chosen === 'a' || outcome.chosen === 'b').toBe(true);
    }
  });

  test('effective deadline 50 ms for decision at 600× is enforced', async () => {
    const gateway = {
      run: async () => {
        await new Promise((r) => setTimeout(r, 150));
        return { result: { slot: 'decision', probabilities: { a: 1, b: 0 } }, model: 'jeff-4b', fellBack: false };
      },
    };
    const pipeline = new DecisionPipeline({ gateway, slot: { deadlineMs: 200, tickFraction: 0.5 }, cap: 12 });
    const started = performance.now();
    const outcome = await pipeline.decide(decideInput(0, { speed: 600 }));
    const elapsed = performance.now() - started;
    expect(outcome.source).toBe('rules');
    expect(elapsed).toBeLessThan(140); // 50 ms deadline fired, not the 150 ms model
  });

  test('zero categorical modifiers preserve model probabilities within 1e-12', async () => {
    const gateway = {
      run: async () => ({ result: { slot: 'decision', probabilities: { a: 0.3, b: 0.7 } }, model: 'jeff-4b', fellBack: false }),
    };
    const pipeline = new DecisionPipeline({ gateway, slot: { deadlineMs: 200, tickFraction: 0.5 }, cap: 12 });
    const outcome = await pipeline.decide(decideInput(0, { modifiers: {} }));
    expect(outcome.pModel).toEqual({ a: 0.3, b: 0.7 });
    // blend λ=0.25 with rules {0.5,0.5}: expected a = 0.75*0.3 + 0.25*0.5
    expect(outcome.final['a']).toBeCloseTo(0.75 * 0.3 + 0.25 * 0.5, 9);
    expect(outcome.source).toBe('model');
  });

  test('every applied model/fallback result is recorded for exact replay', async () => {
    const gateway = {
      run: async () => { throw new Error('ECONNREFUSED'); },
    };
    const pipeline = new DecisionPipeline({ gateway, slot: { deadlineMs: 200, tickFraction: 0.5 }, cap: 12 });
    const outcome = await pipeline.decide(decideInput(3, { tick: 1234 }));
    expect(outcome.source).toBe('rules');
    const entry = pipeline.cognition().entries()[0]!;
    expect(entry.requestId).toBe('req-3');
    expect(entry.agentId).toBe('a003');
    expect(entry.tick).toBe(1234);
    expect(entry.source).toBe('rules');
    expect(entry.model).toBeNull();
    expect(entry.pModel).toBeNull();
    expect(entry.pRules).toEqual(pRules);
    expect(entry.final).toEqual(outcome.final);
    expect(entry.chosen).toBe(outcome.chosen);
    expect(entry.latencyMs).toBeGreaterThanOrEqual(0);
  });

  test('coordinator enforces the cap per cohort key and releases slots', () => {
    const coord = new CohortCoordinator(2);
    expect(coord.admit('h1')).toBe(true);
    expect(coord.admit('h1')).toBe(true);
    expect(coord.admit('h1')).toBe(false);
    expect(coord.admit('h2')).toBe(true); // different cohort unaffected
    coord.release('h1');
    expect(coord.admit('h1')).toBe(true);
    expect(coord.activeCount('h1')).toBe(2);
  });
});
