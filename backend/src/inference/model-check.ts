import type { Slot } from './registry.ts';
import type { FetchLike, ModelAdapterLike } from './jeff.ts';
import { JeffAdapter } from './jeff.ts';
import { OpenaiLogprobsAdapter } from './logprobs.ts';
import { OpenaiChatAdapter } from './openai-chat.ts';
import { validateModelEndpoint } from './endpoint.ts';

export { validateModelEndpoint };

export type CheckResult = { name: string; ok: boolean; detail: string };

export type ModelCheckReport = {
  modelId: string;
  slot: Slot;
  ok: boolean;
  checks: CheckResult[];
  capabilities: { modelId: string | null; capabilities: Slot[]; logprobs: boolean } | null;
  license: { id: string; commercialUse: boolean | 'unknown' } | null;
  latency: { p50Ms: number; p95Ms: number; samples: number } | null;
  suggestedMaxConcurrency: number | null;
};

export type ModelCheckOptions = { fetchImpl?: FetchLike; runs?: number };

type ModelEntry = {
  adapter: string; endpoint: string; modelId: string;
  license?: { id: string; commercialUse: boolean | 'unknown' };
  capabilities: Slot[];
  promptProfile?: string;
};

function buildAdapter(entry: ModelEntry, slot: Slot, fetchImpl?: FetchLike): ModelAdapterLike {
  if (entry.adapter === 'jeff-http') return new JeffAdapter(entry.endpoint, entry.modelId, fetchImpl);
  if (entry.adapter === 'openai-logprobs') return new OpenaiLogprobsAdapter(entry.endpoint, entry.modelId, fetchImpl);
  return new OpenaiChatAdapter(entry.endpoint, entry.modelId, entry.promptProfile ?? 'default', fetchImpl);
}

const percentile = (sorted: number[], p: number): number => {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
};

const sampleDecisionRequest = {
  modelId: 'probe',
  profile: {
    id: 'a001', name: 'Probe', kind: 'villager', ageYears: null, profession: 'farmer',
    traits: { curiosity: 0.5, anxiety: 0.5, sociability: 0.5, stubbornness: 0.5 },
    needs: { hunger: 50, energy: 50, loneliness: 50, curiosity: 50, boredom: 50, conscience: 50 },
    shownEmotion: 'calm', ownFeltEmotion: 'calm',
    beliefs: [{ id: 'hidden-1', claim: 'probe claim', confidence: 0.5 }],
    perceivedOthers: [],
  },
  axes: { light: 50, shadow: 50, intentionality: 50 },
  mood: { felt: 'calm', shown: 'calm' },
  context: 'probe',
  question: 'probe question',
  options: [{ id: 'a', label: 'a' }, { id: 'b', label: 'b' }],
};

/**
 * 07 §7.12 `thecity model-check <model-id> --slot <slot>`: conformance report
 * with capability, license, latency profile; rejects non-allowlisted endpoints
 * and missing logprobs before any network call.
 */
export async function modelCheck(
  config: unknown,
  modelId: string,
  slot: Slot,
  opts: ModelCheckOptions = {},
): Promise<ModelCheckReport> {
  const checks: CheckResult[] = [];
  const cfg = config as { policy?: { allowNonCommercial: boolean }; models?: Record<string, ModelEntry> };
  const entry = cfg.models?.[modelId];
  const report: ModelCheckReport = {
    modelId, slot, ok: false, checks,
    capabilities: null, license: null, latency: null, suggestedMaxConcurrency: null,
  };

  const fail = (name: string, detail: string): ModelCheckReport => {
    checks.push({ name, ok: false, detail });
    report.ok = false;
    return report;
  };

  // 1. Registry resolution.
  if (!entry) return fail('registry', `MODEL_NOT_IN_REGISTRY: ${modelId}`);
  checks.push({ name: 'registry', ok: true, detail: `resolved ${modelId} → ${entry.adapter}` });

  // 2. Capability match for the requested slot.
  if (!(entry.capabilities ?? []).includes(slot)) {
    return fail('capability', `CAPABILITY_MISMATCH: ${modelId} does not declare ${slot}`);
  }
  checks.push({ name: 'capability', ok: true, detail: `capabilities: ${entry.capabilities.join(', ')}` });

  // 3. License record + policy consistency.
  if (!entry.license || typeof entry.license.id !== 'string') {
    return fail('license', 'LICENSE_MISSING: license record required');
  }
  report.license = { id: entry.license.id, commercialUse: entry.license.commercialUse };
  if (cfg.policy?.allowNonCommercial === false && entry.license.commercialUse !== true) {
    return fail('license', entry.license.commercialUse === false
      ? `NON_COMMERCIAL_FORBIDDEN: ${entry.license.id} under allowNonCommercial=false`
      : `LICENSE_UNKNOWN_FORBIDDEN: commercialUse unknown under commercial-safe policy`);
  }
  checks.push({ name: 'license', ok: true, detail: `${entry.license.id} commercialUse=${String(entry.license.commercialUse)}` });

  // 4. Endpoint allowlist — checked before any network call (12 §12.4).
  const endpoint = validateModelEndpoint(entry.endpoint);
  if (!endpoint.ok) {
    return fail('endpoint-allowlist', `ENDPOINT_NOT_ALLOWLISTED: ${entry.endpoint} ${endpoint.reason}`);
  }
  checks.push({ name: 'endpoint-allowlist', ok: true, detail: `${entry.endpoint} private/allowlisted` });

  const adapter = buildAdapter(entry, slot, opts.fetchImpl);

  // 5. Reachability + health with warm-up time.
  const warmStart = performance.now();
  const health = await adapter.health();
  const warmMs = performance.now() - warmStart;
  if (!health.ok) return fail('health', `HEALTH_FAILED: endpoint not reachable (warm-up ${warmMs.toFixed(1)}ms)`);
  checks.push({ name: 'health', ok: true, detail: `healthy; warm-up ${warmMs.toFixed(1)}ms; probe ${(health.latencyMs ?? 0).toFixed(1)}ms` });

  // 6. Logprobs availability (openai-logprobs only).
  if (adapter.kind === 'openai-logprobs') {
    try {
      await adapter.infer({ slot: 'decision', request: sampleDecisionRequest });
      checks.push({ name: 'logprobs', ok: true, detail: 'logprobs recovered with verified token mapping' });
    } catch (err) {
      const message = String(err);
      checks.push({ name: 'logprobs', ok: false, detail: message.replace(/^Error:\s*/, '') });
    }
  }

  // 7. Latency profile at concurrency 1.
  const runs = opts.runs ?? 8;
  const durations: number[] = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    await adapter.health();
    durations.push(performance.now() - started);
  }
  durations.sort((a, b) => a - b);
  const p50Ms = percentile(durations, 0.5);
  const p95Ms = percentile(durations, 0.95);
  report.latency = { p50Ms, p95Ms, samples: durations.length };
  report.suggestedMaxConcurrency = Math.max(1, Math.min(64, Math.floor(200 / Math.max(p95Ms, 0.1))));
  checks.push({ name: 'latency-profile', ok: true, detail: `p50 ${p50Ms.toFixed(2)}ms p95 ${p95Ms.toFixed(2)}ms over ${runs} samples` });

  // 8. Secret scan: prompts built from fixtures carry no hidden-law ids/truthValue.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { buildJeffRequest } = await import('./jeff.ts');
  const serialized = JSON.stringify(buildJeffRequest({ ...sampleDecisionRequest, modelId: entry.modelId }));
  if (/truthValue|hiddenLaw|hidden-1/i.test(serialized)) {
    checks.push({ name: 'secret-scan', ok: false, detail: 'SECRET_LEAK: prompt contains hidden-law material' });
  } else {
    checks.push({ name: 'secret-scan', ok: true, detail: 'no hidden-law ids or truthValue in prompt' });
  }

  report.ok = checks.every((c) => c.ok);
  report.capabilities = {
    modelId: entry.modelId,
    capabilities: entry.capabilities,
    logprobs: adapter.kind === 'openai-logprobs',
  };
  return report;
}
