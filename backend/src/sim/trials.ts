import '../../../shared/contracts/index.ts';

/**
 * 21 §21.5–21.11, 13 §13.6/13.8 T-KNOWLEDGE: witnessed/partial trials,
 * Wilson/signed-z verdicts with law-version control, transmission, physical
 * props with provenance, extinction/rediscovery and the operator truth cache.
 *
 * Verdicts are computed from observed cases only — hidden truth never enters
 * judging (21 §21.1 rule 1, 21 §21.8).
 */

// --- §21.5 verdict core: Wilson intervals and signed z ---

export const WILSON_Z = 1.645;
export const SUPPORT_THRESHOLD = 1.64;
export const EQUIVALENCE_MARGIN = 0.10;
export const EQUIVALENCE_MIN_ARM = 20;

export type WilsonInterval = { lower: number; upper: number };

/** Wilson score interval, z=1.645; finite for all-zero and all-one data. */
export function wilsonInterval(hits: number, n: number): WilsonInterval {
  if (n <= 0) return { lower: 0, upper: 1 }; // no data: uninformative, never NaN
  const z2 = WILSON_Z * WILSON_Z;
  const p = hits / n;
  const center = (p + z2 / (2 * n)) / (1 + z2 / n);
  const halfWidth = (WILSON_Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return {
    lower: Math.max(0, center - halfWidth),
    upper: Math.min(1, center + halfWidth),
  };
}

/**
 * signedZ = (raises ? 1 : −1) · d / se with pooled p; se=0 yields signedZ=0,
 * never NaN/Infinity (21 §21.5 rule 3).
 */
export function signedZ(hitsT: number, nT: number, hitsC: number, nC: number, direction: 'raises' | 'lowers'): number {
  if (nT <= 0 || nC <= 0) return 0;
  const d = hitsT / nT - hitsC / nC;
  const pooled = (hitsT + hitsC) / (nT + nC);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / nT + 1 / nC));
  if (se === 0) return 0;
  const signed = (direction === 'raises' ? 1 : -1) * d / se;
  return Number.isFinite(signed) ? signed : 0;
}

export type Verdict = 'supported' | 'refuted' | 'inconclusive';

/**
 * Supported if se>0 and signedZ ≥ 1.64; refuted if signedZ ≤ −1.64. Otherwise
 * equivalence refutation: nT,nC ≥ 20 and the entire conservative 90% interval
 * [WilsonLowerT − WilsonUpperC, WilsonUpperT − WilsonLowerC] within ±0.10;
 * else inconclusive. No truth lookup, no hidden rebalancing.
 */
export function judgeVerdict(hitsT: number, nT: number, hitsC: number, nC: number, direction: 'raises' | 'lowers'): Verdict {
  const z = signedZ(hitsT, nT, hitsC, nC, direction);
  if (z !== 0 && z >= SUPPORT_THRESHOLD) return 'supported';
  if (z !== 0 && z <= -SUPPORT_THRESHOLD) return 'refuted';
  if (nT >= EQUIVALENCE_MIN_ARM && nC >= EQUIVALENCE_MIN_ARM) {
    const t = wilsonInterval(hitsT, nT);
    const c = wilsonInterval(hitsC, nC);
    const conservativeLow = t.lower - c.upper;
    const conservativeHigh = t.upper - c.lower;
    if (conservativeLow >= -EQUIVALENCE_MARGIN && conservativeHigh <= EQUIVALENCE_MARGIN) return 'refuted';
  }
  return 'inconclusive';
}

/** Conclusive strength (21 §21.5 rule 4), clamped [0, 0.6]; finite for se=0. */
export function evidenceStrength(z: number, nT: number, nC: number): number {
  const raw = 0.15 + 0.05 * Math.min(Math.min(nT, nC), 10) * Math.abs(z) / 3;
  return Math.max(0, Math.min(0.6, raw));
}

// --- §21.11 trial kinds, windows and no-2h-verdict rule ---

export type TrialKind = 'quality' | 'well' | 'ritualLuck' | 'crop' | 'pregnancy' | 'illness' | 'wolf' | 'business';

/** Immediate kinds: bounded abstract cases, 2h setup+execution (21 §21.9). */
export const IMMEDIATE_KINDS: readonly TrialKind[] = ['quality', 'well', 'ritualLuck'];
export const IMMEDIATE_SETUP_HOURS = 2;

/** Outcome windows in days (21 §21.9/21.11): crops to year end, illness/wolf/business ≤30, pregnancy ≤360. */
export const OUTCOME_WINDOW_DAYS: Record<TrialKind, number> = {
  quality: 0, well: 0, ritualLuck: 0,
  crop: 365, pregnancy: 360, illness: 30, wolf: 30, business: 30,
};

/** Cohort kinds never accept a generic 2h verdict (no pregnancy/harvest verdict after 2h). */
export function canJudgeImmediately(kind: TrialKind): boolean {
  return IMMEDIATE_KINDS.includes(kind);
}

export function canJudgeAtFrame(kind: TrialKind, createdFrame: number, nowFrame: number): boolean {
  if (canJudgeImmediately(kind)) return nowFrame - createdFrame >= IMMEDIATE_SETUP_HOURS;
  return nowFrame - createdFrame >= OUTCOME_WINDOW_DAYS[kind] * 24; // frames are hours
}

// --- §21.11 partial judging ---

export type TrialCaseView = {
  id: string;
  arm: 'treatment' | 'control';
  state: 'enrolled' | 'running' | 'observed' | 'missing';
  hit: boolean | null;
  observedEventId: string | null;
};

export type PartialJudgmentInput = {
  trialId: string;
  hypothesisId: string;
  testerId: string;
  frame: number;
  lawVersion: number;
  direction: 'raises' | 'lowers';
  plannedT: number;
  plannedC: number;
  cases: TrialCaseView[];
  witnessIds: string[];
  stopReason: TrialStopReason;
  interrupted: boolean;
  consumedSubunits?: Partial<Record<string, number>>;
};

export type PartialJudgmentResult = {
  id: string;
  trialId: string;
  hypothesisId: string;
  testerId: string;
  frame: number;
  lawVersion: number;
  plannedT: number;
  plannedC: number;
  observedT: number;
  observedC: number;
  hitsT: number;
  hitsC: number;
  missingT: number;
  missingC: number;
  verdict: Verdict;
  partial: boolean;
  stopReason: TrialStopReason;
  witnessIds: string[];
  caseIds: string[];
  consumedSubunits: Partial<Record<string, number>>;
};

/**
 * Judge a possibly-interrupted trial: drop missing/unobserved cases, compute
 * n/hits per arm and apply the §21.5 rules when both arms have ≥1 observation;
 * either arm at 0 → inconclusive with zero evidence. Planned counts stay
 * visible; `partial=true` is marked visibly, never silently rebalanced.
 */
export function judgePartialTrial(input: PartialJudgmentInput): PartialJudgmentResult {
  const observed = input.cases.filter((c) => c.state === 'observed' && c.hit !== null);
  const treatment = observed.filter((c) => c.arm === 'treatment');
  const control = observed.filter((c) => c.arm === 'control');
  const observedT = treatment.length;
  const observedC = control.length;
  const hitsT = treatment.filter((c) => c.hit === true).length;
  const hitsC = control.filter((c) => c.hit === true).length;
  const missingT = input.plannedT - observedT;
  const missingC = input.plannedC - observedC;

  let verdict: Verdict = 'inconclusive';
  if (observedT > 0 && observedC > 0) {
    verdict = judgeVerdict(hitsT, observedT, hitsC, observedC, input.direction);
  }

  return {
    id: `trial-result-${input.trialId}`,
    trialId: input.trialId,
    hypothesisId: input.hypothesisId,
    testerId: input.testerId,
    frame: input.frame,
    lawVersion: input.lawVersion,
    plannedT: input.plannedT,
    plannedC: input.plannedC,
    observedT,
    observedC,
    hitsT,
    hitsC,
    missingT: Math.max(0, missingT),
    missingC: Math.max(0, missingC),
    verdict,
    partial: input.interrupted || missingT > 0 || missingC > 0,
    stopReason: input.stopReason,
    witnessIds: [...input.witnessIds],
    caseIds: observed.map((c) => c.id),
    consumedSubunits: input.consumedSubunits ?? {},
  };
}

/** Interruption enters judging with partial=true (21 §21.11). */
export function interruptTrial(state: 'recruiting' | 'setup' | 'collecting'): 'judging' {
  void state;
  return 'judging';
}

// --- Law-version control: old results are historical, never mixed (21 §21.9/21.11) ---

export function isCurrentVersion(resultLawVersion: number, currentLawVersion: number): boolean {
  return resultLawVersion === currentLawVersion;
}

/** Old-version verdicts may not confirm a current-version law. */
export function canConfirmCurrentLaw(result: { lawVersion: number }, currentLawVersion: number): boolean {
  return isCurrentVersion(result.lawVersion, currentLawVersion);
}

// --- Evidence dedup: one observation never counts twice (21 §21.11 fixtures) ---

export class EvidenceLedger {
  private seen = new Set<string>();

  /** Returns true the first time a key (observed event id) is recorded. */
  record(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }

  has(key: string): boolean {
    return this.seen.has(key);
  }
}

// --- Extinction and rediscovery (21 §21.9, 13 §13.8) ---

export type KnowledgeHolderState = {
  agentId: string;
  alive: boolean;
  departed: boolean;
  confidence: number;
};

export const HOLDER_CONFIDENCE_FLOOR = 0.2;

/** Extinction = zero living holders with confidence ≥ 0.2 (21 §21.6). */
export function livingConfidentHolders(holders: KnowledgeHolderState[]): string[] {
  return holders
    .filter((h) => h.alive && !h.departed && h.confidence >= HOLDER_CONFIDENCE_FLOOR)
    .map((h) => h.agentId);
}

export function isKnowledgeExtinct(holders: KnowledgeHolderState[]): boolean {
  return livingConfidentHolders(holders).length === 0;
}

export type KnowledgeEvent = { kind: 'KnowledgeLost' | 'KnowledgeRediscovered'; hypothesisId: string; frame: number; agentId?: string };

/**
 * Extinction emits once on transition to zero living confident holders; a
 * rediscovery by new observation creates a new living holder and emits
 * KnowledgeRediscovered. Historical identity remains for operator analysis.
 */
export class KnowledgeEventLog {
  private extinct = new Set<string>();
  private events: KnowledgeEvent[] = [];

  markHolders(hypothesisId: string, holders: KnowledgeHolderState[], frame: number): KnowledgeEvent | null {
    const nowExtinct = isKnowledgeExtinct(holders);
    if (nowExtinct && !this.extinct.has(hypothesisId)) {
      this.extinct.add(hypothesisId);
      const event: KnowledgeEvent = { kind: 'KnowledgeLost', hypothesisId, frame };
      this.events.push(event);
      return event;
    }
    if (!nowExtinct) this.extinct.delete(hypothesisId); // rediscovered: extinction state resets
    return null;
  }

  rediscover(hypothesisId: string, newHolderId: string, frame: number): KnowledgeEvent | null {
    const event: KnowledgeEvent = { kind: 'KnowledgeRediscovered', hypothesisId, frame, agentId: newHolderId };
    this.events.push(event);
    this.extinct.delete(hypothesisId);
    return event;
  }

  emitted(): readonly KnowledgeEvent[] {
    return this.events;
  }
}

/**
 * Descendant archive access exposes family dates/stories but never restores
 * actionable predicates or evidence (21 §21.9): chronicle facts only.
 */
export function descendantArchiveAccess(archive: {
  chronicleFacts: string[];
  predicates?: unknown;
  evidence?: unknown;
}): { chronicleFacts: string[] } {
  void archive.predicates;
  void archive.evidence;
  return { chronicleFacts: [...archive.chronicleFacts] };
}

// --- Iron quality wear (21 §21.9): good .8, standard 1.0, poor 1.2 ---

export type IronQuality = 'good' | 'standard' | 'poor';

export function toolWearMultiplier(quality: IronQuality): number {
  if (quality === 'good') return 0.8;
  if (quality === 'poor') return 1.2;
  return 1.0;
}

// --- §21.10 source-story physical hooks ---

export type SourceStoryHook = {
  claim: string;
  condition: Fact[];
  outcome: Outcome;
  materials: string[];
  control: string;
  windowDays: number;
  protocol: TrialKind;
};

/** Every source-story claim maps to real materials, a control and a window (21 §21.10). */
export const SOURCE_STORY_HOOKS: readonly SourceStoryHook[] = [
  {
    claim: 'Copper rings prevent gout',
    condition: [{ k: 'item', v: 'copperRing' }, { k: 'itemPlacement', v: 'body' }],
    outcome: { k: 'sickened', v: 'gout' },
    materials: ['copperRing'], control: 'no-ring age≥40 patient cohorts', windowDays: 30, protocol: 'illness',
  },
  {
    claim: 'Left-spinning pendulum finds bad water',
    condition: [{ k: 'item', v: 'pendulum' }, { k: 'pendulumSpin', v: 'left' }],
    outcome: { k: 'badWell' },
    materials: ['pendulum'], control: 'right-spin controls, sampled water', windowDays: 0, protocol: 'well',
  },
  {
    claim: 'River bathing at full moon helps pregnancy',
    condition: [{ k: 'moon', v: 'full' }, { k: 'activity', v: 'bathe_river' }, { k: 'place', v: 'riverbank' }],
    outcome: { k: 'pregnant' },
    materials: ['riverbank anchor'], control: 'non-bathing couples at same moon', windowDays: 360, protocol: 'pregnancy',
  },
  {
    claim: 'Silence at shooting star brings business luck',
    condition: [{ k: 'skyEvent', v: 'shootingStar' }, { k: 'activity', v: 'stay_silent' }],
    outcome: { k: 'luckyDay' },
    materials: ['market order queue'], control: 'speaking control, actual fills', windowDays: 30, protocol: 'business',
  },
  {
    claim: 'Merchant lucky coins',
    condition: [{ k: 'item', v: 'luckyCoin' }, { k: 'place', v: 'market' }],
    outcome: { k: 'luckyDay' },
    materials: ['luckyCoin (purchased)'], control: 'no-coin actual trades', windowDays: 30, protocol: 'business',
  },
  {
    claim: 'Tin charms cure fever',
    condition: [{ k: 'item', v: 'tinCharm' }, { k: 'itemPlacement', v: 'body' }],
    outcome: { k: 'recovered', v: 'fever' },
    materials: ['tinCharm'], control: 'fever patient/control cohorts', windowDays: 30, protocol: 'illness',
  },
  {
    claim: 'Ash twig over stable door deters wolves',
    condition: [{ k: 'item', v: 'ash' }, { k: 'itemPlacement', v: 'doorOfStable' }],
    outcome: { k: 'wolfAttack' },
    materials: ['ash (burn 1 wood→1 ash in 1h)'], control: 'no-placement eligible trips', windowDays: 30, protocol: 'wolf',
  },
  {
    claim: 'Salt threshold keeps plague away',
    condition: [{ k: 'item', v: 'salt' }, { k: 'itemPlacement', v: 'threshold' }],
    outcome: { k: 'sickened', v: 'fever' },
    materials: ['salt (5 pfennig/unit)'], control: 'fever contact cohorts, not gout', windowDays: 30, protocol: 'illness',
  },
  {
    claim: 'Silver bell during fog spreads plague',
    condition: [{ k: 'item', v: 'silverBell' }, { k: 'weather', v: 'fog' }],
    outcome: { k: 'sickened', v: 'fever' },
    materials: ['silverBell (caravan)'], control: 'no-bell fog cohorts', windowDays: 30, protocol: 'illness',
  },
];

export function allHooksHaveMaterialsControlAndWindow(): boolean {
  return SOURCE_STORY_HOOKS.every(
    (h) => h.materials.length > 0 && h.control.length > 0 && h.windowDays >= 0 && h.condition.length > 0,
  );
}

/**
 * Every hook maps to a real trial protocol; cohort protocols (illness,
 * pregnancy, wolf, business, crop) never accept the generic 2h verdict and
 * carry their finite outcome window.
 */
export function allHooksHaveValidProtocol(): boolean {
  return SOURCE_STORY_HOOKS.every((h) => {
    const allowed: TrialKind[] = [...IMMEDIATE_KINDS, 'crop', 'pregnancy', 'illness', 'wolf', 'business'];
    if (!allowed.includes(h.protocol)) return false;
    if (!canJudgeImmediately(h.protocol) && h.windowDays <= 0) return false; // cohort hooks need a real window
    return true;
  });
}

// --- §21.10 negative controls: pendulum and bathing ---

export type PendulumSpin = 'left' | 'right';

/**
 * Spin p=.5 left/right, drawn independently of the water condition unless an
 * active DSL law says otherwise: the spin draw never reads well truth.
 */
export function pendulumSpin(rngNext: () => number): PendulumSpin {
  return rngNext() < 0.5 ? 'left' : 'right';
}

/**
 * test_well records the physical spin and samples the actual world outcome
 * model — the spin itself reveals nothing about the water.
 */
export function testWell(spin: PendulumSpin, waterCondition: 'clean' | 'bad', outcomeRoll: number): { badWell: boolean; spin: PendulumSpin } {
  // The world outcome model decides; spin is only the recorded treatment.
  const badWell = waterCondition === 'bad' && outcomeRoll < 0.5;
  void spin;
  return { badWell, spin };
}

export type BathResult = { healthDelta: number; warmthDelta: number; enteredRiver: boolean };

/**
 * bathe_river: 1h at the authored safe exterior riverbank anchor, health+1 /
 * warmth−5. No authoritative body enters river/solid geometry.
 */
export function batheRiver(): BathResult {
  return { healthDelta: 1, warmthDelta: -5, enteredRiver: false };
}

/**
 * River bathing at full moon is a false tradition: conception reads the
 * bathing context but baseline p=.25 is unchanged — bathing never
 * manufactures pregnancy.
 */
export function conceptionProbabilityAfterBathing(baseline = 0.25): number {
  return baseline;
}

// --- §21.7 transmission: one opportunity per interaction, trust-gated ---

/** p = clamp(.35·sociability·clamp(.5+trust,0,1)·topicRelevance, 0, 1). */
export function transmissionProbability(sociability: number, trust: number, topicRelevance: number): number {
  return Math.max(0, Math.min(1, 0.35 * sociability * Math.max(0, Math.min(1, 0.5 + trust)) * topicRelevance));
}

/** Evidence strength = .25·max(trust,0)·speakerConfidence; zero trust absorbs nothing. */
export function absorbedEvidenceStrength(trust: number, speakerConfidence: number): number {
  return 0.25 * Math.max(0, trust) * speakerConfidence;
}

/**
 * One structured transmission opportunity per interaction, chosen before
 * prose: model turn count (3 vs 6) and run language never multiply it.
 */
export function transmissionOpportunities(interaction: { venue: 'church' | 'tavern'; turns: number }): { venue: 'church' | 'tavern'; count: number } {
  void interaction.turns;
  return { venue: interaction.venue, count: 1 };
}

/** Chronicle propagation: verdicts enter the chronicle as structured facts. */
export function chronicleEntryFor(result: { id: string; verdict: Verdict; partial: boolean }): { kind: 'hypothesisTest'; resultId: string; verdict: Verdict; partial: boolean } {
  return { kind: 'hypothesisTest', resultId: result.id, verdict: result.verdict, partial: result.partial };
}

// --- Operator truth cache: latency never changes core (21 §21.8, 13 §13.6) ---

/**
 * Operator-side cache of computed ground truths. The core simulation never
 * reads it: verdicts come from observed cases, agent status only from
 * personal experience. Cache latency (async population) is invisible to core.
 */
export class TruthCache {
  private entries = new Map<string, 'true' | 'false' | 'unknown'>();
  private pending = new Set<string>();

  markPending(claimId: string): void {
    this.pending.add(claimId);
  }

  settle(claimId: string, truth: 'true' | 'false' | 'unknown'): void {
    this.pending.delete(claimId);
    this.entries.set(claimId, truth);
  }

  get(claimId: string): 'true' | 'false' | 'unknown' | null {
    return this.entries.get(claimId) ?? null;
  }

  isPending(claimId: string): boolean {
    return this.pending.has(claimId);
  }
}
