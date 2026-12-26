import '../../../shared/contracts/index.ts';

// 08 §8.8 snapshot completeness checklist: every future-affecting field must survive round-trip.
const REQUIRED_FIELDS = [
  'runId', 'seed', 'runLocale', 'engineVersion', 'contentVersion', 'configRevision', 'effectiveRules',
  'activeLawIds', 'lawVersion', 'calendarOffsetTicks', 'geometryRevision', 'deterministicCounters',
  'lineageIndex', 'time', 'weather', 'rngState', 'village', 'agents', 'families', 'houses', 'places',
  'plots', 'items', 'relationships', 'hypotheses', 'activeEvents', 'resourceLots', 'ritualPlacements',
  'reservations', 'marketOrders', 'traders', 'pendingTrials', 'pendingInteractions', 'navigationQueue',
  'priceHistory', 'resourceReserves', 'monetaryLiabilities', 'contracts', 'estates', 'estateSettlement',
  'householdProposals', 'foodContracts', 'careRequests', 'chronicleFactsHash',
] as const;

const REQUIRED_NESTED: Record<string, string[]> = {
  village: ['name', 'treasury', 'prices', 'council', 'altar', 'being'],
  time: ['tick', 'step', 'hour', 'dayOfYear', 'season', 'year'],
  weather: ['kind', 'sinceFrame', 'lastRainTick', 'overrideUntilFrame', 'skyEvent'],
  effectiveRules: ['version', 'releaseDigest', 'tuning', 'enabledSystems', 'lawMode', 'targetPopulation',
    'minAdults', 'oracleEnabled', 'conceptionPopulationCeiling', 'catalogDigest', 'vocabularyDigest',
    'modelRevision', 'templatesDigest', 'layoutDigest'],
  priceHistory: ['emaPressure', 'consumptionDays', 'lastDay', 'taxRemainders'],
  village_council: ['pendingMotions', 'session', 'tax', 'lastSessionFrame', 'strangerRestrictionUntilFrame'],
  village_altar: ['built', 'glow', 'wishCount', 'lastOracleTick', 'placeId'],
  village_being: ['phase', 'power', 'wishPowerCost', 'noWorshipperTicks', 'operatorPowerOffset',
    'operatorOffsetUntilFrame', 'outstandingWishCosts', 'lastWishFrame'],
};

/** Returns missing future-affecting fields ([] = snapshot complete per 08 §8.8). */
export function validateSnapshotCompleteness(core: unknown): string[] {
  const missing: string[] = [];
  const obj = (core ?? {}) as Record<string, any>;
  for (const field of REQUIRED_FIELDS) {
    if (!(field in obj) || obj[field] === undefined) missing.push(field);
  }
  for (const [name, fields] of Object.entries(REQUIRED_NESTED)) {
    const target = name.startsWith('village_') ? obj.village?.[name.slice('village_'.length)] : obj[name];
    if (target === undefined) { missing.push(name); continue; }
    for (const field of fields) {
      if (!(field in target)) missing.push(`${name}.${field}`);
    }
  }
  return missing;
}
