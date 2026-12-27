import { describe, expect, test } from 'bun:test';
import { createApiHandler } from '../src/api/server.ts';

describe('live read-model REST endpoints (09 §9.2, #57)', () => {
  const auth = { Authorization: 'Bearer test-token' };

  test('portfolio, newspaper and reports return authoritative provider data', async () => {
    const { handle, state } = createApiHandler({ operatorToken: 'test-token' });
    state.getAgentPortfolio = (id) => ({ id, name: 'Cäcilia Wolf', professionKey: 'night_watchman', health: 95 });
    state.getNewspaper = () => ({ id: 'weekly-1', headline: 'TheCity Weekly — Year 1, Day 7', sections: [] });
    state.getReports = () => ({ bundle: 'newspaper', population: 140, reports: [] });

    const portfolio = await handle(new Request('http://127.0.0.1/api/v1/agents/a001/portfolio', { headers: auth }));
    expect(portfolio.status).toBe(200);
    expect(await portfolio.json()).toMatchObject({ id: 'a001', name: 'Cäcilia Wolf', health: 95 });

    const newspaper = await handle(new Request('http://127.0.0.1/api/v1/newspaper', { headers: auth }));
    expect(newspaper.status).toBe(200);
    expect(await newspaper.json()).toMatchObject({ id: 'weekly-1' });

    const reports = await handle(new Request('http://127.0.0.1/api/v1/reports', { headers: auth }));
    expect(reports.status).toBe(200);
    expect(await reports.json()).toMatchObject({ population: 140 });
  });
});
