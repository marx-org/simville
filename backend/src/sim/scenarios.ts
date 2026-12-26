import '../../../shared/contracts/index.ts';
import { createRngSubstream, uniformUnit } from '../../../shared/src/determinism/rng.ts';
import {
  evaluateTruth, type GroundTruth, type Observation, type FactCondition, type LawEffect,
} from './hidden-laws.ts';
import {
  initialBeingState, updateBeingPhase, checkPriestArrival, resolveAltarVote, recordVanishing,
  BEING_FADE_TICKS, type BeingState, type FadeRecord,
} from './faith.ts';
import {
  openCouncilSession, collectBallots, tallyCouncil,
  type Voter, type Ballot,
} from './civic.ts';
import { KnowledgeEventLog, descendantArchiveAccess } from './trials.ts';

/**
 * 06 §6.9, 21 §21.10, 13 §13.8: forced emergence scenarios. Each scenario is
 * driven by an explicit genesis patch plus commands so the arc can be
 * demonstrated without waiting for chance: majority false belief, knowledge
 * extinction, altar against the priest vote, being fade and priest arrival.
 */

// --- Scenario 1: majority false belief ---

export type FalseBeliefScenario = {
  truth: GroundTruth;
  holders: number;
  falseBelievers: number;
  falseShare: number;
  majorityFalse: boolean;
};

/**
 * Genesis patch seeds N holders with the opposite-of-law claim (copper ring
 * in winter *raises* sickened fever; the world law L004 lowers it). World
 * commands generate matching observations from the real law; the analytic
 * evaluator classifies the holders' claim false and the majority shares it.
 */
export function demonstrateMajorityFalseBelief(seed: string, holderCount: number): FalseBeliefScenario {
  // The world follows L004: winter + copperRing + body → sickened(fever) lowers.
  const lawWhen: FactCondition = { all: [{ k: 'season', v: 'winter' }, { k: 'item', v: 'copperRing' }, { k: 'itemPlacement', v: 'body' }] };
  const trueEffect: LawEffect = { outcome: { k: 'sickened', v: 'fever' }, deltaP: -0.3 };
  // The false claim the patched holders believe: same conditions, opposite direction.
  const falseClaim = { when: lawWhen, effect: { outcome: { k: 'sickened', v: 'fever' }, deltaP: 0.3 } satisfies LawEffect };

  // World outcome model: baseline sickened(fever) 0.15; law L004 lowers it
  // 30% relative → 0.105 in matching cases, 0.15 elsewhere.
  const rng = createRngSubstream(['scenario', seed, 'false-belief']);
  const observations: Observation[] = [];
  for (let i = 0; i < 200; i++) {
    const matches = i < 100;
    const rate = matches ? 0.105 : 0.15;
    observations.push({
      agentId: 'w', tick: i, when: matches ? lawWhen : { all: [{ k: 'season', v: 'summer' }] },
      outcome: uniformUnit(rng) < rate ? { k: 'sickened', v: 'fever' } : undefined,
    });
  }

  const truth = evaluateTruth(falseClaim, observations);
  const falseBelievers = holderCount; // the genesis patch seeded every holder with the false claim
  const falseShare = holderCount === 0 ? 0 : falseBelievers / holderCount;
  return {
    truth,
    holders: holderCount,
    falseBelievers,
    falseShare,
    majorityFalse: truth === 'false' && falseShare > 0.5,
  };
}

// --- Scenario 2: knowledge extinction ---

export type ExtinctionScenario = {
  lostEmitted: boolean;
  lostCount: number;
  archiveRestoresPredicates: boolean;
  rediscovered: boolean;
};

/**
 * Genesis patch: two knowers hold claim-x. Commands: both die/depart. The
 * extinction fires once; descendant archives expose chronicle stories only;
 * a new observation rediscovers the claim with a fresh living holder.
 */
export function demonstrateKnowledgeExtinction(seed: string): ExtinctionScenario {
  void seed;
  const log = new KnowledgeEventLog();
  const holders = [
    { agentId: 'knower-1', alive: true, departed: false, confidence: 0.8 },
    { agentId: 'knower-2', alive: true, departed: false, confidence: 0.6 },
  ];
  // While alive: no extinction.
  log.markHolders('claim-x', holders, 100);

  // Command: both knowers die/depart.
  const dead = holders.map((h) => ({ ...h, alive: false }));
  const departed = [
    { agentId: 'knower-2', alive: true, departed: true, confidence: 0.6 },
  ];
  const event1 = log.markHolders('claim-x', dead, 200);
  const event2 = log.markHolders('claim-x', dead, 201); // still extinct: no duplicate
  const event3 = log.markHolders('claim-x', [...dead.slice(0, 1), ...departed], 202);

  // Descendant archive: chronicle stories only, predicates/evidence never restored.
  const archive = descendantArchiveAccess({
    chronicleFacts: ['knower-1 taught the ash rule in winter 41'],
    predicates: [{ k: 'item', v: 'ash' }],
    evidence: [{ id: 'ev-9', hit: true }],
  });

  // Command: a new villager witnesses the pattern → rediscovery.
  const rediscovered = log.rediscover('claim-x', 'a042', 500);

  return {
    lostEmitted: event1 !== null,
    lostCount: log.emitted().filter((e) => e.kind === 'KnowledgeLost').length,
    archiveRestoresPredicates: 'predicates' in archive,
    rediscovered: rediscovered !== null && rediscovered.kind === 'KnowledgeRediscovered',
  };
}

// --- Scenario 3: altar against the priest vote ---

export type AltarScenario = {
  passed: boolean;
  built: boolean;
  priestOpposed: boolean;
  forCount: number;
  againstCount: number;
};

/**
 * Genesis patch: 112 frozen adults, the priest holds one equal vote and casts
 * it against the altar motion. Command: call council + collect ballots. The
 * motion passes on quorum + majority despite priest opposition; the funded
 * vote with a valid reachable site builds the altar.
 */
export function demonstrateAltarAgainstPriest(): AltarScenario {
  const voters: Voter[] = Array.from({ length: 111 }, (_, i) => ({
    id: `v${String(i).padStart(3, '0')}`, ageYears: 30, alive: true, isPriest: false,
  }));
  voters.push({ id: 'priest', ageYears: 60, alive: true, isPriest: true });

  const session = openCouncilSession(168, voters, ['altar-motion'])!;
  const ballots: Ballot[] = [];
  // 60 villagers for; 51 villagers + the priest against; 112 submitted ≥ quorum 56.
  for (let i = 0; i < 60; i++) ballots.push({ motionId: 'altar-motion', voterId: `v${String(i).padStart(3, '0')}`, vote: 'for', submitted: true });
  for (let i = 60; i < 111; i++) ballots.push({ motionId: 'altar-motion', voterId: `v${String(i).padStart(3, '0')}`, vote: 'against', submitted: true });
  ballots.push({ motionId: 'altar-motion', voterId: 'priest', vote: 'against', submitted: true });

  const tally = tallyCouncil(collectBallots(session, ballots))[0]!;
  const vote = resolveAltarVote({
    funded: true, siteValid: true, siteReachable: true,
    priestVote: 'against',
    forCount: tally.for, againstCount: tally.against, quorumMet: tally.quorumMet,
  });

  return {
    passed: tally.passed,
    built: vote.built,
    priestOpposed: vote.priestOpposed,
    forCount: tally.for,
    againstCount: tally.against,
  };
}

// --- Scenario 4: being fade and priest arrival ---

export type FadeScenario = {
  vanished: boolean;
  fadeVisible: boolean;
  fadeRecord: FadeRecord | null;
  priestArrived: boolean;
  oldPriestRetired: boolean;
};

/**
 * Genesis patch: the being is present (5 worshippers). Commands: worshippers
 * depart; fast-forward 8,640 zero-worshipper ticks → the being vanishes with
 * a visible fade (altar ruin + chronicle). Separately, the priest-arrival
 * command fires once at faith share ≥ .2, retiring the old role.
 */
export function demonstrateBeingFadeAndPriestArrival(): FadeScenario {
  let being: BeingState = initialBeingState();
  // Patch: worship formed → present.
  being = updateBeingPhase(being, 5, 0).state;

  // Command: worshippers leave; fade clock runs to 8,640.
  let state = updateBeingPhase(being, 0, 10);
  for (let t = 11; t < 9 + BEING_FADE_TICKS; t++) state = updateBeingPhase(state.state, 0, t);
  const vanished = updateBeingPhase(state.state, 0, 9 + BEING_FADE_TICKS);
  const fadeRecord = recordVanishing(vanished.state, 9 + BEING_FADE_TICKS);

  // Command: new priest arrives once at faith share ≥ .2.
  const arrival = checkPriestArrival({ arrivalFired: false, oldPriestRetired: false }, 500, 0.25);

  return {
    vanished: vanished.state.phase === 'vanished',
    fadeVisible: fadeRecord !== null,
    fadeRecord,
    priestArrived: arrival.arrived,
    oldPriestRetired: arrival.state.oldPriestRetired,
  };
}
