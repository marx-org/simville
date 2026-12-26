import { describe, expect, test } from 'bun:test';
import {
  VISITOR_NAMES, VISITOR_DEPARTURE_TICKS, VISITOR_RECORD_RETENTION_TICKS,
  ALLOWED_VISITOR_ACTIONS, FORBIDDEN_VISITOR_ACTIONS, PERSUASION_RANGE_M,
  spawnVisitor, needsApplicable, visitorActionAllowed, persuade, departVisitor,
  retainDepartedRecord, inPopulationScopes, visitorClaimOriginAllowed,
} from '../src/sim/visitors.ts';
import {
  SOURCE_STORY_HOOKS, allHooksHaveMaterialsControlAndWindow, allHooksHaveValidProtocol,
  pendulumSpin, testWell, batheRiver, conceptionProbabilityAfterBathing, canJudgeImmediately,
} from '../src/sim/trials.ts';
import {
  demonstrateMajorityFalseBelief, demonstrateKnowledgeExtinction,
  demonstrateAltarAgainstPriest, demonstrateBeingFadeAndPriestArrival,
} from '../src/sim/scenarios.ts';

describe('T-VISITOR supernatural visitors (06 §6.9)', () => {
  test('spawn: one angel Rafael and one demon Bartmäus, caps enforced', () => {
    const angel = spawnVisitor('angel', 'gate-south', 0, { angels: 0, demons: 0 });
    expect(angel).not.toBeNull();
    expect(angel!.name).toBe('Rafael');
    expect(angel!.kind).toBe('angel');
    expect(VISITOR_NAMES).toEqual({ angel: 'Rafael', demon: 'Bartmäus' });

    // At most one live angel.
    expect(spawnVisitor('angel', 'gate-north', 1, { angels: 1, demons: 0 })).toBeNull();
    expect(spawnVisitor('demon', 'gate-north', 1, { angels: 0, demons: 1 })).toBeNull();
    const demon = spawnVisitor('demon', 'gate-north', 1, { angels: 0, demons: 0 });
    expect(demon!.name).toBe('Bartmäus');
  });

  test('no food/death/reproduction/material identity: age null, no family, zero cash/stock', () => {
    const v = spawnVisitor('angel', 'gate-south', 0, { angels: 0, demons: 0 })!;
    expect(v.age).toBeNull();
    expect(v.naturalDeathTick).toBeNull();
    expect(v.familyId).toBeNull();
    expect(v.parents).toEqual([]);
    expect(v.guardians).toEqual([]);
    expect(v.cashPfennig).toBe(0);
    expect(v.hiddenCashPfennig).toBe(0);
    expect(v.inventory).toEqual([]);
    // Core body stats are inert placeholders; UI marks them not applicable.
    expect(v.core).toEqual({ hunger: 0, energy: 100, health: 100, warmth: 100 });
    expect(needsApplicable(v)).toEqual({ body: false, age: false, social: true });
    // Social/curiosity usable; angel empathy/piety high, demon opposite.
    expect(v.social.empathy).toBe(0.95);
    expect(v.social.piety).toBe(0.95);
    const demon = spawnVisitor('demon', 'g', 0, { angels: 0, demons: 0 })!;
    expect(demon.social.empathy).toBe(0.05);
    expect(demon.social.temper).toBe(0.8);
  });

  test('visitors never enter food/death/reproduction/material-action option sets', () => {
    const v = spawnVisitor('angel', 'g', 0, { angels: 0, demons: 0 })!;
    // Allowed set exactly wander/chat/gossip/tell_hypothesis/observe_closely/explore_edge/rest_idle/persuade.
    expect([...ALLOWED_VISITOR_ACTIONS]).toEqual(['wander', 'chat', 'gossip', 'tell_hypothesis', 'observe_closely', 'explore_edge', 'rest_idle', 'persuade']);
    for (const action of ALLOWED_VISITOR_ACTIONS) {
      expect(visitorActionAllowed(v, action)).toBe(true);
    }
    // Forbidden: eating, voting, trading, working, marrying, conceiving, material tests, wishes, death.
    for (const action of FORBIDDEN_VISITOR_ACTIONS) {
      expect(visitorActionAllowed(v, action)).toBe(false);
      expect((ALLOWED_VISITOR_ACTIONS as readonly string[]).includes(action)).toBe(false);
    }
    const material = ['eat', 'cook', 'forage', 'hunt', 'vote', 'trade', 'work', 'marry', 'conceive', 'run_material_test', 'grant_wish', 'die_naturally'];
    for (const action of material) {
      expect(visitorActionAllowed(v, action)).toBe(false);
    }
    // Departed visitors have no option set at all.
    const gone = { ...v, presence: 'departed' as const };
    expect(visitorActionAllowed(gone, 'wander')).toBe(false);
  });

  test('persuade: living villager target within 20m, once per day, mood-only effects', () => {
    const angel = spawnVisitor('angel', 'g', 0, { angels: 0, demons: 0 })!;
    const villager = { id: 'a001', alive: true, kind: 'villager' as const, distanceM: 10 };

    const gift = persuade(angel, villager, 10, 'gift_food');
    expect(gift.ok).toBe(true);
    expect(gift.mood).toBe('joy'); // mood only — no Light/Shadow/resource/health change
    expect(gift.suggestion).toBe('gift_food');

    const comfort = persuade(gift.visitor, { ...villager, distanceM: PERSUASION_RANGE_M }, 34, 'comfort');
    expect(comfort.mood).toBe('calm');

    // Once per visitor per day: 23 ticks after the stamped persuasion.
    const second = persuade(comfort.visitor, villager, 57, 'gift_food');
    expect(second.ok).toBe(false);
    expect(second.errors).toContain('PERSUASION_DAILY_LIMIT');
    expect(second.visitor.lastPersuasionFrame).toBe(34); // rejected: no stamp
    // Next day allowed again.
    expect(persuade(comfort.visitor, villager, 58, 'comfort').ok).toBe(true);

    // Dead target, non-villager target, out of range → rejected.
    const v = comfort.visitor;
    expect(persuade(v, { ...villager, alive: false }, 100, 'gift_food').errors).toContain('TARGET_DEAD');
    expect(persuade(v, { ...villager, kind: 'visitor' }, 125, 'gift_food').errors).toContain('TARGET_NOT_VILLAGER');
    expect(persuade(v, { ...villager, distanceM: 21 }, 150, 'gift_food').errors).toContain('TARGET_UNREACHABLE');
    // Angel cannot suggest demon suggestions and vice versa.
    expect(persuade(v, villager, 175, 'steal').errors).toContain('SUGGESTION_KIND_MISMATCH');
    const demon = spawnVisitor('demon', 'g', 0, { angels: 0, demons: 0 })!;
    const steal = persuade(demon, villager, 300, 'steal');
    expect(steal.mood).toBe('anger');
    expect(persuade(steal.visitor, villager, 400, 'refuse_tax').mood).toBe('suspicion');
  });

  test('depart after 7 days: AgentDeparted, alive kept, value exported once, no estate', () => {
    const v = spawnVisitor('angel', 'g', 100, { angels: 0, demons: 0 })!;
    // Not yet due.
    expect(departVisitor(v, 100 + VISITOR_DEPARTURE_TICKS - 1).event).toBeNull();
    const due = departVisitor(v, 100 + VISITOR_DEPARTURE_TICKS);
    expect(due.event).not.toBeNull();
    expect(due.event!.kind).toBe('AgentDeparted'); // not death
    expect(due.event!.estateProcessed).toBe(false);
    expect(due.event!.bereavement).toBe(false);
    expect(due.event!.carriedValueExported).toBe(true);
    expect(due.visitor.presence).toBe('departed');
    expect(due.visitor.alive).toBe(true); // departure is not death
    expect(due.visitor.jobsCancelled).toBe(true);
    // Second departure: no duplicate export/event.
    expect(departVisitor(due.visitor, 100 + VISITOR_DEPARTURE_TICKS + 10).event).toBeNull();

    // Departed records retained 30 days without processing.
    expect(retainDepartedRecord({ departedFrame: 100 + VISITOR_DEPARTURE_TICKS }, 100 + VISITOR_DEPARTURE_TICKS + VISITOR_RECORD_RETENTION_TICKS)).toBe(true);
    expect(retainDepartedRecord({ departedFrame: 0 }, VISITOR_RECORD_RETENTION_TICKS + 1)).toBe(false);
  });

  test('population scopes count villagers only; claims limited to witnessed/told/introduced', () => {
    expect(inPopulationScopes({ kind: 'villager' })).toBe(true);
    expect(inPopulationScopes({ kind: 'visitor' })).toBe(false);
    expect(visitorClaimOriginAllowed('observation')).toBe(true);
    expect(visitorClaimOriginAllowed('told')).toBe(true);
    expect(visitorClaimOriginAllowed('tradition')).toBe(true);
    // Never hidden-law knowledge.
    expect(visitorClaimOriginAllowed('hidden_law')).toBe(false);
    expect(visitorClaimOriginAllowed('authored')).toBe(false);
  });
});

describe('T-VISITOR source-story hooks and negative controls (21 §21.10)', () => {
  test('every source-story claim has valid predicates/action/material/control/protocol', () => {
    expect(SOURCE_STORY_HOOKS).toHaveLength(9);
    expect(allHooksHaveMaterialsControlAndWindow()).toBe(true);
    expect(allHooksHaveValidProtocol()).toBe(true);
    // Cohort protocols never accept the generic 2h verdict.
    for (const h of SOURCE_STORY_HOOKS) {
      if (!canJudgeImmediately(h.protocol)) expect(h.windowDays).toBeGreaterThan(0);
    }
  });

  test('pendulum spin does not reveal well truth', () => {
    // Spin is p=.5 independent of water condition: same draw sequence, same
    // spins whether the well is clean or bad — the function never reads truth.
    const seq = [0.2, 0.7, 0.1, 0.9, 0.4];
    let i = 0;
    const cleanRuns = seq.map(() => pendulumSpin(() => seq[i++]!));
    i = 0;
    const badRuns = seq.map(() => pendulumSpin(() => seq[i++]!));
    expect(cleanRuns).toEqual(badRuns);
    expect(cleanRuns).toEqual(['left', 'right', 'left', 'right', 'left']);

    // test_well samples the actual outcome model; spin alone reveals nothing.
    const leftClean = testWell('left', 'clean', 0.1);
    const leftBad = testWell('left', 'bad', 0.1);
    expect(leftClean.badWell).toBe(false); // clean water never bad
    expect(leftBad.badWell).toBe(true); // bad water + roll < .5
    expect(testWell('right', 'bad', 0.9).badWell).toBe(false); // roll above threshold
  });

  test('riverbank bathing never enters river and never manufactures pregnancy', () => {
    const bath = batheRiver();
    expect(bath.enteredRiver).toBe(false); // no body in river/solid geometry
    expect(bath.healthDelta).toBe(1);
    expect(bath.warmthDelta).toBe(-5);
    // False tradition: conception baseline unchanged by bathing context.
    expect(conceptionProbabilityAfterBathing()).toBe(0.25);
    expect(conceptionProbabilityAfterBathing(0.3)).toBe(0.3); // caller baseline passes through
  });
});

describe('T-VISITOR forced emergence scenarios (06 §6.9, 13 §13.8)', () => {
  test('majority false belief demonstrated from patch + commands', () => {
    const r = demonstrateMajorityFalseBelief('seed-1', 40);
    expect(r.truth).toBe('false'); // analytic evaluator classifies the holders' claim false
    expect(r.holders).toBe(40);
    expect(r.falseBelievers).toBe(40);
    expect(r.falseShare).toBe(1);
    expect(r.majorityFalse).toBe(true);
  });

  test('knowledge extinction demonstrated once; archives cannot restore; rediscovery works', () => {
    const r = demonstrateKnowledgeExtinction('seed-2');
    expect(r.lostEmitted).toBe(true);
    expect(r.lostCount).toBe(1); // exactly once
    expect(r.archiveRestoresPredicates).toBe(false); // chronicle stories only
    expect(r.rediscovered).toBe(true);
  });

  test('altar against priest vote passes and builds', () => {
    const r = demonstrateAltarAgainstPriest();
    expect(r.priestOpposed).toBe(true);
    expect(r.forCount).toBe(60);
    expect(r.againstCount).toBe(52); // 51 villagers + the priest, all against
    expect(r.passed).toBe(true);
    expect(r.built).toBe(true);
  });

  test('being fade and priest arrival demonstrated from genesis patch + commands', () => {
    const r = demonstrateBeingFadeAndPriestArrival();
    expect(r.vanished).toBe(true);
    expect(r.fadeVisible).toBe(true);
    expect(r.fadeRecord!.altarRemains).toBe(true); // visible ruin + chronicle
    expect(r.fadeRecord!.chronicleEntry).toContain('faded');
    expect(r.priestArrived).toBe(true);
    expect(r.oldPriestRetired).toBe(true);
  });
});
