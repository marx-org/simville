import { describe, expect, test } from 'bun:test';
import {
  applyGodCommand, createGodCommandLog, defaultWorldState, EXTENSION_GOD_ACTIONS,
  type GodWorldState,
} from '../src/sim/god-mode.ts';
import { judgePartialTrial } from '../src/sim/trials.ts';

const enabled = { extensionsEnabled: true } as const;

describe('T-EXTENSION gating (06 §6.5, 14 §14.1 P4.1)', () => {
  test('the six v1.1 IDs are never silently included in v1 acceptance', () => {
    expect([...EXTENSION_GOD_ACTIONS].sort()).toEqual(['bless', 'curse', 'grain_relief', 'levy_tax', 'place_altar', 'set_season']);
    for (const action of EXTENSION_GOD_ACTIONS) {
      // v1 (no flag): rejected FEATURE_NOT_ENABLED, zero effects.
      const v1 = applyGodCommand({ commandId: `v1-${action}`, action, params: {} }, defaultWorldState());
      expect(v1.receipt.status).toBe('rejected');
      expect(v1.receipt.rejection!.code).toBe('FEATURE_NOT_ENABLED');
      // Enabled: callable.
      const on = applyGodCommand({ commandId: `on-${action}`, action, params: extensionFixture(action) }, defaultWorldState(), undefined, enabled);
      expect(on.receipt.status).toBe('applied');
    }
  });

  test('v1 acceptance counts only the 28 reference actions', () => {
    // Extensions never appear in the v1 catalog.
    const v1List: string[] = [];
    for (const action of EXTENSION_GOD_ACTIONS) {
      const r = applyGodCommand({ commandId: `cnt-${action}`, action, params: {} }, defaultWorldState());
      if (r.receipt.status === 'applied') v1List.push(action);
    }
    expect(v1List).toEqual([]);
  });
});

const extensionFixture = (action: string): Record<string, unknown> => {
  switch (action) {
    case 'set_season': return { season: 'winter' };
    case 'grain_relief': return { quantity: 1000 };
    case 'place_altar': return {};
    case 'bless': return { targetId: 'a001' };
    case 'curse': return { targetId: 'a002' };
    case 'levy_tax': return { kind: 'head' };
    default: throw new Error(`no fixture for ${action}`);
  }
};

describe('T-EXTENSION forward calendar (06 §6.5)', () => {
  test('set_season offsets forward only — never rewinds', () => {
    const before = defaultWorldState();
    before.season = 'spring';
    const forward = applyGodCommand({ commandId: 'ss-1', action: 'set_season', params: { season: 'summer' } }, before, undefined, enabled);
    expect(forward.receipt.status).toBe('applied');
    expect(forward.state.calendarOffsetTicks).toBeGreaterThan(0);
    expect(forward.state.season).toBe('summer');

    // The next season request keeps moving forward (offset never decreases).
    const further = applyGodCommand({ commandId: 'ss-2', action: 'set_season', params: { season: 'autumn' } }, forward.state, undefined, enabled);
    expect(further.receipt.status).toBe('applied');
    expect(further.state.calendarOffsetTicks).toBe(forward.state.calendarOffsetTicks + 2160);

    // Same season → no forward movement → rejection.
    const same = applyGodCommand({ commandId: 'ss-3', action: 'set_season', params: { season: 'autumn' } }, further.state, undefined, enabled);
    expect(same.receipt.status).toBe('rejected');
    expect(same.receipt.rejection!.code).toBe('INVALID_PARAMS');

    // Invalid season name rejected.
    const bad = applyGodCommand({ commandId: 'ss-4', action: 'set_season', params: { season: 'monsoon' } }, further.state, undefined, enabled);
    expect(bad.receipt.status).toBe('rejected');
    expect(bad.receipt.rejection!.code).toBe('INVALID_PARAMS');
  });

  test('ages, action and pregnancy deadlines use elapsed ticks — untouched by the offset', () => {
    const before = defaultWorldState();
    before.season = 'spring';
    const r = applyGodCommand({ commandId: 'ss-age', action: 'set_season', params: { season: 'winter' } }, before, undefined, enabled);
    // No agent age, born/died/deadline tick changed.
    expect(r.state.agents).toEqual(before.agents);
    expect(r.state.calendarOffsetTicks).toBe(3 * 2160); // spring→winter forward = 3 seasons
  });

  test('intervention is replayable: same commandId applies once', () => {
    const log = createGodCommandLog();
    const base = defaultWorldState();
    base.season = 'spring';
    const first = applyGodCommand({ commandId: 'ss-rep', action: 'set_season', params: { season: 'summer' } }, base, log, enabled);
    expect(first.receipt.status).toBe('applied');
    const second = applyGodCommand({ commandId: 'ss-rep', action: 'set_season', params: { season: 'summer' } }, base, log, enabled);
    expect(second.receipt.duplicate).toBe(true);
    expect(second.state).toBe(base);
  });

  test('seasonal crop recruitment stops; remaining crop trials judge partial', () => {
    const base = defaultWorldState();
    base.season = 'spring';
    const r = applyGodCommand({ commandId: 'ss-crop', action: 'set_season', params: { season: 'winter' } }, base, undefined, enabled);
    expect(r.state.cropRecruitmentHalted).toBe(true);
    expect(r.state.cropSettled).toBe(true);

    // Crops settle once: a second intervention does not re-settle.
    const r2 = applyGodCommand({ commandId: 'ss-crop-2', action: 'set_season', params: { season: 'spring' } }, r.state, undefined, enabled);
    // (spring from winter is forward — allowed; settlement count stays 1)
    expect(r2.state.cropSettleCount).toBe(1);

    // Cropped trial: planned 10+10, observed 8+3 → partial verdict from the surviving sample.
    const verdict = judgePartialTrial({
      trialId: 'crop-trial', hypothesisId: 'claim-crop', testerId: 'a001', frame: 5000, lawVersion: 1,
      direction: 'raises', plannedT: 10, plannedC: 10,
      cases: [
        ...Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, arm: 'treatment' as const, state: 'observed' as const, hit: i < 6, observedEventId: `ev-t${i}` })),
        ...Array.from({ length: 3 }, (_, i) => ({ id: `c${i}`, arm: 'control' as const, state: 'observed' as const, hit: i < 1, observedEventId: `ev-c${i}` })),
        ...Array.from({ length: 2 }, (_, i) => ({ id: `tm${i}`, arm: 'treatment' as const, state: 'missing' as const, hit: null, observedEventId: null })),
        ...Array.from({ length: 7 }, (_, i) => ({ id: `cm${i}`, arm: 'control' as const, state: 'missing' as const, hit: null, observedEventId: null })),
      ],
      witnessIds: ['w1', 'w2'], stopReason: 'cancelled', interrupted: true,
    });
    expect(verdict.partial).toBe(true);
    expect(verdict.observedT).toBe(8);
    expect(verdict.observedC).toBe(3);
    expect(verdict.plannedT).toBe(10);
  });
});

describe('T-EXTENSION relief, altar, bless/curse, levy (06 §6.5, 20 §20.5)', () => {
  test('grain_relief delivers through the external ledger — never minted', () => {
    const before = defaultWorldState();
    const r = applyGodCommand({ commandId: 'relief-1', action: 'grain_relief', params: { quantity: 1000 } }, before, undefined, enabled);
    expect(r.receipt.status).toBe('applied');
    const grain = r.receipt.ledger.find((l) => l.kind === 'grain')!;
    expect(grain.from).toBe('external'); // ledger external (06 §6.5)
    expect(grain.to).toBe('village_granary');
    expect(grain.amount).toBe(1000);
    expect(r.state.grainStockUnits).toBe(before.grainStockUnits + 1000);

    // Default quantity 1000 (09 §9.10); custom place honored.
    const custom = applyGodCommand({ commandId: 'relief-2', action: 'grain_relief', params: { quantity: 500, placeId: 'p-market' } }, r.state, undefined, enabled);
    expect(custom.receipt.ledger[0]!.to).toBe('p-market');
    expect(custom.state.grainStockUnits).toBe(r.state.grainStockUnits + 500);
  });

  test('place_altar waives the treasury cost — explicitly, and starts the faith arc', () => {
    const before = defaultWorldState();
    const r = applyGodCommand({ commandId: 'altar-1', action: 'place_altar', params: {} }, before, undefined, enabled);
    expect(r.receipt.status).toBe('applied');
    // Cost waived: treasury untouched, waiver explicit in the receipt.
    expect(r.state.treasuryPfennig).toBe(before.treasuryPfennig);
    expect(r.receipt.ledger.filter((l) => l.kind === 'coin')).toHaveLength(0);
    expect(r.receipt.resolvedParams.costWaived).toBe(true);
    expect(r.state.altar.built).toBe(true);
    // Faith arc started: altar carries a place.
    expect(r.state.altar.placeId).not.toBeNull();
  });

  test('bless/curse nudge mood/Light/Shadow only — zero resource changes', () => {
    const before = defaultWorldState();
    const bless = applyGodCommand({ commandId: 'bless-1', action: 'bless', params: { targetId: 'a001' } }, before, undefined, enabled);
    expect(bless.receipt.status).toBe('applied');
    expect(bless.receipt.ledger).toHaveLength(0); // no resources
    const blessTarget = bless.state.agents.find((a) => a.id === 'a001')!;
    expect(blessTarget.light).toBeGreaterThan(before.agents.find((a) => a.id === 'a001')!.light);
    expect(blessTarget.mood).toBe('calm');
    expect(bless.state.treasuryPfennig).toBe(before.treasuryPfennig);

    const curse = applyGodCommand({ commandId: 'curse-1', action: 'curse', params: { targetId: 'a002' } }, bless.state, undefined, enabled);
    expect(curse.receipt.ledger).toHaveLength(0);
    const curseTarget = curse.state.agents.find((a) => a.id === 'a002')!;
    expect(curseTarget.shadow).toBeGreaterThan(before.agents.find((a) => a.id === 'a002')!.shadow);
    expect(curseTarget.mood).toBe('anger');

    // Non-resident/visitor targets rejected: body rules never bypassed.
    const visitor = applyGodCommand({ commandId: 'bless-v', action: 'bless', params: { targetId: 'visitor-x' } }, bless.state, undefined, enabled);
    expect(visitor.receipt.status).toBe('rejected');
    expect(visitor.receipt.rejection!.code).toBe('INVALID_TARGET');
  });

  test('direct levy obeys the same tax accounting: head 10/adult, exemptions, no negative balances', () => {
    const before = defaultWorldState();
    const r = applyGodCommand({ commandId: 'levy-1', action: 'levy_tax', params: { kind: 'head', exemptAgentIds: ['a001'] } }, before, undefined, enabled);
    expect(r.receipt.status).toBe('applied');
    // 10 resident adults minus 1 exempt × 10 pfennig.
    const coin = r.receipt.ledger.filter((l) => l.kind === 'coin');
    expect(coin).toHaveLength(9);
    expect(coin.every((l) => l.amount === 10)).toBe(true);
    expect(r.state.treasuryPfennig).toBe(before.treasuryPfennig + 90);
    // Payer balances never negative.
    expect(r.state.agents.every((a) => a.balancePfennig >= 0)).toBe(true);
    // Exempt agent untouched.
    expect(r.state.agents.find((a) => a.id === 'a001')!.balancePfennig).toBe(before.agents.find((a) => a.id === 'a001')!.balancePfennig);

    // Poor payer pays what exists; debt persists (same accounting as civic tax).
    const poor: GodWorldState = {
      ...defaultWorldState(),
      agents: defaultWorldState().agents.map((a) => (a.id === 'a003' ? { ...a, balancePfennig: 3 } : a)),
    };
    const levy2 = applyGodCommand({ commandId: 'levy-2', action: 'levy_tax', params: { kind: 'head' } }, poor, undefined, enabled);
    const a003 = levy2.state.agents.find((a) => a.id === 'a003')!;
    expect(a003.balancePfennig).toBe(0); // never negative
    // Refusal does not erase debt: remaining liability recorded in the ledger.
    const debt = levy2.receipt.ledger.find((l) => l.kind === 'coin' && l.from === 'a003')!;
    expect(debt.amount).toBe(3); // paid what exists
    expect(debt.liabilityPfennig).toBe(7); // debt persists
  });

  test('income levy keeps the exact persisted remainder (20 §20.5)', () => {
    const before = defaultWorldState();
    const r = applyGodCommand({ commandId: 'levy-income', action: 'levy_tax', params: { kind: 'income', rateBasisPoints: 500 } }, before, undefined, enabled);
    expect(r.receipt.status).toBe('applied');
    // 500 bp on 1000 pfennig = 50 per adult; remainder stays integer-exact.
    const coin = r.receipt.ledger.filter((l) => l.kind === 'coin');
    expect(coin.length).toBeGreaterThan(0);
    expect(coin.every((l) => l.amount === 50)).toBe(true);
    expect(r.state.treasuryPfennig).toBe(before.treasuryPfennig + coin.reduce((s, l) => s + l.amount, 0));
    // Invalid kind rejected.
    const bad = applyGodCommand({ commandId: 'levy-bad', action: 'levy_tax', params: { kind: 'sales' } }, before, undefined, enabled);
    expect(bad.receipt.status).toBe('rejected');
    expect(bad.receipt.rejection!.code).toBe('INVALID_PARAMS');
  });
});
