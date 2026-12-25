# 13 — Testing and Validation

## 13.1 Test pyramid

| Layer | Scope | Tools |
| --- | --- | --- |
| Unit | Need drift, conscience curve + recovery, belief pressure/inertia, emotion projection, recipes, probability masking, rule policy, price update, hypothesis truth evaluation, `detmath`, calendar math (day 86 spring, day 159 summer, 360-day year), i18n catalog completeness | `bun test` |
| Integration | Stubbed providers, DB commit/rollback, checkpoint+recorded-input replay, REST/WS |`bun test` plus both local adapters; events/WAL not a replacement replay-input source |
| Simulation property | Long-running seeded seasons (e.g., 3 sim years) asserting invariants; economy calibration targets ([20 §20.9](20-economy-and-labor.md#209-calibration-targets-headless-run-10-sim-years-140-agents)) | Headless runner with recorded/stubbed `CognitionResult` |
| Scenario (forced emergence) | Seeded scenarios that *force* rare arcs so acceptance does not depend on luck: majority false belief (seed 98 holders + low test rate), knowledge extinction (single holder dies), altar built against priest vote, being fade, priest arrival | Scenario packs with scripted commands + assertions on structured events |
| Speed independence | Same seed + commands + cognition results at 1×, 60× and 600× pacing yield identical core `state_hash` | Headless runner replaying recorded `cognition_results` |
| Catalog lint | Every `ActionDef`, situation, and hidden-law/vocabulary entry validates; every action has `en` + `pl` keys | CI script ([19 §19.6](19-action-catalog-and-rule-policy.md#196-validation-hooks)) |
| Schema parity | SQLite vs Postgres tables/columns/types identical | CI via `PRAGMA table_info` / `information_schema` |
| Reader/writer isolation | While the writer holds an open transaction, the reader connection sees only committed rows; `VACUUM INTO` backup on the reader is consistent; Postgres `int8` strings are normalized | Persistence integration test on both backends |
| Model conformance | `thecity model-check` passes for every model in an active slot; reports license and latency profile | CI (with stub servers) + manual on real models ([07 §7.12](07-inference-layer.md#712-onboarding-any-model-the-conformance-check)) |
| Jeff contract | Request mapping, response parsing, 422/500 handling against a recorded fixture of `/v1/systemone` | Contract test with a stub server |
| Profile bench | `thecity bench` runs on `mac-dev` and reports max sustainable speed | Manual/CI smoke |
| Model evaluation | Per-adapter calibration (Jeff / `openai-logprobs`), schema compliance, dialogue quality, distillation candidate comparison | Offline evaluator on `inference_log` |
| Config swap | Hot-reload slot bindings among registered models and `rules`/`templates`; verify no state mutation and correct fallback chain | Registry integration test |
| DB parity | Run identical seeded tick sequence against SQLite and PostgreSQL; assert equal `state_hash`, portfolio JSON, and replay output | Dual-backend integration test using Compose `postgres` service ([11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)) |
| DB migration | Import SQLite snapshot + events into PostgreSQL (and reverse); verify `state_hash` and resume tick continuity | Migration test with Compose `postgres` service |
| End-to-end | Create separate EN/PL runs; inspect all tabs, queue/ack God commands, restart preserves language, no switcher | Playwright against local Compose stack (`backend` + `frontend`, rules/templates or remote models) |
| Performance | 130+ agents, 600× speed, WS frame rate, client fps | Headless tick benchmark + browser profiling |

## 13.2 Simulation invariants (must never break)

1. **Conservation**: per-resource integer-subunit accounts obey `initial+produced+imports=available+escrow+consumed+spoiled+exports`, counting each lot once; durable items by kind, coin analogous without production. Recipe inputs/outputs individually recorded. Trader boundary/purse changes and zeroed inherited dead balances explicit ([20](20-economy-and-labor.md)).
2. **Legality**: no `ActionApplied` event violates its option preconditions.
3. **Bounded values**: all need fields, health, light, shadow, intentionality ∈ [0, 100]; durability, skills, confidence ∈ [0, 1]; coin ≥ 0 (integers).
4. **Population sanity**: no negative ages; dead agents never act; every living agent has a valid or null `houseId`.
5. **Knowledge locality**: no agent may hold a hypothesis it never originated, was told, or tested (or received as `tradition`).
6. **Hidden law secrecy**: no opaque law ID/secret fields/file contents in prompts; legitimate public claim IDs/text and incidental equal numbers are allowed. Agent status/prior never reads truthValue ([21](21-hidden-laws-and-hypothesis-engine.md)).
7. **Determinism**: replay from snapshot + `command_log` + `cognition_results` yields identical core `state_hash`, independent of pacing speed ([18 §18.5](18-time-calendar-and-scheduling.md#185-determinism-contract)). Prose is excluded from the hash.
8. **Liveness**: at 600× (100 ms tick interval) with both model endpoints down, 1,000 consecutive ticks complete with 0 errors and 100% rule/template fallback; effective speed is reported honestly if compute cannot keep up.
9. **Portfolio consistency**: every portfolio field maps to persisted state; no UI-only fabrication.
10. **Locale completeness**: every UI key resolves in `en` and `pl`; every localized prose response tagged with a valid locale.
11. **Movement integrity**: every authoritative position lies on its stored path and outside all static footprints inflated by the agent radius (0.28 m), at any speed; paths are re-validated when buildings change. (Agent–agent separation is client-cosmetic and is *not* an authoritative invariant.)
12. **Calendar**: season/day/year derive from elapsed tick+logged calendar offset (v1 offset0); age/deadlines derive elapsed ticks only.
13. **Persistence**: same-transaction committed checkpoint/hash verifies; loss≤6h including partial hour may include inputs and is **not reconstructable**. No durable applied ack disappears; pending retry safe.
14. **Grounding/isolation**: evaluated entities/numbers/protected facts pass the guard; arbitrary prose semantic truth is not guaranteed. Prose differences/turn counts cannot change structured social/material effects.

## 13.3 Model evaluation

### Jeff (decision model)
- **Quality**: offline benchmark of authored situations ([07 §7.10](07-inference-layer.md#710-quality-gates-per-registered-model)): top-1 agreement ≥ 70% and rank correlation ≥ 0.5 with `RulePrior`. Brier score is not used because simulated choices have no ground-truth labels.
- **Latency**: p50 ≤ 150 ms, p95 ≤ 200 ms in compiled mode under 12 concurrent requests.
- **Legality**: 0 illegal options emitted (masking is code-side; still test provider output parsing).
- **Differentiation**: mean choice entropy>.6 bits on discretionary multi-option fixtures, not forced survival/one-option states. No option>85% on balanced discretionary fixtures; urgent eating may correctly dominate.

### Nemotron (language model)
- **Schema compliance**: ≥ 99% parseable conversation JSON (`{topic, turns[3..6]}`) after one repair pass; ≥ 99% pass the grounding guard.
- **Latency**: p95≤6s at active-profile concurrency (default4), including separate queue/admission measurements; no universal8-sequence promise.
- **Register**: no modern terms, no meta references to AI/simulation; each turn ≤ 160 characters for bubble display (longer truncated with ellipsis).
- **Diversity**: type-token ratio per agent over 50 turns > 0.35; duplicate consecutive quotes = 0.
- **Language**: PL runs evaluate≥98% Polish/gender/diacritic quality; failed generation uses Polish template, never EN fallback. EN runs tested independently.

## 13.4 Acceptance criteria (v1)

- [ ] 130+ agents simulated continuously for 7 sim days (≈ 2.8 wall hours at 1×) on the reference profile (e.g. one GPU box) with no outbound traffic; a separate headless run completes 3 sim years at 600× with `rules`-only slots.
- [ ] Top bar shows live clock, season/day/year, population, mood, counters, and 1×/10×/60×/600× speed control.
- [ ] Character portfolio renders all four tabs (`Now`, `Essence`, `Knowledge`, `Life`; `Teraz/Istota/Wiedza/Życie` in PL), needs with numeric values and colored bars, Intentionalität, Licht/Schatten, affiliation/item/belief chips.
- [ ] 3D view renders distinct evolving houses, river, fields, landmarks, agents, speech bubbles, altar glow, chronicle panel, minimap, and camera controls.
- [ ] At least one invented hidden law is discovered or tested by agents; false hypotheses can reach majority belief; knowledge can be lost on death (each demonstrated by a scenario pack, not by waiting for luck).
- [ ] All 28 reference God-mode interventions from the video catalog are callable, idempotent by `commandId`, logged, and produce visible ripples; festival adds garlands, feast, parade, and chronicle entries. The 6 operator extensions are callable in v1.1.
- [ ] Place inspector renders venue, house (with history/repaint log), and workshop (with stock/recipe/workers) views on click.
- [ ] Council votes, production chain wear, housing changes, birth/marriage/death, priest arrival, special strangers, and higher-being oracle/wish/fade all observed in a long run.
- [ ] Both model providers fail over to rules/templates without stalling at 600×.
- [ ] Separate EN/PL runs complete for chrome/prose; language immutable across restart, no switcher, mismatched assertions rejected.
- [ ] Season replay from genesis/snapshot+commands+cognition reproduces hash; latest committed checkpoint recovery verified on both dialects, not event-log reconstruction.
- [ ] No external HTTP requests observed during a 24-hour soak test (network capture).

## 13.5 Soak and chaos tests

| Test | Procedure | Pass condition |
| --- | --- | --- |
| 24 h soak | Run at 10× for 24 wall hours (≈ 600 sim days, 1.7 sim years) | No memory growth > 10%/h, DB < 20 GB, tick p95 stable |
| Model outage | Kill Jeff, then Nemotron, restart mid-season | 0 failed ticks; recovery without restart of backend |
| Extremes | 600× + God-mode flood + tax_collector + spawn_stranger in the same tick | All commands applied atomically at the tick boundary; invariants hold |
| Crash injection | `kill -9` at random points incl. mid-commit and mid-grouped-commit | Recovery to a verified committed tick; invariant 13 |
| Endpoint abuse | `PUT /config/models` with a non-allowlisted endpoint | Rejected; no outbound connection (packet capture) |
| Run language | Create EN/PL worlds in separate data dirs; attempt change/restart | No switcher; mismatch rejected; templates/labels/prose match stored language |
| Disk pressure | Fill data volume to 95% | Read-only observation mode, clean alert, no corrupt DB |

## 13.6 Design-specific regression gates

- Pause at minute17 then resume through REST; queued world command waits until next hour, control mailbox remains live. Speed controls record step, no core RNG effects.
- Crash before/after seal/commit/ack and mid-group; partial-hour loss included. Repeat identical pending command ID twice before commit; changed payload409. Reconnect drops speculative prior-epoch movement.
- Snapshot round-trip every future-affecting field: observation buffer, price EMA, pregnancy/infection/lifespan, lots/provenance, escrow/orders/trader quotas, trial cases/evidence, pending interactions, IDs/config/law/geometry revisions. Replay first360 ticks from genesis; pending request spanning a snapshot resolves exactly from recorded inputs.
- Two simultaneous writers with different seeds cannot tick the singleton world; lost PG lease freezes, SQLite lifetime sidecar prevents interleaving.
-25 decision requests at one hour boundary with concurrency12/200ms budget; queue+fallback chain share the cohort deadline. Shared endpoint caps across all slots/shadow. Every missing/NaN/negative option vector fails safely; zero categorical modifiers preserve original probabilities.
-17 slow dialogue jobs/hour at1× use planned staggering and6s active budgets, not17-way burst queues; next-boundary freshness applies at10×/60×. Slow decision preset must override slot, not just model hop. Presentation dispatch never changes core effects/IDs/RNG.
- Lowers supported/opposite refuted; se0 finite, small batches inconclusive, sufficiently sampled Wilson equivalence may refute. Bounded accumulated batches cost real materials; no repeated confirmation per interim batch. Controls/personal evidence/law versions valid; no2h crop/pregnancy verdict.
- Rare40% relative wolf-risk reduction is classified meaningful, not false by an absolute8-point cutoff. Operator truth-cache latency cannot change core/hash/agent status. Remorse severity0 restores conscience; stable piety/authority traits do not drift through church/aging. Genesis elders never start with a natural death tick already past.
- Gout vs fever not conflated; pendulum spin does not reveal well truth; shooting-star silence/business luck uses actual order fills; riverbank bathing never enters river and cannot manufacture pregnancy. Each source-story claim has valid predicates/action/material/control/protocol. Fertility reserves future population slots.
- Last knowledgeable holder dies; descendant chronicle access cannot resurrect lost predicates/evidence. A new observation can rediscover. Different prose3/6 turns and EN/PL wording with same structured inputs produce same social outcomes (compare behavior excluding run identity).
- Household feeding and private/pooled stock never duplicate; provisioner450/day/annual quota/payment/material exchange limits; external-trade outage shows domestic192/day bakery deficit. Each tool kind wears at configured active-hour rate; forge/repair capacity feasible. Winter edible-food/wood and external net-coin targets measured over10 years/multiple seeds.
- REST snapshot joins globally sequenced WS state with2 simultaneous subscribers and filtered channels; control pong/ack cannot create false state-seq gaps. Birth/death/place removal, geometry revision, interior occupancy and corner-path interpolation tested.
- WS Origin/null-origin, DNS/redirect endpoint escape, oversized payload/queue, credential redaction, generated HTML injection, LAN TLS/token boundaries. Storage failure stops mutation, not merely persistence.
-30fps gate names hardware/resolution/quality; WebGL context loss/rebuild and decoder no-egress; optional WebGPU not v1 release blocker. Annual log/storage forecast and real restore/migration verification required.

## 13.7 Complete requirement traceability (v1)

Test IDs are fixture families with explicit expected outcomes in13.8; phase names/dependencies in14.8. A grouped row covers **each listed ID**, not just one representative. All mandatory FR/NFR IDs from01 must occur exactly once; future extensions have a separate gate. No runtime result below is claimed already measured.

| Requirements | Owner | Delivery | Test family |
| --- | --- | --- | --- |
| FR-A1, FR-A2 |18 clock/budget |P0c/P4b|T-CLOCK/T-PERF/T-SOAK|
| FR-A3 |03/19 needs |P0c/P2a|T-ACTION/T-LIFE|
| FR-A4 |06/20 recipes/tools |P0c/P2a|T-LEDGER/T-ACTION|
| FR-A5 |06/19 hazards/civic |P2b|T-HAZARD/T-CIVIC|
| FR-A6 |06/04 lifecycle |P2a|T-LIFE|
| FR-A7 |06/17 homes |P2a/P4a|T-LIFE/T-UI|
| FR-A8 |06 festival |P2b/P4a|T-CIVIC/T-GOD/T-UI|
| FR-A9 |17/18 paths/occupancy |P0c/P4a|T-ACTION/T-UI|
| FR-A10 |20 economy/labor |P0c/P2b|T-LEDGER/T-SOAK|
| FR-A11 |19 catalog/prior |P0a,c|T-CONTRACT/T-ACTION|
| FR-B1, FR-B3 |04 numeric mind |P0a/P2a|T-GENESIS/T-LIFE|
| FR-B2 |07/18 probability/budget |P1a/P4b|T-MODEL/T-PERF|
| FR-B4 |07 schemas/guard |P1b/P3b|T-PROSE/T-FAITH|
| FR-B5 |07/18 fallback |P1a,b|T-MODEL/T-CLOCK|
| FR-B6 |07 registry |P1a|T-MODEL/T-SECURITY|
| FR-C1, FR-C2 |21 laws/noticing |P3a|T-KNOWLEDGE/T-GENESIS|
| FR-C3 |21 transmission/trials |P3a|T-KNOWLEDGE/T-PROSE|
| FR-C4 |05/21 extinction |P3a|T-KNOWLEDGE/T-LIFE|
| FR-C5 |05 institutions/priest |P3b|T-FAITH|
| FR-C6 |05 being |P3b|T-FAITH|
| FR-C7 |21 all source-story claims |P3a|T-KNOWLEDGE|
| FR-D1 |10/17 rendering |P0d/P4a,b|T-UI/T-PERF|
| FR-D2, FR-D6 |08/10 portfolio |P1b/P4a|T-UI/T-DB|
| FR-D3 |05/09 publications/reports |P1b/P3b/P4a|T-PROSE/T-UI|
| FR-D4, FR-D9 |06/09 God catalog |P2b/P3b/P4a|T-GOD|
| FR-D5 |09 sync |P0d|T-STREAM|
| FR-D7 |15 immutable run locale |P0a,d/P4a|T-LOCALE|
| FR-D8 |08/09/10 places |P4a|T-UI/T-DB|
| NFR-1 |11/12 no egress |P0d/P4b|T-SECURITY/T-SOAK|
| NFR-2, NFR-3 |07 reference profile |P1a,b/P4b|T-PERF/T-MODEL|
| NFR-4 |18 liveness/effective speed |P0c/P4b|T-CLOCK/T-SOAK|
| NFR-5 |17 reference rendering |P4b|T-PERF|
| NFR-6, NFR-7 |08/18 durability/replay |P0b/P4b|T-DURABLE/T-DB|
| NFR-8 |11 metrics |P0d/P4b|T-CLOCK/T-MODEL/T-SOAK|
| NFR-9 |15 EN/PL |P0a/P4a|T-LOCALE|

Product goals: G1→T-GENESIS/T-MODEL/T-CIVIC/T-KNOWLEDGE; G2→T-LEDGER/T-LIFE; G3→T-KNOWLEDGE; G4→T-DURABLE/T-PROSE/T-UI; G5→T-STREAM/T-GOD/T-UI; G6→T-SECURITY/T-PERF. Model training/distillation and research UI are optional P5/P6; minimal replay CLI already P0b. v1.1 six extensions tested by T-EXTENSION, not counted among28 v1 actions.

## 13.8 Normative fixture families and expected results

| Family | Fixture inputs → required result |
| --- | --- |
| T-CONTRACT | Extract marked blocks, strict type-check together; each of all ActionParamsMap/GodParamsMap keys has schema/handler/default/template/phase; malformed/unknown keys reject. Exactly28 reference+6 extensions; missing whole-required record field fails before commit |
| T-GENESIS | Seeds thecity-001/002/003 in EN and PL→same material/trait/layout inputs excluding run identity/locale;140 villagers/50 families/60homes/48plots/94workers/112adults/70m70f; exact2800000pfennig and stock/tool totals; parent age gaps/guardian/cosine/reachability valid. Failure bounded GENESIS_INVALID, never hidden retry forever |
| T-CLOCK | Tick0→frame1 hour0→checkpoint1/hour1; day90/23→summer boundary; speeds1/60/600 with recorded inputs identical hash. Pause minute17/resume cannot run extra rule pass or deadlock; requested above profile cap422; rule overrun lowers effective speed honestly |
| T-LEDGER |20.12 exact3-bread partial fill/tax1001+19/spoilage200/exchange8 fixtures; reservations not double counted; cancellation/death returns once; scarce inputs give no output/negative balance;40-plot private+8common seed budgets conserved |
| T-ACTION | Every canonical action has legal/illegal fixtures;1 legal option bypasses inference; target/recipe IDs distinct; travel not duration; fixed/range duration exact; tool worn-start doubles duration/no half tool; occupied route/door/grid corner validates at600×; visitor material action masked |
| T-DURABLE | Kill before seal/mid-group/after commit/before ack→same-transaction hash and≤6h total loss; durable ack survives, queued may disappear. Duplicate before commit no double apply, changed payload409. Replay genesis→first360 and snapshot with pending trial/estate/proposal restores complete state |
| T-DB | Both dialects logical schema/check/FK/index parity, reader isolation, all native core fields round-trip, snapshot/backup restore and ID-preserving import+sequence reset. Dead/departed ancestors/evidence retained; wrong engine/content refuses exact replay |
| T-STREAM | Two clients/filtered channels share globalseq; control has no seq; buffered-before-snapshot joins without gaps; same-ID upsert/remove rejected; major mismatch upgrade; late/stale selected inspector response ignored; reconnect drops speculative prior epoch |
| T-MODEL |25 same-hour choices/cap12/single deadline→unfinished use rules, no repeated chain budgets; missing/nonfinite option probabilities rejected; zero modifier no binary-logit bias; registry invalid/revision mismatch old route stays; body/probe/health bounded |
| T-PROSE |17 slow jobs stagger1×/next-boundary fallback10×; dialogue3–6/≤160chars, whisper1line, publications correct sections; entity/numeral/alias guard and same-language template. Different words/turn count cannot change core effects, IDs, RNG, goals or transmissions |
| T-LIFE | Signed authority inherits negative; remorse severity0 recovers; grief doesn't overwrite kinship; guardian/merge refusal fixtures6.8; estate1000−100−200−300→400 and150vs200→0; simultaneous spouse death no mutual inheritance; future birth retained if home lost; departed alive never acts; visitors no food/death/reproduction |
| T-CIVIC | Frozen112 adults quorum56, submitted abstentions count/missing don't, ties fail; equal priest vote. Hunt/material/festival funds reserved; no food→no free feast; race fixture five runners stable winner, garlands≤25. Tax remainder exact/negative balances impossible |
| T-HAZARD | Once-only flood40% exposed loss; fire/wolf zone/duration/injury expected; fever/gout/contact vs noncontact differ; case/agentdeath cancels without extra effects. No post-death movement; emergency care may override a trial protocol visibly |
| T-KNOWLEDGE | Lowers2/20 vs13/20 supported/opposite refuted; zero20+20 inconclusive/zero100+100 Wilson refuted; rare40% wolf reduction meaningful. Planned10+10/observed8+3 partial judged,5+0 inconclusive; old-version result historical, no reroll/evidence twice. All mapped gout/pendulum/bath/star/coin/tin/salt/ash/crop/herb/iron hooks have real materials/control/outcome windows. Last resident knower dies/departs→extinction, descendant archive cannot restore; new observation can rediscover. Truth cache never changes core |
| T-FAITH |≤4 worshippers rumored,5 present; funded altar vote can oppose priest; oracle only midnight/eligible audience/template on outage; wish costs/caps and defined mixed outcomes; no worship8640 ticks vanished; priest scheduled once; Rafael/Bartmäus moods only/depart7days |
| T-GOD | For each28 IDs: valid fixture→typed queued/durable receipt+ledger/event+visible ripple; invalid target/stock/confirm→no effects; duplicate before/after commit; scalar defaults resolved once; failed command doesn't roll back other successful independent commands |
| T-LOCALE | Separate EN/PL runs, persisted locale/no switcher/mismatch409, all catalogs/placeholders/aliases/fonts; visitor age/body not-applicable labels; failures PL template not EN; no generator/seed uses locale sort |
| T-UI | React panels/four tabs/place variants/chronicle/reports/minimap/controls live; keyboard/modal focus/reduced motion; interpolation follows valid path not chord; context loss rebuild; no generated HTML execution; all inspector values committed/watermarked |
| T-SECURITY | Wrong token/Origin/Host/URL-token/redirect/private-port escape/oversized frame reject; operator fields only explicit authorized view; redacted credentials; no execute registry serve string; no runtime CDN/model download; LAN TLS |
| T-SOAK |24h10×/multiple-seed10-year20.9 calibration after P2/P3, all enabled invariants; DB/log forecast and retention; storage95% freezes mutation/503/last durable view; model hot-join no restart; no unbounded queues/active caches |
| T-PERF | Named client baseline Apple M1/16GB/1920×1080/DPR1/low classicWebGL2, pinned browser/release:≥30fps at140 villagers+2 visitors. Model targets only measured GPU profile, CPU/DB/WS cap from full-state bench. No universal GPU/600×/single-server guarantee |
| T-EXTENSION | Six v1.1 IDs only when enabled; forward calendar no age/deadline rewind; cropped trials partial; relief external ledger; waived altar cost explicit; bless/curse no resources; direct levy same accounting |

Fixtures use genesis patches/recorded inputs/stubs, not scripted production outcomes. Text checks templates/schema, not identical LLM words. Record fixture digest/coverage. Document-only closure checks: all22 marked type blocks compile together,40-table SQLite schema parses,42 mandatory FR/NFR IDs covered exactly once, all Markdown/JSON/link/catalog checks pass. These **do not** fill runtime/soak/model/performance checkboxes.
