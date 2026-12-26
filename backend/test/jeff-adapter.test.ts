import { describe, expect, test } from 'bun:test';
import { JeffAdapter, buildJeffRequest, parseJeffResponse, type JeffRequestInput } from '../src/inference/jeff.ts';
import { validateContract } from '../../shared/src/validate.ts';

const recordedRequest = await Bun.file(new URL('./fixtures/systemone-request.json', import.meta.url)).json();
const recordedResponse = await Bun.file(new URL('./fixtures/systemone-response.json', import.meta.url)).json();

const fixtureInput: JeffRequestInput = {
  modelId: 'Jeff-1.1-Qwen-4B',
  profile: {
    id: 'a001', name: 'Cäcilia Wolf', kind: 'villager', ageYears: 36, profession: 'night watchwoman',
    traits: { curiosity: 0.62, anxiety: 0.31, sociability: 0.44, stubbornness: 0.71 },
    needs: { hunger: 4, energy: 35, loneliness: 44, curiosity: 16, boredom: 14, conscience: 32 },
    shownEmotion: 'calm', ownFeltEmotion: 'calm',
    beliefs: [{ id: 'h-9', claim: 'fever herb works only after rain', confidence: 0.82 }],
    perceivedOthers: [
      { id: 'a002', name: 'Velt Haberkorn', mood: 'calm', trust: 0.5 },
      { id: 'a003', name: 'Selma Wendsrich', mood: 'calm', trust: 0.4 },
    ],
  },
  axes: { light: 61, shadow: 24, intentionality: 58 },
  mood: { felt: 'calm', shown: 'calm' },
  context: 'night watch, rain stopped two hours ago, church bell rang, stranger at gate',
  question: 'Does she confront the merchant about the missing grain?',
  options: [
    { id: 'confront_publicly', label: 'confront him publicly' },
    { id: 'report_to_council', label: 'warn the council quietly' },
    { id: 'keep_watch', label: 'say nothing and keep watch' },
    { id: 'search', label: 'search his cart at midnight' },
  ],
};

type StubResponse = { status: number; body: unknown };

function stubFetch(response: StubResponse | (() => StubResponse)) {
  return async (_url: string, _init?: RequestInit): Promise<Response> => {
    const r = typeof response === 'function' ? response() : response;
    return new Response(JSON.stringify(r.body), { status: r.status });
  };
}

describe('Jeff /v1/systemone contract (07 §7.2.1)', () => {
  test('request mapping matches the recorded fixture exactly', () => {
    const request = buildJeffRequest(fixtureInput);
    expect(request).toEqual(recordedRequest);
  });

  test('request mapping strips hidden-law ids from beliefs (secret scan)', () => {
    const request = buildJeffRequest(fixtureInput);
    expect(JSON.stringify(request)).not.toContain('h-9');
    expect(JSON.stringify(request)).not.toMatch(/truthValue|hiddenLaw/i);
  });

  test('response parsing normalizes once and matches option key set', () => {
    const result = parseJeffResponse(recordedResponse, ['confront_publicly', 'report_to_council', 'keep_watch', 'search']);
    expect(result.slot).toBe('decision');
    const probs = result.probabilities;
    expect(Object.keys(probs).sort()).toEqual(['confront_publicly', 'keep_watch', 'report_to_council', 'search']);
    const sum = Object.values(probs).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 9);
    expect(probs['confront_publicly']).toBeCloseTo(0.42, 9);
  });

  test('unnormalized response is normalized exactly once', () => {
    const raw = { answers: { decision: { probabilities: { a: 2, b: 2, c: 4 } } } };
    const result = parseJeffResponse(raw, ['a', 'b', 'c']);
    expect(result.probabilities['a']).toBeCloseTo(0.25, 9);
    expect(result.probabilities['c']).toBeCloseTo(0.5, 9);
  });

  test('option key set mismatch rejects', () => {
    expect(() => parseJeffResponse(recordedResponse, ['confront_publicly', 'search']))
      .toThrow(/JEFF_OPTIONS_MISMATCH/);
    expect(() => parseJeffResponse(recordedResponse, ['a', 'b', 'c', 'd', 'e']))
      .toThrow(/JEFF_OPTIONS_MISMATCH/);
  });

  test('negative, non-finite or zero-sum probabilities reject', () => {
    expect(() => parseJeffResponse({ answers: { decision: { probabilities: { a: -1, b: 2 } } } }, ['a', 'b']))
      .toThrow(/JEFF_SCHEMA/);
    expect(() => parseJeffResponse({ answers: { decision: { probabilities: { a: NaN, b: 1 } } } }, ['a', 'b']))
      .toThrow(/JEFF_SCHEMA/);
    expect(() => parseJeffResponse({ answers: { decision: { probabilities: { a: 0, b: 0 } } } }, ['a', 'b']))
      .toThrow(/JEFF_SCHEMA/);
  });

  test('HTTP 422 → JEFF_SCHEMA, 500 → JEFF_SERVER, timeout → JEFF_TIMEOUT', async () => {
    const adapter422 = new JeffAdapter('http://127.0.0.1:8013', 'Jeff-1.1-Qwen-4B', stubFetch({ status: 422, body: { error: 'schema' } }));
    await expect(adapter422.infer({ slot: 'decision', request: fixtureInput }))
      .rejects.toThrow(/JEFF_SCHEMA/);

    const adapter500 = new JeffAdapter('http://127.0.0.1:8013', 'Jeff-1.1-Qwen-4B', stubFetch({ status: 500, body: { error: 'boom' } }));
    await expect(adapter500.infer({ slot: 'decision', request: fixtureInput }))
      .rejects.toThrow(/JEFF_SERVER/);

    const timeoutFetch = async (_url: string, init?: RequestInit): Promise<Response> => {
      await new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
      throw new Error('unreachable');
    };
    const adapterTimeout = new JeffAdapter('http://127.0.0.1:8013', 'Jeff-1.1-Qwen-4B', timeoutFetch);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 10);
    await expect(adapterTimeout.infer({ slot: 'decision', request: fixtureInput }, controller.signal))
      .rejects.toThrow(/JEFF_TIMEOUT/);
  });

  test('endpoint is server root; /v1/systemone appended exactly once', async () => {
    let seenUrl = '';
    const fetchImpl = async (url: string): Promise<Response> => {
      seenUrl = url;
      return new Response(JSON.stringify(recordedResponse), { status: 200 });
    };
    const adapter = new JeffAdapter('http://127.0.0.1:8013/', 'Jeff-1.1-Qwen-4B', fetchImpl);
    await adapter.infer({ slot: 'decision', request: fixtureInput });
    expect(seenUrl).toBe('http://127.0.0.1:8013/v1/systemone');
  });

  test('adapter result validates against SlotResult contract', () => {
    const result = parseJeffResponse(recordedResponse, ['confront_publicly', 'report_to_council', 'keep_watch', 'search']);
    expect(validateContract('SlotResult', result).ok).toBe(true);
  });

  test('health reports latency; unreachable → ok false', async () => {
    const ok = new JeffAdapter('http://127.0.0.1:8013', 'Jeff-1.1-Qwen-4B',
      stubFetch({ status: 200, body: recordedResponse }));
    const health = await ok.health();
    expect(health.ok).toBe(true);
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);

    const down = new JeffAdapter('http://127.0.0.1:8013', 'Jeff-1.1-Qwen-4B',
      async () => { throw new Error('ECONNREFUSED'); });
    expect((await down.health()).ok).toBe(false);
  });
});
