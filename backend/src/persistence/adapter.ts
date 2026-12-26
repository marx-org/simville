import { SQL } from 'bun';
import { unlinkSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalJson, coreStateHash } from '../../../shared/src/determinism/hash.ts';
import { assertValidContract } from '../../../shared/src/validate.ts';
import { migrate } from './migrate.ts';
import type {
  AdapterOptions, Backend, CommandRow, CognitionResultRow, EventRow, PersistenceAdapter, TickFrame,
} from './types.ts';

export type { PersistenceAdapter, TickFrame } from './types.ts';
export type { AdapterOptions } from './types.ts';

type SqlClient = InstanceType<typeof SQL>;

const ADVISORY_LOCK_KEY = 7483021;

function normalizeInt8<T extends Record<string, any>>(row: T): T {
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === 'bigint') {
      if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(-Number.MAX_SAFE_INTEGER)) {
        throw new Error(`PERSISTENCE_ERROR: int8 ${key} exceeds 2^53`);
      }
      (row as Record<string, unknown>)[key] = Number(value);
    }
  }
  return row;
}

abstract class BaseAdapter implements PersistenceAdapter {
  readonly backend: Backend;
  readonly writer: SqlClient;
  readonly reader: SqlClient;
  protected leaseRelease: (() => Promise<void>) | null = null;

  constructor(protected readonly url: string, backend: Backend) {
    this.backend = backend;
    this.writer = new SQL(url, { bigint: backend === 'postgres' });
    this.reader = new SQL(url, { bigint: backend === 'postgres' });
  }

  abstract migrate(): Promise<void>;
  abstract acquireWriterLease(): Promise<() => Promise<void>>;
  abstract commit(frames: TickFrame[]): Promise<void>;
  abstract loadLatestCommitted(): Promise<{ core: CoreState; hash: string; durableTick: number }>;
  abstract loadSnapshot(tick?: number): Promise<CoreState | null>;
  abstract writeSnapshot(core: CoreState, hash: string, tick: number, engineVersion: string): Promise<void>;
  abstract readEventsAfter(seq: number, limit?: number): Promise<EventRow[]>;
  abstract readReplayInputs(fromTick: number, toTick: number): Promise<{ commands: CommandRow[]; cognition: CognitionResultRow[] }>;
  abstract queryPortfolio(agentId: AgentId, view: 'public' | 'operator'): Promise<AgentPortfolio>;
  abstract queryPlaceInspector(placeId: PlaceId): Promise<PlaceInspector>;

  async health(): Promise<{ ok: boolean; latencyMs: number }> {
    const start = performance.now();
    try {
      await this.reader`SELECT 1 AS ok`;
      return { ok: true, latencyMs: performance.now() - start };
    } catch {
      return { ok: false, latencyMs: performance.now() - start };
    }
  }

  async end(): Promise<void> {
    if (this.leaseRelease) await this.leaseRelease();
    await Promise.allSettled([this.writer.end(), this.reader.end()]);
  }}

class SqliteAdapter extends BaseAdapter {
  private lockPath: string;
  readonly sqlitePath: string;

  constructor(url: string) {
    super(url, 'sqlite');
    const filePath = resolve(url.replace(/^sqlite:\/\//, '').replace(/^sqlite:/, ''));
    this.sqlitePath = filePath;
    this.lockPath = filePath + '.writer.lock';
  }

  async migrate(): Promise<void> {
    await this.writer.unsafe('PRAGMA journal_mode = WAL');
    await migrate(this.writer, 'sqlite');
  }

  async acquireWriterLease(): Promise<() => Promise<void>> {
    if (this.leaseRelease) throw new Error('PERSISTENCE_ERROR: writer lease already held');
    if (existsSync(this.lockPath)) throw new Error('PERSISTENCE_ERROR: writer lease held by another writer');
    writeFileSync(this.lockPath, String(process.pid));
    this.leaseRelease = async () => {
      if (existsSync(this.lockPath)) unlinkSync(this.lockPath);
      this.leaseRelease = null;
    };
    return this.leaseRelease;
  }

  async commit(frames: TickFrame[]): Promise<void> {
    await this.writer.begin(async (tx) => {
      for (const frame of frames) await writeFrame(tx, frame);
    });
  }

  async loadLatestCommitted(): Promise<{ core: CoreState; hash: string; durableTick: number }> {
    const rows = (await this.reader`SELECT core_json, state_hash, tick FROM world WHERE id = ${1}`).map(normalizeInt8);
    if (rows.length === 0) throw new Error('PERSISTENCE_ERROR: no committed world');
    const row = rows[0]!;
    const core = JSON.parse(row.core_json) as CoreState;
    const hash = coreStateHash(core);
    if (hash !== row.state_hash) throw new Error('PERSISTENCE_ERROR: state_hash mismatch on load');
    return { core, hash, durableTick: row.tick };
  }

  async loadSnapshot(tick?: number): Promise<CoreState | null> {
    const rows = tick === undefined
      ? await this.reader`SELECT state_json, state_hash FROM snapshots ORDER BY tick DESC LIMIT 1`
      : await this.reader`SELECT state_json, state_hash FROM snapshots WHERE tick = ${tick}`;
    if (rows.length === 0) return null;
    const row = rows[0]!;
    const core = JSON.parse(row.state_json) as CoreState;
    if (coreStateHash(core) !== row.state_hash) throw new Error('PERSISTENCE_ERROR: snapshot hash mismatch');
    return core;
  }

  async writeSnapshot(core: CoreState, hash: string, tick: number, engineVersion: string): Promise<void> {
    assertValidContract('CoreState', core);
    await this.writer.begin(async (tx) => {
      const events = await tx`SELECT COALESCE(MAX(seq), 0) AS seq FROM events`;
      const commands = await tx`SELECT COALESCE(MAX(seq), 0) AS seq FROM command_log`;
      await tx`INSERT INTO snapshots (tick, event_seq, command_seq, cognition_watermark, state_json, state_hash, engine_version, created_at)
        VALUES (${tick}, ${normalizeInt8(events[0]!).seq}, ${normalizeInt8(commands[0]!).seq}, ${canonicalJson({ tick })}, ${canonicalJson(core)}, ${hash}, ${engineVersion}, ${new Date().toISOString()})`;
    });
  }

  async readEventsAfter(seq: number, limit = 100): Promise<EventRow[]> {
    const rows = (await this.reader`SELECT seq, tick, event_type, payload_json FROM events WHERE seq > ${seq} ORDER BY seq LIMIT ${limit}`).map(normalizeInt8);
    return rows.map((row: any) => ({
      id: `ev-${row.seq}`, frameTick: row.tick, phase: 0, ordinal: row.seq,
      type: row.event_type, payload: JSON.parse(row.payload_json),
    }));
  }

  async readReplayInputs(fromTick: number, toTick: number): Promise<{ commands: CommandRow[]; cognition: CognitionResultRow[] }> {
    const commands = (await this.reader`SELECT command_id, tick, step, ordinal, status, payload_hash, result_json, operator_id, command, payload_json
      FROM command_log WHERE tick BETWEEN ${fromTick} AND ${toTick} ORDER BY tick, ordinal`).map(normalizeInt8);
    const cognition = (await this.reader`SELECT request_id, slot, agent_id, request_tick, applied_tick, phase, ordinal, source, model_id, payload_json
      FROM cognition_results WHERE applied_tick BETWEEN ${fromTick} AND ${toTick} ORDER BY applied_tick, ordinal`).map(normalizeInt8);
    return {
      commands: commands.map((row: any) => ({
        commandId: row.command_id, tick: row.tick, step: row.step, ordinal: row.ordinal,
        status: row.status, payloadHash: row.payload_hash, result: JSON.parse(row.result_json),
        operatorId: row.operator_id, command: row.command, payload: JSON.parse(row.payload_json),
      })),
      cognition: cognition.map((row: any) => ({
        requestId: row.request_id, slot: row.slot, agentId: row.agent_id, requestTick: row.request_tick,
        appliedTick: row.applied_tick, phase: row.phase, ordinal: row.ordinal, source: row.source,
        modelId: row.model_id, payload: JSON.parse(row.payload_json),
      })),
    };
  }

  async queryPortfolio(agentId: AgentId, view: 'public' | 'operator'): Promise<AgentPortfolio> {
    const { core } = await this.loadLatestCommitted();
    return buildPortfolio(core, agentId, view);
  }

  async queryPlaceInspector(placeId: PlaceId): Promise<PlaceInspector> {
    const { core, durableTick } = await this.loadLatestCommitted();
    return buildPlaceInspector(core, placeId, durableTick);
  }
}

class PostgresAdapter extends BaseAdapter {
  private leaseClient: SqlClient | null = null;

  constructor(url: string) {
    super(url, 'postgres');
  }

  async migrate(): Promise<void> {
    await migrate(this.writer, 'postgres');
  }

  async acquireWriterLease(): Promise<() => Promise<void>> {
    if (this.leaseRelease) throw new Error('PERSISTENCE_ERROR: writer lease already held');
    // Dedicated pinned connection with pg_try_advisory_lock: a second writer fails fast instead of blocking.
    this.leaseClient = new SQL(this.url, { bigint: true, max: 1 });
    const rows = await this.leaseClient`SELECT pg_try_advisory_lock(${ADVISORY_LOCK_KEY}) AS locked`;
    if (!rows[0]?.locked) {
      await this.leaseClient.end();
      this.leaseClient = null;
      throw new Error('PERSISTENCE_ERROR: writer lease held by another writer');
    }
    this.leaseRelease = async () => {
      if (this.leaseClient) {
        await this.leaseClient`SELECT pg_advisory_unlock(${ADVISORY_LOCK_KEY})`;
        await this.leaseClient.end();
        this.leaseClient = null;
      }
      this.leaseRelease = null;
    };
    return this.leaseRelease;
  }

  async commit(frames: TickFrame[]): Promise<void> {
    await this.writer.begin(async (tx) => {
      for (const frame of frames) await writeFrame(tx, frame);
    });
  }

  async loadLatestCommitted(): Promise<{ core: CoreState; hash: string; durableTick: number }> {
    const rows = (await this.reader`SELECT core_json, state_hash, tick FROM world WHERE id = ${1}`).map(normalizeInt8);
    if (rows.length === 0) throw new Error('PERSISTENCE_ERROR: no committed world');
    const row = rows[0]!;
    const core = JSON.parse(row.core_json) as CoreState;
    const hash = coreStateHash(core);
    if (hash !== row.state_hash) throw new Error('PERSISTENCE_ERROR: state_hash mismatch on load');
    return { core, hash, durableTick: row.tick };
  }

  async loadSnapshot(tick?: number): Promise<CoreState | null> {
    const rows = tick === undefined
      ? await this.reader`SELECT state_json, state_hash FROM snapshots ORDER BY tick DESC LIMIT 1`
      : await this.reader`SELECT state_json, state_hash FROM snapshots WHERE tick = ${tick}`;
    if (rows.length === 0) return null;
    const row = rows[0]!;
    const core = JSON.parse(row.state_json) as CoreState;
    if (coreStateHash(core) !== row.state_hash) throw new Error('PERSISTENCE_ERROR: snapshot hash mismatch');
    return core;
  }

  async writeSnapshot(core: CoreState, hash: string, tick: number, engineVersion: string): Promise<void> {
    assertValidContract('CoreState', core);
    await this.writer.begin(async (tx) => {
      const events = await tx`SELECT COALESCE(MAX(seq), 0) AS seq FROM events`;
      const commands = await tx`SELECT COALESCE(MAX(seq), 0) AS seq FROM command_log`;
      await tx`INSERT INTO snapshots (tick, event_seq, command_seq, cognition_watermark, state_json, state_hash, engine_version, created_at)
        VALUES (${tick}, ${normalizeInt8(events[0]!).seq}, ${normalizeInt8(commands[0]!).seq}, ${canonicalJson({ tick })}, ${canonicalJson(core)}, ${hash}, ${engineVersion}, ${new Date().toISOString()})`;
    });
  }

  async readEventsAfter(seq: number, limit = 100): Promise<EventRow[]> {
    const rows = (await this.reader`SELECT seq, tick, event_type, payload_json FROM events WHERE seq > ${seq} ORDER BY seq LIMIT ${limit}`).map(normalizeInt8);
    return rows.map((row: any) => ({
      id: `ev-${row.seq}`, frameTick: row.tick, phase: 0, ordinal: row.seq,
      type: row.event_type, payload: JSON.parse(row.payload_json),
    }));
  }

  async readReplayInputs(fromTick: number, toTick: number): Promise<{ commands: CommandRow[]; cognition: CognitionResultRow[] }> {
    const commands = (await this.reader`SELECT command_id, tick, step, ordinal, status, payload_hash, result_json, operator_id, command, payload_json
      FROM command_log WHERE tick BETWEEN ${fromTick} AND ${toTick} ORDER BY tick, ordinal`).map(normalizeInt8);
    const cognition = (await this.reader`SELECT request_id, slot, agent_id, request_tick, applied_tick, phase, ordinal, source, model_id, payload_json
      FROM cognition_results WHERE applied_tick BETWEEN ${fromTick} AND ${toTick} ORDER BY applied_tick, ordinal`).map(normalizeInt8);
    return {
      commands: commands.map((row: any) => ({
        commandId: row.command_id, tick: row.tick, step: row.step, ordinal: row.ordinal,
        status: row.status, payloadHash: row.payload_hash, result: JSON.parse(row.result_json),
        operatorId: row.operator_id, command: row.command, payload: JSON.parse(row.payload_json),
      })),
      cognition: cognition.map((row: any) => ({
        requestId: row.request_id, slot: row.slot, agentId: row.agent_id, requestTick: row.request_tick,
        appliedTick: row.applied_tick, phase: row.phase, ordinal: row.ordinal, source: row.source,
        modelId: row.model_id, payload: JSON.parse(row.payload_json),
      })),
    };
  }

  async queryPortfolio(agentId: AgentId, view: 'public' | 'operator'): Promise<AgentPortfolio> {
    const { core } = await this.loadLatestCommitted();
    return buildPortfolio(core, agentId, view);
  }

  async queryPlaceInspector(placeId: PlaceId): Promise<PlaceInspector> {
    const { core, durableTick } = await this.loadLatestCommitted();
    return buildPlaceInspector(core, placeId, durableTick);
  }
}

export async function createPersistenceAdapter(options: AdapterOptions): Promise<PersistenceAdapter> {
  const { url, backend } = options;
  if (backend === 'sqlite') return new SqliteAdapter(url.startsWith('sqlite://') ? url : `sqlite://${url}`);
  if (backend === 'postgres') {
    if (!url.startsWith('postgres://') && !url.startsWith('postgresql://')) {
      throw new Error('PERSISTENCE_ERROR: postgres requires postgres:// URL');
    }
    return new PostgresAdapter(url);
  }
  throw new Error(`PERSISTENCE_ERROR: unknown backend ${String(backend)}`);
}

async function writeFrame(tx: SqlClient, frame: TickFrame): Promise<void> {
  const core = frame.core;
  assertValidContract('CoreState', core);
  if (coreStateHash(core) !== frame.stateHash) throw new Error('PERSISTENCE_ERROR: frame state_hash mismatch');
  const stock = Object.fromEntries(Object.entries(core.village.prices).map(([k]) => [k, 0])) as Record<ResourceId, number>;
  await tx`INSERT INTO world (id, seed, run_id, run_locale, core_json, engine_version, content_version,
      geometry_revision, law_version, calendar_offset_ticks, tick, step, weather, rng_state, treasury,
      stock_json, prices_json, altar_json, being_json, council_json, config_json, active_laws_json,
      chronicle_hash, state_hash, state_hash_tick)
    VALUES (${1}, ${core.seed}, ${core.runId}, ${core.runLocale}, ${canonicalJson(core)}, ${core.engineVersion},
      ${core.contentVersion}, ${core.geometryRevision}, ${core.lawVersion}, ${core.calendarOffsetTicks},
      ${frame.tick}, ${frame.step}, ${canonicalJson(core.weather)}, ${core.rngState}, ${core.village.treasury},
      ${canonicalJson(stock)}, ${canonicalJson(core.village.prices)}, ${canonicalJson(core.village.altar)},
      ${canonicalJson(core.village.being)}, ${canonicalJson(core.village.council)}, ${canonicalJson(core.effectiveRules)},
      ${canonicalJson(core.activeLawIds)}, ${core.chronicleFactsHash}, ${frame.stateHash}, ${frame.tick})
    ON CONFLICT (id) DO UPDATE SET core_json = excluded.core_json, tick = excluded.tick,
      state_hash = excluded.state_hash, state_hash_tick = excluded.state_hash_tick`;
  await projectCore(tx, core, frame.tick);
  for (const event of frame.events) {
    await tx`INSERT INTO events (tick, event_type, payload_json, created_at)
      VALUES (${event.frameTick}, ${event.type}, ${canonicalJson(event.payload)}, ${new Date().toISOString()})`;
  }
  for (const command of frame.commands) {
    const existing = await tx`SELECT payload_hash FROM command_log WHERE command_id = ${command.commandId}`;
    if (existing.length > 0) {
      if (existing[0]!.payload_hash !== command.payloadHash) {
        throw new Error(`COMMAND_ID_REUSED: ${command.commandId} was already applied with a different payload`);
      }
      continue;
    }
    await tx`INSERT INTO command_log (command_id, tick, step, ordinal, status, payload_hash, result_json, operator_id, command, payload_json)
      VALUES (${command.commandId}, ${command.tick}, ${command.step}, ${command.ordinal}, ${command.status},
        ${command.payloadHash}, ${canonicalJson(command.result)}, ${command.operatorId}, ${command.command}, ${canonicalJson(command.payload)})`;
  }
  for (const cog of frame.cognition) {
    await tx`INSERT INTO cognition_results (request_id, slot, agent_id, request_tick, applied_tick, phase, ordinal, source, model_id, payload_json)
      VALUES (${cog.requestId}, ${cog.slot}, ${cog.agentId}, ${cog.requestTick}, ${cog.appliedTick}, ${cog.phase},
        ${cog.ordinal}, ${cog.source}, ${cog.modelId}, ${canonicalJson(cog.payload)})
      ON CONFLICT (request_id) DO NOTHING`;
  }
}

async function projectCore(tx: SqlClient, core: CoreState, tick: number): Promise<void> {
  for (const [id, family] of Object.entries(core.families)) {
    await tx`INSERT INTO families (id, surname, founder_id, house_id, lineage_json)
      VALUES (${id}, ${family.surname}, ${family.founderId}, ${family.houseId}, ${canonicalJson([])})
      ON CONFLICT (id) DO UPDATE SET surname = excluded.surname, founder_id = excluded.founder_id, house_id = excluded.house_id`;
  }
  for (const [id, agent] of Object.entries(core.agents)) {
    await tx`INSERT INTO agents (id, core_json, kind, presence, visitor_until_frame, name, gender, profession_key,
        workplace_id, skills_json, age_years, natural_death_tick, infection_json, pregnancy_json, portrait_seed,
        status_dot, family_id, house_id, x, z, heading, action_json, path_json, temperament_json, needs_json,
        health, warmth, coin, hidden_coin, inventory_json, light, shadow, intentionality, recent_transgressions,
        felt_emotion, shown_emotion, current_activity, affiliations_json, supporter_count, opponent_count,
        achievements_json, items_json, observations_json, goals_json, next_decision_tick, alive, born_tick, died_tick)
      VALUES (${id}, ${canonicalJson(agent)}, ${agent.kind}, ${agent.presence}, ${agent.visitorUntilFrame},
        ${agent.name}, ${agent.gender}, ${agent.professionKey}, ${agent.workplaceId}, ${canonicalJson(agent.skills)},
        ${0}, ${agent.naturalDeathTick}, ${canonicalJson(agent.infection)}, ${canonicalJson(agent.pregnancy)},
        ${agent.portraitSeed}, ${agent.alive ? 'awake' : 'dead'}, ${agent.familyId}, ${core.families[agent.familyId!]?.houseId ?? null},
        ${agent.position.x}, ${agent.position.z}, ${agent.heading}, ${canonicalJson(agent.action)},
        ${canonicalJson(agent.path)}, ${canonicalJson(agent.temperament)}, ${canonicalJson(agent.needs)},
        ${agent.health}, ${agent.warmth}, ${agent.coin}, ${agent.hiddenCoin}, ${canonicalJson({})},
        ${agent.light}, ${agent.shadow}, ${agent.intentionality}, ${agent.recentTransgressions},
        ${agent.feltEmotion}, ${agent.shownEmotion}, ${null}, ${canonicalJson([])}, ${0}, ${0},
        ${canonicalJson([])}, ${canonicalJson([])}, ${canonicalJson(agent.observations)}, ${canonicalJson(agent.goals)},
        ${agent.nextDecisionTick}, ${agent.alive}, ${agent.bornTick}, ${agent.diedTick})
      ON CONFLICT (id) DO UPDATE SET core_json = excluded.core_json, alive = excluded.alive,
        died_tick = excluded.died_tick, coin = excluded.coin`;
  }
  for (const [id, place] of Object.entries(core.places)) {
    await tx`INSERT INTO places (id, core_json, kind, name_key, x, z, w, h, capacity, family_id, stock_json, recipe_key)
      VALUES (${id}, ${canonicalJson(place)}, ${place.kind}, ${place.nameKey}, ${place.position.x}, ${place.position.z},
        ${place.width}, ${place.depth}, ${place.capacity}, ${place.owner.kind === 'family' ? place.owner.id : null},
        ${canonicalJson({})}, ${place.recipeKey})
      ON CONFLICT (id) DO UPDATE SET core_json = excluded.core_json`;
  }
  for (const [id, house] of Object.entries(core.houses)) {
    await tx`INSERT INTO houses (place_id, core_json, heated_until_frame, level, tier, paint,
        wedding_decor_until_tick, death_ribbon_until_tick, festival_garland_until_tick, ash_ring, decay,
        nails_installed, trade_sign, ornament_key, condition_key, built_note_key)
      VALUES (${id}, ${canonicalJson(house)}, ${house.heatedUntilFrame}, ${house.level}, ${1}, ${house.paint},
        ${house.weddingDecorUntilTick}, ${house.deathRibbonUntilTick}, ${house.festivalGarlandUntilTick},
        ${false}, ${house.decay}, ${house.nailsInstalled}, ${null}, ${null}, ${null}, ${null})
      ON CONFLICT (place_id) DO UPDATE SET core_json = excluded.core_json`;
  }
  for (const [id, plot] of Object.entries(core.plots)) {
    await tx`INSERT INTO plots (id, core_json, place_id, owner_family_id, crop, phase, sown_tick, sign, moisture, health, tended)
      VALUES (${id}, ${canonicalJson(plot)}, ${plot.placeId}, ${plot.ownerFamilyId}, ${plot.crop}, ${plot.phase},
        ${plot.sownTick}, ${plot.sign}, ${plot.moisture}, ${plot.health}, ${plot.tended})
      ON CONFLICT (id) DO UPDATE SET core_json = excluded.core_json`;
  }
  for (const [id, item] of Object.entries(core.items)) {
    await tx`INSERT INTO items (id, core_json, owner_kind, owner_id, location_kind, location_id, quality,
        reservation_id, kind, owner_agent_id, place_id, durability)
      VALUES (${id}, ${canonicalJson(item)}, ${item.owner.kind}, ${item.owner.id}, ${item.location.kind}, ${item.location.id},
        ${item.quality}, ${item.reservationId}, ${item.kind}, ${item.owner.kind === 'agent' ? item.owner.id : null},
        ${item.location.kind === 'place' ? item.location.id : null}, ${item.durability})
      ON CONFLICT (id) DO UPDATE SET core_json = excluded.core_json`;
  }
  for (const rel of core.relationships) {
    await tx`INSERT INTO relationships (a, b, trust, affection, familiarity, debt, status, kinship, bereaved)
      VALUES (${rel.a}, ${rel.b}, ${rel.trust}, ${rel.affection}, ${rel.familiarity}, ${rel.debt}, ${rel.status},
        ${rel.kinship}, ${rel.bereaved})
      ON CONFLICT (a, b) DO UPDATE SET trust = excluded.trust, affection = excluded.affection,
        familiarity = excluded.familiarity, debt = excluded.debt`;
  }
  for (const [id, lot] of Object.entries(core.resourceLots)) {
    await tx`INSERT INTO resource_lots (id, resource, account_kind, account_id, quantity_subunits,
        harvested_tick, rain_tick_at_harvest, spoilage_carry, reservation_id)
      VALUES (${id}, ${lot.resource}, ${lot.account.kind}, ${lot.account.id}, ${lot.quantitySubunits},
        ${lot.harvestedTick}, ${lot.rainTickAtHarvest}, ${lot.spoilageCarry}, ${lot.reservationId})
      ON CONFLICT (id) DO UPDATE SET quantity_subunits = excluded.quantity_subunits`;
  }
  for (const [id, res] of Object.entries(core.reservations)) {
    await tx`INSERT INTO reservations (id, state_json) VALUES (${id}, ${canonicalJson(res)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, hypothesis] of Object.entries(core.hypotheses)) {
    await tx`INSERT INTO hypotheses (id, condition_json, outcome_json, direction, originator_id, truth_value,
        truth_law_version, created_tick, test_count, confirmations, refutations)
      VALUES (${hypothesis.id}, ${canonicalJson(hypothesis.condition)}, ${canonicalJson(hypothesis.outcome)},
        ${hypothesis.direction}, ${hypothesis.originatorId}, ${'unknown'}, ${core.lawVersion}, ${hypothesis.createdTick}, ${0}, ${0}, ${0})
      ON CONFLICT (id) DO UPDATE SET condition_json = excluded.condition_json, outcome_json = excluded.outcome_json`;
  }
  for (const [agentId, agent] of Object.entries(core.agents)) {
    for (const [hypId, record] of Object.entries(agent.knowledge)) {
      await tx`INSERT INTO agent_knowledge (agent_id, hypothesis_id, confidence, inertia, pressure, last_tick,
          contradictions, law_version, observed_test_ids_json, status, learned_tick, source_agent_id)
        VALUES (${agentId}, ${hypId}, ${record.confidence}, ${record.inertia}, ${record.pressure}, ${record.lastTick},
          ${record.contradictions}, ${record.lawVersion}, ${canonicalJson(record.observedTestIds)}, ${record.status},
          ${record.learnedTick}, ${record.sourceAgentId})
        ON CONFLICT (agent_id, hypothesis_id) DO UPDATE SET confidence = excluded.confidence`;
    }
  }
  for (const [id, trial] of Object.entries(core.pendingTrials)) {
    await tx`INSERT INTO pending_trials (id, hypothesis_id, tester_id, state_json)
      VALUES (${id}, ${trial.hypothesisId}, ${trial.testerId}, ${canonicalJson(trial)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, order] of Object.entries(core.marketOrders)) {
    await tx`INSERT INTO market_orders (id, owner_kind, owner_id, state_json)
      VALUES (${id}, ${order.owner.kind}, ${order.owner.id}, ${canonicalJson(order)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, trader] of Object.entries(core.traders)) {
    await tx`INSERT INTO traders (id, state_json) VALUES (${id}, ${canonicalJson(trader)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, interaction] of Object.entries(core.pendingInteractions)) {
    await tx`INSERT INTO pending_interactions (id, state_json) VALUES (${id}, ${canonicalJson(interaction)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, contract] of Object.entries(core.contracts)) {
    await tx`INSERT INTO work_contracts (id, state_json) VALUES (${id}, ${canonicalJson(contract)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, contract] of Object.entries(core.foodContracts)) {
    await tx`INSERT INTO food_contracts (id, family_id, state_json) VALUES (${id}, ${contract.familyId}, ${canonicalJson(contract)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, liability] of Object.entries(core.monetaryLiabilities)) {
    await tx`INSERT INTO monetary_liabilities (id, state_json) VALUES (${id}, ${canonicalJson(liability)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [agentId, estate] of Object.entries(core.estates)) {
    await tx`INSERT INTO estates (agent_id, state_json) VALUES (${agentId}, ${canonicalJson(estate)})
      ON CONFLICT (agent_id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, proposal] of Object.entries(core.householdProposals)) {
    await tx`INSERT INTO household_proposals (id, state_json) VALUES (${id}, ${canonicalJson(proposal)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const [id, care] of Object.entries(core.careRequests)) {
    await tx`INSERT INTO care_requests (id, state_json) VALUES (${id}, ${canonicalJson(care)})
      ON CONFLICT (id) DO UPDATE SET state_json = excluded.state_json`;
  }
  for (const event of core.activeEvents) {
    await tx`INSERT INTO hazards (logical_id, kind, start_tick, end_tick, severity, zone_json, resolution_json)
      VALUES (${event.id}, ${event.kind}, ${event.startFrame}, ${event.endFrame}, ${event.severity},
        ${canonicalJson({ placeIds: event.placeIds })}, ${null})`;
  }
  void tick;
}

function buildPortfolio(core: CoreState, agentId: AgentId, view: 'public' | 'operator'): AgentPortfolio {
  const agent = core.agents[agentId];
  if (!agent) throw new Error('PERSISTENCE_ERROR: unknown agent');
  const houseId = core.families[agent.familyId!]?.houseId ?? null;
  const chips = { key: 'chip.belief', params: {}, text: '' };
  const portfolio: AgentPortfolio = {
    id: agent.id,
    durableTick: core.time.tick,
    kind: agent.kind, presence: agent.presence, bodyApplicable: true,
    locale: core.runLocale,
    name: agent.name, gender: agent.gender, professionKey: agent.professionKey,
    profession: agent.professionKey,
    ageYears: Math.floor(-agent.bornTick / 8640), portraitUrl: '', statusDot: agent.alive ? 'awake' : 'dead',
    currentQuote: null, currentActivity: agent.action?.choice.actionId ?? null,
    shownEmotion: agent.shownEmotion,
    ...(view === 'operator' ? { feltEmotion: agent.feltEmotion } : {}),
    intentionality: agent.intentionality, light: agent.light, shadow: agent.shadow,
    health: agent.alive ? agent.health : null, warmth: agent.alive ? agent.warmth : null, coinPfennig: agent.coin,
    supporters: 0, opponents: 0,
    achievements: [], affiliations: [], items: [], beliefs: Object.entries(agent.knowledge).map(([id, record]) => ({
      ...chips, key: id, params: { confidence: record.confidence }, text: `${record.status} ${id}`,
    })),
    needs: agent.needs,
    tabs: {
      now: { activityKey: agent.professionKey, feelingKey: agent.shownEmotion, nearby: [] },
      essence: { temperament: Object.fromEntries(Object.entries(agent.temperament)) },
      knowledge: {
        held: [], testing: [], superstitions: [], confirmed: [],
        ...(view === 'operator' ? { truth: {} } : {}),
      },
      life: {
        family: Object.values(core.families).filter((f) => f.id === agent.familyId).map((f) => ({
          id: f.founderId!, name: f.surname, alive: true, presence: 'resident' as const, kind: 'villager' as const,
        })),
        houseId, chronicle: [],
        relationships: core.relationships.filter((r) => r.a === agentId || r.b === agentId).map((r) => r),
      },
    },
  };
  assertValidContract('AgentPortfolio', portfolio);
  return portfolio;
}

function villageStock(core: CoreState): Record<ResourceId, number> {
  const stock = Object.fromEntries(Object.keys(core.village.prices).map((k) => [k, 0])) as Record<ResourceId, number>;
  for (const lot of Object.values(core.resourceLots)) {
    if (lot.account.kind === 'village' && !lot.reservationId) stock[lot.resource] += lot.quantitySubunits;
  }
  return stock;
}

function buildPlaceInspector(core: CoreState, placeId: PlaceId, durableTick: number): PlaceInspector {
  const place = core.places[placeId];
  if (!place) throw new Error('PERSISTENCE_ERROR: unknown place');
  const occupants = Object.values(core.agents).filter((a) => a.alive &&
    core.families[a.familyId!]?.houseId === place.id && place.kind === 'house');
  const variant = place.kind === 'house' ? 'house'
    : ['tavern', 'market', 'church'].includes(place.kind) ? 'venue' : 'workshop';
  const inspector: PlaceInspector = {
    durableTick, locale: core.runLocale, variant,
    place: {
      id: place.id, kind: place.kind, name: place.nameKey, position: place.position,
      width: place.width, depth: place.depth, rotation: place.rotation, anchor: place.anchor,
      capacity: place.capacity, occupantIds: occupants.map((a) => a.id), closedUntilFrame: place.closedUntilFrame,
      stockUnits: villageStock(core),
    },
    occupants: occupants.map((a) => ({
      id: a.id, name: a.name, gender: a.gender, professionKey: a.professionKey, portraitSeed: a.portraitSeed,
      kind: a.kind, bodyApplicable: true, presence: a.presence, alive: a.alive,
      statusDot: a.alive ? 'awake' : 'dead', position: a.position, heading: a.heading, path: a.path,
      houseId: core.families[a.familyId!]?.houseId ?? null, activity: null, needs: a.needs,
      health: a.health, warmth: a.warmth, coinPfennig: a.coin, light: a.light, shadow: a.shadow,
      intentionality: a.intentionality, shownEmotion: a.shownEmotion, indoorPlaceId: null, knowledgeRevision: 0,
    })),
    passersBy: [], conversations: [],
    house: place.kind === 'house' && core.houses[place.id] ? {
      ...core.houses[place.id]!, ownerFamilyId: core.families[core.places[place.id]!.owner.kind === 'family'
        ? core.places[place.id]!.owner.id : '']?.id ?? null,
      position: place.position, capacity: place.capacity, tier: 1, ashRing: false,
      residentIds: occupants.map((a) => a.id), indoorIds: [],
    } : null,
    workers: [], recipeKey: place.recipeKey,
  };
  assertValidContract('PlaceInspector', inspector);
  return inspector;
}
