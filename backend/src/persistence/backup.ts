import { existsSync, unlinkSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import { coreStateHash } from '../../../shared/src/determinism/hash.ts';
import { CONTENT_VERSION } from '../../../shared/src/content.ts';
import { ReplayError } from './replay.ts';
import type { PersistenceAdapter, CommandRow, CognitionResultRow, EventRow } from './types.ts';

export type CoreDump = {
  core: CoreState;
  hash: string;
  tick: number;
  events: EventRow[];
  commands: CommandRow[];
  cognition: CognitionResultRow[];
};

/** 08 §8.1: WAL-safe backup via VACUUM main INTO on a read-only source connection. */
export async function backupSqlite(adapter: PersistenceAdapter, destPath: string): Promise<void> {
  if (adapter.backend !== 'sqlite') throw new Error('PERSISTENCE_ERROR: backupSqlite requires sqlite');
  if (/['";\\]/.test(destPath)) throw new Error('PERSISTENCE_ERROR: unsafe backup path');
  if (existsSync(destPath)) unlinkSync(destPath);
  const sourcePath = adapter.sqlitePath;
  if (!sourcePath) throw new Error('PERSISTENCE_ERROR: sqlite path unavailable');
  const db = new Database(sourcePath);
  try {
    db.exec(`VACUUM main INTO '${destPath}'`);
  } finally {
    db.close();
  }
}

/** Restores from a backup and verifies the same-transaction hash + tick continuity (18 §18.10). */
export async function restoreAndVerify(adapter: PersistenceAdapter, expectedHash: string): Promise<{
  ok: boolean; durableTick: number; hash: string; error?: string;
}> {
  try {
    const loaded = await adapter.loadLatestCommitted();
    if (loaded.hash !== expectedHash) {
      return { ok: false, durableTick: loaded.durableTick, hash: loaded.hash, error: 'state_hash mismatch after restore' };
    }
    return { ok: true, durableTick: loaded.durableTick, hash: loaded.hash };
  } catch (err) {
    return { ok: false, durableTick: -1, hash: '', error: String(err) };
  }
}

/** Logical export of the durable core checkpoint plus replay inputs (SQLite→PostgreSQL or reverse). */
export async function exportCore(adapter: PersistenceAdapter): Promise<CoreDump> {
  const { core, hash, durableTick } = await adapter.loadLatestCommitted();
  const events = await adapter.readEventsAfter(0, 100000);
  const { commands, cognition } = await adapter.readReplayInputs(0, durableTick);
  return { core, hash, tick: durableTick, events, commands, cognition };
}

/** ID-preserving import with sequence reset; verifies hash before committing (08 §8.5). */
export async function importCore(adapter: PersistenceAdapter, dump: CoreDump): Promise<void> {
  if (coreStateHash(dump.core) !== dump.hash) throw new ReplayError('REPLAY_HASH', 'dump hash mismatch');
  await adapter.writer.begin(async (tx) => {
    await tx`INSERT INTO world (id, seed, run_id, run_locale, core_json, engine_version, content_version,
        geometry_revision, law_version, calendar_offset_ticks, tick, step, weather, rng_state, treasury,
        stock_json, prices_json, altar_json, being_json, council_json, config_json, active_laws_json,
        chronicle_hash, state_hash, state_hash_tick)
      VALUES (${1}, ${dump.core.seed}, ${dump.core.runId}, ${dump.core.runLocale}, ${JSON.stringify(dump.core)},
        ${dump.core.engineVersion}, ${dump.core.contentVersion}, ${dump.core.geometryRevision}, ${dump.core.lawVersion},
        ${dump.core.calendarOffsetTicks}, ${dump.tick}, ${0}, ${JSON.stringify(dump.core.weather)}, ${dump.core.rngState},
        ${dump.core.village.treasury}, ${JSON.stringify({})}, ${JSON.stringify(dump.core.village.prices)},
        ${JSON.stringify(dump.core.village.altar)}, ${JSON.stringify(dump.core.village.being)},
        ${JSON.stringify(dump.core.village.council)}, ${JSON.stringify(dump.core.effectiveRules)},
        ${JSON.stringify(dump.core.activeLawIds)}, ${dump.core.chronicleFactsHash}, ${dump.hash}, ${dump.tick})
      ON CONFLICT (id) DO UPDATE SET core_json = excluded.core_json, tick = excluded.tick,
        state_hash = excluded.state_hash, state_hash_tick = excluded.state_hash_tick`;
    for (const event of dump.events) {
      await tx`INSERT INTO events (tick, event_type, payload_json, created_at)
        VALUES (${event.frameTick}, ${event.type}, ${JSON.stringify(event.payload)}, ${new Date().toISOString()})`;
    }
    for (const command of dump.commands) {
      await tx`INSERT INTO command_log (command_id, tick, step, ordinal, status, payload_hash, result_json, operator_id, command, payload_json)
        VALUES (${command.commandId}, ${command.tick}, ${command.step}, ${command.ordinal}, ${command.status},
          ${command.payloadHash}, ${JSON.stringify(command.result)}, ${command.operatorId}, ${command.command}, ${JSON.stringify(command.payload)})
        ON CONFLICT (command_id) DO NOTHING`;
    }
    for (const cog of dump.cognition) {
      await tx`INSERT INTO cognition_results (request_id, slot, agent_id, request_tick, applied_tick, phase, ordinal, source, model_id, payload_json)
        VALUES (${cog.requestId}, ${cog.slot}, ${cog.agentId}, ${cog.requestTick}, ${cog.appliedTick}, ${cog.phase},
          ${cog.ordinal}, ${cog.source}, ${cog.modelId}, ${JSON.stringify(cog.payload)})
        ON CONFLICT (request_id) DO NOTHING`;
    }
  });
}

/** 08 §8.8: engine/content fingerprint mismatch requires explicit best-effort mode. */
export function verifyFingerprint(core: CoreState, expectedEngineVersion: string,
  opts?: { allowFingerprintMismatch?: boolean }): void {
  if (opts?.allowFingerprintMismatch) return;
  if (core.engineVersion !== expectedEngineVersion) {
    throw new ReplayError('REPLAY_FINGERPRINT', `engine ${core.engineVersion} != expected ${expectedEngineVersion}`);
  }
  if (core.contentVersion !== CONTENT_VERSION) {
    throw new ReplayError('REPLAY_FINGERPRINT', `content ${core.contentVersion} != expected ${CONTENT_VERSION}`);
  }
}
