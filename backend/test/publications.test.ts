import { describe, expect, test } from 'bun:test';
import {
  ChronicleChain, verifyChain, PublicationOffice, PresentationStore, buildPortfolioNow,
  type ChronicleFact, type DigestFacts, type NewspaperSection,
} from '../src/sim/publications.ts';
import { createGenesis } from '../../shared/src/genesis.ts';
import { coreStateHash } from '../../shared/src/determinism/hash.ts';
import { buildDecisionContext } from '../src/sim/decision-pipeline.ts';

const facts: DigestFacts = {
  frameTick: 168, year: 1, dayOfYear: 7, population: 140,
  villageMatters: [{ noteKey: 'council-motion' }],
  market: { grainPricePfennig: 5, breadPricePfennig: 16 },
  rumors: [{ topicKey: 'grain-shortage' }],
  obituaries: [],
  oracleWeather: null,
};

const fact: ChronicleFact = {
  id: 'c1', frameTick: 168, year: 1, dayOfYear: 7, kind: 'arrival',
  agentIds: ['a001'], data: { name: 'Cäcilia Wolf', profession: 'night watchwoman' },
};

describe('T-PROSE publications: weekly newspaper (05 §5.5, 10 §10.4)', () => {
  test('weekly every 7 sim days, monthly every 30; nothing off-boundary', () => {
    const office = new PublicationOffice();
    expect(office.maybeIssue('weekly', { ...facts, frameTick: 100 }, 'en')).toBeNull();
    expect(office.maybeIssue('weekly', { ...facts, frameTick: 168 }, 'en')).not.toBeNull(); // day 7
    expect(office.maybeIssue('weekly', { ...facts, frameTick: 336 }, 'en')).not.toBeNull(); // day 14
    expect(office.maybeIssue('monthly', { ...facts, frameTick: 168 }, 'en')).toBeNull();
    expect(office.maybeIssue('monthly', { ...facts, frameTick: 720 }, 'en')).not.toBeNull(); // day 30
  });

  test('EN/PL issues carry the same populated section keys; headline required; empty sections omitted', () => {
    const en = new PublicationOffice().maybeIssue('weekly', facts, 'en')!;
    const pl = new PublicationOffice().maybeIssue('weekly', facts, 'pl')!;
    const keys = ['village_matters', 'market', 'rumor_mill']; // obituaries/oracle empty → omitted
    expect(en.sections.map((s: NewspaperSection) => s.key)).toEqual(keys);
    expect(pl.sections.map((s: NewspaperSection) => s.key)).toEqual(keys);
    expect(en.headline.length).toBeGreaterThan(0);
    expect(pl.headline.length).toBeGreaterThan(0);
    expect(pl.headline).not.toBe(en.headline);
    expect(JSON.stringify(pl)).toMatch(/[ąćęłńóśźż]/); // Polish run language
    expect(en.generated).toBe(false); // template-first
    for (const s of [...en.sections, ...pl.sections]) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.body.length).toBeGreaterThan(0);
    }
  });

  test('digest numbers appear in section bodies (grounded facts)', () => {
    const issue = new PublicationOffice().maybeIssue('weekly', facts, 'en')!;
    const market = issue.sections.find((s) => s.key === 'market')!;
    expect(market.body).toContain('5');
    expect(market.body).toContain('16');
  });

  test('at most one in-flight narrative per document type; coalescing keeps template issues', () => {
    const office = new PublicationOffice();
    const weekly = office.maybeIssue('weekly', facts, 'en')!;
    const first = office.requestNarrative(weekly.id);
    expect(first.started).toBe(true);
    expect(first.coalesced).toBe(false);
    const second = office.requestNarrative(weekly.id); // same type in flight
    expect(second.started).toBe(false);
    expect(second.coalesced).toBe(true);
    expect(office.issue(weekly.id)!.generated).toBe(false); // template issue retained

    office.finishNarrative(weekly.id);
    // Late prose after finish is dropped; the issue still exists.
    expect(office.applyNarrative(weekly.id, { headline: 'late' })).toBe(false);
    expect(office.issue(weekly.id)).not.toBeNull();

    // A different document type may be in flight concurrently.
    office.requestNarrative(weekly.id); // weekly in flight again
    const monthly = office.maybeIssue('monthly', { ...facts, frameTick: 720 }, 'en')!;
    const m = office.requestNarrative(monthly.id);
    expect(m.started).toBe(true);
    expect(office.applyNarrative(monthly.id, { headline: 'Improved headline' })).toBe(true);
    expect(office.issue(monthly.id)!.generated).toBe(true);
    expect(office.issue(monthly.id)!.headline).toBe('Improved headline');
  });

  test('dropped/late issues still exist as structured template issues', () => {
    const office = new PublicationOffice();
    const a = office.maybeIssue('weekly', facts, 'en')!;
    office.requestNarrative(a.id);
    const b = office.maybeIssue('weekly', { ...facts, frameTick: 336 }, 'en')!;
    const dropped = office.requestNarrative(b.id);
    expect(dropped.coalesced).toBe(true);
    expect(office.issue(b.id)!.sections.length).toBeGreaterThan(0); // structured digest retained
    expect(office.issues()).toHaveLength(2);
  });
});

describe('T-PROSE chronicle hash chain (05 §5.5, 10 §10.3)', () => {
  test('facts chain via running hash; prose text never enters the hash', () => {
    const chainA = new ChronicleChain();
    const chainB = new ChronicleChain();
    const entryA = chainA.append(fact);
    const entryB = chainB.append(fact);
    expect(entryA.hash).toBe(entryB.hash); // identical facts → identical hash, prose irrelevant
    expect(entryA.prevHash).toBeNull();

    const second = chainA.append({ ...fact, id: 'c2', kind: 'note', data: {} });
    expect(second.prevHash).toBe(entryA.hash); // running chain
    expect(chainA.verify()).toBe(true);
    expect(verifyChain(chainA.entriesView())).toBe(true);
  });

  test('tampering with a fact or breaking the chain fails verification', () => {
    const chain = new ChronicleChain();
    chain.append(fact);
    chain.append({ ...fact, id: 'c2', kind: 'note', data: {} });
    const entries = chain.entriesView();
    const tampered = entries.map((e, i) => (i === 0 ? { ...e, fact: { ...e.fact, data: { name: 'Someone Else' } } } : e));
    expect(verifyChain(tampered)).toBe(false);
    expect(verifyChain([entries[1]!, entries[0]!])).toBe(false); // order swap breaks prevHash
  });

  test('chronicle display prose lives in PresentationStore, separate from facts', () => {
    const chain = new ChronicleChain();
    const entry = chain.append(fact);
    const store = new PresentationStore();
    store.setChronicleText(entry.fact.id, 'pl', { title: 'Przybycie', body: 'Przybył cudzoziemiec do wsi.' });
    store.setChronicleText(entry.fact.id, 'en', { title: 'Arrival', body: 'A stranger came to the village.' });
    expect(store.chronicleTextFor(entry.fact.id, 'pl')!.title).toBe('Przybycie');
    expect(store.chronicleTextFor(entry.fact.id, 'de')).toBeNull(); // no silent cross-language fallback
    expect(chain.verify()).toBe(true); // prose did not touch the chain
  });
});

describe('T-PROSE display-only isolation (07 §7.14, 05 §5.5)', () => {
  test('publications never enter state_hash or the decision context', () => {
    const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;
    const hashBefore = coreStateHash(core);

    const office = new PublicationOffice();
    const store = new PresentationStore();
    const chain = new ChronicleChain();
    const issue = office.maybeIssue('weekly', facts, 'en')!;
    chain.append(fact);
    store.addIssue(issue);
    store.setQuote('a001', 'en', 'hält Nachtwache und ruft die Stunden aus', 168);
    store.appendConversation({
      id: 'conv-1', placeId: null, participantIds: ['a001', 'a002'], hypothesisId: null,
      startFrame: 0, startStep: 0, source: 'template', locale: 'en',
      turns: [{ speakerId: 'a001', quote: 'q1', intent: 'inform', simMinuteOffset: 0, shownEmotion: 'calm' }],
    });
    office.requestNarrative(issue.id);
    office.applyNarrative(issue.id, { headline: 'Improved display headline' });
    office.finishNarrative(issue.id);

    expect(coreStateHash(core)).toBe(hashBefore); // narrative docs are display-only

    const agent = core.agents['a001']!;
    const context = buildDecisionContext({
      profile: {
        name: agent.name, ageYears: 30, profession: agent.professionKey,
        traits: { curiosity: 0.5, anxiety: 0.5, sociability: 0.5, stubbornness: 0.5 },
      },
      mood: { felt: agent.feltEmotion, shown: agent.shownEmotion },
      needs: agent.needs,
      question: 'What now?',
    });
    const serialized = JSON.stringify(context);
    expect(serialized).not.toContain(issue.headline);
    expect(serialized).not.toContain('hält Nachtwache');
    expect(serialized).not.toContain('q1');
  });

  test('conversation history is display-only and caps quoted prior turns at 4', () => {
    const store = new PresentationStore();
    for (let i = 0; i < 3; i++) {
      store.appendConversation({
        id: `conv-${i}`, placeId: null, participantIds: ['a001', 'a002'], hypothesisId: null,
        startFrame: i * 10, startStep: 0, source: 'template', locale: 'en',
        turns: [
          { speakerId: 'a001', quote: `q${i}a`, intent: 'inform', simMinuteOffset: 0, shownEmotion: 'calm' },
          { speakerId: 'a002', quote: `q${i}b`, intent: 'inform', simMinuteOffset: 5, shownEmotion: 'calm' },
          { speakerId: 'a001', quote: `q${i}c`, intent: 'inform', simMinuteOffset: 10, shownEmotion: 'calm' },
        ],
      });
    }
    expect(store.conversationsFor(['a001', 'a002'])).toHaveLength(3);
    const quoted = store.recentTurns(['a001', 'a002'], 100);
    expect(quoted).toHaveLength(4); // 07 §7.16: ≤4 quoted prior turns enter prose only
    expect(store.recentTurns(['a001', 'a003'])).toHaveLength(0);
  });
});

describe('T-PROSE portfolio Now tab maps to persisted state (10 §10.2)', () => {
  test('every field derives from AgentCore/PresentationState; nothing fabricated', () => {
    const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;
    const agent = core.agents['a001']!;
    const store = new PresentationStore();
    const durableTick = 8640 * 2 + 100;

    const view = buildPortfolioNow({
      agent, durableTick, locale: 'en', presentation: store,
      supporters: 46, opponents: 11,
      professionText: 'Night watchwoman',
      chipText: (key) => key,
    });

    expect(view.id).toBe(agent.id);
    expect(view.name).toBe(agent.name);
    expect(view.gender).toBe(agent.gender);
    expect(view.professionKey).toBe(agent.professionKey);
    expect(view.profession).toBe('Night watchwoman'); // caller-rendered from catalog
    expect(view.ageYears).toBe(Math.floor((durableTick - agent.bornTick) / 8640));
    expect(view.portraitUrl).toBe(`portraits/${agent.portraitSeed}`);
    expect(view.needs).toEqual(agent.needs);
    expect(view.light).toBe(agent.light);
    expect(view.shadow).toBe(agent.shadow);
    expect(view.intentionality).toBe(agent.intentionality);
    expect(view.health).toBe(agent.health);
    expect(view.warmth).toBe(agent.warmth);
    expect(view.coinPfennig).toBe(agent.coin);
    expect(view.shownEmotion).toBe(agent.shownEmotion);
    expect(view.currentActivity).toBe(agent.action ? agent.action.choice.actionId : null);
    expect(view.supporters).toBe(46);
    expect(view.opponents).toBe(11);
    // Quote: persisted PresentationState only — null when absent, never fabricated.
    expect(view.currentQuote).toBeNull();
    store.setQuote(agent.id, 'en', 'holds the night watch', durableTick);
    const withQuote = buildPortfolioNow({
      agent, durableTick, locale: 'en', presentation: store,
      supporters: 46, opponents: 11, professionText: 'Night watchwoman', chipText: (k) => k,
    });
    expect(withQuote.currentQuote).toEqual({ locale: 'en', text: 'holds the night watch' });
    // Wrong locale → null (no silent fallback, 15 §2).
    const plView = buildPortfolioNow({
      agent, durableTick, locale: 'pl', presentation: store,
      supporters: 46, opponents: 11, professionText: 'Nocny strażnik', chipText: (k) => k,
    });
    expect(plView.currentQuote).toBeNull();
  });

  test('feltEmotion is operator-only', () => {
    const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;
    const agent = core.agents['a001']!;
    const base = {
      agent, durableTick: 100, locale: 'en' as const, presentation: new PresentationStore(),
      supporters: 0, opponents: 0, professionText: 'x', chipText: (k: string) => k,
    };
    const civilian = buildPortfolioNow(base);
    expect(civilian.feltEmotion).toBeUndefined();
    const operator = buildPortfolioNow({ ...base, operator: true });
    expect(operator.feltEmotion).toBe(agent.feltEmotion);
  });

  test('chips map from persisted knowledge/family only', () => {
    const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;
    const agent = core.agents['a001']!;
    const view = buildPortfolioNow({
      agent, durableTick: 100, locale: 'en', presentation: new PresentationStore(),
      supporters: 0, opponents: 0, professionText: 'x',
      chipText: (k, p) => (p && p.familyId !== undefined ? `${k} ${String(p.familyId)}` : k),
    });
    expect(view.items).toEqual([]); // no persisted items on this agent → empty, not invented
    expect(view.affiliations.length).toBe(agent.familyId ? 1 : 0);
    if (agent.familyId) expect(view.affiliations[0]!.text).toContain(agent.familyId);
    expect(view.beliefs.length).toBe(Object.keys(agent.knowledge).length);
  });
});