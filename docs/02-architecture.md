# 02 — System Architecture

## 2.1 Top-level topology

Exactly two application services; model/DB infrastructure may be local or on explicitly allowlisted private hosts:

```mermaid
flowchart LR
  subgraph Browser["Frontend service (static + SPA)"]
    UI["Three.js / WebGL2 renderer"]
    HUD["HUD, inspector, newspaper, God mode"]
    WSClient["WebSocket client + snapshot cache"]
  end

  subgraph Backend["Backend service (Bun + TypeScript)"]
    API["HTTP API / WebSocket hub"]
    Sim["Simulation core (tick loop, step loop, rules)"]
    Cog["Cognition & agent state"]
    Know["Knowledge, culture & faith"]
    World["World systems (economy, housing, council)"]
    Infer["Inference gateway + queue + fallbacks"]
    Store[("SQLite WAL or PostgreSQL: state tables, events, snapshots")]
  end

  subgraph LocalModels["Model servers (remote allowlisted HTTP hosts: GPU box or k8s service; never in Mac Compose)"]
    Jeff["Jeff decision model (compiled, ~100-200 ms)"]
    Nem["Nemotron 30B MoE NVFP4 on vLLM (~6 s / dialogue)"]
  end

  UI <--> HUD
  HUD <--> WSClient
  WSClient <-->|"WS: snapshot + delta frames"| API
  HUD -->|"REST: God mode, queries"| API
  API --> Sim
  API --> Store
  Sim --> Cog
  Sim --> Know
  Sim --> World
  Cog --> Infer
  Know --> Infer
  Infer --> Jeff
  Infer --> Nem
  Sim <--> Store
```

**Service boundary rule:** the frontend owns no simulation logic. It renders the authoritative state stream from the backend and sends intent commands (God-mode actions, camera focus queries) over REST/WebSocket. The backend is the single source of truth.

## 2.2 Backend internal layering

```
┌─────────────────────────────────────────────────────────────┐
│ Transport layer: HTTP routes, WS hub, auth, backpressure     │
├─────────────────────────────────────────────────────────────┤
│ Application layer: command handlers, query handlers          │
├─────────────────────────────────────────────────────────────┤
│ Simulation layer: Scheduler → Tick/StepExecutor → WorldSystems│
│   needs | economy | housing | lifecycle | council | hazards  │
│   knowledge | faith | special strangers                     │
├─────────────────────────────────────────────────────────────┤
│ Cognition layer: AgentMind, DecisionRequestBuilder,           │
│   ProbabilitySampler, Conscience, Emotion, BeliefInertia      │
├─────────────────────────────────────────────────────────────┤
│ Inference gateway: queues, deadlines, provider adapters,      │
│   cache, fallback ladder, prompt/response logging             │
├─────────────────────────────────────────────────────────────┤
│ Persistence: repositories, append-only event log, snapshots  │
└─────────────────────────────────────────────────────────────┘
```

## 2.3 Execution model

Time constants, speed definitions, and the exact phase list are canonical in [18-time-calendar-and-scheduling.md](18-time-calendar-and-scheduling.md). Summary:

### Two coupled clocks

| Clock | Driven by | Role |
| --- | --- | --- |
| Simulation clock | Scheduler | Deterministic world time. **1 step = 1 sim minute; 1 tick = 60 steps = 1 sim hour; 1 day = 24 ticks; season = 90 days; year = 360 days.** 1× = 1 sim minute per wall second; speeds 10×/60×/600× scale that |
| Inference clock | Model servers (real time) | Bounds how many cognitive operations can finish per wall second |

The scheduler **does not wait** for slow inference beyond an *effective deadline* = `min(slot deadline, tickFraction × tickInterval)`. Decisions block the tick only up to that deadline; dialogue/whisper results arrive asynchronously and are applied at the next tick boundary if still fresh (≤ 1 tick); narrative documents are published whenever ready and coalesced. Expired requests resolve via the fallback ladder; late results are logged as `LateCognition` and never rewrite committed state. Every applied result (model or fallback) is stored in `cognition_results` so replay is exact.

### Step loop and tick loop

- **Tick loop** — phases 0–11 prepare rules; 60 movement steps follow; **then** seal frame and commit group. Phase 11 is prepare, never a pre-movement durable commit.
- **Step loop (60× per tick)** — authoritative **movement** along precomputed paths and conversation playback. No cognition, no hashed RNG.

At 600× the tick interval is 100 ms, so the complete rule pass, 60 movement steps, grouped commit and WS sampling must fit that budget; otherwise effective speed degrades and is shown in the HUD.

## 2.4 Key architectural decisions

| # | Decision | Rationale |
| --- | --- | --- |
| A1 | Two app services (frontend + backend); model servers are external HTTP infrastructure, not app services | Matches source stack; keeps ownership simple. Models may be remote (Mac Compose) or co-located on a GPU box/k8s; never part of the Mac Compose stack |
| A2 | Rules own all material state; LLM outputs only intents and prose | Prevents hallucinated food/coin; creates genuine scarcity and consequence |
| A3 | Decision model separate from language model | 100–200 ms vs ~6 s; ~30–60× cheaper per cognitive act; enables 130 agents |
| A4 | Probability output + simulator-side dice roll | Keeps randomness and legality in deterministic code; makes replay possible |
| A5 | Numeric temperament executed in code, not only in prompts | Post explicitly notes shared-model agents otherwise collapse into one person |
| A6 | Deadline-bounded inference with one total chain budget and fallback; effective deadline shrinks with speed | Guarantees liveness at high sim speed and during GPU contention; fallback share rises with speed by design |
| A7 | Complete durable core checkpoint + transactional query projections + logs/snapshots | Recovery verifies a same-transaction hash; replay uses retained inputs. Uncommitted inputs may be lost, not reconstructable |
| A8 | WebSocket delta frames from authoritative backend | 130 agents × continuous positions would overwhelm REST polling; delta frames keep client cheap |
| A9 | Configurable persistence: SQLite WAL (default) or PostgreSQL, behind `PersistenceAdapter`; Bun's built-in `Bun.SQL` (no ORM), separate writer/reader connections, per-dialect migrations with a CI schema-parity test | Single-writer transactional guarantees in both; SQLite for simplest local box, Postgres for remote readers / larger logs / HA tooling |
| A10 | Local-only by default; no telemetry egress | Source requirement "nothing leaves the box" |
| A11 | Canonical structured state; immutable creation-time EN/PL run language | No language switcher; prose is display-only and never decision context ([15](15-internationalization.md)) |
| A12 | Capability slots + declarative model registry; no model IDs in code | Any local model (Jeff, Nemotron, Gemma, distilled, or pure rules) can fill any compatible slot; supports A/B shadow mode and hot reload ([07-inference-layer.md](07-inference-layer.md)) |
| A13 | Dialect-neutral canonical schema (parity-tested); `state_hash` computed from canonical-JSON **core** `WorldState` (prose excluded), never from DB rows | Guarantees identical replay and easy SQLite ↔ PostgreSQL migration ([08-data-model.md](08-data-model.md)) |
| A14 | Authoritative movement = path following on precomputed clearance paths in a separate step loop; separation/sliding is client-cosmetic | Cheap at 600×, no tunneling, positions persistable ([18 §18.6](18-time-calendar-and-scheduling.md#186-movement-authoritative-cheap)) |
| A15 | Decision options come from a situation catalog; `RulePrior` is always blended into model results | Defined behavior in rules-only mode and a permanent temperament signal ([19](19-action-catalog-and-rule-policy.md)) |
| A16 | Hypotheses/ground truth computed from a closed fact vocabulary and a law DSL | Discovery without per-claim authoring and without LLM-invented truth ([21](21-hidden-laws-and-hypothesis-engine.md)) |
| A17 | Hardware-agnostic: every model is an HTTP client target; hardware-dependent limits live in deployment profiles; `thecity bench` and `model-check` measure a given machine | Same code runs on a Mac (rules/small local models), a GPU box, or Kubernetes ([11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)) |
| A18 | Local development packaging is Docker Compose: `backend`, `frontend`, and `postgres` (for parity tests); **no LLM containers on macOS** — models run remotely over allowlisted HTTP | Docker Desktop on Mac has no Metal/GPU passthrough, so local LLM containers cannot be accelerated; Compose keeps app/persistence reproducible while rules/templates cover offline development ([11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)) |
| A19 | Villager characters use the Quaternius **Universal Base Characters** pack (CC0, humanoid rig, ~13k tris, ships no baked clips); animation is code-driven — Universal Animation Library clips via `THREE.AnimationMixer`, procedural bone rotation, or mixer + per-bone hybrid; skeletal rigs only on the near/selected LOD tier | CC0 + retargetable rig + companion 120+ clip library (same universal rig) gives lively villagers with no artist-authored animation; instanced crowd path and draw-call budget preserved ([17 §17.3](17-graphics-design.md#villager-rigs-and-animation-quaternius-universal-base-characters)) |
| A20 | The Compose stack uses a plain bridge network with loopback-only (`127.0.0.1`) port publishing; no-egress is enforced at the application level (`MODEL_ENDPOINT_ALLOWLIST`, DB-only), not via Docker `internal: true` | Docker skips host port publishing entirely on `internal: true` networks — containers stayed healthy while the browser could never reach the stack; loopback-only publishing plus the app-level allowlist keeps the stack usable and host-isolated ([11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)) |
| A21 | The local stack serves `OPERATOR_TOKEN` to the SPA shell meta **per request** (serve-static in prod, vite `transformIndexHtml` in dev); the built JS bundle never contains it; without the env var the UI stays read-only | Operator controls (10 §10.1) must work in the browser on a loopback-only local stack; per-request injection keeps the secret out of git and the bundle while bounding exposure to loopback publishing (12 §12.4, 09 §9.2) |
| A22 | Live-loop villager movement follows cached A* clearance-grid routes from `sim/movement.ts` (workplace during hours 6–18, home otherwise), capped at 6 m/tick; jitter applies only when the resulting point still passes `validatePosition` | Prevents walking through river or solid footprints while keeping deterministic, replay-safe motion and unchanged WS delta protocol (18 §18.6, #45, #50) |
| A23 | The production frontend renders the prototype's kit-of-parts village (instanced buildings/crowd/atmosphere, DOM landmark labels) fed exclusively through a shared-layout adapter; the live server narrates chronicle facts (season/year turns, deaths, arrivals) as pure diffs over WS snapshots; the static server sends `Cache-Control: no-cache` for HTML and `immutable` for hashed `/assets/` | Side-by-side prototype comparison showed production rendered reduced primitives while the prototype carries the promised visual language (#47); the adapter keeps the shared layout the single source of truth, the diff narrator keeps simulation truth in the runner, and the cache policy ends stale-tab "no changes" reports (17 §17.1–17.5, 10 §10.1–10.4) |
| A24 | The agents channel publishes tick-interpolated positions at drain cadence (10 Hz, `tickFrac` on the delta frame) while simulation truth stays per-tick; the client motion tracker eases its rendered anchor toward the newest sample (τ=180 ms) instead of hard-rebasing, and the sim clock snaps its anchor to server truth on first sync / gaps >2 ticks | Per-tick truth is a staircase: clients dead-reckoning between sparse samples get yanked back at every arrival (owner-reported stutter at 1×/10×); a deterministic publish-time lerp plus eased anchor removes the collapses without touching snapshots, replays or the speed model (17 §17.2, 18 §18.2, #48) |
| A25 | The pacing base is re-based to **6000 ms per sim tick at 1×** (`BASE_TICK_MS` in `sim/scheduler.ts`; client `SimClock` uses the same base): 1× = 6 s per sim-hour ⇒ villagers walk ~1 m/s and a sim day takes 2.4 min, matching the visual prototype's feel; 10× = 0.6 s/tick, 60× = 0.1 s, 600× = 0.01 s; snap ≥60× unchanged | Owner decision (#49): 1× must not be the old recording-based slow drift (60 s/tick ⇒ ≤0.1 m/s); prototype parity at walking pace and day length. 18 §18.2 table + rationale amended in the same change |
| A26 | Final state includes TheCity backend modules and non-character 3D graphics in Simville; villager characters remain a separate UBC approach tracked in #41 | Final architecture preserves authoritative rules + two-service boundary; character rigs are not merged into the graphics port ([22-final-state.md](22-final-state.md)) |
| A27 | TheCity protocol is adapted directly in the backend; tile coordinates are converted affinely to Simville `Point2` metres at the API boundary, with heading radians from `atan2(z,x)`; no separate frontend adapter layer | Preserves the two-service authoritative boundary and avoids a complex translation layer; villager character rigs remain excluded under #41 ([09 §9.11](09-api-contract.md#911-thecity-protocol-adaptation-contract), [22-final-state.md](22-final-state.md)) |
| A28 | Housing core derives capacity/tier from `House.level` and household wealth; repair/repaint/extension consume stock/coin with adult/contractor/geometry preconditions | Keeps housing authoritative and replay-safe; no independent mutable copies ([06 §6.2](06-world-systems.md#62-houses-and-visual-state), [03 §3.7](03-backend-simulation-core.md#37-scarcity-and-legality-enforcement)) |
| A29 | Economy core maps production recipes and fields onto existing `ResourceId`/`ItemKind`/`FieldPlot` catalogs; knowledge tree uses discovery prerequisites and known mods; transport/land/development remain backend-authoritative | Preserves conservation and rules-only fallback; no model-created resources ([20 §20.2/20.10](20-economy-and-labor.md), [21 §21.3](21-hidden-laws-and-hypothesis-engine.md#213-hidden-law-dsl-and-ground-truth), [06 §6.1](06-world-systems.md#61-production-chain)) |
| A30 | Society core keeps lifecycle/council/hazards/higher-being authoritative and adds guild caps/murder limits/spell rules plus money upkeep/festival funding | Preserves deterministic rule outcomes and fallback; no model-created deaths/resources ([04 §4.9](04-agent-model.md#49-relationships), [05 §5.4](05-knowledge-and-culture.md#54-faith-and-the-higher-being), [06](06-world-systems.md)) |
| A31 | AI layer keeps simulation non-blocking with effective deadlines, rules/templates fallback, and local JSONL capture capped at 1 GB; distillation uses capability slots only | Preserves liveness and replay-safe fallback; no model output mutates core state ([07](07-inference-layer.md), [18 §18.4](18-time-calendar-and-scheduling.md#184-deadlines-and-asynchronous-results)) |
| A32 | Persistence/backups remain atomic; publications include weekly/monthly/yearly reports; Discord daily digest is bounded; local tools refuse live data roots and path escapes | Preserves data safety and copy-only tool operation ([08](08-data-model.md), [11 §11.5](11-deployment-and-operations.md#115-backup-and-recovery), [05 §5.5](05-knowledge-and-culture.md#55-chronicle-and-weekly-newspaper)) |
| A33 | React UI adds ranked diacritic-insensitive search and operator controls using Bearer/WS auth frames only; Compose frontend image carries the test/build toolchain | Preserves API auth boundary and no-URL-token rule; keeps frontend tests runnable in Compose ([09 §9.1](09-api-contract.md#91-authentication-and-exposure), [10 §10.1](10-frontend-design.md#101-screen-anatomy-main-village-view)) |
| A34 | Non-character 3D diorama uses quality-tier effect/particle budgets, priority-capped bubble overlay, seasonal sky/water lighting and a character-asset exclusion guard | Preserves WebGL2 30 fps budget and #41 separation; named baseline M1/16GB/1080p/DPR1/low recorded in `frontend/src/scene/instrumentation.ts` ([17 §17.7/17.11](17-graphics-design.md#1711-final-non-character-graphics-state)) |
| A35 | Production 3D scene reuses TheCity procedural building factories via metre↔tile adapter (`TILE_M=2`), hiding primitive house boxes while keeping instanced props | Delivers TheCity building detail without copying character rigs; first headless-Chromium measure 121 fps / 320 draw calls, so the ≤150 draw-call target remains a follow-up optimisation ([17 §17.11](17-graphics-design.md#1711-final-non-character-graphics-state)) |
| A36 | Diorama ground is a deterministic heightfield (flat core, carved river, outer hills, vertex colours) with a gradient sky dome; villagers get facing satchels/lean, and canvas clicks raycast-pick agents/buildings with camera follow | Replaces flat-plane/primitive look without simulation changes; trace tests `frontend/test/diorama-terrain.test.ts` ([17 §17.11](17-graphics-design.md#1711-final-non-character-graphics-state)) |

## 2.5 Data flow: one decision

```mermaid
sequenceDiagram
  participant S as TickExecutor
  participant M as AgentMind
  participant G as InferenceGateway
  participant J as Jeff (compiled)
  participant W as WorldRules
  S->>M: build decision context (profile, mood, needs, question)
  M->>G: DecisionRequest(agentId, situation, options, effectiveDeadline)
  G->>J: one forward pass (compiled)
  J-->>G: probability vector [0.42, 0.31, 0.27]
  G-->>M: probabilities (or FallbackResult on timeout)
  M->>M: apply conscience / temperament / belief modifiers
  M->>W: sampled legal action
  W-->>S: committed state delta + event
```

## 2.6 Capacity and latency budget (130–140 agents)

| Resource | Budget | Notes |
| --- | --- | --- |
| Decision calls per sim day | ~600 illustrative, not a hard cap | Include survival, work, trades and civic resolutions in measurements; household feeding/contracts avoid an inference call per ration |
| Decision p95 latency | ≤ 200 ms admitted service time | Hour-boundary cohorts may exceed concurrency12: queue time is in the **single 200ms cohort budget**, so Little's-law averages do not promise low fallback |
| Conversations per sim day | ~400 (≈ 1,000/wall hour at 1×) | One `dialogue` request = one whole 3–6 turn conversation, ~6 s |
| Tick wall interval | `60 000 / speed` ms: 60 s @1×, 6 s @10×, 1 s @60×, 100 ms @600× | Rule pass + 60 steps + commit + WS must fit; otherwise effective speed degrades |
| DB commit | Per tick; up to 6 ticks grouped when interval < 250 ms | See [18 §18.7](18-time-calendar-and-scheduling.md#187-persistence-and-broadcast-cadence) |
| WS delta frame | ≤ 10 Hz, ≤ 16 KB typical | Positions + changed scalars; full snapshot on connect |
| Client render budget | ≤ 33 ms/frame | Instanced meshes for villagers, LOD for houses |

Load table by speed: [18 §18.8](18-time-calendar-and-scheduling.md#188-load-sanity-check-130140-agents).

## 2.7 Failure isolation

| Failure | Behavior |
| --- | --- |
| Jeff process down | All decisions use deterministic rule priorities; village continues, degraded realism; alert emitted |
| Nemotron vLLM down | Same-language templates; noop suppresses display only, explicit oracleEnabled rule controls actual silence |
| Model-server contention (shared GPU/unified memory, other workloads) | Queue deadlines trigger graceful fallback; per-profile concurrency caps |
| Backend crash | Load same-transaction core checkpoint/hash, new epoch, discard network jobs/uncommitted input group; ≤6h lost including partial hour, **not recoverable** without those inputs |
| Frontend disconnect | Simulation continues; on reconnect client receives fresh snapshot and resumes deltas |
| Database unavailable / disk full (SQLite or PostgreSQL) | Simulation enters read-only observation mode; no silent state loss |
