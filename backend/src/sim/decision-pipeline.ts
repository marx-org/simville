import '../../../shared/contracts/index.ts';

/**
 * 07 §7.5/7.7–7.8, 19 §19.4–19.5, 18 §18.4 decision pipeline:
 * adapter-neutral English context, code-side legality masking, probability
 * validation, RulePrior/temperament/conscience blend, simulator-side dice roll,
 * per-cohort admission cap and a single effective deadline with remaining-budget
 * fallback. The pipeline never mutates simulation state.
 */

export const RULE_BLEND_LAMBDA = 0.25;

/** 18 §18.4: 1× = 1 sim minute per wall second → one tick (sim hour) = 60 s. */
export const TICK_INTERVAL_MS_AT_1X = 60000;

export const tickIntervalMs = (speed: number): number => TICK_INTERVAL_MS_AT_1X / speed;

/** effectiveDeadlineMs(slot) = min(slot.deadlineMs, slot.tickFraction × tickIntervalMs). */
export function effectiveDeadlineMs(slot: { deadlineMs: number; tickFraction?: number }, speed: number): number {
  const tickBudget = slot.tickFraction !== undefined ? slot.tickFraction * tickIntervalMs(speed) : Number.POSITIVE_INFINITY;
  return Math.min(slot.deadlineMs, tickBudget);
}

/** 07 §7.2.1: exact option-key set, finite nonnegative entries, positive sum. */
export function validateProbabilityVector(p: unknown, optionIds: string[]): { ok: boolean; errors?: string[] } {
  const errors: string[] = [];
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    return { ok: false, errors: ['PROB_VECTOR_NOT_OBJECT'] };
  }
  const obj = p as Record<string, unknown>;
  const keys = Object.keys(obj);
  const expected = [...optionIds].sort();
  const actual = [...keys].sort();
  if (actual.length !== expected.length || actual.some((k, i) => k !== expected[i])) {
    errors.push('PROB_KEYSET_MISMATCH');
  }
  let sum = 0;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      errors.push(`PROB_ENTRY_INVALID:${k}`);
      continue;
    }
    sum += v;
  }
  if (errors.length === 0 && sum <= 0) errors.push('PROB_SUM_NONPOSITIVE');
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/** 19 §19.5 step 4: mask illegal options → 0; renormalize; all-masked → situation default. */
export function maskIllegal(p: Record<string, number>, legal: Set<string>, defaultOptionId?: string): Record<string, number> {
  const keys = Object.keys(p);
  const legalIds = keys.filter((k) => legal.has(k));
  if (legalIds.length === 0) {
    if (!defaultOptionId) throw new Error('PIPELINE_ALL_MASKED: no legal options and no default');
    return { [defaultOptionId]: 1 };
  }
  let sum = 0;
  for (const k of legalIds) sum += p[k]!;
  if (sum <= 0) {
    // All legal mass zero → uniform over legal options.
    return Object.fromEntries(keys.map((k) => [k, legal.has(k) ? 1 / legalIds.length : 0]));
  }
  return Object.fromEntries(keys.map((k) => [k, legal.has(k) ? p[k]! / sum : 0]));
}

/**
 * 19 §19.5 step 3: categorical modifiers in log space — for p_i>0 use
 * log(p_i)+m_i and normalize exponential weights; p_i=0 stays exactly 0.
 * Zero modifiers preserve p within 1e-12.
 */
export function applyCategoricalModifiers(p: Record<string, number>, modifiers: Record<string, number>): Record<string, number> {
  const keys = Object.keys(p);
  const weights: Record<string, number> = {};
  let sum = 0;
  for (const k of keys) {
    if (p[k]! <= 0) { weights[k] = 0; continue; }
    const m = modifiers[k] ?? 0;
    weights[k] = Math.exp(Math.log(p[k]!) + m);
    sum += weights[k]!;
  }
  if (sum <= 0) return { ...p };
  return Object.fromEntries(keys.map((k) => [k, weights[k]! / sum]));
}

/** 19 §19.5 step 2: p = (1−λ)·p_model + λ·p_rules; λ=1 when no model result. */
export function blendProbabilityVectors(
  pModel: Record<string, number> | null,
  pRules: Record<string, number>,
  lambda: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(pRules)) {
    const model = pModel ? (pModel[k] ?? 0) : 0;
    out[k] = (1 - lambda) * model + lambda * pRules[k]!;
  }
  return out;
}

/** 19 §19.5 step 5: simulator-side dice roll on the agent's decision RNG substream. */
export function sampleDecision(p: Record<string, number>, u: number): string {
  const keys = Object.keys(p);
  let acc = 0;
  for (const k of keys) {
    acc += p[k]!;
    if (u < acc) return k;
  }
  return keys[keys.length - 1]!;
}

/**
 * 07 §7.5/§7.16: adapter-neutral compact decision context (always English for
 * the decision slot). Whitelisted projection only — never raw CoreState or
 * hidden-law ids.
 */
export function buildDecisionContext(input: {
  profile: {
    name: string; ageYears: number | null; profession: string;
    traits: Record<string, number>;
  };
  mood: { felt: string; shown: string };
  needs: Record<string, number>;
  question: string;
}): unknown {
  return {
    profile: {
      name: input.profile.name,
      age: input.profile.ageYears,
      profession: input.profile.profession,
      traits: input.profile.traits,
    },
    mood: { felt: input.mood.felt, shown: input.mood.shown },
    needs: input.needs,
    question: input.question,
  };
}

/** 07 §7.8/18 §18.4: per-cohort admission cap on concurrent model requests. */
export class CohortCoordinator {
  private active = new Map<string, number>();

  constructor(private readonly cap: number) {}

  admit(key: string): boolean {
    const current = this.active.get(key) ?? 0;
    if (current >= this.cap) return false;
    this.active.set(key, current + 1);
    return true;
  }

  release(key: string): void {
    const current = this.active.get(key) ?? 0;
    this.active.set(key, Math.max(0, current - 1));
  }

  activeCount(key: string): number { return this.active.get(key) ?? 0; }
}

export type CognitionRecord = {
  requestId: string;
  agentId: string;
  tick: number | null;
  source: 'model' | 'rules';
  model: string | null;
  pModel: Record<string, number> | null;
  pRules: Record<string, number>;
  modifiers: Record<string, number>;
  final: Record<string, number>;
  chosen: string;
  latencyMs: number;
};

export type LateCognitionEvent = {
  requestId: string;
  agentId: string;
  model: string | null;
  arrivedAfterMs: number;
};

export type DecisionGatewayLike = {
  run(slot: 'decision', request: unknown, signal?: AbortSignal): Promise<{ result: unknown; model: string; fellBack: boolean }>;
};

export type DecideInput = {
  requestId: string;
  agentId: string;
  cohortKey?: string;
  options: { id: string; legal: boolean }[];
  pRules: Record<string, number>;
  context?: unknown;
  modifiers?: Record<string, number>;
  defaultOptionId?: string;
  roll: () => number; // uniform [0,1) from the agent's decision RNG substream
  speed?: number;
  tick?: number;
};

export type DecisionOutcome = {
  requestId: string;
  agentId: string;
  admitted: boolean;
  source: 'model' | 'rules';
  model: string | null;
  pModel: Record<string, number> | null;
  pRules: Record<string, number>;
  modifiers: Record<string, number>;
  final: Record<string, number>;
  chosen: string;
  latencyMs: number;
  tick: number | null;
};

/**
 * 07 §7.7: one budget for the whole chain. Each request races the model chain
 * against the cohort's effective deadline; budget exhaustion commits the rules
 * terminal synchronously. Late model answers log LateCognition and never apply.
 * Every applied model/fallback result is recorded for exact replay.
 */
export class DecisionPipeline {
  private readonly coord: CohortCoordinator;
  private readonly logEntries: CognitionRecord[] = [];
  private readonly lateEventsList: LateCognitionEvent[] = [];

  constructor(private readonly opts: {
    gateway: DecisionGatewayLike;
    slot: { deadlineMs: number; tickFraction?: number };
    cap?: number;
  }) {
    this.coord = new CohortCoordinator(opts.cap ?? 12);
  }

  cognition(): { entries(): CognitionRecord[]; lateEvents(): LateCognitionEvent[] } {
    return {
      entries: () => [...this.logEntries],
      lateEvents: () => [...this.lateEventsList],
    };
  }

  async decide(input: DecideInput): Promise<DecisionOutcome> {
    const key = input.cohortKey ?? `tick:${input.tick ?? 0}`;
    const admitted = this.coord.admit(key);
    const modifiers = input.modifiers ?? {};
    const ids = input.options.map((o) => o.id);
    const legal = new Set(input.options.filter((o) => o.legal).map((o) => o.id));
    const defaultId = input.defaultOptionId ?? ids.find((id) => legal.has(id));

    if (!admitted) {
      // Over the per-cohort cap: straight to the synchronous rules terminal.
      return this.commit(input, key, false, null, null, 0);
    }

    const effective = effectiveDeadlineMs(this.opts.slot, input.speed ?? 1);
    const started = performance.now();
    const controller = new AbortController();
    const modelPromise = this.opts.gateway
      .run('decision', { context: input.context, options: input.options, requestId: input.requestId }, controller.signal)
      .then(
        (v) => ({ ok: true as const, v }),
        (err: unknown) => ({ ok: false as const, err }),
      );
    void modelPromise.finally(() => this.coord.release(key));

    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), effective);
    });

    const winner = await Promise.race([modelPromise, deadline]);
    clearTimeout(timer);

    if (winner !== 'timeout' && winner.ok) {
      const probabilities = (winner.v.result as { probabilities?: unknown } | undefined)?.probabilities;
      const validation = validateProbabilityVector(probabilities, ids);
      if (validation.ok) {
        return this.commit(input, key, true, winner.v.model, probabilities as Record<string, number>, performance.now() - started);
      }
      // Malformed vector fails safely to the rules terminal (no partial apply).
      return this.commit(input, key, true, null, null, performance.now() - started);
    }

    if (winner !== 'timeout' && !winner.ok) {
      // Transport/chain failure → rules terminal; nothing applied from the model.
      return this.commit(input, key, true, null, null, performance.now() - started);
    }

    // Budget exhausted: commit rules now; late answers log LateCognition only.
    controller.abort();
    void modelPromise.then((late) => {
      if (!late.ok) return; // aborted transport failure — no answer arrived
      this.lateEventsList.push({
        requestId: input.requestId,
        agentId: input.agentId,
        model: late.v.model ?? null,
        arrivedAfterMs: performance.now() - started,
      });
    }).catch(() => { /* already handled */ });
    return this.commit(input, key, true, null, null, performance.now() - started);
  }

  private commit(
    input: DecideInput,
    _key: string,
    admitted: boolean,
    model: string | null,
    pModel: Record<string, number> | null,
    latencyMs: number,
  ): DecisionOutcome {
    // 19 §19.5 order of operations: blend → categorical modifiers → mask → sample.
    const blended = blendProbabilityVectors(pModel, input.pRules, pModel ? RULE_BLEND_LAMBDA : 1);
    const modified = applyCategoricalModifiers(blended, input.modifiers ?? {});
    const ids = input.options.map((o) => o.id);
    const legal = new Set(input.options.filter((o) => o.legal).map((o) => o.id));
    const defaultId = input.defaultOptionId ?? ids.find((id) => legal.has(id));
    const final = maskIllegal(modified, legal, defaultId);
    const chosen = sampleDecision(final, input.roll());

    const outcome: DecisionOutcome = {
      requestId: input.requestId,
      agentId: input.agentId,
      admitted,
      source: pModel ? 'model' : 'rules',
      model: pModel ? model : null,
      pModel,
      pRules: input.pRules,
      modifiers: input.modifiers ?? {},
      final,
      chosen,
      latencyMs,
      tick: input.tick ?? null,
    };
    // `cognition_results` equivalent: every applied model/fallback result, replay-exact.
    this.logEntries.push({
      requestId: outcome.requestId,
      agentId: outcome.agentId,
      tick: outcome.tick,
      source: outcome.source,
      model: outcome.model,
      pModel: outcome.pModel,
      pRules: outcome.pRules,
      modifiers: outcome.modifiers,
      final: outcome.final,
      chosen: outcome.chosen,
      latencyMs: outcome.latencyMs,
    });
    return outcome;
  }
}
