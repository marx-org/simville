import { CONTENT_VERSION, loadContentBundle } from './content.ts';
import { createRngSubstream, inclusiveInt, shuffleDescending, uniformUnit, rngKeyDigest } from './determinism/rng.ts';
import { coreStateHash } from './determinism/hash.ts';
import { assertValidContract } from './validate.ts';
import { CONTRACT_SCHEMAS, type SchemaNode } from './generated/schemas.ts';
import { buildLayout } from './content/layout.ts';

export type GenesisInput = { seed: string; runLocale: 'en' | 'pl' };
export type GenesisError = Error & { code: string };

const pad3 = (n: number) => String(n).padStart(3, '0');
const TICKS_PER_YEAR = 8640;
const SUBUNIT_SCALE = 8;

function fail(code: string, message: string): never {
  const err = new Error(`${code}: ${message}`) as GenesisError;
  err.code = code;
  throw err;
}

const TRAIT_KEYS = ['curiosity', 'anxiety', 'sociability', 'stubbornness', 'empathy',
  'boldness', 'piety', 'temper', 'authorityRespect', 'fearlessness'] as const;
// 20 §20.14: differentiation vector over the full temperament, centered per trait axis
// (0.5 for [0,1] traits, 0 for signed authorityRespect) and including signed authority respect.
const DIFF_TRAITS = TRAIT_KEYS;

const diffVector = (traits: Record<string, number>): number[] =>
  DIFF_TRAITS.map((k) => traits[k]! - (k === 'authorityRespect' ? 0 : 0.5));

const cosineDistance = (a: number[], b: number[]): number => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return 1 - dot / Math.sqrt(na * nb);
};

/** 20 §20.14 deterministic genesis; locale is creation-time only and never an RNG salt. */
export function createGenesis({ seed, runLocale }: GenesisInput): {
  core: CoreState; contentVersion: string; digest: string;
} {
  if (seed !== 'thecity-001' && seed !== 'thecity-002' && seed !== 'thecity-003') {
    fail('GENESIS_INVALID', `unsupported seed ${seed}`);
  }
  if (runLocale !== 'en' && runLocale !== 'pl') fail('GENESIS_INVALID', `unsupported runLocale ${runLocale}`);

  const bundle = loadContentBundle();
  const pack = bundle.files['genesis-pack.json'] as any;
  const laws = bundle.files['hidden_laws.json'] as { id: string; when: unknown; effect: unknown }[];
  const traditions = bundle.files['traditions.json'] as any;
  const { layout } = buildLayout(seed);
  const houseById = Object.fromEntries(layout.places.filter((p) => p.kind === 'house').map((p) => [p.id, p]));
  const rng0 = <T>(namespace: string, local: string | number | null, ordinal = 0) =>
    createRngSubstream([seed, 0, namespace, local, ordinal]);

  const agentIds = Array.from({ length: 140 }, (_, i) => `a${pad3(i + 1)}`);
  const familyIds = Array.from({ length: 50 }, (_, i) => `f${pad3(i + 1)}`);
  const houseIds = Array.from({ length: 60 }, (_, i) => `h${pad3(i + 1)}`);
  const plotIds = Array.from({ length: 48 }, (_, i) => `p${pad3(i + 1)}`);

  // Family membership (20 §20.14): 18x4, 10x3, 16x2, 6x1 = 140.
  const familyOf: Record<string, string> = {};
  const membersOf: Record<string, string[]> = Object.fromEntries(familyIds.map((f) => [f, []]));
  for (let i = 0; i < 44; i++) {
    const f = familyIds[i]!;
    membersOf[f]!.push(agentIds[2 * i]!, agentIds[2 * i + 1]!);
  }
  for (let i = 44; i < 50; i++) membersOf[familyIds[i]!]!.push(agentIds[i + 44]!); // a089..a094
  for (let i = 0; i < 18; i++) membersOf[familyIds[i]!]!.push(agentIds[94 + i]!); // a095..a112 elders
  for (let i = 0; i < 28; i++) membersOf[familyIds[i]!]!.push(agentIds[112 + i]!); // a113..a140 children
  for (const [f, members] of Object.entries(membersOf)) for (const a of members) familyOf[a] = f;

  // Gender (70m/70f): pairs M/F, singles 3M/3F, elders and children alternate from male.
  const genderOf: Record<string, 'm' | 'f'> = {};
  for (let i = 0; i < 44; i++) {
    genderOf[agentIds[2 * i]!] = 'm';
    genderOf[agentIds[2 * i + 1]!] = 'f';
  }
  ['a089', 'a090', 'a091'].forEach((a) => { genderOf[a] = 'm'; });
  ['a092', 'a093', 'a094'].forEach((a) => { genderOf[a] = 'f'; });
  for (let i = 0; i < 18; i++) genderOf[agentIds[94 + i]!] = i % 2 === 0 ? 'm' : 'f';
  for (let i = 0; i < 28; i++) genderOf[agentIds[112 + i]!] = i % 2 === 0 ? 'm' : 'f';

  // Canonical names: surnames cycle in seed-shuffled order; unique given name within surname.
  const surnames = shuffleDescending(pack.names.surnames as string[], rng0('genesis:surnames', null));
  const usedFull = new Set<string>();
  const nameOf: Record<string, string> = {};
  for (const f of familyIds) {
    const idx = Number(f.slice(1)) - 1;
    const surname = surnames[idx % surnames.length]!;
    for (const a of membersOf[f]!) {
      const pool = shuffleDescending(pack.names[genderOf[a]! === 'm' ? 'male' : 'female'] as string[],
        rng0('genesis:given', f, genderOf[a] === 'm' ? 0 : 1));
      const given = pool.find((g) => !usedFull.has(`${g} ${surname}`));
      if (!given) fail('GENESIS_INVALID', `no unique name for ${a} in ${surname}`);
      usedFull.add(`${given} ${surname}`);
      nameOf[a] = `${given} ${surname}`;
    }
  }

  const rolesDoc = bundle.files['roles.json'] as any;
  const roleMap = rolesDoc.roles as { id: string; workerRange: [number, number]; actions: string[] }[];
  const roleOfWorker = (n: number): string =>
    roleMap.find((r) => n >= r.workerRange[0] && n <= r.workerRange[1])?.id ?? 'dependent';
  const workplaceOf = (id: string, role: string): string | null => {
    if (role === 'farmer') {
      const family = familyOf[id]!;
      const ownPlots = plotIds.filter((p) => {
        const owner = 1 + ((Number(p.slice(1)) - 1) % 28);
        return familyIds[owner - 1] === family && Number(p.slice(1)) <= 40;
      });
      return ownPlots[0] ?? null;
    }
    const sites: Record<string, string> = {
      woodcutter: 'forest', charcoal_burner: 'kiln', miner: 'mine', smith: 'forge',
      baker: 'bakery', innkeeper: 'tavern', priest: 'church', merchant: 'market',
      night_watchman: 'council', healer: 'healer', clerk: 'council',
    };
    return sites[role] ?? null;
  };

  const TRAITS = pack.traits;
  const traitKeys = TRAIT_KEYS;
  const adultsTraits: Record<string, Record<string, number>> = {};
  const aptitudesOf: Record<string, Record<string, number>> = {};
  const existingVectors: number[][] = [];
  const agents: Record<string, AgentCore> = {};

  for (let index = 0; index < agentIds.length; index++) {
    const id = agentIds[index]!;
    const num = index + 1;
    const family = familyOf[id]!;
    const child = num >= 113;
    const elder = num >= 95 && num <= 112;
    const worker = num <= 94;
    const role = worker ? roleOfWorker(num) : 'dependent';

    // Age + surviving lifespan from max(65, age+1)..90 (06 §6.3).
    const ageRange: [number, number] = child ? pack.ages.children : elder ? pack.ages.elders
      : num <= 56 ? pack.ages.parentsOfChildren : pack.ages.otherWorkers;
    const age = inclusiveInt(rng0('genesis:age', id), ageRange[0], ageRange[1]);
    const bornTick = -(age * TICKS_PER_YEAR + inclusiveInt(rng0('genesis:born', id), 0, TICKS_PER_YEAR - 1));
    const lifespan = inclusiveInt(rng0('genesis:lifespan', id), Math.max(65, age + 1), 90);
    const naturalDeathTick = bornTick + lifespan * TICKS_PER_YEAR;
    if (naturalDeathTick <= 0) fail('GENESIS_INVALID', `${id}: natural death already past`);

    // Traits + cosine differentiation; bounded retries per actor never shift other actors.
    const traits: Record<string, number> = {};
    const parentIds = child ? [membersOf[family]![0]!, membersOf[family]![1]!] : elder ? [membersOf[family]![0]!] : [];
    let accepted = false;
    let bestDistance = 0;
    for (let candidate = 0; candidate < TRAITS.maxCandidateAttempts; candidate++) {
      for (const key of traitKeys) {
        const draw = uniformUnit(rng0(`genesis:trait:${key}`, id, candidate));
        if (key === 'authorityRespect') {
          const base = parentIds.length === 2
            ? (adultsTraits[parentIds[0]!]![key]! + adultsTraits[parentIds[1]!]![key]!) / 2
            : worker ? -1 + 2 * draw : 0.5;
          const v = child ? base + (draw * 2 - 1) * TRAITS.childMutation : -1 + 2 * draw;
          traits[key] = Math.max(-1, Math.min(1, v));
        } else if (key === 'fearlessness') {
          traits[key] = 1 - traits.anxiety!;
        } else if (child && parentIds.length === 2) {
          const base = (adultsTraits[parentIds[0]!]![key]! + adultsTraits[parentIds[1]!]![key]!) / 2;
          traits[key] = Math.max(TRAITS.adultOrdinary[0], Math.min(TRAITS.adultOrdinary[1],
            base + (draw * 2 - 1) * TRAITS.childMutation));
        } else {
          traits[key] = TRAITS.adultOrdinary[0] +
            draw * (TRAITS.adultOrdinary[1] - TRAITS.adultOrdinary[0]);
        }
      }
      const vector = diffVector(traits);
      bestDistance = Math.max(bestDistance, Math.min(...existingVectors.map((v) => cosineDistance(vector, v))));
      if (existingVectors.every((v) => cosineDistance(vector, v) >= TRAITS.minCosineDistance)) {
        accepted = true;
        break;
      }
    }
    if (!accepted) {
      fail('GENESIS_INVALID', `${id}: cosine distance >= ${TRAITS.minCosineDistance} unattainable in ${TRAITS.maxCandidateAttempts} candidates (best=${bestDistance.toFixed(5)})`);
    }
    existingVectors.push(diffVector(traits));
    if (worker || elder) adultsTraits[id] = traits;

    // Skills/aptitudes (primary .5, other .2; aptitudes uniform [.2,.8]).
    const skills: Record<string, number> = {};
    const aptitudes: Record<string, number> = {};
    for (const r of roleMap) {
      skills[r.id] = r.id === role ? rolesDoc.skillPrimary : rolesDoc.skillOther;
      aptitudes[r.id] = child && parentIds.length === 2
        ? Math.max(0.2, Math.min(0.8,
          (aptitudesOf[parentIds[0]!]?.[r.id] ?? 0.5) * 0.5 +
          (aptitudesOf[parentIds[1]!]?.[r.id] ?? 0.5) * 0.5 + (uniformUnit(rng0('genesis:aptitude', id)) - 0.5) * 0.2))
        : 0.2 + uniformUnit(rng0('genesis:aptitude', id)) * 0.6;
    }
    if (worker || elder) aptitudesOf[id] = aptitudes;

    const home = houseById[familyIds.indexOf(family) === -1 ? houseIds[0]! : houseIds[familyIds.indexOf(family)]!]!;
    const position = { x: home.anchor.x, z: home.anchor.z };
    agents[id] = {
      id, kind: 'villager', visitorUntilFrame: null, familyId: family, alive: true, presence: 'resident',
      bornTick, naturalDeathTick, diedTick: null, infection: null, pregnancy: null,
      name: nameOf[id]!, gender: genderOf[id]!, professionKey: role as ProfessionKey, skills, workplaceId: workplaceOf(id, role),
      portraitSeed: rngKeyDigest([seed, 0, 'genesis:portrait', id, 0]).slice(0, 12),
      position, heading: 0, action: null, path: null, recentTransgressions: 0,
      temperament: traits as AgentCore['temperament'],
      needs: { hunger: 20, energy: 80, loneliness: 20, curiosity: 30, boredom: 10, conscience: 32 },
      health: 100, warmth: 100, coin: 0, hiddenCoin: 0, light: 50, shadow: 50, intentionality: 50,
      feltEmotion: 'calm', shownEmotion: 'calm', goals: [], knowledge: {}, recentEvents: [], observations: [],
      nextDecisionTick: 1, aptitudes: aptitudes as RoleSkills, guardianIds: parentIds, parentIds,
      missingSinceFrame: null, lastBathFrame: null, lastBathMoon: null, lastConceptionSeason: null,
      faith: { confidence: 0, inertia: 0.5, pressure: 0, lastTick: 0, contradictions: 0, lastWorshipFrame: null },
      socialStats: {}, behaviorHistory: [], memories: [],
    };
  }

  // Coin distribution: exact floor + leftover in ascending ID (20 §20.14).
  const weights = agentIds.map((_, i) => 1 + (i % 10));
  const sumWeights = weights.reduce((a, b) => a + b, 0);
  let distributed = 0;
  agentIds.forEach((id, i) => {
    const amount = Math.floor(pack.coin.personalPfennig * weights[i]! / sumWeights);
    agents[id]!.coin = amount;
    distributed += amount;
  });
  let leftover = pack.coin.personalPfennig - distributed;
  for (const id of agentIds) {
    if (leftover <= 0) break;
    agents[id]!.coin += 1;
    leftover--;
  }
  if (leftover !== 0) fail('GENESIS_INVALID', 'coin distribution leftover');

  // Relationships: family bond, spouse/parent-child, 6 nearest occupied homes acquaintances.
  const rels = new Map<string, Relationship>();
  const putRel = (a: string, b: string, trust: number, affection: number, familiarity: number, kinship: Relationship['kinship']) => {
    if (!a || !b) fail('GENESIS_INVALID', `undefined relationship endpoint (${a}, ${b})`);
    const [x, y] = a < b ? [a, b] : [b, a];
    rels.set(`${x}|${y}`, { a: x, b: y, trust, affection, familiarity, debt: 0,
      status: 'acquaintance', kinship, bereaved: false });
  };
  for (const [f, members] of Object.entries(membersOf)) {
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) putRel(members[i]!, members[j]!, 0.7, 0.7, 1, 'none');
    }
    if (members.length >= 2) putRel(members[0]!, members[1]!, 0.7, 0.7, 1, 'spouse');
    for (let i = 2; i < members.length; i++) {
      const kin = Number(members[i]!.slice(1)) >= 113 ? 'child' : 'parent';
      putRel(members[0]!, members[i]!, 0.7, 0.7, 1, kin);
      putRel(members[1]!, members[i]!, 0.7, 0.7, 1, kin);
    }
  }
  const occupiedHomes = houseIds.slice(0, 50);
  const homePos = (f: string) => houseById[houseIds[familyIds.indexOf(f)]!]!.position;
  for (let fi = 0; fi < 50; fi++) {
    const f = familyIds[fi]!;
    const pos = homePos(f);
    const nearest = occupiedHomes.map((h, idx) => ({
      idx, d2: (houseById[h]!.position.x - pos.x) ** 2 + (houseById[h]!.position.z - pos.z) ** 2,
    })).filter((e) => e.idx !== fi).sort((a, b) => a.d2 - b.d2 || a.idx - b.idx).slice(0, 6);
    for (const n of nearest) {
      for (const a of membersOf[f]!) for (const b of membersOf[familyIds[n.idx]!]!) {
        putRel(a, b, 0.2, 0.1, 0.2, 'none');
      }
    }
  }

  // Families, houses, plots.
  const families: Record<string, Family> = Object.fromEntries(familyIds.map((f, i) => [f, {
    id: f, surname: surnames[i % surnames.length]!, founderId: membersOf[f]![0]!, houseId: houseIds[i]!,
  }]));
  const palette = ['timber', 'ochre', 'lime', 'red'] as const;
  const paintOffset = inclusiveInt(rng0('genesis:layout:paint', null), 0, 3);
  const houses: Record<string, House> = Object.fromEntries(houseIds.map((h, i) => [h, {
    id: h, level: 1, paint: palette[(i + paintOffset) % 4]!, weddingDecorUntilTick: null,
    deathRibbonUntilTick: null, decay: 0, nailsInstalled: 0, heatedUntilFrame: null,
    festivalGarlandUntilTick: null, history: [],
  }]));
  const plots: Record<string, FieldPlot> = Object.fromEntries(plotIds.map((p, i) => [p, {
    id: p, placeId: p, ownerFamilyId: i < 40 ? familyIds[1 + (i % 28)]! : null,
    crop: 'grain', phase: 'fallow', sownTick: null, sign: null, moisture: 0.6, health: 1, tended: 0,
  }]));

  // Places: exact layout with village ownership except tavern owned by a081 (20 §20.14).
  const places: Record<string, Place> = Object.fromEntries(layout.places.map((p) => [p.id, {
    id: p.id, kind: p.kind, nameKey: `place.${p.id}`, position: p.position, width: p.width,
    depth: p.depth, rotation: p.rotation, capacity: p.capacity, anchor: p.anchor,
    owner: p.id === 'tavern' ? { kind: 'agent', id: 'a081' } : { kind: 'village', id: 'village' },
    recipeKey: null, closedUntilFrame: null, geometryRevision: 0,
  }]));

  // Resource lots: exact 80% household / 20% village split; integer eighth-units; seed reservations.
  const resourceLots: Record<string, ResourceLot> = {};
  const reservations: Record<string, Reservation> = {};
  let lotOrdinal = 0;
  const stock = pack.stockWholeUnits as Record<string, number>;
  const addLot = (resource: ResourceId, account: AccountRef, quantitySubunits: number, reservationId: string | null = null): ResourceLot => {
    if (quantitySubunits <= 0) fail('GENESIS_INVALID', `nonpositive lot for ${resource}`);
    const lot: ResourceLot = {
      id: `lot-${++lotOrdinal}`, resource, account, quantitySubunits, createdFrame: 0,
      harvestedTick: null, rainTickAtHarvest: null, quality: 'standard', spoilageCarry: 0, reservationId,
    };
    resourceLots[lot.id] = lot;
    return lot;
  };
  for (const [resource, whole] of Object.entries(stock)) {
    const totalSubunits = whole * SUBUNIT_SCALE;
    if (totalSubunits === 0) continue;
    const householdTotal = Math.floor(totalSubunits * 4 / 5);
    const base = Math.floor(householdTotal / 50);
    const remainder = householdTotal - base * 50;
    for (let i = 0; i < 50; i++) {
      const qty = base + (i < remainder ? 1 : 0);
      if (qty > 0) addLot(resource as ResourceId, { kind: 'family', id: familyIds[i]! }, qty);
    }
    const villageQty = totalSubunits - householdTotal;
    if (villageQty > 0) addLot(resource as ResourceId, { kind: 'village', id: 'village' }, villageQty);
  }
  let grainLots = Object.values(resourceLots).filter((l) => l.resource === 'grain' && !l.reservationId);
  const reserveSeed = (plot: string, account: AccountRef) => {
    let needed = 180 * SUBUNIT_SCALE;
    const candidates = grainLots.filter((l) => l.account.kind === account.kind && l.account.id === account.id);
    for (const lot of candidates) {
      if (needed <= 0) break;
      const take = Math.min(lot.quantitySubunits, needed);
      lot.quantitySubunits -= take;
      needed -= take;
      const resId = `res-seed-${plot}`;
      const reservedLot = addLot('grain', account, take, resId);
      reservations[resId] = {
        id: resId, owner: account, jobId: 'genesis-seed', value: { kind: 'resource', lotId: reservedLot.id, quantitySubunits: take },
        createdFrame: 0, expiresFrame: TICKS_PER_YEAR * 10, status: 'held',
      };
    }
    if (needed !== 0) fail('GENESIS_INVALID', `insufficient grain seed reserve for ${plot}`);
    grainLots = grainLots.filter((l) => l.quantitySubunits > 0);
  };
  for (const p of plotIds) {
    const i = Number(p.slice(1)) - 1;
    const account: AccountRef = i < 40 ? { kind: 'family', id: familyIds[1 + (i % 28)]! } : { kind: 'village', id: 'village' };
    reserveSeed(p, account);
  }
  for (const lot of Object.values(resourceLots)) {
    if (lot.quantitySubunits <= 0) fail('GENESIS_INVALID', `zero lot ${lot.id}`);
  }

  // Tools: exact initial item counts (20 §20.14).
  const items: Record<string, Item> = {};
  let itemOrdinal = 0;
  const addItem = (kind: ItemKind, owner: AccountRef, location: AccountRef, ownerLabel = '') => {
    const id = `i-${kind}-${++itemOrdinal}`;
    items[id] = { id, kind, owner, location, durability: 1, quality: 'standard', reservationId: null, loan: null };
    return id;
  };
  const villagerCount = (start: number, end: number) => agentIds.slice(start - 1, end);
  const personalTool = (ids: string[], kind: ItemKind) => {
    for (const id of ids) addItem(kind, { kind: 'agent', id }, { kind: 'agent', id });
  };
  personalTool(villagerCount(1, 55), 'tool');
  personalTool(villagerCount(56, 61), 'axe');
  personalTool(villagerCount(62, 63), 'tool');
  personalTool(villagerCount(64, 69), 'pick');
  personalTool(villagerCount(70, 76), 'hammer');
  addItem('bellows', { kind: 'village', id: 'village' }, { kind: 'place', id: 'smelter' });
  addItem('bellows', { kind: 'village', id: 'village' }, { kind: 'place', id: 'smelter' });
  addItem('bellows', { kind: 'village', id: 'village' }, { kind: 'place', id: 'smelter' });
  personalTool([...villagerCount(77, 84), ...villagerCount(85, 88), ...villagerCount(92, 94)], 'tool');
  personalTool(villagerCount(89, 91), 'spear');
  const villageAccount: AccountRef = { kind: 'village', id: 'village' };
  for (const [kind, count] of Object.entries(pack.tools.villageSpares) as [ItemKind, number][]) {
    for (let i = 0; i < count; i++) addItem(kind, villageAccount, villageAccount);
  }

  // Initial culture: 6..10 laws including L001 and >=2 winter rows (20 §20.14).
  const lawRng = rng0('genesis:laws', null);
  const winterIds = pack.initialCulture.winterRowCandidates as string[];
  const pickedWinter = shuffleDescending(winterIds, lawRng).slice(0, 2);
  const others = shuffleDescending(laws.map((l) => l.id).filter((id) => id !== 'L001' && !winterIds.includes(id)), lawRng);
  const lawCount = inclusiveInt(lawRng, 6, 10);
  const activeLawIds = ['L001', ...pickedWinter, ...others].slice(0, Math.max(4, lawCount)).sort();
  if (!activeLawIds.includes('L001') || pickedWinter.filter((id) => activeLawIds.includes(id)).length < 2) {
    fail('GENESIS_INVALID', 'initial law selection');
  }

  // 13 canonical traditions with 3..15 living adult holders, confidence .7, no test evidence.
  const adultIds = agentIds.slice(0, 112);
  const hypotheses: HypothesisCore[] = [];
  const knowledge: Record<string, Record<string, KnowledgeRecord>> = Object.fromEntries(agentIds.map((id) => [id, {}]));
  const tradRng = rng0('genesis:traditions', null);
  for (let i = 0; i < traditions.canonicalCount; i++) {
    const id = `H-GEN-${pad3(i + 1)}`;
    const holderCount = inclusiveInt(tradRng, 3, 15);
    const holders = shuffleDescending(adultIds, rng0('genesis:tradition:holders', id)).slice(0, holderCount);
    hypotheses.push({
      id, condition: { all: [{ k: 'item', v: 'herb' }] }, outcome: { k: 'recovered', v: 'fever' },
      direction: 'raises', originatorId: holders[0]!, createdTick: 0,
    });
    for (const a of holders) {
      knowledge[a]![id] = {
        confidence: 0.7, inertia: 0.5, pressure: 0, lastTick: 0, contradictions: 0,
        status: 'superstition', lawVersion: 1, learnedTick: 0, sourceAgentId: null,
        observedTestIds: [], evidenceIds: [], historical: false,
      };
    }
  }

  const basePrices = pack.basePricesPfennig as Record<string, number>;
  const resourceIdSchema = CONTRACT_SCHEMAS['ResourceId'] as Extract<SchemaNode, { kind: 'union' }>;
  const resourceIds = resourceIdSchema.options.map((o) => (o as Extract<SchemaNode, { kind: 'literal' }>).value as ResourceId);
  const prices = Object.fromEntries(resourceIds.map((k) => [k, basePrices[k]!])) as Record<ResourceId, number>;
  const consumptionKeys = Object.keys(pack.targetCoverDays as Record<string, number>) as ResourceId[];
  const priceHistory: PriceState = {
    emaPressure: Object.fromEntries(consumptionKeys.map((k) => [k, 0])) as Record<ResourceId, number>,
    consumptionDays: Object.fromEntries(consumptionKeys.map((k) => [k, [] as number[]])) as Record<ResourceId, number[]>,
    lastDay: 0, taxRemainders: {},
  };

  const foodContracts: Record<string, FoodContract> = Object.fromEntries(familyIds.map((f) => [f, {
    id: `food-${f}`, familyId: f,
    authorizedAdultIds: membersOf[f]!.filter((a) => Number(a.slice(1)) <= 112).sort(),
    source: { kind: 'family', id: f }, targetDays: 2, dailyLimitRations: 50,
    ceilingPfennig: 16, createdFrame: 0, status: 'active', lastDeliveryDay: 0,
  }]));

  const core: CoreState = {
    runId: rngKeyDigest([seed, 0, 'genesis:runId', runLocale, 0]).slice(0, 16),
    seed, runLocale, engineVersion: 'bun-1.4.2', contentVersion: CONTENT_VERSION,
    configRevision: 0,
    effectiveRules: {
      version: 1, releaseDigest: CONTENT_VERSION,
      tuning: { TARGET_POPULATION: 140, MIN_ADULTS: 70, RULE_BLEND: 0.25, PLOT_BASE_YIELD: 1800, MAX_DIALOGUE_LAG_TICKS: 1 },
      enabledSystems: ['survival', 'economy'], lawMode: pack.initialCulture.lawMode,
      targetPopulation: 140, minAdults: 70, oracleEnabled: true, conceptionPopulationCeiling: 150,
      catalogDigest: bundle.digests['action-catalog.json']!, vocabularyDigest: bundle.digests['vocabulary.json']!,
      modelRevision: bundle.digests['model-registry.json']!, templatesDigest: bundle.digests['templates.en.json']!,
      layoutDigest: bundle.digests['layout.json']!,
    },
    activeLawIds, lawVersion: 1, calendarOffsetTicks: 0, geometryRevision: 0, deterministicCounters: {},
    lineageIndex: {},
    time: { tick: 0, step: 0, hour: 0, dayOfYear: 1, season: 'spring', year: 1 },
    weather: pack.weather as Weather,
    rngState: 'genesis',
    village: {
      name: 'TheCity', treasury: pack.coin.treasuryPfennig, prices,
      council: { pendingMotions: [], session: null, tax: null, lastSessionFrame: null, strangerRestrictionUntilFrame: null },
      altar: { built: false, glow: 0, wishCount: 0, lastOracleTick: null, placeId: 'altar' },
      being: { phase: 'latent', power: 0, wishPowerCost: 0, noWorshipperTicks: 0, operatorPowerOffset: 0,
        operatorOffsetUntilFrame: null, outstandingWishCosts: 0, lastWishFrame: null },
    },
    agents, families, houses, places, plots, items,
    relationships: [...rels.values()].sort((a, b) => a.a.localeCompare(b.a) || a.b.localeCompare(b.b)),
    hypotheses, activeEvents: [], resourceLots, ritualPlacements: {}, reservations,
    marketOrders: {}, traders: {}, pendingTrials: {}, pendingInteractions: {},
    navigationQueue: [], priceHistory,
    resourceReserves: { forestWood: 10000, ore: 10000, game: 100, meadowHerbs: 100, water: 100 },
    monetaryLiabilities: {}, contracts: {}, estates: {}, estateSettlement: null,
    householdProposals: {}, foodContracts, careRequests: {}, chronicleFactsHash: '',
  };
  for (const [id, agent] of Object.entries(agents)) {
    agent.knowledge = knowledge[id]!;
  }

  // Strict CoreState contract + conservation assertions before atomic checkpoint 0.
  assertValidContract('CoreState', core);
  for (const [res, whole] of Object.entries(stock)) {
    const total = Object.values(resourceLots).filter((l) => l.resource === res)
      .reduce((t, l) => t + l.quantitySubunits, 0);
    if (total !== whole * SUBUNIT_SCALE) fail('GENESIS_INVALID', `stock conservation for ${res}`);
  }
  const digest = coreStateHash(core);
  return { core, contentVersion: CONTENT_VERSION, digest };
}

export function generateSeededGenesis(seed: string, runLocale: 'en' | 'pl') {
  return createGenesis({ seed, runLocale });
}

export function assertLocaleMatch(core: { runLocale: string }, locale: string): void {
  if (core.runLocale !== locale) {
    const err = new Error('LOCALE_MISMATCH: run language is immutable') as GenesisError;
    err.code = 'LOCALE_MISMATCH';
    throw err;
  }
}

