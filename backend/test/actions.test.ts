import { describe, expect, test } from 'bun:test';
import { optionId, applyActionChoice, selectRulesOnlyAction, blendRulePrior, validateActionParams,
  durationFor, toolWearMultiplier } from '../src/sim/actions.ts';
import { createGenesis } from '../../shared/src/genesis.ts';
import { createRngSubstream, inclusiveInt } from '../../shared/src/determinism/rng.ts';

const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;

describe('action catalog (19 §19.1–19.8)', () => {
  test('OptionId hashes canonical actionId+params; distinct targets/recipes never collide', () => {
    const a = optionId('eat_bread', { source: { kind: 'family', id: 'f001' } });
    const b = optionId('eat_bread', { source: { kind: 'family', id: 'f001' } });
    const c = optionId('eat_bread', { source: { kind: 'family', id: 'f002' } });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    const forge1 = optionId('forge_item', { placeId: 'forge', source: { kind: 'agent', id: 'a070' },
      output: { kind: 'agent', id: 'a070' }, toolId: null, contractId: null, recipe: 'tool' });
    const forge2 = optionId('forge_item', { placeId: 'forge', source: { kind: 'agent', id: 'a070' },
      output: { kind: 'agent', id: 'a070' }, toolId: null, contractId: null, recipe: 'axe' });
    expect(forge1).not.toBe(forge2);
  });

  test('parameter validation rejects unknown keys and wrong types before commit', () => {
    expect(validateActionParams('eat_bread', { source: { kind: 'agent', id: 'a001' } }).ok).toBe(true);
    expect(validateActionParams('eat_bread', { source: { kind: 'agent', id: 'a001' }, extra: 1 }).ok).toBe(false);
    expect(validateActionParams('eat_bread', {}).ok).toBe(false);
    expect(validateActionParams('nope', {}).ok).toBe(false);
  });

  test('preconditions reject illegal states (no ActionApplied violation)', () => {
    const dead = { ...core.agents.a001!, alive: false };
    expect(applyActionChoice(dead, { actionId: 'eat_bread', params: { source: { kind: 'agent', id: 'a001' } } }).ok).toBe(false);
    expect(applyActionChoice(core.agents.a001!, { actionId: 'eat_bread', params: { source: { kind: 'agent', id: 'a001' } } }).ok).toBe(true);
  });

  test('travel is not duration; fixed/range durations exact; worn tool doubles duration at start', () => {
    expect(durationFor('rest_idle', null)).toBe(1);
    expect(durationFor('care_patient', null)).toBe(2);
    expect(toolWearMultiplier(0.1)).toBe(2);
    expect(toolWearMultiplier(0.5)).toBe(1);
    const rng = createRngSubstream(['s', 0, 'test', null, 0]);
    const fixed = durationFor('care_patient', null, rng);
    expect(fixed).toBe(2);
    const ranged = durationFor('wander', null, rng);
    expect(ranged).toBeGreaterThanOrEqual(1);
  });

  test('rules-only baseline selects legal action for P0 survival/work/social actions', () => {
    for (const id of ['eat_bread', 'sleep', 'rest_idle', 'farm_field', 'visit_tavern', 'chat', 'do_chores'] as const) {
      const choice = selectRulesOnlyAction(core.agents.a001!, id, { hunger: 80, energy: 20, loneliness: 80,
        curiosity: 20, boredom: 20, conscience: 30 });
      expect(choice).not.toBeNull();
      expect(choice!.actionId).toBe(id);
    }
  });

  test('RulePrior blends with model probabilities without changing legality', () => {
    const prior = { eat_bread: 0.8, sleep: 0.2 };
    const model = { eat_bread: 0.5, sleep: 0.5 };
    const blended = blendRulePrior(prior, model, 0.25);
    expect(blended.eat_bread!).toBeGreaterThan(model.eat_bread);
    expect(blended.sleep!).toBeLessThan(model.sleep);
    expect(blended.eat_bread! + blended.sleep!).toBeCloseTo(1, 6);
  });

  test('inclusive integer duration draw is deterministic', () => {
    const a = inclusiveInt(createRngSubstream(['s', 1, 'dur', null, 0]), 1, 3);
    const b = inclusiveInt(createRngSubstream(['s', 1, 'dur', null, 0]), 1, 3);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(1);
    expect(a).toBeLessThanOrEqual(3);
  });
});
