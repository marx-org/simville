import { describe, expect, test } from 'bun:test';
import { modelCheck, validateModelEndpoint } from '../src/inference/model-check.ts';
import { exampleRegistry } from './fixtures/registry-fixture.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('T-SECURITY endpoint allowlist (07 §7.3/7.12, 12 §12.4)', () => {
  test('private/local endpoints allowed', () => {
    expect(validateModelEndpoint('http://127.0.0.1:8013').ok).toBe(true);
    expect(validateModelEndpoint('http://localhost:11434/v1').ok).toBe(true);
    expect(validateModelEndpoint('http://192.168.1.50:8112/v1').ok).toBe(true);
    expect(validateModelEndpoint('http://10.0.0.5:8112/v1').ok).toBe(true);
  });

  test('non-allowlisted endpoints rejected', () => {
    expect(validateModelEndpoint('http://evil.example.com:8013').ok).toBe(false);
    expect(validateModelEndpoint('http://169.254.169.254:8013').ok).toBe(false); // cloud metadata
    expect(validateModelEndpoint('http://8.8.8.8:8013').ok).toBe(false); // public IP
    expect(validateModelEndpoint('http://user:pass@127.0.0.1:8013').ok).toBe(false); // userinfo
    expect(validateModelEndpoint('http://127.0.0.1:22/ssh').ok).toBe(false); // blocked port
    expect(validateModelEndpoint('http://127.0.0.1:3306/x').ok).toBe(false);
    expect(validateModelEndpoint('ftp://127.0.0.1:8013').ok).toBe(false); // scheme
    expect(validateModelEndpoint('http://127.0.0.1:8013?token=secret').ok).toBe(false); // URL token
  });
});

describe('thecity model-check conformance (07 §7.12)', () => {
  const jeffEndpointStub = async (_url: string): Promise<Response> =>
    new Response(JSON.stringify({
      answers: { decision: { probabilities: { a: 0.5, b: 0.5 } } },
    }), { status: 200 });

  test('passing jeff entry reports capability, license and latency profile', async () => {
    const report = await modelCheck(clone(exampleRegistry), 'jeff-4b', 'decision', { fetchImpl: jeffEndpointStub });
    expect(report.ok).toBe(true);
    const names = report.checks.map((c) => c.name);
    expect(names).toContain('registry');
    expect(names).toContain('license');
    expect(names).toContain('endpoint-allowlist');
    expect(names).toContain('capability');
    expect(names).toContain('health');
    expect(names).toContain('latency-profile');
    expect(report.capabilities?.modelId).toBe('Jeff-1.1-Qwen-4B');
    expect(report.license?.id).toBe('CC-BY-NC-4.0');
    expect(report.latency?.samples).toBeGreaterThan(0);
    expect(report.latency!.p50Ms).toBeLessThanOrEqual(report.latency!.p95Ms);
    expect(report.suggestedMaxConcurrency).toBeGreaterThan(0);
  });

  test('unknown model rejected', async () => {
    const report = await modelCheck(clone(exampleRegistry), 'ghost-model', 'decision', { fetchImpl: jeffEndpointStub });
    expect(report.ok).toBe(false);
    expect(report.checks.some((c) => !c.ok && c.name === 'registry')).toBe(true);
  });

  test('non-allowlisted endpoint rejected without any network call', async () => {
    const bad = clone(exampleRegistry);
    (bad.models as Record<string, { endpoint: string }>)['jeff-4b']!.endpoint = 'http://evil.example.com:8013';
    let called = false;
    const report = await modelCheck(bad, 'jeff-4b', 'decision', {
      fetchImpl: async () => { called = true; return new Response('{}', { status: 200 }); },
    });
    expect(report.ok).toBe(false);
    expect(report.checks.some((c) => c.name === 'endpoint-allowlist' && !c.ok)).toBe(true);
    expect(called).toBe(false);
  });

  test('openai-logprobs without logprobs fails with actionable message', async () => {
    const noLogprobs = async (): Promise<Response> =>
      new Response(JSON.stringify({
        choices: [{ message: { content: 'A' }, logprobs: null }],
      }), { status: 200 });
    const report = await modelCheck(clone(exampleRegistry), 'logprobs-decision', 'decision', { fetchImpl: noLogprobs });
    expect(report.ok).toBe(false);
    const failed = report.checks.find((c) => c.name === 'logprobs');
    expect(failed?.ok).toBe(false);
    expect(failed?.detail).toMatch(/openai-chat/); // actionable: use openai-chat for prose, rules/Jeff for decisions
  });

  test('license policy: allowNonCommercial=false rejects CC-BY-NC weights', async () => {
    const strict = clone(exampleRegistry);
    strict.policy.allowNonCommercial = false;
    const report = await modelCheck(strict, 'jeff-4b', 'decision', { fetchImpl: jeffEndpointStub });
    expect(report.ok).toBe(false);
    expect(report.checks.some((c) => c.name === 'license' && !c.ok)).toBe(true);
  });

  test('capability mismatch: decision model cannot serve dialogue', async () => {
    const report = await modelCheck(clone(exampleRegistry), 'jeff-4b', 'dialogue', { fetchImpl: jeffEndpointStub });
    expect(report.ok).toBe(false);
    expect(report.checks.some((c) => c.name === 'capability' && !c.ok)).toBe(true);
  });

  test('secret scan: prompts contain no hidden-law ids or truthValue', async () => {
    const report = await modelCheck(clone(exampleRegistry), 'jeff-4b', 'decision', { fetchImpl: jeffEndpointStub });
    const secret = report.checks.find((c) => c.name === 'secret-scan');
    expect(secret?.ok).toBe(true);
  });
});
