# 09 — API Contract (Backend ↔ Frontend)

Base: `http://127.0.0.1:8080` (LAN bind optional; see [12-security-and-configuration.md](12-security-and-configuration.md)). All responses JSON unless noted. API version prefix `/api/v1`.

**Language:** immutable creation-time `runLocale=en|pl` for every viewer/prose response. Optional locale assertions must match or return `409 RUN_LOCALE_LOCKED`; Accept-Language never changes a run. No `set_locale` frame/switcher ([15](15-internationalization.md)).

## 9.1 Authentication and exposure

- **Mutating routes** (`POST /sim/*`, `POST /god/*`, `PUT /config/*`) and the **WebSocket upgrade** require the operator token: `Authorization: Bearer <token>`.
- **WebSocket auth** never uses URL tokens. Accept token subprotocol or first auth frame within 3s; never echo token subprotocol/send operator data before auth. Loopback clients may explicitly request public mode; LAN without auth closes. Validate **Origin on upgrade**, independently of HTTP CORS. CLI without Origin requires token; browser null/unapproved Origin is rejected.
- **Read-only routes** return the **public projection** and are open on loopback only. With `HOST=0.0.0.0` (LAN), **all routes require the token**. A `Host` header allowlist (`ALLOWED_HOSTS`, default `127.0.0.1,localhost`) is enforced to defeat DNS-rebinding, and CORS is limited to the configured frontend origin.
- **Operator-only fields** (`feltEmotion`, `truthValue`, hidden-law ids, `inference_log` contents) are returned only when the request carries the token **and** `?view=operator` is set; never on the public projection ([12](12-security-and-configuration.md)).

## 9.2 REST endpoints

### World & simulation

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/world` | First creation only `{commandId,seed,runLocale}`, token required, empty DB; existing world→409. Commit genesis before acknowledgement; no reset/delete route |
| `GET` | `/api/v1/world` | Public/operator projection, never raw CoreState. Atomic hot snapshot + global `{epoch,streamSeq,tick,step,durableTick,committed,runLocale,geometryRevision}`; living agents, paths, places/modifiers/hazards/interactions/HUD |
| `GET` | `/api/v1/world/status` | Clock (`12:37`, spring · day 86 · year 9, localized), requested and **effective** speed, paused, population, mood, resource counters, fallback share |
| `POST` | `/api/v1/sim/pause` | `{commandId,paused:boolean}`, effective next step; mailbox runs while paused; receipt tick/step |
| `POST` | `/api/v1/sim/speed` | `{commandId,speed:1\|10\|60\|600}`, profile cap, next step; unsupported→422 |
| `GET` | `/api/v1/sim/metrics` | JSON summary for the `Übersicht` panel: tick timings, effective speed, inference latencies, fallback rate, population/belief metrics |
| `GET` | `/api/v1/metrics` | Prometheus text exposition of the full metric set in [11 §11.4](11-deployment-and-operations.md#114-observability) (token required on LAN) |
| `GET` | `/api/v1/portraits/:agentId.png` | Deterministic portrait from `portraitSeed` |

### Agents & portfolio

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/agents` | Query params: `alive`, `limit`, `cursor`, `profession`, `houseId` |
| `GET` | `/api/v1/agents/:id/portfolio` | Full `AgentPortfolio` read model for the four-tab character sheet (`now`, `essence`, `knowledge`, `life`; German UI labels `Jetzt/Wesen/Wissen/Leben` are layout references only) |
| `GET` | `/api/v1/agents/:id/conversations?limit=20` | Conversation history (from `conversations` + `conversation_turns`) with shown emotion and topic; felt emotion only with `view=operator` |
| `GET` | `/api/v1/agents/:id/chronicle?limit=20` | Personal + ancestor chronicle entries |

### Culture & publications

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/chronicle?cursor=&limit=50` | Village chronicle feed (`Chronik des Dorfes` panel; badge = total count, e.g. 164) |
| `GET` | `/api/v1/newspaper?latest` | Current weekly `Zeitung` issue |
| `GET` | `/api/v1/reports` | `Berichte` bundle: council votes, market prices, knowledge catalog, faith index, hazards |
| `GET` | `/api/v1/overview` | `Übersicht` bundle: population, needs distribution, belief prevalence, production chain status |
| `GET` | `/api/v1/knowledge` | All hypotheses with holders, tests, confirmations/refutations, extinction status |
| `GET` | `/api/v1/map` | Static geometry: houses with visual modifiers and household badges, fields, river spline, forest/rock zones, landmarks (`Schmelzofen`, `Erzgrube`, altar, church, tavern) |
| `GET` | `/api/v1/places/:id/inspector` | Unified `PlaceInspector` for `venue` / `house` / `workshop`: occupancy, mood, indoor occupants, timed conversations, passers-by, stock/recipe (workshop), tier/capacity/house history (house) |

### God mode

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/god/actions` | Body `{ "commandId": "<uuid, idempotency key>", "action": "<id>", "params": {...}, "confirm": true, "locale": "en" }`. **28 reference actions** ([06 §6.5](06-world-systems.md#65-god-mode-interventions)): `crop_failure`, `bad_weather`, `plague`, `fine`, `spawn_stranger`, `festival`, `new_pastor`, `fire`, `wolves`, `merchant_caravan`, `itinerant_preacher`, `theft`, `flood`, `lost_child`, `tax_collector`, `inheritance`, `call_council`, `spawn_juggler`, `spawn_reckoner`, `spawn_philosopher`, `spawn_astrologer`, `send_angel`, `angel_act`, `send_demon`, `demon_whisper`, `awaken_being`, `strengthen_being`, `weaken_being`; **operator extensions (v1.1)**: `set_season`, `grain_relief`, `place_altar`, `bless`, `curse`, `levy_tax`. Pause/speed are **not** God actions: use `/sim/pause` and `/sim/speed`. A repeated `commandId` returns the original result and does not re-apply |
| `GET` | `/api/v1/god/actions` | Bounded pending/durable receipt list; filters commandId, status, cursor; limit≤100 |

### Health

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/config/models` | Token-required redacted registry/routing/health; no credentials/launch secrets. Public health only status/latency |
| `PUT` | `/api/v1/config/models` | Hot-reload registry / slot bindings (operator token required); validated before swap at next tick boundary |
| `GET` | `/api/v1/health` | `{ status, tick, db: { backend: "sqlite"\|"postgres", healthy }, slots: { decision: { primary, healthy, fallbackRate }, ... }, models: { "<id>": { healthy, p95Ms } } }` |

Live read-model implementation: `backend/src/api/server.ts` delegates `/agents/:id/portfolio`, `/newspaper`, and `/reports` to `ApiServerState` providers; `backend/src/main.ts` binds `HeadlessRunner.portfolioSnapshot`, `newspaperSnapshot`, and `reportsSnapshot` (grounded in core agents, relationships, prices, weather, knowledge and deaths; no hardcoded stubs).

## 9.3 Example responses

### `GET /api/v1/world/status` (drives top bar)

```json
{
  "locale": "en",
  "clock": { "time": "12:37", "season": "spring", "seasonLabel": "Spring", "dayOfYear": 86, "year": 9 },
  "speed": 1,
  "effectiveSpeed": 1,
  "paused": false,
  "speeds": [1, 10, 60, 600],
  "population": 139,
  "mood": "cheerful",
  "moodLabel": "Cheerful",
  "counters": {
    "knowledge": 9721,
    "events": 15,
    "edibleRations": 4563,
    "grainUnits": 25905,
    "treasuryPfennig": 2837300,
    "worshipperPct": 60
  },
  "fallbackRate": 0.12,
  "inference": { "decision": "up", "dialogue": "up" }
}
```

### `GET /api/v1/agents/:id/portfolio` (drives character sheet; shown with `Accept-Language: en`)

```json
{
  "id": "a-caecilia-wolf",
  "locale": "en",
  "name": "Cäcilia Wolf",
  "gender": "f",
  "professionKey": "night_watchman",
  "profession": "Night watchwoman",
  "ageYears": 36,
  "portraitUrl": "/api/v1/portraits/a-caecilia-wolf.png",
  "statusDot": "working",
  "currentQuote": { "locale": "en", "text": "keeps the night watch and calls the hours" },
  "currentActivity": "keep_watch",
  "shownEmotion": "calm",
  "intentionality": 58,
  "light": 61,
  "shadow": 24,
  "health": 95,
  "warmth": 80,
  "coinPfennig": 25400,
  "supporters": 46,
  "opponents": 11,
  "affiliations": [
    { "key": "chip.follower", "params": { "name": "Velt Haberkorn" }, "text": "Follower of Velt Haberkorn" }
  ],
  "items": [{ "key": "chip.amulet", "text": "wears an amulet" }, { "key": "chip.luckyCharm", "text": "carries a lucky charm" }],
  "beliefs": [{ "key": "chip.belief", "params": { "claim": "merchant_brings_misfortune" }, "text": "believes that the merchant brings misfortune" }],
  "needs": { "hunger": 4, "energy": 35, "loneliness": 44, "curiosity": 16, "boredom": 14, "conscience": 32 },
  "tabs": {
    "now": { "activityKey": "activity.keep_watch", "feelingKey": "feeling.calm", "nearby": [] },
    "essence": { "temperament": { "curiosity": 0.62, "anxiety": 0.31, "sociability": 0.44, "stubbornness": 0.71 } },
    "knowledge": { "held": [], "testing": [], "superstitions": [], "confirmed": [] },
    "life": { "family": [], "houseId": "h-14", "chronicle": [], "relationships": [] }
  }
}
```

With a token and `?view=operator` the response additionally contains `feltEmotion` and `tabs.knowledge.truth`.

## 9.4 WebSocket protocol

Endpoint: `/api/v1/stream?locale=en`. JSON text frames (v1) for debuggability. Auth as in §9.1.

### Server → client frames

State frames use a **global projection sequence within one backend epoch**, not per-connection numbering. All subscribers advance the same watermark (filtered channels receive a watermark-only frame). Control frames (`hello`, `pong`, acknowledgements, resync) carry epoch/schemaVersion but no state seq. REST snapshot's streamSeq is from this same global state stream.

Exact **required-seq state / forbidden-seq control** unions and all referenced DTOs are in §9.8. Earlier optional-seq shorthand is removed; implementations must not accept a state frame without seq or advance seq for pong/ack/hello. Public conversation/chronicle IDs are stable strings, never DB identity cursors.

- `hello` follows authentication/public-mode negotiation. Epoch changes on restart/replay; clients replace state, including rollback of labelled uncommitted movement.
- Delta frames are emitted at most 10 Hz wall and aggregate every tick since the previous frame; positions are sampled at the frame's sim time.
- AgentDelta has id/op/changes; positions use a Point2 plus heading/path progress, not an alternative flat x/z protocol. Speech bubbles are authoritative current playback; conversation frames include the start frame/step and full typed turns.
- **Resync**: connect/subscribe **before** fetching `/world`; buffer state frames while snapshot is captured. Backend captures projection+streamSeq atomically. Discard frames≤snapshot seq, apply subsequent same-epoch frames, resync on gap/epoch mismatch. Max client buffer3s/2MB; server queue1MB/socket then snapshot_required+close. Snapshots/deltas share view and run locale. Frame creation/deletion uses explicit `upsert/remove`; no inferential deletion from omitted fields. Slow subscribers never block simulation.

### Client → server frames

ClientFrame in §9.8 includes explicit public-mode negotiation, auth, subscribe, focus and ping only. No locale mutation, world command or arbitrary tool frame.

Heartbeat: client `ping` every 10 s; server `pong`; the server closes sockets that are silent for 30 s.

## 9.5 Error format

```json
{ "error": { "code": "ILLEGAL_ACTION", "message": "Council has not authorized a wolf hunt", "tick": 2112 } }
```

Status codes:400 malformed payload,401 auth,403 forbidden view/origin,404 missing entity,409 illegal action/reused command ID/locked locale,422 schema/range/profile failure,429 rate limit,503 DB unavailable/paused-for-storage failure. Model degradation remains a successful response with health/fallback metadata, not a failed command when rules succeeded.

## 9.6 Versioning and compatibility

- Backend adds fields backwards-compatibly; frontend ignores unknown fields.
- Every frame carries `schemaVersion`; on major mismatch the client forces a full snapshot or shows an upgrade notice.
- Commands use normalized payload hashes and pending-ID deduplication as well as durable UNIQUE constraints. Queued world mutations get202; applied acknowledgement only after commit. Identical retry returns original pending/durable receipt; changed payload→409. Pending receipts may be lost on crash by design ([18 §18.10](18-time-calendar-and-scheduling.md#1810-command-durability-and-publication-contract)).

## 9.7 Concrete DTO and command contracts

All lists use stable cursor `(tick,logicalId)` or audit seq, default50/max100; limits/IDs validated. Snapshot AgentView contains id/name/profession/portraitSeed, alive, position/heading, path+geometryRevision, activity/needs/shownEmotion, home and selected chips; operator adds felt mood/truth only. HouseView contains placeId/level/tier/paint/decay/capacity/decor-expiry and occupancy. PlaceInspector is discriminated by `house|venue|workshop`, carries durableTick, place geometry, capacity, current occupants and at most20 conversations; house adds residents/history, workshop adds worker IDs/recipe/stock/production state. Add/remove agents/places and geometry revision are explicit delta operations. Published conversation frames identify start tick/step; current speech is authoritative playback, not client guessing wall-time offsets.

God body `{commandId,action,params,confirm?}`; legacy locale only matching assertion. Unknown keys rejected. Severity[0,1] default.5; duration1..168h default24; amounts integer0..100000pfennig; quantity1..10000whole units; targets alive/valid, sites reachable. Destructive confirm mandatory. Defaults resolve at application and stay fixed for same-epoch/durable retries. A **lost uncommitted** receipt may resolve again after crash; new-epoch reconciliation explicitly shows this allowed loss, not a silent durable-target change.

| Actions | Parameters and deterministic effects |
| --- | --- |
| crop_failure | zone/plotIds optional→all plots, multiplier=.35 for current crop, once |
| bad_weather | weather=storm default, durationHours; weather override, no calendar jump |
| plague | targetIds/zone, severity,duration; infection exposure, not instant death |
| fine | targetId required, amountPfennig default500; transfer up to available coin to treasury, remainder liability |
| spawn_stranger / spawn_juggler / spawn_reckoner / spawn_philosopher / spawn_astrologer | archetype defaults by action; optional name≤80 chars; entry position nearest valid map gate; bounded traits/goal pack, starter goods logged external |
| festival | budgetPfennig default15900, attendees≤population; funded/stock-reserved rules in [06](06-world-systems.md) |
| new_pastor / itinerant_preacher | optional name; spawn priest/preacher goal pack, former pastor retires role but remains alive; no automatic faith conversion |
| fire / wolves / flood | zone/site optional→seeded eligible site, severity,duration; one hazard record and one damage application. Wolves affect eligible trips; flood exposed stock loses40% once |
| merchant_caravan | optional stock/purse within configured caps; one finite trader in [20](20-economy-and-labor.md) |
| theft | victimId required, thiefId optional, amountPfennig default100; exact transfer victim→thief or outside thief; never destroy/mint coin |
| lost_child | childId required, safe search zone; mark missing/relocate to valid zone, no death or erasure; family grief/search |
| tax_collector | amountPfennig default10/adult; liability and actual collected transfer, no negative balances |
| inheritance | targetId required, amountPfennig default1000; explicit external coin import and dispute event |
| call_council | optional typed motion; queue one bounded session, coalesce same-tick calls |
| send_angel / send_demon | unique special actor; duplicate active actor rejected; spawn at gate |
| angel_act / demon_whisper | targetId, suggestion gift_food/comfort/steal/refuse_tax; matching actor alive/reachable; **mood only**, no direct Light/Shadow/health/resources; prose display-only |
| awaken_being / strengthen_being / weaken_being | set latent/vanished→rumored with power .2; add/subtract .2 power clamped[0,1]; scripted intervention logged, no free wishes |
| set_season (v1.1) | season enum; forward calendar-offset contract in [06](06-world-systems.md) |
| grain_relief (v1.1) | quantity default1000, destination granary; explicit external grain import |
| place_altar (v1.1) | reachable site; one altar, waived cost logged operator intervention |
| bless / curse (v1.1) | targetId; fixed mood and Light/Shadow±5 only |
| levy_tax (v1.1) | typed tax amount/rate/exemptions; same liability/accounting as assembly tax, no vote |

God commands bypass the **need for a vote** only where explicitly listed; they never bypass nonnegative balances, finite stocks, valid geometry or single-instance checks. Simulation agent actions and God command IDs use separate catalogs.

## 9.8 Normative transport schemas

Types below plus03/04/06/19/21 define the shared contract package. Requests reject unknown keys; responses allow future fields within schemaVersion1 but not unknown types/units. Use UUID command IDs, stable entity IDs and safe integer sequences/frames. Public schemas **omit**, rather than null out, operator-only fields. Epoch is opaque, changes on restart/replay, never hashed. Metadata tick/step is visible elapsed time, frameTick active destination frame or null; committed means the served projection is exactly durable, not just tick≤durableTick.

<!-- contract:wire -->
```ts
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
```

Delta dictionaries contain only changed values; a new ID requires all required View fields in changes, an existing ID partial fields. Apply upserts/removals atomically by batch, no same-ID upsert+remove, no omission-as-deletion. Arrays plots/hazards/speech are **complete current bounded lists** when provided in a delta; required empty list means empty, never “unchanged”. To avoid ambiguous empty-vs-unchanged, these three delta properties are sent only when changed (their final schema makes them optional); snapshot lists always complete. Partial ResourceStock maps are not used: a stockUnits update is a complete map with every ResourceId. Current speech is state, historical turns are immutable history. Stable event/conversation IDs deduplicate chronicle/dialogue appearances.

Snapshot limit: all living agents/places/houses/plots/hazards, current conversations≤32, latest chronicle≤50; no unbounded dead-agent/relationship/history expansion. GET portfolio/inspector are committed read transactions with durableTick. PlaceInspector house variant requires house non-null; venue has no house/work recipe; workshop has workers/recipe and no house. Full records retain safe view filtering; authenticated view=public still excludes operator fields.

**Atomic materialization:** after complete phase11 and each complete movement step, publish an immutable projection candidate, never a mid-await/half-command CoreState reference. Snapshot captures one candidate+epoch+last assigned state seq atomically; subsequent deltas are sampled from that candidate or newer. Assign seq at frame creation before enqueue, not per-socket send. Every subscriber sees that seq or watermark; controls have none. Freeze to last durable candidate on storage failure. Buffer before GET /world, discard≤streamSeq, apply newer same-epoch frames; gap/epoch change resync, major schema mismatch shows upgrade rather than looping snapshots.

**Command receipts:** normalize request with scalar defaults, excluding resolved random targets from payloadHash. Same UUID+same normalized input returns same pending/durable receipt; different input409. World command enqueue202/queued/durable=false, terminal ack only after group commit. A rejected world command may be a durable rejection after application checks; malformed/auth failures have ApiError and are never queued. Pause/speed control applied immediately at step boundary has durable=false until log flush; it is live scheduler state, not a durability promise. Creation returns201 only after genesis commit; same creation UUID retries return original receipt even when world now exists. PUT registry returns202 and same receipt pipeline.

## 9.9 Complete REST response mapping

| Routes | Response |
| --- | --- |
| /world | WorldSnapshot |
| /world/status | Clock/runLocale/requested speed/effective speed/supported speeds/paused/storagePaused/population/mood histogram mode/counters/durableTick; metadata outside core |
| /agents | Page<AgentRef> plus optional profession/home filters; default alive=true |
| /agents/:id/portfolio | AgentPortfolio(08), committed as-of durableTick |
| /agents/:id/conversations and /chronicle | Page<ConversationView>/Page<ChronicleView> |
| /chronicle | Page<ChronicleView>, stable reverse frame/ID order |
| /newspaper | latest NewspaperIssue, or Page<NewspaperIssue> with type=weekly/monthly; none yet→404 |
| /knowledge | Page<KnowledgeView> with holders/test-result IDs and operator truth only in operator view |
| /map | complete versioned layout bundle(17.10), geometryRevision and current HouseViews |
| /places/:id/inspector | PlaceInspector |
| /god/actions and mutating routes | Page<CommandReceipt> or CommandReceipt; audit token required |
| /health | status=needs_world/ok/degraded/storage_paused; tick nullable; db backend/healthy; slot primary/healthy/fallbackRate; bounded model health list |
| /reports | durableTick/locale; latest monthly issue; arrays recent council outcomes≤20, hazards≤50, knowledge summaries≤100; prices/faith summary; no hidden truth publicly |
| /overview and /sim/metrics | durableTick; population/alive adult count; six need mean/min/max; stocks/prices; per-slot admitted/timeout/schema/admission-skip counters; active compute p50/p95 and requested/effective speed |
| /config/models | redacted versioned registry/current revision(07); no endpoint credentials or executable secrets |

Pages default50/max100, history endpoints default20; no unbounded “all” bypass. Cursor is opaque base64url UTF-8 canonical JSON `{v:1,route,filters,frame,id}`; validate matching route/filters and bounds, lexicographic descending(frame,id), return records strictly before cursor. Queries capture durable upper watermark; later inserts never cause duplicates in that page traversal. /metrics remains text, portraits PNG. Unknown query/filter values400, unknown entity404, disabled-phase features409 FEATURE_NOT_ENABLED, storage-unavailable mutations503. Earlier example responses are abbreviated projections; these schemas/units govern actual required fields.

## 9.10 Exact God/config/control request schemas

Only optional keys below are allowed. Normalize scalar defaults before payloadHash; resolve random targets only during application into receipt.resolvedParams. Sort/deduplicate ID sets; different amounts/targets never share an idempotency key. Requests use omission, nullable responses explicit null.

<!-- contract:god-input -->
```ts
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
```

Defaults: severity.5/duration24/weather storm; fine500/theft100/inheritance1000/tax_collector10pfennig; festival15900/attendeeLimit population; grain1000; angel gift_food/demon steal. Crop multiplier fixed.35. Empty hazard zone chooses an eligible site in seed/command-ID order (flood village default); none→rejection. Plague targetIds narrows zone by intersection. Circle radius1..50m/center in layout. Relief village granary; altar reserved forest-edge site. Strength offsets±.2 fixed. Specific stranger action fixes archetype; no injected traits/coin/health parameters.

Prices/amounts/quantities bounds in9.7; rate0..5000basis points, head10/income500 defaults; reject irrelevant tax fields. Caravan overrides within20.7 resource/item/purse caps. Destructive confirm must be booleantrue. Extensions require v1.1; v1 rejects409 FEATURE_NOT_ENABLED. ModelConfig revision mismatch409/invalid422; no arbitrary shell/schema/language changes. UUID required for every mutation including registry; locale only matching assertion.

Presence differs from alive: departure/banishment means departed, not fake death. Snapshot/count/quorum/actions require resident; history can return alive departed. Default /agents alive+resident, optional presence filter. Financial/health/lost-child targets require resident villager; bless/curse cannot bypass visitor body rules. Departure cancels jobs/exports carried value once/zeros active balances; household stores stay with resident members, no estate for living departure. No outside-village transmission. Knowledge extinction counts alive resident holders. Missing child remains resident/population, not erased.

Before genesis only health/config-read/creation are available; other mutations/stream return409 NEEDS_WORLD. Creation UI checks health first, then after201 joins stream before snapshot. No invented hello locale/tick for a nonexistent run. Matching legacy locale assertion is validated then excluded from semantic payloadHash; it cannot turn an identical command into a different world mutation. MotionInput omits server-assigned motion ID; caller cannot inject duplicate core IDs via call_council.

<!-- contract:motion-input -->
```ts
type MotionInput = Motion extends infer M ? M extends { id: string } ? Omit<M, 'id'> : never : never;
```

## 9.11 TheCity protocol adaptation contract

Final-state adapter: TheCity `shared/protocol.ts` is adapted directly by the backend; the frontend renders the resulting authoritative `Point2` state and does not own simulation logic. Villager character rigs remain separate under #41; no `people.ts`, `people-look.ts`, or UBC rig code is included.

- Source coordinates: tile `(0,0)` is top-left; x → east, y → south. Agent positions may be fractional. The full land map is 128×96 tiles.
- Target geometry: `Point2 = { x, z }` in metres; starter layout bounds are `[-100,100]` on both axes with a 2 m grid.
- Affine mapping for any tile point `(tx,ty)`:
  `x = minX + (tx / (map.width - 1)) × (maxX - minX)`
  `z = minZ + (ty / (map.height - 1)) × (maxZ - minZ)`
  Thus `(0,0)` maps to the minimum corner and `(width−1,height−1)` to the maximum corner. Fractional coordinates are preserved; the adapter does not quantise or mutate simulation state.
- Flat `CartTrip.path` `[x0,y0,x1,y1,…]` is converted pairwise with the same mapping.
- Heading follows `atan2(z,x)`: east `0`, south `π/2`, west `π`, north `−π/2`.
- Invalid maps, non-finite coordinates, or odd-length paths are rejected. Missing target DTO fields are never invented by the adapter.

Implementation: `shared/src/protocol/thecity.ts`; trace fixture: `shared/test/thecity-protocol.test.ts`.
