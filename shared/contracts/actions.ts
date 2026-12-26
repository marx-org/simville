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
