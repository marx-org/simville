# 03 — Backend Simulation Core

## 3.1 Design principles

1. **Hard rules own reality.** Food, coin, materials, health, housing, and population are integers/doubles mutated only by validated simulation commands. No model output can conjure resources.
2. **Deterministic given seed, command log and cognition results.** All stochastic draws go through seeded PRNG substreams keyed by `(seed, tick, subsystem, agentId)`, so replay reproduces a season exactly ([18 §18.5](18-time-calendar-and-scheduling.md#185-determinism-contract)).
3. **Fixed phase order.** Tick phases ([18 §18.3](18-time-calendar-and-scheduling.md#183-two-loops-step-loop-and-tick-loop)) always execute in the same order; no handler relies on wall-clock timing.
4. **Bounded work.** Deterministic quotas bound rules/navigation; wall deadlines apply to inference, never partially abort a rule phase. Over-budget rules complete correctly and lower effective speed. Quota-pending work is core state.
5. **Speed-independent state.** Authoritative state does not depend on the speed multiplier; only *when* cognition results arrive does, and those arrivals are recorded.

## 3.2 Time model

All time constants live in [18-time-calendar-and-scheduling.md](18-time-calendar-and-scheduling.md); this section only summarizes.

```ts
type SimTime = {
  tick: number;          // 1 tick = 1 sim hour
  step: number;          // 0..59, minute inside the tick
  hour: number;          // 0..23
  dayOfYear: number;     // 1..360
  season: 'spring' | 'summer' | 'autumn' | 'winter';   // 90 days each
  year: number;
};
```

- **1 step = 1 sim minute; 1 tick = 60 steps = 1 sim hour; 1 day = 24 ticks; 1 season = 90 days; 1 year = 360 days.**
- **1× = 1 sim minute per wall second** (a sim day takes 24 wall minutes; a year about 6 wall days). 10× / 60× / 600× multiply that rate; the tick interval is `60 000 / speed` ms.
- **Midnight before each new season** (after hour 23 on days 90, 180, 270, 360): the higher-being oracle speaks if any worshipper is present; season transition events are emitted.
- The scheduler never waits for cognition longer than the *effective deadline* and never waits for wall-clock pacing at the cost of correctness; effective speed degrades instead.

## 3.3 Seasons and environmental rules

| Season | Days | Food growth | Heating need | Travel/wolf risk | Flood risk | Social mood modifier |
| --- | --- | --- | --- | --- | --- | --- |
| Spring | 1–90 | sowing window | low | low | medium | hope +, curiosity + |
| Summer | 91–180 | growing/tending | none | low | low | sociability + |
| Autumn | 181–270 | harvest peak | medium | medium | medium | anxiety +, work + |
| Winter | 271–360 | none (stores only) | high | high (wolves) | low | hunger +, loneliness +, faith + |

Each day at hour 6 weather is re-rolled (`clear | rain | fog | storm | snow`) from a seasonal Markov chain, with sub-day changes allowed at hours 12 and 18. **Rain matters epistemically**: invented-law outcomes depend on `rainedWithinHours` facts stored with each event ([21](21-hidden-laws-and-hypothesis-engine.md)).

Weather weights in clear/rain/fog/storm/snow order: spring .35/.40/.15/.10/0; summer .65/.20/.05/.10/0; autumn .30/.35/.25/.10/0; winter .25/.05/.10/.10/.50. At06 retain previous with p=.7 else draw seasonal weights; at12/18 attempt the same update with p=.2. Persist weather kind/sinceTick/overrideUntilTick/lastRainTick. Rain or storm updates lastRainTick each hour; snow is not rain. Daily plot moisture+ .10 in rain/storm, else−.01 (summer−.02), clamped[0,1], initially.6. God overrides are explicit and expire without losing rain history.

## 3.4 World state (authoritative)

`WorldState` is split into **core** (hashed, replayed) and **presentation** (prose, locale-tagged text; excluded from `state_hash`, rebuilt/regenerated freely).

<!-- contract:world -->
```ts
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
```

**Resources:** grain, feverHerb, wood, charcoal, ore, iron, nails, bread, wildFood, salt, ash, oakBark, ravenFeather, water; integer eighth-units. Water is a finite test resource, not thirst physiology. Durable tools/ritual props individual Items. Stock views derive from lots. Coin integer pfennig; pooled stores. Full contracts in [20](20-economy-and-labor.md)/[21](21-hidden-laws-and-hypothesis-engine.md).

## 3.5 Needs and physiology

Each agent carries the need vector visible in the character portfolio:

| Need | Range | Drift per tick (1 sim hour) | Effect when high/low |
| --- | --- | --- | --- |
| `hunger` | 0–100 | +2 (winter and heavy work +0.5) | ≥ 80 → health drain, desperation raises conscience-tipping risk. One ration (`eat_*`) = −16 |
| `energy` | 0–100 | −1 awake, +8 sleeping | ≤ 15 → slower work, forced rest |
| `loneliness` | 0–100 | +1.5 if alone, −X from socializing | > 70 → stronger church/tavern pull, gossip susceptibility |
| `curiosity` (Wissensdurst) | 0–100 | +1.2 idle, − on discovery | > 60 → exploration & hypothesis formation |
| `boredom` (Langeweile) | 0–100 | +1.2 idle | > 65 → mischief, tavern, stranger attraction |
| `conscience` (Gewissen) | 0–100 | slow recovery (see [04 §4.3](04-agent-model.md#43-conscience-gewissen--non-linear-curve)) | Restraint against theft/betrayal; shown as a need bar |

Additionally: `health` (0–100), `warmth` (winter; housing/fires), `coin`, `age` (sim years, advanced on birthday ticks), `mood` (felt emotion), `skills[role]` ([20](20-economy-and-labor.md)).

Death triggers: `health <= 0`, lifespan draw (accelerated by sickness and hunger), or hazard event. Death emits `AgentDied`, marks relations as bereaved, attaches a black ribbon to the family house for `HOUSE_DEATH_RIBBON_DAYS`, archives the agent's knowledge, redistributes inheritance, and writes a chronicle entry.

## 3.6 Movement and navigation

The backend owns authoritative positions; the client interpolates and decorates ([18 §18.6](18-time-calendar-and-scheduling.md#186-movement-authoritative-cheap)).

- **Movement runs in the step loop**, not the tick loop: each step an agent with a path advances `WALK_M_PER_STEP = 2.5` m.
- **Static geometry**: AABB footprints for houses, stalls, church, tavern, smelter, mine; circles for well, trees, rocks; analytic river-bank boundary with bridges. Generated from the same layout table as the renderer ([17 §17.8](17-graphics-design.md#178-collision-and-navigation-2d-analytic-not-mesh-colliders)).
- **Pathfinding**: A* over a 1–2 m walkability grid with footprints inflated by agent radius (0.28 m) + clearance margin; flow-field cache per destination. Paths are computed when an action is assigned (phase 5), so **authoritative movement needs no per-step collision test** and cannot tunnel or enter a building at any speed.
- **Triggers** (tavern/church interior, altar, market) are non-solid zones used for occupancy and conversation grouping.
- **Agent–agent separation and wall sliding** are cosmetic and client-side (and in test validators). Authoritative positions may overlap slightly but never intersect static footprints.
- **Persistence**: `x, z, heading, destination, pathProgress` are written on every commit.

## 3.7 Scarcity and legality enforcement

Every decision option carries a **precondition predicate** evaluated by code before sampling and again when the action starts ([19](19-action-catalog-and-rule-policy.md)):

```ts
interface DecisionOption {
  id: OptionId;
  actionId: ActionId;
  params: ActionParams;
  label: string;
  preconditions: (agent: Agent, world: CoreState) => boolean;
  effects: (agent: Agent, world: CoreState, rng: Rng) => Event[];
}
```

Illegal options are masked to probability 0 before the dice roll. Examples:
- `eat_bread` requires personal bread or accessible pooled household bread, reserved exactly once.
- `repair_house` requires `nails >= required` and an adult resident.
- Housing core rules are implemented in `backend/src/sim/housing.ts`: capacity=4+2*(level−1), wealth tiers 0/1000/5000/20000 pfennig, and repair/repaint/extension costs with adult/contractor/geometry preconditions ([06 §6.2](06-world-systems.md#62-houses-and-visual-state)); trace tests: `backend/test/housing-core.test.ts`.
- `build_altar` requires council approval and `treasury >= cost`.
- `run_test` requires the test material and the claim at confidence ≥ 0.55.

## 3.8 Hazard system

| Hazard | Trigger | Effects | Counterplay |
| --- | --- | --- | --- |
| Wolves | Seasonal risk, higher winter | Injury/death for isolated travelers; livestock outside v1 entity scope | Funded wolf hunt |
| Flood | Seasonal risk + God mode | Damage houses, 40% spoilage of exposed stores, displace families | Repairs need nails/wood |
| Sickness | Contact graph + poor warmth/hunger | Health drain, contagious spread; fever herb effective only under its invented law | Care, herb picked after rain |
| Fire / tool failure | Tool wear, winter hearths | Production stalls, material loss | Charcoal/ore/smelting chain replenishment |

Hazards are events with severity, duration, affected zone/agents, and explicit resolution log.

## 3.9 Determinism, replay, and recovery

- **Seed**: `world.seed` set at world creation.
- **PRNG**: xoshiro256** with substreams `hash(seed, tick, subsystem, agentId?)`.
- **Command log**: world commands/config changes carry applied tick/ordinal; pause/speed are scheduler controls stamped tick+step. Run language is immutable; there are no locale-change commands. Receipts are durable only with their group ([18 §18.10](18-time-calendar-and-scheduling.md#1810-command-durability-and-publication-contract)).
- **Cognition results**: every model *or fallback* result that changed state is stored in `cognition_results` with `requestTick` and `appliedTick`. Replay consumes these rows instead of calling models.
- **Replay**: load checkpointT0, run frames in `(T0,T1]` with recorded phase/ordinal inputs; compare core hash atT1. Genesis0 includes no executed frames.
- **Crash recovery is not replay.** Load complete core checkpoint/hash from the same durable transaction. Uncommitted group/partial hour and inputs may be lost (≤6h total); replay cannot reconstruct missing inputs. Events remain audit, not state source.
- **Deterministic math**: simulation code uses `detmath`, not `Math.exp`/`Math.pow`, in hashed paths.

## 3.10 Scheduler pseudocode

```ts
while (running) {
  const intervalMs = 60_000 / requestedSpeed;
  const tickStart = now();

  const commands = drainIncomingCommands();                 // queued by wall time, stamped with this tick
  const late = drainCompletedAsyncResults();
  await tickExecutor.prepareTick(world, commands, late, { intervalMs }); // one decision cohort deadline

  for (let s = 0; s < 60; s++) {
    await serviceControlMailboxUntilRunning();              // pause/resume before any next movement
    stepExecutor.runStep(world);                            // movement + conversation playback
    wsHub.maybeBroadcast(world);                            // ≤ 10 Hz wall, sampled
    await paceNextStep(requestedSpeed);                     // controls affect next step, not core state
  }

  const frame = sealImmutableTickFrame(world);              // AFTER final movement; advance committed clock
  await persistence.commitGroupedWhenDue(frame);           // bounded group; durable ack only after success
  metrics.record(frame.timing, { effectiveSpeed });
}
```

When behind schedule, pacing does not sleep; effective speed falls. On persistence/lease failure freeze mutation and expose the last durable view. Mid-hour shutdown discards the partial frame; clean tick-boundary shutdown flushes. Group cap counts partial hour toward ≤6h total. Pseudocode is orchestration, not an additional conflicting phase definition.

## 3.11 Tick-event catalog (subset)

`TickStarted`, `WeatherChanged`, `NeedUpdated`, `DecisionRequested`, `DecisionResolved`, `DecisionFallback`, `LateCognition`, `ActionStarted`, `ActionCompleted`, `ConversationCreated`, `DialogueTemplate`, `ObservationMade`, `HypothesisFormed`, `HypothesisTold`, `HypothesisTested`, `BeliefUpdated`, `KnowledgeLost`, `ResourceTransferred`, `CoinTransferred`, `ToolWorn`, `PlotPhaseChanged`, `PriceUpdated`, `HouseModified`, `Birth`, `Death`, `Marriage`, `NewcomerArrived`, `CouncilVoted`, `HazardTriggered`, `AltarGlowChanged`, `OracleSpoke`, `GodModeAction`.

## 3.12 Canonical shared types and core records

Marked contract blocks03/04/05/06/07/09/17/19/20/21 are normative v1 shapes; earlier snippets explanatory. Shared contract package drives both services and DB projections. Runtime entity IDs match `[a-z0-9][a-z0-9_-]{0,127}`; law IDs L001..L025/model IDs provider paths/command UUIDs have distinct namespaces. All values finite; frames/counters/coin/quantity safe integers, only genesis bornTick negative. Serialized core has no undefined/Map/Set/Date/function/BigInt; nullable fields null, canonical dictionaries sorted. Unknown inputs reject.

<!-- contract:shared -->
```ts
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
```

`RuleConfig.tuning` accepts **only named keys in the versioned tuning manifest**, whose defaults are the owning sections19–21; it is not permission for arbitrary new rules. Immutable rule/law/catalog/template/layout bytes are part of the local release bundle; snapshots store their digests and effective tuning, and replay refuses missing/different bundles unless explicitly best-effort. Geometry coordinates are metres; rotation/heading radians. Slot references use place capacity, not physical overlapping bodies. Cash reservations subtract the payer's available balance; held coin exists only in the reservation, not twice in payer+escrow. Resource lots in escrow retain owner/account but reservation-held quantity is excluded from available totals. Item ownership and physical location are separate during a loan.

Entity IDs use the lowercase128-character pattern above; hidden law catalog IDs are L001..L025, model IDs may contain provider paths, command IDs UUIDs, digests lowercase64 hex. These are distinct namespaces, not accidentally rejected by one universal entity-ID regex. PendingInteraction effects are computed once from structured decisions; state closes on its fixed resolveFrame whether prose arrives or not. Presentation job/source/turns never enter this record.

**Single authority:** AgentCore.familyId owns membership; Family.houseId owns residence. House ownership/capacity/tier/position and inventory/member/item/relationship/affiliation counts are derived. House/Place/village stock is a lot-account query; never mutate stock_json or inventory separately. Village stock and Agent.inventory exist only on runtime/query views, **not CoreState JSON**. Serializer selects stored fields, not an arbitrary runtime object. Family wealth for tier is available+hidden+reserved personal coin of living members; property valuation is not an undocumented second rule. Historical records stay archived, not active minds.

## 3.13 Boundary ordering and persisted events

Command frame numbers always identify the **destination completed checkpoint T**, even though the visible clock during the hour is T−1. Begin a frame only after servicing scheduler controls; pause at an hour boundary cannot accidentally execute the next needs/hazard pass. Phase0 world commands are ordered by durable/pending receipt admission ordinal; each command is individually atomic (failed one has no effects and does not erase earlier successful commands). A group commit is atomic storage, **not all-or-nothing acceptance of every independent command**.

Within phases: sort entity IDs, except documented market shuffles. Cancel deaths/interrupts before starting replacement actions; movement arrival credits performing next frame. Complete action effects once, then record observations; phase8 production observations are consumed phase7 next frame. Snapshot watermarks include queued observation/evidence IDs, unresolved proposals/trials/estates, reservations, counters and immutable input revision refs. No phase looks up unbounded/future DB history for core decisions.

Canonical event envelope is `{id,frameTick,phase,ordinal,type,payload}`; DB seq/created_at are audit-only. Events carry typed entity references and scalar/structured facts, not generated text. `AgentDied` is canonical death event; `Death` is its presentation label. `ActionStarted`/`ActionCompleted` are lifecycle events; `ActionApplied` is not a competing effect pathway. All effects have stable IDs to prevent duplicate application after replay/partial-group retry. Commands/cognition have recorded phase/ordinal ordering; missing mandatory replay input is an error, never a fresh model call.

## 3.14 Release content and deterministic primitives

The local version1 content bundle consists of layout, name/genesis pack, action+resolution catalogs, twelve-role map, recipes/affinity/tuning, closed fact vocabulary,25 law rows, canonical traditions/control recipes, EN/PL templates+aliases, model registry/profile and asset manifest. **All required values are specified in owning docs**, not LLM generation:20.14 genesis,17.10 geometry,19.7–19.8 actions,21.10–21.11 tests,06.8 households,09.8 wire. Give every file a SHA-256 digest and hash the sorted filename→digest manifest; replay rejects absent/mismatched content. Unspecified new fields/features require a doc/version change, not an implementation guess.

RNG: SHA-256 of UTF-8 canonical JSON `[seed,frame,subsystem,actorLocalId,ordinal]`, four big-endian unsigned64-bit words; all-zero state replaced with[1,0,0,0]. xoshiro256** result=`rotl(s1*5,7)*9` mod2^64; update t=s1<<17, s2 xor s0, s3 xor s1, s1 xor s2, s0 xor s3, s2 xor t, s3=rotl(s3,45), masking64 bits throughout. Uniform unit draw=(result>>11)/2^53, never1. Inclusive integer l..h is l+floor(u*(h−l+1)); shuffles are descending Fisher–Yates. State `[1,2,3,4]` first raw result11520 is a golden fixture. Strings/counters are canonical; no locale sort or wall timestamp in keys.

`detmath` fixed module: ln2=.6931471805599453; exp clamps[−80,80], k=floor(x/ln2+.5), r=x−k*ln2, sum terms n0..20 from1, scale exact×2/÷2. log positive x normalizes to[1,2), returns `2*sum(j0..39,z^(2j+1)/(2j+1))+k*ln2`, z=(m−1)/(m+1). sqrt nonnegative normalizes[1,4), Newton32 from1, scales powers2; zero→zero. sigmoid1/(1+exp(−x)); positive pow=exp(exponent*log(base)), zero0^positive=0/0^0=1, negative only integer repeated squaring. Invalid/nonfinite inputs reject. Fixtures exp0=1/log1=0/sqrt4≈2/sigmoid0=.5/pow(.5,2)≈.25; **relative error≤1e−12, or absolute≤1e−12 near zero**, within declared clamped domains; exact repeated/hash stability on pinned engine, not upgrades.

Genesis draw namespaces (age/name/trait/aptitude/coin/law/tradition/layout) are separate from live phases; bounded retries for one actor never shift another actor's draws. Generated core IDs use a subsystem prefix plus first24 hex of key digest; fixed genesis a/f/h/p IDs are documented exceptions. Hypothesis signature sorts normalized predicate facts and outcome/default strain/direction; reuse the existing canonical claim ID on duplicate noticing. Generated prose/DB sequence does not allocate core counters. This closes the seed/ID contract before implementation.

Heading/rotation math also uses detmath: pi=3.141592653589793; sin/cos reduce modulo2pi to[−pi,pi], symmetry to[−pi/2,pi/2],20-term alternating Taylor recurrences; atan uses reciprocal/quadrant and pi/4 reduction until ratio magnitude≤sqrt(2)−1, then40 odd alternating terms. atan2 uses signed quadrant/x0 cases, both0 keeps prior heading. Precompute segment headings once per path; no per-step native Math.atan2 leak into hashed state. Golden sin0=0/cos0=1/atan2(1,0)=pi/2 within1e−12; versioned fixed algorithm, not cross-engine promise.

Core reclamation at a completed boundary: remove resolved interactions after their fixed resolution, finished care requests/orders/proposals after receipts archived, terminal trial detail after its immutable result persisted and holder proof metadata retained, released reservations after referring jobs finish. Never prune active estate/creditor/guardian/pregnancy/trial references. Operator archives are append-only; active views/pages/caches bounded. Snapshot carries all **pending** work and proof IDs, not every historical prose/job record. No archived DB lookup silently becomes cognition.
