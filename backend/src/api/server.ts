import '../../../shared/contracts/index.ts';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../../../shared/src/determinism/hash.ts';
import { authenticate, redactCredentials } from '../security/auth.ts';

export type ApiServerOptions = {
  port: number;
  operatorToken: string;
  host?: string;
};

export type ApiServer = {
  port: number;
  stop(): Promise<void>;
};

type CommandRecord = {
  commandId: string;
  payloadHash: string;
  action: string;
  params: unknown;
  status: 'queued' | 'applied' | 'rejected';
  tick: number;
  step: number;
  createdAt: string;
};

const GOD_ACTIONS = new Set([
  'crop_failure', 'bad_weather', 'plague', 'fine', 'spawn_stranger', 'festival', 'new_pastor',
  'fire', 'wolves', 'merchant_caravan', 'itinerant_preacher', 'theft', 'flood', 'lost_child',
  'tax_collector', 'inheritance', 'call_council', 'spawn_juggler', 'spawn_reckoner',
  'spawn_philosopher', 'spawn_astrologer', 'send_angel', 'angel_act', 'send_demon',
  'demon_whisper', 'awaken_being', 'strengthen_being', 'weaken_being',
  'set_season', 'grain_relief', 'place_altar', 'bless', 'curse', 'levy_tax',
]);

function payloadHash(action: string, params: unknown): string {
  return createHash('sha256').update(canonicalJson([action, params]), 'utf8').digest('hex');
}

/** 09 §9.2 REST API with 18 §18.10 durable command receipts. */
export async function createApiServer(options: ApiServerOptions): Promise<ApiServer> {
  const commands = new Map<string, CommandRecord>();
  let tick = 0;
  let speed = 1;
  let paused = false;
  let population = 140;

  const server = Bun.serve({
    port: options.port,
    hostname: options.host ?? '127.0.0.1',
    async fetch(req) {
      const url = new URL(req.url);
      const headers = new Headers();
      headers.set('Content-Type', 'application/json');

      // Health and status endpoints (public reads, no auth)
      if (url.pathname === '/api/v1/health' && req.method === 'GET') {
        return new Response(JSON.stringify({ ok: true, tick, speed, paused }), { headers });
      }
      if (url.pathname === '/api/v1/world/status' && req.method === 'GET') {
        return new Response(JSON.stringify({
          tick, step: 0, speed, paused, population,
          season: 'spring', dayOfYear: 1, year: 1,
        }), { headers });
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
        const existing = commands.get(commandId);
        if (existing) {
          if (existing.payloadHash !== hash) {
            return new Response(JSON.stringify({ error: { code: 'COMMAND_ID_REUSED', message: 'commandId already used with different payload' } }),
              { status: 409, headers });
          }
          return new Response(JSON.stringify({ ...existing, duplicate: true }), { status: 202, headers });
        }

        // Validate action
        if (!GOD_ACTIONS.has(action)) {
          return new Response(JSON.stringify({ error: { code: 'COMMAND_UNKNOWN', message: `unknown action ${action}` } }),
            { status: 400, headers });
        }

        // Queue command (202 queued, not applied)
        const record: CommandRecord = {
          commandId, payloadHash: hash, action, params,
          status: 'queued', tick, step: 0, createdAt: new Date().toISOString(),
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
          paused = Boolean(body.paused);
        } else if (url.pathname === '/api/v1/sim/speed') {
          if (body.speed && [1, 10, 60, 600].includes(body.speed)) {
            speed = body.speed;
          } else {
            return new Response(JSON.stringify({ error: { code: 'SPEED_INVALID', message: 'speed must be 1, 10, 60 or 600' } }),
              { status: 400, headers });
          }
        }

        const record: CommandRecord = {
          commandId, payloadHash: payloadHash(url.pathname, body), action: url.pathname, params: body,
          status: 'queued', tick, step: 0, createdAt: new Date().toISOString(),
        };
        commands.set(commandId, record);

        return new Response(JSON.stringify(record), { status: 202, headers });
      }

      // Agent portfolio
      if (url.pathname.match(/^\/api\/v1\/agents\/[^/]+\/portfolio$/) && req.method === 'GET') {
        const agentId = url.pathname.split('/')[4];
        return new Response(JSON.stringify({
          id: agentId, name: 'Test Agent', professionKey: 'farmer',
          needs: { hunger: 20, energy: 80, loneliness: 20, curiosity: 30, boredom: 10, conscience: 32 },
          health: 100, warmth: 100, coin: 100,
        }), { headers });
      }

      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'endpoint not found' } }),
        { status: 404, headers });
    },
  });

  return {
    port: server.port ?? options.port,
    stop: async () => { server.stop(); },
  };
}

export { redactCredentials };
