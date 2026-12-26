import { describe, expect, test } from 'bun:test';
import { canonicalJson } from '../../shared/src/determinism/hash.ts';
import {
  FACT_VOCABULARY, loadStarterLaws, STARTER_LAW_COUNT, lawRevision, canonicalLawJson,
  evaluateTruth, observationMatches, canonicalClaimId, formHypothesis, registerNoticing,
  transitionStatus, hasValidProvenance, assertPromptClean,
  type Observation, type FactCondition, type LawEffect, type Hypothesis, type Law,
} from '../src/sim/hidden-laws.ts';

const cond = (...terms: [string, string | number][]): FactCondition => ({
  all: terms.map(([k, v]) => ({ k, v })),
});

const obs = (agentId: string, when: FactCondition, outcome?: { k: string; v?: string }): Observation => ({
  agentId, tick: 0, when, outcome,
});

/** 30 matching + 30 nonmatching observations; `hitsInMatching` of the matching ones carry the outcome. */
const evidence = (
  when: FactCondition,
  effect: LawEffect,
  hitsInMatching: number,
  hitsInNonMatching = 0,
): Observation[] => {
  const out: Observation[] = [];
  for (let i = 0; i < 30; i++) {
    out.push(obs('w', when, i < hitsInMatching ? { ...effect.outcome } : undefined));
  }
  for (let i = 0; i < 30; i++) {
    // Neutral term no law uses → guaranteed nonmatching for every starter law.
    out.push(obs('w', cond(['item', 'baselineNeutral']), i < hitsInNonMatching ? { ...effect.outcome } : undefined));
  }
  return out;
};

describe('T-KNOWLEDGE 25 starter laws (21 §21.3)', () => {
  const laws = loadStarterLaws();

  test('exactly 25 unique starter rows load from hidden_laws.json', () => {
    expect(laws).toHaveLength(STARTER_LAW_COUNT);
    expect(new Set(laws.map((l) => l.id)).size).toBe(25);
    for (const law of laws) {
      expect(law.when.all.length).toBeGreaterThan(0);
      expect(typeof law.effect.deltaP).toBe('number');
      expect(typeof law.effect.outcome.k).toBe('string');
    }
  });

  test('every starter law evaluates analytically in its own direction', () => {
    for (const law of laws) {
      const lowers = law.effect.deltaP < 0;
      // True: matching rate moves with the law direction (lowers → fewer hits
      // in matching, more in baseline; raises → the opposite).
      const supporting = evidence(law.when, law.effect, lowers ? 0 : 30, lowers ? 30 : 0);
      expect(evaluateTruth(law, supporting)).toBe('true');

      // Opposite movement → false; signs never conflate raises and lowers.
      const refuting = evidence(law.when, law.effect, lowers ? 30 : 0, lowers ? 0 : 30);
      expect(evaluateTruth(law, refuting)).toBe('false');
    }
  });

  test('scarce evidence returns unknown, not a coin flip', () => {
    const law = laws[0]!;
    const sparse = evidence(law.when, law.effect, 10, 0).slice(0, 15); // < 20 matching
    expect(evaluateTruth(law, sparse)).toBe('unknown');
    expect(evaluateTruth(law, [])).toBe('unknown');
  });

  test('near-threshold random claims return unknown', () => {
    const law = laws[0]!;
    // 22/30 matching vs 20/30 baseline: relative delta ~0.1 → below threshold.
    const near = evidence(law.when, law.effect, 22, 20);
    expect(evaluateTruth(law, near)).toBe('unknown');
  });

  test('negative control: a claim matching no observations stays unknown', () => {
    const claim = { when: cond(['item', 'nonexistentWidget']), effect: { outcome: { k: 'recovered' }, deltaP: 0.5 } };
    const unrelated = evidence(cond(['item', 'bread']), { outcome: { k: 'recovered' }, deltaP: 0.5 }, 30, 0);
    expect(evaluateTruth(claim, unrelated)).toBe('unknown');
  });

  test('law revisions are versioned and content-hashed', () => {
    const r1 = lawRevision(laws, 1);
    const r2 = lawRevision(loadStarterLaws(), 1);
    expect(r1.contentHash).toBe(r2.contentHash); // stable across loads
    expect(r1.lawCount).toBe(25);

    const mutated: Law[] = laws.map((l, i) => (i === 0 ? { ...l, effect: { ...l.effect, deltaP: l.effect.deltaP + 0.01 } } : l));
    expect(lawRevision(mutated, 2).contentHash).not.toBe(r1.contentHash);
    expect(lawRevision(mutated, 2).version).toBe(2);
    // Canonical form is order-insensitive.
    expect(canonicalLawJson([...laws].reverse())).toBe(canonicalLawJson(laws));
  });
});

describe('T-KNOWLEDGE canonical claims and dedup (21 §21.4)', () => {
  test('canonical signature is term-order insensitive; different effects differ', () => {
    const a = canonicalClaimId(cond(['item', 'herb'], ['season', 'winter']), { outcome: { k: 'recovered' }, deltaP: 0.5 });
    const b = canonicalClaimId(cond(['season', 'winter'], ['item', 'herb']), { outcome: { k: 'recovered' }, deltaP: 0.5 });
    const c = canonicalClaimId(cond(['item', 'herb'], ['season', 'winter']), { outcome: { k: 'recovered' }, deltaP: 0.6 });
    expect(a).toBe(b); // duplicate noticing of the same claim → same canonical ID
    expect(a).not.toBe(c);
    expect(a).toMatch(/^claim-[0-9a-f]{16}$/);
  });

  test('formHypothesis is deterministic per agent and separated by knowledge:<agentId> substream', () => {
    const buffer = [
      obs('a001', cond(['item', 'herb'], ['rainedWithinHours', 4]), { k: 'recovered', v: 'fever' }),
      obs('a001', cond(['item', 'ash'], ['season', 'winter']), { k: 'wolfAttack' }),
    ];
    const h1 = formHypothesis('a001', buffer);
    const h2 = formHypothesis('a001', buffer);
    expect(h1).not.toBeNull();
    expect(h1!.id).toBe(h2!.id); // same substream → same claim
    expect(h1!.when.all.length).toBeGreaterThanOrEqual(1);
    expect(h1!.when.all.length).toBeLessThanOrEqual(2);
    expect((FACT_VOCABULARY as readonly string[]).includes(h1!.effect.outcome.k)).toBe(true);

    // Different agent → different substream → independent draw (not required to differ, but must be valid).
    const h3 = formHypothesis('a002', buffer);
    expect(h3).not.toBeNull();
    expect(h3!.id).toMatch(/^claim-/);

    // Empty witness buffer → no hypothesis.
    expect(formHypothesis('a001', [])).toBeNull();
  });

  test('duplicate noticing reuses the canonical claim; truth starts null', () => {
    const store = new Map<string, Hypothesis>();
    const formed = formHypothesis('a001', [obs('a001', cond(['item', 'herb']), { k: 'recovered', v: 'fever' })])!;
    const first = registerNoticing(store, 'a001', formed);
    const second = registerNoticing(store, 'a001', formed); // same claim noticed again
    expect(second).toBe(first); // same object, no new minting
    expect(store.size).toBe(1);
    expect(first.truthValue).toBeNull(); // truth is never authored at noticing time
    expect(first.origin).toBe('observation');
  });
});

describe('T-KNOWLEDGE provenance gate (13 §13.2(6))', () => {
  const mk = (origin: Hypothesis['origin']): Hypothesis => ({
    id: 'claim-x', agentId: 'a001', origin,
    when: cond(['item', 'herb']), effect: { outcome: { k: 'recovered' }, deltaP: 0.5 },
    status: 'candidate', truthValue: null,
  });

  test('an agent holds a claim only via origination, telling, testing or tradition', () => {
    expect(hasValidProvenance(mk('observation'), 'origination')).toBe(true);
    expect(hasValidProvenance(mk('told'), 'told')).toBe(true);
    expect(hasValidProvenance(mk('tested'), 'tested')).toBe(true);
    expect(hasValidProvenance(mk('tradition'), 'tradition')).toBe(true);
    // Crossed provenance is invalid.
    expect(hasValidProvenance(mk('observation'), 'told')).toBe(false);
    expect(hasValidProvenance(mk('tradition'), 'origination')).toBe(false);
    expect(hasValidProvenance(mk('told'), 'tested')).toBe(false);
  });

  test('status transitions: holder only; tradition claims may be tested by others', () => {
    const own = mk('observation');
    const belief = transitionStatus(own, 'true', 'a001');
    expect(belief.status).toBe('belief');
    expect(belief.truthValue).toBe('true');
    const superstition = transitionStatus(own, 'false', 'a001');
    expect(superstition.status).toBe('superstition');
    const inconclusive = transitionStatus(own, 'unknown', 'a001');
    expect(inconclusive.status).toBe('tested');

    // A stranger may not transition someone else's origination claim.
    expect(() => transitionStatus(own, 'true', 'a999')).toThrow();
    // Tradition claims belong to the village: any tester may record the verdict.
    const trad = mk('tradition');
    expect(transitionStatus(trad, 'true', 'a999').status).toBe('belief');
  });
});

describe('T-KNOWLEDGE secrecy scan (21 §21.8)', () => {
  const laws = loadStarterLaws();

  test('clean prompts pass; law ids, law table and truth_value fields throw', () => {
    const clean = 'The miller says the herb gathered after rain seems to help fever.';
    expect(() => assertPromptClean(clean, laws, [])).not.toThrow();

    expect(() => assertPromptClean(`about ${laws[0]!.id}`, laws, [])).toThrow(/law id/);
    expect(() => assertPromptClean('see hidden_laws.json', laws, [])).toThrow(/hidden_laws/);
    expect(() => assertPromptClean('field truth_value here', laws, [])).toThrow(/truth_value/);
    expect(() => assertPromptClean('field truthValue here', laws, [])).toThrow(/truth_value/);

    const h: Hypothesis = {
      id: 'claim-x', agentId: 'a001', origin: 'observation',
      when: cond(['item', 'herb']), effect: { outcome: { k: 'recovered' }, deltaP: 0.5 },
      status: 'candidate', truthValue: 'true',
    };
    // Serialized claim structure must not leak into prompts either.
    const serialized = canonicalJson({ when: h.when, effect: h.effect });
    expect(() => assertPromptClean(`leak ${serialized}`, laws, [h])).toThrow(/claim structure/);
  });

  test('observation matching requires every term to hold', () => {
    const when = cond(['item', 'herb'], ['season', 'winter']);
    expect(observationMatches(obs('a', cond(['item', 'herb'], ['season', 'winter'])), when)).toBe(true);
    expect(observationMatches(obs('a', cond(['item', 'herb'])), when)).toBe(false); // missing term
    expect(observationMatches(obs('a', cond(['item', 'ash'], ['season', 'winter'])), when)).toBe(false); // wrong value
  });
});
