// contract:00-kernel
type SimTime = {
  tick: number;          // monotonic hour counter since world creation
  step: number;          // 0..59 inside the current tick (minute of the hour)
  hour: number;          // 0..23
  dayOfYear: number;     // 1..360
  season: 'spring' | 'summer' | 'autumn' | 'winter';
  year: number;          // 1-based
};

// contract:actions
type WorkArgs = { placeId: PlaceId; source: AccountRef; output: AccountRef; toolId: ItemId | null; contractId: string | null };
type ForgeKind = 'tool' | 'axe' | 'pick' | 'hammer' | 'bellows' | 'spear' | 'nails';
type TransferValue = { kind: 'resource'; resource: ResourceId; quantitySubunits: number }
  | { kind: 'item'; itemId: ItemId } | { kind: 'coin'; amountPfennig: number };
interface ActionParamsMap {
  eat_bread: { source: AccountRef };
  eat_food: { source: AccountRef };
  eat_at_tavern: { placeId: PlaceId };
  forage: { placeId: PlaceId; output: AccountRef };
  sleep: { placeId: PlaceId };
  warm_up: { placeId: PlaceId; fuel: 'wood' | 'charcoal' | 'existing'; source: AccountRef };
  seek_healing: { healerId: AgentId | null; placeId: PlaceId; herbLotId: string | null };
  rest_idle: Record<string, never>;
  farm_field: WorkArgs & { plotId: PlotId; mode: 'sow' | 'tend' | 'harvest' };
  chop_wood: WorkArgs;
  burn_charcoal: WorkArgs;
  mine_ore: WorkArgs;
  smelt_iron: WorkArgs;
  forge_item: WorkArgs & { recipe: ForgeKind };
  bake_bread: WorkArgs;
  trade_market: { placeId: PlaceId; order: MarketOrderInput };
  tend_stall: { placeId: PlaceId; source: AccountRef };
  serve_tavern: { placeId: PlaceId; contractId: string | null };
  keep_watch: { routeId: string; contractId: string | null };
  preach_service: { placeId: PlaceId };
  repair_house: { houseId: HouseId; mode: 'repair' | 'repaint' | 'extend'; source: AccountRef;
    paint: 'timber' | 'ochre' | 'lime' | 'red' | null; contractorId: AgentId | null };
  repair_tool: { itemId: ItemId; placeId: PlaceId; source: AccountRef; smithId: AgentId };
  pick_herb: { placeId: PlaceId; output: AccountRef };
  hunt_game: WorkArgs;
  chat: { targetId: AgentId };
  gossip: { targetId: AgentId; hypothesisId: HypothesisId | null; eventId: EventId | null };
  visit_tavern: { placeId: PlaceId };
  attend_church: { placeId: PlaceId };
  seek_advice: { targetId: AgentId; hypothesisId: HypothesisId | null };
  comfort: { targetId: AgentId };
  argue: { targetId: AgentId; grievanceId: EventId };
  court: { targetId: AgentId };
  propose_marriage: { targetId: AgentId; proposedHouseId: HouseId | null };
  gift: { targetId: AgentId; source: AccountRef; value: TransferValue };
  help_neighbor: { targetId: AgentId; mode: 'food' | 'chores'; source: AccountRef; quantitySubunits: number };
  steal: { targetId: AgentId; source: AccountRef; value: TransferValue };
  lie: { targetId: AgentId; hypothesisId: HypothesisId | null; eventId: EventId | null };
  confront: { targetId: AgentId; grievanceId: EventId };
  report_to_council: { targetId: AgentId; grievanceId: EventId };
  forgive: { targetId: AgentId; grievanceId: EventId };
  apologize: { targetId: AgentId; grievanceId: EventId };
  harm: { targetId: AgentId; grievanceId: EventId | null };
  confess: { priestId: AgentId; transgressionId: EventId };
  observe_closely: { placeId: PlaceId };
  run_test: TrialInput;
  tell_hypothesis: { targetId: AgentId; hypothesisId: HypothesisId };
  worship_altar: { placeId: PlaceId };
  wish_at_altar: { placeId: PlaceId; kind: 'rain' | 'healing' | 'reunion' | 'prosperity' | 'malice'; targetId: AgentId | null };
  explore_edge: { placeId: PlaceId };
  consult_chronicle: { ancestorId: AgentId };
  attend_council: { sessionId: string; placeId: PlaceId };
  pay_tax: { liabilityId: string; amountPfennig: number };
  refuse_tax: { liabilityId: string };
  join_hunt: { huntId: string; spearId: ItemId };
  join_festival: { festivalId: string };
  raise_child: { childId: AgentId };
  do_chores: { houseId: HouseId };
  wander: { destination: Point2 };
  search: { placeId: PlaceId; targetId: AgentId | null; eventId: EventId };
  hide_home: { placeId: PlaceId };
  flee_home: { placeId: PlaceId };
  warn_neighbors: { targetId: AgentId; hazardId: string };
  protect_stock: { source: AccountRef; destination: AccountRef; resource: ResourceId; quantitySubunits: number };
  place_ritual: { placement: Omit<RitualPlacement, 'id' | 'placedFrame' | 'removedFrame'> };
  acquire_ritual: { kind: 'salt' | 'ash' | 'oakBark' | 'ravenFeather' | ItemKind; placeId: PlaceId; quantity: number };
  test_well: { placeId: PlaceId; pendulumId: ItemId; trialId: string | null };
  bathe_river: { placeId: PlaceId };
  stay_silent: { skyEventFrame: FrameNo };
  persuade: { targetId: AgentId; suggestion: 'gift_food' | 'comfort' | 'steal' | 'refuse_tax' };
  care_patient: { requestId: string; patientId: AgentId; placeId: PlaceId };
  record_business: { placeId: PlaceId };
}
type ActionId = keyof ActionParamsMap;
type ActionParams = ActionParamsMap[ActionId];
type ActionChoice = { [K in ActionId]: { actionId: K; params: ActionParamsMap[K] } }[ActionId];
interface ActionState {
  jobId: string; choice: ActionChoice; phase: 'traveling' | 'performing' | 'paused';
  chosenFrame: FrameNo; performingFromFrame: FrameNo | null; endFrame: FrameNo | null;
  durationFrames: number; destination: Point2 | null; reservationIds: string[];
  performedFrames: number; completedEffectIds: string[];
}
type Resolution =
  | { kind: 'rumor'; evidenceId: EventId; response: 'accept' | 'question' | 'spread' | 'ignore' }
  | { kind: 'vote'; sessionId: string; motionId: string; vote: 'for' | 'against' | 'abstain' }
  | { kind: 'job'; contractId: string; response: 'accept' | 'decline' }
  | { kind: 'household'; proposalId: string; response: 'consent' | 'refuse' }
  | { kind: 'conception'; partnerId: AgentId; response: 'consent' | 'refuse' }
  | { kind: 'tax'; liabilityId: string; response: 'hide_coin' | 'ask_exemption'; amountPfennig: number }
  | { kind: 'gift_request'; targetId: AgentId; response: 'ask' | 'walk_away' }
  | { kind: 'notice'; evidenceId: EventId; response: 'ignore' | 'avoid' }
  | { kind: 'care'; requestId: string; response: 'accept' | 'decline' };

// contract:agent-core
interface AgentCore {
  id: AgentId;
  kind: 'villager' | 'angel' | 'demon';
  visitorUntilFrame: FrameNo | null;
  familyId: FamilyId | null;
  alive: boolean;
  presence: 'resident' | 'departed';
  bornTick: number;
  naturalDeathTick: number | null;
  diedTick: number | null;
  infection: { strain: 'fever'|'gout'; contagious: boolean; sinceTick: number; untilTick: number } | null;
  pregnancy: { fatherId: AgentId; conceivedTick: number; dueTick: number; familyId: FamilyId;
    homePlaceId: PlaceId; slotReservationId: string } | null;
  name: string;                         // canonical proper noun, never auto-translated
  gender: 'm' | 'f';                    // drives marriage rules and Polish grammatical agreement ([15])
  professionKey: ProfessionKey;         // locale-neutral; rendered via catalog
  skills: Record<RoleId, number>;       // 0..1 per role ([20])
  workplaceId: PlaceId | null;
  portraitSeed: string;      // deterministic avatar/texture selector

  // Authoritative position (persisted every commit, [18 §18.6])
  position: { x: number; z: number };
  heading: number;
  action: ActionState | null;
  path: { geometryRevision: number; waypoints: Point2[]; progress: number; loop: boolean } | null;
  recentTransgressions: number;         // exponentially decayed count used by the conscience curve

  // Stable temperament (0..1), inherited with mutation
  temperament: {
    curiosity: number;
    anxiety: number;
    sociability: number;
    stubbornness: number;
    empathy: number;
    boldness: number;
    piety: number;
    temper: number;
    authorityRespect: number; // -1..1, negative = anti-authority (e.g. Veit -0.74)
    fearlessness: number;    // complements anxiety for special characters
  };

  // Dynamic state shown in the portfolio
  needs: {
    hunger: number;       // Hunger
    energy: number;       // Energie
    loneliness: number;   // Einsamkeit
    curiosity: number;    // Wissensdurst
    boredom: number;      // Langeweile
    conscience: number;   // Gewissen
  };
  health: number;
  warmth: number;             //0..100 winter physiology
  coin: number;
  hiddenCoin: number;

  // Moral / volitional axes shown in the portfolio
  light: number;          // Licht 0..100
  shadow: number;         // Schatten 0..100
  intentionality: number; // Intentionalität 0..100

  // Inner vs outer affect
  feltEmotion: Emotion;        // true mood, only visible to operator
  shownEmotion: Emotion;       // what others observe (noisy projection)
  // currentQuote is in PresentationState, not this hashed Agent record.

  // Social & cultural state (portfolio chips)
  // Belief chips are derived from knowledge, not independently mutable.

  // Memory & cognition
  goals: Goal[];
  knowledge: Record<HypothesisId, KnowledgeRecord>;
  recentEvents: EventId[];
  observations: Observation[]; // persisted ring buffer, max 40
  nextDecisionTick: number;
  aptitudes: RoleSkills;
  guardianIds: AgentId[];
  parentIds: AgentId[];
  missingSinceFrame: FrameNo | null;
  lastBathFrame: FrameNo | null;
  lastBathMoon: 'new' | 'waxing' | 'full' | 'waning' | null;
  lastConceptionSeason: number | null;
  faith: { confidence: number; inertia: number; pressure: number; lastTick: FrameNo;
    contradictions: number; lastWorshipFrame: FrameNo | null };
  socialStats: Record<AgentId, { adviceFrames: FrameNo[]; helpFrames: FrameNo[]; conflictFrames: FrameNo[] }>;
  behaviorHistory: { frame: FrameNo; chosen: boolean; forced: boolean; whisper: boolean; goalProgress: number }[];
  memories: { id: EventId; frame: FrameNo; kind: string; agentIds: AgentId[]; importance: number; tags: string[] }[];
}

// contract:agent-support
interface Goal {
  id: string; kind: 'feed_family' | 'acquire_tool' | 'maintain_home' | 'investigate' | 'form_family' | 'worship';
  targetId: string | null; createdFrame: FrameNo; progress: number;
  status: 'active' | 'completed' | 'abandoned';
}
interface KnowledgeRecord {
  confidence: number; inertia: number; pressure: number; lastTick: FrameNo; contradictions: number;
  status: 'held' | 'testing' | 'confirmed' | 'superstition' | 'rejected';
  lawVersion: number; learnedTick: FrameNo; sourceAgentId: AgentId | null;
  observedTestIds: string[]; evidenceIds: EventId[]; historical: boolean;
}
interface Affiliation { kind: 'follower' | 'opponent' | 'church' | 'tavern'; targetId: string }
type RelationshipView = Relationship;
type Agent = AgentCore & {
  ageYears: number | null; houseId: HouseId | null; inventory: Record<ResourceId, number>;
  currentActivity: ActionId | null; statusDot: 'awake' | 'working' | 'resting' | 'talking' | 'dead' | 'departed';
  affiliations: Affiliation[]; itemIds: ItemId[]; relationships: Record<AgentId, RelationshipView>;
};

// contract:civic
type Motion =
  | { id: string; kind: 'hunt'; maxVolunteers: number; wagePfennig: number }
  | { id: string; kind: 'tax'; tax: TaxInput }
  | { id: string; kind: 'altar'; position: Point2 }
  | { id: string; kind: 'quarantine'; zone: ZoneRef; durationFrames: number }
  | { id: string; kind: 'banish'; targetId: AgentId; grievanceId: EventId }
  | { id: string; kind: 'grain_purchase'; quantitySubunits: number; limitPricePfennig: number }
  | { id: string; kind: 'festival'; budgetPfennig: number; attendeeLimit: number }
  | { id: string; kind: 'restrict_strangers'; durationFrames: number }
  | { id: string; kind: 'honor'; targetId: AgentId; titleKey: string };
interface CouncilState {
  pendingMotions: Motion[];
  session: { id: string; openedFrame: FrameNo; closeFrame: FrameNo; motions: Motion[];
    eligibleAdultIds: AgentId[]; ballots: { motionId: string; agentId: AgentId; vote: 'for' | 'against' | 'abstain'; submitted: boolean }[] } | null;
  tax: TaxInput | null; lastSessionFrame: FrameNo | null; strangerRestrictionUntilFrame: FrameNo | null;
}
interface HouseholdProposal {
  id: string; partners: [AgentId, AgentId]; createdFrame: FrameNo; expiresFrame: FrameNo;
  destination: HouseId | null; movingAdultIds: AgentId[]; movingChildIds: AgentId[];
  consents: Record<AgentId, 'pending' | 'consent' | 'refuse'>; guardianByChild: Record<AgentId, AgentId>;
  dowryLotIds: string[]; reservationIds: string[]; status: 'pending' | 'applied' | 'rejected';
}

// contract:facts
type Fact =
  | { k: 'weather'; v: 'clear'|'rain'|'fog'|'storm'|'snow' }
   | { k: 'rainedWithinHours'; v: number }              // threshold predicate: elapsed hours <= v; missing rain never matches
  | { k: 'timeOfDay'; v: 'dawn'|'day'|'dusk'|'night' }
   | { k: 'moon'; v: 'new'|'waxing'|'full'|'waning' }
   | { k: 'skyEvent'; v: 'none'|'shootingStar' }
   | { k: 'pendulumSpin'; v: 'left'|'right' }
  | { k: 'sign'; v: 'ram'|'bull'|'twins'|'crab'|'lion'|'maid'|'scales'|'scorpion' }   // sowing sign
  | { k: 'place'; v: PlaceKind | PlaceId }
   | { k: 'item'; v: 'salt'|'ash'|'silverBell'|'ravenFeather'|'copperRing'|'luckyCoin'|'amulet'|'oakBark'|'tinCharm'|'pendulum'|'herb' }
  | { k: 'itemPlacement'; v: 'threshold'|'doorOfStable'|'hearth'|'field'|'body' }
  | { k: 'activity'; v: ActionId }
  | { k: 'season'; v: Season }
  | { k: 'companion'; v: 'alone'|'withPriest'|'withChild'|'withCrowd' };

type Outcome =
   | { k: 'recovered'; v?: 'fever'|'gout' } | { k: 'sickened'; v?: 'fever'|'gout' } | { k: 'seedRotted' } | { k: 'seedSprouted' }
  | { k: 'wolfAttack' } | { k: 'toolBroke' } | { k: 'quarrel' } | { k: 'goodHarvest' }
  | { k: 'ironQuality'; v: 'good'|'poor' } | { k: 'luckyDay' } | { k: 'badWell' } | { k: 'pregnant' };

interface FactPredicate { all: Fact[] }          // conjunction; max 3 facts in v1
interface Claim { when: FactPredicate; then: Outcome; direction: 'raises' | 'lowers' }

// contract:faith
interface AltarState {
  built: boolean;
  glow: number;             // 0..1, tracks collective belief
  wishCount: number;
  lastOracleTick: number | null;
  placeId: PlaceId | null;
}

interface HigherBeingState {
  phase: 'latent' | 'rumored' | 'present' | 'fading' | 'vanished';
  power: number;            // 0..1 derived from active worshipper count + mean faith confidence
  wishPowerCost: number;
  noWorshipperTicks: number;
  operatorPowerOffset: number;
  operatorOffsetUntilFrame: FrameNo | null;
  outstandingWishCosts: number;
  lastWishFrame: FrameNo | null;
}

// contract:god-input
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

// contract:house
interface House {
  id: HouseId;
  level: 1 | 2 | 3;             // extension count
  paint: 'timber' | 'ochre' | 'lime' | 'red';
  weddingDecorUntilTick: number | null;
  deathRibbonUntilTick: number | null;
  decay: number;                // 0..1, rises when uncared for
  nailsInstalled: number;
  heatedUntilFrame: number | null;
  festivalGarlandUntilTick: number | null;
  history: { frame: FrameNo; kind: 'repair' | 'repaint' | 'extend' | 'wedding' | 'death'; agentIds: AgentId[] }[];
}

// contract:hypothesis
interface HypothesisCore {
  id: HypothesisId;
  condition: FactPredicate;  // [{k:'sign', v:'ram'}]
  outcome: Outcome;          // {k:'seedRotted'} with direction 'lowers'
  direction: 'raises' | 'lowers';
  originatorId: AgentId;
  createdTick: number;
}

// contract:layout
interface LayoutDef {
  version: 1; bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  gridMetres: 2; agentRadius: number; clearance: number;
  places: { id: PlaceId; kind: PlaceKind; position: Point2; width: number; depth: number;
    rotation: number; capacity: number; anchor: Point2; solid: boolean }[];
  river: { centre: Point2[]; halfWidth: number };
  bridges: { minX: number; maxX: number; minZ: number; maxZ: number }[];
  roads: { points: Point2[]; width: number }[];
  props: { id: string; kind: 'tree' | 'rock' | 'well' | 'stall'; position: Point2; radius: number; width: number; depth: number }[];
  stableDoorAnchors: Record<HouseId, Point2>; patrolRoutes: Record<string, Point2[]>;
}
interface AssetEntry { id: string; kind: 'model' | 'texture' | 'font' | 'decoder'; path: string; sha256: string; bytes: number; license: string; provenance: string }

// contract:market-input
interface MarketOrderInput {
  owner: AccountRef; payer: CashRef; side: 'buy' | 'sell';
  goods: { resource: ResourceId } | { itemId: ItemId; kind: ItemKind };
  quantitySubunits: number; limitPricePfennig: number;
}

// contract:models
type Slot = 'decision' | 'dialogue' | 'narrative' | 'whisper';
type BuiltinBinding = 'rules' | 'templates' | 'structured-templates' | 'noop';
interface ModelDefinition {
  adapter: 'jeff-http' | 'openai-chat' | 'openai-logprobs'; endpoint: string; modelId: string;
  license: { id: string; commercialUse: boolean | 'unknown'; url?: string; codeLicense?: string; notes?: string };
  capabilities: Slot[];
  limits: { maxConcurrency: number; maxQueue?: number; maxContextTokens?: number;
    deadlineMs?: number; dialogueDeadlineMs?: number; narrativeDeadlineMs?: number };
  promptProfile: string; promptProfiles?: Partial<Record<Locale, string>>; weights?: string; serve?: string; notes?: string;
}
interface SlotBinding {
  primary: string; fallbackChain: string[]; deadlineMs: number; tickFraction?: number; shadow?: string;
}
interface ModelRegistry {
  version: 1; policy: { allowNonCommercial: boolean }; models: Record<string, ModelDefinition>;
  slots: Record<Slot, SlotBinding>;
  routing?: { when: { slot: Slot; event: string }; prefer: string }[];
}

// contract:motion-input
type MotionInput = Motion extends infer M ? M extends { id: string } ? Omit<M, 'id'> : never : never;

// contract:plot
interface FieldPlot {
  id: PlotId; placeId: PlaceId; ownerFamilyId: FamilyId | null;  // null = village common
  crop: 'grain' | 'fallow';                 //flax future scope
  phase: 'fallow' | 'sown' | 'growing' | 'ripe' | 'harvested' | 'rotted';
  sownTick: number | null;
  sign: 'ram' | 'bull' | 'twins' | 'crab' | 'lion' | 'maid' | 'scales' | 'scorpion' | null;
  moisture: number;                          // 0..1 from weather history
  health: number;                            // 0..1, hit by pests/floods/rot rolls
  tended: number;                            // 0..1, farmer effort accumulated
}

// contract:portfolio
interface AgentPortfolio {
  id: AgentId;
  durableTick: FrameNo; kind: 'villager' | 'angel' | 'demon'; presence: 'resident' | 'departed'; bodyApplicable: boolean;
  locale: Locale;
  name: string; gender: 'm' | 'f'; professionKey: string; profession: string;   // `profession` localized with gender agreement
  ageYears: number | null; portraitUrl: string; statusDot: string;
  currentQuote: { locale: Locale; text: string } | null;
  currentActivity: ActionId | null;
  shownEmotion: string;
  feltEmotion?: string;      // operator-only: present only on authenticated requests
  intentionality: number; light: number; shadow: number;
  health: number | null; warmth: number | null; coinPfennig: number;
  supporters: number; opponents: number;
  achievements: ChipView[]; affiliations: ChipView[]; items: ChipView[]; beliefs: ChipView[];   // {key, params, text}
  needs: { hunger: number; energy: number; loneliness: number; curiosity: number; boredom: number; conscience: number };
  tabs: {
    now:       { activityKey: string; feelingKey: string; nearby: AgentRef[] };
    essence:   { temperament: Record<string, number>; conscienceHistory?: number[] };
    knowledge: { held: KnowledgeView[]; testing: KnowledgeView[]; superstitions: KnowledgeView[]; confirmed: KnowledgeView[]; truth?: Record<HypothesisId, string> /* operator-only */ };
    life:      { family: AgentRef[]; houseId: PlaceId | null; chronicle: ChronicleView[]; relationships: RelationshipView[] };
  };
}

// contract:relationship
interface Relationship {
  a: AgentId; b: AgentId;
  trust: number;        // -1..1
  affection: number;    // -1..1
  familiarity: number;  // 0..1
  debt: number;         // favors owed
  status: 'stranger' | 'acquaintance' | 'friend' | 'rival';
  kinship: 'none' | 'spouse' | 'parent' | 'child' | 'sibling';
  bereaved: boolean;
}

// contract:shared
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

// contract:slot-messages
interface DecisionProfile {
  id: AgentId; name: string; kind: AgentCore['kind']; ageYears: number | null; profession: string;
  traits: Temperament; needs: Needs; shownEmotion: Emotion; ownFeltEmotion: Emotion;
  beliefs: { id: HypothesisId; claim: string; confidence: number }[];
  perceivedOthers: { id: AgentId; name: string; mood: Emotion; trust: number }[];
}
type SlotRequest = { slot: 'decision'; requestId: string; frame: FrameNo; locale: 'en';
  profile: DecisionProfile; question: string; options: { id: OptionId; label: string; value: ActionChoice | Resolution }[] }
  | { slot: 'dialogue' | 'whisper' | 'narrative'; requestId: string; frame: FrameNo; locale: Locale;
      purpose: 'conversation' | 'whisper' | 'weekly' | 'monthly' | 'oracle'; participantIds: AgentId[];
      topicKey: string; profiles: Omit<DecisionProfile, 'ownFeltEmotion'>[];
      facts: { templateKey: string; agentIds: AgentId[]; numbers: number[] }[];
      allowedNameAliases: Record<AgentId, string[]>; contextQuotes: string[] };
type SlotResult = { slot: 'decision'; probabilities: Record<OptionId, number> }
  | { slot: 'dialogue'; topic: string; turns: { speaker: AgentId; quote: string; intent: string }[] }
  | { slot: 'whisper'; quote: string }
  | { slot: 'narrative'; purpose: 'weekly' | 'monthly'; headline: string; sections: { key: string; body: string }[] }
  | { slot: 'narrative'; purpose: 'oracle'; quote: string }
  | { slot: 'dialogue' | 'whisper' | 'narrative'; disabled: true };
interface ModelProbe { modelId: string | null; serverVersion: string | null; capabilities: Slot[];
  logprobs: boolean; jsonSchema: boolean; maxContextTokens: number | null }

// contract:supply
interface FoodContract {
  id: string; familyId: FamilyId; authorizedAdultIds: AgentId[]; source: AccountRef;
  targetDays: number; dailyLimitRations: number; ceilingPfennig: number;
  createdFrame: FrameNo; status: 'active' | 'suspended'; lastDeliveryDay: number;
}

// contract:trials
interface TrialInput {
  hypothesisId: HypothesisId; placeId: PlaceId; witnessIds: AgentId[];
  batchSizePerArm: number; requestedBatches: number;
  treatmentItemIds: ItemId[]; treatmentLotIds: string[];
}
type TrialStopReason = 'complete' | 'deadline' | 'cancelled' | 'tester_dead'
  | 'witness_loss' | 'case_loss' | 'material_shortage' | 'law_changed';
interface TrialCase {
  id: string; batch: number; arm: 'treatment' | 'control'; subjectId: string;
  opportunityKey: string; facts: Fact[]; reservationIds: string[];
  state: 'enrolled' | 'running' | 'observed' | 'missing';
  observedEventId: EventId | null; observedFrame: FrameNo | null; hit: boolean | null;
}
interface PendingTrial {
  id: string; hypothesisId: HypothesisId; testerId: AgentId; input: TrialInput;
  lawVersion: number; createdFrame: FrameNo; recruitmentEndFrame: FrameNo; deadlineFrame: FrameNo;
  state: 'recruiting' | 'setup' | 'collecting' | 'judging' | 'completed';
  cases: TrialCase[]; setupWitnessIds: AgentId[]; verdictWitnessIds: AgentId[];
  reservationIds: string[]; plannedPerArm: number; batchesStarted: number;
  stopReason: TrialStopReason | null; result: TrialResult | null;
}
interface TrialResult {
  id: string; trialId: string; hypothesisId: HypothesisId; testerId: AgentId; frame: FrameNo;
  lawVersion: number; plannedT: number; plannedC: number; observedT: number; observedC: number;
  hitsT: number; hitsC: number; missingT: number; missingC: number;
  verdict: 'supported' | 'refuted' | 'inconclusive'; partial: boolean; stopReason: TrialStopReason;
  witnessIds: AgentId[]; caseIds: string[]; consumedSubunits: Partial<Record<ResourceId, number>>;
}

// contract:wire
interface Clock { time: string; tick: FrameNo; step: number; hour: number; dayOfYear: number; year: number; season: Season; seasonLabel: string }
interface StreamMeta {
  epoch: string; schemaVersion: 1; tick: FrameNo; step: number; frameTick: FrameNo | null;
  durableTick: FrameNo; committed: boolean;
}
interface AgentRef { id: AgentId; name: string; alive: boolean; presence: 'resident' | 'departed'; kind: 'villager' | 'angel' | 'demon' }
interface ChipView { key: string; params: Record<string, string | number>; text: string }
interface KnowledgeView {
  id: HypothesisId; claim: string; confidence: number; status: KnowledgeRecord['status'];
  historical: boolean; lawVersion: number; sourceAgentId: AgentId | null; observedTestIds: string[];
  livingHolderCount: number; truthValue?: 'true' | 'false' | 'inverse' | 'unknown';
}
interface AgentView {
  id: AgentId; name: string; gender: 'm' | 'f'; professionKey: ProfessionKey; portraitSeed: string;
  kind: 'villager' | 'angel' | 'demon'; bodyApplicable: boolean;
  presence: 'resident' | 'departed';
  alive: boolean; statusDot: 'awake' | 'working' | 'resting' | 'talking' | 'dead' | 'departed';
  position: Point2; heading: number; path: AgentCore['path']; houseId: HouseId | null;
  activity: ActionId | null; needs: Needs; health: number | null; warmth: number | null; coinPfennig: number;
  light: number; shadow: number; intentionality: number; shownEmotion: Emotion;
  indoorPlaceId: PlaceId | null; knowledgeRevision: number; feltEmotion?: Emotion;
}
interface PlaceView {
  id: PlaceId; kind: PlaceKind; name: string; position: Point2; width: number; depth: number;
  rotation: number; anchor: Point2; capacity: number; occupantIds: AgentId[];
  closedUntilFrame: FrameNo | null; stockUnits: Record<ResourceId, number>;
}
interface HouseView extends House {
  ownerFamilyId: FamilyId | null; position: Point2; capacity: number; tier: 1 | 2 | 3 | 4;
  ashRing: boolean; residentIds: AgentId[]; indoorIds: AgentId[];
}
type PlotView = FieldPlot;
type HazardView = ActiveEvent;
interface CounterDelta {
  knowledge?: number; events?: number; edibleRations?: number; grainUnits?: number;
  treasuryPfennig?: number; worshipperPct?: number;
}
interface AgentDelta { id: AgentId; op: 'upsert'; changes: Partial<Omit<AgentView, 'id'>> }
interface HouseDelta { id: HouseId; op: 'upsert'; changes: Partial<Omit<HouseView, 'id'>> }
interface PlaceDelta { id: PlaceId; op: 'upsert'; changes: Partial<Omit<PlaceView, 'id'>> }
interface SpeechBubble { id: string; conversationId: string; agentId: AgentId; quote: string; shownEmotion: Emotion; untilSimMinute: number }
interface LandmarkLabelUpdate { placeId: PlaceId; title: string; subtitle: string | null }
interface ChronicleView {
  id: string; frameTick: FrameNo; year: number; dayOfYear: number;
  kind: 'arrival' | 'note' | 'birth' | 'death' | 'marriage' | 'vote' | 'oracle' | 'discovery' | 'disaster' | 'festival' | 'dispute';
  agentIds: AgentId[]; title: string; body: string; locale: Locale;
}
interface ChronicleText { title: string; body: string }
interface LocalizedQuote { locale: Locale; text: string; frameTick: FrameNo }
interface ConversationView {
  id: string; placeId: PlaceId | null; participantIds: AgentId[]; hypothesisId: HypothesisId | null;
  startFrame: FrameNo; startStep: number; source: 'model' | 'template'; locale: Locale;
  turns: { speakerId: AgentId; quote: string; intent: string; simMinuteOffset: number; shownEmotion: Emotion }[];
}
type ConversationCache = Record<string, ConversationView>;
interface NewspaperIssue {
  id: string; frameTick: FrameNo; type: 'weekly' | 'monthly'; locale: Locale;
  headline: string; sections: { key: string; title: string; body: string }[]; generated: boolean;
}
interface WorldSnapshot extends StreamMeta {
  streamSeq: number; runLocale: Locale; clock: Clock; speed: number; effectiveSpeed: number;
  paused: boolean; storagePaused: boolean; geometryRevision: number;
  agents: AgentView[]; places: PlaceView[]; houses: HouseView[]; plots: PlotView[];
  hazards: HazardView[]; counters: Required<CounterDelta>; conversations: ConversationView[];
  speech: SpeechBubble[]; recentChronicle: ChronicleView[];
}
interface PlaceInspector {
  durableTick: FrameNo; locale: Locale; variant: 'house' | 'venue' | 'workshop';
  place: PlaceView; occupants: AgentView[]; passersBy: AgentRef[]; conversations: ConversationView[];
  house: HouseView | null; workers: AgentRef[]; recipeKey: string | null;
}
interface CommandReceipt {
  commandId: string; status: 'queued' | 'applied' | 'rejected'; durable: boolean; duplicate: boolean;
  appliedFrame: FrameNo | null; appliedStep: number | null; code: string | null;
  resolvedParams: Record<string, unknown> | null; eventIds: EventId[];
}
type StateEnvelope = StreamMeta & { seq: number };
type ControlEnvelope = StreamMeta & { seq?: never };
type StateFrame = StateEnvelope & (
  | { type: 'delta'; clock: Clock; agents: AgentDelta[]; houses: HouseDelta[]; places: PlaceDelta[];
      removedAgentIds: AgentId[]; removedPlaceIds: PlaceId[]; plots?: PlotView[]; hazards?: HazardView[];
      counters: CounterDelta; speech?: SpeechBubble[]; landmarkLabels: LandmarkLabelUpdate[] }
  | { type: 'conversation'; conversation: ConversationView }
  | { type: 'chronicle'; entry: ChronicleView }
  | { type: 'watermark' }
);
type ControlFrame = ControlEnvelope & (
  | { type: 'hello'; runLocale: Locale; speed: number; effectiveSpeed: number; paused: boolean; streamSeq: number }
  | { type: 'god_ack'; receipt: CommandReceipt }
  | { type: 'pong'; t: number }
  | { type: 'alert'; level: 'info' | 'warn' | 'error'; code: string; message: string }
  | { type: 'snapshot_required'; reason: 'resync' | 'lag' | 'epoch_changed' }
);
type ServerFrame = StateFrame | ControlFrame;
type ClientFrame = { type: 'auth'; token: string } | { type: 'public' }
  | { type: 'subscribe'; agentId?: AgentId; view: 'public' | 'operator'; channels: ('world' | 'chronicle' | 'speech' | 'conversations')[] }
  | { type: 'focus'; agentId: AgentId } | { type: 'ping'; t: number };
interface ApiError { error: { code: string; message: string; tick: FrameNo | null; fields?: Record<string, string> } }
interface Page<T> { items: T[]; nextCursor: string | null; durableTick: FrameNo; locale: Locale }

// contract:world
interface CoreState {
  runId: string;
  seed: string;
  runLocale: 'en' | 'pl';                  // immutable creation-time choice
  engineVersion: string;
  contentVersion: string;
  configRevision: number;
  effectiveRules: RuleConfig;
  activeLawIds: string[];
  lawVersion: number;
  calendarOffsetTicks: number;
  geometryRevision: number;
  deterministicCounters: Record<string, number>;
  lineageIndex: Record<AgentId, LineageFacts>; //bounded ancestors/traits/dates needed by living families
  time: SimTime;
  weather: Weather;
  rngState: string;
  village: {
    name: string;
    treasury: number;                         // pfennig
    prices: Record<ResourceId, number>;       // pfennig
    council: CouncilState;
    altar: AltarState;
    being: HigherBeingState;
  };
  agents: Record<AgentId, AgentCore>;          // stored fields only; Agent views add derived values
  families: Record<FamilyId, Family>;
  houses: Record<HouseId, House>;
  places: Record<PlaceId, Place>;             // houses, venues, workshops, fields, altar
  plots: Record<PlotId, FieldPlot>;
  items: Record<ItemId, Item>;                // individually tracked durable tools
  relationships: Relationship[];
  hypotheses: HypothesisCore[];             // no operator truth cache, prose, or derived population view
  activeEvents: ActiveEvent[];
  resourceLots: Record<string, ResourceLot>;
  ritualPlacements: Record<string, RitualPlacement>;
  reservations: Record<string, Reservation>;
  marketOrders: Record<string, MarketOrder>;
  traders: Record<string, Trader>;
  pendingTrials: Record<string, PendingTrial>;
  pendingInteractions: Record<string, PendingInteraction>;
  navigationQueue: NavigationRequest[];
  priceHistory: PriceState;                  // EMA + consumption windows
  resourceReserves: Record<string, number>;
  monetaryLiabilities: Record<string, MonetaryLiability>;
  contracts: Record<string, WorkContract>;
  estates: Record<AgentId, Estate>;
  estateSettlement: EstateSettlement | null;
  householdProposals: Record<string, HouseholdProposal>;
  foodContracts: Record<string, FoodContract>;
  careRequests: Record<string, CareRequest>;
  chronicleFactsHash: string;                 // running hash chain over structured facts
}

interface PresentationState {                 // never hashed
  chronicleText: Record<EntryId, Record<Locale, ChronicleText>>;
  newspaper: NewspaperIssue[];
  quotes: Record<AgentId, LocalizedQuote>;
  conversations: ConversationCache;
}

