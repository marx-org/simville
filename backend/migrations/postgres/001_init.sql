-- Durable core checkpoint + transactional query projections -----------
CREATE TABLE world (
  id BIGINT PRIMARY KEY CHECK (id = 1),
  seed TEXT NOT NULL,
  run_id TEXT NOT NULL,
  run_locale TEXT NOT NULL CHECK(run_locale IN ('en','pl')),
  core_json TEXT NOT NULL,               -- canonical complete durable CoreState checkpoint
  engine_version TEXT NOT NULL,
  content_version TEXT NOT NULL,
  geometry_revision BIGINT NOT NULL,
  law_version BIGINT NOT NULL,
  calendar_offset_ticks BIGINT NOT NULL DEFAULT 0,
  tick BIGINT NOT NULL CHECK(tick >= 0),
  step BIGINT NOT NULL CHECK(step = 0),
  weather TEXT NOT NULL,
  rng_state TEXT NOT NULL,
  treasury BIGINT NOT NULL,            -- pfennig
  stock_json TEXT NOT NULL,             -- (canonical) Record<ResourceId, number>
  prices_json TEXT NOT NULL,            -- (canonical) pfennig
  altar_json TEXT NOT NULL,             -- (canonical)
  being_json TEXT NOT NULL,             -- (canonical)
  council_json TEXT NOT NULL,           -- (canonical) current agenda/rates
  config_json TEXT NOT NULL,            -- (canonical) effective tuning at this tick
  active_laws_json TEXT NOT NULL,       -- (canonical) ids of the activated hidden laws (never sent to models)
  chronicle_hash TEXT NOT NULL,         -- running hash chain over structured chronicle facts
  state_hash TEXT NOT NULL,             -- hash of core_json at this durable group boundary
  state_hash_tick BIGINT NOT NULL CHECK(state_hash_tick = tick)
);

CREATE TABLE families (
  id TEXT PRIMARY KEY,
  surname TEXT NOT NULL,
  founder_id TEXT,
  house_id TEXT,
  lineage_json TEXT NOT NULL            -- parents/children ids over time
);

CREATE TABLE agents (

  id TEXT PRIMARY KEY,
  core_json TEXT NOT NULL,               -- complete AgentCore, not derived view
  kind TEXT NOT NULL CHECK(kind IN ('villager','angel','demon')),
  presence TEXT NOT NULL CHECK(presence IN ('resident','departed')),
  visitor_until_frame BIGINT,
  name TEXT NOT NULL,
  gender TEXT NOT NULL,                 -- 'm' | 'f'
  profession_key TEXT NOT NULL,         -- locale-neutral, e.g. 'night_watchman'
  workplace_id TEXT,
  skills_json TEXT NOT NULL,            -- (canonical) Record<RoleId, number>
  age_years DOUBLE PRECISION NOT NULL,
  natural_death_tick BIGINT,
  infection_json TEXT,
  pregnancy_json TEXT,
  portrait_seed TEXT NOT NULL,
  status_dot TEXT NOT NULL,
  family_id TEXT,
  house_id TEXT,
  x DOUBLE PRECISION NOT NULL, z DOUBLE PRECISION NOT NULL, heading DOUBLE PRECISION NOT NULL,
  action_json TEXT,                     -- (canonical) current action, phase, destination, path progress
  path_json TEXT,                       -- (canonical) waypoint list (null when stationary)
  temperament_json TEXT NOT NULL,       -- (canonical)
  needs_json TEXT NOT NULL,             -- (canonical) hunger, energy, loneliness, curiosity, boredom, conscience
  health DOUBLE PRECISION NOT NULL CHECK(health BETWEEN 0 AND 100),
  warmth DOUBLE PRECISION NOT NULL CHECK(warmth BETWEEN 0 AND 100),
  coin BIGINT NOT NULL CHECK(coin >= 0),
  hidden_coin BIGINT NOT NULL CHECK(hidden_coin >= 0),
  inventory_json TEXT NOT NULL,         -- (canonical) consumable counts
  light DOUBLE PRECISION NOT NULL,
  shadow DOUBLE PRECISION NOT NULL,
  intentionality DOUBLE PRECISION NOT NULL,
  recent_transgressions DOUBLE PRECISION NOT NULL DEFAULT 0,
  felt_emotion TEXT NOT NULL,
  shown_emotion TEXT NOT NULL,
  current_activity TEXT,                -- derived ActionId or null
  affiliations_json TEXT NOT NULL,      -- (canonical) keys + target ids
  supporter_count BIGINT NOT NULL DEFAULT 0,
  opponent_count BIGINT NOT NULL DEFAULT 0,
  achievements_json TEXT NOT NULL,      -- (canonical) keys, e.g. 'crowned_tavern'
  items_json TEXT NOT NULL,             -- (canonical) worn charm keys
  observations_json TEXT NOT NULL,      -- canonical bounded witnessed-observation buffer
  goals_json TEXT NOT NULL,             -- (canonical)
  next_decision_tick BIGINT NOT NULL,
  alive BOOLEAN NOT NULL DEFAULT TRUE,
  born_tick BIGINT NOT NULL,
  died_tick BIGINT
);
CREATE INDEX idx_agents_alive ON agents(alive);
CREATE INDEX idx_agents_house ON agents(house_id);

CREATE TABLE places (
  id TEXT PRIMARY KEY,
  core_json TEXT NOT NULL,
  kind TEXT NOT NULL,                   -- house | tavern | church | smelter | forge | kiln | mine | bakery | market | well | altar | field | council_hall
  name_key TEXT NOT NULL,               -- catalog key or proper name
  x DOUBLE PRECISION NOT NULL, z DOUBLE PRECISION NOT NULL, w DOUBLE PRECISION NOT NULL, h DOUBLE PRECISION NOT NULL,
  capacity BIGINT NOT NULL DEFAULT 0,
  family_id TEXT,
  stock_json TEXT NOT NULL DEFAULT '{}',-- (canonical) workshop/venue stock
  recipe_key TEXT                       -- e.g. 'smelt_iron'; rendered from catalog
);

CREATE TABLE houses (

  place_id TEXT PRIMARY KEY,
  core_json TEXT NOT NULL,
  heated_until_frame BIGINT,
  level BIGINT NOT NULL DEFAULT 1,
  tier BIGINT NOT NULL DEFAULT 1,      -- "Stufe 4 - Stadthaus" -> tier 4
  paint TEXT NOT NULL,
  wedding_decor_until_tick BIGINT,
  death_ribbon_until_tick BIGINT,
  festival_garland_until_tick BIGINT,
  ash_ring BOOLEAN NOT NULL DEFAULT FALSE,
  decay DOUBLE PRECISION NOT NULL DEFAULT 0,
  nails_installed BIGINT NOT NULL DEFAULT 0,
  trade_sign TEXT,                      -- key, e.g. 'scales_merchant'
  ornament_key TEXT,                    -- e.g. 'festival_garlands'
  condition_key TEXT,                   -- e.g. 'very_good'
  built_note_key TEXT                   -- e.g. 'built_before_chronicle'
);

CREATE TABLE house_history (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  house_id TEXT NOT NULL,
  year BIGINT NOT NULL, day_of_year BIGINT NOT NULL,
  note_key TEXT NOT NULL,               -- e.g. 'shutters_repainted'
  params_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_house_history_house ON house_history(house_id, year, day_of_year);

CREATE TABLE plots (
  id TEXT PRIMARY KEY,
  core_json TEXT NOT NULL,
  place_id TEXT NOT NULL,
  owner_family_id TEXT,
  crop TEXT NOT NULL,
  phase TEXT NOT NULL,
  sown_tick BIGINT,
  sign TEXT,
  moisture DOUBLE PRECISION NOT NULL,
  health DOUBLE PRECISION NOT NULL,
  tended DOUBLE PRECISION NOT NULL
);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  core_json TEXT NOT NULL,
  owner_kind TEXT NOT NULL, owner_id TEXT NOT NULL,
  location_kind TEXT NOT NULL, location_id TEXT NOT NULL,
  quality TEXT NOT NULL CHECK(quality IN ('good','standard','poor')),
  reservation_id TEXT,
  kind TEXT NOT NULL,                   -- tool | axe | pick | hammer | bellows | spear
  owner_agent_id TEXT,
  place_id TEXT,
  durability DOUBLE PRECISION NOT NULL
);

CREATE TABLE relationships (
            -- directed: a regards b
  a TEXT NOT NULL, b TEXT NOT NULL,
  trust DOUBLE PRECISION NOT NULL, affection DOUBLE PRECISION NOT NULL,
  familiarity DOUBLE PRECISION NOT NULL, debt DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL,
  kinship TEXT NOT NULL DEFAULT 'none',
  bereaved BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (a, b)
);
CREATE INDEX idx_rel_a ON relationships(a);

CREATE TABLE hypotheses (
  id TEXT PRIMARY KEY,
  condition_json TEXT NOT NULL,         -- (canonical) FactPredicate
  outcome_json TEXT NOT NULL,           -- (canonical) Outcome
  direction TEXT NOT NULL,              -- raises | lowers
  originator_id TEXT NOT NULL,          -- agent id or 'tradition'
  truth_value TEXT NOT NULL,            -- operator cache only, unknown while pending; excluded from core
  truth_law_version BIGINT NOT NULL,
  created_tick BIGINT NOT NULL,
  test_count BIGINT NOT NULL DEFAULT 0,
  confirmations BIGINT NOT NULL DEFAULT 0,
  refutations BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE agent_knowledge (
  agent_id TEXT NOT NULL,
  hypothesis_id TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  inertia DOUBLE PRECISION NOT NULL,
  pressure DOUBLE PRECISION NOT NULL,
  last_tick BIGINT NOT NULL,
  contradictions BIGINT NOT NULL,
  law_version BIGINT NOT NULL,
  observed_test_ids_json TEXT NOT NULL,  -- personal evidence, not global confirmations
  status TEXT NOT NULL,                 -- held | testing | rejected | confirmed | superstition
  learned_tick BIGINT NOT NULL,
  source_agent_id TEXT,
  PRIMARY KEY (agent_id, hypothesis_id)
);

CREATE TABLE hypothesis_tests (

  id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  logical_id TEXT NOT NULL UNIQUE,
  law_version BIGINT NOT NULL,
  planned_t BIGINT NOT NULL, planned_c BIGINT NOT NULL,
  missing_t BIGINT NOT NULL, missing_c BIGINT NOT NULL,
  partial BOOLEAN NOT NULL ,
  stop_reason TEXT NOT NULL,
  result_json TEXT NOT NULL,             -- full typed TrialResult
  hypothesis_id TEXT NOT NULL,
  tester_id TEXT NOT NULL,
  tick BIGINT NOT NULL,
  witness_ids_json TEXT NOT NULL,
  treatment_n BIGINT NOT NULL, control_n BIGINT NOT NULL,
  treatment_hits BIGINT NOT NULL, control_hits BIGINT NOT NULL,
  verdict TEXT NOT NULL,                -- supported | refuted | inconclusive
  cost_json TEXT NOT NULL
);

CREATE TABLE resource_lots (
  id TEXT PRIMARY KEY,
  resource TEXT NOT NULL,
  account_kind TEXT NOT NULL, account_id TEXT NOT NULL,
  quantity_subunits BIGINT NOT NULL CHECK(quantity_subunits >= 0),
  harvested_tick BIGINT, rain_tick_at_harvest BIGINT,
  spoilage_carry DOUBLE PRECISION NOT NULL DEFAULT 0,
  reservation_id TEXT
);
CREATE TABLE pending_trials (
  id TEXT PRIMARY KEY,
  hypothesis_id TEXT NOT NULL, tester_id TEXT NOT NULL,
  state_json TEXT NOT NULL               -- canonical cases, costs, witnesses, deadline, lawVersion
);
CREATE TABLE market_orders (
  id TEXT PRIMARY KEY,
  owner_kind TEXT NOT NULL, owner_id TEXT NOT NULL,
  state_json TEXT NOT NULL               -- canonical side, resource, quantity, limit, escrow, expiry
);
CREATE TABLE traders (
  id TEXT PRIMARY KEY,
  state_json TEXT NOT NULL               -- stocks/purse/quota/contracts/arrival/departure
);
CREATE TABLE pending_interactions (
  id TEXT PRIMARY KEY,
  state_json TEXT NOT NULL               -- canonical participants, fixed social outcomes, request descriptors
);
CREATE TABLE reservations (id TEXT PRIMARY KEY, state_json TEXT NOT NULL);
CREATE TABLE work_contracts (id TEXT PRIMARY KEY, state_json TEXT NOT NULL);
CREATE TABLE food_contracts (id TEXT PRIMARY KEY, family_id TEXT NOT NULL, state_json TEXT NOT NULL);
CREATE TABLE monetary_liabilities (id TEXT PRIMARY KEY, state_json TEXT NOT NULL);
CREATE TABLE estates (agent_id TEXT PRIMARY KEY, state_json TEXT NOT NULL);
CREATE TABLE household_proposals (id TEXT PRIMARY KEY, state_json TEXT NOT NULL);
CREATE TABLE care_requests (id TEXT PRIMARY KEY, state_json TEXT NOT NULL);

CREATE TABLE council_sessions (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  logical_id TEXT NOT NULL UNIQUE,
  tick BIGINT NOT NULL,
  agenda_json TEXT NOT NULL,            -- (canonical) motions
  outcome_json TEXT NOT NULL
);
CREATE TABLE council_votes (

  session_id BIGINT NOT NULL,
  motion_key TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  vote TEXT NOT NULL,                   -- for | against | abstain
  submitted BOOLEAN NOT NULL,           --missing ballot never counts for quorum
  PRIMARY KEY (session_id, motion_key, agent_id)
);

CREATE TABLE hazards (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  logical_id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,                   -- wolves | flood | sickness | fire
  start_tick BIGINT NOT NULL,
  end_tick BIGINT,
  severity DOUBLE PRECISION NOT NULL,
  zone_json TEXT NOT NULL,
  resolution_json TEXT
);

-- Chronicle & newspaper: structured facts (hashed chain) + per-locale prose (not hashed)
CREATE TABLE chronicle (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  logical_id TEXT NOT NULL UNIQUE,
  tick BIGINT NOT NULL,
  year BIGINT NOT NULL, day_of_year BIGINT NOT NULL,
  kind TEXT NOT NULL,                   -- arrival | note | birth | death | marriage | vote | oracle | discovery | disaster | festival | dispute
  facts_json TEXT NOT NULL,             -- (canonical) {template, params, agentIds, numbers}
  agent_ids_json TEXT NOT NULL
);
CREATE INDEX idx_chronicle_tick ON chronicle(tick DESC);
CREATE TABLE chronicle_text (

  chronicle_id BIGINT NOT NULL,
  locale TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  generated BOOLEAN NOT NULL,           -- 1 model, 0 template
  PRIMARY KEY (chronicle_id, locale)
);

CREATE TABLE newspaper (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  year BIGINT NOT NULL, day_of_year BIGINT NOT NULL,
  digest_json TEXT NOT NULL             -- structured digest the prose was generated from
);
CREATE TABLE newspaper_text (

  issue_id BIGINT NOT NULL,
  locale TEXT NOT NULL,
  headline TEXT NOT NULL,
  sections_json TEXT NOT NULL,
  generated BOOLEAN NOT NULL,           -- 1 model, 0 rule fallback / structured
  PRIMARY KEY (issue_id, locale)
);

-- Conversations (retained: power inspectors, portfolio, distillation) -----------------
CREATE TABLE conversations (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  logical_id TEXT NOT NULL UNIQUE,
  tick BIGINT NOT NULL,
  start_step BIGINT NOT NULL,          -- minute within the tick
  place_id TEXT,
  topic TEXT,
  hypothesis_id TEXT,
  locale TEXT NOT NULL,
  source TEXT NOT NULL,                 -- model | template
  model_id TEXT,
  participants_json TEXT NOT NULL
);
CREATE INDEX idx_conv_tick ON conversations(tick);
CREATE TABLE conversation_turns (
  conversation_id BIGINT NOT NULL,
  idx BIGINT NOT NULL,
  sim_minute_offset BIGINT NOT NULL,
  speaker_id TEXT NOT NULL,
  quote TEXT NOT NULL,
  intent TEXT,
  shown_emotion TEXT,
  PRIMARY KEY (conversation_id, idx)
);

CREATE TABLE agent_quote (              -- presentation: latest quote per agent and locale
  agent_id TEXT NOT NULL,
  locale TEXT NOT NULL,
  text TEXT NOT NULL,
  tick BIGINT NOT NULL,
  PRIMARY KEY (agent_id, locale)
);

-- Optional per-agent memory stream (doc 04 section 4.11) --------------------------------
CREATE TABLE agent_memory (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  agent_id TEXT NOT NULL,
  tick BIGINT NOT NULL,
  kind TEXT NOT NULL,
  summary_json TEXT NOT NULL,           -- (canonical) structured, never free-form world truth
  importance DOUBLE PRECISION NOT NULL
);
CREATE INDEX idx_memory_agent ON agent_memory(agent_id, tick DESC);

-- Logs -------------------------------------------------------------------------------------
CREATE TABLE events (
  seq BIGINT GENERATED BY DEFAULT AS IDENTITY,
  tick BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_events_tick ON events(tick);
CREATE INDEX idx_events_type ON events(event_type, tick);

CREATE TABLE inference_log (
            -- prunable after distillation, keep >= 1 season
  seq BIGINT GENERATED BY DEFAULT AS IDENTITY,
  tick BIGINT NOT NULL,
  request_id TEXT NOT NULL,
  slot TEXT NOT NULL,
  model_id TEXT NOT NULL,
  adapter TEXT NOT NULL,
  locale TEXT NOT NULL,
  shadow BOOLEAN NOT NULL DEFAULT FALSE,
  agent_id TEXT,
  prompt_json TEXT NOT NULL,
  response_json TEXT,
  latency_ms BIGINT NOT NULL,
  fallback BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE cognition_results (        -- replay-critical, never pruned
  request_id TEXT PRIMARY KEY,
  slot TEXT NOT NULL,
  agent_id TEXT,
  request_tick BIGINT NOT NULL,
  applied_tick BIGINT NOT NULL,
  phase BIGINT NOT NULL CHECK(phase BETWEEN 0 AND 11),
  ordinal BIGINT NOT NULL CHECK(ordinal >= 0),
  source TEXT NOT NULL,                 -- model | fallback
  model_id TEXT,
  payload_json TEXT NOT NULL            -- (canonical) probabilities, conversation turns, narrative digest id, etc.
);
CREATE INDEX idx_cog_applied ON cognition_results(applied_tick);

CREATE TABLE command_log (
  seq BIGINT GENERATED BY DEFAULT AS IDENTITY,
  command_id TEXT NOT NULL UNIQUE,      -- client-supplied idempotency key
  tick BIGINT NOT NULL,                -- tick boundary at which it was applied
  step BIGINT NOT NULL DEFAULT 0,      -- step boundary for scheduler-only controls
  ordinal BIGINT NOT NULL,
  status TEXT NOT NULL,                 -- applied | rejected (queued receipts are not durable yet)
  payload_hash TEXT NOT NULL,
  result_json TEXT NOT NULL,
  operator_id TEXT NOT NULL,
  command TEXT NOT NULL,
  payload_json TEXT NOT NULL
);

CREATE TABLE snapshots (                -- both backends
  tick BIGINT PRIMARY KEY,
  event_seq BIGINT NOT NULL,           -- events watermark
  command_seq BIGINT NOT NULL,
  cognition_watermark TEXT NOT NULL,    -- stable request/ordinal checkpoint
  state_json TEXT NOT NULL,             -- canonical JSON of CoreState
  state_hash TEXT NOT NULL,
  engine_version TEXT NOT NULL,         -- bun version + git sha + detmath version
  created_at TEXT NOT NULL
);
