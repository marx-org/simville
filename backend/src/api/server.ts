import '../../../shared/contracts/index.ts';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../../../shared/src/determinism/hash.ts';
import { authenticate, redactCredentials } from '../security/auth.ts';
import { V1_GOD_ACTIONS, EXTENSION_GOD_ACTIONS } from '../sim/god-mode.ts';
import { createMetrics, renderPrometheus, type Metrics } from '../ops/soak.ts';
import { simTimeFromTick } from '../sim/clock.ts';

export type ApiServerOptions = {
  port: number;
  operatorToken: string;
  host?: string;
};

export type ApiServer = {
  port: number;
  stop(): Promise<void>;
};

export type CommandRecord = {
  commandId: string;
  payloadHash: string;
  action: string;
  params: unknown;
  status: 'queued' | 'applied' | 'rejected';
  tick: number;
  step: number;
  createdAt: string;
};

/** Mutable server state shared with the live entry point (backend/src/main.ts). */
export type ApiServerState = {
  commands: Map<string, CommandRecord>;
  metrics: Metrics;
  getTick(): number;
  setTick(tick: number): void;
  getSpeed(): number;
  getEffectiveSpeed(): number;
  getPaused(): boolean;
  setPaused(paused: boolean): void;
  setSpeed(speed: number): void;
  getPopulation(): number;
  setPopulation(population: number): void;
  getAgentPortfolio?(agentId: string): unknown;
  getNewspaper?(): unknown;
  getReports?(): unknown;
};

function createState(): ApiServerState {
  const commands = new Map<string, CommandRecord>();
  const metrics = createMetrics();
  let tick = 0;
  let speed = 1;
  let paused = false;
  let population = 140;
  return {
    commands,
    metrics,
    getTick: () => tick,
    setTick: (t) => { tick = t; },
    getSpeed: () => speed,
    getEffectiveSpeed: () => speed,
    getPaused: () => paused,
    setPaused: (p) => { paused = p; },
    setSpeed: (s) => { speed = s; },
    getPopulation: () => population,
    setPopulation: (n) => { population = n; },
  };
}

const GOD_ACTIONS = new Set([...V1_GOD_ACTIONS, ...EXTENSION_GOD_ACTIONS]);

function payloadHash(action: string, params: unknown): string {
  return createHash('sha256').update(canonicalJson([action, params]), 'utf8').digest('hex');
}

/**
 * 09 §9.2 REST intent API with 18 §18.10 durable command receipts. The handler
 * is extracted from Bun.serve so the live entry point (backend/src/main.ts)
 * can mount it behind its own server together with the WS stream.
 */
export function createApiHandler(options: { operatorToken: string }, existing?: ApiServerState): {
  handle(req: Request): Promise<Response>;
  state: ApiServerState;
} {
  const state = existing ?? createState();
  const { commands, metrics } = state;

  const handle = async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    const headers = new Headers();
    headers.set('Content-Type', 'application/json');

    // Health and status endpoints (public reads, no auth)
    if (url.pathname === '/api/v1/health' && req.method === 'GET') {
      return new Response(JSON.stringify({ ok: true, tick: state.getTick(), speed: state.getSpeed(), paused: state.getPaused() }), { headers });
    }
    if (url.pathname === '/api/v1/world/status' && req.method === 'GET') {
      const tick = state.getTick();
      const time = simTimeFromTick(tick);
      // 10 §10.1 top-bar contract (frontend WorldStatus): mood/counters/
      // effectiveSpeed. The P0 rules-only runner has no mood system — honest
      // zero, never fabricated (calibration honesty, docs/v1-acceptance.md).
      let queued = 0;
      let applied = 0;
      let rejected = 0;
      for (const rec of commands.values()) {
        if (rec.status === 'queued') queued++;
        else if (rec.status === 'applied') applied++;
        else rejected++;
      }
      return new Response(JSON.stringify({
        tick, step: 0, speed: state.getSpeed(), paused: state.getPaused(),
        population: state.getPopulation(),
        mood: 0,
        counters: { queued, applied, rejected },
        effectiveSpeed: state.getEffectiveSpeed(),
        season: time.season, dayOfYear: time.dayOfYear, year: time.year,
      }), { headers });
    }

    // Observability (11 §11.4): public read-only, no simulation state.
    if (url.pathname === '/api/v1/metrics' && req.method === 'GET') {
      return new Response(renderPrometheus(metrics.snapshot()), {
        headers: { ...headers, 'Content-Type': 'text/plain; version=0.0.4' },
      });
    }
    if (url.pathname === '/api/v1/sim/metrics' && req.method === 'GET') {
      return new Response(JSON.stringify(metrics.snapshot()), { headers });
    }

    // Auth required for all other endpoints
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const auth = authenticate(token, options.operatorToken);
    if (!auth.ok) {
      return new Response(JSON.stringify({ error: { code: auth.code, message: auth.message } }),
        { status: 401, headers });
    }

    // God commands
    if (url.pathname === '/api/v1/world/commands' && req.method === 'POST') {
      let body: any;
      try {
        body = await req.json();
      } catch {
        return new Response(JSON.stringify({ error: { code: 'BAD_JSON', message: 'invalid JSON body' } }),
          { status: 400, headers });
      }

      const { commandId, action, params } = body;
      if (!commandId || !action) {
        return new Response(JSON.stringify({ error: { code: 'COMMAND_MISSING_FIELDS', message: 'commandId and action required' } }),
          { status: 400, headers });
      }

      // Idempotency check
      const hash = payloadHash(action, params);
      const existingCommand = commands.get(commandId);
      if (existingCommand) {
        if (existingCommand.payloadHash !== hash) {
          return new Response(JSON.stringify({ error: { code: 'COMMAND_ID_REUSED', message: 'commandId already used with different payload' } }),
            { status: 409, headers });
        }
        return new Response(JSON.stringify({ ...existingCommand, duplicate: true }), { status: 202, headers });
      }

      // Validate action
      if (!GOD_ACTIONS.has(action)) {
        return new Response(JSON.stringify({ error: { code: 'COMMAND_UNKNOWN', message: `unknown action ${action}` } }),
          { status: 400, headers });
      }

      // v1.1 extensions stay disabled in v1 (09 §9.10: 409 FEATURE_NOT_ENABLED).
      if (EXTENSION_GOD_ACTIONS.includes(action)) {
        return new Response(JSON.stringify({ error: { code: 'FEATURE_NOT_ENABLED', message: `${action} requires v1.1` } }),
          { status: 409, headers });
      }

      // Queue command (202 queued, not applied)
      const record: CommandRecord = {
        commandId, payloadHash: hash, action, params,
        status: 'queued', tick: state.getTick(), step: 0, createdAt: new Date().toISOString(),
      };
      commands.set(commandId, record);

      return new Response(JSON.stringify(record), { status: 202, headers });
    }

    // Scheduler controls
    if ((url.pathname === '/api/v1/sim/pause' || url.pathname === '/api/v1/sim/speed') && req.method === 'POST') {
      let body: any;
      try {
        body = await req.json();
      } catch {
        return new Response(JSON.stringify({ error: { code: 'BAD_JSON', message: 'invalid JSON body' } }),
          { status: 400, headers });
      }

      const { commandId } = body;
      if (!commandId) {
        return new Response(JSON.stringify({ error: { code: 'COMMAND_MISSING_FIELDS', message: 'commandId required' } }),
          { status: 400, headers });
      }

      if (url.pathname === '/api/v1/sim/pause') {
        state.setPaused(Boolean(body.paused));
      } else if (url.pathname === '/api/v1/sim/speed') {
        if (body.speed && [1, 10, 60, 600].includes(body.speed)) {
          state.setSpeed(body.speed);
        } else {
          return new Response(JSON.stringify({ error: { code: 'SPEED_INVALID', message: 'speed must be 1, 10, 60 or 600' } }),
            { status: 400, headers });
        }
      }

      const record: CommandRecord = {
        commandId, payloadHash: payloadHash(url.pathname, body), action: url.pathname, params: body,
        status: 'queued', tick: state.getTick(), step: 0, createdAt: new Date().toISOString(),
      };
      commands.set(commandId, record);

      return new Response(JSON.stringify(record), { status: 202, headers });
    }

    // Live read models (09 §9.2): authoritative provider data, never hardcoded stubs.
    if (url.pathname.match(/^\/api\/v1\/agents\/[^/]+\/portfolio$/) && req.method === 'GET') {
      const agentId = url.pathname.split('/')[4]!;
      const portfolio = state.getAgentPortfolio?.(agentId) ?? null;
      if (!portfolio) {
        return new Response(JSON.stringify({ error: { code: 'AGENT_NOT_FOUND', message: agentId } }),
          { status: 404, headers });
      }
      return new Response(JSON.stringify(portfolio), { headers });
    }
    if (url.pathname === '/api/v1/newspaper' && req.method === 'GET') {
      const issue = state.getNewspaper?.() ?? { issues: [] };
      return new Response(JSON.stringify(issue), { headers });
    }
    if (url.pathname === '/api/v1/reports' && req.method === 'GET') {
      const reports = state.getReports?.() ?? { reports: [] };
      return new Response(JSON.stringify(reports), { headers });
    }

    return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'endpoint not found' } }),
      { status: 404, headers });
  };

  return { handle, state };
}

/** 09 §9.2 REST API server (tests and standalone use). */
export async function createApiServer(options: ApiServerOptions): Promise<ApiServer> {
  const { handle } = createApiHandler({ operatorToken: options.operatorToken });

  const server = Bun.serve({
    port: options.port,
    hostname: options.host ?? '127.0.0.1',
    fetch: handle,
  });

  return {
    port: server.port ?? options.port,
    stop: async () => { server.stop(); },
  };
}

export { redactCredentials };
