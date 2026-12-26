export type StreamEntity = { id: string; channel: string; data: unknown };

/**
 * 09 §9.4/9.8 client state store: applies snapshot/delta frames from the
 * global WS hub, tracks the global seq and drops stale-epoch movement.
 */
export class WsStore {
  entities = new Map<string, StreamEntity>();
  seq = 0;
  epoch = 1;
  needsResync = false;
  /** Authoritative tick of the newest applied delta (#48): motion samples
   *  stamp with server truth, never the client extrapolation. */
  lastTick = 0;

  applySnapshot(seq: number, epoch: number, state: { entities: StreamEntity[] }): void {
    this.entities = new Map(state.entities.map((e) => [e.id, e]));
    this.seq = seq;
    this.epoch = epoch;
    this.needsResync = false;
  }

  applyDelta(
    seq: number, epoch: number, upserts: StreamEntity[], removes: string[],
    tickTo?: number, tickFrac?: number,
  ): boolean {
    if (epoch !== this.epoch) return false; // stale speculative movement
    if (seq !== this.seq + 1) {
      this.needsResync = true; // gap → request fresh snapshot
      return false;
    }
    this.seq = seq;
    if (typeof tickTo === 'number') {
      const smooth = tickTo + (typeof tickFrac === 'number' ? tickFrac : 0);
      if (smooth > this.lastTick) this.lastTick = smooth;
    }
    for (const u of upserts) this.entities.set(u.id, u);
    for (const r of removes) this.entities.delete(r);
    return true;
  }

  /** Control frames (ping/pong/ack/upgrade) carry no state seq. */
  observeControl(_type: string): void { /* no state effect */ }
}
