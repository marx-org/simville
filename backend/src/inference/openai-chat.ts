import type { AdapterCall, FetchLike, ModelAdapterLike, ModelProbeResult } from './jeff.ts';
import { chatCompletionsUrl } from './endpoint.ts';

/**
 * 07 §7.2 openai-chat: prose slots (dialogue/narrative/whisper) via strict
 * JSON on /chat/completions; endpoint base appended exactly once (never /v1/v1).
 */
export class OpenaiChatAdapter implements ModelAdapterLike {
  readonly kind = 'openai-chat' as const;

  constructor(
    private readonly endpoint: string,
    private readonly modelId: string,
    private readonly promptProfile: string,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly bindingName?: string,
  ) {}

  get modelName(): string { return this.bindingName ?? this.modelId; }

  async infer(call: AdapterCall, signal?: AbortSignal): Promise<unknown> {
    const request = call.request as Record<string, unknown>;
    const res = await this.fetchImpl(chatCompletionsUrl(this.endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.modelId,
        messages: [
          { role: 'system', content: `promptProfile:${this.promptProfile}; slot:${call.slot}; reply with strict JSON only.` },
          { role: 'user', content: JSON.stringify(request) },
        ],
        response_format: { type: 'json_object' },
        temperature: 0,
      }),
      signal,
    });
    if (res.status === 422) throw new Error('CHAT_SCHEMA: server rejected the request (422)');
    if (!res.ok) throw new Error(`CHAT_SERVER: status ${res.status}`);
    const body = await res.json() as { choices?: { message?: { content?: string } }[] };
    const content = body.choices?.[0]?.message?.content;
    if (!content) throw new Error('CHAT_SCHEMA: empty completion');
    if (Buffer.byteLength(content, 'utf8') > 64 * 1024) throw new Error('CHAT_SCHEMA: response body exceeds 64KB');
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error('CHAT_SCHEMA: completion is not valid JSON');
    }
    const result = parsed as { slot?: string };
    if (result.slot !== call.slot) throw new Error(`CHAT_SCHEMA: result slot ${String(result.slot)} does not match requested ${call.slot}`);
    return parsed;
  }

  async health(): Promise<{ ok: boolean; latencyMs?: number }> {
    const started = performance.now();
    try {
      const res = await this.fetchImpl(chatCompletionsUrl(this.endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.modelId, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 }),
      });
      return { ok: res.status === 200, latencyMs: performance.now() - started };
    } catch {
      return { ok: false };
    }
  }

  async capabilities(): Promise<ModelProbeResult> {
    const health = await this.health();
    return {
      modelId: health.ok ? this.modelId : null,
      serverVersion: null,
      capabilities: health.ok ? ['dialogue', 'narrative', 'whisper'] : [],
      logprobs: false,
      jsonSchema: health.ok,
      maxContextTokens: null,
    };
  }
}
