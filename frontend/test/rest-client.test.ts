import { describe, expect, test } from 'bun:test';
import { RestClient, type FetchLike } from '../src/state/rest-client.ts';

type Call = { url: string; init?: RequestInit };

function stubClient() {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ status: 'queued' }), { status: 202 });
  };
  const client = new RestClient('http://127.0.0.1:3000', 'tok', fetchImpl);
  return { calls, client };
}

describe('REST intent client (09 §9.2, 18 §18.10)', () => {
  test('world command posts to commands endpoint with commandId and auth', async () => {
    const { calls, client } = stubClient();
    await client.postWorldCommand('cmd-1', 'fine', { targetId: 'a001', amountPfennig: 10 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://127.0.0.1:3000/api/v1/world/commands');
    expect(calls[0]!.init?.method).toBe('POST');
    const headers = calls[0]!.init?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer tok');
    const body = JSON.parse(calls[0]!.init!.body as string);
    expect(body).toEqual({ commandId: 'cmd-1', action: 'fine', params: { targetId: 'a001', amountPfennig: 10 } });
  });

  test('speed and pause are control intents, not state mutations', async () => {
    const { calls, client } = stubClient();
    await client.setSpeed('sp-1', 60);
    await client.setPaused('pa-1', true);
    expect(calls[0]!.url).toBe('http://127.0.0.1:3000/api/v1/sim/speed');
    expect(JSON.parse(calls[0]!.init!.body as string)).toEqual({ commandId: 'sp-1', speed: 60 });
    expect(calls[1]!.url).toBe('http://127.0.0.1:3000/api/v1/sim/pause');
    expect(JSON.parse(calls[1]!.init!.body as string)).toEqual({ commandId: 'pa-1', paused: true });
  });

  test('status read is a plain GET', async () => {
    const { calls, client } = stubClient();
    await client.getStatus();
    expect(calls[0]!.init?.method ?? 'GET').toBe('GET');
    expect(calls[0]!.url).toBe('http://127.0.0.1:3000/api/v1/world/status');
  });

  test('read-model GETs include bearer token', async () => {
    const { calls, client } = stubClient();
    await client.getPortfolio('a001');
    await client.getNewspaper();
    await client.getReports();
    expect(calls.map((c) => c.url)).toEqual([
      'http://127.0.0.1:3000/api/v1/agents/a001/portfolio',
      'http://127.0.0.1:3000/api/v1/newspaper',
      'http://127.0.0.1:3000/api/v1/reports',
    ]);
    for (const c of calls) {
      expect((c.init?.headers as Record<string, string>)['Authorization']).toBe('Bearer tok');
    }
  });

  test('client exposes no simulation mutation methods', () => {
    const names = Object.getOwnPropertyNames(RestClient.prototype);
    for (const n of names) {
      expect(n).not.toMatch(/apply|mutate|setState|updateState|simulat/i);
    }
  });
});

describe('default fetch binding (browser Illegal-invocation guard, #42)', () => {
  test('default fetchImpl is a bound wrapper, not the raw global fetch', () => {
    const client = new RestClient('http://127.0.0.1:9', 'tok');
    const impl = (client as unknown as { fetchImpl: FetchLike }).fetchImpl;
    // The browser throws "Illegal invocation" when the raw global fetch is
    // called as an instance method (this = RestClient). The default must be
    // a wrapper that survives method-call invocation.
    expect(impl).not.toBe(fetch);
  });

  test('getStatus works end-to-end through the default impl', async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response(JSON.stringify({ tick: 7 })) });
    try {
      const client = new RestClient(`http://127.0.0.1:${server.port}`, 'tok');
      const res = await client.getStatus();
      expect((await res.json() as { tick: number }).tick).toBe(7);
    } finally {
      server.stop(true);
    }
  });
});
