import { describe, expect, test } from 'bun:test';
import {
  inheritTemperament, drawLifespan, validateNaturalDeath, CHILD_TRAIT_MUTATION,
  settleEstate, livingHeirs, type Estate, type EstateClaim,
  validateMarriage, resolveGuardian, proposalExpired, applyMerge,
  type MarriageAgent, type MergeFamily, type MergeHouse, type HouseholdProposal,
  canReserveBirthSlot, validateConception, pregnancyAfterParentDeath, handleHousingLossBeforeBirth,
  canAct, canEat, canReproduce, canDieOfVillageRules, canProvideCare,
  applyHouseEvent, HOUSE_WEDDING_DECOR_DAYS, HOUSE_DEATH_RIBBON_DAYS, type HouseVisual,
} from '../src/sim/lifecycle.ts';
import { createGenesis } from '../../shared/src/genesis.ts';

const fullTraits = (v: number, ar: number) => ({
  curiosity: v, anxiety: v, sociability: v, stubbornness: v,
  empathy: v, boldness: v, piety: v, temper: v, authorityRespect: ar, fearlessness: v,
});

describe('T-LIFE inheritance and lifespans (06 §6.3)', () => {
  test('signed authorityRespect inherits negative through both parents', () => {
    const child = inheritTemperament(fullTraits(0.5, -0.74), fullTraits(0.5, -0.74), fullTraits(0, 0));
    expect(child.authorityRespect).toBeCloseTo(-0.74, 9);
    const mixed = inheritTemperament(fullTraits(0.5, -0.74), fullTraits(0.5, 0.2), fullTraits(0, 0));
    expect(mixed.authorityRespect).toBeCloseTo(-0.27, 9);
    // Mutation bounded ±0.08; clamps hold ordinary [0,1] and authorityRespect [−1,1].
    const maxed = inheritTemperament(fullTraits(0.98, 1), fullTraits(0.98, 1), fullTraits(CHILD_TRAIT_MUTATION, CHILD_TRAIT_MUTATION));
    expect(maxed.curiosity).toBe(1);
    expect(maxed.authorityRespect).toBe(1);
    const minned = inheritTemperament(fullTraits(0.02, -0.98), fullTraits(0.02, -0.98), fullTraits(-CHILD_TRAIT_MUTATION, -CHILD_TRAIT_MUTATION));
    expect(minned.curiosity).toBe(0);
    expect(minned.authorityRespect).toBe(-1);
  });

  test('CHILD_TRAIT_MUTATION is the documented ±0.08 bound', () => {
    expect(CHILD_TRAIT_MUTATION).toBe(0.08);
  });

  test('lifespan draws uniform 65–90, never below current age+1 for elders', () => {
    expect(drawLifespan(30, () => 0)).toBe(65);
    expect(drawLifespan(70, () => 0)).toBe(71); // max(65, age+1)
    expect(drawLifespan(20, () => 1)).toBe(90);
    for (const age of [0, 30, 65, 80]) {
      const ls = drawLifespan(age, () => 0.5);
      expect(ls).toBeGreaterThanOrEqual(Math.max(65, age + 1));
      expect(ls).toBeLessThanOrEqual(90);
    }
  });

  test('genesis elders never start with natural death tick already past', () => {
    const core = createGenesis({ seed: 'thecity-001', runLocale: 'en' }).core;
    for (const agent of Object.values(core.agents)) {
      // Elapsed hour at world start is 0; natural death tick ≤ 0 would already be past.
      expect(validateNaturalDeath(agent.naturalDeathTick, 0).ok).toBe(true);
      expect(agent.naturalDeathTick!).toBeGreaterThanOrEqual(agent.bornTick + 65 * 8640);
    }
  });
});

describe('T-LIFE estate settlement (20 §20.13)', () => {
  const claim = (id: string, kind: EstateClaim['kind'], amount: number, creationFrame = 0): EstateClaim =>
    ({ id, kind, amountPfennig: amount, creationFrame, creditor: kind === 'contractDebt' ? 'a050' : 'treasury' });

  const baseEstate = (over: Partial<Estate> = {}): Estate => ({
    id: 'est-1', decedentId: 'a001', frame: 100, cashPfennig: 0, claims: [],
    spouseId: null, childIds: [], sameFrameDeaths: [], status: 'open',
    payments: [], distribution: null, ...over,
  });

  test('fixture 1000 − tax100 − fine200 − debt300 → heirs receive 400', () => {
    const estate = baseEstate({
      cashPfennig: 1000,
      claims: [claim('c-debt', 'contractDebt', 300), claim('c-fine', 'fine', 200), claim('c-tax', 'tax', 100)],
      childIds: ['c1', 'c2'],
    });
    const settled = settleEstate(estate);
    const paid = settled.payments.reduce((a, p) => a + p.paidPfennig, 0);
    expect(paid).toBe(600);
    // Priority: tax → fine → contract debt, regardless of claim input order.
    expect(settled.payments.map((p) => p.claimId)).toEqual(['c-tax', 'c-fine', 'c-debt']);
    expect(settled.distribution!.recipient).toBe('children');
    const total = Object.values(settled.distribution!.shares).reduce((a, b) => a + b, 0);
    expect(total).toBe(400);
    expect(settled.distribution!.writtenOffPfennig).toBe(0);
    expect(settled.status).toBe('finalized');
  });

  test('fixture 150 cash vs tax 200 → treasury receives 150, 50 written off, heirs 0', () => {
    const estate = baseEstate({
      cashPfennig: 150,
      claims: [claim('c-tax', 'tax', 200)],
      childIds: ['c1'],
    });
    const settled = settleEstate(estate);
    expect(settled.payments).toEqual([{ claimId: 'c-tax', paidPfennig: 150, creditor: 'treasury' }]);
    expect(settled.distribution!.writtenOffPfennig).toBe(50);
    const total = Object.values(settled.distribution!.shares).reduce((a, b) => a + b, 0);
    expect(total).toBe(0);
    expect(settled.status).toBe('finalized');
  });

  test('equal integer child shares with remainder by child ID order', () => {
    const estate = baseEstate({ cashPfennig: 100, childIds: ['c3', 'c1', 'c2'] });
    const settled = settleEstate(estate);
    expect(settled.distribution!.shares).toEqual({ c1: 34, c2: 33, c3: 33 });
  });

  test('spouse inheritance excludes same-frame deaths; no mutual inheritance', () => {
    // Spouse died in the same frame → not a living heir; children inherit.
    const heirs1 = livingHeirs({ spouseId: 'sp', childIds: ['c1'], sameFrameDeaths: ['sp'] });
    expect(heirs1.spouse).toBeNull();
    expect(heirs1.children).toEqual(['c1']);
    // Both partners die together in separate estates: neither inherits from the other.
    const estateA = baseEstate({ id: 'estA', decedentId: 'pa', cashPfennig: 100, spouseId: 'pb', childIds: [], sameFrameDeaths: ['pb'] });
    const settledA = settleEstate(estateA);
    expect(settledA.distribution!.recipient).toBe('treasury'); // no living heir → treasury
    const estateB = baseEstate({ id: 'estB', decedentId: 'pb', cashPfennig: 100, spouseId: 'pa', childIds: [], sameFrameDeaths: ['pa'] });
    expect(settleEstate(estateB).distribution!.recipient).toBe('treasury');
  });

  test('claims of same priority settle by creation frame then claim ID; payment budget 64/frame', () => {
    const estate = baseEstate({
      cashPfennig: 300,
      claims: [
        claim('c-b', 'tax', 100, 5),
        claim('c-a', 'tax', 100, 5),
        claim('c-c', 'tax', 100, 3),
      ],
      childIds: [],
    });
    const settled = settleEstate(estate);
    expect(settled.payments.map((p) => p.claimId)).toEqual(['c-c', 'c-a', 'c-b']);
    expect(settled.payments).toHaveLength(3); // ≤ 64 budget
  });

  test('many claims respect the 64-payment-per-frame budget and persist unfinished state', () => {
    const claims = Array.from({ length: 70 }, (_, i) => claim(`c-${String(i).padStart(3, '0')}`, 'tax', 10, i));
    const estate = baseEstate({ cashPfennig: 100000, claims, childIds: [] });
    const settled = settleEstate(estate);
    expect(settled.payments.length).toBeLessThanOrEqual(64);
    if (settled.payments.length === 64) {
      expect(settled.status).toBe('open'); // unfinished estates persist for next frame
    }
  });
});

describe('T-LIFE marriage, guardians and merge fixtures (06 §6.8)', () => {
  const agent = (over: Partial<MarriageAgent> & { id: string }): MarriageAgent => ({
    alive: true, ageYears: 30, presence: 'resident', kind: 'villager',
    familyId: 'f1', houseId: 'h1', parentIds: [], childIds: [], spouseId: null,
    ...over,
  });

  const house = (over: Partial<MergeHouse> & { id: string }): MergeHouse => ({
    capacity: 4, occupied: 0, vacant: false, decay: 0.1, ...over,
  });

  test('marriage validation: age, alive, unmarried, affection, kinship, capacity, habitability', () => {
    const a = agent({ id: 'a1', houseId: 'h1' });
    const b = agent({ id: 'a2', houseId: 'h2' });
    const houses = { h1: house({ id: 'h1', vacant: true, capacity: 4 }), h2: house({ id: 'h2' }) };
    expect(validateMarriage(a, b, { affection: 0.6, destinationHouseId: 'h1', houses, residentsByHouse: {} }).ok).toBe(true);

    const minor = agent({ id: 'a3', ageYears: 17 });
    expect(validateMarriage(minor, b, { affection: 0.6, destinationHouseId: 'h1', houses, residentsByHouse: {} }).ok).toBe(false);

    const dead = agent({ id: 'a4', alive: false });
    expect(validateMarriage(dead, b, { affection: 0.6, destinationHouseId: 'h1', houses, residentsByHouse: {} }).ok).toBe(false);

    const married = agent({ id: 'a5', spouseId: 'x' });
    expect(validateMarriage(married, b, { affection: 0.6, destinationHouseId: 'h1', houses, residentsByHouse: {} }).ok).toBe(false);

    const lowAffection = agent({ id: 'a6' });
    expect(validateMarriage(lowAffection, b, { affection: 0.4, destinationHouseId: 'h1', houses, residentsByHouse: {} }).ok).toBe(false);

    // Parent/child pairing rejected.
    const parent = agent({ id: 'a7', childIds: ['a8'] });
    const child = agent({ id: 'a8', parentIds: ['a7'] });
    expect(validateMarriage(parent, child, { affection: 0.9, destinationHouseId: 'h1', houses, residentsByHouse: {} }).ok).toBe(false);

    // Siblings (shared parent) rejected.
    const sib1 = agent({ id: 'a9', parentIds: ['p'] });
    const sib2 = agent({ id: 'a10', parentIds: ['p'] });
    expect(validateMarriage(sib1, sib2, { affection: 0.9, destinationHouseId: 'h1', houses, residentsByHouse: {} }).ok).toBe(false);

    // Capacity: existing residents + movers + reserved pregnancies must fit.
    const full = agent({ id: 'a11' });
    expect(validateMarriage(full, b, {
      affection: 0.6, destinationHouseId: 'h1', houses,
      residentsByHouse: { h1: 4 }, reservedPregnanciesByHouse: { h1: 0 },
    }).ok).toBe(false);

    // Unhabitable destination (decay ≥ .8) rejected.
    const rotten = house({ id: 'h9', vacant: true, decay: 0.9 });
    expect(validateMarriage(agent({ id: 'a12' }), b, { affection: 0.6, destinationHouseId: 'h9', houses: { h9: rotten }, residentsByHouse: {} }).ok).toBe(false);
  });

  test('guardianship: living parents first; nearest adult kin; else appointed adult; else illegal', () => {
    const child = agent({ id: 'k1', ageYears: 10, parentIds: ['p1'] });
    const parent = agent({ id: 'p1', alive: true, familyId: 'f1' });
    const deadParent = agent({ id: 'p2', alive: false, familyId: 'f1' });
    const kin = agent({ id: 'k2', ageYears: 40, familyId: 'f1', parentIds: ['p1'] }); // adult kin
    const stranger = agent({ id: 's1', ageYears: 40, familyId: 'f9' });
    const agents: Record<string, MarriageAgent> = { k1: child, p1: parent, p2: deadParent, k2: kin, s1: stranger };
    expect(resolveGuardian(child, agents)).toBe('p1');
    const orphan = agent({ id: 'k3', ageYears: 10, parentIds: [] });
    expect(resolveGuardian(orphan, agents)).toBe('k2'); // nearest living adult kin by lineage/ID
    const nobody = agent({ id: 'k4', ageYears: 10, parentIds: [] });
    expect(resolveGuardian(nobody, {})).toBeNull(); // unguarded → no move/conception legal
  });

  test('proposal expires after 24 frames or on partner death', () => {
    const proposal: HouseholdProposal = {
      id: 'prop-1', partners: ['a1', 'a2'], createdFrame: 0, expiresFrame: 24,
      destinationHouseId: 'h1', movingAdultIds: ['a1', 'a2'], movingChildIds: [],
      consents: { a1: 'consent', a2: 'consent' }, guardianByChild: {}, dowryLotIds: [], status: 'pending',
    };
    expect(proposalExpired(proposal, 24, { a1: agent({ id: 'a1' }), a2: agent({ id: 'a2' }) })).toBe(false);
    expect(proposalExpired(proposal, 25, { a1: agent({ id: 'a1' }), a2: agent({ id: 'a2' }) })).toBe(true);
    expect(proposalExpired(proposal, 10, { a1: agent({ id: 'a1', alive: false }), a2: agent({ id: 'a2' }) })).toBe(true);
  });

  const family = (over: Partial<MergeFamily> & { id: string }): MergeFamily => ({
    houseId: 'h1', storePfennig: 0, memberIds: [], adultIds: [], ...over,
  });

  test('fixture: couple with two nonmoving parents transfers no parental store', () => {
    const input = {
      agents: {
        a1: agent({ id: 'a1', familyId: 'fa' }),
        a2: agent({ id: 'a2', familyId: 'fb' }),
      } as Record<string, MarriageAgent>,
      families: {
        fa: family({ id: 'fa', memberIds: ['a1', 'p1', 'p2'], adultIds: ['a1', 'p1', 'p2'], storePfennig: 500 }),
        fb: family({ id: 'fb', memberIds: ['a2', 'p3'], adultIds: ['a2', 'p3'], storePfennig: 300 }),
      } as Record<string, MergeFamily>,
      houses: { hNew: house({ id: 'hNew', vacant: true, capacity: 4 }) } as Record<string, MergeHouse>,
      proposal: {
        id: 'prop-1', partners: ['a1', 'a2'], createdFrame: 0, expiresFrame: 24,
        destinationHouseId: 'hNew', movingAdultIds: ['a1', 'a2'], movingChildIds: [],
        consents: { a1: 'consent', a2: 'consent' }, guardianByChild: {}, dowryLotIds: [], status: 'pending',
      } as HouseholdProposal,
      frame: 1,
      carriedPfennig: { a1: 20, a2: 30 },
    };
    const result = applyMerge(input);
    expect(result.ok).toBe(true);
    // Parental stores stay: p1/p2/p3 did not move.
    expect(result.families['fa']!.storePfennig).toBe(500);
    expect(result.families['fb']!.storePfennig).toBe(300);
    // Only personal carried property + agreed dowry transfer.
    expect(result.transfers.personalCarriedPfennig).toBe(50);
    expect(result.transfers.householdStoreTransferred).toBe(false);
    expect(result.families['fnew']!.memberIds).toContain('a1');
  });

  test('fixture: refused merge + vacant home → 2-person family, parents retain ownership', () => {
    // A flatmate refuses the transfer → that merge rejects with no partial transfer…
    const refuseInput = {
      agents: {
        a1: agent({ id: 'a1', familyId: 'fa' }),
        a2: agent({ id: 'a2', familyId: 'fb' }),
      } as Record<string, MarriageAgent>,
      families: {
        fa: family({ id: 'fa', memberIds: ['a1'], adultIds: ['a1'], storePfennig: 500 }),
        fb: family({ id: 'fb', memberIds: ['a2'], adultIds: ['a2'], storePfennig: 300 }),
      } as Record<string, MergeFamily>,
      houses: { hShared: house({ id: 'hShared', vacant: false, capacity: 4, occupied: 2 }) } as Record<string, MergeHouse>,
      proposal: {
        id: 'prop-2', partners: ['a1', 'a2'], createdFrame: 0, expiresFrame: 24,
        destinationHouseId: 'hShared', movingAdultIds: ['a1', 'a2'], movingChildIds: [],
        consents: { a1: 'consent', a2: 'consent', p1: 'refuse' }, guardianByChild: {}, dowryLotIds: [], status: 'pending',
      } as HouseholdProposal,
      frame: 1,
      carryingAdults: { hShared: ['p1'] },
      carriedPfennig: {},
    };
    const refused = applyMerge(refuseInput);
    expect(refused.ok).toBe(false);
    expect(refused.families['fa']!.storePfennig).toBe(500); // unchanged
    expect(refused.families['fb']!.storePfennig).toBe(300); // unchanged

    // …but the couple may still form a 2-person family in a vacant home; parents retain ownership.
    const vacantInput = {
      ...refuseInput,
      proposal: { ...(refuseInput.proposal), id: 'prop-3', destinationHouseId: 'hVacant', consents: { a1: 'consent' as const, a2: 'consent' as const } },
      houses: { hVacant: house({ id: 'hVacant', vacant: true, capacity: 4 }) },
    };
    const merged = applyMerge(vacantInput);
    expect(merged.ok).toBe(true);
    expect(merged.families['fnew']!.adultIds).toEqual(expect.arrayContaining(['a1', 'a2']));
    expect(merged.families['fa']!.storePfennig).toBe(500); // parents retain ownership
    expect(merged.families['fb']!.storePfennig).toBe(300);
  });

  test('fixture: no vacant/funded home leaves both original families unchanged', () => {
    const input = {
      agents: { a1: agent({ id: 'a1', familyId: 'fa' }), a2: agent({ id: 'a2', familyId: 'fb' }) } as Record<string, MarriageAgent>,
      families: {
        fa: family({ id: 'fa', memberIds: ['a1'], adultIds: ['a1'], storePfennig: 500 }),
        fb: family({ id: 'fb', memberIds: ['a2'], adultIds: ['a2'], storePfennig: 300 }),
      } as Record<string, MergeFamily>,
      houses: {} as Record<string, MergeHouse>,
      proposal: {
        id: 'prop-4', partners: ['a1', 'a2'], createdFrame: 0, expiresFrame: 24,
        destinationHouseId: null, movingAdultIds: ['a1', 'a2'], movingChildIds: [],
        consents: { a1: 'consent', a2: 'consent' }, guardianByChild: {}, dowryLotIds: [], status: 'pending',
      } as HouseholdProposal,
      frame: 1,
      carriedPfennig: {},
    };
    const result = applyMerge(input);
    expect(result.ok).toBe(false);
    expect(result.families).toEqual(input.families); // deep-unchanged
    expect(result.transfers.personalCarriedPfennig).toBe(0);
  });

  test('moving children require a recorded living guardian', () => {
    const input = {
      agents: {
        a1: agent({ id: 'a1', familyId: 'fa' }), a2: agent({ id: 'a2', familyId: 'fb' }),
        k1: agent({ id: 'k1', ageYears: 8, familyId: 'fa', parentIds: [] }),
      } as Record<string, MarriageAgent>,
      families: {
        fa: family({ id: 'fa', memberIds: ['a1', 'k1'], adultIds: ['a1'], storePfennig: 100 }),
        fb: family({ id: 'fb', memberIds: ['a2'], adultIds: ['a2'], storePfennig: 100 }),
      } as Record<string, MergeFamily>,
      houses: { hNew: house({ id: 'hNew', vacant: true, capacity: 6 }) } as Record<string, MergeHouse>,
      proposal: {
        id: 'prop-5', partners: ['a1', 'a2'], createdFrame: 0, expiresFrame: 24,
        destinationHouseId: 'hNew', movingAdultIds: ['a1', 'a2'], movingChildIds: ['k1'],
        consents: { a1: 'consent', a2: 'consent' }, guardianByChild: {}, // no guardian recorded
        dowryLotIds: [], status: 'pending',
      } as HouseholdProposal,
      frame: 1,
      carriedPfennig: {},
    };
    const result = applyMerge(input);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/guardian/i);
  });
});

describe('T-LIFE births, population slots and housing loss (06 §6.3)', () => {
  test('conception reserves a future population slot; existing pregnancies never deleted', () => {
    expect(canReserveBirthSlot(140, 9)).toBe(true); // 149 ≤ 150
    expect(canReserveBirthSlot(140, 10)).toBe(true); // 150 ≤ 150 cap
    expect(canReserveBirthSlot(141, 10)).toBe(false); // over cap → new attempts wait
  });

  test('conception validation: mother 18–45, health ≥60, hunger <80, consent, no concurrent pregnancy', () => {
    const base = {
      motherAge: 30, motherHealth: 80, motherHunger: 20,
      fatherHealth: 90, fatherHunger: 10,
      bothConsent: true, motherPregnant: false, capacityOk: true,
      livingCount: 100, pendingPregnancies: 0,
    };
    expect(validateConception(base).ok).toBe(true);
    expect(validateConception({ ...base, motherAge: 17 }).ok).toBe(false);
    expect(validateConception({ ...base, motherAge: 46 }).ok).toBe(false);
    expect(validateConception({ ...base, motherHealth: 59 }).ok).toBe(false);
    expect(validateConception({ ...base, fatherHunger: 80 }).ok).toBe(false);
    expect(validateConception({ ...base, bothConsent: false }).ok).toBe(false);
    expect(validateConception({ ...base, motherPregnant: true }).ok).toBe(false);
    expect(validateConception({ ...base, capacityOk: false }).ok).toBe(false);
    expect(validateConception({ ...base, livingCount: 141, pendingPregnancies: 10 }).ok).toBe(false);
  });

  test('mother death aborts pregnancy; father death does not', () => {
    const pregnancy = { motherId: 'm', fatherId: 'f', conceivedTick: 0, dueTick: 6480 };
    expect(pregnancyAfterParentDeath(pregnancy, 'm').aborted).toBe(true);
    expect(pregnancyAfterParentDeath(pregnancy, 'f').aborted).toBe(false);
  });

  test('future birth retained if home lost: displaced to shelter, never discarded', () => {
    const result = handleHousingLossBeforeBirth({ familyId: 'f1', dueTick: 6480, shelterId: 'shelter-1' });
    expect(result.keepNewborn).toBe(true);
    expect(result.displaced).toBe(true);
    expect(result.shelterId).toBe('shelter-1');
    expect(result.dueTick).toBe(6480); // scheduled birth never discarded to fit a target
  });
});

describe('T-LIFE dead/departed/visitor guards (06 §6.3/6.9)', () => {
  const villager = { alive: true, presence: 'resident' as const, kind: 'villager' as const, diedTick: null };
  const dead = { alive: false, presence: 'resident' as const, kind: 'villager' as const, diedTick: 50 };
  const departed = { alive: true, presence: 'departed' as const, kind: 'villager' as const, diedTick: null };
  const angel = { alive: true, presence: 'resident' as const, kind: 'angel' as const, diedTick: null };
  const demon = { alive: true, presence: 'resident' as const, kind: 'demon' as const, diedTick: null };

  test('dead agents never act or move in following steps', () => {
    expect(canAct(dead).ok).toBe(false);
    expect(canEat(dead).ok).toBe(false);
    expect(canReproduce(dead).ok).toBe(false);
  });

  test('departed agents never act', () => {
    expect(canAct(departed).ok).toBe(false);
    expect(canEat(departed).ok).toBe(false);
  });

  test('supernatural visitors never act, eat, die of village rules or reproduce', () => {
    for (const visitor of [angel, demon]) {
      expect(canAct(visitor).ok).toBe(false);
      expect(canEat(visitor).ok).toBe(false);
      expect(canReproduce(visitor).ok).toBe(false);
      expect(canDieOfVillageRules(visitor).ok).toBe(false);
      expect(canProvideCare(visitor).ok).toBe(false);
    }
  });

  test('ordinary living residents pass all guards', () => {
    expect(canAct(villager).ok).toBe(true);
    expect(canEat(villager).ok).toBe(true);
    expect(canReproduce(villager).ok).toBe(true);
    expect(canDieOfVillageRules(villager).ok).toBe(true);
    expect(canProvideCare(villager).ok).toBe(true);
  });
});

describe('T-LIFE house visual state and repaint triggers (06 §6.2)', () => {
  const baseHouse = (): HouseVisual => ({
    level: 1, paint: 'timber', weddingDecorUntilTick: null, deathRibbonUntilTick: null,
    decay: 0.5, nailsInstalled: 30, heatedUntilFrame: null, festivalGarlandUntilTick: null, history: [],
  });

  test('repaint trigger: 2 nails + 1 wood + 200 pfennig to a consenting contractor', () => {
    const result = applyHouseEvent(baseHouse(), {
      kind: 'repaint', frame: 10, agentIds: ['a1'],
      nailsAvailable: 2, woodAvailable: 1, coinAvailable: 200, newPaint: 'ochre', contractorConsent: true,
    });
    expect(result.ok).toBe(true);
    expect(result.house.paint).toBe('ochre');
    expect(result.house.nailsInstalled).toBe(28);
    expect(result.house.history.at(-1)).toEqual({ frame: 10, kind: 'repaint', agentIds: ['a1'] });
  });

  test('repaint without contractor consent or funds fails without mutation', () => {
    const house = baseHouse();
    const refused = applyHouseEvent(house, {
      kind: 'repaint', frame: 10, agentIds: ['a1'],
      nailsAvailable: 5, woodAvailable: 5, coinAvailable: 0, newPaint: 'red', contractorConsent: false,
    });
    expect(refused.ok).toBe(false);
    expect(refused.house.paint).toBe('timber');
    expect(refused.house.nailsInstalled).toBe(30);
  });

  test('repair consumes 2 nails + 2 wood and lowers decay by .15', () => {
    const result = applyHouseEvent(baseHouse(), { kind: 'repair', frame: 5, agentIds: ['a1'], nailsAvailable: 4, woodAvailable: 4 });
    expect(result.ok).toBe(true);
    expect(result.house.decay).toBeCloseTo(0.35, 9);
    expect(result.house.nailsInstalled).toBe(28);
  });

  test('extension raises level up to 3 only; capacity follows', () => {
    let house = baseHouse();
    for (let i = 0; i < 2; i++) {
      const r = applyHouseEvent(house, { kind: 'extend', frame: i, agentIds: ['a1'], nailsAvailable: 20, woodAvailable: 40, coinAvailable: 1000 });
      expect(r.ok).toBe(true);
      house = r.house;
    }
    expect(house.level).toBe(3);
    const beyond = applyHouseEvent(house, { kind: 'extend', frame: 9, agentIds: ['a1'], nailsAvailable: 20, woodAvailable: 40, coinAvailable: 1000 });
    expect(beyond.ok).toBe(false);
  });

  test('wedding decor 7 days, death ribbon 30 days; history keeps last 100', () => {
    const wed = applyHouseEvent(baseHouse(), { kind: 'wedding', frame: 100, agentIds: ['a1', 'a2'] });
    expect(wed.house.weddingDecorUntilTick).toBe(100 + HOUSE_WEDDING_DECOR_DAYS * 24);
    const death = applyHouseEvent(baseHouse(), { kind: 'death', frame: 100, agentIds: ['a1'] });
    expect(death.house.deathRibbonUntilTick).toBe(100 + HOUSE_DEATH_RIBBON_DAYS * 24);
    let many = baseHouse();
    for (let i = 0; i < 120; i++) {
      many = applyHouseEvent(many, { kind: 'repair', frame: i, agentIds: ['a1'], nailsAvailable: 999, woodAvailable: 999 }).house;
    }
    expect(many.history).toHaveLength(100);
  });
});
