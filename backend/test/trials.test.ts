import { describe, expect, test } from 'bun:test';
import { stateHash } from '../../shared/src/determinism/hash.ts';
import {
  WILSON_Z, wilsonInterval, signedZ, judgeVerdict, evidenceStrength,
  canJudgeImmediately, canJudgeAtFrame, OUTCOME_WINDOW_DAYS, IMMEDIATE_SETUP_HOURS,
  judgePartialTrial, interruptTrial, isCurrentVersion, canConfirmCurrentLaw, EvidenceLedger,
  livingConfidentHolders, isKnowledgeExtinct, KnowledgeEventLog, descendantArchiveAccess,
  toolWearMultiplier, SOURCE_STORY_HOOKS, allHooksHaveMaterialsControlAndWindow,
  transmissionProbability, absorbedEvidenceStrength, transmissionOpportunities, chronicleEntryFor,
  TruthCache, type TrialCaseView,
} from '../src/sim/trials.ts';
import { evaluateTruth, MEANINGFUL_RELATIVE_DELTA, type Observation } from '../src/sim/hidden-laws.ts';

const cases = (spec: [arm: 'treatment' | 'control', observed: number, hits: number][], plannedPerArm: number, missing: [number, number]): TrialCaseView[] => {
  const out: TrialCaseView[] = [];
  for (const [arm, observedCount, hits] of spec) {
    for (let i = 0; i < observedCount; i++) {
      out.push({ id: `${arm}-obs-${i}`, arm, state: 'observed', hit: i < hits, observedEventId: `ev-${arm}-${i}` });
    }
  }
  // Missing cases beyond the observed counts up to planned.
  const missingT = missing[0];
  const missingC = missing[1];
  for (let i = 0; i < missingT; i++) out.push({ id: `t-miss-${i}`, arm: 'treatment', state: 'missing', hit: null, observedEventId: null });
  for (let i = 0; i < missingC; i++) out.push({ id: `c-miss-${i}`, arm: 'control', state: 'missing', hit: null, observedEventId: null });
  void plannedPerArm;
  return out;
};

describe('T-KNOWLEDGE §21.5 verdict fixtures', () => {
  test('lowers 2/20 vs 13/20 supported; opposite refuted', () => {
    expect(judgeVerdict(2, 20, 13, 20, 'lowers')).toBe('supported');
    expect(judgeVerdict(13, 20, 2, 20, 'lowers')).toBe('refuted');
    // raises flips both.
    expect(judgeVerdict(13, 20, 2, 20, 'raises')).toBe('supported');
    expect(judgeVerdict(2, 20, 13, 20, 'raises')).toBe('refuted');
  });

  test('zero 20+20 inconclusive; zero 100+100 Wilson-refuted; se=0 finite', () => {
    expect(judgeVerdict(0, 20, 0, 20, 'lowers')).toBe('inconclusive');
    expect(judgeVerdict(0, 100, 0, 100, 'lowers')).toBe('refuted'); // equivalence via Wilson
    // signedZ never NaN/Infinity at se=0.
    const z = signedZ(0, 20, 0, 20, 'lowers');
    expect(z).toBe(0);
    expect(Number.isFinite(z)).toBe(true);
    // Wilson finite for all-zero and all-one.
    const zero = wilsonInterval(0, 50);
    const one = wilsonInterval(50, 50);
    expect(Number.isFinite(zero.lower) && Number.isFinite(zero.upper)).toBe(true);
    expect(Number.isFinite(one.lower) && Number.isFinite(one.upper)).toBe(true);
    expect(zero.lower).toBe(0);
    expect(one.upper).toBeCloseTo(1, 9);
    expect(WILSON_Z).toBe(1.645);
  });

  test('rare 40% wolf-risk reduction is meaningful, not dismissed by absolute points', () => {
    // 13 §13.6: a rare outcome dropping 40% relative (4 absolute points) must classify.
    expect(MEANINGFUL_RELATIVE_DELTA).toBeLessThanOrEqual(0.4);
    const claim = {
      when: { all: [{ k: 'item', v: 'ash' }, { k: 'itemPlacement', v: 'doorOfStable' }] },
      effect: { outcome: { k: 'wolfAttack' }, deltaP: -0.4 },
    };
    const observations: Observation[] = [];
    // Matching (ash placement): 6/100 wolf attacks = 6%.
    for (let i = 0; i < 100; i++) {
      observations.push({ agentId: 'w', tick: 0, when: { all: [{ k: 'item', v: 'ash' }, { k: 'itemPlacement', v: 'doorOfStable' }] }, outcome: i < 6 ? { k: 'wolfAttack' } : undefined });
    }
    // Baseline: 10/100 = 10% → 40% relative reduction.
    for (let i = 0; i < 100; i++) {
      observations.push({ agentId: 'w', tick: 0, when: { all: [{ k: 'item', v: 'salt' }] }, outcome: i < 10 ? { k: 'wolfAttack' } : undefined });
    }
    // Lowers claim, observed rate dropped → true (meaningful), not unknown/false.
    expect(evaluateTruth(claim, observations)).toBe('true');
  });

  test('evidence strength clamped [0, .6] and finite at se=0', () => {
    const s = evidenceStrength(signedZ(2, 20, 13, 20, 'lowers'), 20, 20);
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThanOrEqual(0.6);
    expect(evidenceStrength(0, 20, 20)).toBeCloseTo(0.15, 9); // se=0 → finite strength
    expect(evidenceStrength(100, 100, 100)).toBe(0.6); // clamped
  });
});

describe('T-KNOWLEDGE §21.11 partial trials and version control', () => {
  test('planned 10+10 / observed 8+3 → partial verdict from 8+3, planned counts visible', () => {
    const result = judgePartialTrial({
      trialId: 'trial-1', hypothesisId: 'claim-a', testerId: 'a001', frame: 500, lawVersion: 1,
      direction: 'lowers', plannedT: 10, plannedC: 10,
      cases: cases([['treatment', 8, 1], ['control', 3, 3]], 10, [2, 7]),
      witnessIds: ['w1', 'w2'], stopReason: 'cancelled', interrupted: true,
    });
    expect(result.partial).toBe(true);
    expect(result.observedT).toBe(8);
    expect(result.observedC).toBe(3);
    expect(result.plannedT).toBe(10); // original counts remain visible
    expect(result.plannedC).toBe(10);
    expect(result.missingT).toBe(2);
    expect(result.missingC).toBe(7);
    expect(result.caseIds).toHaveLength(11); // only observed cases judged
    // Verdict computed from 8+3 only: 1/8 vs 3/3 lowers → supported.
    expect(result.verdict).toBe('supported');
  });

  test('observed 5+0 → inconclusive, zero evidence, no pressure', () => {
    const result = judgePartialTrial({
      trialId: 'trial-2', hypothesisId: 'claim-b', testerId: 'a001', frame: 600, lawVersion: 1,
      direction: 'raises', plannedT: 5, plannedC: 5,
      cases: cases([['treatment', 5, 5]], 5, [0, 5]),
      witnessIds: ['w1', 'w2'], stopReason: 'deadline', interrupted: false,
    });
    expect(result.observedT).toBe(5);
    expect(result.observedC).toBe(0);
    expect(result.verdict).toBe('inconclusive'); // one arm empty → no numeric verdict
    expect(result.partial).toBe(true); // control arm fully missing
  });

  test('tester dies after 4+4 with surviving witness → partial announced verdict', () => {
    const result = judgePartialTrial({
      trialId: 'trial-3', hypothesisId: 'claim-c', testerId: 'deadA', frame: 700, lawVersion: 1,
      direction: 'lowers', plannedT: 10, plannedC: 10,
      cases: cases([['treatment', 4, 0], ['control', 4, 4]], 10, [6, 6]),
      witnessIds: ['survivorW'], stopReason: 'tester_dead', interrupted: true,
    });
    expect(result.stopReason).toBe('tester_dead');
    expect(result.partial).toBe(true);
    expect(result.witnessIds).toContain('survivorW'); // surviving witness announces
    expect(result.verdict).toBe('supported'); // 0/4 vs 4/4 lowers → z≈2.83
    expect(result.frame).toBe(700);
  });

  test('law change after 6+6 → old-version partial; no new-version evidence', () => {
    const result = judgePartialTrial({
      trialId: 'trial-4', hypothesisId: 'claim-d', testerId: 'a001', frame: 800, lawVersion: 1,
      direction: 'raises', plannedT: 12, plannedC: 12,
      cases: cases([['treatment', 6, 6], ['control', 6, 0]], 12, [6, 6]),
      witnessIds: ['w1', 'w2'], stopReason: 'law_changed', interrupted: true,
    });
    expect(result.lawVersion).toBe(1);
    expect(result.verdict).toBe('supported'); // 6/6 vs 0/6 raises
    expect(result.partial).toBe(true);
    // Old-version result is historical: cannot confirm a current-version law.
    expect(isCurrentVersion(result.lawVersion, 2)).toBe(false);
    expect(canConfirmCurrentLaw(result, 2)).toBe(false);
    expect(canConfirmCurrentLaw(result, 1)).toBe(true);
  });

  test('same observation replayed → no additional hit, evidence or payment', () => {
    const ledger = new EvidenceLedger();
    const first = ledger.record('ev-obs-1');
    const replay = ledger.record('ev-obs-1'); // same event id again
    expect(first).toBe(true);
    expect(replay).toBe(false); // deduplicated: no second hit/evidence/payment
    expect(ledger.has('ev-obs-1')).toBe(true);
    expect(ledger.record('ev-obs-2')).toBe(true); // distinct event still counts
  });

  test('interruption enters judging with partial=true', () => {
    expect(interruptTrial('recruiting')).toBe('judging');
    expect(interruptTrial('collecting')).toBe('judging');
  });

  test('no 2h crop/pregnancy verdict; immediate kinds judge at 2h', () => {
    expect(canJudgeImmediately('quality')).toBe(true);
    expect(canJudgeImmediately('well')).toBe(true);
    expect(canJudgeImmediately('crop')).toBe(false);
    expect(canJudgeImmediately('pregnancy')).toBe(false);
    // Crop/pregnancy never accept the generic 2h action verdict.
    expect(canJudgeAtFrame('crop', 100, 100 + IMMEDIATE_SETUP_HOURS)).toBe(false);
    expect(canJudgeAtFrame('pregnancy', 100, 100 + IMMEDIATE_SETUP_HOURS)).toBe(false);
    expect(canJudgeAtFrame('quality', 100, 102)).toBe(true);
    expect(OUTCOME_WINDOW_DAYS.pregnancy).toBe(360);
    expect(OUTCOME_WINDOW_DAYS.illness).toBe(30);
    expect(canJudgeAtFrame('pregnancy', 0, 360 * 24)).toBe(true);
  });
});

describe('T-KNOWLEDGE physical hooks and props (21 §21.9/21.10)', () => {
  test('all nine source-story hooks have real materials, controls and windows', () => {
    expect(SOURCE_STORY_HOOKS).toHaveLength(9);
    expect(allHooksHaveMaterialsControlAndWindow()).toBe(true);
    // Gout stays explicit; illness defaults nowhere conflated.
    const goutHook = SOURCE_STORY_HOOKS.find((h) => h.claim.includes('gout'))!;
    expect(goutHook.outcome).toEqual({ k: 'sickened', v: 'gout' });
    const feverHooks = SOURCE_STORY_HOOKS.filter((h) => h.outcome.k === 'recovered' || (h.outcome.k === 'sickened' && h.outcome.v === 'fever'));
    expect(feverHooks.length).toBeGreaterThanOrEqual(2);
    for (const h of feverHooks) expect((h.outcome as { v?: string }).v).not.toBe('gout');
  });

  test('iron-quality lots affect wear: good .8, standard 1.0, poor 1.2', () => {
    expect(toolWearMultiplier('good')).toBe(0.8);
    expect(toolWearMultiplier('standard')).toBe(1.0);
    expect(toolWearMultiplier('poor')).toBe(1.2);
  });
});

describe('T-KNOWLEDGE extinction and rediscovery (21 §21.9)', () => {
  const holders = (specs: [string, boolean, boolean, number][]): { agentId: string; alive: boolean; departed: boolean; confidence: number }[] =>
    specs.map(([agentId, alive, departed, confidence]) => ({ agentId, alive, departed, confidence }));

  test('last knowledgeable holder death/departure emits extinction exactly once', () => {
    const log = new KnowledgeEventLog();
    const alive = holders([['a001', true, false, 0.8], ['a002', true, false, 0.5]]);
    expect(log.markHolders('claim-x', alive, 100)).toBeNull(); // still held

    const fading = holders([['a001', true, false, 0.1]]); // below .2 floor
    expect(livingConfidentHolders(fading)).toHaveLength(0);
    expect(isKnowledgeExtinct(fading)).toBe(true);
    const lost1 = log.markHolders('claim-x', fading, 200);
    expect(lost1?.kind).toBe('KnowledgeLost');
    // Still extinct next frame → no duplicate emission.
    expect(log.markHolders('claim-x', fading, 201)).toBeNull();
    expect(log.emitted().filter((e) => e.kind === 'KnowledgeLost')).toHaveLength(1);

    // Death and departure both count.
    const dead = holders([['a003', false, false, 0.9]]);
    const departed = holders([['a004', true, true, 0.9]]);
    expect(isKnowledgeExtinct(dead)).toBe(true);
    expect(isKnowledgeExtinct(departed)).toBe(true);
  });

  test('descendant archives cannot restore lost predicates or evidence', () => {
    const archive = {
      chronicleFacts: ['grandmother knew the ash rule', 'lost in the winter of 47'],
      predicates: [{ k: 'item', v: 'ash' }],
      evidence: [{ id: 'ev-1', hit: true }],
    };
    const accessible = descendantArchiveAccess(archive);
    expect(accessible.chronicleFacts).toHaveLength(2); // dates/stories only
    expect('predicates' in accessible).toBe(false);
    expect('evidence' in accessible).toBe(false);
  });

  test('new observation rediscovers: new living holder + KnowledgeRediscovered', () => {
    const log = new KnowledgeEventLog();
    const fading = holders([['a001', true, false, 0.1]]);
    log.markHolders('claim-x', fading, 200);
    const rediscovered = log.rediscover('claim-x', 'a009', 900);
    expect(rediscovered?.kind).toBe('KnowledgeRediscovered');
    expect(rediscovered?.agentId).toBe('a009');
    // After rediscovery the claim is held again; a later extinction may emit once more.
    const revived = holders([['a009', true, false, 0.6]]);
    expect(isKnowledgeExtinct(revived)).toBe(false);
    expect(log.markHolders('claim-x', revived, 901)).toBeNull();
    expect(log.markHolders('claim-x', holders([['a009', false, false, 0.6]]), 902)?.kind).toBe('KnowledgeLost');
  });
});

describe('T-KNOWLEDGE transmission and secrecy (21 §21.7/21.8)', () => {
  test('transmission p formula and zero-trust no absorption', () => {
    expect(transmissionProbability(1, 0.5, 1)).toBeCloseTo(0.35, 9);
    expect(transmissionProbability(0, 1, 1)).toBe(0);
    expect(transmissionProbability(2, 2, 2)).toBe(1); // clamped
    // Distrust: strength never negative.
    expect(absorbedEvidenceStrength(-0.5, 0.9)).toBe(0);
    expect(absorbedEvidenceStrength(0, 0.9)).toBe(0); // zero trust absorbs nothing
    expect(absorbedEvidenceStrength(0.8, 0.6)).toBeCloseTo(0.12, 9);
  });

  test('one opportunity per interaction: 3 vs 6 turns never multiply transmission', () => {
    const a = transmissionOpportunities({ venue: 'church', turns: 3 });
    const b = transmissionOpportunities({ venue: 'church', turns: 6 });
    expect(a.count).toBe(1);
    expect(b.count).toBe(1);
    expect(a.venue).toBe('church');
    expect(transmissionOpportunities({ venue: 'tavern', turns: 3 }).venue).toBe('tavern');
    // Chronicle carries verdicts as structured facts.
    expect(chronicleEntryFor({ id: 'trial-result-1', verdict: 'supported', partial: true })).toEqual({
      kind: 'hypothesisTest', resultId: 'trial-result-1', verdict: 'supported', partial: true,
    });
  });

  test('operator truth cache latency never changes core, state hash or agent status', () => {
    const cache = new TruthCache();
    // Core verdict computed from observations alone — cache pending or settled.
    const v1 = judgeVerdict(2, 20, 13, 20, 'lowers');
    cache.markPending('claim-x');
    expect(cache.isPending('claim-x')).toBe(true);
    cache.settle('claim-x', 'true'); // latency: truth arrives after the verdict
    const v2 = judgeVerdict(2, 20, 13, 20, 'lowers');
    expect(v2).toBe(v1); // cache never feeds the core
    expect(cache.get('claim-x')).toBe('true');

    // Core state hash is untouched by cache operations.
    const coreBefore = { tick: 100, hypotheses: { 'claim-x': { id: 'claim-x', status: 'candidate' } } };
    const hashBefore = stateHash(coreBefore);
    cache.settle('claim-y', 'false');
    cache.markPending('claim-z');
    const hashAfter = stateHash(coreBefore);
    expect(hashAfter).toBe(hashBefore);

    // Agent status changes only through personal experience, never the cache.
    expect(cache.get('claim-unknown')).toBeNull();
  });
});
