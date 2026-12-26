import type { Chrome } from '../i18n/chrome.ts';

/**
 * 10 §10.2 character portfolio: four tabs (Jetzt/Wesen/Wissen/Leben —
 * Teraz/Istota/Wiedza/Życie), numeric needs paired with colors, Intentionalität,
 * Licht/Schatten, chips, and visitor not-applicable labels. Pure data model;
 * React renders it, the panel owns no simulation logic.
 */

export const PORTFOLIO_TABS = ['now', 'essence', 'knowledge', 'life'] as const;
export type PortfolioTab = (typeof PORTFOLIO_TABS)[number];

/** 10 §10.2 need bar order and 10 §10.6 diamond colors. */
export const NEED_KEYS = ['hunger', 'energy', 'loneliness', 'curiosity', 'boredom', 'conscience'] as const;
export type NeedKey = (typeof NEED_KEYS)[number];

export const NEED_COLORS: Record<NeedKey, string> = {
  hunger: '#e6a13c', // --diamond-hunger
  energy: '#4fb8d6', // --diamond-energy
  loneliness: '#d16ba8', // --diamond-loneliness
  curiosity: '#43b7a8', // --diamond-curiosity
  boredom: '#e2c04a', // --diamond-boredom
  conscience: '#b493d6', // --diamond-conscience
};

export const AXIS_COLORS = {
  intentionality: '#7dc96a', // --accent-green
  light: '#d9a84e', // --gold
  shadow: '#c44a3d', // --accent-red
} as const;

export type HypothesisView = {
  id: string;
  text: string;
  confidence: number;
  status: string;
  taughtBy: string | null;
  testsObserved: number;
  knownBy: number;
};

export type AgentPortfolioInput = {
  id: string;
  name: string;
  profession: string | null;
  ageYears: number | null; // supernatural visitors: age=null (06 §6.9)
  kind: 'villager' | 'visitor';
  quote: string;
  activity: string;
  shownMood: string;
  feltMood: string; // operator-only reveal
  intentionality: number;
  light: number;
  shadow: number;
  followers: number;
  opponents: number;
  affiliations: string[];
  items: string[];
  beliefs: string[];
  needs: Record<NeedKey, number> | null; // visitors: body needs not applicable
  temperament: {
    curiosity: number; anxiety: number; sociability: number; stubbornness: number;
    empathy: number; boldness: number; piety: number; temper: number;
  };
  hypotheses: HypothesisView[];
  life: {
    family: string[];
    spouse: string | null;
    children: string[];
    houseId: string | null;
    timeline: string[];
    relationships: { agentId: string; trust: number; affection: number }[];
  };
};

export type PortfolioPanel = {
  header: {
    name: string;
    ageLabel: string | null;
    professionLabel: string | null;
    kind: 'villager' | 'visitor';
  };
  tabs: {
    now: {
      quote: string;
      activityChip: string;
      feelingChip: string;
      feltMood: string | null; // null for viewers: operator-only reveal
      feltMoodRevealed: boolean;
      intentionality: number;
      light: number;
      shadow: number;
      supportersLabel: string;
      chips: string[];
      needs: { key: NeedKey; value: number; color: string }[];
      needsApplicable: { body: boolean; age: boolean; social: boolean };
    };
    essence: {
      temperament: AgentPortfolioInput['temperament'];
      conscienceCurve: number[];
      emotionalHistory: string[];
    };
    knowledge: {
      hypotheses: HypothesisView[]; // never carries truthValue for villagers/viewers
      superstitions: string[];
    };
    life: AgentPortfolioInput['life'];
  };
};

/** 06 §6.9: visitors never eat/need warmth — UI marks body/age needs not applicable. */
export function visitorNeedsApplicable(input: AgentPortfolioInput): { body: boolean; age: boolean } {
  if (input.kind === 'visitor') return { body: false, age: false };
  return { body: true, age: true };
}

export function buildPortfolio(input: AgentPortfolioInput, opts: { operatorMode: boolean; chrome?: Chrome }): PortfolioPanel {
  const chrome = opts.chrome;
  const chip = (key: string, params?: Record<string, string | number>): string =>
    chrome ? chrome.t(key, params) : key;

  const applicable = visitorNeedsApplicable(input);
  const needs = input.needs
    ? NEED_KEYS.map((key) => ({ key, value: input.needs![key], color: NEED_COLORS[key] }))
    : [];

  const chips: string[] = [
    ...input.affiliations.map((name) => chip('chip.follower', { name })),
    ...input.items.map((item) => chip(item === 'amulet' ? 'chip.amulet' : 'chip.luckyCharm')),
    ...input.beliefs.map((claim) => chip('chip.belief', { claim })),
  ];

  return {
    header: {
      name: input.name,
      ageLabel: input.ageYears === null ? null : `${input.ageYears}`,
      professionLabel: input.profession,
      kind: input.kind,
    },
    tabs: {
      now: {
        quote: input.quote,
        activityChip: chip(`activity.${input.activity === 'working' ? 'working' : input.activity}`),
        feelingChip: chip(`feeling.${input.shownMood === 'calm' ? 'calm' : input.shownMood}`),
        // Felt vs shown mood is an operator-only reveal (10 §10.2/10.8).
        feltMood: opts.operatorMode ? input.feltMood : null,
        feltMoodRevealed: opts.operatorMode,
        intentionality: input.intentionality,
        light: input.light,
        shadow: input.shadow,
        supportersLabel: chip('portfolio.supporters', { n: input.followers, m: input.opponents }),
        chips,
        needs,
        needsApplicable: { ...applicable, social: true },
      },
      essence: {
        temperament: input.temperament,
        conscienceCurve: [],
        emotionalHistory: [],
      },
      knowledge: {
        // Viewer portfolios never carry truthValue (10 §10.8: operator-only).
        hypotheses: input.hypotheses.map((h) => ({ ...h })),
        superstitions: [],
      },
      life: input.life,
    },
  };
}
