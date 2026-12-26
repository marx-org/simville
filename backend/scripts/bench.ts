import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cpus } from 'node:os';
import { HeadlessRunner } from '../src/sim/headless.ts';

/**
 * `thecity bench` (11 §11.1 budgeting worksheet, 13 §13.3/13.5):
 * 1. CPU cap — headless tick throughput on this machine (rules-only).
 * 2. Model latency harness — p50/p95 at concurrency via injectable latency
 *    (stub endpoints measure the harness; real Jeff/Nemotron numbers require
 *    the named profile and are recorded per release, never assumed).
 * 3. Hardware label recorded with every number (11 §11.8 pinning).
 *
 * Usage: bun backend/scripts/bench.ts
 */

const TICKS_PER_YEAR = 8640;

const hardware = {
  platform: process.platform,
  arch: process.arch,
  cpus: cpus().length,
  cpuModel: cpus()[0]?.model ?? 'unknown',
  nodeVersion: process.version,
  bunVersion: typeof Bun !== 'undefined' ? Bun.version : 'n/a',
  label: `${process.platform}/${process.arch} ${cpus()[0]?.model ?? 'unknown'} ×${cpus().length}`,
};

// --- 1. CPU cap: tick throughput (rules-only) ---

const t0 = performance.now();
const runner = new HeadlessRunner({ seed: 'thecity-001', runLocale: 'en', totalTicks: TICKS_PER_YEAR, profileCap: 600 });
const result = runner.run();
const elapsedMs = performance.now() - t0;
const cpu = {
  ticks: result.ticksCompleted,
  simYears: result.ticksCompleted / TICKS_PER_YEAR,
  wallSeconds: elapsedMs / 1000,
  ticksPerSecond: Math.round(result.ticksCompleted / (elapsedMs / 1000)),
  errors: result.errors.length,
  invariantViolations: result.invariantViolations.length,
};
console.log(`CPU cap: ${cpu.ticksPerSecond} ticks/s (${cpu.simYears.toFixed(1)} sim years in ${cpu.wallSeconds.toFixed(2)}s wall)`);

// --- 2. Model latency harness ---

/** Percentile from a sorted sample. */
const percentile = (sorted: number[], q: number): number => {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[idx]!;
};

/**
 * Measure p50/p95 latency at a concurrency level using a fixed-latency stub.
 * Real endpoints plug into the same harness via the gateway; the stub proves
 * the measurement path and the comparison targets (13 §13.3).
 */
async function measureLatency(concurrency: number, samples: number, stubLatencyMs: number): Promise<{ p50: number; p95: number }> {
  const durations: number[] = [];
  let inflight = 0;
  const queue: (() => void)[] = [];
  const acquire = async (): Promise<void> => {
    if (inflight < concurrency) {
      inflight++;
      return;
    }
    await new Promise<void>((resolveAcquire) => queue.push(resolveAcquire));
  };
  const release = (): void => {
    inflight--;
    queue.shift()?.();
  };

  await Promise.all(Array.from({ length: samples }, async () => {
    await acquire();
    const start = performance.now();
    await new Promise((r) => setTimeout(r, stubLatencyMs));
    durations.push(performance.now() - start);
    release();
  }));

  durations.sort((a, b) => a - b);
  return { p50: percentile(durations, 0.5), p95: percentile(durations, 0.95) };
}

const JEFF_TARGET = { p50: 150, p95: 200, concurrency: 12 }; // 13 §13.3
const NEMOTRON_TARGET = { p95: 6000, concurrency: 4 };

// Stub latencies simulate a healthy endpoint: the harness must report them.
const jeffStub = await measureLatency(JEFF_TARGET.concurrency, 60, 80);
const nemotronStub = await measureLatency(NEMOTRON_TARGET.concurrency, 24, 3000);

const model = {
  jeff: {
    target: JEFF_TARGET,
    stubMeasured: jeffStub,
    stubPass: jeffStub.p50 <= JEFF_TARGET.p50 && jeffStub.p95 <= JEFF_TARGET.p95,
    realMeasured: null as null | { p50: number; p95: number }, // requires the named GPU profile
  },
  nemotron: {
    target: NEMOTRON_TARGET,
    stubMeasured: nemotronStub,
    stubPass: nemotronStub.p95 <= NEMOTRON_TARGET.p95,
    realMeasured: null as null | { p95: number },
  },
  schemaGrounding: {
    target: '≥99% parseable + ≥99% grounding (13 §13.3)',
    realMeasured: null, // pending named endpoints
  },
};

// --- 3. Record ---

const reportsDir = resolve(import.meta.dir, '../../reports');
mkdirSync(reportsDir, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  hardware,
  cpu,
  model,
  note: 'realMeasured=null: pending-hardware per 11 §11.8; stub numbers validate the harness only.',
};
const path = resolve(reportsDir, `bench-${Date.now()}.json`);
writeFileSync(path, JSON.stringify(report, null, 2));
console.log(`bench report: ${path}`);
if (cpu.errors > 0 || cpu.invariantViolations > 0) {
  console.error(`BENCH FAILED: ${cpu.errors} errors, ${cpu.invariantViolations} invariant violations`);
  process.exit(1);
}
