import { describe, expect, test } from 'bun:test';
import { createGenesis, assertLocaleMatch, generateSeededGenesis } from '../src/genesis.ts';
import { CONTENT_VERSION } from '../src/content.ts';
import { coreStateHash } from '../src/determinism/hash.ts';
import { canonicalJson } from '../src/determinism/hash.ts';

describe('T-GENESIS: exact genesis pack', () => {
  const en = generateSeededGenesis('thecity-001', 'en');
  const pl = generateSeededGenesis('thecity-001', 'pl');

  test('EN and PL share identical material/trait/layout inputs excluding run identity and locale', () => {
    expect(en.core.runLocale).toBe('en');
    expect(pl.core.runLocale).toBe('pl');
    expect(en.core.runId).not.toBe(pl.core.runId);
    const strip = (core: typeof en.core) => {
      const { runId, runLocale, ...rest } = core;
      return rest;
    };
    expect(canonicalJson(strip(en.core))).toBe(canonicalJson(strip(pl.core)));
  });

  test('exact counts, coin, stock, tools, plots and vault', () => {
    const core = en.core;
    expect(Object.keys(core.agents).length).toBe(140);
    expect(Object.keys(core.families).length).toBe(50);
    expect(Object.keys(core.houses).length).toBe(60);
    expect(Object.keys(core.plots).length).toBe(48);
    expect(core.agents).toHaveProperty('a001');
    expect(core.agents).toHaveProperty('a140');
    expect(core.village.treasury).toBe(560000);
    const personal = Object.values(core.agents).reduce((s, a) => s + a.coin + a.hiddenCoin, 0);
    expect(personal).toBe(2240000);
    expect(Object.values(core.agents).filter((a) => a.gender === 'm').length).toBe(70);
    expect(Object.values(core.agents).filter((a) => a.gender === 'f').length).toBe(70);
    expect(Object.values(core.agents).filter((a) => a.kind === 'villager').length).toBe(140);
    expect(Object.values(core.agents).every((a) => a.hiddenCoin === 0 && a.alive && a.presence === 'resident')).toBe(true);
    expect(Object.values(core.agents).every((a) => a.bornTick < 0 && (a.naturalDeathTick ?? 1) > 0)).toBe(true);
    expect(core.time).toEqual({ tick: 0, step: 0, hour: 0, dayOfYear: 1, season: 'spring', year: 1 });
    expect(core.contentVersion).toBe(CONTENT_VERSION);
    expect(core.effectiveRules.releaseDigest).toBe(CONTENT_VERSION);
    expect(coreStateHash(core)).toMatch(/^[0-9a-f]{64}$/);
  });

  test('genesis seeds 001/002/003 are deterministic, distinct and EN/PL equivalent', () => {
    const strip = (core: ReturnType<typeof generateSeededGenesis>['core']) => {
      const { runId, runLocale, ...rest } = core;
      return rest;
    };
    for (const seed of ['thecity-001', 'thecity-002', 'thecity-003']) {
      const a = generateSeededGenesis(seed, 'en');
      const b = generateSeededGenesis(seed, 'en');
      const pl = generateSeededGenesis(seed, 'pl');
      expect(a.digest).toBe(b.digest);
      expect(canonicalJson(strip(a.core))).toBe(canonicalJson(strip(pl.core)));
    }
    expect(new Set(['thecity-001', 'thecity-002', 'thecity-003']
      .map((s) => generateSeededGenesis(s, 'en').digest)).size).toBe(3);
  });

  test('exact tools, seed reservations, laws, traditions, names and kinship', () => {
    const core = en.core;
    const counts: Record<string, number> = {};
    for (const item of Object.values(core.items)) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    expect(counts).toEqual({ tool: 82, axe: 10, pick: 10, hammer: 11, bellows: 5, spear: 13 });
    expect(new Set(Object.values(core.agents).map((a) => a.name)).size).toBe(140);
    expect(Object.keys(core.foodContracts).length).toBe(50);
    expect(core.activeLawIds.length).toBeGreaterThanOrEqual(6);
    expect(core.activeLawIds.length).toBeLessThanOrEqual(10);
    expect(core.activeLawIds).toContain('L001');
    expect(core.activeLawIds.filter((id) => ['L004', 'L005', 'L012'].includes(id)).length).toBeGreaterThanOrEqual(2);
    expect(core.hypotheses.length).toBe(13);
    const holders = Object.values(core.agents).flatMap((a) => Object.values(a.knowledge));
    expect(holders.length).toBeGreaterThanOrEqual(13 * 3);
    expect(holders.every((k) => k.confidence === 0.7 && k.evidenceIds.length === 0 && k.observedTestIds.length === 0)).toBe(true);
    const grain = Object.values(core.resourceLots).filter((l) => l.resource === 'grain');
    expect(grain.reduce((s, l) => s + l.quantitySubunits, 0)).toBe(27540 * 8);
    expect(grain.filter((l) => l.reservationId).reduce((s, l) => s + l.quantitySubunits, 0)).toBe(48 * 180 * 8);
    expect(Object.keys(core.reservations).length).toBe(48);
    const relMap = new Map(core.relationships.map((r) => [`${r.a}|${r.b}`, r]));
    expect(relMap.size).toBe(core.relationships.length);
    for (const [f, members] of Object.entries({
      f001: ['a001', 'a002', 'a095', 'a113'],
      f045: ['a089'],
    })) {
      expect(members.every((m) => core.agents[m]!.familyId === f)).toBe(true);
    }
    const ageYears = (agent: { bornTick: number }) => Math.floor(-agent.bornTick / 8640);
    for (const a of Object.values(core.agents)) {
      for (const pid of a.parentIds) {
        const parent = core.agents[pid]!;
        expect(Math.abs(ageYears(a) - ageYears(parent))).toBeGreaterThanOrEqual(18);
        if (Number(a.id.slice(1)) >= 113) expect(ageYears(parent)).toBeGreaterThan(ageYears(a));
        if (Number(a.id.slice(1)) >= 95 && Number(a.id.slice(1)) <= 112) expect(ageYears(a)).toBeGreaterThan(ageYears(parent));
      }
    }
  });

  test('bounded GENESIS_INVALID failure on invalid seed/locale', () => {
    expect(() => createGenesis({ seed: 'thecity-001', runLocale: 'de' as never })).toThrow(/GENESIS_INVALID/);
  });
});

describe('T-LOCALE: immutable creation-time run language', () => {
  test('mismatched locale rejected; no switcher/mutation', () => {
    const en = generateSeededGenesis('thecity-001', 'en');
    expect(() => assertLocaleMatch(en.core, 'pl')).toThrow(/LOCALE_MISMATCH/);
    expect(() => assertLocaleMatch(en.core, 'en')).not.toThrow();
    expect(en.core.runLocale).toBe('en');
  });
});
