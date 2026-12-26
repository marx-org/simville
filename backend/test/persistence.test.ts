import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPersistenceAdapter, type PersistenceAdapter } from '../src/persistence/adapter.ts';
import { migrate } from '../src/persistence/migrate.ts';
import { SAMPLE_CORE, frameHash, makeTickFrame } from './fixtures.ts';

const SQLITE_DIR = mkdtempSync(join(tmpdir(), 'thecity-sqlite-'));
const sqliteUrl = `sqlite://${SQLITE_DIR}/test.db`;

const pgUrl = process.env['THECITY_TEST_PG'] ?? '';

describe('schema extraction and parity', () => {
  test('40 tables extracted from docs and dialects match logically', () => {
    const sqlite = readFileSync(join(import.meta.dir, '../migrations/sqlite/001_init.sql'), 'utf8');
    const pg = readFileSync(join(import.meta.dir, '../migrations/postgres/001_init.sql'), 'utf8');
    const sqliteTables = [...sqlite.matchAll(/CREATE TABLE (\w+)/g)].map((m) => m[1]!);
    const pgTables = [...pg.matchAll(/CREATE TABLE (\w+)/g)].map((m) => m[1]!);
    expect(sqliteTables).toHaveLength(40);
    expect(pgTables).toEqual(sqliteTables);
    const logical = (type: string) =>
      type.includes('BIGINT') || type.includes('INTEGER') ? 'integer'
      : type.includes('DOUBLE') || type.includes('PRECISION') || type.includes('REAL') ? 'real'
      : type.includes('BOOLEAN') ? 'integer'
      : type.includes('TIMESTAMPTZ') ? 'timestamp'
      : type.includes('TEXT') || type.includes('JSONB') ? 'text' : type.toLowerCase();
    for (const table of sqliteTables) {
      const cols = (sql: string) => {
        const m = sql.match(new RegExp(`CREATE TABLE ${table} \\(([\\s\\S]*?)\\n\\);`));
        if (!m) throw new Error(`missing table ${table}`);
        return m[1]!.split('\n').map((line) => line.trim()).filter((l) => l && !l.startsWith('--'))
          .map((line) => line.replace(/,$/, '').split(/\s+/))
          .filter(([name]) => name && !/^(PRIMARY|FOREIGN|CHECK|UNIQUE|CONSTRAINT)$/.test(name))
          .map(([name, type]) => ({ name, type: logical(type ?? '') }));
      };
      expect(cols(pg)).toEqual(cols(sqlite));
    }
  });
});

describe('SQLite persistence adapter', () => {
  let adapter: PersistenceAdapter;

  test('migrate creates 40 tables and records schema version', async () => {
    adapter = await createPersistenceAdapter({ url: sqliteUrl, backend: 'sqlite' });
    await adapter.migrate();
    const info = await adapter.reader`SELECT name FROM sqlite_master WHERE type = ${'table'}`;
    expect(info.filter((r: any) => !String(r.name).startsWith('sqlite_')).length).toBeGreaterThanOrEqual(41);
    const versions = await adapter.reader`SELECT version FROM schema_migrations`;
    expect(versions.map((v: any) => v.version)).toContain('001_init');
  });

  test('grouped commit persists state_hash and events atomically', async () => {
    const frame = makeTickFrame(1);
    await adapter.commit([frame]);
    const loaded = await adapter.loadLatestCommitted();
    expect(loaded.hash).toBe(frameHash(1));
    expect(loaded.durableTick).toBe(1);
    const events = await adapter.readEventsAfter(0);
    expect(events).toHaveLength(frame.events.length);
    expect(events[0]!.type).toBe('tick_committed');
  });

  test('reader isolation: open writer transaction invisible to reader', async () => {
    let insideSeen = -1;
    await adapter.writer.begin(async (tx) => {
      await tx`INSERT INTO reservations (id, state_json) VALUES (${'r-isolation'}, ${'{}'})`;
      const rows = await adapter.reader`SELECT id FROM reservations WHERE id = ${'r-isolation'}`;
      insideSeen = rows.length;
    });
    expect(insideSeen).toBe(0);
    const rows = await adapter.reader`SELECT id FROM reservations WHERE id = ${'r-isolation'}`;
    expect(rows.length).toBe(1);
  });

  test('writer lease prevents a second writer', async () => {
    const second = await createPersistenceAdapter({ url: sqliteUrl, backend: 'sqlite' });
    const release = await adapter.acquireWriterLease();
    await expect(second.acquireWriterLease()).rejects.toThrow();
    await release();
    const release2 = await second.acquireWriterLease();
    await release2();
  });

  test('VACUUM INTO backup on reader is consistent and restorable', async () => {
    const backup = join(SQLITE_DIR, 'backup.db');
    await adapter.reader.unsafe(`VACUUM INTO '${backup}'`);
    const restored = await createPersistenceAdapter({ url: `sqlite://${backup}`, backend: 'sqlite' });
    await restored.migrate();
    const loaded = await restored.loadLatestCommitted();
    expect(loaded.hash).toBe(frameHash(1));
  });

  test('snapshot round-trip and replay inputs', async () => {
    const { core, hash } = await adapter.loadLatestCommitted();
    await adapter.writeSnapshot(core, hash, 1, 'bun-test');
    const snap = await adapter.loadSnapshot(1);
    expect(snap).not.toBeNull();
    const inputs = await adapter.readReplayInputs(0, 1);
    expect(inputs.cognition.length).toBe(1);
    expect(inputs.commands).toHaveLength(0);
  });
});

describe('PostgreSQL parity', () => {
  test('runtime parity when THECITY_TEST_PG is provided', async () => {
    if (!pgUrl) {
      // Static dialect parity above always runs; runtime parity requires the CI Compose postgres service.
      expect(true).toBe(true);
      return;
    }
    const pg = await createPersistenceAdapter({ url: pgUrl, backend: 'postgres' });
    await pg.migrate();
    await pg.writer.unsafe('DELETE FROM events');
    await pg.writer.unsafe('DELETE FROM world');
    await pg.writer.unsafe('DELETE FROM cognition_results');
    await pg.writer.unsafe('DELETE FROM snapshots');
    await pg.commit([makeTickFrame(1)]);
    const loaded = await pg.loadLatestCommitted();
    expect(loaded.hash).toBe(frameHash(1));
    const events = await pg.readEventsAfter(0);
    expect(events).toHaveLength(1);
    await pg.end();
  });
});

describe('SQL locality', () => {
  test('no raw SQL outside the persistence adapter', () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((f: string) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? (f === 'node_modules' || f === 'generated' ? [] : walk(p)) : [p];
    });
    const offenders: string[] = [];
    for (const file of walk(join(import.meta.dir, '../src'))) {
      if (!file.endsWith('.ts')) continue;
      if (file.includes('persistence/')) continue;
      const src = readFileSync(file, 'utf8');
      if (/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE)\b/.test(src)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});

afterAll(() => {
  rmSync(SQLITE_DIR, { recursive: true, force: true });
});
void SAMPLE_CORE;
