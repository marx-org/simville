type EntityId = string;
type AgentId = EntityId;
type FamilyId = EntityId;
type PlaceId = EntityId;
type HouseId = PlaceId;
type PlotId = EntityId;
type ItemId = EntityId;
type HypothesisId = EntityId;
type EventId = EntityId;
type EntryId = EntityId;
type OptionId = EntityId;
type FrameNo = number;
type Locale = 'en' | 'pl';
type Season = 'spring' | 'summer' | 'autumn' | 'winter';
type WeatherKind = 'clear' | 'rain' | 'fog' | 'storm' | 'snow';
type RoleId = 'farmer' | 'woodcutter' | 'charcoal_burner' | 'miner' | 'smith'
  | 'baker' | 'innkeeper' | 'priest' | 'merchant' | 'night_watchman' | 'healer' | 'clerk';
type ProfessionKey = RoleId | 'dependent' | 'juggler' | 'reckoner' | 'philosopher'
  | 'astrologer' | 'angel' | 'demon' | 'preacher';
type PlaceKind = 'house' | 'tavern' | 'church' | 'smelter' | 'forge' | 'kiln'
  | 'mine' | 'bakery' | 'market' | 'well' | 'altar' | 'field' | 'council_hall'
  | 'meadow' | 'forest' | 'forest_edge' | 'riverbank' | 'shelter' | 'clinic';
type ResourceId = 'grain' | 'feverHerb' | 'wood' | 'charcoal' | 'ore' | 'iron'
  | 'nails' | 'bread' | 'wildFood' | 'salt' | 'ash' | 'oakBark' | 'ravenFeather' | 'water';
type ItemKind = 'tool' | 'axe' | 'pick' | 'hammer' | 'bellows' | 'spear'
  | 'silverBell' | 'copperRing' | 'luckyCoin' | 'amulet' | 'tinCharm' | 'pendulum';
type Quality = 'good' | 'standard' | 'poor';
type AccountRef = { kind: 'agent' | 'family' | 'place' | 'village' | 'trader' | 'estate'; id: EntityId };
type CashRef = { kind: 'agent_cash' | 'agent_hidden' | 'treasury' | 'trader_purse' | 'estate'; id: EntityId };
type Point2 = { x: number; z: number };
type NeedId = 'hunger' | 'energy' | 'loneliness' | 'curiosity' | 'boredom' | 'conscience';
type Needs = Record<NeedId, number>;
type TraitId = 'curiosity' | 'anxiety' | 'sociability' | 'stubbornness' | 'empathy'
  | 'boldness' | 'piety' | 'temper' | 'authorityRespect' | 'fearlessness';
type Temperament = Record<TraitId, number>;
type RoleSkills = Record<RoleId, number>;
type Emotion = 'calm' | 'joy' | 'fear' | 'anger' | 'grief' | 'shame' | 'wonder' | 'suspicion' | 'devotion';
interface Weather {
  kind: WeatherKind; sinceFrame: FrameNo; lastRainTick: number | null;
  overrideUntilFrame: FrameNo | null;
  skyEvent: { kind: 'shootingStar'; startFrame: FrameNo; endFrame: FrameNo; witnessIds: AgentId[] } | null;
}
interface Family {
  id: FamilyId; surname: string; founderId: AgentId | null; houseId: HouseId | null;
}
interface Place {
  id: PlaceId; kind: PlaceKind; nameKey: string; position: Point2;
  width: number; depth: number; rotation: number; capacity: number;
  anchor: Point2; owner: AccountRef; recipeKey: string | null;
  closedUntilFrame: FrameNo | null; geometryRevision: number;
}
interface Item {
  id: ItemId; kind: ItemKind; owner: AccountRef; location: AccountRef;
  durability: number; quality: Quality; reservationId: string | null;
  loan: { borrowerId: AgentId; untilFrame: FrameNo } | null;
}
interface ResourceLot {
  id: string; resource: ResourceId; account: AccountRef; quantitySubunits: number;
  createdFrame: FrameNo; harvestedTick: number | null; rainTickAtHarvest: number | null;
  quality: Quality; spoilageCarry: number; reservationId: string | null;
}
type ReservedValue = { kind: 'resource'; lotId: string; quantitySubunits: number }
  | { kind: 'item'; itemId: ItemId }
  | { kind: 'coin'; payer: CashRef; amountPfennig: number }
  | { kind: 'slot'; placeId: PlaceId; count: number };
interface Reservation {
  id: string; owner: AccountRef; jobId: string; value: ReservedValue;
  createdFrame: FrameNo; expiresFrame: FrameNo; status: 'held' | 'consumed' | 'released';
}
interface MarketOrder {
  id: string; owner: AccountRef; payer: CashRef; side: 'buy' | 'sell';
  goods: { resource: ResourceId } | { itemId: ItemId; kind: ItemKind };
  originalQuantitySubunits: number; remainingQuantitySubunits: number; limitPricePfennig: number;
  reservationIds: string[]; createdFrame: FrameNo; expiresFrame: FrameNo;
  luckyPriority: boolean; status: 'open' | 'filled' | 'cancelled';
}
interface Trader {
  id: string; kind: 'provisioner' | 'caravan'; pursePfennig: number;
  arrivalFrame: FrameNo; departureFrame: FrameNo; delayedUntilFrame: FrameNo | null;
  annualQuotaRemaining: number | null; quotaYear: number;
  dailyQuotaRemaining: number | null; quotaDay: number; orderIds: string[];
}
interface MonetaryLiability {
  id: string; debtor: CashRef; creditor: CashRef;
  kind: 'tax' | 'fine' | 'contract'; originalPfennig: number; outstandingPfennig: number;
  createdFrame: FrameNo; dueFrame: FrameNo; verified: boolean;
  status: 'open' | 'paid' | 'written_off';
}
interface WorkContract {
  id: string; employer: CashRef; workerId: AgentId; action: ActionChoice;
  outputOwner: AccountRef; wagePfennig: number; paymentMode: 'completion' | 'hourly';
  accruedPfennig: number; hourlyPfennig: number | null; reservationIds: string[];
  createdFrame: FrameNo; dueFrame: FrameNo; status: 'offered' | 'active' | 'completed' | 'cancelled';
}
interface CareRequest {
  id: string; patientId: AgentId; healerId: AgentId; placeId: PlaceId; herbLotId: string | null;
  createdFrame: FrameNo; expiresFrame: FrameNo; reservationIds: string[];
  status: 'waiting' | 'accepted' | 'completed' | 'cancelled';
}
interface Estate {
  agentId: AgentId; createdFrame: FrameNo; coinPfennig: number; itemIds: ItemId[];
  beneficiaries: AgentId[]; status: 'settling' | 'closed'; closedFrame: FrameNo | null;
}
interface EstateSettlement { claimIds: string[]; cursor: number; passMadePayment: boolean }
interface PriceState {
  emaPressure: Record<ResourceId, number>;
  consumptionDays: Record<ResourceId, number[]>; lastDay: number;
  taxRemainders: Record<AgentId, number>;
}
interface NavigationRequest {
  agentId: AgentId; destination: Point2; geometryRevision: number;
  requestedFrame: FrameNo; priority: number;
}
interface RitualPlacement {
  id: string; ownerId: AgentId; target: { agentId: AgentId } | { placeId: PlaceId };
  itemId: ItemId | null; lotId: string | null; quantitySubunits: number;
  surface: 'threshold' | 'doorOfStable' | 'hearth' | 'field' | 'body';
  spin: 'left' | 'right' | null; placedFrame: FrameNo; removedFrame: FrameNo | null;
}
type SocialEffect = { kind: 'need'; agentId: AgentId; need: NeedId; delta: number }
  | { kind: 'mood'; agentId: AgentId; emotion: Emotion }
  | { kind: 'relationship'; a: AgentId; b: AgentId; trustDelta: number; affectionDelta: number; familiarityDelta: number }
  | { kind: 'evidence'; agentId: AgentId; hypothesisId: HypothesisId; evidenceId: EventId; supports: boolean; strength: number; shock: boolean };
interface PendingInteraction {
  id: string; participantIds: AgentId[]; placeId: PlaceId | null; hypothesisId: HypothesisId | null;
  suggestion: 'gift_food' | 'comfort' | 'steal' | 'refuse_tax' | null;
  createdFrame: FrameNo; resolveFrame: FrameNo; requestId: string; modelRevision: string;
  effects: SocialEffect[]; appliedEffectIds: string[]; perceptions: Record<AgentId, Emotion>;
  state: 'scheduled' | 'effects_applied' | 'closed';
}
interface Observation {
  id: EventId; frame: FrameNo; actorIds: AgentId[]; facts: Fact[];
  outcome: Outcome; occurred: boolean; witnessIds: AgentId[];
}
interface LineageFacts {
  agentId: AgentId; parentIds: AgentId[]; guardianIds: AgentId[];
  bornTick: number; diedTick: number | null; traits: Temperament; aptitudes: RoleSkills;
  familyFacts: { frame: FrameNo; kind: 'birth' | 'marriage' | 'death'; agentIds: AgentId[] }[];
}
interface ActiveEvent {
  id: string; kind: 'wolves' | 'flood' | 'fire' | 'plague' | 'festival' | 'hunt' | 'quarantine';
  startFrame: FrameNo; endFrame: FrameNo; severity: number; placeIds: PlaceId[];
  agentIds: AgentId[]; appliedEffectIds: string[]; reservationIds: string[];
}
interface RuleConfig {
  version: 1; releaseDigest: string; tuning: Record<string, number>;
  enabledSystems: ('survival' | 'economy' | 'hazards' | 'lifecycle' | 'civic' | 'knowledge' | 'faith')[];
  lawMode: 'fixed' | 'seasonal'; targetPopulation: number; minAdults: number;
  oracleEnabled: boolean;
  conceptionPopulationCeiling: number; catalogDigest: string; vocabularyDigest: string;
  modelRevision: string; templatesDigest: string; layoutDigest: string;
}
