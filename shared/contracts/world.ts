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
