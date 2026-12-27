import { describe, expect, test } from 'bun:test';
import { effectiveDeadlineMs } from '../src/sim/decision-pipeline.ts';
import { dialogueFallback, whisperFallback } from '../src/sim/prose.ts';
import { filterTrainingPairs, promotionGate } from '../src/ops/distillation.ts';
import {
  CAPTURE_MAX_BYTES,
  shouldStopCapture,
  captureRecord,
  captureAllowed,
} from '../src/ops/capture.ts';

describe('AI layer + capture/distillation (#55)', () => {
  test('effective deadlines enforce tick budgets and speed limits', () => {
    expect(effectiveDeadlineMs({ deadlineMs: 200, tickFraction: 0.5 }, 600)).toBe(50);
    expect(effectiveDeadlineMs({ deadlineMs: 200, tickFraction: 0.5 }, 1)).toBe(200);
  });

  test('rules/templates fallback without waiting for models', () => {
    const dialogue = dialogueFallback('en', 'grain', ['a001', 'a002']);
    expect(dialogue.turns.length).toBe(3);
    expect(dialogue.turns[0]!.speaker).toBe('a001');
    expect(dialogue.turns[1]!.speaker).toBe('a002');
    expect(dialogue.turns[2]!.speaker).toBe('a001');
    expect(whisperFallback('pl', 'grain').quote).toContain('zboże');
  });

  test('distillation filters fallback rows and enforces promotion gates', () => {
    const entry = {
      promptHash: 'ph1', systemPreamble: 'x', context: 'ctx1',
      response: JSON.stringify({ slot: 'dialogue', turns: [
        { speaker: 'a', text: 'x' }, { speaker: 'b', text: 'y' }, { speaker: 'a', text: 'z' },
      ] }),
      category: 'dialogue', modelId: 'm', adapter: 'a', locale: 'en' as const,
      latencyMs: 100, tick: 1, shadow: false, fallback: false,
    };
    expect(filterTrainingPairs([entry])).toHaveLength(1);
    expect(filterTrainingPairs([{ ...entry, fallback: true }])).toHaveLength(0);
    const passing = {
      p95DialogueMs: 700, fallbackRate: 0.1, typeTokenRatio: 0.42,
      duplicateConsecutive: 0, schemaPassRate: 0.995, localeLeakage: 0.01,
      filteredPairs: 120000, parityEnPl: 0.98,
    };
    expect(promotionGate(passing).promote).toBe(true);
    expect(promotionGate({ ...passing, p95DialogueMs: 900 }).promote).toBe(false);
  });

  test('local LLM capture stops at 1 GB and never breaks the sim', () => {
    expect(CAPTURE_MAX_BYTES).toBe(1024 ** 3);
    expect(shouldStopCapture(CAPTURE_MAX_BYTES + 1)).toBe(true);
    expect(shouldStopCapture(CAPTURE_MAX_BYTES)).toBe(false);
    expect(captureRecord({ status: 'ok' })).toBe('{"status":"ok"}\n');
    expect(captureAllowed(false, CAPTURE_MAX_BYTES)).toBe(true);
    expect(captureAllowed(true, 0)).toBe(false);
  });
});
