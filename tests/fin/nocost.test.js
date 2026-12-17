import { describe, it, expect } from 'vitest';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body = {}) => call(F + p, { method: 'POST', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;

describe('a sale delivered without a cost', () => {
  it('is listed, counted in the model report and in the month check, until the cost is there', async () => {
    const c = await setupOwner();
    const sell = async (number, cost, date) => {
      const s = (await post(c, '/sales', { number, date, title: 'Teardrop', currency: 'GEL', price: '1000', cost, status: 'reserved' })).data.sale;
      if (date) expect((await post(c, `/sales/${s.id}/deliver`, { date })).status).toBe(200);
      return s;
    };
    await sell('S-1', '0', '2026-11-10'); await sell('S-2', '400', '2026-11-11'); await sell('S-3', '0', '2026-12-01');
    await post(c, '/sales', { number: 'S-4', date: '2026-11-12', title: 'x', currency: 'GEL', price: '5', cost: '0', status: 'reserved' });
    expect((await get(c, '/sales?status=nocost')).sales.map((s) => s.number).sort()).toEqual(['S-1', 'S-3']);
    expect((await get(c, '/reports/models?from=2026-11-01&to=2026-11-30')).models).toEqual([expect.objectContaining({ units: 2, no_cost: 1 })]);
    const check = async (m) => (await get(c, '/reports/month-check?month=' + m)).no_cost;
    expect(await check('2026-11')).toBe(1);
    expect(await check('2026-10')).toBe(0);
  });
});
