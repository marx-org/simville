import { describe, expect, test } from 'bun:test';
import {
  V1_GOD_ACTIONS, EXTENSION_GOD_ACTIONS, DESTRUCTIVE_ACTIONS,
  defaultWorldState, normalizeGodParams, resolveGodDefaults,
  validateGodCommand, applyGodCommand, createGodCommandLog,
  type GodWorldState, type GodReceipt,
} from '../src/sim/god-mode.ts';

const state0 = (): GodWorldState => defaultWorldState();

const fixtures: Record<string, Record<string, unknown>> = {
  crop_failure: { plotIds: ['plot-001'] },
  bad_weather: { weather: 'storm', durationHours: 24 },
  plague: { zone: { kind: 'village' }, targetIds: ['a001'] },
  fine: { targetId: 'a001', amountPfennig: 500 },
  spawn_stranger: { archetype: 'ordinary' },
  festival: { budgetPfennig: 1000, attendeeLimit: 50 },
  new_pastor: { name: 'Bartmäus' },
  fire: { zone: { kind: 'places', placeIds: ['p-forge'] } },
  wolves: { zone: { kind: 'village' } },
  merchant_caravan: { stockUnits: { grain: 10 }, pursePfennig: 200 },
  itinerant_preacher: { name: 'Wanderprediger' },
  theft: { victimId: 'a001', amountPfennig: 100 },
  flood: { zone: { kind: 'village' } },
  lost_child: { childId: 'a120' },
  tax_collector: { amountPfennig: 10 },
  inheritance: { targetId: 'a001', amountPfennig: 1000 },
  call_council: { motion: { title: 'Wolf hunt' } },
  spawn_juggler: {},
  spawn_reckoner: {},
  spawn_philosopher: {},
  spawn_astrologer: {},
  send_angel: {},
  angel_act: { targetId: 'a001', suggestion: 'gift_food' },
  send_demon: {},
  demon_whisper: { targetId: 'a001', suggestion: 'steal' },
  awaken_being: {},
  strengthen_being: {},
  weaken_being: {},
};

const destructive = [...DESTRUCTIVE_ACTIONS];

describe('T-GOD 28-action catalog (06 §6.5, 16 §16.4, 09 §9.10)', () => {
  test('exactly 28 v1 actions + 6 disabled extensions', () => {
    expect(V1_GOD_ACTIONS).toHaveLength(28);
    expect(new Set(V1_GOD_ACTIONS).size).toBe(28);
    expect(EXTENSION_GOD_ACTIONS).toEqual(['set_season', 'grain_relief', 'place_altar', 'bless', 'curse', 'levy_tax']);
    for (const id of V1_GOD_ACTIONS) expect(fixtures[id]).toBeDefined();
  });

  test('every action with a valid fixture → durable receipt + typed ledger/event + visible ripple', () => {
    for (const action of V1_GOD_ACTIONS) {
      const input = {
        commandId: `cmd-${action}`,
        action,
        params: fixtures[action]!,
        ...(destructive.includes(action) ? { confirm: true } : {}),
      };
      const { receipt, state } = applyGodCommand(input, state0());
      expect(receipt.status).toBe('applied');
      expect(receipt.commandId).toBe(input.commandId);
      expect(receipt.tick).toBe(state0().tick);
      // Typed ledger entries and world events exist.
      expect(receipt.ledger.length).toBeGreaterThanOrEqual(0);
      expect(receipt.events.length).toBeGreaterThanOrEqual(1);
      // Visible ripple per the 06 §6.5 table.
      expect(receipt.ripples.length).toBeGreaterThanOrEqual(1);
      for (const r of receipt.ripples) expect(r.visible).toBe(true);
      // The returned state is a new object (pure application).
      expect(state).not.toBe(state0());
      expect(receipt.resolvedParams).toBeDefined();
    }
  });

  test('scalar defaults resolved once per command (09 §9.10)', () => {
    const fire = resolveGodDefaults('fire', {}, state0());
    expect(fire.severity).toBe(0.5);
    expect(fire.durationHours).toBe(24);

    const weather = resolveGodDefaults('bad_weather', {}, state0());
    expect(weather.weather).toBe('storm');
    expect(weather.durationHours).toBe(24);

    expect(resolveGodDefaults('fine', { targetId: 'a001' }, state0()).amountPfennig).toBe(500);
    expect(resolveGodDefaults('theft', { victimId: 'a001' }, state0()).amountPfennig).toBe(100);
    expect(resolveGodDefaults('inheritance', { targetId: 'a001' }, state0()).amountPfennig).toBe(1000);
    expect(resolveGodDefaults('tax_collector', {}, state0()).amountPfennig).toBe(10);
    expect(resolveGodDefaults('festival', {}, state0()).budgetPfennig).toBe(15900); // 159 Talers
    expect(resolveGodDefaults('festival', {}, state0()).attendeeLimit).toBe(state0().population);
    expect(resolveGodDefaults('angel_act', { targetId: 'a001' }, state0()).suggestion).toBe('gift_food');
    expect(resolveGodDefaults('demon_whisper', { targetId: 'a001' }, state0()).suggestion).toBe('steal');
    expect(resolveGodDefaults('strengthen_being', {}, state0()).offset).toBe(0.2);
    expect(resolveGodDefaults('weaken_being', {}, state0()).offset).toBe(-0.2);

    // Resolved twice identically; explicit params win over defaults.
    expect(resolveGodDefaults('fine', { targetId: 'a001' }, state0())).toEqual(resolveGodDefaults('fine', { targetId: 'a001' }, state0()));
    expect(resolveGodDefaults('fine', { targetId: 'a001', amountPfennig: 700 }, state0()).amountPfennig).toBe(700);
  });

  test('normalizeGodParams sorts ID sets and drops undefined (idempotency keys)', () => {
    const a = normalizeGodParams('plague', { targetIds: ['b', 'a'], zone: undefined, severity: 0.5 });
    const b = normalizeGodParams('plague', { severity: 0.5, targetIds: ['a', 'b'] });
    expect(a).toEqual(b);
    expect((a.targetIds as string[])).toEqual(['a', 'b']);
    expect('zone' in a).toBe(false);
  });
});

describe('T-GOD rejections (09 §9.10)', () => {
  test('invalid target → no effects, explicit rejection receipt', () => {
    const before = state0();
    const { receipt, state } = applyGodCommand({ commandId: 'c1', action: 'fine', params: { targetId: 'ghost' }, confirm: true }, before);
    expect(receipt.status).toBe('rejected');
    expect(receipt.rejection!.code).toBe('INVALID_TARGET');
    expect(state).toBe(before); // no state change on rejection
    expect(receipt.ledger).toHaveLength(0);
    expect(receipt.events).toHaveLength(0);
    expect(receipt.ripples).toHaveLength(0);
  });

  test('nonresident/departed targets rejected; presence differs from alive', () => {
    const { receipt } = applyGodCommand({ commandId: 'c2', action: 'theft', params: { victimId: 'departed-1' }, confirm: true }, state0());
    expect(receipt.status).toBe('rejected');
    expect(receipt.rejection!.code).toBe('INVALID_TARGET');
  });

  test('invalid stock → no effects', () => {
    const poor: GodWorldState = { ...state0(), treasuryPfennig: 10 };
    const { receipt, state } = applyGodCommand({ commandId: 'c3', action: 'festival', params: { budgetPfennig: 5000 } }, poor);
    expect(receipt.status).toBe('rejected');
    expect(receipt.rejection!.code).toBe('INVALID_STOCK');
    expect(state).toBe(poor);
  });

  test('theft above victim balance rejected', () => {
    const { receipt } = applyGodCommand({ commandId: 'c4', action: 'theft', params: { victimId: 'a005', amountPfennig: 999999 }, confirm: true }, state0());
    expect(receipt.status).toBe('rejected');
    expect(receipt.rejection!.code).toBe('INVALID_STOCK');
  });

  test('destructive actions require boolean confirm=true', () => {
    for (const action of destructive) {
      const missing = applyGodCommand({ commandId: `d-${action}`, action, params: fixtures[action]! }, state0());
      expect(missing.receipt.status).toBe('rejected');
      expect(missing.receipt.rejection!.code).toBe('CONFIRM_REQUIRED');

      const wrong = applyGodCommand({ commandId: `dw-${action}`, action, params: fixtures[action]!, confirm: 'yes' as never }, state0());
      expect(wrong.receipt.rejection!.code).toBe('CONFIRM_REQUIRED');
    }
    // Non-destructive actions apply without confirm.
    const ok = applyGodCommand({ commandId: 'nd', action: 'call_council', params: {} }, state0());
    expect(ok.receipt.status).toBe('applied');
  });

  test('unknown action rejected', () => {
    const { receipt } = applyGodCommand({ commandId: 'x', action: 'launch_missiles', params: {} }, state0());
    expect(receipt.rejection!.code).toBe('UNKNOWN_ACTION');
  });

  test('the 6 v1.1 extensions stay disabled in v1 (409 FEATURE_NOT_ENABLED)', () => {
    const base = state0();
    for (const action of EXTENSION_GOD_ACTIONS) {
      const { receipt, state } = applyGodCommand({ commandId: `ext-${action}`, action, params: {} }, base);
      expect(receipt.status).toBe('rejected');
      expect(receipt.rejection!.code).toBe('FEATURE_NOT_ENABLED');
      expect(state).toBe(base); // identical state object: no effects
    }
  });

  test('validateGodCommand exposes the same gate without applying', () => {
    expect(validateGodCommand({ commandId: 'v1', action: 'fine', params: { targetId: 'a001' } }, state0()).ok).toBe(false);
    expect(validateGodCommand({ commandId: 'v2', action: 'fine', params: { targetId: 'a001' }, confirm: true }, state0()).ok).toBe(true);
  });
});

describe('T-GOD idempotency and isolation (18 §18.10)', () => {
  test('duplicate commandId before/after commit applies exactly once', () => {
    const log = createGodCommandLog();
    const input = { commandId: 'dup-1', action: 'fine', params: { targetId: 'a001' }, confirm: true };
    const base = state0();

    const first = applyGodCommand(input, base, log);
    expect(first.receipt.status).toBe('applied');
    expect(log.isDuplicate('dup-1')).toBe(true);

    // Same commandId + same payload after commit → duplicate, no second effect.
    const second = applyGodCommand(input, base, log);
    expect(second.receipt.duplicate).toBe(true);
    expect(second.receipt.status).toBe('applied'); // references the original apply
    expect(second.state).toBe(base); // untouched

    // Different payload under the same id is a reuse conflict, not a new apply.
    const conflict = applyGodCommand({ commandId: 'dup-1', action: 'fine', params: { targetId: 'a002' }, confirm: true }, base, log);
    expect(conflict.receipt.rejection!.code).toBe('COMMAND_ID_REUSED');
    expect(conflict.state).toBe(base);
  });

  test('failed command does not roll back independent successful commands', () => {
    let state = state0();
    const ok1 = applyGodCommand({ commandId: 's1', action: 'new_pastor', params: {} }, state);
    state = ok1.state;
    const fail = applyGodCommand({ commandId: 'f1', action: 'fine', params: { targetId: 'ghost' }, confirm: true }, state);
    expect(fail.receipt.status).toBe('rejected');
    expect(fail.state).toBe(state); // rejection changes nothing
    const ok2 = applyGodCommand({ commandId: 's2', action: 'itinerant_preacher', params: {} }, state);
    expect(ok2.receipt.status).toBe('applied');
    // The first success survived the failure: both applied effects persist.
    const combined = applyGodCommand({ commandId: 's3', action: 'send_angel', params: {} }, ok2.state);
    expect(combined.receipt.status).toBe('applied');
    expect(combined.state.pastorName).toBe('pastor'); // s1 effect survived
    expect(combined.state.pendingArrivals.at(-1)!.archetype).toBe('angel'); // s3 effect
  });

  test('ledger conservation: festival spends treasury exactly', () => {
    const before = state0();
    const { receipt, state } = applyGodCommand({ commandId: 'fest', action: 'festival', params: { budgetPfennig: 1000, attendeeLimit: 10 } }, before);
    expect(receipt.status).toBe('applied');
    const spent = receipt.ledger.filter((l) => l.kind === 'coin').reduce((sum, l) => sum + l.amount, 0);
    expect(state.treasuryPfennig).toBe(before.treasuryPfennig - spent);
    expect(spent).toBe(1000);
  });
});

describe('T-GOD festival ripples (06 §6.5, acceptance)', () => {
  test('festival adds garlands, feast, parade and chronicle entries', () => {
    const { receipt } = applyGodCommand({ commandId: 'fest-2', action: 'festival', params: { budgetPfennig: 15900, attendeeLimit: 50 } }, state0());
    expect(receipt.status).toBe('applied');
    const kinds = receipt.ripples.map((r) => r.kind);
    expect(kinds).toContain('garlands');
    expect(kinds).toContain('feast');
    expect(kinds).toContain('parade');
    expect(kinds).toContain('chronicle');
    const garland = receipt.ripples.find((r) => r.kind === 'garlands')!;
    expect(garland.detail!.houseCount).toBeGreaterThan(0);
    expect(garland.detail!.houseCount).toBeLessThanOrEqual(25);
  });
});

describe('T-GOD being and visitor commands (05 §5.4, 06 §6.9)', () => {
  test('awaken/strengthen/weaken drive the being state deterministically', () => {
    const state = state0();
    expect(state.being.phase).toBe('latent');

    // Offset arithmetic on a fresh being: ±.2 fixed, back to 0.
    const strong = applyGodCommand({ commandId: 'st', action: 'strengthen_being', params: {} }, state);
    expect(strong.state.being.operatorPowerOffset).toBeCloseTo(0.2, 9);
    const weak = applyGodCommand({ commandId: 'wk', action: 'weaken_being', params: {} }, strong.state);
    expect(weak.state.being.operatorPowerOffset).toBeCloseTo(0, 9);

    // Awaken enters rumored with the .2 power floor.
    const awake = applyGodCommand({ commandId: 'aw', action: 'awaken_being', params: {} }, state);
    expect(awake.state.being.phase).toBe('rumored');
    expect(awake.state.being.power).toBeGreaterThanOrEqual(0.2);

    // Offsets clamp [−1,1].
    let s = state;
    for (let i = 0; i < 10; i++) s = applyGodCommand({ commandId: `s${i}`, action: 'strengthen_being', params: {} }, s).state;
    expect(s.being.operatorPowerOffset).toBe(1);
  });

  test('angel/demon commands push moods only — no coin/health mutation', () => {
    const before = state0();
    const { receipt, state } = applyGodCommand({ commandId: 'aa', action: 'angel_act', params: { targetId: 'a001', suggestion: 'gift_food' } }, before);
    expect(receipt.status).toBe('applied');
    expect(receipt.ledger).toHaveLength(0); // mood push, not material
    const target = state.agents.find((a) => a.id === 'a001')!;
    expect(target.health).toBe(before.agents.find((a) => a.id === 'a001')!.health);
    expect(target.mood).toBe('joy');

    const demon = applyGodCommand({ commandId: 'dd', action: 'demon_whisper', params: { targetId: 'a002', suggestion: 'steal' } }, state);
    expect(demon.receipt.ledger).toHaveLength(0);
    expect(demon.state.agents.find((a) => a.id === 'a002')!.mood).toBe('anger');

    // Invalid suggestion → rejection.
    const bad = applyGodCommand({ commandId: 'db', action: 'angel_act', params: { targetId: 'a001', suggestion: 'steal' } }, state);
    expect(bad.receipt.status).toBe('rejected');
    expect(bad.receipt.rejection!.code).toBe('INVALID_PARAMS');
  });

  test('special figures fix archetypes; no injected traits/coin/health params', () => {
    const archetypes: Record<string, string> = {
      spawn_juggler: 'juggler', spawn_reckoner: 'reckoner', spawn_philosopher: 'philosopher', spawn_astrologer: 'astrologer',
    };
    for (const [action, archetype] of Object.entries(archetypes)) {
      const { receipt, state } = applyGodCommand({ commandId: `fig-${action}`, action, params: {} }, state0());
      expect(receipt.status).toBe('applied');
      expect(state.pendingArrivals.at(-1)!.archetype).toBe(archetype);
      // Injected params rejected.
      const injected = applyGodCommand({ commandId: `inj-${action}`, action, params: { traits: { curiosity: 1 }, coin: 999 } }, state0());
      expect(injected.receipt.status).toBe('rejected');
      expect(injected.receipt.rejection!.code).toBe('INVALID_PARAMS');
    }
  });
});

describe('T-GOD ledger and event typing (09 §9.10)', () => {
  test('fine transfers coin from target to treasury with typed ledger', () => {
    const before = state0();
    const { receipt, state } = applyGodCommand({ commandId: 'fine-1', action: 'fine', params: { targetId: 'a001', amountPfennig: 500 }, confirm: true }, before);
    expect(receipt.status).toBe('applied');
    const coin = receipt.ledger.find((l) => l.kind === 'coin')!;
    expect(coin.from).toBe('a001');
    expect(coin.to).toBe('treasury');
    expect(coin.amount).toBe(500);
    expect(state.treasuryPfennig).toBe(before.treasuryPfennig + 500);
    expect(state.agents.find((a) => a.id === 'a001')!.balancePfennig).toBe(before.agents.find((a) => a.id === 'a001')!.balancePfennig - 500);
    expect(receipt.events[0]!.kind).toBe('fine_issued');
    expect(receipt.ripples.map((r) => r.kind)).toContain('resentment');
  });

  test('flood spoils exposed grain once with typed ledger', () => {
    const log = createGodCommandLog();
    const before = state0();
    const first = applyGodCommand({ commandId: 'fl-1', action: 'flood', params: { zone: { kind: 'village' } }, confirm: true }, before, log);
    expect(first.receipt.status).toBe('applied');
    const grain = first.receipt.ledger.find((l) => l.kind === 'grain')!;
    expect(grain.amount).toBe(Math.floor(before.grainStockUnits * 0.4));
    expect(first.state.grainStockUnits).toBe(before.grainStockUnits - grain.amount);
    // Same commandId again → duplicate, no second spoilage (once-only).
    const again = applyGodCommand({ commandId: 'fl-1', action: 'flood', params: { zone: { kind: 'village' } }, confirm: true }, first.state, log);
    expect(again.receipt.duplicate).toBe(true);
    expect(again.state.grainStockUnits).toBe(first.state.grainStockUnits);
  });

  test('receipts are durable records: commandId, action, tick, resolvedParams, status', () => {
    const { receipt } = applyGodCommand({ commandId: 'dur-1', action: 'wolves', params: {} }, state0());
    expect(receipt.commandId).toBe('dur-1');
    expect(receipt.action).toBe('wolves');
    expect(receipt.tick).toBe(0);
    expect(receipt.status).toBe('applied');
    expect(typeof receipt.resolvedParams).toBe('object');
  });
});
