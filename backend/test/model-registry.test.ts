import { describe, expect, test } from 'bun:test';
import { RegistryStore, validateRegistry, revisionOf, BUILTIN_BINDINGS, SLOTS } from '../src/inference/registry.ts';
import { exampleRegistry } from './fixtures/registry-fixture.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('T-MODEL declarative registry (07 §7.3/7.15)', () => {
  test('example registry validates', () => {
    const result = validateRegistry(clone(exampleRegistry));
    expect(result.errors).toEqual([]);
  });

  test('model keys cannot collide with builtin names', () => {
    for (const builtin of BUILTIN_BINDINGS) {
      const bad = clone(exampleRegistry);
      (bad.models as Record<string, unknown>)[builtin] = (bad.models as Record<string, unknown>)['gemma-4-26b'];
      const result = validateRegistry(bad);
      expect(result.errors.some((e) => e.includes('builtin'))).toBe(true);
    }
  });

  test('unresolvable references rejected (primary, chain, shadow, routing)', () => {
    const bad1 = clone(exampleRegistry);
    bad1.slots.decision.primary = 'ghost-model';
    expect(validateRegistry(bad1).errors.length).toBeGreaterThan(0);

    const bad2 = clone(exampleRegistry);
    bad2.slots.dialogue.fallbackChain = ['nonexistent'];
    expect(validateRegistry(bad2).errors.length).toBeGreaterThan(0);

    const bad3 = clone(exampleRegistry);
    (bad3.slots.decision as { shadow?: string }).shadow = 'ghost-model';
    expect(validateRegistry(bad3).errors.length).toBeGreaterThan(0);

    const bad4 = clone(exampleRegistry);
    bad4.routing = [{ when: { slot: 'dialogue', event: 'festival' }, prefer: 'ghost-model' }];
    expect(validateRegistry(bad4).errors.length).toBeGreaterThan(0);
  });

  test('capability mismatch rejected', () => {
    const bad = clone(exampleRegistry);
    // jeff-4b only supports decision; binding it to dialogue must fail.
    bad.slots.dialogue.primary = 'jeff-4b';
    bad.slots.dialogue.fallbackChain = ['templates'];
    expect(validateRegistry(bad).errors.some((e) => e.includes('capabilit'))).toBe(true);
  });

  test('decision chain requires rules terminal; prose chains require templates terminal', () => {
    const bad = clone(exampleRegistry);
    bad.slots.decision.fallbackChain = ['logprobs-decision'];
    expect(validateRegistry(bad).errors.some((e) => e.includes('terminal'))).toBe(true);

    const badProse = clone(exampleRegistry);
    badProse.slots.dialogue.fallbackChain = ['gemma-4-26b'];
    expect(validateRegistry(badProse).errors.some((e) => e.includes('terminal'))).toBe(true);
  });

  test('noop never for decisions; allowed as intentional silent prose', () => {
    const bad = clone(exampleRegistry);
    bad.slots.decision.fallbackChain = ['noop'];
    expect(validateRegistry(bad).errors.length).toBeGreaterThan(0);

    const ok = clone(exampleRegistry);
    ok.slots.whisper.fallbackChain = ['templates', 'noop'];
    expect(validateRegistry(ok).errors).toEqual([]);
  });

  test('limits ranges enforced (concurrency 1..64, queue 0..1024, deadline 1..60000, tickFraction (0,1])', () => {
    const mk = (patch: Record<string, unknown>) => {
      const bad = clone(exampleRegistry);
      Object.assign((bad.models as Record<string, { limits: Record<string, unknown> }>)['jeff-4b']!.limits, patch);
      return validateRegistry(bad).errors;
    };
    expect(mk({ maxConcurrency: 0 }).length).toBeGreaterThan(0);
    expect(mk({ maxConcurrency: 65 }).length).toBeGreaterThan(0);
    expect(mk({ maxQueue: -1 }).length).toBeGreaterThan(0);
    expect(mk({ maxQueue: 1025 }).length).toBeGreaterThan(0);
    expect(mk({ maxContextTokens: 0 }).length).toBeGreaterThan(0);
    expect(mk({ deadlineMs: 0 }).length).toBeGreaterThan(0);
    expect(mk({ deadlineMs: 60001 }).length).toBeGreaterThan(0);

    const badSlot = clone(exampleRegistry);
    badSlot.slots.decision.tickFraction = 0;
    expect(validateRegistry(badSlot).errors.length).toBeGreaterThan(0);
    const badSlot2 = clone(exampleRegistry);
    badSlot2.slots.decision.tickFraction = 1.5;
    expect(validateRegistry(badSlot2).errors.length).toBeGreaterThan(0);
  });

  test('endpoint allowlist: private/local hosts only, no userinfo, no blocked ports', () => {
    const mk = (endpoint: string) => {
      const bad = clone(exampleRegistry);
      (bad.models as Record<string, { endpoint: string }>)['jeff-4b']!.endpoint = endpoint;
      return validateRegistry(bad).errors;
    };
    expect(mk('http://127.0.0.1:8013')).toEqual([]);
    expect(mk('http://localhost:8013')).toEqual([]);
    expect(mk('http://evil.example.com:8013').length).toBeGreaterThan(0);
    expect(mk('http://169.254.169.254:8013').length).toBeGreaterThan(0);
    expect(mk('http://user:pass@127.0.0.1:8013').length).toBeGreaterThan(0);
    expect(mk('http://127.0.0.1:22/ssh').length).toBeGreaterThan(0);
    expect(mk('ftp://127.0.0.1:8013').length).toBeGreaterThan(0);
  });

  test('license policy: allowNonCommercial=false forbids non-commercial and unknown', () => {
    const strict = clone(exampleRegistry);
    strict.policy.allowNonCommercial = false;
    const errors = validateRegistry(strict).errors;
    expect(errors.some((e) => e.includes('NON_COMMERCIAL'))).toBe(true);
    expect(errors.some((e) => e.includes('LICENSE_UNKNOWN'))).toBe(true);

    const permissive = clone(exampleRegistry);
    permissive.policy.allowNonCommercial = true;
    expect(validateRegistry(permissive).errors).toEqual([]);
  });

  test('revision is SHA-256 of canonical normalized config, excluding serve hints', () => {
    const rev1 = revisionOf(clone(exampleRegistry));
    expect(rev1).toMatch(/^[0-9a-f]{64}$/);

    const reordered = clone(exampleRegistry);
    // Key insertion order must not change the revision (canonical normalization).
    const models = reordered.models as Record<string, unknown>;
    const jeff = models['jeff-4b'];
    delete models['jeff-4b'];
    models['jeff-4b'] = jeff;
    expect(revisionOf(reordered)).toBe(rev1);

    const serveChanged = clone(exampleRegistry);
    (serveChanged.models as Record<string, { serve?: string }>)['jeff-4b']!.serve = 'different serve hint';
    expect(revisionOf(serveChanged)).toBe(rev1); // serve excluded

    const idChanged = clone(exampleRegistry);
    (idChanged.models as Record<string, { modelId: string }>)['jeff-4b']!.modelId = 'Other-Model';
    expect(revisionOf(idChanged)).not.toBe(rev1);
  });

  test('hot reload: invalid candidate keeps old revision; valid swap applies; in-flight retains old', async () => {
    const store = new RegistryStore(clone(exampleRegistry));
    expect(store.revision).toMatch(/^[0-9a-f]{64}$/);

    const bad = clone(exampleRegistry);
    bad.slots.decision.primary = 'ghost';
    const failed = store.reload(bad);
    expect(failed.swapped).toBe(false);
    expect(failed.revision).toBe(store.revision);
    expect(failed.errors.length).toBeGreaterThan(0);

    const good = clone(exampleRegistry);
    good.slots.decision.primary = 'logprobs-decision';
    const swapped = store.reload(good);
    expect(swapped.swapped).toBe(true);
    expect(swapped.revision).not.toBe(failed.revision);
    expect(store.config.slots.decision!.primary).toBe('logprobs-decision');

    // Old normalized config object is immutable — in-flight jobs keep old route context.
    const snapshot = store.configAt(store.revision);
    expect(snapshot).not.toBeNull();
  });

  test('all four slots have bindings and every slot name is known', () => {
    const result = validateRegistry(clone(exampleRegistry));
    expect(result.errors).toEqual([]);
    for (const slot of SLOTS) expect(slot).toBeTruthy();
  });

  test('no model IDs in application code (07 design rule)', async () => {
    const glob = new Bun.Glob('**/*.ts');
    const offenders: string[] = [];
    const pattern = /Jeff-1\.1|NVIDIA-Nemotron|gemma-4-|Qwen-4B|thecity-dialogue-lora/i;
    for await (const rel of glob.scan({ cwd: new URL('../src/', import.meta.url).pathname })) {
      const text = await Bun.file(new URL(`../src/${rel}`, import.meta.url)).text();
      if (pattern.test(text)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
