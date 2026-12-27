# 18 — Time, Calendar, Speed, and Scheduling (canonical reference)

> **This document is the single source of truth for time and scheduling constants.** Every other document links here instead of restating numbers. If a number below conflicts with another doc, this one wins and the other doc is a bug.

## 18.1 Time units

| Unit | Definition | Constant |
| --- | --- | --- |
| **step** | 1 sim minute. Smallest authoritative time unit. Drives movement and conversation playback only | `STEPS_PER_TICK = 60` |
| **tick** | 1 sim hour = 60 steps. Unit of all rule phases, persistence commits, decisions, needs drift | `TICKS_PER_DAY = 24` |
| **day** | 24 ticks | — |
| **season** | 90 days (spring, summer, autumn, winter, in that order) | `SEASON_DAYS = 90` |
| **year** | 4 seasons = **360 days** = 8,640 ticks. Day 1 of each year is the first day of spring | `DAYS_PER_YEAR = 360` |

```ts
type SimTime = {
  tick: number;          // monotonic hour counter since world creation
  step: number;          // 0..59 inside the current tick (minute of the hour)
  hour: number;          // 0..23
  dayOfYear: number;     // 1..360
  season: 'spring' | 'summer' | 'autumn' | 'winter'; // floor((dayOfYear-1)/90)
  year: number;          // 1-based
};
```

Consistency with the reference recording ([16](16-video-walkthrough-and-ui-reference.md)): "Frühling · Tag 86 · Jahr 9" → day 86 is in spring (days 1–90); "Sommer · Tag 159 · Jahr 9" → day 159 is in summer (days 91–180). The "76 banishment votes re-tabled about every 45 days over 11 years" story is consistent with a 360-day year (76 × 45 ≈ 9.5 years).

| Season | Days of year | Last tick (oracle window) |
| --- | --- | --- |
| Spring | 1–90 | day 90, hour 23 → midnight |
| Summer | 91–180 | day 180, hour 23 → midnight |
| Autumn | 181–270 | day 270, hour 23 → midnight |
| Winter | 271–360 | day 360, hour 23 → midnight (year rollover) |

The **oracle window** is the transition from hour 23 to hour 0 on the day after the last day of a season (i.e. the midnight "before the new season").

## 18.2 Speed model

Speed is defined **relative to a base rate of 1 sim-hour per 6 wall seconds at 1×** (#49, A25): the owner chose the visual prototype's pacing (0.167 h/s ≈ 10 sim-minutes per wall second) so villagers walk ~1 m/s at 1× and a sim day takes ~2.4 min (prototype ≈ 2.2 min). This supersedes the earlier recording-based base (1 sim-minute per wall second, ≈0.77 min/s); the recording note no longer drives the base.

```
BASE_TICK_MS = 6000
tickIntervalMs     = BASE_TICK_MS / speed   // wall time available per tick
```

| Speed | Sim time per wall second | Tick interval (wall) | 1 sim day takes | 1 sim year takes |
| --- | --- | --- | --- | --- |
| 1× | 10 minutes (0.167 h) | 6 s | 2.4 min | 14.4 h |
| 10× | 100 minutes (1.67 h) | 0.6 s | 14.4 s | 1.44 h |
| 60× | 10 hours | 0.1 s | 2.4 s | 14.4 min |
| 600× | 100 hours | 10 ms | 0.24 s | 1.44 min |

- Speed changes take effect at the next **step boundary** and are scheduler controls, recorded with `tick` and `step` in `command_log`. They do not change core simulation state or RNG.
- The simulation never waits *longer* than the tick interval for cognition. If rule phases + commit take longer than the interval, ticks run back-to-back and **effective speed** drops below requested speed. The HUD shows `600× (eff. 410×)`; the metric `thecity_effective_speed` is exported.
- `TICK_MIN_WALL_MS` is **removed**. The pacing knob is `speed` only. A separate `MAX_SPEED` (default 600) caps requests.
- Pause/resume stops/starts pacing at a **step boundary**, including while already paused. A separate control mailbox is serviced while paused; resume never waits for a tick that cannot run. World mutations remain queued until the next tick boundary. On shutdown while paused mid-hour, finish no further simulation work: persist the last complete tick, discard the uncommitted partial hour, and report its loss.

## 18.3 Two loops: step loop and tick loop

```
for each tick T:
    TICK PHASES 0–11  (rules, run once on the hour)
    for each step s in 0..59:
        STEP PHASE     (movement + conversation playback, cheap, no cognition)
    seal immutable TickFrame(T)   // includes final movement/action state
    commit group when due        // see 18.7; publish durable acknowledgements only after success
```

### Tick phases (ordered)

| # | Phase | Notes |
| --- | --- | --- |
| 0 | **Ingest** | Apply operator commands queued for this tick; apply asynchronous cognition results that arrived since the last boundary and are still within their lag window (see 18.4). Every applied result is written to `cognition_results` with `appliedTick` |
| 1 | Derive rule clock | For frame T use elapsed hour T−1; calendar+offset, rollover/weather/modifiers. `frameTick=T` stamps replay inputs; hot `time.tick=T−1` until sealing advances it to T |
| 2 | Hazard & environment | Sickness spread, wolf/flood rolls, regeneration, higher-being oracle (at the season boundary) |
| 3 | Needs & physiology | Drift, aging (on birthday ticks), death checks |
| 4 | Decision collection | Idle/interrupt-eligible agents and bounded immediate resolutions; an action completing later this frame is not prematurely replaced. Priority then ID. One cohort deadline from phase entry includes queues/all hops; unfinished requests use rules |
| 5 | Action application | Start chosen actions in ascending agent ID; check preconditions again; assign destination/path |
| 6 | Interaction scheduling | ≤32 fixed co-located interactions/frame, priority by need/topic then ID. Create prose descriptors; presentation dispatcher staggers slow requests rather than an impossible all-at-once burst. Resolve model/template at next boundary |
| 7 | Action completion & culture | Complete due non-production actions, apply fixed structured social outcomes, collect observations from the previous tick, progress trials, update beliefs and faith. Prose length/content never determines transmissions ([21](21-hidden-laws-and-hypothesis-engine.md)) |
| 8 | Economy & housing | Production completion, market clearing, price update, tool wear, renovation, decay. Newly produced observations enter phase 7 **next tick**, rather than being lost or applied out of order ([20](20-economy-and-labor.md)) |
| 9 | Civic | Council agenda/votes, tax, wolf hunts, festival |
| 10 | Life cycle & migration | Settle deaths caused after phase3, then births/marriages/migration. Health≤0 immediately incapacitates/cancels movement; dead agents never run following steps |
| 11 | Prepare | Update structured chronicle hash chain and prepare the hour's effects. **No DB commit or final state hash yet**: the following 60 movement steps still change core state |

Housing phase 8 derives capacity/tier and applies repair/repaint/extension rules from `backend/src/sim/housing.ts`; trace tests: `backend/test/housing-core.test.ts` ([06 §6.2](06-world-systems.md#62-houses-and-visual-state)).

### Step phase (each of the 60 steps inside a tick)

1. **Movement** — every agent with a path advances `WALK_M_PER_STEP = 2.5` m along it (see 18.6). Arrival flips the agent from `traveling` to `performing`.
2. **Conversation playback** — timed turns of already-generated conversations are released at their `simMinute` offsets (cosmetic: speech bubbles, inspector timed log).

No new **core cognition**, hashed RNG draws or DB writes in steps. Presentation dispatcher may send already-built prose jobs, without changing structured outcomes. Movement/arrival are core. FrameT simulates elapsed hourT−1, minutes0..59; sealing advances to elapsed tickT/step0. Genesis0 is year1/day1/hour0. Arrivals start performing next frame; calendar uses elapsed+offset, age/deadlines elapsed only.

Duration D credits exactly D performing frames: start S, end S+D−1; next ordinary decision S+D. An already-at-location action may start in the choosing frame. Due actions finish once in phase7/8, then release reservations. Movement/occupancy after an hour supplies the **next** hour's contact/eligibility; no retroactive interactions halfway through a committed rule pass. WS snapshot `tick` is the current elapsed-hour clock; commands/cognition additionally carry frameTick where needed to correlate `(checkpointTick,targetTick]` replay inputs.

## 18.4 Deadlines and asynchronous results

### Effective deadline

Wall-clock deadlines are bounded by the tick interval so a slow model can never make a sim hour last longer than its wall budget at high speed:

```
effectiveDeadlineMs(slot) = min(slot.deadlineMs, slot.tickFraction × tickIntervalMs)
```

| Slot | `deadlineMs` | `tickFraction` | 1× | 10× | 60× | 600× |
| --- | --- | --- | --- | --- | --- | --- |
| `decision` reference | 200 | 0.5 | 200 | 200 | 200 | **50** → mostly rules |
| `dialogue` | 6,000 | 1.0 | 6,000 | 6,000 | **1,000** | **100** → templates |
| `whisper` | 6,000 | 1.0 | 6,000 | 6,000 | 1,000 | 100 |
| `narrative` | 20,000 | none | 20,000 | 20,000 | 20,000 | 20,000 (async, see below) |

This is the explicit mechanism behind "fallback share rises with speed by design".

These are **reference default slot deadlines**, configurable in the versioned registry. A slow logprobs preset must explicitly override its slot budget; a model's per-hop limit cannot silently enlarge it. Async budgets also cap at time-to-next-boundary;1× slow prose uses planned staggering before active request admission ([07 §7.14](07-inference-layer.md#714-admission-replay-and-prose-isolation)).

### Chain budget

A slot request carries **one total deadline**, not one per hop. Each fallback hop receives the *remaining* budget; the final `rules`/`templates` hop is reserved (0 ms, synchronous) and always succeeds. A hop is skipped if its p95 latency exceeds the remaining budget.

```
t0 = now(); budget = effectiveDeadlineMs(slot)
for model in [primary, ...fallbackChain]:
    remaining = budget - (now() - t0)
    if model is rules/templates: return model.infer()           // always last
    if model.p95Ms > remaining: continue                       // cannot make it
    result = await withTimeout(model.infer(), remaining)
    if valid(result): return result
```

### Applying results (replay-safe)

| Result kind | Applied when | Late handling |
| --- | --- | --- |
| `decision` | Phase 4/5 of the **same tick** (the tick blocks until resolved or the effective deadline fires, then fallback) | Late model answers are logged as `LateCognition`, never applied |
| `dialogue` / `whisper` | Phase 0 of the next tick if fresh. A structured interaction is fixed at request time; choose **exactly one** prose result (model or template) at that boundary. Validate participants are alive and still available before playback | Late result logged; never replace a published template. Neither model prose nor fallback changes the fixed social outcome |
| `narrative` | Phase 0 of the next tick boundary after completion, whenever that is. At most one in-flight request per document type; if issue N is still running when issue N+1 is due, N+1 is published as a rule-built `structured` issue and the late N is dropped | — |

Every result that influences state is stored in `cognition_results { requestId, slot, agentId, requestTick, appliedTick, source: 'model'|'fallback', modelId, payload }`. **Replay reads these rows instead of calling models**, including the `source: 'fallback'` rows, so wall-clock-dependent timeouts do not break determinism.

Core pending jobs retain stable ID/slot/structured context/config revision/**sim resolution boundary**. Wall-clock deadlines, queue arrival timestamps, network handles and operator truth-cache progress are runtime/presentation only, never hashed. Snapshots preserve descriptors, not connections. Recovery templates interrupted prose; historical replay consumes recorded resolutions. Oracle prepared at22, eligibility/effects checked midnight; late prose cannot create later oracle. Every scheduled publication keeps a structured/template issue despite coalescing.

## 18.5 Determinism contract

Authoritative state is a pure function of:

1. `world.seed`, genesis state, run language, and immutable/versioned rules and content data
2. `command_log` rows (each with the tick at which it was applied)
3. `cognition_results` rows (each with `appliedTick`)
4. the code version (`engineVersion` recorded with every snapshot)

and is **independent of wall time and of the speed multiplier**.

Rules that enforce this:

- **RNG**: xoshiro256** substreams keyed by `hash(seed, tick, subsystem, agentId?)`. Adding an agent or changing one agent's behaviour does not shift other agents' draws, which keeps same-seed A/B runs comparable ([12](12-security-and-configuration.md#123-tuning-guide-for-contrary-incentives)).
- **Deterministic math**: pinned detmath exp/log/sigmoid/pow/sqrt and golden fixtures reduce drift; transcendental Math only in presentation. Cross-engine/fingerprint equality not guaranteed; exact replay requires pinned release/data.
- **Ordering** is explicit: default ascending stable ID; market clearing uses a deterministic shuffle in its dedicated RNG substream. That documented exception is not iteration over an unordered collection.
- **IDs** derive from `(seed,frameTick,subsystem,actorLocalId,localOrdinal)`, never random run UUID/DB sequences/prose/wall time/skipped attempts. Actor IDs have stable local namespace within the one-world DB. Run UUID/locale are metadata, not RNG salts. PRNG substreams use SHA-256 of canonical typed key arrays, not ambiguous concatenation; genesis stores counters.
- **`state_hash`** covers core state, excludes prose and scheduler pacing, and uses canonical JSON (sorted keys, finite IEEE-754 doubles in shortest round-trip form, normalize −0 to 0, no whitespace). It is computed **at every durable group boundary**, after movement. Per-day checkpoints are additional replay assertions. Chronicle facts contribute through a running hash chain; no prose does.
- **Core includes all future-affecting state**: resource lots/provenance, reservations/orders, price EMA, infections, lifespans/pregnancies, observation buffers, personal evidence IDs, pending trials/interactions, geometry revision, rule/config revisions, and deterministic counters. Views/chips/cached prose are derived, not duplicate authorities ([08](08-data-model.md)).
- Identical **recorded inputs** replay identically at different pacing speeds. Independent live runs at different speeds can select different model/fallback results; seed alone does not promise their equality. Different tuning/law versions intentionally change state.
- **Engine fingerprint**: snapshots store `engineVersion` (Bun version + git SHA + `detmath` version). Replay across fingerprints is attempted but a mismatch is a warning, not a guarantee.

## 18.6 Movement (authoritative, cheap)

- Agents follow **precomputed paths** (A* on a 1–2 m clearance grid; flow-field cache keyed by destination, invalidated when buildings are added/removed). Because the grid already contains static footprints inflated by agent radius + margin, **authoritative movement does not run per-step collision tests**: an agent on a valid path cannot be inside a building, tree, or river.
- Walking speed is `WALK_M_PER_STEP = 2.5` m per sim minute, i.e. 2.5 m/s of *wall* motion at 1×. The village is a stylized diorama; it is deliberately not real-scale (crossing a ~200 m village takes ~80 sim minutes). At 60× and above the client snaps or fast-forwards positions.
- **Agent–agent separation and wall sliding** are **client-side cosmetic** (the prototype's `collision.ts` implements them) and run in the backend only inside test validators. Authoritative positions may overlap slightly; they never intersect static footprints.
- Position, heading, `pathProgress`, and `destination` are persisted each commit so a restart does not teleport agents.
- Cost: O(moving agents) per step; at 600× that is 600 steps/s × ~130 agents ≈ 78k trivial updates/s.

Navigation grid≤40,000 cells; deterministic quota≤16 uncached paths/frame, priority/ID order, remaining requests persisted without movement. Cached flow fields/routes may resolve immediately. No wall-time cutoff decides which paths computed. Geometry updates reject unsafe occupancy before invalidation; segment/door validation in [17](17-graphics-design.md).

Live implementation: `backend/src/sim/commute.ts` (`planRoute`/`stepRoute`) and `backend/src/sim/headless.ts` cache per-agent A* clearance routes and validate every step with `validatePosition`; trace tests: `backend/test/commute.test.ts` and `backend/test/headless.test.ts`.

## 18.7 Persistence and broadcast cadence

| Item | Cadence |
| --- | --- |
| DB commit | Once per tick; when `tickIntervalMs < 250`, group at most 6 completed ticks, flushing within 1 wall second and on a clean tick-boundary shutdown. Crash may lose the pending group **and current partial hour**, at most 6 hours total by counting the partial hour toward the cap. Its commands/results were not durable and cannot be reconstructed |
| `state_hash` | Every durable group boundary; additional checkpoint every 24 ticks |
| Snapshot | Genesis at tick 0; every 360 completed ticks, at a durable boundary. Wall throttling is removed: at 600× this is one every 36 s |
| WS delta frames | At most 10 Hz wall. Each frame samples positions at the current sim time and aggregates all ticks since the previous frame; at 600× that is ~60 steps per frame |
| Newspaper | Every 7 sim days (`NEWSPAPER_INTERVAL_DAYS`) |
| Council session | Every 7 sim days (`COUNCIL_INTERVAL_DAYS`) |

## 18.8 Load sanity check (130–140 agents)

Numbers below describe a **reference profile** (a GPU box with Jeff and one vLLM language model). Concurrency caps and the maximum sustainable speed are per deployment profile and measured with `thecity bench` ([11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)); on a Mac dev profile with `rules` the same mechanisms simply produce more fallback and, at extreme speeds, a lower effective speed.

Assumes ~600 decisions per sim day and ~400 conversations per sim day (≈ 1,000 conversations per wall hour at 1×, matching the source post).

| Speed | Decisions/s | Concurrent decisions at 0.15 s | Conversations in flight at 6 s each | Expected dialogue fallback |
| --- | --- | --- | --- | --- |
| 1× | 0.42 | 0.06 | 1.7 | ≈ 0% |
| 10× | 4.2 | 0.6 |16.7 average vs cap4–8 |≥50–75% from capacity alone, possibly100% under freshness deadlines |
| 60× | 25 | 3.8 average; **25 arrivals/hour boundary** | 100 | ≈ 100% (deadline 1 s); decision fallback can also be substantial with a 12-request cap and a 200 ms cohort budget |
| 600× | 250 | 37 (cap 12) | — | decisions mostly rules (deadline 50 ms) |

## 18.9 Canonical constants table

| Constant | Value | Notes |
| --- | --- | --- |
| `STEPS_PER_TICK` | 60 | |
| `TICKS_PER_DAY` | 24 | |
| `SEASON_DAYS` | 90 | |
| `DAYS_PER_YEAR` | 360 | |
| `TICKS_PER_YEAR` | 8,640 | |
| `BASE_STEPS_PER_SEC` | 1 | 1× |
| `SPEEDS` | 1, 10, 60, 600 | |
| `WALK_M_PER_STEP` | 2.5 | |
| `COUNCIL_INTERVAL_DAYS` | 7 | |
| `NEWSPAPER_INTERVAL_DAYS` | 7 | |
| `NEWCOMER_INTERVAL_DAYS` | 45 | |
| `BEING_FADE_TICKS` | 8,640 | 1 sim year without worshippers |
| `SNAPSHOT_EVERY_TICKS` | 360 (15 sim days), plus genesis | No wall floor |
| `STATE_HASH_EVERY_TICKS` | 24 | Additional checkpoint; durable group always hashed |
| `HOUSE_WEDDING_DECOR_DAYS` | 7 | |
| `HOUSE_DEATH_RIBBON_DAYS` | 30 | |
| `MAX_DIALOGUE_LAG_TICKS` | 1 | |

## 18.10 Command durability and publication contract

- A validated world command first receives `202 queued`, **not** `applied`. Duplicate IDs with identical normalized payload return the same pending/durable record; a different payload returns `409 COMMAND_ID_REUSED`. A bounded in-memory pending-ID map prevents duplicate application before commit. Rejections have explicit receipts too.
- The command's terminal receipt, structured effects, cognition inputs, state rows, and group hash commit atomically. Only then send `applied`/`rejected` acknowledgement. An uncommitted pending receipt can disappear on crash; the client reconciles on new epoch and may retry with the same ID. This is an intentional loss-until-commit policy, not guaranteed recovery by replay.
- Observation frames may show hot uncommitted movement, labelled with `durableTick` and `committed:false`. After crash, a new epoch forces replacement with the last committed snapshot. Durable command acknowledgements never refer to speculative state.
- On a DB error or lost writer lease, stop mutation/pacing, stop accepting world commands, retain the last durable observation view, and alert. Do not continue modifying hot state under a misleading “read-only” label. Retry persistence only for an immutable, unapplied-to-storage group, with bounded retry; otherwise require operator restart/recovery.
- Recover by loading state rows and comparing their hash to the hash written **in the same transaction**. No comparison of current state against an older daily hash, no reverse replay, and no reconstruction of a lost group. Historical replay starts from a stored checkpoint and uses `(snapshotTick, targetTick]` inputs in phase/ordinal order.
