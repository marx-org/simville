import { describe, expect, test } from 'bun:test';
import { buildTopBar, SPEED_OPTIONS, type WorldStatus } from '../src/state/topbar-model.ts';
import { createChrome } from '../src/i18n/chrome.ts';

const status: WorldStatus = {
  tick: 6, step: 0, speed: 10, paused: false,
  population: 140, mood: 62,
  counters: { queued: 3, applied: 2, rejected: 1 },
  season: 'spring', dayOfYear: 1, year: 1,
  effectiveSpeed: 9.8,
};

describe('T-UI top bar model (10 §10.1)', () => {
  test('clock, season/day/year, population, mood, counters from world status', () => {
    const view = buildTopBar(status, createChrome('en'));
    expect(view.clock).toBe('06:00');
    expect(view.seasonLabel).toBe('Spring');
    expect(view.dayYearLabel).toBe('Year 1, Day 1 (of 360)');
    expect(view.populationLabel).toBe('Population: 140');
    expect(view.moodLabel).toContain('Mood');
    // #47: mood renders as a word (prototype parity), 62 → joyful.
    expect(view.moodLabel).toContain('joyful');
    expect(view.countersLabel).toContain('3');
    expect(view.countersLabel).toContain('2');
    expect(view.countersLabel).toContain('1');
  });

  test('speed control offers 1/10/60/600 and honest effective speed', () => {
    const view = buildTopBar(status, createChrome('en'));
    expect(view.speedOptions).toEqual([...SPEED_OPTIONS]);
    expect(view.currentSpeed).toBe(10);
    expect(view.effectiveSpeedLabel).toBe('10× (eff. 9.8×)');
  });

  test('paused → effective speed 0 (honest, never stale)', () => {
    const view = buildTopBar({ ...status, paused: true, effectiveSpeed: 0 }, createChrome('en'));
    expect(view.effectiveSpeedLabel).toBe('10× (eff. 0×)');
    expect(view.paused).toBe(true);
  });

  test('all four seasons resolve in en and pl', () => {
    for (const [locale, expected] of [['en', ['Spring', 'Summer', 'Autumn', 'Winter']],
      ['pl', ['Wiosna', 'Lato', 'Jesień', 'Zima']]] as const) {
      const chrome = createChrome(locale);
      const seasons = ['spring', 'summer', 'autumn', 'winter'] as const;
      seasons.forEach((season, i) => {
        const view = buildTopBar({ ...status, season }, chrome);
        expect(view.seasonLabel).toBe(expected[i]!);
      });
    }
  });

  test('clock wraps at 24h', () => {
    const view = buildTopBar({ ...status, tick: 30 }, createChrome('en')); // hour 6 of day 2
    expect(view.clock).toBe('06:00');
  });
});
