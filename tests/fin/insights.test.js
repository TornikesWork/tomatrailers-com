import { describe, it, expect } from 'vitest';
import { call, setupOwner, createUser } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;
const entry = (c, date, debit, credit, amount, memo = '', currency = 'GEL', rate) => post(c, '/entries', { date, memo, lines: [{ account_id: debit, side: 'debit', amount, currency, rate }, { account_id: credit, side: 'credit', amount, currency, rate }] });
const day = (n) => new Date(Date.now() + 4 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

describe('one account in detail', () => {
  it('opening + movements = closing, with a running balance, also after a reversal', async () => {
    const c = await setupOwner();
    await entry(c, '2026-10-20', 'acc-1210', 'acc-5110', '1000');
    await entry(c, '2026-11-05', 'acc-7110', 'acc-1210', '300', 'ღერძი');
    const x = (await entry(c, '2026-11-05', 'acc-7110', 'acc-1210', '50')).data;
    await entry(c, '2026-11-20', 'acc-1210', 'acc-6110', '200');
    const d = await get(c, '/reports/account/1210?from=2026-11-01&to=2026-11-30');
    expect(d).toMatchObject({ opening: 100000, debit: 20000, credit: 35000, closing: 85000, total: 3 });
    expect(d.moves.map((m) => m.balance)).toEqual([85000, 65000, 70000]);
    expect(d.moves[2]).toMatchObject({ memo: 'ღერძი', other: '7110 მასალები' });
    // income grows with credit
    expect(await get(c, '/reports/account/6110?from=2026-11-01&to=2026-11-30')).toMatchObject({ opening: 0, closing: 20000 });
    expect((await post(c, `/entries/${x.entry?.id || x.id}/reverse`, { memo: 'შეცდომა' })).status).toBe(200);
    const all = await get(c, `/reports/account/1210?from=2026-11-01&to=${day(0)}`);
    expect(all.closing).toBe(90000);
    expect(all.moves[0].balance).toBe(90000);
    const csv = await (await call(F + '/export/account/1210?from=2026-11-01&to=2026-11-30', { cookie: c })).res.text();
    const rows = csv.trim().split('\r\n');
    expect(rows[1]).toContain('1000.00'); expect(rows[2]).toContain('ღერძი'); expect(rows.at(-1)).toContain('850.00');
  });
  it('unknown account, bad period, staff', async () => {
    const c = await setupOwner();
    expect((await call(F + '/reports/account/9999?from=2026-11-01&to=2026-11-30', { cookie: c })).status).toBe(404);
    expect((await call(F + '/reports/account/1210?from=2026-12-01&to=2026-11-30', { cookie: c })).status).toBe(400);
    const s = await createUser(c, { email: 's@toma.ge', name: 'S', password: 'staff-pass-123', role: 'staff' });
    for (const p of ['/reports/account/1210?from=2026-11-01&to=2026-11-30', '/export/account/1210?from=2026-11-01&to=2026-11-30', '/reports/trend', '/export/trend.csv', '/reports/forecast', '/entries/similar']) {
      expect((await call(F + p, { cookie: s.cookie })).status, p).toBe(403);
      expect((await call(F + p)).status, p).toBe(401);
    }
  });
});

describe('months side by side', () => {
  it('agrees with the income statement', async () => {
    const c = await setupOwner(), m = day(0).slice(0, 7);
    await entry(c, m + '-01', 'acc-7110', 'acc-1210', '300');
    await entry(c, m + '-01', 'acc-1210', 'acc-6110', '1000');
    const d = await get(c, '/reports/trend?months=3');
    expect(d.months).toHaveLength(3);
    expect(d.expense).toEqual([expect.objectContaining({ code: '7110', values: [0, 0, 30000], total: 30000 })]);
    expect(d.profit).toEqual([0, 0, 70000]);
    const pl = (await get(c, `/reports/statements?from=${m}-01&to=${day(0)}`)).pl;
    expect(pl.profit).toBe(d.profit[2]);
    expect(await (await call(F + '/export/trend.csv?months=3', { cookie: c })).res.text()).toContain('მოგება (ზარალი),0.00,0.00,700.00,700.00');
  });
});

describe('next 30 days', () => {
  it('lists what is known and keeps currencies apart', async () => {
    const c = await setupOwner();
    expect(await get(c, '/reports/forecast')).toMatchObject({ now: 0, ins: [], outs: [], worst: 0, best: 0 });
    await entry(c, '2026-11-01', 'acc-1210', 'acc-5110', '1000');
    await entry(c, '2026-11-02', 'acc-7110', 'acc-3110', '120'); // bought, not paid yet
    const s = (await post(c, '/sales', { number: 'S-1', title: 'კემპერი', date: '2026-11-10', price: '5000', cost: '1', status: 'reserved' })).data.sale;
    await post(c, `/sales/${s.id}/payments`, { date: '2026-11-11', amount: '2000', currency: 'GEL', account_id: 'acc-1210' });
    await post(c, '/sales', { number: 'S-2', title: 'შეთავაზება', date: '2026-11-10', price: '9000', cost: '1', status: 'quote' });
    const p = await post(c, '/purchases', { number: 'PO-1', date: '2026-11-10', currency: 'USD', rate: '2.7', status: 'ordered', items: [{ name: 'LED', qty: 10, unit_price: '5' }] });
    expect(p.status).toBe(200);
    const u = (await post(c, '/rental-units', { name: 'T1', daily_rate: '100', deposit: '50' })).data.unit.id;
    const rent = async (a, b) => (await post(c, '/bookings', { unit_id: u, start_date: day(a), end_date: day(b), customer_name: 'ნინო' })).data.booking.id;
    const near = await rent(2, 4); await rent(60, 62);
    await post(c, `/bookings/${near}/payments`, { kind: 'deposit', date: day(0), amount: '50', account_id: 'acc-1210' });
    const d = await get(c, '/reports/forecast');
    expect(d.now).toBe(100000 + 200000 + 5000);
    expect(d.ins.map((x) => [x.kind, x.amount, x.when])).toEqual([['rent', 20000, day(2)], ['sale', 300000, null]]);
    expect(d.in_total).toEqual({ GEL: 320000 });
    expect(d.out_total).toEqual({ GEL: 12000 + 5000, USD: 5000 });
    expect(d.worst).toBe(305000 - 17000);
    expect(d.best).toBe(305000 - 17000 + 320000);
  });
  it('a monthly cost counts once per month that is still open', async () => {
    const c = await setupOwner(), today = day(0);
    const dd = Number(today.slice(8));
    const r = await post(c, '/recurring', { name: 'ქირა', amount: '800', day: Math.min(dd, 28), expense_account_id: 'acc-7310', pay_account_id: 'acc-1210' });
    const before = (await get(c, '/reports/forecast')).outs;
    expect(before[0]).toMatchObject({ kind: 'recurring', amount: 80000, when: `${today.slice(0, 7)}-${String(Math.min(dd, 28)).padStart(2, '0')}` });
    await post(c, `/recurring/${r.data.items[0].id}/post`, {});
    expect((await get(c, '/reports/forecast')).outs).toHaveLength(before.length - 1);
  });
});

describe('an entry that looks the same', () => {
  it('same accounts and amount within 3 days; not a reversed one, another amount or currency', async () => {
    const c = await setupOwner();
    const e = (await entry(c, '2026-11-10', 'acc-7110', 'acc-1210', '45.50', 'ჭანჭიკი')).data;
    const q = (o) => get(c, '/entries/similar?' + new URLSearchParams({ date: '2026-11-12', amount: '45,50', currency: 'GEL', debit: 'acc-7110', credit: 'acc-1210', ...o }));
    expect((await q()).entries).toEqual([expect.objectContaining({ date: '2026-11-10', memo: 'ჭანჭიკი' })]);
    for (const o of [{ date: '2026-11-14' }, { amount: '45' }, { currency: 'USD' }, { debit: 'acc-7910' }, { debit: 'acc-1210', credit: 'acc-7110' }, { amount: 'abc' }]) expect((await q(o)).entries, JSON.stringify(o)).toEqual([]);
    await post(c, `/entries/${e.entry?.id || e.id}/reverse`, {});
    expect((await q()).entries).toEqual([]);
  });
});
