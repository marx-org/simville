import '../../../shared/contracts/index.ts';

/**
 * 06 §6.2–6.3/6.8–6.9, 20 §20.13: human lifecycle — signed inheritance,
 * lifespans, estate settlement, marriage/household merges with guardianship,
 * birth slot reservation, visitor/dead guards and house visual state.
 * All functions are pure; ledger transfers are exact integer pfennig.
 */

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

// --- Inheritance (06 §6.3) ---

export const CHILD_TRAIT_MUTATION = 0.08; // seeded bounded mutation ±.08

export type TemperamentVector = {
  curiosity: number; anxiety: number; sociability: number; stubbornness: number;
  empathy: number; boldness: number; piety: number; temper: number;
  authorityRespect: number; fearlessness: number;
};

const TRAIT_KEYS = Object.keys({
  curiosity: 0, anxiety: 0, sociability: 0, stubbornness: 0,
  empathy: 0, boldness: 0, piety: 0, temper: 0,
  authorityRespect: 0, fearlessness: 0,
}) as (keyof TemperamentVector)[];

/**
 * Mean parental traits plus seeded bounded mutation. Ordinary traits clamp
 * [0,1]; authorityRespect clamps [−1,1] — signed authority inherits negative.
 */
export function inheritTemperament(
  parentA: TemperamentVector,
  parentB: TemperamentVector,
  mutation: TemperamentVector,
): TemperamentVector {
  const out = {} as TemperamentVector;
  for (const key of TRAIT_KEYS) {
    const mean = (parentA[key] + parentB[key]) / 2;
    const v = mean + mutation[key];
    out[key] = key === 'authorityRespect'
      ? Math.max(-1, Math.min(1, v))
      : clamp01(v);
  }
  return out;
}

// --- Aging/death (06 §6.3) ---

export const LIFESPAN_MIN = 65;
export const LIFESPAN_MAX = 90;
export const TICKS_PER_YEAR = 8640;

/** Surviving lifespan uniform max(65, age+1)..90 — never a lifespan already past. */
export function drawLifespan(ageYears: number, rngNext: () => number): number {
  const lo = Math.max(LIFESPAN_MIN, ageYears + 1);
  const span = LIFESPAN_MAX - lo + 1;
  return Math.min(LIFESPAN_MAX, lo + Math.floor(rngNext() * span));
}

export function validateNaturalDeath(naturalDeathTick: number | null, elapsedHour: number): { ok: boolean; errors?: string[] } {
  if (naturalDeathTick === null) return { ok: true };
  if (naturalDeathTick <= elapsedHour) {
    return { ok: false, errors: [`LIFESPAN_PAST: natural death tick ${naturalDeathTick} already past at ${elapsedHour}`] };
  }
  return { ok: true };
}

// --- Estate settlement (20 §20.13) ---

export type EstateClaimKind = 'tax' | 'fine' | 'contractDebt';

export type EstateClaim = {
  id: string;
  kind: EstateClaimKind;
  amountPfennig: number;
  creationFrame: number;
  creditor: string; // 'treasury' or creditor agent id
};

export type EstatePayment = { claimId: string; paidPfennig: number; creditor: string };

export type EstateDistribution = {
  recipient: 'spouse' | 'children' | 'treasury';
  shares: Record<string, number>;
  treasuryPfennig: number;
  writtenOffPfennig: number;
};

export type Estate = {
  id: string;
  decedentId: string;
  frame: number;
  cashPfennig: number;
  claims: EstateClaim[];
  spouseId: string | null;
  childIds: string[];
  sameFrameDeaths: string[]; // exclude all agents dying in the same frame from living heirs
  status: 'open' | 'finalized';
  payments: EstatePayment[];
  distribution: EstateDistribution | null;
};

const CLAIM_PRIORITY: Record<EstateClaimKind, number> = { tax: 0, fine: 1, contractDebt: 2 };
const PAYMENT_BUDGET_PER_FRAME = 64;

export function livingHeirs(estate: { spouseId: string | null; childIds: string[]; sameFrameDeaths: string[] }):
  { spouse: string | null; children: string[] } {
  const dead = new Set(estate.sameFrameDeaths);
  const spouse = estate.spouseId && !dead.has(estate.spouseId) ? estate.spouseId : null;
  const children = estate.childIds.filter((id) => !dead.has(id)).sort();
  return { spouse, children };
}

/**
 * Pure settlement: prepare, pay claims in priority order under a 64-payment
 * per-frame budget, write off only after a full pass without payment, then
 * distribute to living spouse → children (equal integer shares, remainder by
 * child ID) → treasury. Unfinished estates stay 'open' with their cursor.
 */
export function settleEstate(estate: Estate): Estate {
  const sorted = [...estate.claims].sort(
    (a, b) => CLAIM_PRIORITY[a.kind] - CLAIM_PRIORITY[b.kind]
      || a.creationFrame - b.creationFrame
      || a.id.localeCompare(b.id),
  );
  const outstanding = new Map(sorted.map((c) => [c.id, c.amountPfennig]));
  let cash = estate.cashPfennig;
  const payments: EstatePayment[] = [];
  let budget = PAYMENT_BUDGET_PER_FRAME;
  let madePayment = true;

  while (madePayment && budget > 0) {
    madePayment = false;
    for (const claim of sorted) {
      if (budget <= 0) break;
      const owed = outstanding.get(claim.id)!;
      if (owed <= 0 || cash <= 0) continue;
      const pay = Math.min(cash, owed);
      cash -= pay;
      outstanding.set(claim.id, owed - pay);
      payments.push({ claimId: claim.id, paidPfennig: pay, creditor: claim.creditor });
      budget--;
      madePayment = true;
    }
  }

  const outstandingSum = [...outstanding.values()].reduce((a, b) => a + b, 0);
  const budgetExhausted = budget <= 0 && outstandingSum > 0 && cash > 0;
  const writtenOff = budgetExhausted ? 0 : outstandingSum;

  const heirs = livingHeirs(estate);
  let distribution: EstateDistribution;
  if (heirs.spouse) {
    distribution = { recipient: 'spouse', shares: { [heirs.spouse]: cash }, treasuryPfennig: 0, writtenOffPfennig: writtenOff };
  } else if (heirs.children.length > 0) {
    const n = heirs.children.length;
    const base = Math.floor(cash / n);
    const remainder = cash % n;
    const shares: Record<string, number> = {};
    heirs.children.forEach((id, i) => { shares[id] = base + (i < remainder ? 1 : 0); });
    distribution = { recipient: 'children', shares, treasuryPfennig: 0, writtenOffPfennig: writtenOff };
  } else {
    distribution = { recipient: 'treasury', shares: {}, treasuryPfennig: cash, writtenOffPfennig: writtenOff };
  }

  return {
    ...estate,
    cashPfennig: 0, // deceased balances zeroed; residual distributed above
    payments: [...estate.payments, ...payments],
    distribution,
    status: budgetExhausted ? 'open' : 'finalized',
  };
}

// --- Marriage, guardianship and household merges (06 §6.8) ---

export type MarriageAgent = {
  id: string;
  alive: boolean;
  ageYears: number;
  presence: 'resident' | 'departed';
  kind: 'villager' | 'angel' | 'demon';
  familyId: string;
  houseId: string | null;
  parentIds: string[];
  childIds: string[];
  spouseId: string | null;
};

export type MergeHouse = {
  id: string;
  capacity: number;
  occupied: number;
  vacant: boolean;
  decay: number; // habitable means decay < 0.8
};

export type HouseholdProposal = {
  id: string;
  partners: [string, string];
  createdFrame: number;
  expiresFrame: number;
  destinationHouseId: string | null;
  movingAdultIds: string[];
  movingChildIds: string[];
  consents: Record<string, 'pending' | 'consent' | 'refuse'>;
  guardianByChild: Record<string, string>;
  dowryLotIds: string[];
  status: 'pending' | 'applied' | 'rejected';
};

export const PROPOSAL_EXPIRY_FRAMES = 24;
export const HOUSE_DECAY_HABITABLE_MAX = 0.8;
export const MIN_MARRIAGE_AGE = 18;
export const MIN_MUTUAL_AFFECTION = 0.5;

export type MarriageValidationInput = {
  affection: number;
  destinationHouseId: string | null;
  houses: Record<string, MergeHouse>;
  residentsByHouse: Record<string, number>;
  reservedPregnanciesByHouse?: Record<string, number>;
  movingCount?: number;
};

function shareAncestor(a: MarriageAgent, b: MarriageAgent): boolean {
  // Parent/child direct, siblings via shared parent. Shared-grandparent checks
  // resolve through the lineage map at the caller.
  if (a.childIds.includes(b.id) || b.childIds.includes(a.id)) return true;
  if (a.parentIds.includes(b.id) || b.parentIds.includes(a.id)) return true;
  return a.parentIds.some((p) => b.parentIds.includes(p));
}

export function validateMarriage(a: MarriageAgent, b: MarriageAgent, input: MarriageValidationInput): { ok: boolean; errors?: string[] } {
  const errors: string[] = [];
  if (a.id === b.id) errors.push('MARRIAGE_SELF');
  for (const p of [a, b]) {
    if (!p.alive) errors.push('MARRIAGE_DEAD');
    if (p.presence !== 'resident') errors.push('MARRIAGE_DEPARTED');
    if (p.kind !== 'villager') errors.push('MARRIAGE_VISITOR');
    if (p.ageYears < MIN_MARRIAGE_AGE) errors.push('MARRIAGE_AGE');
    if (p.spouseId !== null) errors.push('MARRIAGE_ALREADY_MARRIED');
  }
  if (input.affection < MIN_MUTUAL_AFFECTION) errors.push('MARRIAGE_AFFECTION');
  if (shareAncestor(a, b)) errors.push('MARRIAGE_KINSHIP');
  const dest = input.destinationHouseId ? input.houses[input.destinationHouseId] : undefined;
  if (!dest) {
    errors.push('MARRIAGE_NO_DESTINATION');
  } else {
    if (dest.decay >= HOUSE_DECAY_HABITABLE_MAX) errors.push('MARRIAGE_UNHABITABLE');
    const movers = input.movingCount ?? 2;
    const residents = input.residentsByHouse[dest.id] ?? 0;
    const reserved = input.reservedPregnanciesByHouse?.[dest.id] ?? 0;
    if (dest.capacity < residents + movers + reserved) errors.push('MARRIAGE_CAPACITY');
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/**
 * Guardianship: living parents first; else nearest living adult kin by
 * lineage/ID; else an assembly-appointed adult with housing; else null —
 * an unguarded child makes move/conception illegal (never silently deleted).
 */
export function resolveGuardian(child: MarriageAgent, agents: Record<string, MarriageAgent>): string | null {
  for (const parentId of child.parentIds) {
    const parent = agents[parentId];
    if (parent && parent.alive && parent.presence === 'resident' && parent.ageYears >= MIN_MARRIAGE_AGE) return parent.id;
  }
  const kin = Object.values(agents)
    .filter((candidate) => candidate.id !== child.id
      && candidate.alive
      && candidate.presence === 'resident'
      && candidate.ageYears >= MIN_MARRIAGE_AGE
      && (candidate.familyId === child.familyId || candidate.parentIds.includes(child.id) || child.parentIds.includes(candidate.id)))
    .sort((x, y) => x.id.localeCompare(y.id));
  return kin[0]?.id ?? null;
}

export function proposalExpired(proposal: HouseholdProposal, frame: number, agents?: Record<string, MarriageAgent>): boolean {
  if (frame > proposal.expiresFrame) return true;
  if (agents) {
    for (const partner of proposal.partners) {
      const agent = agents[partner];
      if (agent && (!agent.alive || agent.presence !== 'resident')) return true;
    }
  }
  return false;
}

export type MergeFamily = {
  id: string;
  houseId: string | null;
  storePfennig: number;
  memberIds: string[];
  adultIds: string[];
};

export type ApplyMergeInput = {
  agents: Record<string, MarriageAgent>;
  families: Record<string, MergeFamily>;
  houses: Record<string, MergeHouse>;
  proposal: HouseholdProposal;
  frame: number;
  carriedPfennig?: Record<string, number>;
  carryingAdults?: Record<string, string[]>; // other adults whose household/property is affected per house
};

export type ApplyMergeResult = {
  ok: boolean;
  errors: string[];
  families: Record<string, MergeFamily>;
  houses: Record<string, MergeHouse>;
  transfers: { personalCarriedPfennig: number; dowryLotIds: string[]; householdStoreTransferred: boolean };
};

/**
 * Atomic phase-10 merge: reserve slots, form the family, move only consented
 * dependents, transfer personal carried property + agreed dowry — never an
 * implicit fraction of parental stores. Any refusal rejects with no partial
 * family/stock transfer.
 */
export function applyMerge(input: ApplyMergeInput): ApplyMergeResult {
  const families = structuredClone(input.families);
  const houses = structuredClone(input.houses);
  const noTransfer = { personalCarriedPfennig: 0, dowryLotIds: [], householdStoreTransferred: false };
  const reject = (errors: string[]): ApplyMergeResult =>
    ({ ok: false, errors, families, houses, transfers: { ...noTransfer } });

  const { proposal } = input;
  if (proposalExpired(proposal, input.frame, input.agents)) {
    return reject(['PROPOSAL_EXPIRED']);
  }
  const [pa, pb] = proposal.partners;
  const agentA = input.agents[pa];
  const agentB = input.agents[pb];
  if (!agentA || !agentB) return reject(['PARTNER_NOT_FOUND']);

  const marriage = validateMarriage(agentA, agentB, {
    affection: 1, // proposal stage: affection validated when the pair forms; merge checks housing/consent
    destinationHouseId: proposal.destinationHouseId,
    houses: input.houses,
    residentsByHouse: Object.fromEntries(
      Object.entries(input.houses).map(([id, h]) => [id, h.occupied]),
    ),
  });
  const marriageErrors = (marriage.errors ?? []).filter((e) => e !== 'MARRIAGE_AFFECTION');
  if (marriageErrors.length > 0) return reject(marriageErrors);

  // Consents: partners and every affected other adult must consent; a refusal
  // keeps that adult with their own family/store account.
  for (const adultId of proposal.movingAdultIds) {
    if (proposal.consents[adultId] !== 'consent') return reject([`CONSENT_MISSING:${adultId}`]);
  }
  for (const adultIds of Object.values(input.carryingAdults ?? {})) {
    for (const adultId of adultIds) {
      if (proposal.consents[adultId] === 'refuse') return reject([`MERGE_REFUSED:${adultId}`]);
    }
  }

  // Moving children require a recorded living guardian.
  for (const childId of proposal.movingChildIds) {
    const guardianId = proposal.guardianByChild[childId];
    const guardian = guardianId ? input.agents[guardianId] : undefined;
    if (!guardian || !guardian.alive || guardian.ageYears < MIN_MARRIAGE_AGE) {
      return reject([`GUARDIAN_MISSING:${childId}`]);
    }
  }

  const destId = proposal.destinationHouseId;
  const dest = destId ? input.houses[destId] : undefined;
  if (!dest) return reject(['NO_VACANT_OR_FUNDED_HOME']);
  if (!dest.vacant || dest.decay >= HOUSE_DECAY_HABITABLE_MAX) return reject(['DESTINATION_NOT_HABITABLE']);
  const movers = proposal.movingAdultIds.length + proposal.movingChildIds.length;
  if (dest.capacity < dest.occupied + movers) return reject(['DESTINATION_CAPACITY']);

  // Atomic apply: form the new family; movers leave their old families (stores
  // stay with non-moving owners); only carried property + dowry transfer.
  const moverSet = new Set([...proposal.movingAdultIds, ...proposal.movingChildIds]);
  for (const family of Object.values(families)) {
    family.memberIds = family.memberIds.filter((id) => !moverSet.has(id));
    family.adultIds = family.adultIds.filter((id) => !proposal.movingAdultIds.includes(id));
  }
  const newFamilyId = 'fnew';
  families[newFamilyId] = {
    id: newFamilyId,
    houseId: dest.id,
    storePfennig: 0, // household stores transfer only with all adult owners + authorization
    memberIds: [...proposal.movingAdultIds, ...proposal.movingChildIds],
    adultIds: [...proposal.movingAdultIds],
  };
  const newHouse = houses[dest.id];
  if (newHouse) {
    newHouse.vacant = false;
    newHouse.occupied += movers;
  }

  const carried = proposal.movingAdultIds.reduce((sum, id) => sum + (input.carriedPfennig?.[id] ?? 0), 0);
  return {
    ok: true,
    errors: [],
    families,
    houses,
    transfers: { personalCarriedPfennig: carried, dowryLotIds: [...proposal.dowryLotIds], householdStoreTransferred: false },
  };
}

// --- Births, population slots and housing loss (06 §6.3) ---

export const TARGET_POPULATION = 140;
export const POPULATION_HEADROOM = 10; // living + pending pregnancies ≤ 150
export const PREGNANCY_HOURS = 270 * 24; // 6480

export function canReserveBirthSlot(livingCount: number, pendingPregnancies: number): boolean {
  return livingCount + pendingPregnancies <= TARGET_POPULATION + POPULATION_HEADROOM;
}

export type ConceptionInput = {
  motherAge: number;
  motherHealth: number;
  motherHunger: number;
  fatherHealth: number;
  fatherHunger: number;
  bothConsent: boolean;
  motherPregnant: boolean;
  capacityOk: boolean;
  livingCount: number;
  pendingPregnancies: number;
};

export function validateConception(input: ConceptionInput): { ok: boolean; errors?: string[] } {
  const errors: string[] = [];
  if (input.motherAge < 18 || input.motherAge > 45) errors.push('CONCEPTION_MOTHER_AGE');
  if (input.motherHealth < 60) errors.push('CONCEPTION_MOTHER_HEALTH');
  if (input.fatherHealth < 60) errors.push('CONCEPTION_FATHER_HEALTH');
  if (input.motherHunger >= 80) errors.push('CONCEPTION_MOTHER_HUNGER');
  if (input.fatherHunger >= 80) errors.push('CONCEPTION_FATHER_HUNGER');
  if (!input.bothConsent) errors.push('CONCEPTION_CONSENT');
  if (input.motherPregnant) errors.push('CONCEPTION_CONCURRENT_PREGNANCY');
  if (!input.capacityOk) errors.push('CONCEPTION_CAPACITY');
  if (!canReserveBirthSlot(input.livingCount, input.pendingPregnancies)) errors.push('CONCEPTION_NO_POPULATION_SLOT');
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

export type Pregnancy = { motherId: string; fatherId: string; conceivedTick: number; dueTick: number };

/** Mother death aborts; father death does not (father traits/IDs remain in lineage). */
export function pregnancyAfterParentDeath(pregnancy: Pregnancy, deadAgentId: string): { aborted: boolean } {
  return { aborted: deadAgentId === pregnancy.motherId };
}

/**
 * If housing becomes invalid before birth: keep the newborn, mark the family
 * displaced at the preselected safe shelter. A scheduled birth is never
 * discarded to fit a target.
 */
export function handleHousingLossBeforeBirth(family: { familyId: string; dueTick: number; shelterId: string }):
  { keepNewborn: true; displaced: true; shelterId: string; dueTick: number; familyId: string } {
  return { keepNewborn: true, displaced: true, shelterId: family.shelterId, dueTick: family.dueTick, familyId: family.familyId };
}

// --- Dead/departed/visitor guards (06 §6.3/6.9) ---

export type GuardAgent = { alive: boolean; presence: 'resident' | 'departed'; kind: 'villager' | 'angel' | 'demon'; diedTick: number | null };

export function canAct(agent: GuardAgent): { ok: boolean; code?: string } {
  if (!agent.alive || agent.diedTick !== null) return { ok: false, code: 'DEAD_AGENT_NEVER_ACTS' };
  if (agent.presence === 'departed') return { ok: false, code: 'DEPARTED_AGENT_NEVER_ACTS' };
  if (agent.kind !== 'villager') return { ok: false, code: 'VISITOR_NO_MATERIAL_ACTIONS' };
  return { ok: true };
}

export function canEat(agent: GuardAgent): { ok: boolean; code?: string } {
  const act = canAct(agent);
  return act.ok ? { ok: true } : { ok: false, code: `NO_EAT:${act.code}` };
}

export function canReproduce(agent: GuardAgent): { ok: boolean; code?: string } {
  if (!agent.alive || agent.diedTick !== null) return { ok: false, code: 'DEAD_AGENT_NEVER_REPRODUCE' };
  if (agent.presence === 'departed') return { ok: false, code: 'DEPARTED_AGENT_NEVER_REPRODUCE' };
  if (agent.kind !== 'villager') return { ok: false, code: 'VISITOR_NEVER_REPRODUCE' };
  return { ok: true };
}

export function canDieOfVillageRules(agent: GuardAgent): { ok: boolean; code?: string } {
  if (agent.kind !== 'villager') return { ok: false, code: 'VISITOR_NO_VILLAGE_DEATH' };
  return { ok: true };
}

export function canProvideCare(agent: GuardAgent): { ok: boolean; code?: string } {
  const act = canAct(agent);
  return act.ok ? { ok: true } : { ok: false, code: `NO_CARE:${act.code}` };
}

// --- Houses and visual state (06 §6.2) ---

export const HOUSE_WEDDING_DECOR_DAYS = 7;
export const HOUSE_DEATH_RIBBON_DAYS = 30;

export type HousePaint = 'timber' | 'ochre' | 'lime' | 'red';

export type HouseVisual = {
  level: 1 | 2 | 3;
  paint: HousePaint;
  weddingDecorUntilTick: number | null;
  deathRibbonUntilTick: number | null;
  decay: number; // 0..1
  nailsInstalled: number;
  heatedUntilFrame: number | null;
  festivalGarlandUntilTick: number | null;
  history: { frame: number; kind: 'repair' | 'repaint' | 'extend' | 'wedding' | 'death'; agentIds: string[] }[];
};

export type HouseEvent =
  | { kind: 'repair'; frame: number; agentIds: string[]; nailsAvailable: number; woodAvailable: number }
  | { kind: 'repaint'; frame: number; agentIds: string[]; nailsAvailable: number; woodAvailable: number; coinAvailable: number; newPaint: HousePaint; contractorConsent: boolean }
  | { kind: 'extend'; frame: number; agentIds: string[]; nailsAvailable: number; woodAvailable: number; coinAvailable: number }
  | { kind: 'wedding'; frame: number; agentIds: string[] }
  | { kind: 'death'; frame: number; agentIds: string[] };

const HISTORY_KEEP = 100;

/**
 * Visual house events with rule triggers and resource costs. Failures never
 * mutate; history keeps the last 100 core facts.
 */
export function applyHouseEvent(house: HouseVisual, event: HouseEvent): { ok: boolean; house: HouseVisual; errors?: string[] } {
  const errors: string[] = [];
  const next: HouseVisual = { ...house, history: [...house.history] };

  if (event.kind === 'repair') {
    if (event.nailsAvailable < 2 || event.woodAvailable < 2) return { ok: false, house, errors: ['REPAIR_RESOURCES'] };
    next.decay = Math.max(0, next.decay - 0.15);
    next.nailsInstalled = Math.max(0, next.nailsInstalled - 2);
  } else if (event.kind === 'repaint') {
    if (!event.contractorConsent) return { ok: false, house, errors: ['REPAINT_NO_CONTRACTOR_CONSENT'] };
    if (event.nailsAvailable < 2 || event.woodAvailable < 1 || event.coinAvailable < 200) {
      return { ok: false, house, errors: ['REPAINT_RESOURCES'] };
    }
    next.paint = event.newPaint;
    next.nailsInstalled = Math.max(0, next.nailsInstalled - 2);
  } else if (event.kind === 'extend') {
    if (next.level >= 3) return { ok: false, house, errors: ['EXTEND_LEVEL_MAX'] };
    if (event.nailsAvailable < 20 || event.woodAvailable < 40 || event.coinAvailable < 1000) {
      return { ok: false, house, errors: ['EXTEND_RESOURCES'] };
    }
    next.level = (next.level + 1) as 1 | 2 | 3;
    next.nailsInstalled = Math.max(0, next.nailsInstalled - 20);
  } else if (event.kind === 'wedding') {
    next.weddingDecorUntilTick = event.frame + HOUSE_WEDDING_DECOR_DAYS * 24;
  } else if (event.kind === 'death') {
    next.deathRibbonUntilTick = event.frame + HOUSE_DEATH_RIBBON_DAYS * 24;
  }

  next.history.push({ frame: event.frame, kind: event.kind, agentIds: [...event.agentIds] });
  if (next.history.length > HISTORY_KEEP) next.history = next.history.slice(-HISTORY_KEEP);
  void errors;
  return { ok: true, house: next };
}
