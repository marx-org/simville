import '../../../shared/contracts/index.ts';
import type { Slot } from './registry.ts';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type AdapterCall = { slot: Slot; request: unknown };

export type ModelProbeResult = {
  modelId: string | null;
  serverVersion: string | null;
  capabilities: Slot[];
  logprobs: boolean;
  jsonSchema: boolean;
  maxContextTokens: number | null;
};

export type ModelAdapterLike = {
  modelName: string;
  kind: 'jeff-http' | 'openai-chat' | 'openai-logprobs' | 'rules' | 'noop';
  infer(call: AdapterCall, signal?: AbortSignal): Promise<unknown>;
  health(): Promise<{ ok: boolean; latencyMs?: number }>;
  capabilities(): Promise<ModelProbeResult>;
};

export type DecisionOptions = { id: string; label: string }[];

/** Compact decision context assembled by the gateway (07 §7.2.1/§7.5). */
export type JeffRequestInput = {
  modelId: string;
  profile: {
    id: string; name: string; kind: string; ageYears: number | null; profession: string;
    traits: { curiosity: number; anxiety: number; sociability: number; stubbornness: number; [k: string]: number };
    needs: { hunger: number; energy: number; loneliness: number; curiosity: number; boredom: number; conscience: number };
    shownEmotion: string; ownFeltEmotion: string;
    beliefs: { id: string; claim: string; confidence: number }[];
    perceivedOthers: { id: string; name: string; mood: string; trust: number }[];
  };
  axes: { light: number; shadow: number; intentionality: number };
  mood: { felt: string; shown: string };
  context: string;
  question: string;
  options: DecisionOptions;
};

/**
 * 07 §7.2.1 request mapping: compact profile in JSON state; criteria keys are
 * stable OptionIds. Hidden-law ids are stripped — prompts never carry them (§7.12).
 */
export function buildJeffRequest(input: JeffRequestInput): unknown {
  const criteria: Record<string, string> = {};
  for (const option of input.options) criteria[option.id] = option.label;
  return {
    model: input.modelId,
    state: {
      profile: {
        name: input.profile.name,
        age: input.profile.ageYears,
        profession: input.profile.profession,
      },
      traits: {
        curiosity: input.profile.traits.curiosity,
        anxiety: input.profile.traits.anxiety,
        sociability: input.profile.traits.sociability,
        stubbornness: input.profile.traits.stubbornness,
      },
      needs: {
        hunger: input.profile.needs.hunger,
        energy: input.profile.needs.energy,
        loneliness: input.profile.needs.loneliness,
        curiosity: input.profile.needs.curiosity,
        boredom: input.profile.needs.boredom,
        conscience: input.profile.needs.conscience,
      },
      light: input.axes.light,
      shadow: input.axes.shadow,
      intentionality: input.axes.intentionality,
      mood: { felt: input.mood.felt, shown: input.mood.shown },
      beliefs: input.profile.beliefs.map((b) => ({ claim: b.claim, confidence: b.confidence })),
      affiliations: input.profile.perceivedOthers.map((p) => p.name),
      context: input.context,
    },
    questions: {
      decision: {
        type: 'choice',
        instructions: input.question,
        criteria,
      },
    },
  };
}

/**
 * 07 §7.2.1 response parsing: exact option-key set, finite nonnegative entries,
 * positive sum; normalize once.
 */
export function parseJeffResponse(body: unknown, optionKeys: string[]): { slot: 'decision'; probabilities: Record<string, number> } {
  const answers = (body as { answers?: Record<string, { probabilities?: Record<string, number> }> })?.answers;
  const probabilities = answers?.['decision']?.probabilities;
  if (!probabilities || typeof probabilities !== 'object') {
    throw new Error('JEFF_SCHEMA: response missing answers.decision.probabilities');
  }
  const keys = Object.keys(probabilities).sort();
  const expected = [...optionKeys].sort();
  if (keys.length !== expected.length || keys.some((k, i) => k !== expected[i])) {
    throw new Error('JEFF_OPTIONS_MISMATCH: response key set does not match the request option set');
  }
  let sum = 0;
  for (const key of keys) {
    const value = probabilities[key]!;
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`JEFF_SCHEMA: non-finite or negative probability for ${key}`);
    }
    sum += value;
  }
  if (sum <= 0) throw new Error('JEFF_SCHEMA: probability sum must be positive');
  const normalized: Record<string, number> = {};
  for (const key of keys) normalized[key] = probabilities[key]! / sum; // normalize once
  return { slot: 'decision', probabilities: normalized };
}

export class JeffError extends Error {
  constructor(public readonly code: 'JEFF_SCHEMA' | 'JEFF_SERVER' | 'JEFF_TIMEOUT' | 'JEFF_OPTIONS_MISMATCH', message: string) {
    super(message);
    this.name = 'JeffError';
  }
}

/** 07 §7.2.1: Jeff "System One" adapter, POST /v1/systemone on the server root. */
export class JeffAdapter implements ModelAdapterLike {
  readonly kind = 'jeff-http' as const;

  constructor(
    private readonly endpoint: string,
    private readonly modelId: string,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly bindingName?: string,
  ) {}

  get modelName(): string { return this.bindingName ?? this.modelId; }

  private get root(): string { return this.endpoint.replace(/\/+$/, ''); }

  async infer(call: AdapterCall, signal?: AbortSignal): Promise<unknown> {
    if (call.slot !== 'decision') throw new Error('JEFF_SCHEMA: jeff-http only serves the decision slot');
    const input = call.request as JeffRequestInput;
    const body = buildJeffRequest({ ...input, modelId: this.modelId });
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.root}/v1/systemone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (signal?.aborted) throw new JeffError('JEFF_TIMEOUT', `JEFF_TIMEOUT: request aborted after deadline (${String(err)})`);
      throw new JeffError('JEFF_SERVER', `JEFF_SERVER: transport failure ${String(err)}`);
    }
    if (res.status === 422) {
      throw new JeffError('JEFF_SCHEMA', 'JEFF_SCHEMA: server rejected the request (422)');
    }
    if (res.status >= 500) {
      throw new JeffError('JEFF_SERVER', `JEFF_SERVER: server error ${res.status}`);
    }
    if (!res.ok) {
      throw new JeffError('JEFF_SERVER', `JEFF_SERVER: unexpected status ${res.status}`);
    }
    const parsed = await res.json() as unknown;
    try {
      return parseJeffResponse(parsed, input.options.map((o) => o.id));
    } catch (err) {
      if (err instanceof JeffError) throw err;
      throw new JeffError('JEFF_SCHEMA', `JEFF_SCHEMA: ${(err as Error).message}`);
    }
  }

  /** Bounded transport warm-up probe (07 §7.14); separate from a real villager request. */
  async health(): Promise<{ ok: boolean; latencyMs?: number }> {
    const started = performance.now();
    try {
      const res = await this.fetchImpl(`${this.root}/v1/systemone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.modelId,
          state: {},
          questions: { ping: { type: 'choice', instructions: 'ping', criteria: { a: 'a', b: 'b' } } },
        }),
      });
      const latencyMs = performance.now() - started;
      return { ok: res.status === 200, latencyMs };
    } catch {
      return { ok: false };
    }
  }

  async capabilities(): Promise<ModelProbeResult> {
    const health = await this.health();
    return {
      modelId: health.ok ? this.modelId : null,
      serverVersion: null,
      capabilities: ['decision'],
      logprobs: false,
      jsonSchema: false,
      maxContextTokens: null,
    };
  }
}
