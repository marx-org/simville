/** 28 reference God interventions from 16 §16.4 / 06 §6.5; no extensions included. */
export const REFERENCE_GOD_ACTIONS = [
  'crop_failure', 'bad_weather', 'plague', 'fine', 'spawn_stranger', 'festival', 'new_pastor',
  'fire', 'wolves', 'merchant_caravan', 'itinerant_preacher', 'theft', 'flood', 'lost_child',
  'tax_collector', 'inheritance', 'call_council', 'spawn_juggler', 'spawn_reckoner',
  'spawn_philosopher', 'spawn_astrologer', 'send_angel', 'angel_act', 'send_demon',
  'demon_whisper', 'awaken_being', 'strengthen_being', 'weaken_being',
] as const;

/** 6 v1.1 operator extensions from 06 §6.5; never silently included in v1 acceptance. */
export const EXTENSION_GOD_ACTIONS = [
  'set_season', 'grain_relief', 'place_altar', 'bless', 'curse', 'levy_tax',
] as const;
