import type { AdapterCall, FetchLike, ModelAdapterLike, ModelProbeResult } from './jeff.ts';
import { chatCompletionsUrl } from './endpoint.ts';

const LETTERS = 'ABCDEFGH';

/**
 * 07 §7.2 openai-logprobs: ask for the option letter, read token logprobs for
 * the letters, normalize. Missing logprobs fail with an actionable message.
 */
export class OpenaiLogprobsAdapter implements ModelAdapterLike {
  readonly kind = 'openai-logprobs' as const;

  constructor(
    private readonly endpoint: string,
    private readonly modelId: string,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly bindingName?: string,
  ) {}

  get modelName(): string { return this.bindingName ?? this.modelId; }

  async infer(call: AdapterCall, signal?: AbortSignal): Promise<unknown> {
    if (call.slot !== 'decision') throw new Error('LOGPROBS_SLOT: openai-logprobs only serves the decision slot');
    const request = call.request as { options: { id: string; label: string }[]; question: string };
    const letters = request.options.map((_, i) => LETTERS[i] ?? `opt${i}`);
    const prompt = `${request.question}\n${request.options.map((o, i) => `${letters[i]}: ${o.label}`).join('\n')}\nAnswer with exactly one letter.`;
    const res = await this.fetchImpl(chatCompletionsUrl(this.endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.modelId,
        messages: [{ role: 'user', content: prompt }],
        logprobs: true,
        max_tokens: 1,
        temperature: 0,
      }),
      signal,
    });
    if (!res.ok) throw new Error(`LOGPROBS_HTTP: status ${res.status}`);
    const body = await res.json() as {
      choices?: { logprobs?: { content?: { token: string; logprob: number }[] | null } | null }[];
    };
    const logprobs = body.choices?.[0]?.logprobs;
    if (!logprobs || !logprobs.content || logprobs.content.length === 0) {
      throw new Error('LOGPROBS_MISSING: server did not return logprobs: use openai-chat for prose only and keep rules or Jeff for decisions');
    }
    const token = logprobs.content[0]!.token.trim().toUpperCase();
    const index = LETTERS.indexOf(token);
    if (index < 0 || index >= request.options.length) {
      throw new Error(`LOGPROBS_MAPPING: answer token ${token} does not map to a legal option position`);
    }
    // Raw candidate mass before normalization; unanswerd options keep zero mass here.
    const raw = request.options.map(() => 0);
    raw[index] = Math.exp(logprobs.content[0]!.logprob);
    const sum = raw.reduce((a, b) => a + b, 0);
    if (sum <= 0) throw new Error('LOGPROBS_SCHEMA: non-positive candidate mass');
    const probabilities: Record<string, number> = {};
    request.options.forEach((option, i) => { probabilities[option.id] = raw[i]! / sum; });
    return { slot: 'decision', probabilities };
  }

  async health(): Promise<{ ok: boolean; latencyMs?: number }> {
    const started = performance.now();
    try {
      const res = await this.fetchImpl(chatCompletionsUrl(this.endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.modelId, messages: [{ role: 'user', content: 'ping' }], logprobs: true, max_tokens: 1 }),
      });
      return { ok: res.status === 200, latencyMs: performance.now() - started };
    } catch {
      return { ok: false };
    }
  }

  async capabilities(): Promise<ModelProbeResult> {
    const health = await this.health();
    let logprobs = false;
    if (health.ok) {
      try {
        await this.infer({
          slot: 'decision',
          request: {
            question: 'ping',
            options: [{ id: 'a', label: 'a' }, { id: 'b', label: 'b' }],
          },
        });
        logprobs = true;
      } catch {
        logprobs = false;
      }
    }
    return {
      modelId: health.ok ? this.modelId : null,
      serverVersion: null,
      capabilities: logprobs ? ['decision'] : [],
      logprobs,
      jsonSchema: false,
      maxContextTokens: null,
    };
  }
}
