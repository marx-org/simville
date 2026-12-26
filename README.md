# TheCity (Simville)

Local-only medieval village simulation. Bun + TypeScript backend, React/Three.js frontend. No cloud, no telemetry, no CDN. Design docs in [`docs/`](docs/README.md) are the canonical rules.

## Requirements

- [Bun](https://bun.sh) ≥ 1.4 (backend, tests, frontend tooling)
- Docker (optional — Compose stack)

## Run — Docker Compose (recommended)

```bash
cp .env.example .env
# edit .env: set OPERATOR_TOKEN (required) and POSTGRES_PASSWORD
docker compose up --build
# backend  http://127.0.0.1:8080  (loopback-only publishing)
# frontend http://127.0.0.1:3000  ← open this
```

Postgres (parity target for SQLite↔Postgres schema/DB tests, 13 §13.1) is part of the default stack; the backend still runs on SQLite unless `DB_BACKEND=postgres` is set explicitly.

## Run — local dev (no Docker)

```bash
bun install

# 1. Backend: live server (simulation loop + REST API + WS stream)
OPERATOR_TOKEN=dev-token bun backend/src/main.ts
#    → http://127.0.0.1:8080  (health: /api/v1/health)

# 2. Frontend: separate terminal
bun run frontend:dev
#    → http://127.0.0.1:3000  (vite proxies /api HTTP+WS to :8080)
```

Open **http://127.0.0.1:3000** — top bar shows live tick / speed / population; villagers and places stream over WS.

## Configuration

Both paths read `.env` (Bun loads it automatically; Compose interpolates it). Copy `.env.example` and fill in `OPERATOR_TOKEN` (required — backend exits without it) and `POSTGRES_PASSWORD` (compose parse-time requirement).

Key vars: `PORT` (8080), `HOST`, `WORLD_SEED` (`thecity-001|002|003` only), `RUN_LOCALE` (`en|pl`, immutable per run), `DEFAULT_SPEED` (`1|10|60|600`; 1× = 1 tick per wall minute), `FRONTEND_ORIGIN` (CORS allowlist), `MODEL_ENDPOINT_ALLOWLIST` (remote model endpoints only), `PROFILE` (`mac-dev|gpu-box|k8s`).

## Tests & checks

```bash
bun test                 # full suite (592 tests)
bun run typecheck        # tsc --noEmit
bun run lint:catalog     # content catalog consistency
bun run secrets:scan     # no hidden-law material in prompt builders
bun run frontend:build   # production SPA build
```

## Headless sim & ops scripts

```bash
bun backend/scripts/calibration-sweep.ts   # 3 seeds × 10 sim years, invariant report
bun backend/scripts/bench.ts               # tick throughput benchmark
bun backend/scripts/replay.ts <sqlite://path|postgres://url> [fromTick] [toTick]
bun backend/scripts/model-check.ts <model-id> --slot <slot>   # 07 §7.12 conformance
```

## Operator commands (API)

Writes need the operator token; reads are public:

```bash
curl -H "Authorization: Bearer dev-token" -H "Content-Type: application/json" \
  -X POST http://127.0.0.1:8080/api/v1/world/commands \
  -d '{"commandId":"cmd-1","action":"fine","params":{"targetId":"a001","amountPfennig":10}}'
# → 202 queued (commands apply at a tick boundary, never immediately)
```

Speed/pause: `POST /api/v1/sim/speed` `{"commandId":"…","speed":600}`, `POST /api/v1/sim/pause` `{"commandId":"…","paused":true}`.

Known limitation by design: the frontend bundle never carries the operator token (no secrets client-side, A21). The **local** compose/vite stack injects it per request into the served shell meta when `OPERATOR_TOKEN` is set, so speed/pause/god controls work in the browser on loopback; non-local deployments keep the CLI/curl token flow and a read-only UI.

## Docs map

[`docs/README.md`](docs/README.md) — full document map. Canonical rules: [18 time/scheduling](docs/18-time-calendar-and-scheduling.md), [19 actions](docs/19-action-catalog-and-rule-policy.md), [20 economy](docs/20-economy-and-labor.md), [21 hidden laws](docs/21-hidden-laws-and-hypothesis-engine.md), [15 i18n](docs/15-internationalization.md). Graphics: [17](docs/17-graphics-design.md). Deployment: [11](docs/11-deployment-and-operations.md).

Graphics prototype (instanced crowd, colliders, UBC character demo): [`prototype/README.md`](prototype/README.md) — `cd prototype && npm install && npm run dev`.
