# 12 — Security and Configuration

## 12.1 Security model

The app is a single-operator local simulation; threat model is accidental misuse on localhost/LAN, not public internet exposure.

| Control | Implementation |
| --- | --- |
| Network binding | Default `127.0.0.1` for backend, frontend, Jeff, vLLM (host ports published only on `127.0.0.1` in Compose; containers bind `0.0.0.0` on the private Compose network). LAN bind only with explicit `HOST=0.0.0.0`; **on LAN every route and the WebSocket require the token** |
| Host/Origin checks | Host allowlist, HTTP CORS and explicit WS upgrade Origin validation. Reject null/unapproved browser Origin; CLI without Origin requires token. CORS alone is not WS auth |
| Token transport | `Authorization: Bearer` for REST; WebSocket uses `Sec-WebSocket-Protocol` or an `auth` first frame, never a URL query ([09 §9.1](09-api-contract.md#91-authentication-and-exposure)); constant-time comparison; token rotation without restart via SIGHUP |
| Model endpoint allowlist | Allow scheme/host/port; forbid userinfo/redirects; validate all resolved addresses on each new connection. Private IP alone does not authorize arbitrary internal services |
| Operator-only data | `feltEmotion`, hypothesis `truthValue`, hidden-law ids, `inference_log` contents are served only with a token **and** `view=operator`; never on the public projection |
| Operator token | `OPERATOR_TOKEN` required for `POST /api/v1/sim/*`, `POST /api/v1/god/*`, and WS upgrade |
| No egress | Firewall/container policy blocks outbound traffic from backend and model processes; the local Compose network has no public egress and backend may reach only the allowlisted remote model endpoints and DB; model downloads happen only during setup |
| Rate limits | God-mode actions ≤ 10/minute (configurable; experiments may raise it); heavy reads (`/world`, newspaper) ≤ 60/minute |
| Idempotency | God actions carry a `commandId` (UNIQUE in `command_log`); retries return the stored result |
| Confirmation | Destructive God-mode actions (`flood`, `fire`, `plague`, `wolves`, `crop_failure`, `tax_collector`, `levy_tax`, `weaken_being`) require `confirm: true` payload + UI confirm dialog |
| Audit | Every external command written to `command_log` with tick, operator, payload |
| Input validation | All command payloads validated with Zod schemas; archetype/agent IDs checked against world state. Operator-supplied text (stranger names, titles) is length-limited and passed to prompts only inside delimited data fields |
| Prompt injection | Generated prose never enters decisions. Canonical/operator names/data are delimited; injection may bias legal probabilities/prose, never execute tools or bypass validated actions |
| Content safety | Non-graphic medieval setting; no sexual prose/graphic violence, especially involving children; family lifecycle described factually. Schema/length alone are not content-safety proof; evaluated violations use safe same-language templates |
| Static frontend | No bundled secrets; runtime token in sessionStorage. Generated/operator strings render as text, never innerHTML; self-only CSP/local assets; redact auth subprotocols/tokens/DB credentials from logs |

Explicit non-controls: villagers have no accounts, no PII, and no ability to execute tools or code. Model output never reaches an executor — only enumerated action IDs and prose strings.

## 12.2 Configuration reference

### Simulation

| Key | Default | Purpose |
| --- | --- | --- |
| `WORLD_SEED` | `thecity-001` | Deterministic PRNG seed |
| `TARGET_POPULATION` | `140` | Initial + migration target |
| `DEFAULT_SPEED` / `MAX_SPEED` | `1` / `600` | Speed multiplier; tick interval = `60000 / speed` ms ([18](18-time-calendar-and-scheduling.md)) |
| `SEASON_DAYS` | `90` | Sim days per season |
| `DAYS_PER_YEAR` | `360` | 4 seasons |
| `TICKS_PER_DAY` / `STEPS_PER_TICK` | `24` / `60` | Tick = 1 sim hour; step = 1 sim minute |
| `WALK_M_PER_STEP` | `2.5` | Authoritative walk speed (diorama scale) |
| `SPEEDS` | `1,10,60,600` | Selectable multipliers in top bar |
| `CAMERA_PRESETS` | `hoch,schräg,nah` | Elevation presets |
| `HUNGER_RATE{season}` | season table | Need drift |
| `MIN_ADULTS` | `70` | Emergence guard population floor |
| `RULE_BLEND` | `0.25` | λ blend of `RulePrior` into model probabilities ([19 §19.5](19-action-catalog-and-rule-policy.md#195-combining-model-output-with-code-order-of-operations)) |
| `MAX_DIALOGUE_LAG_TICKS` | `1` | Freshness window for async dialogue results |
| `PLOT_BASE_YIELD` | `1800` | Grain per plot per normal harvest ([20](20-economy-and-labor.md)) |
| `NEWCOMER_INTERVAL_DAYS` | `45` | Migration cadence |

### Inference (capability-slot registry)

All model choice lives in `config/models.json` (see full schema and presets in [07-inference-layer.md](07-inference-layer.md)). Nothing is hard-coded to a vendor or model name.

| Key | Default | Purpose |
| --- | --- | --- |
| `MODELS_CONFIG` | `/data/thecity/config/models.json` | Declarative model registry + slot routing + fallback chains |
| `THECITY_SLOT_DECISION` | from registry (`jeff-4b`) | Override primary model for `decision` slot |
| `THECITY_SLOT_DIALOGUE` | from registry (`nemotron-30b`) | Override primary model for `dialogue` slot |
| `THECITY_SLOT_NARRATIVE` | from registry (`nemotron-30b`) | Override primary model for `narrative` slot |
| `THECITY_SLOT_WHISPER` | from registry (`nemotron-30b`) | Override primary model for `whisper` slot |
| `DECISION_DEADLINE_MS` | `200` | Slot deadline; effective deadline = `min(this, 0.5 × tick interval)` |
| `DECISION_MAX_CONCURRENCY` | `12` | In-flight decision requests |
| `DIALOGUE_DEADLINE_MS` | `6000` | Slot deadline; effective deadline = `min(this, 1.0 × tick interval)` |
| `MODEL_ENDPOINT_ALLOWLIST` | explicit loopback host:port tuples |8013/8112/8113/8114/11434 on127.0.0.1; add aliases/private services explicitly; host-only rejected |
| `ALLOWED_HOSTS` | `127.0.0.1,localhost` | Accepted `Host` headers |
| `DIALOGUE_MAX_CONCURRENCY` | `4` reference | Shared physical endpoint capacity; profile overlay determines actual cap |
| `NEWSPAPER_DEADLINE_MS` | `20000` | Weekly issue deadline |
| `LOG_INFERENCE` | `true` | Log prompt/response pairs + `modelId`/`adapter`/`shadow` |
| `FALLBACK_ALERT_RATIO` | `0.6` | Alert threshold |
| `MODEL_HEALTH_INTERVAL_S` | `30` | Probe cadence for automatic chain degradation |

Supported adapters: `jeff-http`, `openai-logprobs` (any OpenAI-compatible local model as a decision model), `openai-chat` (vLLM / llama.cpp / Ollama / LM Studio), `rules`, `noop`. Any slot can be set to `rules` / `templates` for zero-GPU operation.

### Knowledge and faith

| Key | Default | Purpose |
| --- | --- | --- |
| `HIDDEN_LAWS_FILE` | `data/hidden_laws.json` | Versioned25-law pool,6–10 active; fixed default, logged optional seasonal mode ([21](21-hidden-laws-and-hypothesis-engine.md)) |
| `VOCABULARY_FILE` | `data/vocabulary.json` | Closed fact/outcome vocabulary |
| `TUNING_FILE` | `data/tuning.json` | Thresholds 0.2 / 0.55 / 0.7 / 0.85, z-test cutoffs, ε |
| `HYPOTHESIS_INERTIA_BASE` | `0.22` | Resistance to small nudges |
| `GOSSIP_TRANSMISSION_BASE` | `0.35` | Base chance to tell another agent |
| `ALTAR_GLOW_DENOMINATOR` | `0.6 * population` | Scales belief → glow |
| `ORACLE_WINDOW` | `midnight before each season` | Higher-being speech condition ([18 §18.1](18-time-calendar-and-scheduling.md#181-time-units)) |
| `BEING_FADE_TICKS` | `8640` (exactly 1 sim year) | Ticks without worshippers before vanishing |

### Localization

| Key | Default | Purpose |
| --- | --- | --- |
| `SUPPORTED_RUN_LOCALES` | `en,pl` | Creation-time languages |
| `RUN_LOCALE` | `en` | Stored at genesis; existing-world mismatch rejected |
| Template fallback | run language | No English fallback in Polish run; no switcher |

### Persistence

| Key | Default | Purpose |
| --- | --- | --- |
| `DB_BACKEND` | `sqlite` | `sqlite` or `postgres` |
| `DATABASE_URL` | `sqlite:///data/thecity/thecity.db` | `Bun.SQL` URL: `sqlite://<path>` or `postgres://user:pass@host:5432/thecity` |
| `PROFILE` | `mac-dev` | Deployment profile overlaying hardware-dependent limits ([11 §11.1](11-deployment-and-operations.md#111-deployment-profiles-and-budgeting)) |
| `ALLOW_NON_COMMERCIAL_MODELS` | `true` | Mirrors `policy.allowNonCommercial` in `models.json`; `false` rejects models whose license is non-commercial or unknown ([07 §7.3](07-inference-layer.md#73-declarative-model-registry-configmodelsjson)) |
| `DB_POOL_MAX` | `1` (SQLite) / `8` (Postgres) | Read pool size; simulation writer is always single-lease |
| `SNAPSHOT_EVERY_TICKS` | `360` plus genesis | Replay snapshots; no wall floor |
| `STATE_HASH_EVERY_TICKS` | `24` | Additional checkpoint; every durable group always hashed |
| `GROUP_COMMIT_MAX_TICKS` | `6` | Max ticks per transaction when interval < 250 ms |
| `SNAPSHOT_KEEP_HOURLY` | `72` | Hourly snapshot retention |
| `SNAPSHOT_KEEP_DAILY` | `30` | Daily snapshot retention |
| DB transport | loopback plaintext; verified TLS for remote LAN | No credentials over untrusted plaintext; model/API traffic uses private TLS/tunnel too |

Security note: PostgreSQL credentials come from env or a local secret file, never from bundled frontend assets; default bind stays on localhost. Single-writer advisory lock (`pg_advisory_lock`) prevents two backend processes from double-ticking the same world.

## 12.3 Tuning guide for "contrary incentives"

The post explicitly asks for ideas that force villagers to form their own opinions. Configuration levers to experiment with:

1. **Competing institutions**: raise church orthodoxy weight while priests and tavern rumors disagree on the same hypothesis.
2. **Scarcity spikes**: shorten winter food supply or increase tool wear → conflicting survival strategies (hoard vs share, hunt vs negotiate).
3. **Tax pressure**: council taxes fund winter stores but raise Shadow and resentment → cleavage between households.
4. Laws fixed by default; seasonal mode records versions, stops old recruitment and judges completed cases as partial without mixed evidence, then marks confirmation historical—not automatic confidence rewrite ([21](21-hidden-laws-and-hypothesis-engine.md)).
5. **Special strangers on opposing schedules**: angel and demon arriving in the same season produce polarized factions.
6. **Partial information**: shown emotion noise ↑ → more misreadings and reputational conflict.
7. **Localized moral framing**: English and Polish cultural register differences in proverbs and oaths can feed distinct dialogue without changing rules.

Supported levers need named validated config/data hooks, not arbitrary prose settings. Config precedence/versions live in [07](07-inference-layer.md). Independent RNG streams improve comparisons, but state-dependent eligibility still changes after interventions.

## 12.4 Resource and protocol limits

REST command≤64KB, model registry≤256KB, WS client frame≤16KB, IDs≤128chars, names≤80chars, list default50/max100, server queue1MB/socket, default20 viewers, same-tick world commands≤32. Rate by token/IP. REST/WS operator view requires token **and explicit view request**; token alone does not broaden public frames. TLS mandatory for non-loopback bearer tokens unless a secure tunnel supplies it. Token rotation reloads a local secret source, invalidates old auth and disconnects old authenticated sockets; never forward it to models.

CSP permits bundled assets/workers and configured backend HTTP/WS origins: ports3000/8080 are different origins, so blanket self-only connect would break the app. DB endpoints need private-host/port validation too; SQLite paths under DATA_DIR. No runtime CDN/weight/font/decoder downloads. Client abort does not prove remote GPU work stopped; keep bounded endpoint admission/server queues and open30s circuit after3 successive timeouts, probe one request before recovery.
