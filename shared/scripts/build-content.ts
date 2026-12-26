import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildLayout } from '../src/content/layout.ts';
import { canonicalJson } from '../src/determinism/hash.ts';
import { assertValidContract, validateContract } from '../src/validate.ts';
import { sampleFromSchema } from '../src/sample.ts';
import { CONTRACT_SCHEMAS } from '../src/generated/schemas.ts';
import actionDefs from '../catalog/action-defs.json';
import godActionDefs from '../catalog/god-action-defs.json';
import templatesEn from '../catalog/templates.en.json';
import templatesPl from '../catalog/templates.pl.json';

const CONTENT_DIR = resolve(import.meta.dir, '../content');

const GENESIS_PACK = {
  version: 1,
  seed: 'thecity-001',
  elapsedTick: 0, dayOfYear: 1, year: 1, season: 'spring',
  weather: { kind: 'clear', sinceFrame: 0, lastRainTick: null, overrideUntilFrame: null, skyEvent: null },
  counts: { agents: 140, families: 50, homes: 60, plots: 48, workers: 94, elders: 18, children: 28, adults: 112, males: 70, females: 70 },
  ids: { agents: ['a001', 'a140'], families: ['f001', 'f050'], homes: ['h001', 'h060'], plots: ['p001', 'p048'] },
  bands: { workers: ['a001', 'a094'], elders: ['a095', 'a112'], children: ['a113', 'a140'] },
  familyComposition: {
    workerPairs: 'f001..f044', singles: 'f045..f050 (a089..a094; first 3 male, last 3 female)',
    eldersJoin: 'f001..f018', childrenJoin: 'f001..f028', sizes: { '4': 18, '3': 10, '2': 16, '1': 6 },
  },
  names: {
    male: ['Hans', 'Konrad', 'Veit', 'Lorenz', 'Jakob', 'Wilhelm', 'Hermann', 'Michael', 'Benedikt', 'Anton',
      'Franz', 'Sebastian', 'Severin', 'Rafael', 'Peter', 'Otto', 'Martin', 'Georg', 'Lukas', 'Thomas'],
    female: ['Cäcilia', 'Selma', 'Emma', 'Maria', 'Ida', 'Anna', 'Greta', 'Hedwig', 'Klara', 'Marta',
      'Lena', 'Rosa', 'Elise', 'Helene', 'Johanna', 'Agnes', 'Eva', 'Luise', 'Sofie', 'Berta'],
    surnames: ['Wolf', 'Haberkorn', 'Eichler', 'Wendrich', 'Kranz', 'Berger', 'Huber', 'Haller', 'Pichler', 'Lindner',
      'Moser', 'Riedl', 'Schmidt', 'Lang', 'Kern', 'Becker', 'Weber', 'Müller', 'Fischer', 'Braun'],
  },
  ages: { parentsOfChildren: [36, 50], otherWorkers: [18, 64], elders: [68, 80], children: [0, 17], bornTickFormula: '-(age*8640+uniformInteger(0,8639))', minParentChildGap: 18 },
  needs: { hunger: 20, energy: 80, loneliness: 20, curiosity: 30, boredom: 10, warmth: 100, health: 100,
    light: 50, shadow: 50, feltEmotion: 'calm', shownEmotion: 'calm', nextDecisionTick: 1 },
  traits: { adultOrdinary: [0.05, 0.95], authorityRespect: [-1, 1], childMutation: 0.08, minCosineDistance: 0.03, maxCandidateAttempts: 50, failureCode: 'GENESIS_INVALID' },
  coin: { totalPfennig: 2800000, treasuryPfennig: 560000, personalPfennig: 2240000,
    weightFormula: '1+(actorIndex mod 10)', leftoverOrder: 'ascending ID', hiddenCoin: 0 },
  // Whole display units; storage multiplies by 8 (20 §20.1/20.14).
  stockWholeUnits: { grain: 27540, bread: 840, wood: 16320, charcoal: 120, ore: 240, iron: 40, nails: 200,
    feverHerb: 0, wildFood: 0, salt: 0, ash: 0, oakBark: 0, ravenFeather: 0, water: 0 },
  stockAllocation: { householdShare: 0.8, villageShare: 0.2, households: 50, remainderBy: 'family ID',
    grainBreakdown: { dailyDemand: 210, days: 90, seedPerPlot: 180, plots: 48 },
    woodBreakdown: { dailyWorstCase: 272, days: 60 } },
  tools: {
    perRole: 'each farmer 1 tool; woodcutter 1 axe; burner 1 tool; miner 1 pick; smith 1 hammer; smelter 3 shared bellows; baker/innkeeper/priest/merchant/healer/clerk 1 generic tool; watchman 1 spear',
    villageSpares: { tool: 10, axe: 4, pick: 4, hammer: 4, bellows: 2, spear: 10 },
    idFormat: 'i-<kind>-<ordinal>', durability: 1, quality: 'standard', reservations: 0, loans: 0,
    siteOwners: 'village except tavern owned by a081',
  },
  reserves: {
    forestWood: { initial: 10000, regenPerDay: 300, cap: 30000 },
    ore: { initial: 10000, regenPerDay: 0 },
    game: { initial: 100, regenPerDay: 20, cap: 200 },
    meadowHerbs: { initial: 100 },
    water: { initial: 100, regenPerDay: 100 },
  },
  initialCulture: {
    lawCountRange: [6, 10], requiredLawIds: ['L001'], minWinterRows: 2,
    winterRowCandidates: ['L004', 'L005', 'L012'], lawMode: 'fixed',
    traditionsCount: 13, holderCountRange: [3, 15], initialConfidence: 0.7,
    initialInertia: 'normal', initialTestEvidence: [],
    faith: 0, altarBuilt: false, beingPhase: 'latent', beingPower: 0,
    priestSchedule: '05 schedule (05 §5.3)', civicAgenda: [], freeFestival: false,
  },
  provisioner: { arrivalDay: 1, arrivalHour: 8, dailyQuota: 450, annualQuota: 120000 },
  firstCaravan: { day: 90, jitterDays: 30 },
  // 20 §20.4 exact base prices, cover targets and startup daily-consumption floors.
  basePricesPfennig: { grain: 5, bread: 10, wood: 3, charcoal: 12, ore: 20, iron: 80, nails: 8,
    tool: 400, spear: 250, feverHerb: 15, wildFood: 6, salt: 5, ash: 2, oakBark: 3, ravenFeather: 5, water: 1 },
  targetCoverDays: { grain: 60, bread: 3, wildFood: 2, wood: 30, charcoal: 20, ore: 20, iron: 40,
    nails: 60, feverHerb: 10, salt: 30, ash: 10, oakBark: 10, ravenFeather: 30, water: 1 },
  startupDailyConsumptionFloor: { grain: 105, wood: 272, charcoal: 6, ore: 12, iron: 3, nails: 1,
    feverHerb: 1, bread: 210, wildFood: 50, salt: 1, ash: 1, oakBark: 1, ravenFeather: 1, water: 1 },
};

const ROLES = {
  source: '20 §20.14 / §20.16',
  skillPrimary: 0.5, skillOther: 0.2, aptitudeRange: [0.2, 0.8],
  dependentBands: ['elders', 'children'], apprenticeAssistHoursPerDay: 6,
  roles: [
    { id: 'farmer', workerRange: [1, 55], actions: ['farm_field', 'pick_herb'] },
    { id: 'woodcutter', workerRange: [56, 61], actions: ['chop_wood'] },
    { id: 'charcoal_burner', workerRange: [62, 63], actions: ['burn_charcoal'] },
    { id: 'miner', workerRange: [64, 69], actions: ['mine_ore'] },
    { id: 'smith', workerRange: [70, 76], actions: ['smelt_iron', 'forge_item', 'repair_tool'] },
    { id: 'baker', workerRange: [77, 80], actions: ['bake_bread'] },
    { id: 'innkeeper', workerRange: [81, 83], actions: ['serve_tavern'] },
    { id: 'priest', workerRange: [84, 84], actions: ['preach_service'] },
    { id: 'merchant', workerRange: [85, 88], actions: ['tend_stall', 'trade_market'] },
    { id: 'night_watchman', workerRange: [89, 91], actions: ['keep_watch'] },
    { id: 'healer', workerRange: [92, 93], actions: ['care_patient', 'pick_herb'] },
    { id: 'clerk', workerRange: [94, 94], actions: ['record_business'] },
  ],
  plotOwnership: { ownedPlots: 'p001..p040 owner=f(1+(plot-1) mod 28)', commonPlots: 'p041..p048',
    commonStewards: 'spare second farmers in families 13..20', commonSeedPerPlot: 180 },
  shiftPayPfennigPerDay: { clerk: 20, priest: 20 },
};

const RECIPES = {
  subunitScale: 8,
  recipes: [
    { id: 'bread', inputs: { grain: 4 }, outputs: { bread: 8 }, durationHours: null, source: '20 §20.10' },
    { id: 'ash', inputs: { wood: 1 }, outputs: { ash: 1 }, durationHours: 1, source: '21 §21.9' },
    { id: 'chop_wood', inputs: {}, outputs: { wood: 24 }, durationHours: null, source: '20 §20.10' },
    { id: 'forge_tool', inputs: { iron: 1, charcoal: 1 }, outputs: { tool: 1 }, durationHours: 4, variants: ['tool', 'axe', 'pick', 'hammer'], source: '20 §20.10' },
    { id: 'forge_bellows', inputs: { wood: 2, iron: 1 }, outputs: { bellows: 1 }, durationHours: 4, source: '20 §20.10' },
    { id: 'forge_spear', inputs: { iron: 1, wood: 1 }, outputs: { spear: 1 }, durationHours: 4, source: '20 §20.10' },
    { id: 'forge_nails', inputs: { iron: 0.5 }, outputs: { nails: 4 }, durationHours: 4, source: '20 §20.10' },
    { id: 'repair_tool', inputs: { iron: 0.5 }, feePfennig: 20, durabilityGain: 0.5, durabilityCap: 1, durationHours: 1, source: '20 §20.10' },
    { id: 'process_bread_exchange', inputs: { grain: 3 }, feePfennig: 8, outputs: { bread: 8 }, source: '20 §20.15' },
  ],
  ironQualityWearMultiplier: { good: 0.8, standard: 1.0, poor: 1.2 },
};

const VOCABULARY = {
  source: '21 §21.2', maxConjunctionFacts: 3, moonCycleDays: 30, signBucketDays: 45,
  factKinds: {
    weather: ['clear', 'rain', 'fog', 'storm', 'snow'],
    rainedWithinHours: 'number (threshold: elapsed hours <= v; missing rain = neverRained sentinel)',
    timeOfDay: ['dawn', 'day', 'dusk', 'night'],
    moon: ['new', 'waxing', 'full', 'waning'],
    skyEvent: ['none', 'shootingStar'],
    pendulumSpin: ['left', 'right'],
    sign: ['ram', 'bull', 'twins', 'crab', 'lion', 'maid', 'scales', 'scorpion'],
    place: 'PlaceKind | PlaceId',
    item: ['salt', 'ash', 'silverBell', 'ravenFeather', 'copperRing', 'luckyCoin', 'amulet', 'oakBark', 'tinCharm', 'pendulum', 'herb'],
    itemPlacement: ['threshold', 'doorOfStable', 'hearth', 'field', 'body'],
    activity: 'ActionId',
    season: ['spring', 'summer', 'autumn', 'winter'],
    companion: ['alone', 'withPriest', 'withChild', 'withCrowd'],
  },
  outcomeKinds: {
    recovered: ['fever', 'gout'], sickened: ['fever', 'gout'], seedRotted: [], seedSprouted: [],
    wolfAttack: [], toolBroke: [], quarrel: [], goodHarvest: [], ironQuality: ['good', 'poor'],
    luckyDay: [], badWell: [], pregnant: [],
  },
  outcomeBaselines: {
    'recovered(sick-day)': 0.10, 'sickened(close infected contact)': 0.02,
    'seedRotted(plot/day; x2 if moisture>0.8)': 0.001, 'seedSprouted(newly-sown plot/day)': 0.25,
    'wolfAttack(isolated forest trip; winter x2)': 0.01,
    'toolBroke(performing hour; max(0,0.02*(0.2-durability)/0.2))': 'formula',
    'quarrel(social encounter)': 0.05, 'goodHarvest(at harvest)': 0.70,
    'ironQuality(good at forge completion)': 0.70, 'luckyDay(daily opportunity)': 0.10,
    'badWell(daily water sample)': 0.05, 'pregnant(eligible seasonal attempt)': 0.25,
  },
 effects: { goodHarvest: '1.1 vs 0.9 yield multiplier', luckyDay: '+2 mood event, no minted goods', badWell: 'sickness exposure' },
};

const LAW_ROWS: [string, unknown[], { outcome: unknown; deltaP: number; relative?: boolean }][] = [
  ['L001', [{ k: 'item', v: 'herb' }, { k: 'rainedWithinHours', v: 6 }], { outcome: { k: 'recovered', v: 'fever' }, deltaP: 0.55 }],
  ['L002', [{ k: 'item', v: 'ash' }, { k: 'itemPlacement', v: 'threshold' }], { outcome: { k: 'wolfAttack' }, deltaP: -0.40, relative: true }],
  ['L003', [{ k: 'item', v: 'oakBark' }, { k: 'activity', v: 'forge_item' }], { outcome: { k: 'ironQuality', v: 'good' }, deltaP: 0.25 }],
  ['L004', [{ k: 'season', v: 'winter' }, { k: 'item', v: 'copperRing' }, { k: 'itemPlacement', v: 'body' }], { outcome: { k: 'sickened', v: 'fever' }, deltaP: -0.30, relative: true }],
  ['L005', [{ k: 'season', v: 'winter' }, { k: 'item', v: 'amulet' }, { k: 'itemPlacement', v: 'body' }, { k: 'timeOfDay', v: 'night' }], { outcome: { k: 'wolfAttack' }, deltaP: -0.35, relative: true }],
  ['L006', [{ k: 'item', v: 'salt' }, { k: 'itemPlacement', v: 'field' }, { k: 'season', v: 'spring' }], { outcome: { k: 'seedRotted' }, deltaP: -0.10 }],
  ['L007', [{ k: 'item', v: 'ash' }, { k: 'itemPlacement', v: 'field' }, { k: 'season', v: 'summer' }], { outcome: { k: 'goodHarvest' }, deltaP: 0.15 }],
  ['L008', [{ k: 'item', v: 'silverBell' }, { k: 'itemPlacement', v: 'field' }, { k: 'timeOfDay', v: 'dawn' }], { outcome: { k: 'seedSprouted' }, deltaP: 0.20 }],
  ['L009', [{ k: 'item', v: 'oakBark' }, { k: 'itemPlacement', v: 'threshold' }, { k: 'weather', v: 'fog' }], { outcome: { k: 'quarrel' }, deltaP: -0.15 }],
  ['L010', [{ k: 'item', v: 'pendulum' }, { k: 'itemPlacement', v: 'body' }, { k: 'weather', v: 'rain' }], { outcome: { k: 'recovered' }, deltaP: 0.15 }],
  ['L011', [{ k: 'item', v: 'copperRing' }, { k: 'itemPlacement', v: 'field' }, { k: 'moon', v: 'full' }], { outcome: { k: 'seedRotted' }, deltaP: 0.15 }],
  ['L012', [{ k: 'item', v: 'tinCharm' }, { k: 'itemPlacement', v: 'body' }, { k: 'season', v: 'winter' }], { outcome: { k: 'recovered' }, deltaP: -0.08 }],
  ['L013', [{ k: 'item', v: 'salt' }, { k: 'itemPlacement', v: 'hearth' }, { k: 'timeOfDay', v: 'night' }], { outcome: { k: 'toolBroke' }, deltaP: 0.10 }],
  ['L014', [{ k: 'item', v: 'oakBark' }, { k: 'itemPlacement', v: 'field' }, { k: 'sign', v: 'bull' }], { outcome: { k: 'goodHarvest' }, deltaP: 0.15 }],
  ['L015', [{ k: 'item', v: 'amulet' }, { k: 'itemPlacement', v: 'threshold' }, { k: 'weather', v: 'storm' }], { outcome: { k: 'sickened' }, deltaP: 0.10 }],
  ['L016', [{ k: 'item', v: 'pendulum' }, { k: 'itemPlacement', v: 'field' }, { k: 'timeOfDay', v: 'dusk' }], { outcome: { k: 'seedSprouted' }, deltaP: -0.15 }],
  ['L017', [{ k: 'item', v: 'ash' }, { k: 'itemPlacement', v: 'body' }, { k: 'season', v: 'summer' }], { outcome: { k: 'luckyDay' }, deltaP: 0.15 }],
  ['L018', [{ k: 'item', v: 'silverBell' }, { k: 'itemPlacement', v: 'hearth' }, { k: 'weather', v: 'snow' }], { outcome: { k: 'quarrel' }, deltaP: 0.15 }],
  ['L019', [{ k: 'item', v: 'salt' }, { k: 'itemPlacement', v: 'body' }, { k: 'moon', v: 'new' }], { outcome: { k: 'recovered' }, deltaP: 0.12 }],
  ['L020', [{ k: 'item', v: 'copperRing' }, { k: 'itemPlacement', v: 'hearth' }, { k: 'timeOfDay', v: 'dawn' }], { outcome: { k: 'ironQuality', v: 'good' }, deltaP: -0.15 }],
  ['L021', [{ k: 'item', v: 'oakBark' }, { k: 'itemPlacement', v: 'body' }, { k: 'season', v: 'autumn' }], { outcome: { k: 'sickened' }, deltaP: -0.25, relative: true }],
  ['L022', [{ k: 'item', v: 'tinCharm' }, { k: 'itemPlacement', v: 'field' }, { k: 'sign', v: 'scales' }], { outcome: { k: 'seedRotted' }, deltaP: 0.15 }],
  ['L023', [{ k: 'item', v: 'amulet' }, { k: 'itemPlacement', v: 'field' }, { k: 'weather', v: 'fog' }], { outcome: { k: 'goodHarvest' }, deltaP: -0.15 }],
  ['L024', [{ k: 'item', v: 'ash' }, { k: 'itemPlacement', v: 'threshold' }, { k: 'companion', v: 'withCrowd' }], { outcome: { k: 'quarrel' }, deltaP: -0.10 }],
  ['L025', [{ k: 'item', v: 'pendulum' }, { k: 'itemPlacement', v: 'hearth' }, { k: 'moon', v: 'waxing' }], { outcome: { k: 'luckyDay' }, deltaP: 0.15 }],
];

const TRADITIONS = {
  source: '20 §20.14 / 21 §21.3 / 21 §21.10',
  canonicalCount: 13,
  ids: ['oak', 'herb', 'Ram', 'raven', 'salt', 'ash', 'copper', 'pendulum', 'bathing', 'silence', 'luckyCoin', 'tin', 'silverBellFog'],
  negativeControls: ['ravenFeather', 'Ram', 'stable-ash-twig', 'salt-threshold', 'tin-fever cure', 'full-moon river pregnancy'],
  sourceClaims: [
    { claim: 'copper rings prevent gout', when: [{ k: 'item', v: 'copperRing' }, { k: 'itemPlacement', v: 'body' }], outcome: { k: 'sickened', v: 'gout' }, direction: 'lowers', hook: 'eligible age>=40 patient cohorts; no-ring controls', windowDays: 30 },
    { claim: 'left-spinning pendulum finds bad water', when: [{ k: 'item', v: 'pendulum' }, { k: 'pendulumSpin', v: 'left' }], outcome: { k: 'badWell' }, direction: 'raises', hook: 'test_well physical spin + actual water sample; right-spin controls', windowDays: 1 },
    { claim: 'river bathing at full moon helps pregnancy', when: [{ k: 'moon', v: 'full' }, { k: 'activity', v: 'bathe_river' }, { k: 'place', v: 'riverbank' }], outcome: { k: 'pregnant' }, direction: 'raises', hook: 'consenting couples, non-bathing control at same moon/time', windowDays: 360 },
    { claim: 'silence at shooting star brings business luck', when: [{ k: 'skyEvent', v: 'shootingStar' }, { k: 'activity', v: 'stay_silent' }], outcome: { k: 'luckyDay' }, direction: 'raises', hook: 'witnessed omen/silence, next-day actual market-fill; speaking control', windowDays: 30 },
    { claim: 'merchant lucky coins', when: [{ k: 'item', v: 'luckyCoin' }, { k: 'place', v: 'market' }], outcome: { k: 'luckyDay' }, direction: 'raises', hook: 'purchased coin; no-coin actual trade controls', windowDays: 30 },
    { claim: 'tin charms cure fever', when: [{ k: 'item', v: 'tinCharm' }, { k: 'itemPlacement', v: 'body' }], outcome: { k: 'recovered', v: 'fever' }, direction: 'raises', hook: 'actual fever patient/control cohorts', windowDays: 30 },
    { claim: 'ash twig over stable door deters wolves', when: [{ k: 'item', v: 'ash' }, { k: 'itemPlacement', v: 'doorOfStable' }], outcome: { k: 'wolfAttack' }, direction: 'lowers', hook: 'eligible trips near stable-door anchors; no-placement control', windowDays: 30 },
    { claim: 'salt threshold keeps plague away', when: [{ k: 'item', v: 'salt' }, { k: 'itemPlacement', v: 'threshold' }], outcome: { k: 'sickened', v: 'fever' }, direction: 'lowers', hook: 'fever contact cohorts, not gout', windowDays: 30 },
    { claim: 'silver bell during fog spreads plague', when: [{ k: 'item', v: 'silverBell' }, { k: 'weather', v: 'fog' }], outcome: { k: 'sickened', v: 'fever' }, direction: 'raises', hook: 'real fog/contact cohorts, no-bell controls; not snow/hearth quarrel law', windowDays: 30 },
  ],
  ritualPropPricesPfennig: { salt: 5, copperRing: 50, tinCharm: 50, luckyCoin: 50, pendulum: 100, silverBell: 100 },
};

const ALIASES = {
  source: '19 §19.3',
  map: {
    warn_council: 'report_to_council',
    confront_publicly: 'confront',
    work: 'role action',
    brawl: 'harm',
    spread: 'tell_hypothesis',
    ask_for_it: 'gift request',
    walk_away: 'no material effect',
    avoid: 'no material effect',
    ignore: 'no material effect',
  },
};

const MODEL_REGISTRY = {
  version: 1,
  policy: { allowNonCommercial: true },
  models: {
    'jeff-4b': {
      adapter: 'jeff-http', endpoint: 'http://127.0.0.1:8013/v1/systemone', modelId: 'Jeff-1.1-Qwen-4B',
      license: { id: 'CC BY-NC 4.0', commercialUse: false, codeLicense: 'Apache-2.0', notes: 'NVIDIA CUDA only; weights CC BY-NC 4.0 (07 §7.13)' },
      capabilities: ['decision'],
      limits: { maxConcurrency: 12, maxQueue: 25, maxContextTokens: 8192, deadlineMs: 200 },
      promptProfile: 'decision-en-v1', serve: 'jeff-serve <model-folder> --host 0.0.0.0 --port 8013',
    },
    'nemotron-30b': {
      adapter: 'openai-chat', endpoint: 'http://127.0.0.1:8000/v1/chat/completions', modelId: 'NVIDIA Nemotron 3 Nano 30B-A3B NVFP4',
      license: { id: 'NVIDIA Nemotron Open Model License (v. Dec 15, 2025)', commercialUse: true,
        notes: 'Licensed by NVIDIA Corporation under the NVIDIA Nemotron Model License' },
      capabilities: ['dialogue', 'narrative', 'whisper'],
      limits: { maxConcurrency: 4, maxQueue: 17, deadlineMs: 6000, narrativeDeadlineMs: 20000 },
      promptProfile: 'prose-v1', promptProfiles: { en: 'prose-en-v1', pl: 'prose-pl-v1' },
    },
    'gemma-4-26b': {
      adapter: 'openai-chat', endpoint: 'http://127.0.0.1:8000/v1/chat/completions', modelId: 'Gemma 4 26B A4B',
      license: { id: 'Apache-2.0', commercialUse: true },
      capabilities: ['dialogue', 'narrative', 'whisper'],
      limits: { maxConcurrency: 4, maxQueue: 17, deadlineMs: 6000, narrativeDeadlineMs: 20000 },
      promptProfile: 'prose-v1', promptProfiles: { en: 'prose-en-v1', pl: 'prose-pl-v1' },
    },
    'logprobs-decision': {
      adapter: 'openai-logprobs', endpoint: 'http://127.0.0.1:8000/v1/chat/completions', modelId: 'configurable-logprobs-model',
      license: { id: 'byo', commercialUse: 'unknown', notes: 'User-supplied local model with logprobs support' },
      capabilities: ['decision'],
      limits: { maxConcurrency: 12, maxQueue: 25, deadlineMs: 200 },
      promptProfile: 'decision-en-v1',
    },
  },
  slots: {
    decision: { primary: 'rules', fallbackChain: [], deadlineMs: 200, tickFraction: 0.5 },
    dialogue: { primary: 'templates', fallbackChain: [], deadlineMs: 6000, tickFraction: 1.0 },
    narrative: { primary: 'structured-templates', fallbackChain: [], deadlineMs: 20000 },
    whisper: { primary: 'templates', fallbackChain: [], deadlineMs: 6000, tickFraction: 1.0 },
  },
};

const PROFILES = {
  source: '11 §11.1',
  'mac-dev': { name: 'mac-dev', maxSpeed: 60, db: { backend: 'sqlite' },
    modelsConfig: 'config/models.mac-dev.json',
    limitsOverride: { 'local-ollama': { maxConcurrency: 2 } },
    endpointAllowlist: ['127.0.0.1:11434', 'localhost:11434'] },
  'gpu-box': { name: 'gpu-box', maxSpeed: 600, db: { backend: 'sqlite' },
    modelsConfig: 'config/models.json', endpointAllowlist: ['127.0.0.1:8013', '127.0.0.1:8000'] },
  k8s: { name: 'k8s', maxSpeed: 600, db: { backend: 'postgres' },
    modelsConfig: 'config/models.json', endpointAllowlist: [] },
};

const REQUIRED_ASSETS = [
  'house-level1', 'house-level2', 'house-level3', 'church-module', 'tavern-module', 'workshop-module',
  'villager-body', 'villager-head', 'villager-hat', 'villager-cloak',
  'tree', 'rock', 'stall', 'well',
  'terrain-atlas', 'roof-atlas', 'wood-atlas', 'stone-atlas', 'parchment-atlas',
  'font-latin-extended', 'local-decoder-transcoder',
] as const;

function buildAssetManifest() {
  return {
    version: 1,
    source: '17 §17.10',
    status: 'procedural-placeholders-p0',
    entries: REQUIRED_ASSETS.map((id) => {
      const descriptor = canonicalJson({ id, status: 'procedural-placeholders-p0', version: 1 });
      return {
        id, kind: id.startsWith('font') ? 'font' : id.includes('decoder') ? 'decoder' :
          id.endsWith('atlas') ? 'texture' : 'model',
        path: `assets/placeholders/${id}.json`,
        sha256: createHash('sha256').update(descriptor, 'utf8').digest('hex'),
        bytes: Buffer.byteLength(descriptor, 'utf8'),
        license: 'procedural placeholder (no external asset; FLUX.1 [dev] NC for P4 textures)',
        provenance: '17 §17.10 starter asset contract',
      };
    }),
  };
}

function buildActionCatalog() {
  const categories: Record<string, { category: string; tags: string[]; risk: number; severity: number; durationHours: number | null }> = {};
  for (const id of Object.keys(actionDefs)) {
    let category = 'ordinary';
    const tags: string[] = [];
    if (['rest_idle', 'wander', 'sleep', 'hide_home', 'flee_home'].includes(id)) { category = 'rest'; tags.push('solitary'); }
    else if (['chat', 'gossip', 'tell_hypothesis'].includes(id)) { category = 'social'; tags.push('gossip'); }
    else if (['gift', 'help_neighbor', 'comfort', 'care_patient'].includes(id)) { category = 'prosocial'; tags.push('prosocial'); }
    else if (['steal', 'lie', 'harm'].includes(id)) { category = 'transgression'; tags.push('transgression'); }
    else if (['attend_church', 'worship_altar', 'wish_at_altar', 'confess', 'preach_service'].includes(id)) { category = 'faith'; tags.push('faith'); }
    else if (['forage', 'chop_wood', 'mine_ore', 'hunt_game', 'explore_edge', 'test_well', 'bathe_river', 'wolves', 'fire', 'flood'].includes(id)) { category = 'risky'; tags.push('risky'); }
    const risk = ['forage', 'chop_wood', 'mine_ore', 'burn_charcoal', 'smelt_iron', 'explore_edge', 'test_well'].includes(id) ? 0.4
      : ['hunt_game', 'join_hunt'].includes(id) ? 0.7
      : ['hide_home', 'flee_home', 'protect_stock', 'warn_neighbors'].includes(id) ? 1 : 0;
    const severity = id === 'steal' ? 0.6 : id === 'lie' ? 0.3 : id === 'harm' ? 0.8 : id === 'wish_at_altar' ? 0.8 : 0;
    const explicitHours: Record<string, number> = {
      test_well: 1, bathe_river: 1, stay_silent: 1, care_patient: 2,
      record_business: 2, persuade: 1, place_ritual: 1, acquire_ritual: 2,
    };
    categories[id] = { category, tags, risk, severity, durationHours: explicitHours[id] ?? null };
  }
  return {
    source: '19 §19.7–19.8',
    tagsRule: '19 §19.8 default tags; severity malice wish 0.8 applies to wish_at_altar(kind=malice)',
    toolDurabilityThresholdAtStart: 0.2, toolDurationMultiplierWhenWorn: 2,
    serviceAvailability: { church: [6, 18, 2], tavern: [12, 24, 0], market: [8, 18, 0] },
    entries: Object.fromEntries(Object.entries(actionDefs).map(([id, def]) => [id, {
      ...def, ...categories[id], destination: null,
    }])),
  };
}

const RESOLUTION_CATALOG = {
  source: '19 §19.7 / contract:actions',
  entries: {
    rumor: ['accept', 'question', 'spread', 'ignore'],
    vote: ['for', 'against', 'abstain'],
    job: ['accept', 'decline'],
    household: ['consent', 'refuse'],
    conception: ['consent', 'refuse'],
    tax: ['hide_coin', 'ask_exemption'],
    gift_request: ['ask', 'walk_away'],
    notice: ['ignore', 'avoid'],
    care: ['accept', 'decline'],
  },
};

function main(): void {
  mkdirSync(CONTENT_DIR, { recursive: true });
  const { layout, omittedProps } = buildLayout();
  assertValidContract('LayoutDef', layout);
  assertValidContract('ModelRegistry', MODEL_REGISTRY);
  assertValidContract('Weather', GENESIS_PACK.weather);
  assertValidContract('RuleConfig', sampleFromSchema(CONTRACT_SCHEMAS['RuleConfig']!));

  const files: Record<string, unknown> = {
    'layout.json': layout,
    'layout-omissions.json': { omittedProps, source: '17 §17.10' },
    'genesis-pack.json': GENESIS_PACK,
    'roles.json': ROLES,
    'recipes.json': RECIPES,
    'action-catalog.json': buildActionCatalog(),
    'resolution-catalog.json': RESOLUTION_CATALOG,
    'god-action-catalog.json': godActionDefs,
    'vocabulary.json': VOCABULARY,
    'hidden_laws.json': LAW_ROWS.map(([id, when, effect]) => ({ id, when: { all: when }, effect })),
    'traditions.json': TRADITIONS,
    'templates.en.json': templatesEn,
    'templates.pl.json': templatesPl,
    'aliases.json': ALIASES,
    'model-registry.json': MODEL_REGISTRY,
    'profiles.json': PROFILES,
    'asset-manifest.json': buildAssetManifest(),
  };

  const digests: Record<string, string> = {};
  for (const [name, data] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const text = JSON.stringify(data, null, 2) + '\n';
    writeFileSync(join(CONTENT_DIR, name), text);
    digests[name] = createHash('sha256').update(text, 'utf8').digest('hex');
  }
  const contentVersion = createHash('sha256').update(canonicalJson(digests), 'utf8').digest('hex');
  writeFileSync(join(CONTENT_DIR, 'manifest.json'), JSON.stringify({
    version: 1,
    contentVersion,
    digests,
  }, null, 2) + '\n');
  console.log(`Content bundle built: ${Object.keys(files).length} files, contentVersion=${contentVersion}`);
}

if (import.meta.main) main();
