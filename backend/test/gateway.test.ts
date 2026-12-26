import { describe, expect, test } from 'bun:test';
import { InferenceGateway } from '../src/inference/gateway.ts';
import { RegistryStore } from '../src/inference/registry.ts';
import { exampleRegistry } from './fixtures/registry-fixture.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const decisionRequest = {
  slot: 'decision' as const,
  requestId: 'req-1',
  frame: 0,
  locale: 'en' as const,
  profile: {
    id: 'a001', name: 'Test', kind: 'villager', ageYears: 30, profession: 'farmer',
    traits: { curiosity: 0.5, anxiety: 0.5, sociability: 0.5, stubbornness: 0.5 },
    needs: { hunger: 50, energy: 50, loneliness: 50, curiosity: 50, boredom: 50, conscience: 50 },
    shownEmotion: 'calm', ownFeltEmotion: 'calm',
    beliefs: [], perceivedOthers: [],
  },
  axes: { light: 50, shadow: 50, intentionality: 50 },
  mood: { felt: 'calm', shown: 'calm' },
  context: 'test context',
  question: 'What does he do?',
  options: [
    { id: 'opt-a', label: 'option a' },
    { id: 'opt-b', label: 'option b' },
  ],
};

const proseRequest = {
  slot: 'whisper' as const,
  requestId: 'req-2',
  frame: 0,
  locale: 'en' as const,
  purpose: 'whisper' as const,
  participantIds: ['a001', 'a002'],
  topicKey: 'grain-shortage',
  profiles: [],
  facts: [],
  allowedNameAliases: {},
  contextQuotes: [],
};

function jeffStub() {
  return async (_url: string, init?: RequestInit): Promise<Response> => {
    // Echo normalized probabilities keyed by the request's own option ids.
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      questions?: { decision?: { criteria?: Record<string, string> } };
    };
    const keys = Object.keys(body.questions?.decision?.criteria ?? {});
    const probabilities = Object.fromEntries(keys.map((k) => [k, 1 / Math.max(1, keys.length)]));
    return new Response(JSON.stringify({
      answers: { decision: { probabilities } },
    }), { status: 200 });
  };
}

describe('T-MODEL inference gateway (07 §7.1/7.3/7.7)', () => {
  test('slot binds via registry only; adapter carries registry modelId', async () => {
    const store = new RegistryStore(clone(exampleRegistry));
    const gateway = new InferenceGateway(store, { fetchImpl: jeffStub() });
    const result = await gateway.run('decision', decisionRequest);
    expect(result.model).toBe('jeff-4b');
    expect(result.fellBack).toBe(false);
    expect((result.result as { slot: string }).slot).toBe('decision');
  });

  test('environment overrides take precedence over slots.*.primary', async () => {
    const store = new RegistryStore(clone(exampleRegistry));
    const gateway = new InferenceGateway(store, {
      fetchImpl: jeffStub(),
      env: { THECITY_SLOT_DECISION: 'logprobs-decision' },
    });
    const adapter = gateway.adapterForSlot('decision');
    expect(adapter.modelName).toBe('logprobs-decision');
  });

  test('failing primary falls back along the chain to the rules terminal', async () => {
    const store = new RegistryStore(clone(exampleRegistry));
    const gateway = new InferenceGateway(store, {
      fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
    });
    const result = await gateway.run('decision', decisionRequest);
    expect(result.fellBack).toBe(true);
    expect(result.model).toBe('rules');
    expect((result.result as { slot: string }).slot).toBe('decision');
    const probs = (result.result as { probabilities: Record<string, number> }).probabilities;
    expect(Object.keys(probs).sort()).toEqual(['opt-a', 'opt-b']);
  });

  test('noop suppresses prose only; decision with noop is invalid', async () => {
    const store = new RegistryStore(clone(exampleRegistry));
    const gateway = new InferenceGateway(store, { fetchImpl: jeffStub() });
    const whisperResult = await gateway.runBuiltin('whisper', 'noop', proseRequest);
    expect(whisperResult).toEqual({ slot: 'whisper', disabled: true });
    await expect(gateway.runBuiltin('decision', 'noop', decisionRequest))
      .rejects.toThrow(/NOOP_INVALID_FOR_DECISION/);
  });

  test('rules and templates builtins work offline with no endpoint', async () => {
    const store = new RegistryStore(clone(exampleRegistry));
    const gateway = new InferenceGateway(store);
    const decision = await gateway.runBuiltin('decision', 'rules', decisionRequest) as { slot: string };
    expect(decision.slot).toBe('decision');
    const whisper = await gateway.runBuiltin('whisper', 'templates', proseRequest) as { slot: string; quote?: string };
    expect(whisper.slot).toBe('whisper');
    expect(typeof whisper.quote).toBe('string');
  });

  test('hot reload swap: new revision routes new jobs; in-flight keeps old route; no state mutation', async () => {
    const registryA = clone(exampleRegistry);
    const registryB = clone(exampleRegistry);
    (registryB.slots as typeof exampleRegistry.slots).decision.primary = 'rules';

    const store = new RegistryStore(registryA);
    const gateway = new InferenceGateway(store, { fetchImpl: jeffStub() });

    // Sentinel: gateway must never touch caller state.
    const sentinel = clone(decisionRequest);
    const sentinelCopy = clone(decisionRequest);

    const inFlight = gateway.run('decision', sentinel); // captures jeff route (revision A)
    const swap = store.reload(registryB);
    expect(swap.swapped).toBe(true);

    const oldResult = await inFlight;
    expect(oldResult.model).toBe('jeff-4b'); // in-flight retained old revision route

    const newResult = await gateway.run('decision', clone(sentinel));
    expect(newResult.model).toBe('rules'); // new jobs use swapped route

    expect(sentinel).toEqual(sentinelCopy); // no state mutation anywhere
    expect(store.config.slots.decision!.primary).toBe('rules');
  });

  test('prose chain falls back to templates when models are down', async () => {
    const store = new RegistryStore(clone(exampleRegistry));
    const gateway = new InferenceGateway(store, {
      fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
    });
    const result = await gateway.run('whisper', proseRequest);
    expect(result.fellBack).toBe(true);
    expect((result.result as { slot: string }).slot).toBe('whisper');
  });
});
