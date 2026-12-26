import { describe, expect, test } from 'bun:test';
import { WsStore } from '../src/state/ws-store.ts';

/**
 * #48: the store must remember the authoritative tick of the newest delta so
 * the motion tracker can stamp samples with server truth, not the client
 * extrapolation.
 */
describe('ws store authoritative tick (#48)', () => {
  test('applyDelta records tickTo as lastTick', () => {
    const s = new WsStore();
    s.applySnapshot(1, 1, { entities: [] });
    expect(s.lastTick).toBe(0);
    s.applyDelta(2, 1, [{ id: 'a1', channel: 'agents', data: { x: 0, z: 0 } }], [], 7);
    expect(s.lastTick).toBe(7);
    s.applyDelta(3, 1, [], [], 12);
    expect(s.lastTick).toBe(12);
  });

  test('fractional tick keeps lastTick on the smooth server axis (#48)', () => {
    const s = new WsStore();
    s.applySnapshot(1, 1, { entities: [] });
    s.applyDelta(2, 1, [], [], 7, 0.25);
    expect(s.lastTick).toBeCloseTo(7.25, 6);
    s.applyDelta(3, 1, [], [], 7, 0.5); // same tick, later fraction
    expect(s.lastTick).toBeCloseTo(7.5, 6);
    s.applyDelta(4, 1, [], [], 8, 0); // next tick
    expect(s.lastTick).toBeCloseTo(8, 6);
  });

  test('rejected deltas (gap/stale epoch) do not move lastTick', () => {
    const s = new WsStore();
    s.applySnapshot(1, 1, { entities: [] });
    s.applyDelta(5, 1, [], [], 99); // gap → rejected
    expect(s.lastTick).toBe(0);
  });
});
