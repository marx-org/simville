import { createPersistenceAdapter } from '../../src/persistence/adapter.ts';
import { makeTickFrame } from '../fixtures.ts';

const url = process.argv[2]!;
const adapter = await createPersistenceAdapter({ url, backend: 'sqlite' });
await adapter.migrate();
await adapter.commit([makeTickFrame(1)]);
await adapter.writer.begin(async (tx) => {
  await tx`INSERT INTO reservations (id, state_json) VALUES (${'killed-frame'}, ${'{}'})`;
  process.kill(process.pid, 'SIGKILL');
});
