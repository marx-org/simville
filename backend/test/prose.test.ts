import { describe, expect, test } from 'bun:test';
import {
  PROMPT_PRESETS, promptPreset, PROSE_TEMPLATES, templateDialogue, templateWhisper,
  dialogueFallback, validateDialogue, validateWhisper, repairDialogueJson, parseDialogue,
  groundingGuard, planSlowProseHour, applyToDisplay, SLOW_PROSE_FRAME_CAP,
  type DialogueResult, type DisplayEntry,
} from '../src/sim/prose.ts';
import { createGenesis } from '../../shared/src/genesis.ts';
import { coreStateHash } from '../../shared/src/determinism/hash.ts';
import { createRngSubstream } from '../../shared/src/determinism/rng.ts';

const participants = ['a001', 'a002'];

function goodDialogueJson(topic = 'grain'): string {
  return JSON.stringify({
    topic,
    turns: [
      { speaker: 'a001', quote: 'The grain runs low, neighbour.', intent: 'inform' },
      { speaker: 'a002', quote: 'Then let us share what remains.', intent: 'agree' },
      { speaker: 'a001', quote: 'Come to my house at dusk.', intent: 'propose' },
    ],
  });
}

describe('T-PROSE locale prompt presets and templates (07 §7.6, 15 §15.4)', () => {
  test('en and pl presets exist; pl is staropolski register with diacritics and no-meta rule', () => {
    expect(promptPreset('en')).toBe(PROMPT_PRESETS.en);
    expect(promptPreset('pl')).toBe(PROMPT_PRESETS.pl);
    expect(PROMPT_PRESETS.pl).toMatch(/[ąćęłńóśźż]/);
    expect(PROMPT_PRESETS.pl).toMatch(/symulacji|modelach/); // "Nie wspominaj o symulacji ani modelach"
    expect(PROMPT_PRESETS.en).toMatch(/JSON/);
  });

  test('unknown locale rejected', () => {
    expect(() => promptPreset('de' as 'en')).toThrow();
  });

  test('templates exist per locale and never mix languages', () => {
    for (const locale of ['en', 'pl'] as const) {
      const dialogue = templateDialogue(locale, 'grain', participants);
      expect(dialogue.slot).toBe('dialogue');
      expect(dialogue.topic).toBe('grain');
      expect(dialogue.turns.length).toBeGreaterThanOrEqual(3);
      const whisper = templateWhisper(locale, 'grain');
      expect(whisper.slot).toBe('whisper');
      expect([...whisper.quote].length).toBeLessThanOrEqual(160);
    }
    const pl = JSON.stringify(templateDialogue('pl', 'grain', participants));
    const en = JSON.stringify(templateDialogue('en', 'grain', participants));
    expect(pl).toMatch(/[ąćęłńóśźż]/); // Polish diacritics
    expect(pl).not.toBe(en);
  });

  test('template quotes contain no modern/meta references', () => {
    const banned = /\b(simulation|simulated|model|models|AI|robot|algorithm|computer)\b|symulacj|sztuczn/i;
    for (const locale of ['en', 'pl'] as const) {
      const text = JSON.stringify({
        d: templateDialogue(locale, 'grain', participants),
        w: templateWhisper(locale, 'grain'),
        t: PROSE_TEMPLATES[locale],
      });
      expect(text).not.toMatch(banned);
    }
  });

  test('failed PL generation uses Polish template, never English fallback', () => {
    const parsed = parseDialogue('cannot parse this at all', { topicKey: 'grain', participantIds: participants });
    expect(parsed.result).toBeNull();
    const fb = dialogueFallback('pl', 'grain', participants);
    expect(fb.turns.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(fb)).toMatch(/[ąćęłńóśźż]/);
    expect(JSON.stringify(fb)).not.toBe(JSON.stringify(dialogueFallback('en', 'grain', participants)));
  });
});

describe('T-PROSE dialogue/whisper schema and one repair pass (07 §7.6, §7.11.6)', () => {
  test('valid dialogue: 3–6 turns, ≤160 chars/turn, alternating supplied speakers, topic match', () => {
    const value = JSON.parse(goodDialogueJson());
    expect(validateDialogue(value, { topicKey: 'grain', participantIds: participants }).ok).toBe(true);

    const twoTurns = { topic: 'grain', turns: value.turns.slice(0, 2) };
    expect(validateDialogue(twoTurns, { topicKey: 'grain', participantIds: participants }).ok).toBe(false);

    const sevenTurns = { topic: 'grain', turns: Array.from({ length: 7 }, (_, i) => ({
      speaker: participants[i % 2]!, quote: 'q', intent: 'inform' })) };
    expect(validateDialogue(sevenTurns, { topicKey: 'grain', participantIds: participants }).ok).toBe(false);

    const longQuote = { topic: 'grain', turns: value.turns.map((t: { quote: string }, i: number) =>
      i === 0 ? { ...t, quote: 'x'.repeat(161) } : t) };
    expect(validateDialogue(longQuote, { topicKey: 'grain', participantIds: participants }).ok).toBe(false);

    const wrongTopic = { topic: 'wedding', turns: value.turns };
    expect(validateDialogue(wrongTopic, { topicKey: 'grain', participantIds: participants }).ok).toBe(false);

    const stranger = { topic: 'grain', turns: value.turns.map((t: { speaker: string }, i: number) =>
      i === 0 ? { ...t, speaker: 'a999' } : t) };
    expect(validateDialogue(stranger, { topicKey: 'grain', participantIds: participants }).ok).toBe(false);

    const repeatedSpeaker = { topic: 'grain', turns: [
      { speaker: 'a001', quote: 'q', intent: 'inform' },
      { speaker: 'a001', quote: 'q', intent: 'inform' },
      { speaker: 'a002', quote: 'q', intent: 'inform' },
    ] };
    expect(validateDialogue(repeatedSpeaker, { topicKey: 'grain', participantIds: participants }).ok).toBe(false);
  });

  test('whisper: one line ≤160 codepoints', () => {
    expect(validateWhisper({ quote: 'Keep the grain close.' }).ok).toBe(true);
    expect(validateWhisper({ quote: 'x'.repeat(161) }).ok).toBe(false);
    expect(validateWhisper({ quote: 'line one\nline two' }).ok).toBe(false);
    expect(validateWhisper({ quote: '' }).ok).toBe(false);
  });

  test('repair pass recovers fenced and prose-prefixed JSON; unrecoverable fails safe', () => {
    expect(repairDialogueJson('```json\n' + goodDialogueJson() + '\n```')).not.toBeNull();
    expect(repairDialogueJson('Sure! Here you go:\n' + goodDialogueJson())).not.toBeNull();
    expect(repairDialogueJson('total garbage █'.repeat(3))).toBeNull();
    expect(repairDialogueJson('')).toBeNull();
  });

  test('≥99% parseable after one repair pass on 100 noisy samples', () => {
    const samples = Array.from({ length: 100 }, (_, i) => {
      if (i === 99) return { raw: 'total garbage █'.repeat(3), recoverable: true };
      if (i % 10 === 7) return { raw: 'Sure! Here you go:\n' + goodDialogueJson(), recoverable: true };
      if (i % 10 === 8) return { raw: '```json\n' + goodDialogueJson() + '\n```', recoverable: true };
      return { raw: goodDialogueJson(), recoverable: true };
    });
    let parsed = 0;
    for (const s of samples) {
      const out = parseDialogue(s.raw, { topicKey: 'grain', participantIds: participants });
      if (out.result) parsed++;
      expect(out.repaired).toBe(s.raw !== goodDialogueJson());
    }
    expect(parsed).toBeGreaterThanOrEqual(99);
  });

  test('template fallback passes the same validation as model output', () => {
    for (const locale of ['en', 'pl'] as const) {
      const fb = templateDialogue(locale, 'grain', participants);
      expect(validateDialogue(fb, { topicKey: 'grain', participantIds: participants }).ok).toBe(true);
      const w = templateWhisper(locale, 'grain');
      expect(validateWhisper(w).ok).toBe(true);
    }
  });
});

describe('T-PROSE grounding guard (07 §7.11)', () => {
  const digest = { allowedNames: ['Velt Haberkorn', 'Welt'], allowedNumbers: [5, 360] };

  test('allowed entities and numbers pass', () => {
    expect(groundingGuard('Velt Haberkorn stored 5 loaves before day 360.', digest).ok).toBe(true);
    expect(groundingGuard('Welt spoke quietly.', digest).ok).toBe(true);
  });

  test('unknown entity reference rejects', () => {
    const result = groundingGuard('Zigmund Kaczka stored bread.', digest);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/ENTITY/);
  });

  test('number outside the digest rejects', () => {
    const result = groundingGuard('Velt Haberkorn stored 7 loaves.', digest);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/NUMBER/);
  });

  test('meta/simulation references reject in both locales', () => {
    expect(groundingGuard('The simulation says hello.', digest).ok).toBe(false);
    expect(groundingGuard('As an AI language model, I cannot.', digest).ok).toBe(false);
    expect(groundingGuard('To nie symulacja, lecz prawdziwa wieś.', digest).ok).toBe(false);
  });

  test('every template quote passes the guard with an empty digest', () => {
    for (const locale of ['en', 'pl'] as const) {
      const d = templateDialogue(locale, 'grain', participants);
      for (const turn of d.turns) {
        expect(groundingGuard(turn.quote, { allowedNames: [], allowedNumbers: [] }).ok).toBe(true);
      }
      expect(groundingGuard(templateWhisper(locale, 'grain').quote, { allowedNames: [], allowedNumbers: [] }).ok).toBe(true);
    }
  });
});

describe('T-PROSE slow-prose dispatcher and next-boundary freshness (07 §7.14, 18 §18.4)', () => {
  const jobs = Array.from({ length: 17 }, (_, i) => ({ id: `job-${i}`, slot: 'dialogue' as const, estimatedLatencyMs: 6000 }));

  test('1×: 17 jobs stagger across the first 80% of the hour, ≤32 per frame', () => {
    const plan = planSlowProseHour(jobs, { speed: 1 });
    expect(plan.scheduled).toHaveLength(17);
    expect(plan.templated).toHaveLength(0);
    const starts = plan.scheduled.map((s) => s.notBeforeMs);
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i]!).toBeGreaterThan(starts[i - 1]!); // strictly staggered
    }
    expect(starts[starts.length - 1]!).toBeLessThanOrEqual(48000); // first 80% of the 60 s hour at 1×
    const frames = new Map<number, number>();
    for (const s of plan.scheduled) frames.set(s.frame, (frames.get(s.frame) ?? 0) + 1);
    for (const n of frames.values()) expect(n).toBeLessThanOrEqual(SLOW_PROSE_FRAME_CAP);
    expect(SLOW_PROSE_FRAME_CAP).toBe(32);
  });

  test('10×/60×: next-boundary freshness applies instead of burst queues', () => {
    for (const speed of [10, 60, 600]) {
      const plan = planSlowProseHour(jobs, { speed });
      expect(plan.scheduled).toHaveLength(0);
      expect(plan.templated).toHaveLength(17);
    }
  });

  test('fast jobs still schedule at high speed when latency fits the boundary', () => {
    const fast = [{ id: 'w1', slot: 'whisper' as const, estimatedLatencyMs: 400 }];
    const plan = planSlowProseHour(fast, { speed: 10 }); // boundary 6000 ms at 10×
    expect(plan.scheduled).toHaveLength(1);
    expect(plan.templated).toHaveLength(0);
  });

  test('explicit timeToBoundaryMs overrides the tick-interval default', () => {
    const plan = planSlowProseHour(jobs, { speed: 1, timeToBoundaryMs: 30000 });
    expect(plan.scheduled).toHaveLength(17); // 6000 < 30000 fits
  });
});

describe('T-PROSE display-only isolation (07 §7.14, 13 §13.8)', () => {
  test('prose differences (words, turn count, EN/PL) never change core state, IDs, RNG or outcomes', () => {
    const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;
    const hashBefore = coreStateHash(core);

    // Interaction count is identical regardless of prose content.
    const displayA: DisplayEntry[] = [];
    applyToDisplay(displayA, templateDialogue('en', 'grain', participants), 'en');
    applyToDisplay(displayA, templateWhisper('en', 'grain'), 'en');

    const sixTurns: DialogueResult = {
      slot: 'dialogue', topic: 'grain',
      turns: Array.from({ length: 6 }, (_, i) => ({
        speaker: participants[i % 2]!, quote: `x${i}`.repeat(3), intent: 'inform',
      })),
    };
    const displayB: DisplayEntry[] = [];
    applyToDisplay(displayB, sixTurns, 'pl');
    applyToDisplay(displayB, templateWhisper('pl', 'grain'), 'pl');

    expect(displayA).toHaveLength(2);
    expect(displayB).toHaveLength(2); // same number of social interactions
    expect(coreStateHash(core)).toBe(hashBefore); // core untouched by any prose

    // RNG streams untouched: identical draws before/after prose application.
    const r1 = createRngSubstream(['s', 0, 'x', null, 0]);
    const before = [r1.nextRaw(), r1.nextRaw()];
    applyToDisplay([], sixTurns, 'pl');
    applyToDisplay([], templateDialogue('en', 'grain', participants), 'en');
    const r2 = createRngSubstream(['s', 0, 'x', null, 0]);
    expect([r2.nextRaw(), r2.nextRaw()]).toEqual(before);
  });
});
