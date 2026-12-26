import '../../../shared/contracts/index.ts';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRngSubstream, uniformUnit } from '../../../shared/src/determinism/rng.ts';
import { canonicalJson } from '../../../shared/src/determinism/hash.ts';

const sha256Hex = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

/**
 * 21 §21.1–21.4, 13 §13.2(5–6): closed fact vocabulary, hidden-law DSL with
 * the 25 starter rows, analytic ground truth (never authored per hypothesis),
 * canonical claim signatures and `knowledge:<agentId>` RNG substream.
 *
 * Secrecy (21 §21.8): `hidden_laws.json` contents and `hypotheses.truth_value`
 * must never enter prompt builders; the CI secret-string scan enforces it.
 */

// --- 21.2 Fact vocabulary (closed) ---

export const FACT_VOCABULARY = [
  'item', 'itemPlacement', 'activity', 'season', 'rainedWithinHours',
  'recovered', 'wolfAttack', 'ironQuality', 'cropYield', 'outcome',
] as const;

export type FactKey = (typeof FACT_VOCABULARY)[number];

/** A fact term: a key with a fixed value (itemPlacement/rainedWithinHours carry a number). */
export type FactTerm = { k: string; v: string | number };

export type FactCondition = { all: FactTerm[] };

/** Effect: outcome key + optional value, deltaP in basis points of probability. */
export type LawEffect = {
  outcome: { k: string; v?: string };
  deltaP: number;
  relative?: boolean;
};

export type Law = {
  id: string;
  when: FactCondition;
  effect: LawEffect;
};

// --- 21.3 Hidden-law DSL: the 25 starter rows ---

const LAWS_PATH = resolve(import.meta.dir, '../../../shared/content/hidden_laws.json');

export function loadStarterLaws(): Law[] {
  const raw = readFileSync(LAWS_PATH, 'utf8');
  const parsed = JSON.parse(raw) as Law[];
  if (!Array.isArray(parsed) || parsed.length !== 25) {
    throw new Error('hidden_laws.json must contain exactly 25 starter rows');
  }
  const ids = new Set(parsed.map((l) => l.id));
  if (ids.size !== 25) throw new Error('hidden_laws.json law ids must be unique');
  return parsed;
}

export const STARTER_LAW_COUNT = 25;

// --- Versioned law/tradition revisions ---

export type LawRevision = {
  version: number;
  lawCount: number;
  contentHash: string; // SHA-256 of canonical JSON of the law rows
};

export function lawRevision(laws: Law[], version = 1): LawRevision {
  const canonical = canonicalLawJson(laws);
  return {
    version,
    lawCount: laws.length,
    contentHash: sha256Hex(canonical),
  };
}

export function canonicalLawJson(laws: Law[]): string {
  const sorted = [...laws].sort((a, b) => a.id.localeCompare(b.id));
  return canonicalJson(sorted);
}

// --- Observation records ---

export type Observation = {
  agentId: string;
  tick: number;
  when: FactCondition; // observed conditions
  outcome?: { k: string; v?: string }; // observed outcome (absent when the outcome has not occurred yet)
};

// --- Analytic ground truth (21.1 rule 1: truth is computed, never authored) ---

export type GroundTruth = 'true' | 'false' | 'unknown';

const MATCHING_EVIDENCE_MIN = 20; // below this many matching observations → unknown
/**
 * 13 §13.6: a rare 40% relative wolf-risk reduction is classified meaningful,
 * not dismissed by an absolute-point cutoff — significance is relative.
 */
export const MEANINGFUL_RELATIVE_DELTA = 0.25;

/** Does the observation satisfy all terms of the claim's `when`? */
export function observationMatches(obs: Observation, when: FactCondition): boolean {
  return when.all.every((term) => {
    const observed = obs.when.all.find((t) => t.k === term.k);
    if (!observed) return false;
    return observed.v === term.v;
  });
}

/**
 * Evaluate a claim analytically from observations. Returns `unknown` when
 * matching evidence is scarce; otherwise compares observed outcome rate with
 * the baseline rate (law deltaP) — near-threshold claims stay `unknown`.
 */
export function evaluateTruth(claim: { when: FactCondition; effect: LawEffect }, observations: Observation[]): GroundTruth {
  const matching = observations.filter((o) => observationMatches(o, claim.when));
  if (matching.length < MATCHING_EVIDENCE_MIN) return 'unknown';

  const outcomeKey = claim.effect.outcome.k;
  const outcomeValue = claim.effect.outcome.v;
  const observed = matching.filter((o) =>
    o.outcome && o.outcome.k === outcomeKey && (outcomeValue === undefined || o.outcome.v === outcomeValue),
  ).length;
  const pObserved = observed / matching.length;

  // Baseline: same claim evaluated on non-matching observations.
  const nonMatching = observations.filter((o) => !observationMatches(o, claim.when));
  if (nonMatching.length < MATCHING_EVIDENCE_MIN) return 'unknown';
  const base = nonMatching.filter((o) =>
    o.outcome && o.outcome.k === outcomeKey && (outcomeValue === undefined || o.outcome.v === outcomeValue),
  ).length / nonMatching.length;

  const delta = pObserved - base;
  const relative = base > 0 ? delta / base : delta;
  if (Math.abs(relative) < MEANINGFUL_RELATIVE_DELTA) return 'unknown';
  // Direction-aware: a lowers claim (deltaP < 0) is true when the observed
  // rate drops; a raises claim is true when it climbs. Signs never conflate.
  const predictsIncrease = claim.effect.deltaP >= 0;
  if (predictsIncrease) return delta > 0 ? 'true' : 'false';
  return delta < 0 ? 'true' : 'false';
}

// --- 21.4 Hypothesis generation ---

export type HypothesisStatus = 'candidate' | 'held' | 'tested' | 'belief' | 'superstition' | 'discarded';

export type Hypothesis = {
  id: string; // canonical claim signature
  agentId: string;
  origin: 'observation' | 'told' | 'tested' | 'tradition';
  when: FactCondition;
  effect: LawEffect;
  status: HypothesisStatus;
  truthValue: GroundTruth | null; // set only by testing — never enters prompts
};

/**
 * Canonical signature (21.4): sorted canonical JSON of the claim. Duplicate
 * noticing of the same claim reuses the canonical ID instead of minting a new one.
 */
export function canonicalClaimId(when: FactCondition, effect: LawEffect): string {
  const payload = { when: { all: [...when.all].sort((a, b) => `${a.k}:${a.v}`.localeCompare(`${b.k}:${b.v}`)) }, effect };
  return `claim-${sha256Hex(canonicalJson(payload)).slice(0, 16)}`;
}

/**
 * Hypothesis formation consumes only the `knowledge:<agentId>` RNG substream.
 * Picks a witnessed observation, keeps 1–2 of its terms, then draws an outcome
 * key and a deltaP. Deterministic on (agentId, observed buffer).
 */
export function formHypothesis(
  agentId: string,
  observed: Observation[],
): { id: string; when: FactCondition; effect: LawEffect } | null {
  if (observed.length === 0) return null;
  const rng = createRngSubstream(['knowledge', agentId]);
  const base = observed[Math.floor(uniformUnit(rng) * observed.length)]!;
  const terms = [...base.when.all];
  if (terms.length === 0) return null;

  const rngNext = (): number => uniformUnit(rng);
  // Keep 1–2 observed terms as the claim's conditions.
  const keepCount = Math.min(terms.length, 1 + Math.floor(rngNext() * 2));
  const claimTerms: FactTerm[] = [];
  const pool = [...terms];
  for (let i = 0; i < keepCount && pool.length > 0; i++) {
    const idx = Math.floor(rngNext() * pool.length);
    claimTerms.push(pool.splice(idx, 1)[0]!);
  }

  const outcomeKey = FACT_VOCABULARY[Math.floor(rngNext() * FACT_VOCABULARY.length)]!;
  // Direction is drawn: emergent claims may propose raises or lowers.
  const magnitude = Math.round((0.05 + rngNext() * 0.9) * 100) / 100;
  const deltaP = rngNext() < 0.5 ? -magnitude : magnitude;
  const effect: LawEffect = {
    outcome: { k: outcomeKey },
    deltaP,
    relative: rngNext() < 0.5,
  };
  const when: FactCondition = { all: claimTerms };
  return { id: canonicalClaimId(when, effect), when, effect };
}

/**
 * Register a noticing: an existing canonical ID is reused; a new one is
 * stored with `truthValue: null` (truth is only computed by the testing gate).
 */
export function registerNoticing(
  store: Map<string, Hypothesis>,
  agentId: string,
  formed: { id: string; when: FactCondition; effect: LawEffect },
): Hypothesis {
  const existing = store.get(formed.id);
  if (existing) return existing; // duplicate noticing reuses the canonical claim
  const hypothesis: Hypothesis = {
    id: formed.id,
    agentId,
    origin: 'observation',
    when: formed.when,
    effect: formed.effect,
    status: 'candidate',
    truthValue: null,
  };
  store.set(formed.id, hypothesis);
  return hypothesis;
}

// --- 21.5/21.6 Testing gate: status transitions ---

export function transitionStatus(hypothesis: Hypothesis, truth: GroundTruth, agentId: string): Hypothesis {
  // Only the holder (or a tester acting for them) may transition a claim.
  if (hypothesis.agentId !== agentId && hypothesis.origin !== 'tradition') {
    throw new Error('only the claim holder may transition status');
  }
  if (truth === 'unknown') return { ...hypothesis, status: 'tested' };
  if (truth === 'true') return { ...hypothesis, status: 'belief', truthValue: truth };
  return { ...hypothesis, status: 'superstition', truthValue: truth };
}

// --- Provenance gate (13 §13.2(6)): no hypothesis without a source ---

export type HypothesisProvenance = 'origination' | 'told' | 'tested' | 'tradition';

const ORIGIN_FOR_PROVENANCE: Record<HypothesisProvenance, Hypothesis['origin']> = {
  origination: 'observation',
  told: 'told',
  tested: 'tested',
  tradition: 'tradition',
};

/**
 * 13 §13.2(6): an agent may hold a claim only if it originated it, was told
 * it, tested it or received it as tradition. Any other origin is invalid.
 */
export function hasValidProvenance(hypothesis: Hypothesis, provenance: HypothesisProvenance): boolean {
  return hypothesis.origin === ORIGIN_FOR_PROVENANCE[provenance];
}

/**
 * Prompt-builder secrecy scan (21 §21.8): reject any prompt containing hidden
 * law ids, serialized law rows, or truth-value fields. Common English words
 * are not secrets; the field names and law table are.
 */
export function assertPromptClean(prompt: string, laws: Law[], hypotheses: Hypothesis[]): void {
  for (const law of laws) {
    if (prompt.includes(law.id)) throw new Error(`prompt leaks hidden law id ${law.id}`);
  }
  if (prompt.includes('hidden_laws')) throw new Error('prompt leaks hidden_laws reference');
  if (prompt.includes('truth_value') || prompt.includes('truthValue')) {
    throw new Error('prompt leaks truth_value field');
  }
  for (const h of hypotheses) {
    const serialized = canonicalJson({ when: h.when, effect: h.effect });
    if (prompt.includes(serialized)) throw new Error(`prompt leaks claim structure for ${h.id}`);
  }
}
