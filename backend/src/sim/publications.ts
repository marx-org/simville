import { createHash } from 'node:crypto';
import '../../../shared/contracts/index.ts';
import { canonicalJson } from '../../../shared/src/determinism/hash.ts';
import { TICKS_PER_YEAR } from './clock.ts';

/**
 * 05 §5.5, 10 §10.2–10.4, 07 §7.14, 18 §18.4: template-first structured
 * digests, chronicle hash chain, weekly newspaper, conversation history and
 * display-only portfolio prose. Narrative documents are display-only: they
 * never enter decision context or state_hash, and facts never change.
 */

export type Locale = 'en' | 'pl';

// --- Chronicle: structured facts + running hash chain (prose excluded) ---

export type ChronicleKind = 'arrival' | 'note' | 'birth' | 'death' | 'marriage' | 'vote'
  | 'oracle' | 'discovery' | 'disaster' | 'festival' | 'dispute';

export type ChronicleFact = {
  id: string;
  frameTick: number;
  year: number;
  dayOfYear: number;
  kind: ChronicleKind;
  agentIds: string[];
  data: Record<string, unknown>;
};

export type ChronicleChainEntry = { fact: ChronicleFact; prevHash: string | null; hash: string };

function factHash(fact: ChronicleFact, prevHash: string | null): string {
  // The running hash covers structured facts only — display prose never enters it.
  return createHash('sha256').update(canonicalJson({ fact, prevHash }), 'utf8').digest('hex');
}

export function verifyChain(entries: ChronicleChainEntry[]): boolean {
  let prev: string | null = null;
  for (const entry of entries) {
    if (entry.prevHash !== prev) return false;
    if (factHash(entry.fact, prev) !== entry.hash) return false;
    prev = entry.hash;
  }
  return true;
}

export class ChronicleChain {
  private entries: ChronicleChainEntry[] = [];

  append(fact: ChronicleFact): ChronicleChainEntry {
    const prevHash = this.entries.length > 0 ? this.entries[this.entries.length - 1]!.hash : null;
    const entry: ChronicleChainEntry = { fact, prevHash, hash: factHash(fact, prevHash) };
    this.entries.push(entry);
    return entry;
  }

  entriesView(): ChronicleChainEntry[] { return [...this.entries]; }
  verify(): boolean { return verifyChain(this.entries); }
}

// --- Weekly newspaper / monthly report (05 §5.5) ---

export const WEEKLY_PERIOD_TICKS = 7 * 24;  // every 7 sim days
export const MONTHLY_PERIOD_TICKS = 30 * 24; // every 30 sim days

export type DigestFacts = {
  frameTick: number;
  year: number;
  dayOfYear: number;
  population: number;
  villageMatters: { noteKey: string }[];
  market: { grainPricePfennig: number; breadPricePfennig: number } | null;
  rumors: { topicKey: string }[];
  obituaries: { name: string; dayOfYear: number }[];
  oracleWeather: { season: string; kind: string } | null;
};

export type NewspaperSection = { key: string; title: string; body: string };

export type NewspaperIssueView = {
  id: string;
  frameTick: number;
  type: 'weekly' | 'monthly';
  locale: Locale;
  headline: string;
  sections: NewspaperSection[];
  generated: boolean; // false = template, true = model-improved display prose
  digest: DigestFacts; // structured digest is always retained; facts never change
};

const SECTION_ORDER = ['village_matters', 'market', 'rumor_mill', 'obituaries', 'oracle_weather'] as const;

const TEMPLATES: Record<Locale, {
  weeklyHeadline: (y: number, d: number) => string;
  monthlyHeadline: (y: number, d: number) => string;
  titles: Record<(typeof SECTION_ORDER)[number], string>;
  villageMatters: (n: number) => string;
  market: (grain: number, bread: number) => string;
  rumorMill: (n: number) => string;
  obituaries: (names: string) => string;
  oracleWeather: (kind: string, season: string) => string;
}> = {
  en: {
    weeklyHeadline: (y, d) => `TheCity Weekly — Year ${y}, Day ${d}`,
    monthlyHeadline: (y, d) => `TheCity Monthly — Year ${y}, Day ${d}`,
    titles: {
      village_matters: 'Village Matters', market: 'Market', rumor_mill: 'Rumor Mill',
      obituaries: 'Obituaries', oracle_weather: 'Oracle & Weather',
    },
    villageMatters: (n) => `${n} notes from the council and the church.`,
    market: (grain, bread) => `Grain ${grain} pfennig, bread ${bread} pfennig.`,
    rumorMill: (n) => `${n} rumors circulate among the residents.`,
    obituaries: (names) => `Remember ${names}.`,
    oracleWeather: (kind, season) => `${kind} over the village in ${season}.`,
  },
  pl: {
    weeklyHeadline: (y, d) => `TheCity Tygodnik — Rok ${y}, Dzień ${d}`,
    monthlyHeadline: (y, d) => `TheCity Miesięcznik — Rok ${y}, Dzień ${d}`,
    titles: {
      village_matters: 'Sprawy wsi', market: 'Targ', rumor_mill: 'Młyn plotek',
      obituaries: 'Nekrologia', oracle_weather: 'Wróżba i Pogoda',
    },
    villageMatters: (n) => `${n} notatek z rady i z kościoła.`,
    market: (grain, bread) => `Zboże ${grain} fenigów, chleb ${bread} fenigów.`,
    rumorMill: (n) => `Krąży ${n} plotek wśród mieszkańców.`,
    obituaries: (names) => `Pamiętajmy: ${names}.`,
    oracleWeather: (kind, season) => `${kind} nad wsią, ${season}.`,
  },
};

/** Template-first issue: required headline, only populated sections, run language. */
export function renderIssueTemplate(
  type: 'weekly' | 'monthly',
  facts: DigestFacts,
  locale: Locale,
): NewspaperIssueView {
  const t = TEMPLATES[locale];
  if (!t) throw new Error(`LOCALE_UNKNOWN: ${String(locale)}`);
  const sections: NewspaperSection[] = [];
  for (const key of SECTION_ORDER) {
    if (key === 'village_matters' && facts.villageMatters.length > 0) {
      sections.push({ key, title: t.titles[key], body: t.villageMatters(facts.villageMatters.length) });
    } else if (key === 'market' && facts.market) {
      sections.push({ key, title: t.titles[key], body: t.market(facts.market.grainPricePfennig, facts.market.breadPricePfennig) });
    } else if (key === 'rumor_mill' && facts.rumors.length > 0) {
      sections.push({ key, title: t.titles[key], body: t.rumorMill(facts.rumors.length) });
    } else if (key === 'obituaries' && facts.obituaries.length > 0) {
      const names = facts.obituaries.map((o) => o.name).join(', ');
      sections.push({ key, title: t.titles[key], body: t.obituaries(names) });
    } else if (key === 'oracle_weather' && facts.oracleWeather) {
      sections.push({ key, title: t.titles[key], body: t.oracleWeather(facts.oracleWeather.kind, facts.oracleWeather.season) });
    }
  }
  const headline = type === 'weekly'
    ? t.weeklyHeadline(facts.year, facts.dayOfYear)
    : t.monthlyHeadline(facts.year, facts.dayOfYear);
  return {
    id: `newspaper-${type}-${facts.frameTick}-${locale}`,
    frameTick: facts.frameTick,
    type,
    locale,
    headline,
    sections,
    generated: false,
    digest: facts,
  };
}

/**
 * 07 §7.14: at most one in-flight narrative request per document type.
 * Coalesced/dropped prose never removes an issue — the structured/template
 * issue is always retained.
 */
export class PublicationOffice {
  private issueMap = new Map<string, NewspaperIssueView>();
  private inFlight = new Set<'weekly' | 'monthly'>();

  maybeIssue(type: 'weekly' | 'monthly', facts: DigestFacts, locale: Locale): NewspaperIssueView | null {
    const period = type === 'weekly' ? WEEKLY_PERIOD_TICKS : MONTHLY_PERIOD_TICKS;
    if (facts.frameTick % period !== 0) return null;
    const issue = renderIssueTemplate(type, facts, locale);
    this.issueMap.set(issue.id, issue);
    return issue;
  }

  issue(id: string): NewspaperIssueView | null { return this.issueMap.get(id) ?? null; }
  issues(): NewspaperIssueView[] { return [...this.issueMap.values()]; }

  requestNarrative(issueId: string): { started: boolean; coalesced: boolean } {
    const issue = this.issueMap.get(issueId);
    if (!issue) return { started: false, coalesced: false };
    if (this.inFlight.has(issue.type)) return { started: false, coalesced: true };
    this.inFlight.add(issue.type);
    return { started: true, coalesced: false };
  }

  finishNarrative(issueId: string): void {
    const issue = this.issueMap.get(issueId);
    if (issue) this.inFlight.delete(issue.type);
  }

  /** Model prose applies only while its request is in flight; late answers are dropped. */
  applyNarrative(issueId: string, improvement: { headline?: string; sections?: NewspaperSection[] }): boolean {
    const issue = this.issueMap.get(issueId);
    if (!issue || !this.inFlight.has(issue.type)) return false;
    if (improvement.headline) issue.headline = improvement.headline;
    if (improvement.sections) {
      for (const section of improvement.sections) {
        const existing = issue.sections.find((s) => s.key === section.key);
        if (existing) {
          existing.title = section.title || existing.title;
          existing.body = section.body || existing.body;
        } else {
          issue.sections.push(section);
        }
      }
    }
    issue.generated = true;
    return true;
  }
}

// --- PresentationStore: display-only, never hashed (07 §7.14) ---

export type ChronicleTextView = { title: string; body: string };
export type LocalizedQuoteView = { locale: Locale; text: string; frameTick: number };

export type ConversationTurnView = {
  speakerId: string; quote: string; intent: string; simMinuteOffset: number; shownEmotion: string;
};

export type ConversationViewLike = {
  id: string;
  placeId: string | null;
  participantIds: string[];
  hypothesisId: string | null;
  startFrame: number;
  startStep: number;
  source: 'model' | 'template';
  locale: Locale;
  turns: ConversationTurnView[];
};

const QUOTED_TURN_CAP = 4; // 07 §7.16: ≤4 quoted prior turns enter prose only

export class PresentationStore {
  private chronicleTextMap = new Map<string, Partial<Record<Locale, ChronicleTextView>>>();
  private newspaperList: NewspaperIssueView[] = [];
  private quoteMap = new Map<string, LocalizedQuoteView>();
  private conversationList: ConversationViewLike[] = [];

  setChronicleText(entryId: string, locale: Locale, text: ChronicleTextView): void {
    const perEntry = this.chronicleTextMap.get(entryId) ?? {};
    perEntry[locale] = text;
    this.chronicleTextMap.set(entryId, perEntry);
  }

  chronicleTextFor(entryId: string, locale: string): ChronicleTextView | null {
    if (locale !== 'en' && locale !== 'pl') return null; // no silent cross-language fallback
    return this.chronicleTextMap.get(entryId)?.[locale] ?? null;
  }

  addIssue(issue: NewspaperIssueView): void { this.newspaperList.push(issue); }
  issues(): NewspaperIssueView[] { return [...this.newspaperList]; }

  setQuote(agentId: string, locale: Locale, text: string, frameTick: number): void {
    this.quoteMap.set(agentId, { locale, text, frameTick });
  }

  quoteFor(agentId: string, locale: string): { locale: Locale; text: string } | null {
    const quote = this.quoteMap.get(agentId);
    if (!quote || quote.locale !== locale) return null; // language is immutable per run
    return { locale: quote.locale, text: quote.text };
  }

  appendConversation(view: ConversationViewLike): void { this.conversationList.push(view); }

  conversationsFor(participantIds: string[]): ConversationViewLike[] {
    const wanted = [...participantIds].sort().join('|');
    return this.conversationList
      .filter((c) => [...c.participantIds].sort().join('|') === wanted)
      .sort((a, b) => a.startFrame - b.startFrame);
  }

  /** Quoted prior turns for prose only — capped at 4, newest last. */
  recentTurns(participantIds: string[], limit = QUOTED_TURN_CAP): ConversationTurnView[] {
    const turns = this.conversationsFor(participantIds).flatMap((c) => c.turns);
    const capped = Math.min(limit, QUOTED_TURN_CAP);
    return turns.slice(-capped);
  }
}

// --- Portfolio Now tab (10 §10.2): every field maps to persisted state ---

export type ChipViewLocal = { key: string; params: Record<string, string | number>; text: string };

export type PortfolioNowInput = {
  agent: AgentCore;
  durableTick: number;
  locale: Locale;
  presentation: PresentationStore;
  operator?: boolean; // authenticated operator sees feltEmotion only
  supporters: number;
  opponents: number;
  professionText: string; // caller renders from the catalog with gender agreement
  chipText: (key: string, params?: Record<string, string | number>) => string;
};

export type PortfolioNowView = {
  id: string;
  kind: string;
  presence: string;
  locale: Locale;
  name: string;
  gender: string;
  professionKey: string;
  profession: string;
  ageYears: number | null;
  portraitUrl: string;
  statusDot: string;
  currentQuote: { locale: Locale; text: string } | null;
  currentActivity: string | null;
  shownEmotion: string;
  feltEmotion?: string;
  intentionality: number;
  light: number;
  shadow: number;
  health: number;
  warmth: number;
  coinPfennig: number;
  supporters: number;
  opponents: number;
  achievements: ChipViewLocal[];
  affiliations: ChipViewLocal[];
  items: ChipViewLocal[];
  beliefs: ChipViewLocal[];
  needs: { hunger: number; energy: number; loneliness: number; curiosity: number; boredom: number; conscience: number };
  now: { activityKey: string | null; feelingKey: string; nearby: never[] };
};

/**
 * Pure projection of AgentCore + PresentationStore onto the Now tab.
 * No UI-only fabrication: absent persisted prose yields null/empty, never invented text.
 */
export function buildPortfolioNow(input: PortfolioNowInput): PortfolioNowView {
  const { agent, durableTick, locale, presentation } = input;
  const ageTicks = durableTick - agent.bornTick;
  const ageYears = ageTicks >= 0 ? Math.floor(ageTicks / TICKS_PER_YEAR) : null;
  const currentActivity = agent.action ? agent.action.choice.actionId : null;
  const quote = presentation.quoteFor(agent.id, locale);

  const affiliations: ChipViewLocal[] = agent.familyId
    ? [{ key: 'chip.family', params: { familyId: agent.familyId }, text: input.chipText('chip.family', { familyId: agent.familyId }) }]
    : [];
  const beliefs: ChipViewLocal[] = Object.keys(agent.knowledge).map((hypothesisId) => ({
    key: 'chip.belief',
    params: { hypothesisId },
    text: input.chipText('chip.belief', { hypothesisId }),
  }));

  return {
    id: agent.id,
    kind: agent.kind,
    presence: agent.presence,
    locale,
    name: agent.name,
    gender: agent.gender,
    professionKey: agent.professionKey,
    profession: input.professionText,
    ageYears,
    portraitUrl: `portraits/${agent.portraitSeed}`,
    statusDot: !agent.alive ? 'gray' : (agent.presence === 'resident' ? 'green' : 'amber'),
    currentQuote: quote,
    currentActivity,
    shownEmotion: agent.shownEmotion,
    feltEmotion: input.operator ? agent.feltEmotion : undefined,
    intentionality: agent.intentionality,
    light: agent.light,
    shadow: agent.shadow,
    health: agent.health,
    warmth: agent.warmth,
    coinPfennig: agent.coin,
    supporters: input.supporters,
    opponents: input.opponents,
    achievements: [], // no persisted achievements on this agent → empty, not invented
    affiliations,
    items: [], // items live in the ledger; absent here → empty
    beliefs,
    needs: {
      hunger: agent.needs.hunger, energy: agent.needs.energy, loneliness: agent.needs.loneliness,
      curiosity: agent.needs.curiosity, boredom: agent.needs.boredom, conscience: agent.needs.conscience,
    },
    now: { activityKey: currentActivity, feelingKey: agent.shownEmotion, nearby: [] },
  };
}
