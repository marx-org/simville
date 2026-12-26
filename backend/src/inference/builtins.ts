import type { AdapterCall, ModelAdapterLike, ModelProbeResult, DecisionOptions } from './jeff.ts';

type ProseRequest = {
  slot: 'dialogue' | 'whisper' | 'narrative';
  purpose?: 'conversation' | 'whisper' | 'weekly' | 'monthly' | 'oracle';
  topicKey?: string;
  participantIds?: string[];
};

type DecisionRequest = { options?: DecisionOptions };

/**
 * Deterministic built-in adapters (07 §7.2): rules/templates need no endpoint
 * or license and always terminate the fallback chain offline.
 */
export class RulesAdapter implements ModelAdapterLike {
  readonly kind = 'rules' as const;
  constructor(readonly modelName: string = 'rules', private readonly profile: 'rules' | 'templates' | 'structured-templates' = 'rules') {}

  async infer(call: AdapterCall): Promise<unknown> {
    const { slot, request } = call;
    if (slot === 'decision') {
      const options = (request as DecisionRequest).options ?? [];
      if (options.length === 0) throw new Error('RULES_INVALID: decision request has no options');
      // Deterministic uniform RulePrior over legal options; the pipeline blends and rolls.
      const probabilities: Record<string, number> = {};
      for (const option of options) probabilities[option.id] = 1 / options.length;
      return { slot: 'decision', probabilities };
    }
    return templateProse(slot, (request as ProseRequest), this.profile);
  }

  async health(): Promise<{ ok: boolean; latencyMs?: number }> {
    return { ok: true, latencyMs: 0 };
  }

  async capabilities(): Promise<ModelProbeResult> {
    return {
      modelId: null, serverVersion: null,
      capabilities: this.profile === 'rules' ? ['decision'] : ['dialogue', 'narrative', 'whisper'],
      logprobs: false, jsonSchema: false, maxContextTokens: null,
    };
  }
}

function templateProse(slot: 'dialogue' | 'whisper' | 'narrative', request: ProseRequest, _profile: string): unknown {
  const topic = request.topicKey ?? 'unknown';
  if (slot === 'whisper') {
    return { slot: 'whisper', quote: `[${topic}]`.slice(0, 160) };
  }
  if (slot === 'dialogue') {
    const speakers = request.participantIds && request.participantIds.length > 0 ? request.participantIds : ['a001', 'a002'];
    const turns = [];
    for (let i = 0; i < 3; i++) {
      turns.push({ speaker: speakers[i % speakers.length]!, quote: `[${topic}]`.slice(0, 160), intent: 'inform' });
    }
    return { slot: 'dialogue', topic, turns };
  }
  const purpose = request.purpose ?? 'weekly';
  if (purpose === 'oracle') {
    return { slot: 'narrative', purpose: 'oracle', quote: `[oracle ${topic}]`.slice(0, 160) };
  }
  return {
    slot: 'narrative', purpose,
    headline: `[${purpose} ${topic}]`.slice(0, 120),
    sections: [{ key: 'summary', body: `[${topic}]`.slice(0, 2000) }],
  };
}

/** 07 §7.2: noop suppresses display only; invalid for decisions, never from a model response. */
export class NoopAdapter implements ModelAdapterLike {
  readonly kind = 'noop' as const;
  readonly modelName = 'noop';

  async infer(call: AdapterCall): Promise<unknown> {
    if (call.slot === 'decision') {
      throw new Error('NOOP_INVALID_FOR_DECISION: noop is only valid for intentionally silent prose slots');
    }
    return { slot: call.slot, disabled: true };
  }

  async health(): Promise<{ ok: boolean; latencyMs?: number }> {
    return { ok: true, latencyMs: 0 };
  }

  async capabilities(): Promise<ModelProbeResult> {
    return {
      modelId: null, serverVersion: null,
      capabilities: ['dialogue', 'narrative', 'whisper'],
      logprobs: false, jsonSchema: false, maxContextTokens: null,
    };
  }
}
