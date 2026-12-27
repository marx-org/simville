import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPersistenceAdapter } from '../src/persistence/adapter.ts';
import { canonicalJson, coreStateHash } from '../../shared/src/determinism/hash.ts';
import { validateSnapshotCompleteness } from '../src/persistence/snapshot.ts';
import { replayInputs, replayHashChain, ReplayError } from '../src/persistence/replay.ts';
import { makeTickFrame, frameHash, SAMPLE_CORE } from './fixtures.ts';
import type { TickFrame } from '../src/persistence/types.ts';

const DIR = mkdtempSync(join(tmpdir(), 'thecity-replay-'));
const url = `sqlite://${DIR}/replay.db`;
const pgUrl = process.env['THECITY_TEST_PG'] ?? '';

function advance(core: typeof SAMPLE_CORE, tick: number): typeof SAMPLE_CORE {
  return { ...core, time: { ...core.time, tick, step: 0 } };
}

function pendingRecords(core: typeof SAMPLE_CORE): typeof SAMPLE_CORE {
  return {
    ...core,
    pendingTrials: { ...core.pendingTrials, 'trial-1': {
      id: 'trial-1', hypothesisId: 'H-001', testerId: 'a001',
      input: { hypothesisId: 'H-001', placeId: 'p001', witnessIds: ['a002'], batchSizePerArm: 10,
        requestedBatches: 1, treatmentItemIds: [], treatmentLotIds: [] },
      lawVersion: 1, createdFrame: 0, recruitmentEndFrame: 168, deadlineFrame: 720,
      state: 'collecting', cases: [], setupWitnessIds: ['a002'], verdictWitnessIds: ['a002'],
      reservationIds: [], plannedPerArm: 10, batchesStarted: 0, stopReason: null, result: null,
    } },
    estates: { ...core.estates, 'a001': { agentId: 'a001', createdFrame: 0, coinPfennig: 100,
      itemIds: [], beneficiaries: ['a002'], status: 'settling', closedFrame: null } },
    householdProposals: { ...core.householdProposals, 'prop-1': {
      id: 'prop-1', partners: ['a001', 'a002'], createdFrame: 0, expiresFrame: 168,
      destination: 'h001', movingAdultIds: [], movingChildIds: [], consents: {},
      guardianByChild: {}, dowryLotIds: [], reservationIds: [], status: 'pending',
    } },
  };
}

describe('snapshot completeness (08 §8.8)', () => {
  test('field coverage: canonical CoreState round-trips unchanged through restart', async () => {
    const adapter = await createPersistenceAdapter({ url, backend: 'sqlite' });
    await adapter.migrate();
    const core = pendingRecords(advance(SAMPLE_CORE, 360));
    await adapter.commit([makeTickFrame(360)]);
    await adapter.writeSnapshot(core, coreStateHash(core), 360, 'bun-test');
    const reloaded = await adapter.loadSnapshot(360);
    expect(canonicalJson(reloaded)).toBe(canonicalJson(core));
    expect(validateSnapshotCompleteness(reloaded!)).toEqual([]);
    await adapter.end();
  });

  test('snapshot completeness rejects missing future-affecting fields', () => {
    const broken = structuredClone(SAMPLE_CORE) as unknown as Record<string, unknown>;
    delete broken['priceHistory'];
    expect(validateSnapshotCompleteness(broken)).toContain('priceHistory');
    delete broken['pendingInteractions'];
    expect(validateSnapshotCompleteness(broken)).toContain('pendingInteractions');
  });

  test('Postgres snapshot round-trip preserves full canonical core when THECITY_TEST_PG is set', async () => {
    if (!pgUrl) { expect(true).toBe(true); return; }
    const pg = await createPersistenceAdapter({ url: pgUrl, backend: 'postgres' });
    await pg.migrate();
    await pg.writer.unsafe('DELETE FROM snapshots');
    const core = pendingRecords(advance(SAMPLE_CORE, 360));
    await pg.writeSnapshot(core, coreStateHash(core), 360, 'bun-test');
    const reloaded = await pg.loadSnapshot(360);
    expect(canonicalJson(reloaded)).toBe(canonicalJson(core));
    await pg.end();
  });
});

describe('replay from recorded inputs', () => {
  const frames: TickFrame[] = Array.from({ length: 360 }, (_, i) => makeTickFrame(i + 1));

  test('replay genesis→360 reproduces identical core hashes in order', () => {
    const result = replayHashChain(frames);
    expect(result.verified).toBe(360);
    expect(result.lastHash).toBe(frameHash(360));
  }, 30000);

  test('replay inputs validate recorded commands/cognition without model calls', async () => {
    const adapter = await createPersistenceAdapter({ url, backend: 'sqlite' });
    await adapter.migrate();
    await adapter.writer.unsafe('DELETE FROM events');
    await adapter.writer.unsafe('DELETE FROM world');
    await adapter.writer.unsafe('DELETE FROM cognition_results');
    await adapter.writer.unsafe('DELETE FROM snapshots');
    const dbFrames = frames.slice(0, 12);
    for (let i = 0; i < dbFrames.length; i += 6) {
      await adapter.commit(dbFrames.slice(i, i + 6));
    }
    await adapter.writeSnapshot(dbFrames.at(-1)!.core, coreStateHash(dbFrames.at(-1)!.core), 12, 'bun-test');
    const snapshot = await adapter.loadSnapshot(12);
    expect(snapshot).not.toBeNull();
    const inputs = await adapter.readReplayInputs(0, 12);
    expect(inputs.cognition).toHaveLength(12);
    expect(inputs.commands).toHaveLength(0);
    const result = replayInputs({ snapshotTick: 12, targetTick: 12, inputs, pendingAtSnapshot: snapshot! });
    expect(result.errors).toEqual([]);
    await adapter.end();
  });

  test('pending request spanning snapshot resolves exactly from recorded inputs', () => {
    const core = pendingRecords(SAMPLE_CORE);
    const frame = makeTickFrame(1);
    const inputs = { commands: [], cognition: frame.cognition };
    const result = replayInputs({ snapshotTick: 0, targetTick: 1, inputs, pendingAtSnapshot: core });
    expect(result.errors).toEqual([]);
    expect(result.resolvedPending).toContain('trial-1');
  });

  test('missing mandatory recorded input is an error, never a fresh model call', () => {
    expect(() => replayInputs({ snapshotTick: 0, targetTick: 1, inputs: { commands: [], cognition: [] }, requireCognition: true }))
      .toThrowError(ReplayError);
    try {
      replayInputs({ snapshotTick: 0, targetTick: 1, inputs: { commands: [], cognition: [] }, requireCognition: true });
    } catch (e) {
      expect((e as ReplayError).code).toBe('REPLAY_INPUT_MISSING');
    }
  });

  test('replay module never calls live models or external services', () => {
    const src = readFileSync(join(import.meta.dir, '../src/persistence/replay.ts'), 'utf8');
    expect(src).not.toMatch(/\b(fetch|SQL|createRngSubstream|infer)\s*\(/);
  });
});

afterAll(() => {
  rmSync(DIR, { recursive: true, force: true });
});
