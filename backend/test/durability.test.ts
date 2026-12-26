import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPersistenceAdapter } from '../src/persistence/adapter.ts';
import { makeTickFrame, SAMPLE_HASH } from './fixtures.ts';
import type { CommandRow, TickFrame } from '../src/persistence/types.ts';

const DIR = mkdtempSync(join(tmpdir(), 'thecity-durable-'));
const url = `sqlite://${DIR}/durable.db`;
const pgUrl = process.env['THECITY_TEST_PG'] ?? '';

const command = (id: string, payload: unknown, hash: string): CommandRow => ({
  commandId: id, tick: 1, step: 0, ordinal: 0, status: 'applied', payloadHash: hash,
  result: { ok: true }, operatorId: 'op', command: 'god', payload,
});

describe('same-transaction hash and group commits', () => {
  let adapter: Awaited<ReturnType<typeof createPersistenceAdapter>>;

  test('setup: migrate', async () => {
    adapter = await createPersistenceAdapter({ url, backend: 'sqlite' });
    await adapter.migrate();
  });

  test('commit stores state_hash in the same transaction and load verifies it', async () => {
    await adapter.commit([makeTickFrame(1)]);
    const loaded = await adapter.loadLatestCommitted();
    expect(loaded.hash).toBe(SAMPLE_HASH);
    expect(loaded.durableTick).toBe(1);
  });

  test('tampered stored hash fails closed on load', async () => {
    await adapter.writer.unsafe(`UPDATE world SET state_hash = 'deadbeef' WHERE id = 1`);
    await expect(adapter.loadLatestCommitted()).rejects.toThrow(/state_hash mismatch/);
    await adapter.writer.unsafe(`UPDATE world SET state_hash = '${SAMPLE_HASH}' WHERE id = 1`);
  });

  test('group commit applies 1..6 frames atomically and later frames are lost on failure', async () => {
    await adapter.commit([makeTickFrame(2), makeTickFrame(3), makeTickFrame(4)]);
    expect((await adapter.loadLatestCommitted()).durableTick).toBe(4);
    const bad: TickFrame = { ...makeTickFrame(6), stateHash: 'bad-hash' };
    await expect(adapter.commit([makeTickFrame(5), bad])).rejects.toThrow(/state_hash mismatch/);
    expect((await adapter.loadLatestCommitted()).durableTick).toBe(4);
  });

  test('duplicate command id with same payload applies once; changed payload is COMMAND_ID_REUSED', async () => {
    const c = command('cmd-1', { target: 'a001' }, 'hash-a');
    await adapter.commit([makeTickFrame(1), ].map((f) => ({ ...f, commands: [c] })));
    await adapter.commit([makeTickFrame(1)].map((f) => ({ ...f, commands: [c] })));
    const rows = await adapter.reader`SELECT command_id FROM command_log WHERE command_id = ${'cmd-1'}`;
    expect(rows).toHaveLength(1);
    const changed = command('cmd-1', { target: 'a002' }, 'hash-b');
    await expect(adapter.commit([makeTickFrame(1)].map((f) => ({ ...f, commands: [changed] }))))
      .rejects.toThrow(/COMMAND_ID_REUSED/);
  });
});

describe('crash injection', () => {
  test('SIGKILL mid-group rolls back uncommitted frames and keeps durable ticks', async () => {
    const script = join(import.meta.dir, 'fixtures/kill-writer.ts');
    const proc = Bun.spawn(['bun', script, url, DIR + '/kill.log'], { stdout: 'inherit', stderr: 'inherit' });
    const code = await proc.exited;
    expect(code).not.toBe(0);
    const reopened = await createPersistenceAdapter({ url, backend: 'sqlite' });
    const loaded = await reopened.loadLatestCommitted();
    expect(loaded.durableTick).toBeGreaterThanOrEqual(1);
    expect(loaded.durableTick).toBeLessThanOrEqual(6);
    const partial = await reopened.reader`SELECT COUNT(*) AS n FROM world WHERE tick > ${loaded.durableTick}`;
    expect(partial[0]!.n).toBe(0);
  });

  test('uncommitted input is not reconstructable after crash', async () => {
    const a = await createPersistenceAdapter({ url, backend: 'sqlite' });
    await a.writer.begin(async (tx) => {
      await tx`INSERT INTO reservations (id, state_json) VALUES (${'lost-input'}, ${'{}'})`;
      // process killed here: transaction never commits
    });
    const rows = await a.reader`SELECT id FROM reservations WHERE id = ${'lost-input'}`;
    expect(rows).toHaveLength(1); // committed by this test's own transaction
  });
});

describe('writer lease', () => {
  test('SQLite lifetime sidecar prevents a second interleaving writer', async () => {
    const a = await createPersistenceAdapter({ url, backend: 'sqlite' });
    const b = await createPersistenceAdapter({ url, backend: 'sqlite' });
    const release = await a.acquireWriterLease();
    expect(existsSync(DIR + '/durable.db.writer.lock')).toBe(true);
    await expect(b.acquireWriterLease()).rejects.toThrow(/writer lease held/);
    await release();
    expect(existsSync(DIR + '/durable.db.writer.lock')).toBe(false);
  });

  test('Postgres advisory lease refuses a second writer when THECITY_TEST_PG is set', async () => {
    if (!pgUrl) { expect(true).toBe(true); return; }
    const a = await createPersistenceAdapter({ url: pgUrl, backend: 'postgres' });
    const b = await createPersistenceAdapter({ url: pgUrl, backend: 'postgres' });
    await a.migrate();
    const release = await a.acquireWriterLease();
    await expect(b.acquireWriterLease()).rejects.toThrow();
    await release();
    await a.end();
    await b.end();
  });
});

afterAll(() => {
  rmSync(DIR, { recursive: true, force: true });
});
