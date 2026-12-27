# 14 — Roadmap and Open Questions

## 14.1 Phased delivery

| Phase | Scope | Exit criteria |
| --- | --- | --- |
| P0 — Foundation | Shared marked contracts, validators/RNG/math/release bundle/genesis, both DB adapters/leases/checkpoints/replay, basic survival/movement/farming/recipes/markets/food contracts, authenticated API/global WS, React shell/primitive WebGL2/EN and PL catalogs | Contract/schema/ledger/genesis/clock/WS fixtures pass; rules-only **survival/economy fixture** runs3 years with≥130 residents at measured profile cap. No full lifecycle/faith calibration claim yet |
| P1 — Cognition | Depends P0; decision/prose adapters/staggering/bounded queues, templates/digests/conversation history, model registry/conformance, Now portfolio | Stub contracts/outages/latency/admission/grounding pass on Mac; real GPU profile separately verifies reference200ms/1000 conversations per hour. No required GPU for Mac development |
| P2 — Human/world systems | Depends P0, uses P1 only optionally; moral/emotion/belief code, hazards/lifecycle/guardians/household moves/estates, joint care/council/taxes/hunts/festivals, associated God handlers | All deterministic world/household/estate/civic fixtures; complete10-year economic/population calibration from20.9 over multiple seeds; rules-mode3-year invariants |
| P3 — Culture/faith | Depends P2 and P1 prose interface; all25 laws/all traditions, real/abstract/partial trials, secrecy/truth cache, faith/altar/oracle/wishes/priest/visitors, remaining God handlers | Knowledge/partial-trial/law-change/visitor/faith fixtures, source-story hooks and extinction demonstrated without waiting for chance; no leaks/direct prose effects |
| P4 — v1 release integration | Depends P0–P3; full React inspectors/history/reports/God palette/minimap/accessibility/PL prose/art pipeline, real deployment/backup/migration/security/soak | All28 reference commands/FR-NFR matrix pass; EN/PL runs immutable; named GPU/CPU/model/storage measurements and restore proof; **v1 ready** only here |
| P4.1 — v1.1 extensions | Optional after P4; six documented operator extensions, forward calendar adjustment and partial-trial handling | Extension-specific command/ledger/replay fixtures; never silently included in v1 acceptance |
| P5 — Distillation | Filter `inference_log`, train small dialogue model, shadow-evaluate, promote | p95 dialogue ≤ 800 ms; fallback rate < 0.2 at 10× |
| P6 — Experimentation | Seed/command replay UI, A/B "contrary incentives" presets, season export | Operators can compare two runs from the same seed |

## 14.2 Distillation milestones (from source post)

The post's stated bottleneck: ~6 s per Nemotron conversation, so at high sim speed many dialogues fall back to templates; ~1,000 prompt/answer pairs/hour are logged to distill a small single-purpose dialogue model.

1. Log ≥ 100k filtered pairs (~4 days at 1,000/h).
2. Train LoRA on 4B–8B local base model; evaluate schema pass, diversity, register, en/pl parity.
3. Keep Nemotron for oracle, newspaper, and special-character scenes; use distilled model for everyday dialogue.
4. Re-measure GPU/memory headroom on the target profile (shared with other services where applicable).

## 14.3 Open questions

| # | Question | Design status |
| --- | --- | --- |
| Q1 | Exact Jeff model serving API, port, version, license? | **Resolved (Dec 2026)**: `POST /v1/systemone`, port 8013 by default, release v1.3.0, code Apache-2.0, weights CC BY-NC 4.0; see [07 §7.2.1](07-inference-layer.md#721-jeff-reference-verified-against-the-upstream-model-card-and-repository-dec-2026). Jeff needs an NVIDIA CUDA GPU, so Mac development uses `rules` or `openai-logprobs` |
| Q2 | Should decision probabilities be re-calibrated per locale? | **Resolved**: decision prompts are always English and locale-neutral ([07 §7.5](07-inference-layer.md#75-decision-pipeline-shared-across-decision-adapters)); only prose is localized |
| Q3 | Active laws? | Resolved default count6–10 with L001/two winter rows, fixed unless explicit seasonal mode;21/20.14. Telemetry tuning is versioned measurement, not an open design choice |
| Q4 | Descendant knowledge? | Resolved: no belief inheritance; filtered family stories cannot restore extinct knowledge |
| Q5 | Should Polish generated prose use archaic/medieval register distinct from English? | Yes — locale prompt presets define register; see [15-internationalization.md](15-internationalization.md) |
| Q6 | How to prevent distilled model from collapsing dialogue diversity? | Holdout diversity gate + periodic Nemotron refresh sampling |
| Q7 | Multiple viewers/languages? | Resolved: bounded WS subscribers share one immutable creation-time run language, single operator token. No per-viewer locale or switching ([15](15-internationalization.md)) |
| Q8 | Export format for research (event log + belief graph)? | JSONL + CSV exporter in P6 |

## 14.4 Ideas for "contrary incentives" (from source post)

The author asked for ideas that force villagers to form their own opinions. Candidates to implement as configurable scenario packs:
- **Scarcity vs piety**: church asks for grain tithe during a drought; hunger makes devout villagers hesitate.
- **Tax vs defense**: council must choose between wolf hunts and winter grain reserves.
- **Two conflicting advisors**: priest and tavern keeper endorse opposite remedies for fever; both have followers.
- **Reputation trap**: a helpful act has a hidden double-edged cost, so Light and practical welfare diverge.
- **Migration shock**: strangers with incompatible beliefs arrive simultaneously with a food shortage.
- **Knowledge monopoly**: one elder holds the only effective remedy; succession or death can erase it.
- **False oracle echo**: a misheard midnight oracle spreads as superstition and resists later disproof.

## 14.5 Related architectures (borrow patterns, not codebases)

Four real open-source references validate pieces of this design. They are **research / pattern sources, not components to glue together** — their runtimes, databases, and cloud dependencies conflict with the local-only single-box requirement.

| Reference | Validates | Borrow | Do **not** copy |
| --- | --- | --- | --- |
| `jgeuter/Jeff-1.1-Qwen-4B` + `j-geuter/Jeff` (System One, port 8013, LoRA + decision head) | Single-pass calibrated action probabilities | HTTP contract, probability output, training recipe ([07-inference-layer.md](07-inference-layer.md)) | Hard-wired port/model (registry makes it swappable) |
| `a16z-infra/ai-town` (`convex/aiTown/engine`, `agent`, `conversation`) | Deterministic ticks + async LLM turn queue + client sync | Tick/input-queue discipline, async job hand-off ([02-architecture.md](02-architecture.md)) | Convex cloud DB, hosted OpenAI/embeddings, PixiJS 2D renderer |
| `joonspk-research/generative_agents` (Smallville: Memory Stream, reflection) | Long-term grudges, memory retrieval | Recency × importance × relevance + daily structured reflection ([04-agent-model.md](04-agent-model.md#411-optional-memory-stream-and-daily-reflection)) | Reflection as a source of hidden-law truth; cloud LLM calls per agent |
| `altera-al/project-sid`, PIANO, arXiv:2411.00114 | 100–1,000+ agents without dialogue bottleneck | Concurrent cheap modules + gated expensive cognition; matches our priority/deadline tiers | Cloud-model scale assumptions; single-box GPU budget still requires fallback + distillation |

**Why not combine the four repos:** Python + TypeScript + Convex + Chroma + cloud APIs creates multiple languages, two databases, and outbound calls — breaking "nothing leaves the box", SQLite/Postgres portability, and the two-service boundary. The patterns are already expressed natively in this design with fewer moving parts.

## 14.6 Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| LLM collapse into identical personas | Low emergent richness | Numeric temperament enforced in code; entropy monitoring |
| Dialogue bottleneck at high speed | Template-heavy experience | Distillation roadmap; speed-aware scheduling |
| Hidden laws leak into prompts | "Discoveries" become meaningless | Automated secret-string scan over `inference_log` |
| Polish generation quality lower | Uneven UX | PL register/evaluation and **PL templates**, never English fallback in Polish run |
| Shared-memory/GPU contention | Latency spikes | Explicit memory budget ([11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)), effective deadlines, one-budget fallback chain |
| Economy mis-tuned (famine every winter or no scarcity) | Dead or boring village | Calibration targets and headless sweeps in P0/P2 ([20 §20.9](20-economy-and-labor.md#209-calibration-targets-headless-run-10-sim-years-140-agents)) |
| LLM prose contradicts world facts | Loss of trust in chronicle/newspaper | Grounding guard ([07 §7.11](07-inference-layer.md#711-prose-grounding-and-hallucination-guard)) |
| Jeff is NVIDIA-only and non-commercial | Cannot run on Mac; blocks commercial use | `openai-logprobs`/`rules` presets, registry license policy, conformance check ([07 §7.12](07-inference-layer.md#712-onboarding-any-model-the-conformance-check)) |
| Server-specific gaps (e.g. no logprobs on a local server) | Model cannot serve the decision slot | `model-check` detects it; use the model for prose only |
| Unbounded event log growth | Disk exhaustion | Retention policy, compression, snapshot pruning |

## 14.7 Resolved implementation boundaries

Operator-approved: React panels/imperative Three.js; language fixed per run; equal adult votes; pooled household stores; ready-to-eat external food imports; different tool-kind lifetimes; default lifecycle rules; hybrid immediate/long-running trials; knowledge can die; optional versioned seasonal law changes; prose display-only; uncommitted group/partial-hour loss allowed; Quaternius UBC villager rigs (CC0) with code-driven animation (library clips / procedural bones / hybrid); Compose plain bridge with loopback-only publishing, app-level no-egress (A20). All are incorporated into their owning docs, not a separate design report.

P0 must include minimal needs/feeding/household ownership, imports, durable checkpoint/genesis/hash, action reservations, physical movement and control mailbox—otherwise3-year survival/replay is not meaningful. P2 deepens needs/morality/lifecycle rather than first introducing survival. P1 adapter contracts run against stubs on Mac; real Jeff benchmarks require the GPU profile. P4 completes Polish **creation-time runs**, not language switching. v1 release is after P4; distillation/P6 research tooling are not required for v1.

Remaining work is implementation and **measured calibration**, not choosing undocumented mechanics: run10-year food/import/net-coin/tool/labor sweeps, burst admission benchmarks, DB/storage/restore tests, real-model conformance and named-GPU frame budget. Record failures and version tuning changes; do not claim these targets already pass. Optional rendering/model paths stay disabled until verified.

## 14.8 Dependency-ordered work packages

| Package | Depends | Deliverable | Required gate(13) |
| --- | --- | --- | --- |
| P0a contracts/content | none | Marked type package, strict schemas, release manifest, exact genesis/layout/name/law packs | T-CONTRACT/T-GENESIS |
| P0b persistence | P0a | migrations/parity/lifetime lease/complete checkpoint0/group commits/snapshot/replay CLI | T-DURABLE/T-DB |
| P0c rules/economy | P0a,b | minute paths/hour phases, needs/food/recipes/escrow/market/standing orders/spoilage/typed RulePrior | T-CLOCK/T-LEDGER/T-ACTION |
| P0d transport/shell | P0a,b,c | auth/control mailbox/global projections/resync/creation/React+WebGL shell | T-STREAM/T-SECURITY/T-UI |
| P1a model interface | P0a,c | capability adapters/stubs/conformance/registry revision/schema guard | T-MODEL |
| P1b prose/history | P1a/P0d | template-first digests/conversations/history/staggered display-only jobs | T-PROSE |
| P2a human lifecycle | P0c | mood/moral/kinship/guardian/household/estate/departure/joint-care rules | T-LIFE |
| P2b civic/hazards | P2a/P0d | bounded equal-vote sessions/tax/hunts/festival/medical/environment handlers | T-CIVIC/T-HAZARD |
| P3a knowledge | P2a,b/P1b | canonical claims/material cases/partial verdicts/evidence/secrecy/truth cache | T-KNOWLEDGE |
| P3b faith/visitors | P3a/P2b | sightings/worship/altar/oracle/wishes/new priest/mood-only supernatural actors | T-FAITH |
| P4a complete UX | P0d/P1b/P2/P3 | all panels/PL prose/fixed-run language/art/navigation/accessibility | T-UI/T-LOCALE |
| P4b release | P4a | all reference God handlers/security/restore/soak/real hardware profile proofs | T-GOD/T-SOAK/T-PERF |

No package may fake another's effects to satisfy its exit. P0 enabledSystems survival/economy; later fields are present but inert with explicit FEATURE_NOT_ENABLED, not silently incorrect behavior. Full P2/P3 fixtures use complete systems and fresh recorded genesis, not retroactively claiming a P0 fixture had real births/faith. Every package includes unit tests/contract lint/replay/ledger coverage for its enabled systems. Contracts/semantics are fixed now; internal function/module names are implementation details.

## 14.9 Design closure and change policy

v1 design closure means: every mandatory requirement mapped in13.7; every action/command/record has a typed shape/default/effect/validation rule; genesis/release content deterministically constructible; household/estate/partial-trial outcomes decided; no “chosen in P0” architectural choices. These conditions are checked before implementation. Runtime calibration/performance/model and restore gates remain **unexecuted** until implementation and cannot be declared passed by a documentation review.

After freeze, a missing behavior/field is a specification change: update owning doc/type/default/trace fixture/version together. Direct TheCity protocol adaptation is also a specification change: update `09 §9.11`, `shared/src/protocol/thecity.ts`, and `shared/test/thecity-protocol.test.ts` together when the coordinate or heading contract changes. Character rigs remain a separate #41 decision. No developer invents a new trait/action/model effect or erases a required source-story hook silently. P5/P6/Kubernetes/WebGPU are optional future work; their optionality is explicit, not a gap in v1. No separate design report is required.

Full-migration verification (#54): Compose backend/shared tests (`docker compose exec backend bun test`), frontend tests (`docker compose exec frontend bun test frontend/test`), typecheck in both containers, and `frontend:build` are green; decisions A27–A34 are recorded in [02 §2.4](02-architecture.md#24-key-architectural-decisions); villager character rigs remain excluded under #41.
