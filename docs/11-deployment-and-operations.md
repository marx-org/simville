# 11 — Deployment and Operations

## 11.1 Deployment profiles and budgeting

The simulation is **hardware-agnostic**: the backend is a Bun/TypeScript process, the frontend is static files, and every model is reached over HTTP (`jeff-http`, OpenAI-compatible, or none). Where those processes run is a deployment decision captured in a **profile** (`config/profiles/<name>.json`, selected with `PROFILE=<name>`). A profile overlays hardware-dependent values on the hardware-neutral `models.json`:

```jsonc
// config/profiles/mac-dev.json
{
  "name": "mac-dev",
  "dataDir": "/Users/me/thecity",                     //replace with user's writable directory
  "maxSpeed": 60,
  "db": { "backend": "sqlite", "url": "sqlite:///Users/me/thecity/thecity.db" },
  "modelsConfig": "config/models.mac-dev.json",           // rules + optional local OpenAI-compatible server
  "limitsOverride": { "local-ollama": { "maxConcurrency": 2 } },
  "endpointAllowlist": ["127.0.0.1:11434", "localhost:11434"]
}
```

| Profile | Where it runs | Models | Database | Typical use |
| --- | --- | --- | --- | --- |
| `mac-dev` (**current development target**) | Apple Silicon Mac, app services in local Docker Compose; LLM servers remote (or native Mac outside Compose) | `rules`/`templates` by default; remote allowlisted OpenAI-compatible/Jeff endpoints when reachable. Jeff cannot run in Docker on Mac (needs NVIDIA CUDA) | SQLite (dev); local Compose PostgreSQL for parity tests | Day-to-day development, tests, UI work, small-model experiments |
| `gpu-box` | User-owned NVIDIA workstation/DGX Spark | Jeff + vLLM | SQLite/private Postgres | Source-parity; no public cloud exposure in v1 |
| `k8s` (**possible future**) | Kubernetes cluster | Models as separate Deployments/Services (GPU node pool or external endpoints); backend calls them by service name | PostgreSQL (required) | Shared, long-running worlds |

The same code and the same `models.json` format run in all three; only the profile changes. Nothing in simulation, persistence, or API depends on the hardware.

### Local Docker Compose setup (`mac-dev` development target)

Day-to-day local development uses a single `docker-compose.yml` at the repo root with three services on one private Compose network:

| Service | Runtime / image | Ports | Role and mounts |
| --- | --- | --- | --- |
| `backend` | Bun + TypeScript (pinned Bun base image) | `127.0.0.1:8080:8080` | Single simulation writer; `/api/v1/health` healthcheck; binds `./data:/data/thecity` for SQLite DB, snapshots, backups and exports; reads profile/models config and `.env` |
| `frontend` | Static SPA built with Vite + React + TypeScript + Three.js, served by a lightweight Bun static server | `127.0.0.1:3000:3000` | Public `frontend-config.json` only (`apiBase=http://127.0.0.1:8080`, `wsUrl=ws://127.0.0.1:8080/api/v1/stream`); no secrets, no `hidden_laws.json` |
| `postgres` | Pinned PostgreSQL image | private Compose network only (no host port needed) | `DB_BACKEND=postgres` parity target for SQLite↔Postgres schema/DB parity and migration tests ([13 §13.1](13-testing-and-validation.md#131-test-pyramid)); runs as part of the default stack, data in a Compose volume, credentials from local `.env` |

- Default Compose run uses `DB_BACKEND=sqlite` in `./data` (already gitignored); the `postgres` service runs as part of the default stack and is consumed by parity runs only (`DB_BACKEND=postgres`), not by ordinary development.
- Inside containers the processes listen on `0.0.0.0` on the private Compose network, but ports are published only on `127.0.0.1` on the Mac host; Host/Origin allowlists and token checks still apply.
- **No LLM containers in the Mac Compose stack.** Docker Desktop on macOS has no Metal/GPU passthrough, so local LLM servers cannot use Apple Silicon acceleration inside containers. Model servers run **remotely** on an allowlisted private GPU host (or, if ever needed, natively on the Mac host outside Compose) and are reached over HTTP via `MODEL_ENDPOINT_ALLOWLIST`. With no model endpoint available, the backend runs rules/templates via the fallback ladder; development never depends on a local GPU.
- The Compose network is a plain bridge with **loopback-only publishing**; Docker does not publish host ports on `internal: true` networks (verified: containers healthy, host unreachable), so no-egress is enforced at the application level instead (A20): backend outbound is limited to the allowlisted remote model endpoints (`MODEL_ENDPOINT_ALLOWLIST`) and the DB. Frontend talks only to the backend.
- `docker-compose.yml`, `Dockerfile`s, and `.env.example` are **not created yet** — this section records the packaging decision for implementation. `.env` and `./data` stay ignored by git.

### Budgeting worksheet (any hardware)

1. Run `thecity bench --profile <name>`. It starts the backend with `rules` only and reports the **maximum sustainable speed** (ticks/s with 140 agents), DB commit latency, and WS fan-out cost, then runs `thecity model-check` ([07 §7.12](07-inference-layer.md#712-onboarding-any-model-the-conformance-check)) against every referenced model to report p50/p95 latency at concurrency 1/2/4/8.
2. Write `limits.maxConcurrency` per model and `maxSpeed` into the profile from the report. Speeds above what the models and CPU sustain simply show higher fallback share and a lower effective speed ([18 §18.2](18-time-calendar-and-scheduling.md#182-speed-model)).
3. If models share one memory pool (unified memory or one GPU), write a memory table: OS and other services, backend + DB, each model's weights, KV-cache/activation allowance. The sum must stay below the usable pool.
4. Pin image tags/digests and model revisions in the runbook (moving tags such as nightlies are not reproducible).

### Reference example: single GPU box (DGX Spark, from the source post)

Measured/documented facts that informed the example profile (check them again for your box):

- DGX Spark: 128 GB unified CPU+GPU pool, ≈ 119 GB reported usable; vLLM's default `--gpu-memory-utilization 0.9` claims ≈ 115 GB and can starve the rest of the system, so set it explicitly. The vLLM Spark guide treats Spark as a **small-batch, single-user** target and uses `--max-num-seqs 4`; decode for a 120B-A12B NVFP4 model measured ≈ 23 tok/s there. A 30B-A3B model (Nemotron 3 Nano) has fewer active parameters, so expect faster decode, but measure with `model-check`.
- The first request after vLLM starts can trigger JIT compilation (≈ 25 s in the guide's setup), so the backend sends a warm-up request per model at startup ([§11.3](#113-startup-order)).
- Automatic prefix caching is on by default in vLLM V1; no flag needed.
- Jeff-1.1-Qwen-4B needs ≈ 9 GB of weights plus activations (≥ 16 GB GPU recommended upstream); upstream measured 0.049 s per decision on an H200 and the source post saw ≈ 0.2 s with `--compile` on Spark.

Illustrative budget on such a box (all values to be replaced by your measurements): OS + backend + DB + other services ≈ 20–30 GB; Jeff ≈ 12 GB; Nemotron 3 Nano via vLLM at `--gpu-memory-utilization ≈ 0.30–0.40` (≈ 36–48 GB of the pool) with `--max-num-seqs 4`; the rest is headroom. **Do not run two vLLM language models at the same time unless their fractions plus the other items fit** (for example two models at 0.55 + 0.40 do not).

```
┌──────────────────────── single GPU box (local only) ───────────────────┐
│  Jeff (CUDA GPU)            :8013                                      │
│  vLLM language model        :8112                                      │
│  Backend (Bun + TS)         :8080                                      │
│  Frontend static server     :3000                                      │
│  SQLite or local PostgreSQL + backups /data/thecity/                   │
└────────────────────────────────────────────────────────────────────────┘
```

### Kubernetes profile (future)

- **Backend**: a `StatefulSet` or `Deployment` with `replicas: 1` and `strategy: Recreate`. There is exactly one simulation writer; the Postgres advisory lease ([08 §8.1](08-data-model.md#81-backend-selection)) is the safety net against accidental double-scheduling. No horizontal scaling of the simulation (read-only API replicas are a later option because all state is in Postgres).
- **Models**: separate `Deployment`s/`Service`s (`jeff`, `llm`), GPU node selectors/tolerations, readiness probes on their health endpoints; endpoints in `models.json` use service DNS names listed in `MODEL_ENDPOINT_ALLOWLIST`.
- **Database**: managed or in-cluster PostgreSQL (`DB_BACKEND=postgres`); SQLite is not used in multi-pod setups.
- **Config and secrets**: `models.json`, profile, and `hidden_laws.json` in a `ConfigMap`/mounted volume; `OPERATOR_TOKEN` and DB credentials in a `Secret`. `hidden_laws.json` must never be mounted into model pods.
- **Egress**: a `NetworkPolicy` that only allows backend → models/DB and ingress → backend/frontend; model pods have **no egress** (matches "nothing leaves the box"). Weights are pre-staged on a PVC or baked into images, never downloaded at runtime.
- **Ingress**: private/LAN hostname, TLS, explicit HTTP/WS Origin+Host allowlists, idle timeout≥60s, token on every route. Allow private DNS where service resolution needs it, not arbitrary egress/public exposure.
- **Observability**: scrape `/api/v1/metrics` with Prometheus; alert rules from [§11.4](#114-observability).
- **Updates** drain at full tick boundary, flush group, restart single writer. Crash may lose uncommitted inputs. Deployment `Recreate` and StatefulSet update strategies are different manifest choices, not interchangeable fields.

No outbound network calls from the simulation or model processes in any profile. Model weights, fonts, textures, and npm packages are vendored or installed from local cache/registry at build time.

## 11.2 Service definitions

### Backend (`backend/`)

```dotenv
# .env example, not bunfig.toml syntax
PORT=8080
HOST=127.0.0.1
WORLD_SEED=thecity-001
DEFAULT_SPEED=1                # 1, 10, 60, 600 (see doc 18); tick interval = 60000 / speed ms
# MAX_SPEED omitted: measured profile cap, Mac60/reference GPU up to600
DECISION_DEADLINE_MS=200
DIALOGUE_DEADLINE_MS=6000
ALLOWED_HOSTS=127.0.0.1,localhost
MODEL_ENDPOINT_ALLOWLIST=127.0.0.1:8013,127.0.0.1:8112,127.0.0.1:8113,127.0.0.1:8114,127.0.0.1:11434
FRONTEND_ORIGIN=http://127.0.0.1:3000
# MODELS_CONFIG omitted: profile.modelsConfig supplies correct registry
# THECITY_SLOT_* omitted: active profile supplies primaries (Mac rules/templates)
# DB_BACKEND/DATABASE_URL omitted: profile supplies native/local path
# gpu-box SQLite example: sqlite:///data/thecity/thecity.db; PG private allowlisted host
PROFILE=mac-dev                # mac-dev | gpu-box | k8s (doc 11 section 11.1)
# DATA_DIR omitted: profile.dataDir, native Mac path or /data/thecity in containers
OPERATOR_TOKEN=<local-secret>
RUN_LOCALE=en                   # immutable first-creation choice
SUPPORTED_RUN_LOCALES=en,pl
```

Container test support: the backend image copies `docs/`, `docker-compose.yml`, and `tsconfig.json` so Compose-run tests and typecheck can read acceptance/Compose contracts; long replay/experiment fixtures use explicit 30s timeouts.

### Frontend (`frontend/`)

Built with Vite + React + TypeScript + Three.js; public runtime `frontend-config.json` is served with static assets (no secrets):

```json
{
  "apiBase": "http://127.0.0.1:8080",
  "wsUrl": "ws://127.0.0.1:8080/api/v1/stream"
}
```

Run language comes from world/hello, not frontend environment. LAN profile replaces loopback URLs with approved private HTTPS/WSS hostname; otherwise a second laptop would incorrectly contact itself. Match backend Origin allowlist to the actual frontend origin.

Camera presets, need colors, and layout tokens are compile-time constants; all user-visible strings come from the i18n catalog ([15-internationalization.md](15-internationalization.md)).

## 11.3 Startup order

1. Start only the models referenced by active slots in `config/models.json` (e.g. remote Jeff on :8013 or a remote vLLM model on :8112, or none for rules-only); wait for health probes. In `mac-dev` Compose the model processes are outside Compose (remote hosts; never Docker containers on macOS); in Kubernetes this is handled by readiness probes.
2. Validate profile/registry → acquire lifetime writer lease → load/create complete core checkpoint → verify same-transaction hash and engine/data compatibility → open HTTP/WS and scheduler. Empty DB needs creation parameters; existing language mismatch fails clearly. No backwards replay against an older hash.

Empty DB with explicit WORLD_SEED+RUN_LOCALE creates genesis before ticking; otherwise serve health.status=needs_world and creation API without scheduler until POST /world succeeds. Resolve DB/config paths under profile dataDir; environment paths validated. Effective cap=min(profile measured maxSpeed, optional operator MAX_SPEED cap); generic defaults cannot bypass profile.
3. Browser negotiates WS auth/subscription first, buffers frames, fetches `/world`, joins by global epoch/streamSeq.
4. **Warm-up**: model stays `warming`/unadmitted until a bounded background transport warm-up finishes (max60s, one/model); scheduler uses fallbacks meanwhile. Tiny request exercises adapter/tokenizer, not full dialogue schema/steady-state latency. Real conformance then validates the slot. This avoids a startup race with first villager requests/JIT.
5. If models are not yet up, backend still starts and runs in fallback mode; models hot-join without restart (the warm-up runs when they appear).

## 11.4 Observability

Exposed at `GET /api/v1/metrics` (Prometheus text; the JSON summary is `GET /api/v1/sim/metrics`) and shown in `Übersicht`:

| Metric | Type | Alert threshold |
| --- | --- | --- |
| `thecity_tick_duration_ms` | histogram | Active rules/inference-wait/steps/commit time, **excluding pacing sleep/pause**; p95>50% interval. Wall tick duration separate |
| `thecity_effective_speed` | gauge | < 90% of requested speed for 5 wall min |
| `thecity_prose_rejected_total{slot}` | counter | spike > 10% of generations |
| `thecity_tick_total` | counter | no completed tick for `max(30s,2*tickInterval+decisionBudget)` unpaused; normal1× tick is60s |
| `thecity_fallback_ratio` | gauge | Break down intentional rules/admission/timeout/schema; only unexpected model failures>.6 for2h at≤10× alert |
| `thecity_jeff_latency_ms` | histogram | p95 > 200 ms |
| `thecity_dialogue_latency_ms` | histogram | p95 > 6 s |
| `thecity_inference_queue_depth` | gauge | sustained > 64 |
| `thecity_population` | gauge | adults < `MIN_ADULTS` (70) |
| `thecity_false_belief_prevalence` | gauge | informational (e.g., 98/130 waves) |
| `thecity_altar_glow` | gauge | informational |
| `thecity_knowledge_extinction_total` | counter | informational |
| `thecity_locale_missing_key_total` | counter | > 0 (i18n gap) |

Structured logs: one JSON line per tick summary (`tick`, `phaseTimings`, `eventsCount`, `fallbacks`, `locale`), plus structured prompt/response records in `inference_log`.

## 11.5 Backup and recovery

- **Durable state** is complete core checkpoint plus same-transaction hash/projections. Genesis/every360 ticks are replay snapshots, no wall floor. Backups are disaster recovery; uncommitted≤6h including partial hour are intentionally lossy.
- File-level backups: hourly (wall) with 72 hourly + 30 daily retained locally; encrypted external drive; no cloud upload.
- **SQLite**: `VACUUM INTO 'backups/thecity-<ts>.db'` executed on the **read-only reader connection** (verified: it produces a consistent committed snapshot while the writer has an open transaction, and it works through `Bun.SQL`). Alternative: a WAL-safe copy of `.db` + `-wal`. Restore: stop backend → place the chosen file → start backend → it loads the latest committed tick and verifies `state_hash` → clients reconcile via `snapshot_required` / new `epoch`.
- **PostgreSQL**: `pg_dump -Fc thecity` on the same schedule plus WAL archiving if point-in-time recovery is wanted. Restore: stop backend → `pg_restore` → start backend → verify.
- **Retention**: command/cognition/conversation/chronicle facts retained for world life with bounded paging/optional compressed cold segments. Snapshots older than30 sim years may thin to one/year, retaining genesis/all replay inputs. Inference logs keep≥1 season then prune after export. Measure bytes/event/conversation/tick and forecast annual storage; full prompts at600× are not assumed affordable. Cold exports are atomic/checksummed/local, never silent deletion.
- **Disk guard**: reads-only mode at 95% disk ([13](13-testing-and-validation.md)).
- Switching backends without re-simulating: `thecity db import` ([08 §8.5](08-data-model.md#85-migration-between-backends)).

Operations tools: `backend/src/ops/discord.ts`, `backend/src/ops/reports.ts`, `backend/src/ops/tools-guard.ts`; trace tests: `backend/test/operations-core.test.ts`. Local tools must resolve through `assertToolCopyRoot`/`assertInsideCopyRoot` and never operate on `/data/thecity` or `./data`.

## 11.6 Failure runbook

| Symptom | Likely cause | Action |
| --- | --- | --- |
| Speeds above 10× produce mostly template dialogue | Effective dialogue deadline shrinks with speed ([18 §18.4](18-time-calendar-and-scheduling.md#184-deadlines-and-asynchronous-results)) | Expected; reduce speed or deploy the distilled dialogue model |
| HUD shows `600× (eff. 300×)` | Tick compute + commit exceeds the 100 ms interval | Check `tick_duration_ms` per phase, DB commit latency, WS fan-out; lower speed |
| All decisions use rule fallback | Rules profile, cohort admission, or model failure | Check slot/admission/error metrics first; Mac rules is expected. Only GPU profiles restart Jeff |
| Population collapses | Food/import/payment/wood failure | Inspect provisioner contracts and pooled stores. Festival consumes food, not relief; grain_relief is v1.1 and grain still needs cooking |
| Everyone holds same false belief | High gossip + inertia | Not a bug (post reports 98 believers); inspect hypothesis test log |
| Tick loop stalls | DB disk full or a decision call exceeding its effective deadline | Check disk, verify deadlines enforced, restart backend (recovers from the latest committed tick) |
| UI shows stale positions | WS lag / dropped frames | Client auto-requests full snapshot; check browser console for `snapshot_required` |
| Missing translations in Polish/English | Catalog gap | `thecity_locale_missing_key_total` + i18n lint in CI |

## 11.7 Build-time assets (FLUX textures)

The post mentions textures generated with FLUX on the same machine. Treat texture generation as an **offline build step**: generate tileable wood, roof, field, stone, and parchment textures once, commit them into `frontend/public/textures/` (or `/data/thecity/textures/`), and have the runtime load only static files. This avoids runtime GPU contention with Jeff/Nemotron. **License:** the FLUX.1 [dev] model is released under a non-commercial license, while its license text allows generated *outputs* to be used for personal, scientific and commercial purposes (verify the current text before relying on it); if the project ever goes commercial, record the texture provenance or regenerate with a differently licensed model.

## 11.8 Release and failure gates

Pin Bun/Three.js/server images/model revisions/tokenizer/rule and law data/templates/asset hashes in a release manifest; snapshots record its digest. Real-hardware model, economy, storage and rendering benchmarks remain **pre-release measurements**, not results already obtained from this design.

At95% disk or DB/lease failure stop mutations, expose last durable view, reject commands503 and show storage-paused status. Backups use a consistent DB snapshot/supported backup operation, never independently copied live db+changing WAL files. Test restores on both dialects before release. Imports reset identity sequences and preserve constraints/indexes/checkpoint/projection tables. Network cognition starts only after lease/hash checks.
