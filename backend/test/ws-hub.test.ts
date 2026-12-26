import { describe, expect, test } from 'bun:test';
import { WsHub, MAX_DELTA_HZ, type StreamFrame } from '../src/api/ws-hub.ts';

const VERSION = { major: 1, minor: 0 };

describe('T-STREAM global WebSocket hub (09 §9.4/9.8, 10 §10.5, 02 A8)', () => {
  test('2 simultaneous subscribers and filtered channels share one global seq', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents', 'world'] });
    const a = hub.subscribe(['agents', 'world']);
    const b = hub.subscribe(['agents']);
    hub.join(a); hub.join(b);
    hub.publishDelta({ tickFrom: 1, tickTo: 2, upserts: [{ id: 'a001', channel: 'agents', data: { x: 0 } }], removes: [] });
    hub.publishDelta({ tickFrom: 2, tickTo: 3, upserts: [{ id: 'w1', channel: 'world', data: { weather: 'clear' } }], removes: [] });
    const aDeltas = a.inbox().filter((f): f is Extract<StreamFrame, { kind: 'delta' }> => f.kind === 'delta');
    const bDeltas = b.inbox().filter((f): f is Extract<StreamFrame, { kind: 'delta' }> => f.kind === 'delta');
    // Shared global seq: identical numbering from one global counter.
    expect(aDeltas[0]!.seq).toBe(bDeltas[0]!.seq);
    expect(aDeltas[1]!.seq).toBe(aDeltas[0]!.seq + 1);
    expect(aDeltas).toHaveLength(2);
    expect(bDeltas).toHaveLength(1); // filtered: world frame not delivered to agents-only client
    expect(aDeltas[0]!.seq).toBeLessThan(aDeltas[1]!.seq);
    expect(hub.stateSeq()).toBeGreaterThan(0);
  });

  test('control pong/ack creates no false state-seq gaps', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'] });
    const c = hub.subscribe(['agents']);
    hub.join(c);
    const seqBefore = hub.stateSeq();
    hub.sendControl(c, 'ping');
    hub.sendControl(c, 'pong');
    hub.sendControl(c, 'ack');
    expect(hub.stateSeq()).toBe(seqBefore);
    const controls = c.inbox().filter((f) => f.kind === 'control');
    expect(controls).toHaveLength(3);
    for (const f of controls) expect((f as { seq?: number }).seq).toBeUndefined();
  });

  test('frames buffered before snapshot join without gaps', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'] });
    const c = hub.subscribe(['agents']); // not joined yet
    hub.publishDelta({ tickFrom: 1, tickTo: 1, upserts: [{ id: 'a001', channel: 'agents', data: {} }], removes: [] });
    hub.publishDelta({ tickFrom: 1, tickTo: 2, upserts: [{ id: 'a002', channel: 'agents', data: {} }], removes: [] });
    expect(c.inbox()).toHaveLength(0); // buffered, nothing delivered before join
    hub.join(c);
    const frames = c.inbox();
    expect(frames[0]!.kind).toBe('snapshot');
    const snap = frames[0] as Extract<StreamFrame, { kind: 'snapshot' }>;
    expect(snap.seq).toBe(hub.stateSeq());
    // After snapshot: contiguous seq, no gaps.
    let expected = snap.seq + 1;
    for (const f of frames.slice(1)) {
      expect((f as { seq: number }).seq).toBe(expected);
      expected++;
    }
  });

  test('same-ID upsert/remove rejected; unknown remove rejected', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'] });
    const r1 = hub.publishDelta({ tickFrom: 1, tickTo: 1,
      upserts: [{ id: 'a001', channel: 'agents', data: {} }], removes: ['a001'] });
    expect(r1.rejected.some((r) => r.startsWith('same-ID upsert/remove'))).toBe(true);
    expect(r1.applied).toBe(false);
    const r2 = hub.publishDelta({ tickFrom: 1, tickTo: 1, upserts: [], removes: ['ghost'] });
    expect(r2.rejected).toContain('unknown remove ghost');
    expect(r2.applied).toBe(false);
  });

  test('major version mismatch triggers upgrade control frame', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'] });
    const old = hub.subscribe(['agents'], { major: 0, minor: 9 });
    const controls = old.inbox().filter((f) => f.kind === 'control');
    expect(controls).toHaveLength(1);
    expect((controls[0] as { type: string }).type).toBe('upgrade');
  });

  test('late/stale selected inspector response ignored', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'] });
    hub.selectInspector('a001', 1);
    hub.selectInspector('a002', 2);
    const stale = hub.resolveInspector(1, { data: 'stale' });
    expect(stale.applied).toBe(false);
    const fresh = hub.resolveInspector(2, { data: 'fresh' });
    expect(fresh.applied).toBe(true);
    expect(hub.inspectorSelection()).toEqual({ id: 'a002', requestId: 2 });
  });

  test('reconnect drops speculative prior-epoch movement', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'] });
    const c = hub.subscribe(['agents']);
    hub.join(c);
    hub.publishDelta({ tickFrom: 1, tickTo: 1, upserts: [{ id: 'a001', channel: 'agents', data: { x: 5 } }], removes: [] });
    hub.resync(); // epoch bump → new snapshot
    const snap = c.inbox().at(-1) as Extract<StreamFrame, { kind: 'snapshot' }>;
    expect(snap.epoch).toBe(2);
    // Stale speculative delta from epoch 1 arrives late → dropped.
    const dropped = hub.publishDelta({ tickFrom: 1, tickTo: 1, epoch: 1,
      upserts: [{ id: 'a001', channel: 'agents', data: { x: 99 } }], removes: [] });
    expect(dropped.stale).toBe(true);
  });

  test('birth/death and place removal invalidate cleanly; geometry revision bumps cache', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents', 'places'] });
    const c = hub.subscribe(['agents', 'places']);
    hub.join(c);
    // Death: remove existing entity.
    hub.publishDelta({ tickFrom: 1, tickTo: 1, upserts: [{ id: 'a001', channel: 'agents', data: {} }], removes: [] });
    const death = hub.publishDelta({ tickFrom: 2, tickTo: 2, upserts: [], removes: ['a001'] });
    expect(death.applied).toBe(true);
    // Birth: re-upsert after removal requires birth flag (no zombie).
    const zombie = hub.publishDelta({ tickFrom: 3, tickTo: 3, upserts: [{ id: 'a001', channel: 'agents', data: {} }], removes: [] });
    expect(zombie.rejected.join(' ')).toContain('birth');
    const birth = hub.publishDelta({ tickFrom: 3, tickTo: 3, upserts: [{ id: 'a001', channel: 'agents', data: {}, birth: true }], removes: [] });
    expect(birth.applied).toBe(true);
    // Place removal invalidates paths for that place.
    hub.publishDelta({ tickFrom: 4, tickTo: 4, upserts: [], removes: ['place-forge'] });
    expect(hub.invalidatedPlaces()).toContain('place-forge');
    // Geometry revision invalidates flow-field caches.
    const rev = hub.applyGeometryRevision(7);
    expect(rev.revision).toBe(7);
    expect(rev.cacheInvalidated).toBe(true);
  });

  test('delta aggregation coalesces same-window publishes; 10 Hz cap enforced', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'], maxDeltaHz: MAX_DELTA_HZ });
    const c = hub.subscribe(['agents']);
    hub.join(c);
    hub.publishDelta({ tickFrom: 1, tickTo: 2, upserts: [{ id: 'a001', channel: 'agents', data: { x: 1 } }], removes: [] });
    hub.publishDelta({ tickFrom: 3, tickTo: 4, upserts: [{ id: 'a001', channel: 'agents', data: { x: 2 } }], removes: [] });
    const deltas = c.inbox().filter((f) => f.kind === 'delta');
    // Same aggregation window → one frame with merged tick range and latest upsert.
    expect(deltas).toHaveLength(1);
    const d = deltas[0] as Extract<StreamFrame, { kind: 'delta' }>;
    expect(d.tickFrom).toBe(1);
    expect(d.tickTo).toBe(4);
    expect((d.upserts[0] as { data: { x: number } }).data.x).toBe(2);
    expect(MAX_DELTA_HZ).toBe(10);
  });

  test('flush() ends the aggregation window: overlapping publishes get a fresh seq', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'] });
    const c = hub.subscribe(['agents']);
    hub.join(c);
    hub.publishDelta({ tickFrom: 0, tickTo: 0, upserts: [{ id: 'a001', channel: 'agents', data: { x: 0 } }], removes: [] });
    hub.flush();
    hub.publishDelta({ tickFrom: 1, tickTo: 1, upserts: [{ id: 'a001', channel: 'agents', data: { x: 1 } }], removes: [] });
    const deltas = c.inbox().filter((f): f is Extract<StreamFrame, { kind: 'delta' }> => f.kind === 'delta');
    // Without flush the second publish would merge into the first frame (same seq);
    // flush forces a new global seq so live clients see contiguous numbering.
    expect(deltas).toHaveLength(2);
    expect(deltas[1]!.seq).toBe(deltas[0]!.seq + 1);
    expect((deltas[1]!.upserts[0] as { data: { x: number } }).data.x).toBe(1);
  });

  test('snapshot carries full entity data (browser scene reads data.x — issue #42)', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents', 'places'] });
    hub.publishDelta({
      tickFrom: 0, tickTo: 0,
      upserts: [
        { id: 'a001', channel: 'agents', data: { x: 3, z: 4, name: 'Aldric' } },
        { id: 'p001', channel: 'places', data: { kind: 'house', position: { x: 1, z: 2 } } },
      ],
      removes: [],
    });
    const c = hub.subscribe(['agents', 'places']);
    hub.join(c);
    const snap = c.inbox().find((f) => f.kind === 'snapshot') as Extract<StreamFrame, { kind: 'snapshot' }>;
    const state = snap.state as { entities: { id: string; channel: string; data: unknown }[] };
    expect(state.entities).toHaveLength(2);
    expect(state.entities.find((e) => e.id === 'a001')!.data).toEqual({ x: 3, z: 4, name: 'Aldric' });
    expect(state.entities.find((e) => e.id === 'p001')!.data).toEqual({ kind: 'house', position: { x: 1, z: 2 } });
  });

  test('drain() empties the client inbox (live loop handoff)', () => {
    const hub = new WsHub({ version: VERSION, channels: ['agents'] });
    const c = hub.subscribe(['agents']);
    hub.join(c);
    const frames = c.drain();
    expect(frames).toHaveLength(1); // buffered snapshot join frame
    expect(frames[0]!.kind).toBe('snapshot');
    expect(c.inbox()).toHaveLength(0);
  });
});
