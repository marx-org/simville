import { describe, expect, test } from 'bun:test';
import { WsStore, type StreamEntity } from '../src/state/ws-store.ts';

const e = (id: string, channel = 'agents', data: unknown = { x: 0 }): StreamEntity => ({ id, channel, data });

describe('WS state store (09 §9.4, 10 §10.5)', () => {
  test('snapshot seeds entities; deltas upsert/remove', () => {
    const store = new WsStore();
    store.applySnapshot(5, 1, { entities: [e('a001')] });
    expect(store.entities.size).toBe(1);
    expect(store.seq).toBe(5);
    const ok = store.applyDelta(6, 1, [e('a002')], ['a001']);
    expect(ok).toBe(true);
    expect(store.entities.has('a001')).toBe(false);
    expect(store.entities.has('a002')).toBe(true);
    expect(store.seq).toBe(6);
  });

  test('seq gap triggers resync flag; delta not applied', () => {
    const store = new WsStore();
    store.applySnapshot(1, 1, { entities: [] });
    const gap = store.applyDelta(99, 1, [e('a009')], []);
    expect(gap).toBe(false);
    expect(store.needsResync).toBe(true);
    expect(store.entities.has('a009')).toBe(false);
  });

  test('stale epoch delta dropped', () => {
    const store = new WsStore();
    store.applySnapshot(1, 2, { entities: [e('a001')] });
    const stale = store.applyDelta(2, 1, [e('a999')], []);
    expect(stale).toBe(false);
    expect(store.entities.has('a999')).toBe(false);
    expect(store.entities.has('a001')).toBe(true);
  });

  test('resync clears the flag', () => {
    const store = new WsStore();
    store.applySnapshot(1, 1, { entities: [] });
    store.applyDelta(50, 1, [], []);
    expect(store.needsResync).toBe(true);
    store.applySnapshot(51, 1, { entities: [e('a001')] });
    expect(store.needsResync).toBe(false);
    expect(store.entities.size).toBe(1);
  });

  test('control frames never touch state seq', () => {
    const store = new WsStore();
    store.applySnapshot(3, 1, { entities: [] });
    store.observeControl('pong');
    expect(store.seq).toBe(3);
  });
});
