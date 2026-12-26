import { describe, expect, test } from 'bun:test';
import {
  filterTrainingPairs, buildDataset, typeTokenRatio, duplicateConsecutiveQuotes,
  schemaPassRate, shadowEvaluate, promotionGate, trainingManifest,
  scanDatasetForSecrets, PROMOTION_TARGETS, type InferenceLogEntry,
} from '../src/ops/distillation.ts';

const pair = (i: number, locale: 'en' | 'pl' = 'en'): InferenceLogEntry => ({
  promptHash: `ph-${i}`,
  systemPreamble: 'medieval dialogue',
  context: `ctx-${i % 500}`, // 500 distinct contexts → duplicates get dropped
  response: JSON.stringify({
    slot: 'dialogue',
    topic: 'grain',
    turns: [
      { speaker: 'a001', text: `Turn one ${i}.` },
      { speaker: 'a002', text: `Turn two ${i}.` },
      { speaker: 'a001', text: `Turn three ${i}.` },
    ],
  }),
  category: 'dialogue',
  modelId: 'nemotron-30b',
  adapter: 'openai-chat',
  locale,
  latencyMs: 300,
  tick: i,
  shadow: false,
  fallback: false,
});

describe('T-DISTILL collection and filtering (07 §7.9)', () => {
  test('drops malformed JSON, fallback templates, duplicate contexts and shadow rows', () => {
    const entries: InferenceLogEntry[] = [
      pair(1),
      pair(1), // duplicate context → dropped
      { ...pair(2), response: 'not json' }, // malformed → dropped
      { ...pair(3), fallback: true }, // fallback template → dropped
      { ...pair(4), shadow: true }, // shadow rows are A/B logs → dropped
      { ...pair(5), response: JSON.stringify({ slot: 'dialogue', turns: [{ speaker: 'a', text: 'x' }] }) }, // 1 turn → dropped
      pair(6),
      pair(7, 'pl'),
    ];
    const pairs = filterTrainingPairs(entries);
    expect(pairs).toHaveLength(3); // entries 1, 6, 7
    expect(pairs.every((p) => p.turns.length >= 3 && p.turns.length <= 6)).toBe(true);
  });

  test('repetitive lines collapse: identical (context, response) pairs keep one', () => {
    const base = pair(10);
    const entries = [base, { ...base, tick: 99 }]; // same context+response, different tick
    const pairs = filterTrainingPairs(entries);
    expect(pairs).toHaveLength(1);
  });

  test('≥100k filtered pairs are loggable (~4 days at 1,000/h) — count gate', () => {
    expect(PROMOTION_TARGETS.minFilteredPairs).toBe(100000);
    // The filter is count-agnostic; the dataset script reports the count.
    const many = Array.from({ length: 1000 }, (_, i) => pair(i));
    expect(filterTrainingPairs(many).length).toBe(1000);
  });
});

describe('T-DISTILL dataset and holdout (07 §7.9 rule 3)', () => {
  test('holdout is whole conversations/agent pairs and a season — never individual turns', () => {
    const pairs = Array.from({ length: 200 }, (_, i) => pair(i));
    const dataset = buildDataset(filterTrainingPairs(pairs), { holdoutSeason: 'winter', holdoutFraction: 0.2 });
    // Train and holdout are disjoint by conversation (context), not by turn.
    const trainContexts = new Set(dataset.train.map((p) => p.context));
    const holdoutContexts = new Set(dataset.holdout.map((p) => p.context));
    for (const c of holdoutContexts) {
      expect(trainContexts.has(c)).toBe(false);
    }
    expect(dataset.holdout.length).toBeGreaterThan(0);
    expect(dataset.holdout.length + dataset.train.length).toBe(dataset.total);
    // Season holdout marked.
    expect(dataset.holdoutSeason).toBe('winter');
  });

  test('oracle/whisper stay separate datasets — never mixed into dialogue training', () => {
    const pairs = [pair(1), { ...pair(2), category: 'whisper' }, { ...pair(3), category: 'oracle' }];
    const dataset = buildDataset(filterTrainingPairs(pairs), { holdoutSeason: 'spring', holdoutFraction: 0.1 });
    const categories = new Set(dataset.train.concat(dataset.holdout).map((p) => p.category));
    expect(categories.has('dialogue')).toBe(true);
    // Separate heads: whisper/oracle pairs are routed out, not trained inline.
    expect(dataset.separate.categoryHeads).toContain('whisper');
    expect(dataset.separate.categoryHeads).toContain('oracle');
    const dialogueOnly = dataset.train.concat(dataset.holdout).every((p) => p.category === 'dialogue');
    expect(dialogueOnly).toBe(true);
  });
});

describe('T-DISTILL diversity and schema gates (07 §7.10)', () => {
  test('type-token ratio > 0.35 and zero duplicate consecutive quotes', () => {
    const diverse = Array.from({ length: 50 }, (_, i) =>
      Array.from({ length: 8 }, (_, w) => `w${i}_${w}`).join(' ')); // all tokens unique
    expect(typeTokenRatio(diverse)).toBeGreaterThan(0.35);
    expect(typeTokenRatio(diverse)).toBeCloseTo(1, 9);

    const repetitive = Array.from({ length: 50 }, () => 'the same quote again and again');
    expect(typeTokenRatio(repetitive)).toBeLessThanOrEqual(0.35);

    const turns = [
      { speaker: 'a001', text: 'Hello there.' },
      { speaker: 'a002', text: 'Hello there.' }, // duplicate consecutive → violation
    ];
    expect(duplicateConsecutiveQuotes(turns)).toHaveLength(1);
    expect(duplicateConsecutiveQuotes([{ speaker: 'a', text: 'x' }, { speaker: 'b', text: 'y' }])).toHaveLength(0);
  });

  test('schema pass rate: valid JSON, 3–6 turns, ≤160 chars/turn, ≥99% after one repair pass', () => {
    const good = Array.from({ length: 99 }, (_, i) => pair(i).response);
    const bad = ['not json', JSON.stringify({ slot: 'dialogue', turns: [] }), JSON.stringify({ slot: 'dialogue', turns: Array.from({ length: 7 }, (_, i) => ({ speaker: 'a', text: `t${i}` })) })];
    const rate = schemaPassRate(good.concat(bad));
    expect(rate).toBeCloseTo(99 / 102, 6);
    expect(rate).toBeLessThan(0.99); // fails the ≥99% gate at this rate
    expect(schemaPassRate(good.concat([good[0]!]))).toBe(1);

    // Over-long turn rejected.
    const long = JSON.stringify({ slot: 'dialogue', turns: Array.from({ length: 3 }, (_, i) => ({ speaker: 'a', text: 'x'.repeat(161) })) });
    expect(schemaPassRate([long])).toBe(0);
  });

  test('secret-string scan: dataset never carries hidden-law material', () => {
    const clean = [pair(1), pair(2)];
    expect(scanDatasetForSecrets(clean)).toEqual([]);

    const leaked = [{ ...pair(3), context: 'about L001 law' }, { ...pair(4), response: '{"truth_value":"true"}' }];
    const violations = scanDatasetForSecrets(leaked);
    expect(violations.length).toBeGreaterThanOrEqual(2);
    expect(violations.join(' ')).toMatch(/L001|truth_value/);
  });
});

describe('T-DISTILL shadow evaluation and promotion (07 §7.9 rules 5–6)', () => {
  test('shadow runs the candidate asynchronously and commits the primary only', () => {
    const samples = Array.from({ length: 20 }, (_, i) => ({
      input: `q${i}`,
      primary: { output: `primary-${i}`, latencyMs: 100 },
      candidate: { output: i === 0 ? 'different-0' : `primary-${i}`, latencyMs: 400 },
    }));
    const report = shadowEvaluate(samples);
    // Primary committed: candidate outputs never replace primary results.
    expect(report.committedOutputs).toEqual(samples.map((s) => s.primary.output));
    expect(report.agreementRate).toBeCloseTo(19 / 20, 9);
    expect(report.candidateP95Ms).toBeLessThanOrEqual(400);
  });

  test('promotion gate: p95 ≤800ms, fallback <0.2 at 10×, TTR >0.35, zero dups, schema ≥99%, parity', () => {
    const passing = {
      p95DialogueMs: 700,
      fallbackRate: 0.1,
      typeTokenRatio: 0.42,
      duplicateConsecutive: 0,
      schemaPassRate: 0.995,
      localeLeakage: 0.01,
      filteredPairs: 120000,
      parityEnPl: 0.98,
    };
    const result = promotionGate(passing);
    expect(result.promote).toBe(true);
    expect(result.violations).toEqual([]);
    expect(PROMOTION_TARGETS.p95DialogueMs).toBe(800);
    expect(PROMOTION_TARGETS.maxFallbackRate).toBe(0.2);

    // Each violation blocks promotion individually.
    expect(promotionGate({ ...passing, p95DialogueMs: 900 }).promote).toBe(false);
    expect(promotionGate({ ...passing, fallbackRate: 0.3 }).promote).toBe(false);
    expect(promotionGate({ ...passing, typeTokenRatio: 0.3 }).promote).toBe(false);
    expect(promotionGate({ ...passing, duplicateConsecutive: 1 }).promote).toBe(false);
    expect(promotionGate({ ...passing, schemaPassRate: 0.98 }).promote).toBe(false);
    expect(promotionGate({ ...passing, filteredPairs: 50000 }).promote).toBe(false);
  });

  test('training manifest records the teacher license before distilling (07 §7.9)', () => {
    const manifest = trainingManifest({
      teacherModel: 'nemotron-30b',
      teacherLicense: 'NVIDIA-Nemotron-Open-Model-License',
      baseModel: 'local-4b-base',
      loraRank: 16,
      locales: ['en', 'pl'],
    });
    expect(manifest.teacherLicense).toBe('NVIDIA-Nemotron-Open-Model-License');
    expect(manifest.note).toContain('design note, not legal advice');
    // Jeff is a decision model — never a prose teacher.
    expect(() => trainingManifest({ teacherModel: 'jeff-4b', teacherLicense: 'CC-BY-NC-4.0', baseModel: 'local-4b', loraRank: 16, locales: ['en'] })).toThrow();
  });
});

describe('T-DISTILL registration via capability slots only (07 §7.9 rule 6)', () => {
  test('dialogue-distilled-4b is registered with dialogue/whisper capabilities and zero code changes', async () => {
    const registry = await Bun.file('config/models.json').json() as {
      models: Record<string, { capabilities: string[]; adapter: string }>;
      routing: { when: { slot: string; event?: string }; prefer: string }[];
    };
    const distilled = registry.models['dialogue-distilled-4b']!;
    expect(distilled).toBeDefined();
    expect(distilled.capabilities).toContain('dialogue');
    expect(distilled.capabilities).toContain('whisper');
    // Decision capability absent: distillation never touches the decision slot.
    expect(distilled.capabilities).not.toContain('decision');
    // Rollout: routing prefers it for festival dialogue; slots keep Nemotron elsewhere.
    const festivalRule = registry.routing.find((r) => r.prefer === 'dialogue-distilled-4b');
    expect(festivalRule).toBeDefined();
    expect(festivalRule!.when.slot).toBe('dialogue');
  });
});
