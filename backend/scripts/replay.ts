import { createPersistenceAdapter } from '../src/persistence/adapter.ts';
import { replayInputs } from '../src/persistence/replay.ts';
import { coreStateHash } from '../../shared/src/determinism/hash.ts';

const url = process.argv[2];
if (!url) {
  console.error('usage: bun backend/scripts/replay.ts <sqlite://path|postgres://url> [fromTick] [toTick]');
  process.exit(1);
}
const from = Number(process.argv[3] ?? 0);
const to = Number(process.argv[4] ?? Number.POSITIVE_INFINITY);
const backend = url.startsWith('postgres') ? 'postgres' : 'sqlite';
const adapter = await createPersistenceAdapter({ url, backend });
const snapshot = await adapter.loadSnapshot(to === Number.POSITIVE_INFINITY ? undefined : to);
if (!snapshot) {
  console.error('REPLAY_INPUT_MISSING: no snapshot');
  process.exit(1);
}
const inputs = await adapter.readReplayInputs(from, to === Number.POSITIVE_INFINITY ? snapshot.time.tick : to);
const result = replayInputs({ snapshotTick: snapshot.time.tick, targetTick: snapshot.time.tick, inputs, pendingAtSnapshot: snapshot });
if (result.errors.length > 0) {
  console.error(result.errors.join('\n'));
  process.exit(1);
}
console.log(`Replay OK: tick=${snapshot.time.tick} hash=${coreStateHash(snapshot)} pending=${result.resolvedPending.length}`);
await adapter.end();
