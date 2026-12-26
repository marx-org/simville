type ZoneRef = { kind: 'village' } | { kind: 'places'; placeIds: PlaceId[] }
  | { kind: 'circle'; center: Point2; radius: number };
type HazardArgs = { zone?: ZoneRef; severity?: number; durationHours?: number };
type StrangerArgs = { name?: string; archetype?: 'ordinary' | 'juggler' | 'reckoner' | 'philosopher' | 'astrologer' | 'preacher' };
interface TaxInput { kind: 'head' | 'income'; amountPfennig?: number; rateBasisPoints?: number; exemptAgentIds?: AgentId[] }
interface GodParamsMap {
  crop_failure: { plotIds?: PlotId[] };
  bad_weather: { weather?: WeatherKind; durationHours?: number };
  plague: HazardArgs & { targetIds?: AgentId[] };
  fine: { targetId: AgentId; amountPfennig?: number };
  spawn_stranger: StrangerArgs;
  festival: { budgetPfennig?: number; attendeeLimit?: number };
  new_pastor: { name?: string };
  fire: HazardArgs;
  wolves: HazardArgs;
  merchant_caravan: { stockUnits?: Partial<Record<ResourceId, number>>; itemCounts?: Partial<Record<ItemKind, number>>; pursePfennig?: number };
  itinerant_preacher: { name?: string };
  theft: { victimId: AgentId; thiefId?: AgentId; amountPfennig?: number };
  flood: HazardArgs;
  lost_child: { childId: AgentId; zone?: ZoneRef };
  tax_collector: { amountPfennig?: number };
  inheritance: { targetId: AgentId; amountPfennig?: number };
  call_council: { motion?: MotionInput };
  spawn_juggler: { name?: string };
  spawn_reckoner: { name?: string };
  spawn_philosopher: { name?: string };
  spawn_astrologer: { name?: string };
  send_angel: Record<string, never>;
  angel_act: { targetId: AgentId; suggestion?: 'gift_food' | 'comfort' };
  send_demon: Record<string, never>;
  demon_whisper: { targetId: AgentId; suggestion?: 'steal' | 'refuse_tax' };
  awaken_being: Record<string, never>;
  strengthen_being: Record<string, never>;
  weaken_being: Record<string, never>;
  set_season: { season: Season };
  grain_relief: { quantity?: number; placeId?: PlaceId };
  place_altar: { position?: Point2 };
  bless: { targetId: AgentId };
  curse: { targetId: AgentId };
  levy_tax: TaxInput;
}
type GodActionId = keyof GodParamsMap;
type GodCommand = { [K in GodActionId]: { commandId: string; action: K; params: GodParamsMap[K]; confirm?: boolean; locale?: Locale } }[GodActionId];
type PauseInput = { commandId: string; paused: boolean };
type SpeedInput = { commandId: string; speed: 1 | 10 | 60 | 600 };
type CreateWorldInput = { commandId: string; seed: string; runLocale: Locale };
type ModelConfigInput = { commandId: string; expectedRevision: string; registry: ModelRegistry };
