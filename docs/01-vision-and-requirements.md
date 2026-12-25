# 01 — Vision and Requirements

## 1.1 Source post digest

The original build, **TheCity**, is a simulated medieval village created by a parent and child over a few weeks. Villagers are AI agents watched in a 3D browser view. The entire stack runs on a single NVIDIA DGX Spark with no external network calls.

Core design thesis from the post: **if you only let LLM agents chat, you get polite small talk in circles. A world feels alive only with scarcity and consequence.** Therefore the world enforces hard rules (food, money, seasons, sickness, housing, wolves, floods), while models decide only what an agent *wants* and *says*.

Full feature inventory from the post (treated as requirements):

1. Two-model split: `Jeff-1.1-Qwen-4B` decision model (probabilities in one forward pass, 100–200 ms) + `Nemotron` 30B MoE NVFP4 on vLLM for dialogue, newspaper, reports, oracle.
2. Rule fallback when any model is too slow.
3. Differentiated agents via numeric temperament (curiosity, anxiety, sociability, stubbornness...) that acts in code, not merely in the prompt.
4. Non-linear conscience: minor wrongs ignored, repeated transgressions dull it, desperation can tip it, remorse partly restores it.
5. Church and tavern as distinct advice sources; a new priest arrives later.
6. Felt vs. shown emotion: observers read mood imperfectly → pretending, empathy, misunderstanding.
7. Belief inertia: small nudges bounce back, repeated experience or shock shifts belief; young malleable, old stubborn.
8. Invented natural laws and knowledge as a process: observe while working/exploring → form (often wrong) hypotheses → gossip → believers test → confirmed knowledge or persistent superstition → knowledge can be forgotten when last knower dies.
9. Life cycle: aging, marriage, children with inherited + slightly mutated temperament, death, chronicle for descendants, occasional newcomers.
10. Village council voting on wolf hunts, taxes, etc.
11. Production chain: charcoal → ore → smelting → tools/nails/spears; tools wear out; nails needed for house renovation.
12. Distinct, evolving houses: repaint, extension, wedding decorations, black ribbon after death, decay when uncared for.
13. "Higher being": sensed at forest edge, faith spreads by gossip, council builds altar against priest's vote, grants good and double-edged wishes, speaks only at midnight before each new season and only if someone is present, fades without worshippers, altar glow tracks belief.
14. Special strangers: chaos-maker, philosopher, mathematician, esoteric, angel, demon.
15. God mode: drop a flood, stranger, or new tax and watch ripples.
16. Stack: Bun + TypeScript server, Three.js / WebGL2 client, Jeff served locally with `--compile`, Nemotron on vLLM, FLUX-generated textures, Claude Code used as a development assistant / Discord bot.

### 1.1.1 Additional detail from the 56-comment thread (u/Aneselem)

- **Why probabilities instead of one chosen answer:** "as human acting based on their feelings, I can just use Jeff to handle the complex part as a decision model. After that, the spoken language." Conversations run **3–6 turns** of genuine back-and-forth.
- **Angel and demon** (OP's son's idea): "they can't act directly, but they can speak to the villagers and push a mood" — e.g. Demon: *"See, Hans Wurst has 254 Gold in his stash"*, Angel: *"To gift food to someone who starves is a good thing."* Persuasion, not magic.
- **Altar wishes** can be good or bad "depending on the overall wishes pronounced on the altar"; villagers can wish harm on others.
- **Source-model discrepancy:** the post names Nemotron 30B MoE NVFP4 for words, while an OP comment and a thread reply mention **Gemma 4 26B** for creative dialogue. Treat the language model as swappable behind `LanguageProvider` ([07-inference-layer.md](07-inference-layer.md)).
- **Documented emergent stories** (pieced from the village's own chronicle/monthly reports, not scripted):
  - *The Reckoner*: mathematician Konrad Eichler (curiosity 0.98, sociability 0.15, stubborn, almost no fear) publicly debunked 8+ superstitions with witness counts, saved the village by calculating a grain shortfall (20,483 rations for 43 days, short 3,151), re-weighed merchant Lorenz Pichler's scales (one Lot heavy), feud with mystic Selma Wendrich and Pastor Jakob Kranz, was cursed at the forest altar and struck by lightning at age 53; 43 attended his funeral; he left 0 Taler.
  - *The village fool*: juggler Veit Haberkorn (curiosity 0.95, sociability 0.96, anxiety 0.05, authority respect −0.74) survived **76 banishment votes** over 11 years, became the village's most active experimenter testing salt on thresholds, left-spinning pendulums and ash twigs over stable doors before 8–19 witnesses, feuded with Pastor Wilhelm Wolf and later Jakob Kranz, married astrologer Selma Wendrich (3 children), led the Fools' Festival, and gave away 238 of his 343 Taler.
- **No source code published in the cited thread.** Later user-supplied137s recording is in [16](16-video-walkthrough-and-ui-reference.md); “no video” referred only to initial thread state.

## 1.2 Product goals

| ID | Goal | Measure |
| --- | --- | --- |
| G1 | **Emergent, legible social life** | Distinct agent personalities traceable to numeric traits; conversation topics vary across agents and seasons |
| G2 | **Consequence over chatter** | Every survival metric (hunger, coin, health, housing) is enforced by code, never by LLM goodwill |
| G3 | **Epistemic culture** | Hypotheses are created, transmitted, tested, confirmed, or fossilized as superstition; knowledge can go extinct |
| G4 | **Persistent history** | Chronicle, newspaper, house appearance, and inherited temperament reflect past events |
| G5 | **Interactive observation** | Operator watches 3D village in real time and injects interventions without restarting |
| G6 | **Sovereign, hardware-agnostic local operation** | Zero outbound calls; runs on user-owned hardware (a Mac for development, a single GPU box, or a Kubernetes cluster) with models reached over local HTTP; the source build used one DGX Spark |

## 1.3 Non-goals

- Playing a character inside the village (spectator + god mode only in v1).
- Realistic medieval historicity; invented natural laws are deliberately non-Earth science.
- Cloud deployment, multi-tenant hosting, or public internet exposure of the simulation API.
- Photorealistic graphics; stylized low-poly / textured 3D is sufficient.

## 1.4 Users

| Persona | Needs |
| --- | --- |
| Operator / builder | Start/pause/speed control, God-mode interventions, inspect any agent, view metrics and logs, tune parameters |
| Co-viewer (child in original build) | Watch villagers in 3D, read the weekly newspaper, follow favorite characters and their houses |
| Analyst / experimenter | Replay a season, compare runs under different "contrary incentives", export event logs |

## 1.5 Functional requirements

### FR-A — Simulation
- **FR-A1**: Simulate at least 130 concurrent agents without stalling, at configurable speed multiplier (1×, 10×, 60×, 600× per top bar), where 1× = 1 sim minute per wall second ([18](18-time-calendar-and-scheduling.md)). If compute cannot keep up, effective speed degrades and is displayed.
- **FR-A2**: Advance discrete simulation ticks (1 tick = 1 sim hour; 90-day seasons; 360-day year) with a 1-minute step loop for movement; each season changes weather, food availability, and travel risk.
- **FR-A3**: Enforce needs (hunger, warmth, rest, health, coin, housing) and scarcity in deterministic code.
- **FR-A4**: Model production chain charcoal → ore → smelting → tools/nails/spears with tool wear and material consumption.
- **FR-A5**: Model hazards: wolves, floods, sickness; allow council to authorize wolf hunts and levy taxes.
- **FR-A6**: Model life cycle: birth, aging, mating, child temperament inheritance with mutation, death, newcomers.
- **FR-A7**: Model housing state and visual modifiers (repaint, extension, wedding decor, death ribbon, decay).

### FR-B — Cognition
- **FR-B1**: Each agent has a stable numeric temperament vector plus dynamic mood, relationships, goals, and beliefs.
- **FR-B2**: Validated probability vectors for2–6 legal options; reference admitted-service100–200ms, whole cohort/queue deadline bounded. Domain calibration is evaluated, not assumed from English prompts.
- **FR-B3**: Conscience, emotion display, and belief inertia are computed in code using non-linear functions.
- **FR-B4**: Conversations (3–6 turns per request), newspaper, reports, and oracle lines are generated by the language model with strict schemas, validated by a grounding guard ([07 §7.11](07-inference-layer.md#711-prose-grounding-and-hallucination-guard)).
- **FR-B5**: If inference exceeds budget or fails, rule-based fallback picks a legal action and template dialogue is used; no tick is blocked indefinitely.
- **FR-B6**: Model selection is fully configurable by capability slot (`decision`, `dialogue`, `narrative`, `whisper`) via a declarative registry; any compatible local model (or rules/templates only) can be swapped at boot or hot-reloaded without changing simulation code.

### FR-C — Knowledge and culture
- **FR-C1**: World defines a pool of invented natural laws unknown to the base LLM (e.g., "fever herb only works if picked after rain"), 6–10 activated per seed, expressed in a data DSL over a closed fact vocabulary ([21](21-hidden-laws-and-hypothesis-engine.md)).
- **FR-C2**: Agents observe regularities during work/exploration and form true or false hypotheses.
- **FR-C3**: Hypotheses spread via conversations; believers run tests; evidence updates confidence; confirmed ideas become knowledge, disproved ideas may persist as superstition.
- **FR-C4**: Knowledge is stored on persons and can be lost when its last holder dies.
- **FR-C5**: Church and tavern provide different advice; a priest arrives as a scripted newcomer.
- **FR-C6**: Higher being emerges from forest-edge sightings, gains power from belief, answers at midnight before a new season if a worshipper is present, grants mixed blessings, and decays without worshippers.
- **FR-C7**: Every named source-story belief has a real material/action/control/outcome hook, including gout, left pendulum, full-moon bathing/pregnancy and shooting-star silence/business luck. Interrupted trials may judge partial remaining samples, visibly marked; no silent source-feature removal ([21](21-hidden-laws-and-hypothesis-engine.md)).

### FR-D — Presentation and control
- **FR-D1**: 3D WebGL2 view of the village with distinct, changing houses, weather/season visuals, and agent figures moving along paths.
- **FR-D2**: Agent inspector: profile, temperament, mood, needs, relationships, beliefs, recent actions, conversation log.
- **FR-D3**: Weekly village newspaper, monthly reports, chronicle (with descendant queries), council results, and knowledge catalog.
- **FR-D4**: God-mode controls: the 28 reference actions of [06 §6.5](06-world-systems.md#65-god-mode-interventions) (flood, stranger, festival, tax collector, angel/demon whispers as mood push only, etc.) plus v1.1 operator extensions (`set_season`, `grain_relief`, `place_altar`, `bless`, `curse`, `levy_tax`).
- **FR-D5**: Live updates over WebSocket with initial snapshot + delta events.
- **FR-D6**: Character portfolio sheet with four tabs (`Now / Essence / Knowledge / Life` in EN; `Teraz / Istota / Wiedza / Życie` in PL), quote, activity/feeling chips, Intentionality, Light/Shadow bars, affiliation/item/belief chips, and numeric need bars (Hunger, Energy, Loneliness, Thirst for knowledge, Boredom, Conscience).
- **FR-D7**: EN/PL chosen once **before creation**, all chrome/prose/templates follow it. No later switcher/per-viewer generation; existing-world mismatch rejected ([15](15-internationalization.md)).
- **FR-D8**: Unified place inspector for houses, venues (tavern/church), and workshops (smelter/mine) showing occupants, timed indoor conversations, passers-by, stock, recipe, and house history ([16-video-walkthrough-and-ui-reference.md](16-video-walkthrough-and-ui-reference.md)).
- **FR-D9**: God-mode catalog of 28 reference interventions across `Nature & Village`, `Fate`, `Special Figures`, `Angel & Demon`, and `Knowledge/Being` sections.
- **FR-A8**: Council-funded village festivals: garlands on houses, square feast, parade, games/races, and resulting gossip/chronicle ripples.
- **FR-A9**: Navigation: authoritative paths over a clearance grid guarantee villagers never enter buildings, stalls, wells, trees, rocks, or the river (except bridges) at any speed; agent–agent separation and wall sliding are client-side cosmetics ([18 §18.6](18-time-calendar-and-scheduling.md#186-movement-authoritative-cheap)).
- **FR-A10**: Economy and labor: farming (sowing/tending/harvest), roles with skills, markets with smoothed prices, integer-pfennig money with taxes and conserved coin, spoilage, and caravan trade ([20](20-economy-and-labor.md)).
- **FR-A11**: Action catalog: every decision is a situation with 2–6 legal options from a documented action catalog; a deterministic `RulePrior` policy always exists ([19](19-action-catalog-and-rule-policy.md)).

## 1.6 Non-functional requirements

| ID | Requirement | Target |
| --- | --- | --- |
| NFR-1 | Local-only execution | No API calls to external hosts; vendored models and generated textures on local disk |
| NFR-2 | Decision latency | p95 ≤ 200 ms per decision call (compiled Jeff) at ≤ 60×; effective deadline shrinks at 600× ([18 §18.4](18-time-calendar-and-scheduling.md#184-deadlines-and-asynchronous-results)) |
| NFR-3 | Conversation throughput | ~1,000 conversations/wall hour sustainable at 1× (≈ 400 per sim day); ≤ 6 s per conversation |
| NFR-4 | Simulation continuity | 99.9% of ticks complete within tick budget; fallback path never deadlocks |
| NFR-5 | Client frame rate | ≥ 30 fps on modest integrated GPU at 130 visible agents |
| NFR-6 | State durability | Same-transaction core checkpoint/hash. Uncommitted group+partial hour≤6h lost with inputs, not reconstructable; durable ack never lost. Genesis/every360 snapshots; SQLite/Postgres |
| NFR-7 | Reproducibility | Seeded RNG + `command_log` + `cognition_results` allow deterministic replay of a season, independent of speed ([18 §18.5](18-time-calendar-and-scheduling.md#185-determinism-contract)) |
| NFR-8 | Observability | Per-tick timing, inference queue depth, fallback rate, population and belief metrics |
| NFR-9 | Run language | Separate EN/PL runs complete for chrome/prose, same-language fallback, immutable language |

## 1.7 Constraints and assumptions

- **Hardware**: the source build ran on one NVIDIA DGX Spark (128 GB unified memory) shared with other services. **This design is hardware-agnostic**: the backend and frontend run anywhere Bun and a browser run; models are separate HTTP services placed per deployment profile (`mac-dev`, `gpu-box`, `k8s`; [11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)). Local `mac-dev` development runs the app in Docker Compose (`backend`, `frontend`, `postgres` for parity); because Docker on macOS has no Metal/GPU passthrough, LLM servers are reached remotely rather than containerized locally. Latency/throughput targets in this document are **reference-profile targets**; on slower hardware the same mechanisms (effective deadlines, fallback ladder, effective speed) degrade gracefully instead of failing. Memory must be budgeted explicitly wherever models share a pool.
- **Model availability and licensing**: any model must be obtainable locally and is reached through the `ModelAdapter` interface ([07](07-inference-layer.md)), so substitutes work and new models are onboarded with the conformance check. The project is **personal and non-commercial**; `Jeff-1.1-Qwen-4B` weights are CC BY-NC 4.0, which is acceptable under that scope and is flagged in the registry (`commercialUse: false`, `allowNonCommercial` policy) so a commercial-safe preset is one setting away ([07 §7.13](07-inference-layer.md#713-license-summary-of-referenced-models-verified-dec-2026-re-check-before-use)).
- **Bun + TypeScript** server and **Three.js/WebGL2 (`WebGLRenderer`)** client, matching the post; `WebGPURenderer` is optional/experimental ([17 §17.5](17-graphics-design.md#175-portability-webgl2-baseline-with-optional-webgpu)).
- **Time semantics**: simulation time is decoupled from wall clock so turbo speed is possible while inference stays bounded by real time. Canonical units: 1 step = 1 sim minute, 1 tick = 1 sim hour, season = 90 days, year = 360 days ([18](18-time-calendar-and-scheduling.md)).
- **Auth boundary**: local-only deployment; God mode still requires a shared operator token on localhost/LAN to avoid accidental triggering.
- **Persistence portability**: SQLite (default, single-box local file) and PostgreSQL (local or private-LAN server) are both supported behind one repository interface; replay hashes are backend-independent ([08-data-model.md](08-data-model.md)).

## 1.8 Glossary

| Term | Meaning |
| --- | --- |
| Tick | 1 sim hour; atomic rule step; state transitions are committed at tick boundaries |
| Step | 1 sim minute; authoritative movement/action arrivals, cosmetic prose playback |
| Season | 90-day period (spring/summer/autumn/winter) changing rules and triggering the midnight oracle; 4 seasons = 1 year = 360 days |
| Temperament | Stable numeric personality vector (curiosity, anxiety, sociability, stubbornness, ...) |
| Conscience | Dynamic non-linear restraint against antisocial acts |
| Felt emotion | Internal mood state; shown emotion is a noisy observation available to other agents |
| Belief inertia | Resistance of an established belief to small counter-evidence |
| Invented law | A hidden rule of this world, not present in the language model's pretraining knowledge |
| Hypothesis | Agent-level claim about cause and effect, true, false, or undecided |
| Knowledge | Person's evidence-based confirmation, possibly objectively wrong; actionable knowledge can die |
| Higher being | Emergent supernatural actor whose power tracks collective belief |
| Fallback | Deterministic rule/template used when model inference misses its deadline |
