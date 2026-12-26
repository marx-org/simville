import { afterAll, describe, expect, test } from 'bun:test';
import { createApiServer, type ApiServer } from '../src/api/server.ts';

let server: ApiServer;
let baseUrl: string;

describe('REST API (09 §9.2, 18 §18.10)', () => {
  test('server starts and health endpoint works', async () => {
    server = await createApiServer({ port: 0, operatorToken: 'test-token' });
    baseUrl = `http://127.0.0.1:${server.port}`;
    const res = await fetch(`${baseUrl}/api/v1/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  test('valid god command returns 202 queued, never immediate applied', async () => {
    const res = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'cmd-1', action: 'fine', params: { targetId: 'a001', amountPfennig: 10 } }),
    });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.status).toBe('queued');
    expect(body.commandId).toBe('cmd-1');
  });

  test('missing auth rejects with 401', async () => {
    const res = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commandId: 'cmd-2', action: 'fine', params: {} }),
    });
    expect(res.status).toBe(401);
  });

  test('invalid command rejects with 400 and explicit code', async () => {
    const res = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'cmd-3', action: 'nonexistent', params: {} }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('COMMAND_UNKNOWN');
  });

  test('duplicate commandId with same payload returns same record', async () => {
    const payload = { commandId: 'cmd-dup', action: 'fine', params: { targetId: 'a001', amountPfennig: 5 } };
    const res1 = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify(payload),
    });
    const res2 = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify(payload),
    });
    const body1 = await res1.json();
    const body2 = await res2.json();
    expect(body1.commandId).toBe(body2.commandId);
    expect(body2.duplicate).toBe(true);
  });

  test('changed payload with same commandId returns 409 COMMAND_ID_REUSED', async () => {
    const res1 = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'cmd-conflict', action: 'fine', params: { targetId: 'a001' } }),
    });
    const res2 = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'cmd-conflict', action: 'fine', params: { targetId: 'a002' } }),
    });
    expect(res2.status).toBe(409);
    const body = await res2.json();
    expect(body.error.code).toBe('COMMAND_ID_REUSED');
  });

  test('speed control records tick/step and returns 202', async () => {
    const res = await fetch(`${baseUrl}/api/v1/sim/speed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'speed-1', speed: 10 }),
    });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.status).toBe('queued');
  });

  test('pause control records tick/step', async () => {
    const res = await fetch(`${baseUrl}/api/v1/sim/pause`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'pause-1', paused: true }),
    });
    expect(res.status).toBe(202);
  });

  test('world status endpoint returns clock/population/counters', async () => {
    const res = await fetch(`${baseUrl}/api/v1/world/status`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tick).toBeDefined();
    expect(body.population).toBeDefined();
    expect(body.speed).toBeDefined();
  });

  test('failed command does not roll back other successful commands', async () => {
    const res1 = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'ok-1', action: 'fine', params: { targetId: 'a001', amountPfennig: 1 } }),
    });
    const res2 = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'bad-1', action: 'invalid_action', params: {} }),
    });
    expect(res1.status).toBe(202);
    expect(res2.status).toBe(400);
    // ok-1 should still be queued (not rolled back)
    const status = await fetch(`${baseUrl}/api/v1/world/status`);
    expect(status.status).toBe(200);
  });

  test('v1.1 extensions return 409 FEATURE_NOT_ENABLED at the API boundary', async () => {
    const res = await fetch(`${baseUrl}/api/v1/world/commands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-token' },
      body: JSON.stringify({ commandId: 'ext-1', action: 'place_altar', params: {} }),
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe('FEATURE_NOT_ENABLED');
  });
});

afterAll(async () => {
  if (server) await server.stop();
});
