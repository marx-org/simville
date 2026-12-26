import '../../../shared/contracts/index.ts';

/** 09 §9.4: delta frames at most 10 Hz. */
export const MAX_DELTA_HZ = 10;

export type Version = { major: number; minor: number };
export type Upsert = { id: string; channel: string; data: unknown; birth?: boolean };

export type StreamFrame =
  | { kind: 'snapshot'; seq: number; epoch: number; version: Version; state: unknown }
  | { kind: 'delta'; seq: number; epoch: number; tickFrom: number; tickTo: number; tickFrac?: number; upserts: Upsert[]; removes: string[] }
  | { kind: 'control'; type: 'ping' | 'pong' | 'ack' | 'upgrade' };

export type PublishResult = { applied: boolean; rejected: string[]; stale: boolean };

type Aggregate = {
  tickFrom: number; tickTo: number; tickFrac?: number;
  upserts: Map<string, Upsert>; removes: Set<string>; channels: Set<string>;
};

type ClientVersion = Version | null;

export class StreamClient {
  frames: StreamFrame[] = [];
  buffer: Extract<StreamFrame, { kind: 'delta' }>[] = []; // deltas received before join
  joined = false;
  constructor(public readonly channels: string[], public readonly version: ClientVersion) {}
  inbox(): StreamFrame[] { return this.frames; }
  /** Live-loop handoff: take all pending frames and empty the inbox. */
  drain(): StreamFrame[] { const frames = this.frames; this.frames = []; return frames; }
}

type RegistryEntry = { channel: string; data: unknown };

function intersects(a: Aggregate, b: Aggregate): boolean {
  for (const id of b.upserts.keys()) if (a.upserts.has(id)) return true;
  return false;
}

function mergeAggs(a: Aggregate, b: Aggregate): Aggregate {
  const upserts = new Map(a.upserts);
  for (const [id, u] of b.upserts) upserts.set(id, u);
  return {
    tickFrom: Math.min(a.tickFrom, b.tickFrom),
    tickTo: Math.max(a.tickTo, b.tickTo),
    tickFrac: b.tickFrac,
    upserts,
    removes: new Set([...a.removes, ...b.removes]),
    channels: new Set([...a.channels, ...b.channels]),
  };
}

/**
 * 09 §9.4/9.8 global WebSocket hub: one global monotonic state sequence shared by all
 * subscribers, filtered channels, snapshot/delta frames, control frames without seq,
 * epoch handling and buffered-before-snapshot join.
 */
export class WsHub {
  private stateSeqCounter = 0;
  private epochCounter = 1;
  private clients: StreamClient[] = [];
  private registry = new Map<string, RegistryEntry>();
  private removedIds = new Set<string>();
  private invalidatedPlacesList: string[] = [];
  private pending: Aggregate | null = null;
  private lastFrameSeq: number | null = null;
  private geometryRevision = 0;
  private selection: { id: string; requestId: number } | null = null;

  constructor(private readonly options: { version: Version; channels: string[]; maxDeltaHz?: number }) {
    for (const ch of options.channels) {
      if (!options.channels.includes(ch)) throw new Error(`WSHUB: unknown channel ${ch}`);
    }
  }

  stateSeq(): number { return this.stateSeqCounter; }
  epoch(): number { return this.epochCounter; }
  geometryRevisionValue(): number { return this.geometryRevision; }

  subscribe(channels: string[], clientVersion?: Version): StreamClient {
    for (const ch of channels) {
      if (!this.options.channels.includes(ch)) throw new Error(`WSHUB: unknown channel ${ch}`);
    }
    const client = new StreamClient([...channels], clientVersion ?? null);
    this.clients.push(client);
    if (clientVersion && clientVersion.major !== this.options.version.major) {
      client.frames.push({ kind: 'control', type: 'upgrade' });
    }
    return client;
  }

  /** Buffered-before-snapshot join: snapshot at current seq, then only frames newer than it. */
  join(client: StreamClient): void {
    const seq = ++this.stateSeqCounter;
    const snap: StreamFrame = {
      kind: 'snapshot', seq, epoch: this.epochCounter,
      version: this.options.version, state: this.snapshotState(),
    };
    client.joined = true;
    client.frames.push(snap);
    for (const f of client.buffer) {
      if (f.seq > seq) client.frames.push(f);
    }
    client.buffer = [];
  }

  publishDelta(p: { tickFrom: number; tickTo: number; tickFrac?: number; upserts: Upsert[]; removes: string[]; epoch?: number }): PublishResult {
    // Epoch handling: stale/speculative prior-epoch movement is dropped.
    if (p.epoch !== undefined && p.epoch !== this.epochCounter) {
      return { applied: false, rejected: [], stale: true };
    }

    const rejected: string[] = [];
    const upsertIds = new Set(p.upserts.map((u) => u.id));
    for (const r of p.removes) {
      if (upsertIds.has(r)) rejected.push(`same-ID upsert/remove ${r}`);
    }
    for (const u of p.upserts) {
      if (this.removedIds.has(u.id) && !u.birth) {
        rejected.push(`upsert of removed entity ${u.id} requires birth flag`);
      }
    }
    for (const r of p.removes) {
      if (!this.registry.has(r) && !r.startsWith('place-')) rejected.push(`unknown remove ${r}`);
    }
    if (rejected.length > 0) return { applied: false, rejected, stale: false };

    // Apply to entity registry and collect frame channels.
    const channels = new Set<string>();
    for (const u of p.upserts) {
      this.registry.set(u.id, { channel: u.channel, data: u.data });
      this.removedIds.delete(u.id);
      channels.add(u.channel);
    }
    for (const r of p.removes) {
      const entry = this.registry.get(r);
      if (entry) {
        this.registry.delete(r);
        this.removedIds.add(r);
        channels.add(entry.channel);
      } else if (r.startsWith('place-')) {
        this.invalidatedPlacesList.push(r);
        channels.add('places');
      }
    }

    const agg: Aggregate = {
      tickFrom: p.tickFrom, tickTo: p.tickTo, tickFrac: p.tickFrac,
      upserts: new Map(p.upserts.map((u) => [u.id, u])),
      removes: new Set(p.removes), channels,
    };

    // ≤10 Hz aggregation: same-entity adjacent-tick publishes coalesce into the last frame.
    if (this.pending && intersects(this.pending, agg) && agg.tickFrom <= this.pending.tickTo + 1) {
      const merged = mergeAggs(this.pending, agg);
      this.pending = merged;
      const frame = this.toFrame(this.lastFrameSeq!, merged);
      for (const c of this.clients) if (this.matches(c, frame, merged.channels)) this.deliver(c, frame);
    } else {
      const seq = ++this.stateSeqCounter;
      this.lastFrameSeq = seq;
      this.pending = agg;
      const frame = this.toFrame(seq, agg);
      for (const c of this.clients) if (this.matches(c, frame, agg.channels)) this.deliver(c, frame);
    }
    return { applied: true, rejected: [], stale: false };
  }

  private toFrame(seq: number, agg: Aggregate): Extract<StreamFrame, { kind: 'delta' }> {
    return {
      kind: 'delta', seq, epoch: this.epochCounter,
      tickFrom: agg.tickFrom, tickTo: agg.tickTo, tickFrac: agg.tickFrac,
      upserts: [...agg.upserts.values()], removes: [...agg.removes],
    };
  }

  private matches(client: StreamClient, frame: Extract<StreamFrame, { kind: 'delta' }>, channels: Set<string>): boolean {
    if (channels.size === 0) return true;
    for (const ch of client.channels) if (channels.has(ch)) return true;
    return false;
  }

  private deliver(client: StreamClient, frame: StreamFrame): void {
    if (frame.kind === 'control') { client.frames.push(frame); return; }
    if (!client.joined) {
      if (frame.kind === 'delta') client.buffer.push(frame);
      return;
    }
    const idx = client.frames.findIndex((f) => f.kind !== 'control' &&
      (f as { seq: number }).seq === (frame as { seq: number }).seq);
    if (idx >= 0) client.frames[idx] = frame; // aggregation replacement, same seq
    else client.frames.push(frame);
  }

  sendControl(client: StreamClient, type: 'ping' | 'pong' | 'ack' | 'upgrade'): void {
    client.frames.push({ kind: 'control', type });
  }

  /**
   * Resync: epoch bump forces a fresh snapshot for all joined clients.
   */
  resync(): void {
    this.epochCounter++;
    this.pending = null;
    this.lastFrameSeq = null;
    const seq = ++this.stateSeqCounter;
    const snap: StreamFrame = {
      kind: 'snapshot', seq, epoch: this.epochCounter,
      version: this.options.version, state: this.snapshotState(),
    };
    for (const c of this.clients) if (c.joined) c.frames.push(snap);
  }

  /**
   * End the ≤10 Hz aggregation window: the next publish starts a fresh global
   * seq instead of merging into the pending frame. Live loops call this before
   * each publish window so clients see contiguous seq numbering.
   */
  flush(): void {
    this.pending = null;
  }

  selectInspector(id: string, requestId: number): void {
    this.selection = { id, requestId };
  }

  resolveInspector(requestId: number, data: unknown): { applied: boolean; data?: unknown } {
    if (this.selection && this.selection.requestId === requestId) {
      return { applied: true, data };
    }
    return { applied: false };
  }

  inspectorSelection(): { id: string; requestId: number } | null { return this.selection; }

  invalidatedPlaces(): string[] { return [...this.invalidatedPlacesList]; }

  applyGeometryRevision(revision: number): { revision: number; cacheInvalidated: boolean } {
    this.geometryRevision = revision;
    return { revision, cacheInvalidated: true };
  }

  private snapshotState(): unknown {
    return {
      // Snapshot joins carry full entity data (09 §9.4): the browser scene
      // reads data.x/data.position directly, id+channel alone crashes it.
      entities: [...this.registry.entries()].map(([id, e]) => ({ id, channel: e.channel, data: e.data })),
      epoch: this.epochCounter,
      revision: this.geometryRevision,
    };
  }
}
