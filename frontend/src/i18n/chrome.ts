import en from './en.json';
import pl from './pl.json';

/** 15 §2: run language is immutable; locale fixed at creation, no switcher. */
export const CHROME_LOCALES = ['en', 'pl'] as const;
export type ChromeLocale = (typeof CHROME_LOCALES)[number];

const CATALOGS: Record<ChromeLocale, Record<string, string>> = { en, pl };

export const CHROME_KEYS: string[] = Object.keys(en).sort();

const PLACEHOLDER_RE = /\{(\w+)\}/g;

export const placeholders = (template: string): string[] =>
  [...template.matchAll(PLACEHOLDER_RE)].map((m) => m[1]!).sort();

export type Chrome = {
  locale: ChromeLocale;
  t(key: string, params?: Record<string, string | number>): string;
};

/**
 * Compile-time key lookup against the static catalog. Zero fallback to raw
 * keys: a missing key throws CHROME_KEY_MISSING (15 §2).
 */
export function createChrome(locale: ChromeLocale): Chrome {
  const catalog = CATALOGS[locale];
  return {
    locale,
    t(key, params) {
      const template = catalog[key];
      if (template === undefined) throw new Error(`CHROME_KEY_MISSING: ${key}`);
      if (!params) return template;
      return template.replace(PLACEHOLDER_RE, (whole, name: string) => {
        const value = params[name];
        return value === undefined ? whole : String(value);
      });
    },
  };
}
