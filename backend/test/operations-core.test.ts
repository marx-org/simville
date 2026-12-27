import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  formatDiscordDigest,
  selectReportsSince,
  DISCORD_MAX_CHARS,
} from '../src/ops/discord.ts';
import { renderYearlyReport } from '../src/ops/reports.ts';
import { assertToolCopyRoot, assertInsideCopyRoot } from '../src/ops/tools-guard.ts';
import {
  ChronicleChain,
  PublicationOffice,
  type ChronicleFact,
  type DigestFacts,
} from '../src/sim/publications.ts';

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
  agentIds: ['a001'], data: { name: 'Cäcilia Wolf' },
};

describe('persistence / publications / Discord / local tools (#53)', () => {
  test('newspaper, chronicle, monthly and yearly reports generated', () => {
    const office = new PublicationOffice();
    expect(office.maybeIssue('weekly', { ...facts, frameTick: 168 }, 'en')!.type).toBe('weekly');
    expect(office.maybeIssue('monthly', { ...facts, frameTick: 720 }, 'en')!.type).toBe('monthly');
    const chain = new ChronicleChain();
    chain.append(fact);
    expect(chain.verify()).toBe(true);
    const yearly = renderYearlyReport({
      year: 1, population: 140, births: 3, deaths: 1,
      grainHarvest: 77000, treasuryPfennig: 280000, locale: 'en',
    });
    expect(yearly.kind).toBe('year');
    expect(yearly.locale).toBe('en');
    expect(yearly.sections.length).toBeGreaterThan(0);
  });

  test('Discord daily digest selects new reports and caps length', () => {
    const reports = [
      { id: 'r1', title: 'Year 1', bullets: ['- Births: 3', '- Deaths: 1'], gerede: ['- Grain talk'], mtimeMs: 1000 },
      { id: 'r2', title: 'Year 2', bullets: ['- Births: 4'], mtimeMs: 2000 },
    ];
    expect(selectReportsSince(reports, 1000).map((r) => r.id)).toEqual(['r2']);
    const digest = formatDiscordDigest(reports, 80);
    expect(digest.includedIds).toEqual(['r1', 'r2']);
    expect(digest.text.length).toBeLessThanOrEqual(80);
    expect(DISCORD_MAX_CHARS).toBe(1950);
  });

  test('local tools refuse live data roots and path escapes', () => {
    expect(assertToolCopyRoot('/tmp/simville-tool-copy')).toBe('/tmp/simville-tool-copy');
    expect(() => assertToolCopyRoot('/data/thecity')).toThrow(/TOOL_LIVE_DATA/);
    expect(() => assertToolCopyRoot(resolve(process.cwd(), 'data'))).toThrow(/TOOL_LIVE_DATA/);
    expect(assertInsideCopyRoot('/tmp/simville-tool-copy/reports/a.md', '/tmp/simville-tool-copy'))
      .toBe('/tmp/simville-tool-copy/reports/a.md');
    expect(() => assertInsideCopyRoot('/tmp/simville-tool-copy/../live.db', '/tmp/simville-tool-copy'))
      .toThrow(/TOOL_PATH_ESCAPE/);
  });
});
