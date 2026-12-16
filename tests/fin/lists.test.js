import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';
import { nextNumber } from '../../src/fin/listing.js';
import { previousRange } from '../../src/fin/reports.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;
const tbs = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const addMonths = (p, n) => { const [y, m] = p.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };

describe('long lists', () => {
  it('sales: text, status, unpaid and pages', async () => {
    const c = await setupOwner();
    const party = (await post(c, '/parties', { name: 'გიორგი', kind: 'customer' })).data.party;
    const mk = async (i, more) => (await post(c, '/sales', { number: 'S-' + i, date: '2026-12-0' + i, title: 'Teardrop', currency: 'GEL', price: '100', cost: '0', ...more })).data.sale;
    const a = await mk(1, { customer_id: party.id, serial: 'VIN_77' });
    await mk(2); await mk(3, { status: 'quote' });
    await post(c, `/sales/${a.id}/payments`, { date: '2026-12-05', amount: '100', account_id: 'acc-1110' });
    const nums = async (q) => (await get(c, '/sales?' + q)).sales.map((s) => s.number);
    expect(await nums('')).toEqual(['S-3', 'S-2', 'S-1']);
    expect(await nums('q=' + encodeURIComponent('გიორგი'))).toEqual(['S-1']);
    expect(await nums('q=vin_7')).toEqual(['S-1']);
    expect(await nums('q=%25')).toEqual([]); // a % sign is text, not a wildcard
    expect(await nums('status=unpaid')).toEqual(['S-2']);
    expect(await nums('status=quote')).toEqual(['S-3']);
    const p1 = await get(c, '/sales?limit=2'), p2 = await get(c, '/sales?limit=2&offset=2');
    expect([p1.sales.length, p1.more, p1.unpaid, p2.sales.length, p2.more]).toEqual([2, true, 1, 1, false]);
  });
  it('purchases by part code, work orders by state', async () => {
    const c = await setupOwner();
    await post(c, '/purchases', { number: 'PO-1', date: '2026-12-01', currency: 'GEL', items: [{ name: 'ღერძი', sku: 'AX-9', qty: 1, unit_price: '5' }] });
    await post(c, '/purchases', { number: 'PO-2', date: '2026-12-01', currency: 'GEL', items: [] });
    expect((await get(c, '/purchases?q=ax-9')).purchases.map((p) => p.number)).toEqual(['PO-1']);
    expect((await get(c, '/purchases?status=ordered')).purchases).toHaveLength(2);
    const w = (await post(c, '/work-orders', { number: 'WO-1', title: 'A', start_date: '2026-12-01' })).data.work_order;
    await post(c, '/work-orders', { number: 'WO-2', title: 'B', start_date: '2026-12-01' });
    await post(c, `/work-orders/${w.id}/materials`, { name: 'ფიცარი', unit_cost: '5', qty: '1' });
    await post(c, `/work-orders/${w.id}/done`, {});
    expect((await get(c, '/work-orders?status=unsold')).work_orders.map((x) => x.number)).toEqual(['WO-1']);
    expect((await get(c, '/work-orders?q=wo-2&status=open')).work_orders).toHaveLength(1);
  });
});

it('the next number continues the owner\'s own numbering', async () => {
  const c = await setupOwner();
  const add = (number, created) => env.DB.prepare("INSERT INTO fin_work_orders (id, number, title, status, start_date, created_by, created) VALUES (?,?,'t','open','2026-12-01','u',?)").bind(number, number, created).run();
  expect(await nextNumber(env.DB, 'wo')).toBe('WO-001');
  await add('WO-009', 1); await add('WO-012', 2); await add('WO-003', 3);
  expect(await nextNumber(env.DB, 'wo')).toBe('WO-013');
  await add('T-2026-07', 4);
  expect(await nextNumber(env.DB, 'wo', 2026)).toBe('T-2026-08');
  expect(await nextNumber(env.DB, 'wo', 2027)).toBe('T-2027-01');
  await add('სპეციალური', 5);
  expect(await nextNumber(env.DB, 'wo')).toBe('WO-001');
  expect((await get(c, '/next-number?kind=sale')).number).toMatch(/^S-20\d\d-01$/);
  expect((await call(F + '/next-number?kind=constructor', { cookie: c })).status).toBe(400);
});

describe('recurring costs of earlier months', () => {
  const setup = async (monthsOld) => {
    const c = await setupOwner();
    const id = (await post(c, '/recurring', { name: 'ქირა', amount: '800', day: 1, expense_account_id: 'acc-7310', pay_account_id: 'acc-1210' })).data.items[0].id;
    const now = tbs().slice(0, 7);
    await env.DB.prepare('UPDATE fin_recurring SET created = ? WHERE id = ?').bind(Date.parse(addMonths(now, -monthsOld) + '-10'), id).run();
    return { c, id, now };
  };
  it('stay in the to-do until posted for that month or skipped', async () => {
    const { c, id, now } = await setup(2);
    const prev = addMonths(now, -1), old = addMonths(now, -2);
    expect((await get(c, '/reports/todo')).recurring.map((r) => [r.period, r.late])).toEqual([[old, true], [prev, true], [now, false]]);
    expect((await post(c, `/recurring/${id}/post`, { period: prev })).status).toBe(200);
    const e = await env.DB.prepare("SELECT date, memo FROM fin_entries ORDER BY created DESC LIMIT 1").first();
    expect(e).toEqual({ date: prev + '-01', memo: `ქირა · ${prev}` });
    expect((await post(c, `/recurring/${id}/post`, { period: prev })).status).toBe(409);
    expect((await post(c, `/recurring/${id}/skip`, { period: prev })).status).toBe(409); // already posted
    const s = await post(c, `/recurring/${id}/skip`, { period: old });
    expect(s.data.items[0]).toMatchObject({ open: [now], skipped: [old], due: true });
    expect((await post(c, `/recurring/${id}/skip`, { period: prev, undo: true })).status).toBe(409); // a posted month is undone by reversal only
    expect((await post(c, `/recurring/${id}/skip`, { period: old, undo: true })).data.items[0].open).toEqual([old, now]);
    expect((await get(c, '/recurring')).items[0].last_period).toBe(prev);
  });
  it('goes back three months at most and refuses bad or future months', async () => {
    const { c, id, now } = await setup(12);
    expect((await get(c, '/recurring')).items[0].open).toEqual([-3, -2, -1, 0].map((n) => addMonths(now, n)));
    for (const period of ['2026-13', 'x', addMonths(now, 1)]) {
      expect((await post(c, `/recurring/${id}/post`, { period })).status).toBe(400);
      expect((await post(c, `/recurring/${id}/skip`, { period })).status).toBe(400);
    }
    expect((await post(c, `/recurring/${id}/post`, { date: now + '-99' })).status).toBe(400);
  });
});

describe('comparison with the previous period', () => {
  it('picks the matching range', () => {
    const r = (a, b) => Object.values(previousRange(a, b));
    expect(r('2026-12-01', '2026-12-16')).toEqual(['2026-11-01', '2026-11-16']);
    expect(r('2026-03-01', '2026-03-31')).toEqual(['2026-02-01', '2026-02-28']);
    expect(r('2026-02-01', '2026-02-28')).toEqual(['2026-01-01', '2026-01-31']);
    expect(r('2026-01-01', '2026-12-16')).toEqual(['2025-01-01', '2025-12-16']);
    expect(r('2026-01-01', '2026-03-31')).toEqual(['2025-10-01', '2025-12-31']);
    expect(r('2026-12-10', '2026-12-16')).toEqual(['2026-12-03', '2026-12-09']);
  });
  it('the report carries both', async () => {
    const c = await setupOwner();
    const buy = (date, amount) => post(c, '/entries', { date, memo: 'x', lines: [{ account_id: 'acc-7310', side: 'debit', amount, currency: 'GEL' }, { account_id: 'acc-1110', side: 'credit', amount, currency: 'GEL' }] });
    expect((await buy('2026-11-05', '70')).status).toBe(200); await buy('2026-12-05', '100'); await buy('2026-11-25', '9');
    const d = await get(c, '/reports/statements?from=2026-12-01&to=2026-12-16');
    expect([d.pl.profit, d.prev.profit, d.prev.from]).toEqual([-10000, -7000, '2026-11-01']);
  });
});
