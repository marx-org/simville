import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPersistenceAdapter } from '../src/persistence/adapter.ts';
import { backupSqlite, restoreAndVerify, exportCore, importCore, verifyFingerprint } from '../src/persistence/backup.ts';
import { makeTickFrame, frameHash, SAMPLE_CORE } from './fixtures.ts';
import { canonicalJson } from '../../shared/src/determinism/hash.ts';

const DIR = mkdtempSync(join(tmpdir(), 'thecity-backup-'));
const url = `sqlite://${DIR}/backup.db`;
const pgUrl = process.env['THECITY_TEST_PG'] ?? '';
const adapter = await createPersistenceAdapter({ url, backend: 'sqlite' });
await adapter.migrate();
await adapter.commit([makeTickFrame(1), makeTickFrame(2), makeTickFrame(3)]);

describe('backup and restore', () => {
  test('VACUUM INTO backup restores with verified same-transaction hash and tick continuity', async () => {
    const backup = join(DIR, 'backup-copy.db');
    await backupSqlite(adapter, backup);
    expect(existsSync(backup)).toBe(true);
    const restored = await createPersistenceAdapter({ url: `sqlite://${backup}`, backend: 'sqlite' });
    const result = await restoreAndVerify(restored, frameHash(3));
    expect(result.ok).toBe(true);
    expect(result.durableTick).toBe(3);
    expect(result.hash).toBe(frameHash(3));
  });

  test('tampered backup is rejected by hash verification', async () => {
    const backup = join(DIR, 'tampered.db');
    await backupSqlite(adapter, backup);
    const tampered = await createPersistenceAdapter({ url: `sqlite://${backup}`, backend: 'sqlite' });
    await tampered.writer.unsafe(`UPDATE world SET state_hash = 'deadbeef' WHERE id = 1`);
    const result = await restoreAndVerify(tampered, frameHash(3));
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/state_hash mismatch/);
  });
});

describe('cross-dialect migration', () => {
  test('SQLite→PostgreSQL→SQLite import preserves hash, portfolio JSON and replay output', async () => {
    if (!pgUrl) { expect(true).toBe(true); return; }
    const pg = await createPersistenceAdapter({ url: pgUrl, backend: 'postgres' });
    await pg.migrate();
    await pg.writer.unsafe('DELETE FROM world');
    await pg.writer.unsafe('DELETE FROM events');
    await pg.writer.unsafe('DELETE FROM cognition_results');
    const dump = await exportCore(adapter);
    await importCore(pg, dump);
    const loaded = await pg.loadLatestCommitted();
    expect(canonicalJson(loaded.core)).toBe(canonicalJson(dump.core));
    expect(loaded.hash).toBe(frameHash(3));
    const pgPortfolio = await pg.queryPortfolio('a001', 'public');
    const sqlitePortfolio = await adapter.queryPortfolio('a001', 'public');
    expect(canonicalJson(pgPortfolio)).toBe(canonicalJson(sqlitePortfolio));
    const pgInputs = await pg.readReplayInputs(0, 3);
    const sqliteInputs = await adapter.readReplayInputs(0, 3);
    expect(canonicalJson(pgInputs)).toBe(canonicalJson(sqliteInputs));
    await pg.end();
  });
});

describe('fingerprint and storage failure', () => {
  test('wrong engine or content refuses exact replay unless best-effort is explicit', async () => {
    expect(() => verifyFingerprint({ ...SAMPLE_CORE, engineVersion: 'other' }, 'bun-test')).toThrow(/REPLAY_FINGERPRINT/);
    expect(() => verifyFingerprint({ ...SAMPLE_CORE, contentVersion: 'other' }, 'bun-test')).toThrow(/REPLAY_FINGERPRINT/);
    expect(() => verifyFingerprint(SAMPLE_CORE, 'bun-test', { allowFingerprintMismatch: true })).not.toThrow();
  });

  test('read-only storage stops mutation, keeps last durable view and does not corrupt DB', async () => {
    const roDir = mkdtempSync(join(tmpdir(), 'thecity-ro-'));
    const roUrl = `sqlite://${roDir}/ro.db`;
    const ro = await createPersistenceAdapter({ url: roUrl, backend: 'sqlite' });
    await ro.migrate();
    await ro.commit([makeTickFrame(1)]);
    await ro.end();
    chmodSync(roUrl.replace('sqlite://', ''), 0o444);
    const reopened = await createPersistenceAdapter({ url: roUrl, backend: 'sqlite' });
    const health = await reopened.health();
    expect(health.ok).toBe(true);
    const loaded = await reopened.loadLatestCommitted();
    expect(loaded.hash).toBe(frameHash(1));
    await expect(reopened.commit([makeTickFrame(2)])).rejects.toThrow();
    const health2 = await reopened.health();
    expect(health2.ok).toBe(true); // reader still works; mutation refused
    const stillValid = await reopened.loadLatestCommitted();
    expect(stillValid.hash).toBe(frameHash(1));
    await reopened.end();
    chmodSync(roUrl.replace('sqlite://', ''), 0o644);
    rmSync(roDir, { recursive: true, force: true });
  });
});

afterAll(() => {
  rmSync(DIR, { recursive: true, force: true });
});
