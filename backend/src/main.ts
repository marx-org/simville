import type { ServerWebSocket } from 'bun';
import { createApiHandler, type ApiServerState } from './api/server.ts';
import { WsHub, type StreamClient } from './api/ws-hub.ts';
import { HeadlessRunner } from './sim/headless.ts';
import { Scheduler, MAX_SPEED, type Speed } from './sim/scheduler.ts';
import { createMetrics } from './ops/soak.ts';
import { createChronicleWatch } from './sim/chronicle-facts.ts';
import { interpolateTickPos } from './sim/publish-interp.ts';
import { buildLayout } from '../../shared/src/content/layout.ts';
import { placeName } from '../../shared/src/content/place-names.ts';

/** 09 §9.4 channels the live server publishes on. */
const STREAM_CHANNELS = ['agents', 'places', 'chronicle', 'market'] as const;

/** Wall-clock drain cadence: keeps delta frames within the 10 Hz budget (09 §9.4). */
const DRAIN_INTERVAL_MS = 100;

export type LiveServerOptions = {
  port: number;
  operatorToken: string;
  host?: string;
  seed?: string;              // canonical genesis seed only (thecity-001/002/003)
  runLocale?: 'en' | 'pl';
  speed?: Speed;
  frontendOrigin?: string;    // CORS allowlist for direct browser→backend calls
};

export type LiveServer = {
  port: number;
  host: string;
  stop(): Promise<void>;
};

/**
 * 11 §11.2 backend service entry point: one simulation writer (HeadlessRunner
 * stepped by the two-clock Scheduler), the global WS hub (09 §9.4) and the
 * REST intent API (09 §9.2) behind a single Bun.serve. Exported for tests;
 * auto-starts only when run directly.
 */
export async function createLiveServer(options: LiveServerOptions): Promise<LiveServer> {
  const seed = options.seed ?? 'thecity-001';
  const runLocale = options.runLocale ?? 'en';
  const host = options.host ?? '127.0.0.1';
  const frontendOrigin = options.frontendOrigin ?? 'http://127.0.0.1:3000';

  const runner = new HeadlessRunner({
    seed, runLocale, totalTicks: Number.MAX_SAFE_INTEGER, profileCap: 30000,
  });

  const hub = new WsHub({ version: { major: 1, minor: 0 }, channels: [...STREAM_CHANNELS] });

  // Seed the places channel once so snapshot joins carry the village layout.
  const { layout } = buildLayout(seed);
  hub.publishDelta({
    tickFrom: 0, tickTo: 0,
    upserts: layout.places.map((p) => ({ id: p.id, channel: 'places', data: { ...p, name: placeName(p.kind, p.id) } })),
    removes: [],
  });

  // Founding chronicle entry (#47): the chronicle panel is never empty.
  hub.publishDelta({
    tickFrom: 0, tickTo: 0,
    upserts: [{
      id: 'chron-founding', channel: 'chronicle',
      data: { kind: 'note', year: 1, day: 1, prose: 'TheCity is founded by the river. The first hearths are lit.' },
    }],
    removes: [],
  });
  const chronicleWatch = createChronicleWatch(0);

  let aliveCount = runner.agentsSnapshot().filter((a) => a.alive).length;
  const metrics = createMetrics();

  const clock = { now: Date.now() };
  const scheduler = new Scheduler({
    speed: options.speed ?? 1,
    clock,
    maxSpeed: MAX_SPEED,
    onTick: () => {
      const started = performance.now();
      runner.step();
      metrics.observeTickDuration(performance.now() - started);
    },
    onEvent: (event) => {
      if (event.type === 'effective_speed') metrics.setEffectiveSpeed(event.effective);
    },
  });

  // API state bound to the live simulation (commands/metrics shared with the API).
  const state: ApiServerState = {
    commands: new Map(),
    metrics,
    getTick: () => runner.currentTick(),
    setTick: () => { /* ticks are owned by the runner/scheduler pair */ },
    getSpeed: () => scheduler.speed,
    getEffectiveSpeed: () => scheduler.effectiveSpeed(),
    getPaused: () => scheduler.paused,
    setPaused: (paused) => {
      scheduler.submitControl(paused ? { type: 'pause' } : { type: 'resume' });
    },
    setSpeed: (speed) => {
      scheduler.submitControl({ type: 'speed', speed: speed as Speed });
    },
    getPopulation: () => aliveCount,
    setPopulation: (n) => { aliveCount = n; },
    getAgentPortfolio: (id) => runner.portfolioSnapshot(id),
    getNewspaper: () => runner.newspaperSnapshot(),
    getReports: () => runner.reportsSnapshot(),
  };

  const { handle } = createApiHandler({ operatorToken: options.operatorToken }, state);

  // CORS for direct browser→backend calls (docker exposes the backend on
  // loopback); only the configured frontend origin is allowed.
  const corsHeaders = (origin: string): Headers => {
    const headers = new Headers();
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Vary', 'Origin');
    return headers;
  };
  const corsFetch = async (req: Request): Promise<Response> => {
    const origin = req.headers.get('origin');
    if (req.method === 'OPTIONS') {
      if (origin === frontendOrigin) return new Response(null, { status: 204, headers: corsHeaders(origin) });
      return new Response(null, { status: 403 });
    }
    const res = await handle(req);
    if (origin === frontendOrigin) {
      const headers = corsHeaders(origin);
      res.headers.forEach((value, key) => headers.set(key, value));
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    }
    return res;
  };

  // WS stream clients (09 §9.4): hub owns state, sockets only drain inboxes.
  const wsClients = new Map<ServerWebSocket, StreamClient>();
  const drainClients = (): void => {
    for (const [ws, client] of wsClients) {
      for (const frame of client.drain()) {
        try { ws.send(JSON.stringify(frame)); } catch { wsClients.delete(ws); }
      }
    }
  };

  const http = Bun.serve({
    port: options.port,
    hostname: host,
    fetch(req, server) {
      // 09 §9.4: upgrade the world stream before HTTP handling.
      if (new URL(req.url).pathname === '/api/v1/stream' && server.upgrade(req)) return undefined;
      return corsFetch(req);
    },
    websocket: {
      open(ws) {
        const client = hub.subscribe([...STREAM_CHANNELS]);
        hub.join(client);
        wsClients.set(ws, client);
        for (const frame of client.drain()) ws.send(JSON.stringify(frame));
      },
      message(ws, message) {
        if (message === 'ping') ws.send(JSON.stringify({ kind: 'control', type: 'pong' }));
      },
      close(ws) {
        wsClients.delete(ws);
      },
    },
  });

  // Wall-clock loop: pace ticks, publish one delta window per drain, hand off
  // frames to sockets. Rules never wait beyond the tick interval (18 §18.2).
  scheduler.start();
  // Publish-time interpolation state (#48): per-tick truth positions; the
  // stream lerps between them at drain cadence so clients glide.
  let truthTick = -1;
  let tickPos = new Map<string, { x: number; z: number }>();
  let prevTickPos = new Map<string, { x: number; z: number }>();
  const timer = setInterval(() => {
    clock.now = Date.now();
    const tickFrom = scheduler.tick;
    scheduler.runDue();
    const agents = runner.agentsSnapshot();
    aliveCount = agents.filter((a) => a.alive).length;
    if (scheduler.tick !== truthTick) {
      prevTickPos = tickPos;
      tickPos = new Map(agents.map((a) => [a.id, { x: a.x, z: a.z }]));
      truthTick = scheduler.tick;
    }
    const frac = scheduler.tickFrac();
    hub.flush(); // contiguous seq per publish window for live clients
    hub.publishDelta({
      tickFrom, tickTo: scheduler.tick - 1, tickFrac: frac,
      upserts: agents.map((a) => {
        const cur = tickPos.get(a.id);
        const prev = prevTickPos.get(a.id);
        const data = cur && prev
          ? { ...a, ...interpolateTickPos(prev, cur, frac) }
          : a;
        return { id: a.id, channel: 'agents', data };
      }),
      removes: [],
    });
    // Chronicle narration (#47): season/year turns, deaths, arrivals.
    const alive = new Map<string, string>();
    const names = new Map<string, string>();
    for (const a of agents) {
      names.set(a.id, a.name);
      if (a.alive) alive.set(a.id, a.name);
    }
    const facts = chronicleWatch.watch(scheduler.tick - 1, alive, names);
    if (facts.length > 0) {
      hub.publishDelta({
        tickFrom, tickTo: scheduler.tick - 1,
        upserts: facts.map((f) => ({ id: f.id, channel: 'chronicle', data: f })),
        removes: [],
      });
    }
    drainClients();
  }, DRAIN_INTERVAL_MS);

  return {
    port: http.port ?? options.port,
    host,
    stop: async () => {
      clearInterval(timer);
      for (const ws of wsClients.keys()) { try { ws.close(1001, 'server shutting down'); } catch { /* already gone */ } }
      wsClients.clear();
      await http.stop(true);
    },
  };
}

// Direct execution: `bun backend/src/main.ts` (11 §11.2 container CMD).
if (import.meta.main) {
  const operatorToken = process.env.OPERATOR_TOKEN;
  if (!operatorToken) {
    console.error('OPERATOR_TOKEN is required (see .env.example)');
    process.exit(1);
  }
  const speedRaw = Number(process.env.DEFAULT_SPEED ?? 1);
  const speed = (speedRaw === 10 || speedRaw === 60 || speedRaw === 600 ? speedRaw : 1) as Speed;
  const server = await createLiveServer({
    port: Number(process.env.PORT ?? 8080),
    host: process.env.HOST ?? '127.0.0.1',
    operatorToken,
    seed: process.env.WORLD_SEED ?? 'thecity-001',
    runLocale: process.env.RUN_LOCALE === 'pl' ? 'pl' : 'en',
    speed,
    frontendOrigin: process.env.FRONTEND_ORIGIN,
  });
  console.log(`thecity live server on http://${server.host}:${server.port} (seed ${process.env.WORLD_SEED ?? 'thecity-001'}, speed ${speed}x)`);
}
