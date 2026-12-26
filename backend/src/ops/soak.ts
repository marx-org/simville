/**
 * 11 §11.4 observability + 13 §13.5 soak gates: metrics registry with
 * Prometheus text and JSON summary rendering, plus the pure pass-condition
 * evaluators for the 24h soak and the disk-pressure guard.
 */

// --- Soak pass conditions (13 §13.5) ---

export const SOAK_MEMORY_GROWTH_PER_HOUR = 10; // % per wall hour
export const SOAK_DB_LIMIT_GB = 20;
/** p95 stability: max/min ratio of observed tick p95 values. */
export const SOAK_P95_DRIFT_LIMIT = 2;
export const DISK_READ_ONLY_FRACTION = 0.95;

export type SoakSample = {
  wallHour: number;
  memoryMb: number;
  dbSizeGb: number;
  tickP95Ms: number;
};

export type SoakEvaluation = {
  pass: boolean;
  violations: string[];
  memoryGrowthPerHour: number;
  maxDbGb: number;
  p95Drift: number;
};

/**
 * 24h soak gate: memory growth ≤10%/h, DB <20GB, tick p95 stable.
 * Pure evaluation over recorded samples — the harness records, this judges.
 */
export function evaluateSoak(samples: SoakSample[]): SoakEvaluation {
  const violations: string[] = [];
  if (samples.length < 2) {
    return { pass: false, violations: ['SAMPLES_INSUFFICIENT'], memoryGrowthPerHour: 0, maxDbGb: 0, p95Drift: 0 };
  }
  const first = samples[0]!;
  const last = samples[samples.length - 1]!;
  const hours = Math.max(1, last.wallHour - first.wallHour);
  const memoryGrowthPerHour = ((last.memoryMb - first.memoryMb) / first.memoryMb / hours) * 100;
  if (memoryGrowthPerHour > SOAK_MEMORY_GROWTH_PER_HOUR) {
    violations.push(`MEMORY_GROWTH ${memoryGrowthPerHour.toFixed(2)}%/h > ${SOAK_MEMORY_GROWTH_PER_HOUR}%/h`);
  }
  const maxDbGb = Math.max(...samples.map((s) => s.dbSizeGb));
  if (maxDbGb >= SOAK_DB_LIMIT_GB) {
    violations.push(`DB_SIZE ${maxDbGb}GB >= ${SOAK_DB_LIMIT_GB}GB`);
  }
  const p95Values = samples.map((s) => s.tickP95Ms).filter((v) => v > 0);
  const p95Min = Math.min(...p95Values);
  const p95Max = Math.max(...p95Values);
  const p95Drift = p95Min > 0 ? p95Max / p95Min : 0;
  if (p95Drift > SOAK_P95_DRIFT_LIMIT) {
    violations.push(`TICK_P95_DRIFT ${p95Drift.toFixed(2)}x > ${SOAK_P95_DRIFT_LIMIT}x`);
  }
  return { pass: violations.length === 0, violations, memoryGrowthPerHour, maxDbGb, p95Drift };
}

export type DiskPressureState = {
  readOnly: boolean;
  alert: 'ok' | 'storage-paused';
  acceptCommands: boolean;
  exposeLastDurableView: boolean;
};

/**
 * 11 §11.8 disk guard: at 95% disk, stop mutations, expose the last durable
 * view, reject commands with 503 and show storage-paused — never corrupt the
 * DB. Below the threshold everything runs normally.
 */
export function evaluateDiskPressure(usageFraction: number): DiskPressureState {
  const readOnly = usageFraction >= DISK_READ_ONLY_FRACTION;
  return {
    readOnly,
    alert: readOnly ? 'storage-paused' : 'ok',
    acceptCommands: !readOnly,
    exposeLastDurableView: true,
  };
}

// --- Metrics registry (11 §11.4) ---

export type TickDurationStats = { count: number; sum: number; p50: number; p95: number; p99: number };

export type MetricsSnapshot = {
  tickDuration: TickDurationStats;
  counters: Record<string, number>; // key: name or name:label
  gauges: Record<string, number>;
  effectiveSpeed: number;
};

const percentile = (sorted: number[], q: number): number => {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[idx]!;
};

export type Metrics = {
  /** Active work only: rules/inference-wait/steps/commit, never pacing sleep. */
  observeTickDuration(ms: number): void;
  observeLatency(metric: 'jeff_latency_ms' | 'dialogue_latency_ms', ms: number): void;
  setEffectiveSpeed(speed: number): void;
  incrementCounter(name: string, label?: string): void;
  setGauge(name: string, value: number): void;
  snapshot(): MetricsSnapshot;
};

export function createMetrics(): Metrics {
  const tickDurations: number[] = [];
  const latencies: Record<string, number[]> = { jeff_latency_ms: [], dialogue_latency_ms: [] };
  const counters = new Map<string, number>();
  const gauges = new Map<string, number>();
  let effectiveSpeed = 1;

  return {
    observeTickDuration(ms) {
      tickDurations.push(ms);
      if (tickDurations.length > 4096) tickDurations.shift(); // bounded ring
    },
    observeLatency(metric, ms) {
      latencies[metric]!.push(ms);
      if (latencies[metric]!.length > 4096) latencies[metric]!.shift();
    },
    setEffectiveSpeed(speed) {
      effectiveSpeed = speed;
    },
    incrementCounter(name, label) {
      const key = label ? `${name}:${label}` : name;
      counters.set(key, (counters.get(key) ?? 0) + 1);
    },
    setGauge(name, value) {
      gauges.set(name, value);
    },
    snapshot() {
      const sorted = [...tickDurations].sort((a, b) => a - b);
      return {
        tickDuration: {
          count: sorted.length,
          sum: sorted.reduce((a, b) => a + b, 0),
          p50: percentile(sorted, 0.5),
          p95: percentile(sorted, 0.95),
          p99: percentile(sorted, 0.99),
        },
        counters: Object.fromEntries(counters),
        gauges: Object.fromEntries(gauges),
        effectiveSpeed,
      };
    },
  };
}

/** Prometheus text exposition (11 §11.4 metric names). */
export function renderPrometheus(snap: MetricsSnapshot): string {
  const lines: string[] = [];
  lines.push('# TYPE thecity_tick_duration_ms summary');
  lines.push(`thecity_tick_duration_ms_count ${snap.tickDuration.count}`);
  lines.push(`thecity_tick_duration_ms_sum ${snap.tickDuration.sum}`);
  lines.push(`thecity_tick_duration_ms{quantile="0.5"} ${snap.tickDuration.p50}`);
  lines.push(`thecity_tick_duration_ms{quantile="0.95"} ${snap.tickDuration.p95}`);
  lines.push(`thecity_tick_duration_ms{quantile="0.99"} ${snap.tickDuration.p99}`);
  lines.push('# TYPE thecity_effective_speed gauge');
  lines.push(`thecity_effective_speed ${snap.effectiveSpeed}`);
  lines.push('# TYPE thecity_fallback_ratio gauge');
  lines.push(`thecity_fallback_ratio ${snap.gauges.fallback_ratio ?? 0}`);
  lines.push('# TYPE thecity_inference_queue_depth gauge');
  lines.push(`thecity_inference_queue_depth ${snap.gauges.inference_queue_depth ?? 0}`);
  lines.push('# TYPE thecity_population gauge');
  lines.push(`thecity_population ${snap.gauges.population ?? 0}`);
  lines.push('# TYPE thecity_false_belief_prevalence gauge');
  lines.push(`thecity_false_belief_prevalence ${snap.gauges.false_belief_prevalence ?? 0}`);
  lines.push('# TYPE thecity_altar_glow gauge');
  lines.push(`thecity_altar_glow ${snap.gauges.altar_glow ?? 0}`);
  lines.push('# TYPE thecity_knowledge_extinction_total counter');
  lines.push(`thecity_knowledge_extinction_total ${snap.counters.knowledge_extinction_total ?? 0}`);
  lines.push('# TYPE thecity_locale_missing_key_total counter');
  lines.push(`thecity_locale_missing_key_total ${snap.counters.locale_missing_key_total ?? 0}`);
  // Labeled counters (prose_rejected_total{slot}).
  const proseRejected = new Map<string, number>();
  for (const [key, value] of Object.entries(snap.counters)) {
    if (key.startsWith('prose_rejected')) {
      proseRejected.set(key, value);
    }
  }
  if (proseRejected.size > 0) {
    lines.push('# TYPE thecity_prose_rejected_total counter');
    for (const [key, value] of proseRejected) {
      const slot = key.includes(':') ? key.split(':')[1] : 'all';
      lines.push(`thecity_prose_rejected_total{slot="${slot}"} ${value}`);
    }
  }
  lines.push('# TYPE thecity_tick_total counter');
  lines.push(`thecity_tick_total ${snap.counters.tick_total ?? 0}`);
  return lines.join('\n') + '\n';
}
