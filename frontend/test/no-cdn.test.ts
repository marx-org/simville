import { describe, expect, test } from 'bun:test';

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/;

describe('T-UI no-egress shell (12 §12.4, 02 A10, 15 §2)', () => {
  test('index.html has no external URLs, remote scripts or remote stylesheets', async () => {
    const html = await Bun.file(new URL('../index.html', import.meta.url)).text();
    const urls = html.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
    for (const u of urls) expect(u).toMatch(LOCAL);
    expect(html).not.toMatch(/<script[^>]+src=["']http/);
    expect(html).not.toMatch(/<link[^>]+href=["']http/);
    expect(html).not.toMatch(/@import\s+url\(["']?http/);
  });

  test('frontend source has no outbound CDN/runtime-download references', async () => {
    const glob = new Bun.Glob('**/*.{ts,tsx,html,json,css}');
    const offenders: string[] = [];
    for await (const rel of glob.scan({ cwd: new URL('../src/', import.meta.url).pathname })) {
      const text = await Bun.file(new URL(`../src/${rel}`, import.meta.url)).text();
      const urls = text.match(/https?:\/\/[^\s"'<>)]+/g) ?? [];
      for (const u of urls) if (!LOCAL.test(u)) offenders.push(`${rel}: ${u}`);
    }
    expect(offenders).toEqual([]);
  });

  test('no language switcher anywhere in the shell', async () => {
    const glob = new Bun.Glob('**/*.{ts,tsx,html}');
    const offenders: string[] = [];
    for await (const rel of glob.scan({ cwd: new URL('../src/', import.meta.url).pathname })) {
      const text = await Bun.file(new URL(`../src/${rel}`, import.meta.url)).text();
      if (/setLocale|changeLocale|language-switcher|langSwitch|localeSwitch/i.test(text)) offenders.push(rel);
    }
    const html = await Bun.file(new URL('../index.html', import.meta.url)).text();
    if (/setLocale|changeLocale|language-switcher|langSwitch|localeSwitch/i.test(html)) offenders.push('index.html');
    expect(offenders).toEqual([]);
  });

  test('frontend owns no simulation logic: no need drift, RNG or tick loops in src', async () => {
    const glob = new Bun.Glob('**/*.{ts,tsx}');
    const offenders: string[] = [];
    for await (const rel of glob.scan({ cwd: new URL('../src/', import.meta.url).pathname })) {
      if (rel.startsWith('i18n/')) continue;
      const text = await Bun.file(new URL(`../src/${rel}`, import.meta.url)).text();
      if (/driftNeeds|xoshiro|createRngSubstream|runDue\(/.test(text)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
