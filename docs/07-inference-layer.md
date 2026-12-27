# 07 — Inference Layer and Configurable Model Registry

> **Design rule:** no model name appears in simulation code. The backend addresses **capability slots** (`decision`, `dialogue`, `narrative`, `whisper`), and a declarative registry maps each slot to any registered local model (or to pure rules). Swapping Jeff, Nemotron, Gemma, or a distilled model is a config change, not a code change.

## 7.1 Capability slots

| Slot | Capability | Input | Output | Typical latency |
| --- | --- | --- | --- | --- |
| `decision` | Choice probabilities | Villager profile + question + 2–6 legal options | `Record<OptionId, number>` summing to 1; **no prose** | 100–200 ms (Jeff compiled) |
| `dialogue` | One whole in-character **conversation** (3–6 turns) | Both participants' state, relationship, decided topic/hypothesis, scene, locale | `{"topic","turns":[{"speaker","quote","intent"}]}` | 0.8–6 s per conversation |
| `narrative` | Longer prose | Weekly digest, chronicle facts, monthly report, oracle context | Structured JSON per document type | 4–20 s |
| `whisper` | Display persuasion line | Persona, target, already-selected structured suggestion/nudge | Short line only; no executable mood/resource changes | 1–6 s |

Slots may share one model or use different ones. Any slot may be bound to `rules` / `templates`, i.e. no model at all. Deadlines are *effective* deadlines that shrink with simulation speed and cover the **whole fallback chain** ([18 §18.4](18-time-calendar-and-scheduling.md#184-deadlines-and-asynchronous-results)).

## 7.2 Provider adapters

InferenceGateway uses network adapters for **actual model servers**; rules/templates/noop are local built-ins. Models may run on same/private host or cluster; no hardware assumptions in simulation ([11](11-deployment-and-operations.md)).

```ts
interface ModelAdapter {
  readonly kind: 'jeff-http' | 'openai-chat' | 'openai-logprobs' | 'rules' | 'noop';
  infer(request: SlotRequest, signal: AbortSignal): Promise<SlotResult>;
  health(): Promise<{ ok: boolean; latencyMs?: number }>;
  capabilities(): Promise<ModelProbe>;     // used by the conformance check (§7.12)
}
```

| Adapter | How it obtains a decision | How it obtains prose | Examples |
| --- | --- | --- | --- |
| `jeff-http` | Jeff "System One" endpoint (`POST /v1/systemone`): one forward pass returns a probability per option | n/a | `Jeff-1.1-Qwen-4B` (CUDA GPU; see §7.2.1) |
| `openai-logprobs` | Any chat model behind an OpenAI-compatible server: ask for the option letter, read token `logprobs` for `A/B/C/D`, normalize. Requires the server to return logprobs (**support varies by server and version; the conformance check detects it**) | n/a | Nemotron, Gemma 4, Qwen, distilled models on vLLM / llama.cpp server / Ollama / LM Studio / MLX |
| `openai-chat` | n/a (or structured JSON choice) | `/v1/chat/completions` with strict JSON schema / grammar | Nemotron 3 Nano, Gemma 4, small local models, distilled dialogue model |
| `rules` | Deterministic `RulePrior` ([19](19-action-catalog-and-rule-policy.md)) | Template lines by topic + shown emotion + locale | Offline / zero-GPU / high-speed fallback / laptop dev |
| `noop` | invalid for decisions | Suppress display only; structured rules unchanged | Intentional presentation disable |

Only servers passing the **specific slot's conformance checks** can serve it; OpenAI-compatible transport alone does not guarantee decision logprobs, strict schemas or all slots. `rules`, `templates`, `structured-templates` and `noop` are built-in non-network adapters with no model endpoint/license requirement. Users are not locked to Jeff/Nemotron.

### 7.2.1 Jeff reference (verified against the upstream model card and repository, Dec 2026)

| Fact | Detail |
| --- | --- |
| Model | `jgeuter/Jeff-1.1-Qwen-4B` (backbone Qwen3.5-4B, LoRA merged + decision head, ≈ 9 GB in bf16). Larger siblings: Jeff-1.1-Medium (12B), -Qwen-27B, -Large (31B) |
| Serving | Repository `j-geuter/Jeff` (release `v1.3.0`), Python 3.12 + PyTorch + transformers, Docker image or `jeff-serve <model-folder> --host … --port 8013`. Needs an **NVIDIA GPU with CUDA 13 (driver R580+)**, ≥ 16 GB for the 4B model; **not usable on macOS**. The container needs no network (`--network none` works) |
| Endpoint | `POST /v1/systemone` with `{ state, model, questions }`; response `answers.<name>.probabilities` keyed by option |
| Question types | `choice` (probability per option), `noul` (yes/no), `score` (ordered levels). Head has 16 answer slots natively; up to 256 options via grouping; inputs ≤ 8,192 tokens. Concurrent requests are batched (`--max-batch`, default 32) |
| Latency | Model card: **0.049 s median per decision** on one H200 at batch size 1. Source post: ≈ 0.2 s with `--compile` on a DGX Spark. Use the conformance check to measure your own hardware |
| Options | `--compile` (faster forward pass, slower startup), `--reasoning off` (default; keep **off** for the sim: reasoning adds latency and tokens), `--commit` only affects `noul` |
| Licenses | **Code: Apache-2.0. Weights: CC BY-NC 4.0 (non-commercial)**; training data includes non-commercial sources (e.g. ToxicChat, ChaosNLI). This project is **personal / non-commercial**, so Jeff is the default decision model; the registry's `commercialUse: false` flag keeps the restriction visible and the boot-time `allowNonCommercial` policy (§7.3) is the switch |

**Request mapping**: compact profile in JSON state; criteria keys are stable **OptionIds** mapped to `{actionId,params}`. An ActionId alone is valid only when unique in that request. Multiple targets/recipes get distinct option IDs. No letter mapping for Jeff; logprobs adapters map letters to the same OptionIds. Upstream README/System One code confirms state+named questions+criteria→answers.probabilities; release-pinned fixtures still belong in contract tests.

```json
POST /v1/systemone
{
  "model": "Jeff-1.1-Qwen-4B",
  "state": {
    "profile": { "name": "Cäcilia Wolf", "age": 36, "profession": "night watchwoman" },
    "traits": { "curiosity": 0.62, "anxiety": 0.31, "sociability": 0.44, "stubbornness": 0.71 },
    "needs": { "hunger": 4, "energy": 35, "loneliness": 44, "curiosity": 16, "boredom": 14, "conscience": 32 },
    "light": 61, "shadow": 24, "intentionality": 58,
    "mood": { "felt": "calm", "shown": "calm" },
    "beliefs": [{ "claim": "fever herb works only after rain", "confidence": 0.82 }],
    "affiliations": ["Velt Haberkorn", "Selma Wendsrich"],
    "context": "night watch, rain stopped two hours ago, church bell rang, stranger at gate"
  },
  "questions": {
    "decision": {
      "type": "choice",
      "instructions": "Does she confront the merchant about the missing grain?",
      "criteria": {
        "confront_publicly": "confront him publicly",
        "report_to_council": "warn the council quietly",
        "keep_watch": "say nothing and keep watch",
        "search": "search his cart at midnight"
      }
    }
  }
}
```

Validate exact option-key set, finite nonnegative entries and positive sum; normalize once. HTTP/schema/timeout failure uses remaining chain budget. Jeff has upstream calibration, but the upstream card warns very different domains may need recalibration: v1 makes **no promise of calibrated medieval probabilities** from English prompts alone. Evaluate domain fixtures; optional later calibration needs a versioned benchmark and transform, not ad hoc live temperature changes.

## 7.3 Declarative model registry (`config/models.json`)

```json
{
  "version": 1,
  "policy": { "allowNonCommercial": true },
  "models": {
    "jeff-4b": {
      "adapter": "jeff-http",
      "endpoint": "http://127.0.0.1:8013",
      "modelId": "Jeff-1.1-Qwen-4B",
      "weights": "jgeuter/Jeff-1.1-Qwen-4B",
      "serve": "docker run --gpus device=0 -v <weights>:/model:ro -p 127.0.0.1:8013:8013 jeff /model --host 0.0.0.0 --port 8013 --compile",
      "license": { "id": "CC-BY-NC-4.0", "url": "https://huggingface.co/jgeuter/Jeff-1.1-Qwen-4B", "commercialUse": false, "codeLicense": "Apache-2.0" },
      "capabilities": ["decision"],
      "limits": { "maxContextTokens": 512, "deadlineMs": 200, "maxConcurrency": 12, "maxQueue": 96 },
      "promptProfile": "systemone-state-json"
    },
    "nemotron-30b": {
      "adapter": "openai-chat",
      "endpoint": "http://127.0.0.1:8112/v1",
      "modelId": "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-NVFP4",
      "serve": "vllm serve <modelId> --max-model-len 8192 --gpu-memory-utilization <from profile> --max-num-seqs <from profile>",
      "license": { "id": "NVIDIA-Nemotron-Open-Model-License", "url": "https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-nemotron-open-model-license/", "commercialUse": true, "notes": "outputs not claimed by NVIDIA; keep attribution notice when redistributing derivatives" },
      "capabilities": ["dialogue", "narrative", "whisper"],
      "limits": { "dialogueDeadlineMs": 6000, "narrativeDeadlineMs": 20000, "maxConcurrency": 4 },
      "promptProfile": "medieval-low-fantasy"
    },
    "gemma-4-26b": {
      "adapter": "openai-chat",
      "endpoint": "http://127.0.0.1:8113/v1",
      "modelId": "google/gemma-4-26B-A4B-it",
      "license": { "id": "Apache-2.0", "url": "https://ai.google.dev/gemma/apache_2", "commercialUse": true },
      "capabilities": ["dialogue", "narrative", "whisper"],
      "limits": { "dialogueDeadlineMs": 6000, "maxConcurrency": 4 },
      "promptProfile": "medieval-low-fantasy",
      "notes": "Mentioned in OP comment / thread reply as a creative-dialogue alternative to Nemotron"
    },
    "local-ollama": {
      "adapter": "openai-chat",
      "endpoint": "http://127.0.0.1:11434/v1",
      "modelId": "<any model pulled locally>",
      "license": { "id": "<per model>", "url": "<per model>", "commercialUse": "unknown" },
      "capabilities": ["dialogue", "narrative", "whisper"],
      "limits": { "dialogueDeadlineMs": 6000, "maxConcurrency": 2 },
      "promptProfile": "medieval-low-fantasy",
      "notes": "Typical laptop/Mac development entry (Ollama default port; LM Studio, llama.cpp server and MLX servers are configured the same way)"
    },
    "dialogue-distilled-4b": {
      "adapter": "openai-chat",
      "endpoint": "http://127.0.0.1:8114/v1",
      "modelId": "thecity-dialogue-lora-4b",
      "license": { "id": "<derived from base model + training data>", "commercialUse": "unknown" },
      "capabilities": ["dialogue", "whisper"],
      "limits": { "dialogueDeadlineMs": 1200, "maxConcurrency": 16 },
      "promptProfile": "distilled-dialogue",
      "notes": "Future single-purpose model distilled from inference_log"
    },
    "logprobs-decision": {
      "adapter": "openai-logprobs",
      "endpoint": "http://127.0.0.1:8112/v1",
      "modelId": "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-NVFP4",
      "license": { "id": "NVIDIA-Nemotron-Open-Model-License", "commercialUse": true },
      "capabilities": ["decision"],
      "limits": { "deadlineMs": 1200, "maxConcurrency": 4 },
      "promptProfile": "option-letters"
    }
  },
  "slots": {
    "decision": { "primary": "jeff-4b", "deadlineMs": 200, "tickFraction": 0.5, "fallbackChain": ["rules"] },
    "dialogue": { "primary": "nemotron-30b", "deadlineMs": 6000, "tickFraction": 1, "fallbackChain": ["gemma-4-26b", "templates"] },
    "narrative": { "primary": "nemotron-30b", "deadlineMs": 20000, "fallbackChain": ["gemma-4-26b", "structured-templates"] },
    "whisper": { "primary": "nemotron-30b", "deadlineMs": 6000, "tickFraction": 1, "fallbackChain": ["gemma-4-26b", "templates"] }
  },
  "routing": [
    { "when": { "slot": "dialogue", "event": "festival" }, "prefer": "dialogue-distilled-4b" }
  ]
}
```

Values such as `maxConcurrency` and vLLM memory flags are **hardware-dependent**: they come from the active **deployment profile** (`config/profiles/<name>.json`, [11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)) which overlays `models.json` limits. The model file itself stays hardware-neutral.

### Configuration mechanics

- **Environment overrides** for fast experiments: `THECITY_SLOT_DECISION`, `THECITY_SLOT_DIALOGUE`, `THECITY_SLOT_NARRATIVE`, `THECITY_SLOT_WHISPER` take precedence over `slots.*.primary`.
- **Validation**: model references/capabilities/adapters/licenses must match; built-in terminal names are resolved separately. Each active chain has a guaranteed rules/templates terminal; `noop` is only valid for intentionally silent prose slots, never decisions. Unknown commercialUse is logged and forbidden by commercial-safe policy. Endpoints require allowlisted scheme/host/**port**, private resolved addresses, no userinfo/redirects, checked on each new connection ([12](12-security-and-configuration.md)).
- **Hot reload**: atomically swap a validated revision at next tick boundary; persist revision/normalized configuration with the command. In-flight jobs retain old revision/context and freshness rules. Hot reload cannot change run language, schema or active law version. Precedence: defaults < model registry < deployment profile < explicit environment overrides < validated operator revision. Unavailable secondary models are skipped; don't start every configured fallback concurrently by default.
- **Shadow mode**: optional `shadow: "<model-id>"` on a slot — executes the alternative model asynchronously, logs both results to `inference_log` with `shadow=true`, commits the primary result only. Used to A/B Jeff vs `openai-logprobs`, or Nemotron vs Gemma 4, without changing the run.
- **Health-based degradation**: each model is probed (`health()` + rolling p95 latency + schema/calibration score). A model exceeding its deadline or error budget is temporarily skipped in favor of the next chain entry; recovery is automatic.
- **Per-locale profiles**: each model entry may specify `promptProfiles: { en: "...", pl: "..." }` for register and grammatical gender rules ([15-internationalization.md](15-internationalization.md)).

## 7.4 Example presets

| Preset | `decision` | `dialogue` | `narrative` | Purpose |
| --- | --- | --- | --- | --- |
| **Source parity** | `jeff-4b` | `nemotron-30b` | `nemotron-30b` | Matches the original post (needs an NVIDIA GPU box; personal/non-commercial because of Jeff) |
| **Commercial-safe** | `logprobs-decision` | `nemotron-30b` or `gemma-4-26b` | same | No non-commercial weights; set `allowNonCommercial: false` |
| **Gemma dialogue variant** | `jeff-4b` | `gemma-4-26b` | `gemma-4-26b` | Reflects OP comment / u/_Cromwell_ suggestion |
| **Distilled fast dialogue** | `jeff-4b` | `dialogue-distilled-4b` | `nemotron-30b` | Source post's "next up"; less fallback at high speed |
| **Laptop / Mac dev** | `rules` (or `logprobs-decision` on a local server that returns logprobs) | `local-ollama` or `templates` | `structured-templates` | No NVIDIA GPU; fast iteration and tests |
| **Single-server** | `logprobs-decision` | `gemma-4-26b` | `gemma-4-26b` | One vLLM process, `openai-logprobs` for decisions |
| **CPU-only / benchmark** | `rules` | `templates` | `structured-templates` | Zero GPU; determinism and tick-loop tests |
| **A/B experiment** | `jeff-4b` (shadow `logprobs-decision`) | `nemotron-30b` (shadow `gemma-4-26b`) | `nemotron-30b` | Compare probability calibration and dialogue quality on same seed |

## 7.5 Decision pipeline (shared across decision adapters)

```mermaid
flowchart TD
  A["Trigger: nextDecisionTick reached or need crosses threshold"] --> B["Assemble DecisionContext<br/>profile + temperament + needs + relationships + beliefs + local world"]
  B --> C["SituationBuilder: situation + 2-6 legal options (doc 19)"]
  C --> D["Adapter formats request<br/>jeff-http: JSON state + question + criteria<br/>openai-logprobs: A/B/C/D option letters"]
  D --> E["InferenceGateway: effective deadline + chain budget"]
  E -->|"probability vector"| F["Blend with RulePrior + categorical log-probability modifiers (doc 19 section 19.5)"]
  E -->|"all models failed/expired"| G["RulePrior fallback"]
  F --> H["Mask illegal options, renormalize, seeded dice roll"]
  G --> H
  H --> I["Emit DecisionResolved/DecisionFallback + ActionApplied"]
  I --> J["If action is social: enqueue dialogue generation"]
```

**Why probabilities rather than a single answer:** OP's rationale — *"as human acting based on their feelings, I can just use Jeff to handle the complex part as a decision model. After that, the spoken language."* Keeping randomness in the simulator makes choices reproducible from a seed plus logged `CognitionResult` events, regardless of which decision adapter is configured.

### Compact decision context (adapter-neutral, always English)

Questions and option texts come from the situation catalog ([19 §19.3](19-action-catalog-and-rule-policy.md#193-situations-the-question-builder)) and are always rendered in English regardless of UI locale, so decision calibration does not depend on locale (answers Q2 in [14](14-roadmap-and-open-questions.md)). Names stay proper nouns.


```
PROFILE: Cäcilia Wolf, 36, night watchwoman
TRAITS: curiosity=0.62 anxiety=0.31 sociability=0.44 stubbornness=0.71
STATE: hunger=4 energy=35 loneliness=44 curiosity=16 boredom=14 conscience=32
LIGHT=61 SHADOW=24 INTENTIONALITY=58
MOOD: calm (shown: calm)
BELIEFS: [fever_herb_after_rain: 0.82, merchant_brings_misfortune: 0.74]
AFFILIATIONS: [Velt Haberkorn, Selma Wendsrich, Rafael, Bartmaus]
CONTEXT: night watch, rain stopped two hours ago, church bell rang, stranger at gate
QUESTION: Does she confront the merchant about the missing grain?
OPTIONS:
  A) confront him publicly
  B) warn the council quietly
  C) say nothing and keep watch
  D) search his cart at midnight
```

`jeff-http` sends the same content as a JSON `state` + `questions` request (§7.2.1) and returns probabilities keyed by option id, e.g. `{"confront_publicly":0.21,"report_to_council":0.48,"keep_watch":0.27,"search":0.04}`.
`openai-logprobs` must recover **all legal option probabilities**, not just whatever happens to appear in top-k. Conformance checks tokenizer-specific letter/leading-space tokens and the first actual answer position (not a reasoning/prefix token). Use a supported constrained-choice path or sufficient explicit candidate scoring; if any candidate mass is unavailable, fail to rules rather than silently set it to zero. Record raw candidate mass **before** renormalization; a post-normalization “sum≥.95” test is meaningless. Pin server version/response fixtures; transport compatibility is not probability equivalence.

## 7.6 Language prompt contract

Input: speaker + listener portfolio summaries, shown emotion, relationship, affiliations, active belief chips, the **already-decided** topic/hypothesis ([21 §21.7](21-hidden-laws-and-hypothesis-engine.md#217-transmission)), scene, locale/register preset, and the last 2–4 turns between them. Output: strict JSON for **one conversation** of 3–6 turns `{"topic": "...", "turns": [{"speaker","quote","intent"}]}` with ≤ 160 characters per quote. Validated with a JSON grammar/repair pass plus the grounding guard in §7.11; failure → next fallback chain entry. A `templates` fallback produces the same shape.

- **No hidden law tables** in any prompt ([21 §21.8](21-hidden-laws-and-hypothesis-engine.md#218-secrecy-and-test-hooks)).
- **Angel/demon whispers** (Rafael / Bartmäus) are a `whisper` slot request plus a deterministic mood modifier on the listener; they cannot directly mutate world resources.
- All prompts and responses are logged to `inference_log` with `modelId`, `adapter`, `slot`, `locale`, `shadow`, `latencyMs`, and `fallback` flag. Results that change state are **additionally** stored in `cognition_results` (replay-critical, never pruned).

## 7.7 Fallback ladder

```mermaid
flowchart TD
  A["Slot request"] --> B{"Primary healthy & budget left?"}
  B -->|yes| C["Call primary with deadline"]
  B -->|no| N["Next entry in fallbackChain"]
  C -->|"valid result in time"| D["Commit result"]
  C -->|"timeout / malformed / error"| N
  N -->|"another model"| C
  N -->|"rules / templates / structured-templates"| F["Deterministic fallback"]
  F --> E["Emit DecisionFallback / DialogueTemplate event"]
  D --> G["Record prompt/response + latency + modelId"]
  E --> G
```

Fallbacks are a designed quality tier that keeps 130+ agents alive at 600× simulation speed. The `Übersicht` panel shows live per-slot model, fallback share, and latency.

**One budget for the whole chain.** The slot's *effective* deadline is a single budget shared by all hops: each hop gets the remaining time, a hop whose recent p95 exceeds the remaining budget is skipped, and the final `rules`/`templates` hop is synchronous and always succeeds ([18 §18.4](18-time-calendar-and-scheduling.md#184-deadlines-and-asynchronous-results)).

## 7.8 Budget math

Uses the canonical clock ([18](18-time-calendar-and-scheduling.md)): 1× = 1 sim minute per wall second, so a sim day = 24 wall minutes. Assumes ~600 decisions and ~400 conversations per sim day (≈ 1,000 conversations per wall hour at 1×, the source post's rate).

| Scenario | Load | Notes |
| --- | --- | --- |
| `jeff-4b` at 1× | 600 decisions / 1,440 s = 0.42 decisions/s × 0.05–0.2 s ≈ 0.02–0.08 concurrent | Idle most of the time (0.049 s median on H200 per model card; ≈ 0.2 s compiled on Spark per source post; measure yours) |
| `jeff-4b` at 60× | 25/s average but roughly25 **cohort arrivals** each second, cap12 |200ms total cohort deadline can cause substantial fallback; benchmark bursts, not just average concurrency |
| `jeff-4b` at 600× | 250 decisions/s ≈ 37 concurrent; effective deadline 50 ms | Mostly rules by design |
| `vllm-any-decision` (~1.2 s) | Needs explicit decision **slot** deadline override≥1200ms; model hop limit alone cannot enlarge200ms cohort | May serve some1×–10× requests; hour-boundary bursts can still cause high fallback with cap4; benchmark, no comfortable-average claim |
| `nemotron-30b` dialogue at 1× | 400 conversations/day × 6 s / 1,440 s ≈ 1.7 concurrent | Matches 1,000/h × 6 s |
| `nemotron-30b` dialogue at 10× | Capacity alone implies≥50–75% templates; phase offset/next-boundary freshness may force **100%** | No guaranteed model share at10× for a6s model |
| `nemotron-30b` dialogue at 60× | effective deadline 1 s < model latency ⇒ ≈ 100% template | Expected |
| `dialogue-distilled-4b` (target≤800ms, cap16) |10× average≈3.2 concurrent; at60× a burst may fit only early jobs before boundary | Improves10× substantially;60× quality depends on phase/admission latency, not average arithmetic |

Fallback share rises with speed by design; the tick loop never waits beyond the effective deadline. All concurrency caps are **per hardware profile**: single-user small-batch machines (e.g. DGX Spark) are best served with a low `--max-num-seqs` (the vLLM Spark guide uses 4), while a Kubernetes deployment with dedicated GPU pods can raise them. `thecity bench` ([11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)) measures the real numbers.

AI implementation: `backend/src/sim/decision-pipeline.ts`, `backend/src/sim/prose.ts`, `backend/src/inference/gateway.ts`, `backend/src/ops/distillation.ts`, `backend/src/ops/capture.ts`; trace tests: `backend/test/ai-core.test.ts` and `backend/test/distillation.test.ts`.

## 7.9 Distillation path (source post's "next up")

> **Licensing check before distilling:** Nemotron's license says NVIDIA claims no ownership of outputs and permits derivative works (keep the NOTICE attribution if redistributing); Gemma 4 is Apache-2.0. A model distilled from outputs of a *non-commercial* teacher would inherit that uncertainty, so record the teacher's license in the training manifest. Jeff is a decision model and is not a teacher for prose. This is a design note, not legal advice.

1. **Collection**: `inference_log` stores `{promptHash, systemPreamble, context, response, category, modelId, adapter, locale, latencyMs, tick}` — local only, fictional data.
2. **Filtering**: drop malformed JSON, fallback templates, duplicate contexts, repetitive lines.
3. **Dataset**: `(structured conversation context → complete turns JSON)` pairs, preserving3–6-turn slot contract. Hold out whole conversations/agent pairs and a season, not individual adjacent turns; oracle/whisper are separate datasets/heads.
4. **Training**: LoRA on a small local base (4B–8B class) with locale-aware register and JSON schema compliance.
5. **Evaluation**: schema pass rate, lexical diversity, topic adherence, en/pl parity, blind preference vs base Nemotron, latency ≤ 800 ms.
6. **Rollout**: add `dialogue-distilled-4b` to `models`, run `shadow` for one season, then switch `slots.dialogue.primary` — zero code changes.

## 7.10 Quality gates per registered model

| Capability | Metric | Gate |
| --- | --- | --- |
| `decision` | Authored discretionary fixtures: top1 agreement≥70%, RulePrior rank correlation≥.5; entropy>.6 bits/no option>85% on balanced multi-option discretionary cases |≥5,000 prompts; exclude forced/urgent survival from diversity gates. No in-world ground-truth probability claim/Brier calibration |
| `decision` | p95 latency | ≤ slot `deadlineMs` |
| `decision` | Illegal option rate | 0 (masking is code-side, still verified) |
| `dialogue` | Schema compliance (valid JSON, 3–6 turns, ≤ 160 chars/turn) | ≥ 99% after one repair pass |
| `dialogue` | Grounding (§7.11): named entities and numbers match context | ≥ 99% after guard; offenders replaced by template |
| `dialogue` | p95 latency | ≤ slot `deadlineMs` |
| `dialogue` | Diversity / repetition | TTR > 0.35; 0 duplicate consecutive quotes |
| `narrative` | Required sections present | 100% |
| `all` | Locale leakage (en/pl) | < 2% |

## 7.11 Prose grounding and hallucination guard

LLM prose must not contradict simulated facts (who died, what is in the granary, who is married). Because prose is display-only and never mutates state, the guard is *filtering*, not trust:

1. **Entity whitelist**: supplied canonical names and explicit inflected aliases are matched as entities, not every capitalized sentence-start word. Unknown entity references reject to template. Do not accept arbitrary stem matches that could name another person.
2. **Number check**: any numeral must appear in the structured digest/context (prices, counts, ages). Numbers outside it → reject.
3. **State claims**: protected birth/death/marriage/price/stock facts are rendered from structured templates. Free dialogue may express a supplied false belief/lie as such; it does not prove a world fact. Lexical contradiction checks are **heuristics**, not a semantic correctness guarantee; violations in evaluated cases reject to template.
4. **No state effect**: a quote that *sounds like* a hypothesis, vow, or deal does not create a hypothesis, marriage or transfer. Only simulator decisions do ([21 §21.4](21-hidden-laws-and-hypothesis-engine.md#214-generating-hypotheses)).
5. **Newspaper/obituaries** are generated from a structured digest with an explicit list of allowed names and numbers; sections without data are omitted rather than invented.
6. Rejection rates are metrics; repairs/retries share the original deadline, never another full budget. Schema validators are **per slot**: dialogue3–6 turns, whisper one≤160-character line, newspaper/report sections, oracle one line. Each has a same-run-language terminal template. Do not apply dialogue's turn count to whispers or reports.

## 7.12 Onboarding any model: the conformance check

Because the simulation is hardware- and vendor-agnostic, trying a new model must be cheap. `thecity model-check <model-id> --slot <slot>` runs against any registry entry (local, remote host on the allowlist, or in-cluster service) and prints a pass/fail report:

| Check | Applies to | Pass condition |
| --- | --- | --- |
| Reachability + health | all | `health()` ok; first-request warm-up time reported (JIT-heavy servers can need ~25 s on first call; the backend pre-warms, [11 §11.3](11-deployment-and-operations.md#113-startup-order)) |
| Logprobs availability | `openai-logprobs` | Every legal option recovered with verified token mapping/answer position; report raw candidate mass before normalization, missing options fail |
| Option stability | `decision` |50 balanced discretionary fixtures: top1≥70%, RulePrior rank≥.5, no option>85%; exclude forced survival/one-option cases |
| Schema compliance | prose slots | ≥99% valid under the **slot-specific** schema after one budgeted repair; evaluated grounding≥99%; same-language templates handle failures |
| Locale quality | prose slots | `en` and `pl` samples pass language-ID, diacritics, and leakage checks |
| Latency profile | all | p50/p95 at concurrency 1, 2, 4, 8; the report proposes `limits.maxConcurrency` and effective speed ceilings |
| Secret scan | all | Prompts built from fixtures contain no hidden-law ids/`truthValue` |
| License record | all | `license` object present; `commercialUse` consistent with `policy.allowNonCommercial` |

Passing models can be added to `models.json`, used in shadow mode first, then promoted by changing one slot binding. Failed checks produce actionable messages (for example "server did not return logprobs: use `openai-chat` for prose only and keep `rules` or Jeff for decisions").

## 7.13 License summary of referenced models (verified Dec 2026; re-check before use)

| Model | Weights license | Commercial use | Notes |
| --- | --- | --- | --- |
| Jeff-1.1-Qwen-4B (and siblings) | CC BY-NC 4.0 | **No** | Code is Apache-2.0; training data includes non-commercial sources |
| Qwen3.5-4B (Jeff's backbone) | Apache-2.0 | Yes | per Jeff model card |
| NVIDIA Nemotron 3 Nano 30B-A3B NVFP4 | NVIDIA Nemotron Open Model License (v. Dec 15, 2025) | Yes | Derivative works allowed; NVIDIA claims no ownership of outputs; include "Licensed by NVIDIA Corporation under the NVIDIA Nemotron Model License" notice when redistributing derivatives |
| Gemma 4 26B A4B (and NVFP4 builds) | Apache-2.0 (Gemma 4) | Yes | earlier Gemma versions used separate Gemma Terms of Use |
| FLUX.1 [dev] (textures) | FLUX.1 [dev] Non-Commercial License | Model: no | The license text permits using *generated outputs* for personal, scientific and commercial purposes; texture generation stays an offline build step ([11 §11.7](11-deployment-and-operations.md#117-build-time-assets-flux-textures)) |

The registry's `license` field and the `allowNonCommercial` policy make these restrictions machine-checkable.

## 7.14 Admission, replay, and prose isolation

Capacity is per **physical endpoint/server**, shared across dialogue/narrative/whisper/shadow aliases; slot caps alone must not oversubscribe a shared model. Priority: decisions, active dialogue/whisper, oracle, publications, optional shadow/reflection. Queue sizes are bounded per endpoint; queue time counts in the cohort/slot deadline. A model with cold/unknown latency gets only a bounded warm-up probe, not automatic rejection forever. Health/fallback telemetry separates admission rejection, timeout, schema failure and deliberately rules-only mode.

Only structured distributions/intents change state. Dialogue word count/intent strings/whisper wording/reflection never enter rules; WHISPER_RECEIVED uses canonical suggested-action ID/English template. Shadow writes no core IDs/RNG/results. Reserve primary admission capacity; shared GPU contention can still change primary latency/fallback, so **non-invasive performance comparison requires isolated endpoint/resources or offline replay of saved prompts**. Label shared-hardware shadow results contended, not guaranteed identical live runs. State-changing cognition retained for replay; prose logs prunable.

Async dialogue/whisper cap is additionally limited by **time remaining to the next boundary at dispatch**; the deadline table is an upper bound, not a full extra hour after phase6. If pacing changes and the next boundary arrives earlier, freshness wins and a template is published. Context truncation removes oldest memories/weakest beliefs first, never option IDs/preconditions/essential needs; use model's pinned tokenizer and context limit. Response body≤64KB; malformed/oversized response fails safely. Social action/status timing is fixed independently of words; playback can be suppressed after movement/death without undoing the already-recorded structured interaction.

**Slow-prose burst correction:** phase6 creates fixed structured interactions/prose descriptors; it does not dump17 six-second jobs into a6-second active queue. A presentation-only dispatcher spreads eligible slow-model jobs over the first80% of the hour at1× (≤32/frame), leaving a completion margin. Planned not-before time is not an active request; after release, queue+all hops share the slot deadline. At faster speeds, admit an early burst only if measured latency/capacity fits the next boundary; otherwise templates. Dispatching prebuilt display prompts during steps has no cognition/RNG/core effect. This makes≈1000 model conversations/wall hour at1× feasible rather than falsely applying Little's law to a17-job burst.

Slots own total deadlines; model limits are per-hop caps. Alternate logprobs/single-server presets explicitly set slots.decision.deadlineMs (e.g.1200); reference200ms target is Jeff-only, and tickFraction still caps the budget. Deadline/routing changes are versioned config commands, not hidden model-name special cases.

Endpoint convention: Jeff endpoint is server root, append `/v1/systemone`; OpenAI-style endpoint is API base (examples end `/v1`), append `/chat/completions` **once**, never `/v1/v1`. Health/capability probes are adapter-specific and bounded; no universal server health-path assumption. Registry `serve`, weights and license URLs are **informational/setup metadata**, never shell-executed/downloaded by backend or PUT /config/models. Operator starts pre-staged model infrastructure separately.

## 7.15 Normative registry shape

<!-- contract:models -->
```ts
type Slot = 'decision' | 'dialogue' | 'narrative' | 'whisper';
type BuiltinBinding = 'rules' | 'templates' | 'structured-templates' | 'noop';
interface ModelDefinition {
  adapter: 'jeff-http' | 'openai-chat' | 'openai-logprobs'; endpoint: string; modelId: string;
  license: { id: string; commercialUse: boolean | 'unknown'; url?: string; codeLicense?: string; notes?: string };
  capabilities: Slot[];
  limits: { maxConcurrency: number; maxQueue?: number; maxContextTokens?: number;
    deadlineMs?: number; dialogueDeadlineMs?: number; narrativeDeadlineMs?: number };
  promptProfile: string; promptProfiles?: Partial<Record<Locale, string>>; weights?: string; serve?: string; notes?: string;
}
interface SlotBinding {
  primary: string; fallbackChain: string[]; deadlineMs: number; tickFraction?: number; shadow?: string;
}
interface ModelRegistry {
  version: 1; policy: { allowNonCommercial: boolean }; models: Record<string, ModelDefinition>;
  slots: Record<Slot, SlotBinding>;
  routing?: { when: { slot: Slot; event: string }; prefer: string }[];
}
```

All referenced model IDs/builtins must resolve, capability matches, decision terminal rules/prose terminal same-language templates; noop only intentional silent prose. Model keys cannot collide with builtin names. Concurrency1..64/queue0..1024/context positive; deadline1..60000/tickFraction(0,1]. Routing event is from event catalog, not arbitrary expression/code. Registry revision is SHA-256 canonical normalized config excluding credentials/serve hints; invalid config leaves old revision/jobs unchanged. GET returns current revision plus redacted registry/health; PUT wrapper is ModelConfigInput(09), not two incompatible body shapes. This own-schema contract adds no provider-specific API.

## 7.16 Slot request/result contracts

<!-- contract:slot-messages -->
```ts
interface DecisionProfile {
  id: AgentId; name: string; kind: AgentCore['kind']; ageYears: number | null; profession: string;
  traits: Temperament; needs: Needs; shownEmotion: Emotion; ownFeltEmotion: Emotion;
  beliefs: { id: HypothesisId; claim: string; confidence: number }[];
  perceivedOthers: { id: AgentId; name: string; mood: Emotion; trust: number }[];
}
type SlotRequest = { slot: 'decision'; requestId: string; frame: FrameNo; locale: 'en';
  profile: DecisionProfile; question: string; options: { id: OptionId; label: string; value: ActionChoice | Resolution }[] }
  | { slot: 'dialogue' | 'whisper' | 'narrative'; requestId: string; frame: FrameNo; locale: Locale;
      purpose: 'conversation' | 'whisper' | 'weekly' | 'monthly' | 'oracle'; participantIds: AgentId[];
      topicKey: string; profiles: Omit<DecisionProfile, 'ownFeltEmotion'>[];
      facts: { templateKey: string; agentIds: AgentId[]; numbers: number[] }[];
      allowedNameAliases: Record<AgentId, string[]>; contextQuotes: string[] };
type SlotResult = { slot: 'decision'; probabilities: Record<OptionId, number> }
  | { slot: 'dialogue'; topic: string; turns: { speaker: AgentId; quote: string; intent: string }[] }
  | { slot: 'whisper'; quote: string }
  | { slot: 'narrative'; purpose: 'weekly' | 'monthly'; headline: string; sections: { key: string; body: string }[] }
  | { slot: 'narrative'; purpose: 'oracle'; quote: string }
  | { slot: 'dialogue' | 'whisper' | 'narrative'; disabled: true };
interface ModelProbe { modelId: string | null; serverVersion: string | null; capabilities: Slot[];
  logprobs: boolean; jsonSchema: boolean; maxContextTokens: number | null }
```

Decision options2..6/exact ID set, finite probabilities≥0/sum>0, normalize once; one legal option executes directly. Prose slot/purpose must match requested type; dialogue3..6 alternating supplied speakers/≤160 Unicode codepoints per quote/intent≤64; topic matches selected topicKey. Whisper/oracle one≤160-codepoint quote, never mood deltas. Weekly/monthly headline≤120/sections≤6/body≤2000 per section/only requested keys, no missing required headline. Profiles/facts are whitelisted projections, never raw CoreState/hidden laws/others' felt mood. Quoted prior turns≤4 enter only prose, not decision/goal/reflection state. Wrong schema/locale/entities/numbers→same-language template inside original chain budget. Context/call/response logged, no tools/executable payloads. Warm-up transport probe is separate from a real schema-compliant villager request.

Disabled result only from configured builtin noop, never model response. Noop suppresses words, not interaction/whisper/oracle existence/faith effects. Actual world oracle disable is explicit versioned RuleConfig.oracleEnabled=false, not absent/failed text. Zero-model templates preserve full simulation. Same display-only boundary as locale/turn-count isolation.
