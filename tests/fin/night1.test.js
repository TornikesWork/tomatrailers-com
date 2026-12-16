import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';
import { stock } from '../../src/fin/production.js';
import { getRate } from '../../src/fin/rates.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;
const buy = async (c, number, items, more = {}) => (await post(c, '/purchases', { number, date: '2026-12-01', currency: 'GEL', status: 'received', items, ...more })).data.purchase;
const sell = async (c, number, more = {}) => (await post(c, '/sales', { number, date: '2026-12-01', title: 'T', currency: 'GEL', price: '1000', cost: '400', ...more })).data.sale;

// Counts round trips: D1 allows 50 per request on the free plan, and a batch counts as one.
function counting(db) {
  const c = { n: 0 };
  const wrap = (s) => new Proxy(s, { get: (t, k) => k === 'raw_' ? t : k === 'bind' ? (...a) => wrap(t.bind(...a)) : ['all', 'first', 'run'].includes(k) ? (...a) => { c.n++; return t[k](...a); } : t[k] });
  c.db = { prepare: (q) => wrap(db.prepare(q)), batch: (l) => { c.n++; return db.batch(l.map((s) => s.raw_)); } };
  return c;
}

describe('database limits', () => {
  it('stock takes the same few queries however many purchases there are', async () => {
    const c = await setupOwner();
    for (let i = 0; i < 12; i++) await buy(c, 'PO-' + i, [{ name: 'ნაწილი ' + i, qty: i + 1, unit_price: '10' }]);
    const k = counting(env.DB);
    const items = await stock(k.db);
    expect(items.map((x) => x.left).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(k.n).toBeLessThan(6);
  });
  it('the party statement still adds up several purchases', async () => {
    const c = await setupOwner();
    const s = (await post(c, '/parties', { name: 'Factory', kind: 'supplier' })).data.party;
    for (const n of ['A', 'B', 'C']) await buy(c, n, [{ name: 'x', qty: 2, unit_price: '10' }], { supplier_id: s.id });
    const st = await get(c, `/parties/${s.id}/statement`);
    expect(st.purchases).toHaveLength(3);
    expect(st.payable).toEqual({ GEL: 6000 });
  });
  it('entries can be listed more than 100 at a time', async () => {
    const c = await setupOwner();
    const now = Date.now();
    await env.DB.batch(Array.from({ length: 130 }, (_, i) => env.DB.prepare("INSERT INTO fin_entries (id, date, memo, status, created_by, created) VALUES (?, '2026-12-01', '', 'posted', 'u', ?)").bind('e' + i, now + i)));
    const r = await call(F + '/entries?limit=200', { cookie: c });
    expect(r.status).toBe(200);
    expect(r.data.entries).toHaveLength(130);
  });
});

describe('sales', () => {
  it('a delivered sale cannot be put back to reserved by an edit', async () => {
    const c = await setupOwner();
    const s = await sell(c, 'S-1');
    expect((await post(c, `/sales/${s.id}/deliver`, { date: '2026-12-05' })).status).toBe(200);
    expect((await put(c, '/sales/' + s.id, { status: 'reserved' })).status).toBe(409);
    expect((await put(c, '/sales/' + s.id, { note: 'ok' })).status).toBe(200);
    expect((await get(c, '/sales/' + s.id)).sale.status).toBe('delivered');
  });
  it('delivery and an edit or cancel at the same moment never leave books and sale apart', async () => {
    const c = await setupOwner();
    for (let i = 0; i < 6; i++) {
      const s = await sell(c, 'S-' + i);
      await Promise.all([
        post(c, `/sales/${s.id}/deliver`, { date: '2026-12-05' }),
        i % 2 ? post(c, `/sales/${s.id}/cancel`) : put(c, '/sales/' + s.id, { price: '2000' }),
        post(c, `/sales/${s.id}/payments`, { date: '2026-12-05', amount: '100', account_id: 'acc-1110' }),
      ]);
      const v = await get(c, '/sales/' + s.id);
      expect(v.sale.status === 'delivered').toBe(!!v.sale.revenue_entry_id);
      if (v.sale.status === 'cancelled') expect(v.payments).toHaveLength(0);
      if (v.sale.revenue_entry_id) {
        const l = await env.DB.prepare("SELECT debit_gel FROM fin_lines WHERE entry_id = ? AND account_id = 'acc-1410'").bind(v.sale.revenue_entry_id).first();
        expect(l.debit_gel).toBe(v.sale.price_minor);
      }
    }
  });
});

it('a purchase whose parts are in production stays received', async () => {
  const c = await setupOwner();
  const p = await buy(c, 'PO-1', [{ name: 'ღერძი', sku: 'AX-9', qty: 2, unit_price: '100' }]);
  const item = (await get(c, '/materials')).items[0];
  const wo = (await post(c, '/work-orders', { number: 'WO-1', title: 'Teardrop', start_date: '2026-12-02' })).data.work_order;
  expect((await put(c, '/purchases/' + p.id, { status: 'ordered' })).status).toBe(200); // nothing used yet
  await put(c, '/purchases/' + p.id, { status: 'received' });
  expect((await post(c, `/work-orders/${wo.id}/materials`, { purchase_item_id: item.id, qty: '1' })).status).toBe(200);
  expect((await put(c, '/purchases/' + p.id, { status: 'ordered' })).status).toBe(409);
  expect((await put(c, '/purchases/' + p.id, { status: 'closed' })).status).toBe(200);

  const byPart = await get(c, '/search?q=' + encodeURIComponent('ax-9'));
  expect(byPart.purchases.map((x) => x.number)).toEqual(['PO-1']);
  expect((await get(c, '/search?q=WO-1')).work_orders).toHaveLength(1);
});

it('a future day uses the latest rate without storing it as official', async () => {
  const now = Date.parse('2026-12-16T10:00:00Z');
  const nbg = (rate) => async () => Response.json([{ currencies: [{ code: 'USD', quantity: 1, rate }] }]);
  expect(await getRate(env.DB, '2026-12-20', 'USD', nbg(2.7), now)).toBe(2_700_000);
  expect(await getRate(env.DB, '2026-12-20', 'USD', nbg(2.8), now + 4 * 864e5)).toBe(2_800_000);
  expect(await getRate(env.DB, '2026-12-20', 'USD', nbg(2.9), now + 5 * 864e5)).toBe(2_800_000); // stored by now
});

it('home lists returned rentals with unpaid rent or a deposit still held', async () => {
  const c = await setupOwner();
  const u = (await post(c, '/rental-units', { name: 'T1', daily_rate: '100', deposit: '200' })).data.unit;
  const b = (await post(c, '/bookings', { unit_id: u.id, customer_name: 'ნინო', start_date: '2026-12-01', end_date: '2026-12-03' })).data.booking;
  const pay = (kind, amount) => post(c, `/bookings/${b.id}/payments`, { kind, amount, date: '2026-12-03', account_id: 'acc-1110' });
  await pay('deposit', '200'); await pay('rent', '150');
  expect((await get(c, '/reports/todo')).unsettled).toEqual([]);
  expect((await put(c, '/bookings/' + b.id, { status: 'cancelled' })).status).toBe(409);
  await put(c, '/bookings/' + b.id, { status: 'returned' });
  expect((await get(c, '/reports/todo')).unsettled).toMatchObject([{ rent_due: 5000, deposit_held: 20000 }]);
  await pay('rent', '50'); await pay('deposit_return', '200');
  expect((await get(c, '/reports/todo')).unsettled).toEqual([]);
});

it('a receipt rejected by mistake can be brought back', async () => {
  const c = await setupOwner();
  const d = (await call(F + '/documents', { method: 'POST', cookie: c, raw: new Uint8Array([1, 2, 3]), headers: { 'content-type': 'image/png', 'x-filename': 'a.png', 'x-no-ai': '1' } })).data.document;
  expect((await post(c, `/documents/${d.id}/restore`)).status).toBe(409);
  await post(c, `/documents/${d.id}/reject`, {});
  expect((await post(c, `/documents/${d.id}/restore`)).status).toBe(200);
  expect((await get(c, '/documents/' + d.id)).document.status).toBe('skipped');
});

it('the app never uses the browser\'s own dialogs', async () => {
  const js = (await (await call('/app.js')).res.text?.()) ?? '';
  expect(js.length).toBeGreaterThan(1000);
  expect(js).not.toMatch(/(?<![\w.])(alert|confirm|prompt)\(/);
});
