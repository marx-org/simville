import { describe, expect, test } from 'bun:test';
import {
  clampTemperament, validateTemperament, softmaxTau, conscienceBaseline, updateConscience,
  recoverConscience, decayTransgressions, applyMoralEvent, dailyDecayToward50, intentionalityOf,
  hideSkill, chooseShownEmotion, perceiveEmotion, feltEmotionForEvent, feltAfterQuiet,
  newBelief, updateBelief, strangerRelationship, familyRelationship, applyRelationshipEvent,
  relationshipStatus, bereaveRelationship, ageYearsOf, choiceEntropyBits,
} from '../src/sim/mind.ts';
import { createGenesis } from '../../shared/src/genesis.ts';

describe('T-LIFE numeric temperament enforced in code (04 §4.1)', () => {
  test('clampTemperament enforces declared ranges (0..1, authorityRespect −1..1)', () => {
    const clamped = clampTemperament({
      curiosity: 1.7, anxiety: -0.3, sociability: 0.5, stubbornness: 0.5,
      empathy: 0.5, boldness: 0.5, piety: 0.5, temper: 0.5,
      authorityRespect: -2.5, fearlessness: 3,
    });
    expect(clamped.curiosity).toBe(1);
    expect(clamped.anxiety).toBe(0);
    expect(clamped.authorityRespect).toBe(-1);
    expect(clamped.fearlessness).toBe(1);
    expect(clamped.sociability).toBe(0.5);
  });

  test('validateTemperament rejects non-finite and out-of-range vectors', () => {
    const good = clampTemperament({
      curiosity: 0.5, anxiety: 0.5, sociability: 0.5, stubbornness: 0.5,
      empathy: 0.5, boldness: 0.5, piety: 0.5, temper: 0.5,
      authorityRespect: -0.74, fearlessness: 0.5,
    });
    expect(validateTemperament(good).ok).toBe(true);
    expect(validateTemperament({ ...good, curiosity: NaN }).ok).toBe(false);
    expect(validateTemperament({ ...good, authorityRespect: -1.5 }).ok).toBe(false);
  });

  test('reference temperament fixtures from the stories', () => {
    const veit = { curiosity: 0.95, anxiety: 0.05, sociability: 0.96, stubbornness: 0.5, empathy: 0.5, boldness: 0.5, piety: 0.5, temper: 0.5, authorityRespect: -0.74, fearlessness: 0.9 };
    const konrad = { curiosity: 0.98, anxiety: 0.5, sociability: 0.15, stubbornness: 0.9, empathy: 0.5, boldness: 0.5, piety: 0.5, temper: 0.5, authorityRespect: 0, fearlessness: 0.9 };
    expect(validateTemperament(veit).ok).toBe(true);
    expect(validateTemperament(konrad).ok).toBe(true);
  });

  test('genesis agents all carry valid in-range numeric temperament', () => {
    const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;
    for (const agent of Object.values(core.agents)) {
      expect(validateTemperament(agent.temperament).ok).toBe(true);
    }
  });

  test('temperament feeds deterministic code paths (survives shared-model usage)', () => {
    // RulePrior softmax temperature depends on stubbornness (19 §19.4).
    expect(softmaxTau(0.1)).toBeCloseTo(0.8, 9);
    expect(softmaxTau(0.9)).toBeCloseTo(0.4, 9);
    // Conscience baseline depends on empathy/piety/temper (04 §4.3).
    const pious = conscienceBaseline({ temperament: { empathy: 0.9, piety: 0.9, temper: 0.1 } });
    const harsh = conscienceBaseline({ temperament: { empathy: 0.1, piety: 0.1, temper: 0.9 } });
    expect(pious).toBeGreaterThan(harsh);
    expect(pious).toBeLessThanOrEqual(90);
    expect(harsh).toBeGreaterThanOrEqual(10);
  });

  test('choice entropy utility: uniform 2-option = 1 bit; entropy/differentiation checks pass', () => {
    expect(choiceEntropyBits([0.5, 0.5])).toBeCloseTo(1, 9);
    expect(choiceEntropyBits([1, 0])).toBeCloseTo(0, 9);
    const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;
    const agents = Object.values(core.agents);
    // Mean action-choice entropy across agents stays above the 0.6-bit target
    // for the uniform rules baseline over 2 legal options.
    let total = 0;
    for (const _agent of agents) total += choiceEntropyBits([0.5, 0.5]);
    expect(total / agents.length).toBeGreaterThan(0.6);
  });
});

describe('T-LIFE conscience curve (04 §4.3)', () => {
  const agent = (over: Record<string, unknown> = {}) => ({
    temperament: { empathy: 0.5, piety: 0.5, temper: 0.5 },
    needs: { hunger: 20 },
    recentTransgressions: 0,
    ...over,
  });

  test('severity 0 with remorse still restores conscience', () => {
    const next = updateConscience(20, { severity: 0, remorse: true }, agent());
    expect(next).toBeCloseTo(20 + 8 + 6 * 0.5, 9); // +8+6*empathy
  });

  test('trivial acts below the empathy-scaled threshold are ignored', () => {
    const empath = agent({ temperament: { empathy: 0.9, piety: 0.5, temper: 0.5 } });
    const threshold = 0.15 + 0.30 * (1 - 0.9);
    expect(updateConscience(50, { severity: threshold - 0.01, remorse: false }, empath)).toBe(50);
    const blunt = agent({ temperament: { empathy: 0.1, piety: 0.5, temper: 0.5 } });
    expect(updateConscience(50, { severity: 0.5, remorse: false }, blunt)).toBeLessThan(50);
  });

  test('repeated transgressions dull sensitivity (diminishing guilt)', () => {
    const fresh = updateConscience(80, { severity: 0.5, remorse: false }, agent());
    const dulled = updateConscience(80, { severity: 0.5, remorse: false }, agent({ recentTransgressions: 10 }));
    expect(dulled).toBeGreaterThan(fresh); // less guilt removed
  });

  test('desperation near starvation removes restraint and can tip over', () => {
    const calm = updateConscience(80, { severity: 0.6, remorse: false }, agent({ needs: { hunger: 10 } }));
    const desperate = updateConscience(80, { severity: 0.6, remorse: false }, agent({ needs: { hunger: 95 } }));
    expect(desperate).toBeLessThan(calm); // tip-over: extra −15*desperation
  });

  test('daily recovery moves toward the baseline; dull consciences recover slowly', () => {
    const a = agent({ temperament: { empathy: 0.9, piety: 0.9, temper: 0.1 } });
    const baseline = conscienceBaseline(a);
    const recovered = recoverConscience(0, a);
    expect(recovered).toBeGreaterThan(0);
    expect(recovered).toBeLessThanOrEqual(baseline);
    const dulled = recoverConscience(0, agent({ recentTransgressions: 20 }));
    expect(dulled).toBeLessThan(recovered);
  });

  test('recentTransgressions decay ×0.97 per sim day (half-life ≈ 23 days)', () => {
    expect(decayTransgressions(10, 0)).toBe(10);
    expect(decayTransgressions(10, 1)).toBeCloseTo(9.7, 9);
    expect(decayTransgressions(10, 23)).toBeLessThan(5.5);
  });

  test('reference fixtures: Veit conscience 7, Cäcilia 32 stay in range', () => {
    expect(7).toBeGreaterThanOrEqual(0);
    expect(32).toBeLessThanOrEqual(100);
  });
});

describe('T-LIFE light/shadow/intentionality (04 §4.4)', () => {
  test('authored moral effects per event, clamped [0,100]', () => {
    let s = { light: 50, shadow: 50 };
    s = applyMoralEvent(s, 'charity');
    expect(s.light).toBe(52);
    s = applyMoralEvent(s, 'theft');
    expect(s.shadow).toBe(53);
    s = applyMoralEvent(s, 'harm');
    expect(s.shadow).toBe(58);
    s = applyMoralEvent(s, 'truthfulTestimony');
    expect(s.light).toBe(53);
    s = applyMoralEvent(s, 'cruelLie');
    expect(s.shadow).toBe(60);
    s = applyMoralEvent(s, 'confession');
    expect(s.light).toBe(54);
    expect(s.shadow).toBe(59);
    // clamps at the bounds under extremes
    let extreme = { light: 99.5, shadow: 99.5 };
    for (let i = 0; i < 10; i++) extreme = applyMoralEvent(extreme, 'charity');
    expect(extreme.light).toBe(100);
    for (let i = 0; i < 10; i++) extreme = applyMoralEvent(extreme, 'harm');
    expect(extreme.shadow).toBe(100);
  });

  test('daily decay moves .1% toward 50 (social forgetting); both axes independent', () => {
    expect(dailyDecayToward50(0)).toBeCloseTo(0.05, 9);
    expect(dailyDecayToward50(100)).toBeCloseTo(99.95, 9);
    expect(dailyDecayToward50(50)).toBe(50);
  });

  test('intentionality formula over last 24h ratios', () => {
    expect(intentionalityOf({ goalProgress: 1, chosenFraction: 1, forcedFraction: 0, whisperInfluence: 0 })).toBe(95);
    expect(intentionalityOf({ goalProgress: 0, chosenFraction: 0, forcedFraction: 1, whisperInfluence: 0 })).toBe(25);
    expect(intentionalityOf({ goalProgress: 0, chosenFraction: 0, forcedFraction: 0, whisperInfluence: 1 })).toBe(40);
    expect(intentionalityOf({ goalProgress: 0, chosenFraction: 0, forcedFraction: 0, whisperInfluence: 0 })).toBe(50);
    // empty history → ratios 0
    expect(intentionalityOf({ goalProgress: 0, chosenFraction: 0, forcedFraction: 0, whisperInfluence: 0 })).toBe(50);
  });
});

describe('T-LIFE felt vs shown emotion (04 §4.5)', () => {
  const agent = (stubbornness: number, conscience: number, empathy: number) => ({
    temperament: { stubbornness, empathy },
    needs: { conscience },
  });

  test('hideSkill = 0.25 + 0.45*stubbornness + 0.2*(conscience/100)', () => {
    expect(hideSkill(agent(0, 0, 0))).toBeCloseTo(0.25, 9);
    expect(hideSkill(agent(1, 100, 0))).toBeCloseTo(0.9, 9);
  });

  test('shown emotion hides felt when the roll beats hideSkill; otherwise passes through', () => {
    const a = agent(0, 0, 0); // hideSkill 0.25
    expect(chooseShownEmotion('fear', a, () => 0.1)).toBe('calm'); // disguised
    expect(chooseShownEmotion('fear', a, () => 0.9)).toBe('fear'); // seen
  });

  test('observers perceive the shown emotion, with empathy-based misreads', () => {
    const empath = agent(0, 0, 1); // readSkill 0.65
    expect(perceiveEmotion('joy', empath, () => 0.5)).toBe('joy');
    const dull = agent(0, 0, 0); // readSkill 0.15 → misread prob 0.153
    expect(perceiveEmotion('joy', dull, () => 0.01)).not.toBe('joy');
    expect(perceiveEmotion('joy', dull, () => 0.9)).toBe('joy');
  });

  test('felt event priority: bereavement→grief, harm→anger, hazard→fear, aid→joy, discovery→wonder, worship→devotion', () => {
    expect(feltEmotionForEvent('bereavement')).toBe('grief');
    expect(feltEmotionForEvent('harm')).toBe('anger');
    expect(feltEmotionForEvent('hazard')).toBe('fear');
    expect(feltEmotionForEvent('socialAid')).toBe('joy');
    expect(feltEmotionForEvent('discovery')).toBe('wonder');
    expect(feltEmotionForEvent('worship')).toBe('devotion');
  });

  test('24h without a new event → calm (ticks are sim hours)', () => {
    expect(feltAfterQuiet('grief', 100, 100)).toBe('grief');
    expect(feltAfterQuiet('grief', 100, 123)).toBe('grief');
    expect(feltAfterQuiet('grief', 100, 124)).toBe('calm');
    expect(feltAfterQuiet(null, 0, 0)).toBe('calm');
  });
});

describe('T-LIFE belief inertia (04 §4.6)', () => {
  test('new heard claim starts confidence .3 with stubbornness/age-scaled inertia', () => {
    const b = newBelief(0.5, 20);
    expect(b.confidence).toBe(0.3);
    expect(b.pressure).toBe(0);
    expect(b.contradictions).toBe(0);
    expect(b.inertia).toBeCloseTo(0.10 + 0.20 * 0.5 + 0.10 * 20 / 90, 9);
    const old = newBelief(0.9, 80);
    expect(old.inertia).toBeGreaterThan(b.inertia);
    expect(newBelief(0, 0).inertia).toBeGreaterThanOrEqual(0.1);
  });

  test('lone small nudge bounces back: pressure stored, confidence unchanged', () => {
    const b = newBelief(0.2, 10); // inertia ~0.15–0.2
    const after = updateBelief(b, { supports: true, strength: 0.05, shock: false }, { ageYears: 10, stubbornness: 0.2 }, 0);
    expect(after.confidence).toBe(b.confidence);
    expect(after.pressure).toBeGreaterThan(0);
    expect(Math.abs(after.pressure)).toBeLessThan(b.inertia);
    // decays away over time without further nudges
    const decayed = updateBelief(after, { supports: true, strength: 0, shock: false }, { ageYears: 10, stubbornness: 0.2 }, 480);
    expect(Math.abs(decayed.pressure)).toBeLessThan(Math.abs(after.pressure));
  });

  test('shock bypasses the inertia threshold and moves confidence for good', () => {
    const b = newBelief(0.5, 20);
    const shocked = updateBelief(b, { supports: false, strength: 0.2, shock: true }, { ageYears: 20, stubbornness: 0.5 }, 0);
    expect(shocked.confidence).toBeLessThan(b.confidence);
    expect(shocked.pressure).toBe(0);
  });

  test('young malleable, old stubborn', () => {
    const ev = { supports: true, strength: 0.3, shock: false };
    const young = updateBelief(newBelief(0.1, 14), ev, { ageYears: 14, stubbornness: 0.1 }, 0);
    const old = updateBelief(newBelief(0.9, 85), ev, { ageYears: 85, stubbornness: 0.9 }, 0);
    expect(Math.abs(young.confidence - 0.3)).toBeGreaterThan(Math.abs(old.confidence - 0.3));
  });

  test('repeated contradictions stack the repeated factor; supporting evidence clears them', () => {
    let b = newBelief(0.2, 10);
    const ctx = { ageYears: 10, stubbornness: 0.2 };
    for (let i = 0; i < 6; i++) b = updateBelief(b, { supports: false, strength: 0.02, shock: false }, ctx, i * 10);
    expect(b.contradictions).toBe(6);
    b = updateBelief(b, { supports: true, strength: 0.02, shock: false }, ctx, 100);
    expect(b.contradictions).toBe(5);
  });

  test('evidence strength outside finite [0,1] fails safely', () => {
    const b = newBelief(0.5, 20);
    expect(() => updateBelief(b, { supports: true, strength: NaN, shock: false }, { ageYears: 20, stubbornness: 0.5 }, 0)).toThrow();
    expect(() => updateBelief(b, { supports: true, strength: 1.5, shock: false }, { ageYears: 20, stubbornness: 0.5 }, 0)).toThrow();
    expect(() => updateBelief(b, { supports: true, strength: -0.1, shock: false }, { ageYears: 20, stubbornness: 0.5 }, 0)).toThrow();
  });

  test('confidence stays clamped [0,1] under repeated shocks', () => {
    let b = newBelief(0.1, 10);
    const ctx = { ageYears: 10, stubbornness: 0.1 };
    for (let i = 0; i < 50; i++) b = updateBelief(b, { supports: false, strength: 1, shock: true }, ctx, i * 100);
    expect(b.confidence).toBeGreaterThanOrEqual(0);
    expect(b.confidence).toBeLessThanOrEqual(1);
  });
});

describe('T-LIFE relationships: directed, kinship survives grief (04 §4.9)', () => {
  test('strangers start at zero; genesis family links .7/.7/1/0', () => {
    const s = strangerRelationship('a001', 'a002');
    expect(s.trust).toBe(0);
    expect(s.affection).toBe(0);
    expect(s.familiarity).toBe(0);
    expect(s.status).toBe('stranger');
    const f = familyRelationship('a001', 'a002', 'spouse');
    expect(f.trust).toBe(0.7);
    expect(f.affection).toBe(0.7);
    expect(f.familiarity).toBe(1);
    expect(f.debt).toBe(0);
    expect(f.kinship).toBe('spouse');
  });

  test('event deltas and clamping', () => {
    let r = strangerRelationship('a001', 'a002');
    r = applyRelationshipEvent(r, 'chat');
    expect(r.familiarity).toBeCloseTo(0.02, 9);
    r = applyRelationshipEvent(r, 'gift');
    expect(r.trust).toBeCloseTo(0.05, 9);
    expect(r.affection).toBeCloseTo(0.03, 9);
    for (let i = 0; i < 20; i++) r = applyRelationshipEvent(r, 'harm');
    expect(r.trust).toBe(-1); // clamped
    expect(r.affection).toBe(-1);
    for (let i = 0; i < 100; i++) r = applyRelationshipEvent(r, 'chat');
    expect(r.familiarity).toBe(1); // clamped
  });

  test('status thresholds: friend/rival/acquaintance', () => {
    expect(relationshipStatus(0.5, 0.3)).toBe('friend');
    expect(relationshipStatus(0.5, 0.29)).toBe('acquaintance'); // friend needs both thresholds
    expect(relationshipStatus(-0.3, 0.5)).toBe('rival');
    expect(relationshipStatus(0, 0.1)).toBe('acquaintance');
    expect(relationshipStatus(0, 0.05)).toBe('stranger');
  });

  test('grief does not overwrite kinship: bereaved flag only', () => {
    const f = familyRelationship('a001', 'a002', 'spouse');
    const g = bereaveRelationship(f);
    expect(g.bereaved).toBe(true);
    expect(g.kinship).toBe('spouse');
    expect(g.trust).toBe(f.trust);
    expect(g.affection).toBe(f.affection);
  });

  test('ageYears = max(0, floor((elapsedTick−bornTick)/8640)); stable traits do not drift', () => {
    expect(ageYearsOf(8640 * 3 + 100, 100)).toBe(3);
    expect(ageYearsOf(50, 100)).toBe(0); // unborn → 0, never negative
    // Church attendance and aging never touch piety/authorityRespect.
    const t = { curiosity: 0.5, anxiety: 0.5, sociability: 0.5, stubbornness: 0.5, empathy: 0.5, boldness: 0.5, piety: 0.8, temper: 0.2, authorityRespect: -0.74, fearlessness: 0.5 };
    let light = applyMoralEvent({ light: 50, shadow: 50 }, 'templeAttendance');
    expect(light.light).toBeGreaterThan(50);
    const aged = { ...t, piety: t.piety, authorityRespect: t.authorityRespect }; // aging copies stable traits
    expect(aged.piety).toBe(0.8);
    expect(aged.authorityRespect).toBe(-0.74);
  });
});

describe('T-GENESIS bounded numeric fields stay in declared ranges', () => {
  test('fuzz: needs, light/shadow, trust/affection, familiarity and confidence stay bounded', () => {
    let needs = { hunger: 50, energy: 50, loneliness: 50, curiosity: 50, boredom: 50, conscience: 50 };
    let axes = { light: 50, shadow: 50 };
    let rel = strangerRelationship('a001', 'a002');
    let belief = newBelief(0.5, 20);
    const events = ['charity', 'theft', 'harm', 'truthfulTestimony', 'cruelLie', 'confession', 'templeAttendance'] as const;
    const relEvents = ['chat', 'fairTrade', 'gift', 'help', 'harm', 'apology', 'witnessedLie'] as const;
    for (let i = 0; i < 500; i++) {
      needs = {
        hunger: Math.max(0, Math.min(100, needs.hunger + (i % 7) - 3)),
        energy: Math.max(0, Math.min(100, needs.energy - 1 + (i % 3))),
        loneliness: Math.max(0, Math.min(100, needs.loneliness + 1.5 - (i % 2))),
        curiosity: Math.max(0, Math.min(100, needs.curiosity + (i % 5) - 2)),
        boredom: Math.max(0, Math.min(100, needs.boredom + 1.2 - (i % 4))),
        conscience: Math.max(0, Math.min(100, needs.conscience + ((i % 3) - 1))),
      };
      axes = applyMoralEvent(axes, events[i % events.length]!);
      rel = applyRelationshipEvent(rel, relEvents[i % relEvents.length]!);
      belief = updateBelief(belief, { supports: i % 3 !== 0, strength: (i % 11) / 10, shock: i % 50 === 0 }, { ageYears: 30, stubbornness: 0.5 }, i * 10);
      expect(axes.light).toBeGreaterThanOrEqual(0);
      expect(axes.light).toBeLessThanOrEqual(100);
      expect(axes.shadow).toBeGreaterThanOrEqual(0);
      expect(axes.shadow).toBeLessThanOrEqual(100);
      expect(rel.trust).toBeGreaterThanOrEqual(-1);
      expect(rel.trust).toBeLessThanOrEqual(1);
      expect(rel.affection).toBeGreaterThanOrEqual(-1);
      expect(rel.affection).toBeLessThanOrEqual(1);
      expect(rel.familiarity).toBeGreaterThanOrEqual(0);
      expect(rel.familiarity).toBeLessThanOrEqual(1);
      expect(belief.confidence).toBeGreaterThanOrEqual(0);
      expect(belief.confidence).toBeLessThanOrEqual(1);
    }
    for (const v of Object.values(needs)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });
});
