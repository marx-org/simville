import type { Chrome } from '../i18n/chrome.ts';
import { moodWord } from './mood-word.ts';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** 18 §18.2: speed presets; API rejects anything above the cap. */
export const SPEED_OPTIONS = [1, 10, 60, 600] as const;

export type WorldStatus = {
  tick: number;
  step: number;
  speed: number;
  paused: boolean;
  population: number;
  mood: number;
  counters: { queued: number; applied: number; rejected: number };
  season: Season;
  dayOfYear: number;
  year: number;
  effectiveSpeed: number;
};

export type TopBarView = {
  clock: string;
  seasonLabel: string;
  dayYearLabel: string;
  populationLabel: string;
  moodLabel: string;
  countersLabel: string;
  speedOptions: readonly number[];
  currentSpeed: number;
  paused: boolean;
  effectiveSpeedLabel: string;
};

/**
 * 10 §10.1 top bar: pure projection of authoritative world status onto
 * localized chrome. No simulation state lives here (frontend is read-only).
 */
export function buildTopBar(status: WorldStatus, chrome: Chrome): TopBarView {
  const hour = ((status.tick % 24) + 24) % 24;
  const effective = status.paused ? 0 : status.effectiveSpeed; // honest effective speed
  return {
    clock: `${String(hour).padStart(2, '0')}:00`,
    seasonLabel: chrome.t(`time.season.${status.season}`),
    dayYearLabel: chrome.t('calendar.year', { y: status.year, d: status.dayOfYear }),
    populationLabel: `${chrome.t('topbar.population')}: ${status.population}`,
    moodLabel: `${chrome.t('topbar.mood')}: ${moodWord(status.mood)}`,
    countersLabel: `${chrome.t('topbar.counters')}: ${status.counters.queued}/${status.counters.applied}/${status.counters.rejected}`,
    speedOptions: SPEED_OPTIONS,
    currentSpeed: status.speed,
    paused: status.paused,
    effectiveSpeedLabel: chrome.t('speed.effective', { req: status.speed, eff: effective }),
  };
}
