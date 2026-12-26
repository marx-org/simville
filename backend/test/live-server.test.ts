import { afterAll, describe, expect, test } from 'bun:test';
import { createLiveServer, type LiveServer } from '../src/main.ts';

const AUTH = { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' };

let server: LiveServer;
let baseUrl: string;

describe('live server entry point (11 §11.2 backend service)', () => {
  test('starts, serves health and world status with seeded population', async () => {
    server = await createLiveServer({ port: 0, operatorToken: 'test-token', speed: 600 });
    baseUrl = `http://127.0.0.1:${server.port}`;
    const health = await fetch(`${baseUrl}/api/v1/health`);
    expect(health.status).toBe(200);
    expect((await health.json()).ok).toBe(true);
    const status = await (await fetch(`${baseUrl}/api/v1/world/status`)).json();
    expect(status.population).toBeGreaterThan(0);
    expect(status.paused).toBe(false);
    expect(status.speed).toBe(600);
  });

  test('pause and resume controls flow through the scheduler into world status', async () => {
    const pause = await fetch(`${baseUrl}/api/v1/sim/pause`, {
      method: 'POST', headers: AUTH,
      body: JSON.stringify({ commandId: 'live-pause', paused: true }),
    });
    expect(pause.status).toBe(202);
    const paused = await (await fetch(`${baseUrl}/api/v1/world/status`)).json();
    expect(paused.paused).toBe(true);
    const resume = await fetch(`${baseUrl}/api/v1/sim/pause`, {
      method: 'POST', headers: AUTH,
      body: JSON.stringify({ commandId: 'live-resume', paused: false }),
    });
    expect(resume.status).toBe(202);
    const running = await (await fetch(`${baseUrl}/api/v1/world/status`)).json();
    expect(running.paused).toBe(false);
  });

  test('ticks advance on the wall clock while running', async () => {
    const before = (await (await fetch(`${baseUrl}/api/v1/world/status`)).json()).tick as number;
    await new Promise((r) => setTimeout(r, 400));
    const after = (await (await fetch(`${baseUrl}/api/v1/world/status`)).json()).tick as number;
    expect(after).toBeGreaterThan(before);
  });

  test('WS stream: snapshot join with seeded places, then agent deltas', async () => {
    const frames = await new Promise<Record<string, never>[]>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/api/v1/stream`);
      const got: Record<string, never>[] = [];
      const timer = setTimeout(() => { ws.close(); reject(new Error('ws stream timeout')); }, 5000);
      ws.onmessage = (ev: MessageEvent) => {
        const frame = JSON.parse(String(ev.data)) as Record<string, never>;
        got.push(frame);
        const hasSnapshot = got.some((f) => f.kind === 'snapshot');
        const hasAgentDelta = got.some((f) => f.kind === 'delta' &&
          (f.upserts as { channel: string }[] | undefined)?.some((u) => u.channel === 'agents'));
        if (hasSnapshot && hasAgentDelta) { clearTimeout(timer); ws.close(); resolve(got); }
      };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('ws error')); };
    });
    const snapshot = frames.find((f) => f.kind === 'snapshot');
    expect(snapshot).toBeDefined();
    const delta = frames.find((f) => f.kind === 'delta' &&
      (f.upserts as { channel: string }[] | undefined)?.some((u) => u.channel === 'agents'));
    expect(delta).toBeDefined();
    // Deltas carry contiguous global seq numbers (hub flush per publish window).
    const seqs = frames.filter((f) => f.kind === 'delta').map((f) => Number(f.seq));
    for (let i = 1; i < seqs.length; i++) expect(seqs[i]!).toBe(seqs[i - 1]! + 1);
  });

  test('WS stream carries the founding chronicle entry on join (#47)', async () => {
    const snapshot = await new Promise<Record<string, never>>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/api/v1/stream`);
      const timer = setTimeout(() => { ws.close(); reject(new Error('ws timeout')); }, 5000);
      ws.onmessage = (ev: MessageEvent) => {
        const frame = JSON.parse(String(ev.data)) as Record<string, never>;
        if (frame.kind === 'snapshot') { clearTimeout(timer); ws.close(); resolve(frame); }
      };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('ws error')); };
    });
    const state = (snapshot as unknown as { state: { entities: { channel: string; id: string; data: Record<string, unknown> }[] } }).state;
    const upserts = state.entities;
    const chronicle = upserts.filter((u) => u.channel === 'chronicle');
    expect(chronicle.length).toBeGreaterThan(0);
    const founding = chronicle.find((c) => c.data.prose !== undefined);
    expect(founding).toBeDefined();
    expect(typeof founding!.data.kind).toBe('string');
    expect(typeof founding!.data.year).toBe('number');
    // Places carry display names for the landmark labels (#47).
    const places = upserts.filter((u) => u.channel === 'places');
    expect(places.length).toBeGreaterThan(0);
    for (const p of places) expect(typeof p.data.name).toBe('string');
  });

  test('world/status matches the frontend WorldStatus contract (10 §10.1, #42)', async () => {
    const res = await fetch(`${baseUrl}/api/v1/world/status`);
    const body = await res.json() as Record<string, unknown>;
    for (const field of ['tick', 'step', 'speed', 'population', 'mood', 'dayOfYear', 'year', 'effectiveSpeed']) {
      expect(typeof body[field], field).toBe('number');
    }
    expect(typeof body.season).toBe('string');
    expect(typeof body.paused).toBe('boolean');
    const counters = body.counters as { queued: number; applied: number; rejected: number } | undefined;
    expect(counters).toBeDefined();
    expect(typeof counters!.queued).toBe('number');
    expect(typeof counters!.applied).toBe('number');
    expect(typeof counters!.rejected).toBe('number');
  });

  test('status counters reflect queued command receipts (#42)', async () => {
    const before = ((await (await fetch(`${baseUrl}/api/v1/world/status`)).json()).counters as { queued: number }).queued;
    const post = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST', headers: AUTH,
      body: JSON.stringify({ commandId: 'counters-1', action: 'fine', params: { targetId: 'a001', amountPfennig: 1 } }),
    });
    expect(post.status).toBe(202);
    const after = ((await (await fetch(`${baseUrl}/api/v1/world/status`)).json()).counters as { queued: number }).queued;
    expect(after).toBe(before + 1);
  });

  test('CORS: allowed frontend origin gets ACAO headers; others rejected (#40)', async () => {

    const allowed = await fetch(`${baseUrl}/api/v1/world/status`, {
      headers: { Origin: 'http://127.0.0.1:3000' },
    });
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('http://127.0.0.1:3000');
    const preflight = await fetch(`${baseUrl}/api/v1/world/status`, {
      method: 'OPTIONS', headers: { Origin: 'http://127.0.0.1:3000' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    const foreign = await fetch(`${baseUrl}/api/v1/world/status`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(foreign.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const foreignPreflight = await fetch(`${baseUrl}/api/v1/world/status`, {
      method: 'OPTIONS', headers: { Origin: 'https://evil.example' },
    });
    expect(foreignPreflight.status).toBe(403);
  });
});

afterAll(async () => {
  if (server) await server.stop();
});
