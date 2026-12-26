import { describe, expect, test } from 'bun:test';
import { createChrome, CHROME_KEYS, CHROME_LOCALES, placeholders } from '../src/i18n/chrome.ts';

describe('T-LOCALE chrome catalogs (15 §2)', () => {
  test('both locales resolve every key; no raw-key fallback', () => {
    for (const locale of CHROME_LOCALES) {
      const chrome = createChrome(locale);
      for (const key of CHROME_KEYS) {
        const value = chrome.t(key);
        expect(value.length).toBeGreaterThan(0);
        expect(value).not.toBe(key); // zero fallback to raw keys
      }
    }
  });

  test('en/pl key parity and placeholder parity', () => {
    const en = createChrome('en');
    const pl = createChrome('pl');
    for (const key of CHROME_KEYS) {
      expect(placeholders(en.t(key))).toEqual(placeholders(pl.t(key)));
    }
  });

  test('missing key throws CHROME_KEY_MISSING, never falls back', () => {
    const chrome = createChrome('en');
    expect(() => chrome.t('no.such.key')).toThrow('CHROME_KEY_MISSING');
  });

  test('params interpolate', () => {
    const chrome = createChrome('en');
    expect(chrome.t('calendar.year', { y: 3, d: 90 })).toBe('Year 3, Day 90 (of 360)');
    expect(chrome.t('speed.effective', { req: 10, eff: 9.8 })).toBe('10× (eff. 9.8×)');
  });

  test('locale is fixed at creation; no switcher API exported', async () => {
    const mod = await import('../src/i18n/chrome.ts');
    expect(Object.keys(mod).some((k) => /switch|setLocale|changeLocale/i.test(k))).toBe(false);
    const chrome = createChrome('pl');
    expect(chrome.locale).toBe('pl');
  });
});
