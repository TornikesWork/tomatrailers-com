import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;
const rate = (date, cur, micro) => env.DB.prepare("INSERT INTO fin_rates (date, currency, rate_micro, source) VALUES (?,?,?,'nbg')").bind(date, cur, micro).run();

describe('a sale in one currency paid in another', () => {
  it('the debt goes down at the rate of the payment day, everywhere it is shown', async () => {
    const c = await setupOwner();
    await rate('2026-12-01', 'USD', 2_700_000); await rate('2026-12-10', 'USD', 2_500_000);
    const who = (await post(c, '/parties', { name: 'ნინო', kind: 'customer' })).data.party.id;
    const s = (await post(c, '/sales', { number: 'S-1', title: 'T', date: '2026-12-01', currency: 'USD', price: '1000', cost: '0', customer_id: who })).data.sale;
    const pay = (date, amount, currency) => post(c, `/sales/${s.id}/payments`, { date, amount, currency, account_id: 'acc-1110' });
    const r = await pay('2026-12-10', '1000', 'GEL'); // 1000 / 2.5 = 400 USD, not 1000 / 2.7
    expect(r.status).toBe(200);
    expect(r.data.calc).toMatchObject({ paid_minor: 40000, balance_minor: 60000, paid_gel: 100000 });
    expect(r.data.payments[0]).toMatchObject({ currency: 'GEL', amount_minor: 100000, sale_minor: 40000, worth_minor: 40000 });
    const todo = await get(c, '/reports/todo');
    expect((await get(c, '/reports/forecast')).in_total).toEqual({ USD: 60000 });
    expect(todo.owed[0].balance_minor).toBe(60000);
    expect(todo.owed_totals).toEqual([{ currency: 'USD', balance_minor: 60000, n: 1 }]);
    expect((await get(c, '/sales')).sales[0].paid_minor).toBe(40000);
    expect((await get(c, `/parties/${who}/statement`)).receivable).toEqual({ USD: 60000 });
    const csv = await (await call(F + '/export/sales.csv?from=2026-12-01&to=2026-12-31', { cookie: c })).res.text();
    expect(csv.split('\r\n')[1]).toContain('1000.00,400.00,600.00');
    await pay('2026-12-10', '1500', 'GEL');
    expect((await get(c, '/sales?status=unpaid')).sales).toEqual([]);
    expect((await get(c, '/reports/todo')).owed).toEqual([]);
  });
  it('a lari sale paid in dollars; a payment recorded before this change uses the rate of the sale', async () => {
    const c = await setupOwner();
    await rate('2026-12-01', 'USD', 2_700_000); await rate('2026-12-10', 'USD', 2_500_000);
    const s = (await post(c, '/sales', { number: 'S-1', title: 'T', date: '2026-12-01', price: '1000', cost: '0' })).data.sale;
    const r = await post(c, `/sales/${s.id}/payments`, { date: '2026-12-10', amount: '100', currency: 'USD', account_id: 'acc-1110' });
    expect(r.data.calc).toMatchObject({ paid_minor: 25000, balance_minor: 75000 });
    const u = (await post(c, '/sales', { number: 'S-2', title: 'T', date: '2026-12-01', currency: 'USD', price: '1000', cost: '0' })).data.sale;
    await post(c, `/sales/${u.id}/payments`, { date: '2026-12-10', amount: '270', currency: 'GEL', account_id: 'acc-1110' });
    await env.DB.prepare('UPDATE fin_sale_payments SET sale_minor = NULL, sale_currency = NULL WHERE sale_id = ?').bind(u.id).run();
    expect((await get(c, '/sales/' + u.id)).calc.paid_minor).toBe(10000);
    expect((await get(c, '/sales')).sales.find((x) => x.id === u.id).paid_minor).toBe(10000);
    // The price is moved to another currency afterwards: the stored dollars no longer fit, nothing is mixed up.
    await put(c, '/sales/' + u.id, { currency: 'GEL', price: '2700' });
    expect((await get(c, '/sales/' + u.id)).calc).toMatchObject({ paid_minor: 27000, balance_minor: 243000 });
  });
});

it('hours saved while the work order is being finished do not change a finished order', async () => {
  const c = await setupOwner();
  for (let i = 0; i < 6; i++) {
    const w = (await post(c, '/work-orders', { number: 'W' + i, title: 'T', start_date: '2026-12-01' })).data.work_order.id;
    const [save] = await Promise.all([put(c, '/work-orders/' + w, { labor_hours: '9' }), post(c, `/work-orders/${w}/done`, {})]);
    const now = (await get(c, '/work-orders/' + w)).work_order;
    expect([save.status, now.labor_hours]).toEqual(save.status === 200 ? [200, 9] : [409, 0]);
  }
});
