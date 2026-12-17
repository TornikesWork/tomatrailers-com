import { describe, it, expect } from 'vitest';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;
const TAKEN = 'ეს ნომერი უკვე არსებობს';

describe('a number is used once', () => {
  it('sale: new, renamed, two at the same moment', async () => {
    const c = await setupOwner();
    const sale = (number) => post(c, '/sales', { number, title: 'T', date: '2026-11-10', price: '1000' });
    const a = (await sale('S-1')).data.sale.id, b = (await sale('S-2')).data.sale.id;
    expect(await sale('S-1')).toMatchObject({ status: 409, data: { error: TAKEN } });
    expect(await put(c, `/sales/${b}`, { number: 'S-1' })).toMatchObject({ status: 409, data: { error: TAKEN } });
    expect((await put(c, `/sales/${a}`, { number: 'S-1', note: 'x' })).status).toBe(200);
    expect((await Promise.all([sale('S-3'), sale('S-3')])).map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await get(c, '/sales')).sales.length).toBe(3);
  });
  it('a refused sale does not take the finished camper', async () => {
    const c = await setupOwner();
    await post(c, '/sales', { number: 'S-1', title: 'T', date: '2026-11-10', price: '1000' });
    const w = (await post(c, '/work-orders', { number: 'W-1', title: 'Camper', start_date: '2026-11-01' })).data.work_order.id;
    await post(c, `/work-orders/${w}/done`, { date: '2026-11-05' });
    const sell = (number) => post(c, '/sales', { number, title: 'T', date: '2026-11-10', price: '1000', work_order_id: w });
    expect((await sell('S-1')).status).toBe(409);
    expect((await get(c, `/work-orders/${w}`)).work_order.sale_id).toBe(null);
    expect((await sell('S-2')).status).toBe(200);
  });
  it('work order renamed to a used number', async () => {
    const c = await setupOwner();
    const wo = async (number) => (await post(c, '/work-orders', { number, title: 'T', start_date: '2026-11-01' })).data.work_order.id;
    await wo('W-1');
    expect(await put(c, `/work-orders/${await wo('W-2')}`, { number: 'W-1' })).toMatchObject({ status: 409, data: { error: TAKEN } });
  });
});
