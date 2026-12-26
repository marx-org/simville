# v1 Acceptance Proof — Requirement Trace and Measurement Records

13 §13.7 complete requirement traceability, 13 §13.4 acceptance criteria,
20 §20.9 calibration targets. Status legend:

- **verified** — covered by green tests in `bun test` (fixture family named).
- **measured** — recorded by `bun backend/scripts/calibration-sweep.ts` /
  `bun backend/scripts/bench.ts`; report JSON under `reports/`.
- **pending-hardware** — requires the named reference profile (GPU box,
  Jeff/Nemotron endpoints); the harness exists, the numbers are pre-release
  measurements per 11 §11.8 and are never claimed already obtained.

Calibration defaults are starting points, not pre-passed claims (14 §14.7);
any tuning change is versioned here and in the release manifest (11 §11.8).

## Mandatory FR/NFR trace (each ID exactly once)

| ID | Owner | Families | Status | Evidence |
| --- | --- | --- | --- | --- |
| FR-A1 | 18 clock/budget | T-CLOCK | verified | backend/test/scheduler.test.ts |
| FR-A2 | 18 clock/budget | T-PERF/T-SOAK | measured | frontend/test/graphics.test.ts, backend/scripts/bench.ts |
| FR-A3 | 03/19 needs | T-ACTION/T-LIFE | verified | backend/test/needs-movement.test.ts, actions.test.ts |
| FR-A4 | 06/20 recipes/tools | T-LEDGER/T-ACTION | verified | backend/test/ledger.test.ts |
| FR-A5 | 06/19 hazards/civic | T-HAZARD/T-CIVIC | verified | backend/test/hazards.test.ts, civic.test.ts |
| FR-A6 | 06/04 lifecycle | T-LIFE | verified | backend/test/lifecycle.test.ts |
| FR-A7 | 06/17 homes | T-LIFE/T-UI | verified | lifecycle.test.ts (house visuals), frontend/test/panels.test.ts |
| FR-A8 | 06 festival | T-CIVIC/T-GOD/T-UI | verified | civic.test.ts, god-mode.test.ts |
| FR-A9 | 17/18 paths/occupancy | T-ACTION/T-UI | verified | needs-movement.test.ts, frontend/test/panels.test.ts |
| FR-A10 | 20 economy/labor | T-LEDGER/T-SOAK | measured | ledger.test.ts, backend/scripts/calibration-sweep.ts (economy telemetry: see records below) |
| FR-A11 | 19 catalog/prior | T-CONTRACT/T-ACTION | verified | backend/test/actions.test.ts, contracts validators |
| FR-B1 | 04 numeric mind | T-GENESIS/T-LIFE | verified | backend/test/mind.test.ts, lifecycle.test.ts |
| FR-B2 | 07/18 probability/budget | T-MODEL/T-PERF | pending-hardware | gateway.test.ts (verified); GPU profile numbers via bench.ts |
| FR-B3 | 04 numeric mind | T-GENESIS/T-LIFE | verified | shared genesis tests, mind.test.ts |
| FR-B4 | 07 schemas/guard | T-PROSE/T-FAITH | verified | backend/test/prose.test.ts, faith.test.ts |
| FR-B5 | 07/18 fallback | T-MODEL/T-CLOCK | verified | gateway.test.ts, soak.test.ts (outage ladder) |
| FR-B6 | 07 registry | T-MODEL/T-SECURITY | verified | model-registry.test.ts, gateway.test.ts |
| FR-C1 | 21 laws/noticing | T-KNOWLEDGE/T-GENESIS | verified | backend/test/hidden-laws.test.ts |
| FR-C2 | 21 laws/noticing | T-KNOWLEDGE/T-GENESIS | verified | hidden-laws.test.ts, genesis fixtures |
| FR-C3 | 21 transmission/trials | T-KNOWLEDGE/T-PROSE | verified | trials.test.ts, prose.test.ts |
| FR-C4 | 05/21 extinction | T-KNOWLEDGE/T-LIFE | verified | trials.test.ts (extinction/rediscovery), lifecycle.test.ts |
| FR-C5 | 05 institutions/priest | T-FAITH | verified | faith.test.ts |
| FR-C6 | 05 being | T-FAITH | verified | faith.test.ts, god-mode.test.ts |
| FR-C7 | 21 all source-story claims | T-KNOWLEDGE | verified | trials.test.ts (9 hooks), visitors.test.ts |
| FR-D1 | 10/17 rendering | T-UI/T-PERF | verified | frontend/test/panels.test.ts, graphics.test.ts |
| FR-D2 | 08/10 portfolio | T-UI/T-DB | verified | panels.test.ts, persistence.test.ts |
| FR-D3 | 05/09 publications/reports | T-PROSE/T-UI | verified | publications.test.ts, panels.test.ts |
| FR-D4 | 06/09 God catalog | T-GOD | verified | god-mode.test.ts (28 actions) |
| FR-D5 | 09 sync | T-STREAM | verified | backend/test/ws-hub.test.ts |
| FR-D6 | 08/10 portfolio | T-UI/T-DB | verified | panels.test.ts, persistence.test.ts |
| FR-D7 | 15 immutable run locale | T-LOCALE | verified | frontend/test/chrome.test.ts, panels.test.ts |
| FR-D8 | 08/09/10 places | T-UI/T-DB | verified | panels.test.ts (place inspectors), persistence.test.ts |
| FR-D9 | 06/09 God catalog | T-GOD | verified | god-mode.test.ts |
| NFR-1 | 11/12 no egress | T-SECURITY/T-SOAK | verified | docker-compose.yml (loopback-only publishing, A20), MODEL_ENDPOINT_ALLOWLIST, soak.test.ts, secrets:scan |
| NFR-2 | 07 reference profile | T-PERF/T-MODEL | pending-hardware | bench.ts harness; numbers require the named GPU box |
| NFR-3 | 07 reference profile | T-PERF/T-MODEL | pending-hardware | bench.ts harness; numbers require the named GPU box |
| NFR-4 | 18 liveness/effective speed | T-CLOCK/T-SOAK | verified | scheduler.test.ts, soak.test.ts (disk guard) |
| NFR-5 | 17 reference rendering | T-PERF | pending-hardware | graphics.test.ts (modules); frame numbers require M1 baseline run |
| NFR-6 | 08/18 durability | T-DURABLE/T-DB | verified | backend/test/durability.test.ts |
| NFR-7 | 08/18 replay | T-DURABLE/T-DB | verified | replay.test.ts |
| NFR-8 | 11 metrics | T-CLOCK/T-MODEL/T-SOAK | verified | server.ts (/api/v1/metrics), soak.test.ts |
| NFR-9 | 15 EN/PL | T-LOCALE | verified | chrome.test.ts, panels.test.ts (T-LOCALE gate) |

## 13.4 acceptance boxes

| Box | Status | Record |
| --- | --- | --- |
| 130+ agents, 7 sim days, reference GPU profile, no outbound | pending-hardware | bench.ts + compose internal network verified; GPU run pending |
| Headless 3 sim years at 600×, rules-only | verified | headless.test.ts; sweep script scales to 10 years |
| Four portfolio tabs + PL | verified | panels.test.ts |
| 3D view elements | verified | frontend scene modules (P4a/P4b tasks #18/#32) |
| Invented law discovered/tested; majority false belief; knowledge loss | verified | scenarios.test via hidden-laws/trials/scenarios fixtures |
| 28 God interventions, idempotent, ripples; festival garlands/feast/parade/chronicle | verified | god-mode.test.ts |
| Place inspectors (venue/house/workshop) | verified | panels.test.ts |
| Long-run observations (council, wear, housing, birth/death, priest, strangers, being) | verified | per-system tests #10–#29; 10-year sweep records below |
| Both providers fail over without stalling at 600× | verified | gateway.test.ts, soak.test.ts outage ladder |
| EN/PL runs, immutable language | verified | chrome.test.ts, panels.test.ts |
| Season replay reproduces hash; recovery on both dialects | verified | replay.test.ts, persistence.test.ts (PG-gated) |
| No external HTTP in 24h soak | pending-hardware | soak.test.ts gates; 24h capture on reference box pending |

## Calibration records (20 §20.9)

Measured by `bun backend/scripts/calibration-sweep.ts --seeds <n> --years <y>`;
reports land in `reports/calibration-*.json`. Metrics the runner does not yet
telemeter are recorded `not_measured`, never estimated.

| Metric | Target | Status |
| --- | --- | --- |
| Food ratio | 0.95–1.10 | not_measured (economy telemetry pending) |
| Winter cover | ≥8 d avg / <3 d bad | not_measured |
| Bad-year starvation | 0–6% | not_measured |
| Unemployment | <5% | not_measured |
| Coin Gini | 0.35–0.50 | not_measured |
| Grain price band | 90% of days | not_measured |
| Population change | ±15% | measured per seed (sweep report) |
| Tool replacement | configured wear rate | verified in ledger/actions tests; lifetime sweep pending |

## Tuning version log

| Version | Date | Change | Manifest |
| --- | --- | --- | --- |
| v1-rc1 | 2026-12-26 | Initial calibration harness; no tuning applied | release manifest pinned at commit |
