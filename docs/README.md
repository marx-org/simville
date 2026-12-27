# TheCity — Application Design Documentation

> **Scope note.** These documents are a *greenfield technical design* for a two-service application (frontend + backend) inspired by the Reddit post [“I built a medieval village where 130+ AI agents live, argue, pray, discover (fake) natural laws and die. Runs fully local on a DGX Spark”](https://www.reddit.com/r/LocalLLM/comments/1yqhkpm/i_built_a_medieval_village_where_130_ai_agents/) (r/LocalLLM, December 2026). The post describes *what* the original build does and its stack; it does not publish code. Everything below about schemas, APIs, algorithms, protocols, and internal decomposition is a proposed engineering design consistent with the post, not a claim about the original implementation.

## What the app is

A persistent, real-time, browser-viewable medieval village simulation inhabited by ~130–150 autonomous LLM-driven agents. Villagers live under hard, deterministic scarcity rules (food, money, seasons, sickness, housing, wolves, floods), form relationships, argue, pray, work a production chain, vote in a council, form and test hypotheses about *invented* natural laws, age, marry, have children, and die. A human operator can observe the village in 3D and intervene via "God mode".

Two models split the cognitive load:

| Role | Model class | Job | Latency target |
| --- | --- | --- | --- |
| Decision | Small decision model (post: `Jeff-1.1-Qwen-4B`; CC BY-NC weights, NVIDIA GPU) or any `openai-logprobs` model or rules | Turn profile + question into action probabilities in one forward pass; simulator rolls the dice | 100–200 ms (reference profile) |
| Language | 30B MoE instruct model (post: `Nemotron`, NVFP4 on vLLM) | Whole conversations (3–6 turns), weekly newspaper, reports, oracle utterances | ~6 s / conversation |

When inference is too slow or unavailable, deterministic rules and templates take over so the simulation never stalls.

**Models are fully configurable.** The backend addresses capability slots (`decision`, `dialogue`, `narrative`, `whisper`) through a declarative registry (`config/models.json`); Jeff-1.1-Qwen-4B, Nemotron 30B MoE NVFP4, Gemma 4 26B, distilled models, a single vLLM server using logprobs, or zero-model rules/templates are all swappable without code changes. See [07-inference-layer.md](07-inference-layer.md).

**Database is configurable.** SQLite (default, local file) or PostgreSQL (local or private LAN) via `DB_BACKEND=sqlite|postgres`, behind a single persistence adapter with dialect-neutral replay hashes. See [08-data-model.md](08-data-model.md).

> **Hardware-agnostic by design.** Models are HTTP services; where they run (remote GPU box, Kubernetes) is a deployment profile. Local `mac-dev` development uses Docker Compose for `backend`, `frontend`, and `postgres` (parity tests only); Docker on macOS has no Metal/GPU passthrough, so LLM servers run remotely, not inside the Mac Compose stack. The project is personal/non-commercial; model licenses are tracked in the registry ([07 §7.13](07-inference-layer.md#713-license-summary-of-referenced-models-verified-dec-2026-re-check-before-use)). Any model can be plugged in and checked with `thecity model-check` ([07 §7.12](07-inference-layer.md#712-onboarding-any-model-the-conformance-check)).

> **Canonical rules:** [18](18-time-calendar-and-scheduling.md) time/durability, [19](19-action-catalog-and-rule-policy.md) actions, [20](20-economy-and-labor.md) ownership/trade, [21](21-hidden-laws-and-hypothesis-engine.md) knowledge, [15](15-internationalization.md) immutable run language. Tick=1h/60 steps; seasons90 days/year360;1×=1 minute/wall second. **Selected decisions:** pooled stores, ready-to-eat imports, kind-specific tool lives, equal adult votes, knowledge can die, hybrid tests, optional versioned seasonal laws, lossy uncommitted groups, display-only prose, fixed EN/PL per run. React panels; isolated Three.js scene; Quaternius UBC villager rigs (CC0) with clip/procedural/hybrid animation. No in-run language switcher.

## Document map

| File | Contents |
| --- | --- |
| [01-vision-and-requirements.md](01-vision-and-requirements.md) | Source post digest, product goals, personas, functional & non-functional requirements, constraints |
| [02-architecture.md](02-architecture.md) | Two-service topology, component view, data flow, runtime budgets, key architectural decisions |
| [03-backend-simulation-core.md](03-backend-simulation-core.md) | Core vs presentation state, needs, scarcity, seasons, movement, hazards, determinism, replay vs recovery, scheduler |
| [04-agent-model.md](04-agent-model.md) | Temperament vector, conscience curve, emotions, belief inertia, relationships, decision pipeline |
| [05-knowledge-and-culture.md](05-knowledge-and-culture.md) | Invented natural laws, hypotheses, propagation, superstition, faith, higher being, church, tavern, chronicle |
| [06-world-systems.md](06-world-systems.md) | Economy/production chain, housing, life cycle, council, special characters, god-mode events |
| [07-inference-layer.md](07-inference-layer.md) | Jeff & Nemotron integration, prompt contracts, batching, timeouts, fallback ladder, distillation path |
| [08-data-model.md](08-data-model.md) | Entity catalog, relational schema, event log, snapshots, storage layout |
| [09-api-contract.md](09-api-contract.md) | REST endpoints, WebSocket frames, God-mode actions, errors, versioning |
| [10-frontend-design.md](10-frontend-design.md) | Three.js/WebGL2 scene, camera, HUD, inspector, newspaper, real-time sync, rendering budget |
| [11-deployment-and-operations.md](11-deployment-and-operations.md) | Local Docker Compose development setup (`backend`, `frontend`, `postgres` for parity; remote LLMs on Mac), hardware-agnostic profiles (`mac-dev`, `gpu-box`, `k8s`), budgeting worksheet, service config, observability, backup, runbook |
| [12-security-and-configuration.md](12-security-and-configuration.md) | Operator auth, network exposure, tuning parameters, content boundaries |
| [13-testing-and-validation.md](13-testing-and-validation.md) | Test pyramid, simulation invariants, replay tests, load & latency benchmarks, acceptance criteria |
| [14-roadmap-and-open-questions.md](14-roadmap-and-open-questions.md) | Phased delivery, distillation plan, "contrary incentives" ideas, open risks |
| [15-internationalization.md](15-internationalization.md) | Immutable EN/PL run language, catalogs/gender forms, same-language templates, no switching |
| [16-video-walkthrough-and-ui-reference.md](16-video-walkthrough-and-ui-reference.md) | Frame-by-frame analysis of the 137 s walkthrough video: exact God-mode catalog, portfolio & building inspectors, festival, dialogue samples |
| [17-graphics-design.md](17-graphics-design.md) | Animation architecture, instancing & LOD for villagers/buildings, Quaternius UBC character rigs + clip/procedural/hybrid animation, asset pipeline, WebGL2 baseline + optional WebGPU, adaptive quality, client-side collision; links to runnable `prototype/` |
| [18-time-calendar-and-scheduling.md](18-time-calendar-and-scheduling.md) | **Canonical** units (step/tick/day/season/year), speed model, phases, deadlines, async result rules, determinism contract, constants table |
| [19-action-catalog-and-rule-policy.md](19-action-catalog-and-rule-policy.md) | Action definitions and catalog, situations (the decision "question" builder), `RulePrior`, blend order with model output |
| [20-economy-and-labor.md](20-economy-and-labor.md) | Ration/food balance, farming, roles and skills, labor board, markets and prices, money and taxes, spoilage, caravans, calibration targets |
| [21-hidden-laws-and-hypothesis-engine.md](21-hidden-laws-and-hypothesis-engine.md) | Fact vocabulary, hidden-law DSL, computed ground truth, hypothesis generation, witnessed-test protocol, status thresholds |
| [22-final-state.md](22-final-state.md) | Final Simville state after full port: backend/frontend modules, final rules, characters excluded; board-task traceability |

## Quick facts from the source post

- ~130–140 agents; 3D browser view; fully local on one NVIDIA DGX Spark; nothing leaves the box.
- World runs on hard rules; models only decide what a villager *wants* and *says*.
- Decision model compiled (`--compile`) from ~1.2 s to ~0.2 s per call.
- Words model on vLLM, shared with other services on the same machine; >50,000 generated conversations; ~6 s per conversation; ~1,000 dialogues/hour logged for distillation.
- Stack: Bun + TypeScript server, Three.js / WebGL2 client (v1 uses `WebGLRenderer`; WebGPU optional); some textures generated with FLUX locally.
- Notable emergent behaviors: 98 villagers believed a false seed idea; altar built against the priest's vote; a "higher being" grants good and double-edged wishes, speaks at midnight before each new season, fades without worshippers; knowledge dies with its last holder; houses visually change with family history.
- Two UI references supplied by the user are folded into the design: the **main 3D village HUD** (top bar clock/season/speed/population/counters, Chronik panel, Zeitung/Berichte/Übersicht/Gott-Modus buttons, minimap, camera shortcuts) and the **character portfolio** (`Now/Essence/Knowledge/Life` tabs, quote, needs with numbers and colored bars, Intentionality, Light/Shadow, affiliation/item/belief chips).
- Launch run languages: **English and Polish**, chosen before creation, immutable afterward.
- A 137 s silent screen-recording walkthrough (`Aneselem uAneselem - Reddit.mp4`) is analyzed in [16-video-walkthrough-and-ui-reference.md](16-video-walkthrough-and-ui-reference.md); its observed UI details are reflected throughout these docs.

## Design status and implementation gate

**v1 specification closure complete; ready to drive development.** Exact shared types/input/wire schemas, deterministic genesis/layout/content/math, partial-fill/escrow/tax/estate procedures, household/guardian/trial decisions and dependency-ordered packages are specified in owning docs. Every mandatory requirement maps to phases and concrete fixtures in [13 §13.7](13-testing-and-validation.md#137-complete-requirement-traceability-v1); change policy in [14 §14.9](14-roadmap-and-open-questions.md#149-design-closure-and-change-policy). No separate design report or implementation changes.

**This is not a runtime validation claim.** Forty-table schema parsing,22 marked contracts compiling,42 mandatory FR/NFR trace coverage, Markdown/JSON/local links/catalog checks are static closure evidence. Implement fixtures, then measure10-year economy/population, real models, CPU/DB/WS, GPU frames and restore/soak gates. Calibration defaults are explicit starting points, never guaranteed results; tune via versioned changes. v1 has28 reference God commands, six extensions v1.1, optional distillation/research/WebGPU/Kubernetes separately scoped.
