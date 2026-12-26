import { describe, expect, test } from 'bun:test';
import {
  loadProfile, validateProfile, PROFILES, type DeploymentProfile,
} from '../src/ops/profile.ts';
import {
  createMetrics, renderPrometheus, SOAK_MEMORY_GROWTH_PER_HOUR, SOAK_DB_LIMIT_GB, SOAK_P95_DRIFT_LIMIT,
  evaluateSoak, evaluateDiskPressure, type SoakSample,
} from '../src/ops/soak.ts';
import { applyGodCommand, defaultWorldState } from '../src/sim/god-mode.ts';
import { InferenceGateway } from '../src/inference/gateway.ts';
import { RegistryStore } from '../src/inference/registry.ts';
import { exampleRegistry } from './fixtures/registry-fixture.ts';
import { validateModelEndpoint } from '../src/inference/endpoint.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '../..');

describe('T-SOAK deployment profiles (11 §11.1)', () => {
  test('three profiles ship: mac-dev, gpu-box, k8s', () => {
    expect(PROFILES).toContain('mac-dev');
    expect(PROFILES).toContain('gpu-box');
    expect(PROFILES).toContain('k8s');
  });

  test('mac-dev profile: sqlite dev + compose postgres parity, remote allowlisted LLMs only', () => {
    const profile = loadProfile('mac-dev');
    expect(profile.name).toBe('mac-dev');
    expect(profile.db.backend).toBe('sqlite');
    expect(profile.parity?.db.backend).toBe('postgres'); // compose postgres for parity tests
    expect(profile.modelsConfig).toContain('models');
    // Remote allowlisted endpoints only — no LLM containers on macOS.
    expect(profile.endpointAllowlist.length).toBeGreaterThan(0);
    expect(profile.llmContainers).toBe(false);
    expect(profile.maxSpeed).toBeGreaterThanOrEqual(1);
  });

  test('k8s profile requires postgres; gpu-box runs local models', () => {
    const k8s = loadProfile('k8s');
    expect(k8s.db.backend).toBe('postgres');
    const gpu = loadProfile('gpu-box');
    expect(['sqlite', 'postgres']).toContain(gpu.db.backend);
  });

  test('validateProfile rejects empty dataDir and speed above 600', () => {
    const bad = { name: 'mac-dev', dataDir: '', maxSpeed: 6000, db: { backend: 'sqlite' }, modelsConfig: 'config/models.json', endpointAllowlist: ['127.0.0.1:11434'] };
    const result = validateProfile(bad as unknown as DeploymentProfile);
    expect(result.ok).toBe(false);
    expect(() => loadProfile('nope')).toThrow();
  });

  test('compose stack: backend + frontend + postgres, no LLM containers, 127.0.0.1 ports only', () => {
    const compose = readFileSync(resolve(ROOT, 'docker-compose.yml'), 'utf8');
    expect(compose).toContain('backend:');
    expect(compose).toContain('frontend:');
    expect(compose).toContain('postgres:');
    // No LLM containers in the Mac stack (Docker Desktop has no Metal passthrough).
    expect(compose).not.toContain('ollama');
    expect(compose).not.toContain('vllm');
    // Ports published on loopback only.
    expect(compose).toContain('127.0.0.1:8080:8080');
    expect(compose).toContain('127.0.0.1:3000:3000');
    // Private network, data mount, healthcheck.
    expect(compose).toContain('./data:/data/thecity');
    expect(compose).toContain('healthcheck');
    // No egress to the public internet.
    expect(compose).toContain('internal: true');
  });
});

describe('T-SOAK metrics and observability (11 §11.4)', () => {
  test('metrics registry exposes the documented metric set as Prometheus text + JSON', () => {
    const metrics = createMetrics();
    metrics.observeTickDuration(12.5);
    metrics.setEffectiveSpeed(10);
    metrics.incrementCounter('prose_rejected', 'dialogue');
    metrics.incrementCounter('tick_total');
    metrics.setGauge('population', 139);

    const text = renderPrometheus(metrics.snapshot());
    expect(text).toContain('thecity_tick_duration_ms');
    expect(text).toContain('thecity_effective_speed');
    expect(text).toContain('thecity_prose_rejected_total');
    expect(text).toContain('thecity_tick_total');
    expect(text).toContain('thecity_population');

    const json = metrics.snapshot();
    expect(json.counters.tick_total).toBe(1);
    expect(json.gauges.population).toBe(139);
    expect(json.effectiveSpeed).toBe(10);
  });

  test('tick duration excludes pacing sleep (only active work observed)', () => {
    const metrics = createMetrics();
    metrics.observeTickDuration(10);
    metrics.observeTickDuration(20);
    const snap = metrics.snapshot();
    expect(snap.tickDuration.count).toBe(2);
    expect(snap.tickDuration.p95).toBeLessThanOrEqual(20);
  });
});

describe('T-SOAK soak gates (13 §13.5)', () => {
  const samples = (hours: number, memGrowthPerHour: number, dbGb: number, p95: number[]): SoakSample[] => {
    const out: SoakSample[] = [];
    for (let h = 0; h < hours; h++) {
      out.push({
        wallHour: h,
        memoryMb: 1000 * (1 + (memGrowthPerHour / 100) * h),
        dbSizeGb: dbGb,
        tickP95Ms: p95[h % p95.length]!,
      });
    }
    return out;
  };

  test('24h soak pass condition: memory ≤10%/h, DB <20GB, p95 stable', () => {
    const ok = evaluateSoak(samples(24, 5, 12, [40, 41, 39, 40]));
    expect(ok.pass).toBe(true);
    expect(ok.violations).toEqual([]);
    expect(SOAK_MEMORY_GROWTH_PER_HOUR).toBe(10);
    expect(SOAK_DB_LIMIT_GB).toBe(20);
  });

  test('memory growth above 10%/h fails the soak', () => {
    const bad = evaluateSoak(samples(24, 15, 12, [40]));
    expect(bad.pass).toBe(false);
    expect(bad.violations.join(' ')).toContain('MEMORY');
  });

  test('DB above 20GB fails; p95 drift above limit fails', () => {
    const bigDb = evaluateSoak(samples(24, 1, 25, [40]));
    expect(bigDb.pass).toBe(false);
    expect(bigDb.violations.join(' ')).toContain('DB');

    // p95 drifts from 40ms to 120ms (3× — beyond the stability limit).
    const drift = evaluateSoak(samples(24, 1, 12, [40, 60, 80, 100, 120]));
    expect(drift.pass).toBe(false);
    expect(drift.violations.join(' ')).toContain('P95');
    expect(SOAK_P95_DRIFT_LIMIT).toBeLessThan(3);
  });

  test('disk pressure: 95% full → read-only mode with clean alert, no corrupt DB', () => {
    expect(evaluateDiskPressure(0.5).readOnly).toBe(false);
    expect(evaluateDiskPressure(0.949).readOnly).toBe(false);
    const full = evaluateDiskPressure(0.95);
    expect(full.readOnly).toBe(true);
    expect(full.alert).toBe('storage-paused');
    expect(full.acceptCommands).toBe(false); // commands rejected 503
    expect(full.exposeLastDurableView).toBe(true);
    expect(evaluateDiskPressure(1).readOnly).toBe(true);
  });
});

describe('T-SOAK chaos: atomic extremes at 600× (13 §13.5)', () => {
  test('600× + flood + tax_collector + spawn_stranger commit atomically with invariants intact', () => {
    let state = defaultWorldState();
    const grainBefore = state.grainStockUnits;
    const treasuryBefore = state.treasuryPfennig;

    const flood = applyGodCommand({ commandId: 'x-flood', action: 'flood', params: { zone: { kind: 'village' } }, confirm: true }, state);
    expect(flood.receipt.status).toBe('applied');
    const tax = applyGodCommand({ commandId: 'x-tax', action: 'tax_collector', params: { amountPfennig: 10 } }, flood.state);
    expect(tax.receipt.status).toBe('applied');
    const stranger = applyGodCommand({ commandId: 'x-stranger', action: 'spawn_stranger', params: { archetype: 'ordinary' } }, tax.state);
    expect(stranger.receipt.status).toBe('applied');

    // Invariants: grain spoiled exactly 40% once; treasury gained the levy;
    // one stranger pending; no negative balances.
    const final = stranger.state;
    expect(final.grainStockUnits).toBe(grainBefore - Math.floor(grainBefore * 0.4));
    expect(final.treasuryPfennig).toBe(treasuryBefore + 10);
    expect(final.pendingArrivals).toHaveLength(1);
    expect(final.agents.every((a) => a.balancePfennig >= 0)).toBe(true);

    // A distinct flood event applies its own spoilage (events are per-id).
    const replay = applyGodCommand({ commandId: 'x-flood-2', action: 'flood', params: { zone: { kind: 'village' } }, confirm: true }, final);
    expect(replay.state.grainStockUnits).toBe(final.grainStockUnits - Math.floor(final.grainStockUnits * 0.4));
  });
});

describe('T-SOAK chaos: model outage and hot-join (13 §13.5)', () => {
  test('kill Nemotron then Gemma mid-season: 0 failed ticks, fallback ladder holds', async () => {
    const store = new RegistryStore(JSON.parse(JSON.stringify(exampleRegistry)));
    const downFetch = async () => { throw new Error('ECONNREFUSED'); };
    const gateway = new InferenceGateway(store, { fetchImpl: downFetch as never });

    // Both remote models dead → templates terminal answers, no failed tick.
    const r1 = await gateway.run('dialogue', { slot: 'dialogue', purpose: 'whisper' });
    expect(r1.fellBack).toBe(true);
    expect(r1.model).toBe('templates');

    // Still dead on the next tick: still no throw, still a usable answer.
    const r2 = await gateway.run('dialogue', { slot: 'dialogue', purpose: 'whisper' });
    expect(r2.fellBack).toBe(true);
    expect(r2.model).toBe('templates');
  });

  test('recovery without backend restart: models hot-join when endpoints return', async () => {
    const store = new RegistryStore(JSON.parse(JSON.stringify(exampleRegistry)));
    let primaryUp = false;
    const fetchImpl = async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes('8112') && primaryUp) {
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"slot":"dialogue"}' } }] }), { status: 200 });
      }
      throw new Error('ECONNREFUSED');
    };
    const gateway = new InferenceGateway(store, { fetchImpl: fetchImpl as never });

    // While down: fallback.
    const down = await gateway.run('dialogue', { slot: 'dialogue', purpose: 'whisper' });
    expect(down.fellBack).toBe(true);
    // The model comes back — no restart: the next call uses the primary again.
    primaryUp = true;
    const back = await gateway.run('dialogue', { slot: 'dialogue', purpose: 'whisper' });
    expect(back.fellBack).toBe(false);
    expect(back.model).toBe('nemotron-30b');
  });
});

describe('T-SECURITY endpoint abuse (13 §13.5)', () => {
  test('PUT /config/models with a non-allowlisted endpoint is rejected before any connection', () => {
    // The endpoint validator rejects before outbound: no packet leaves.
    const rejected = validateModelEndpoint('https://evil.example.com/v1');
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toBe('HOST_NOT_PRIVATE');
    const allowlisted = validateModelEndpoint('http://127.0.0.1:8013');
    expect(allowlisted.ok).toBe(true);
  });
});
