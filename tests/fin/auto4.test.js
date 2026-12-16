import { describe, it, expect } from 'vitest';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;

describe('nothing is owed on what was cancelled', () => {
  it('booking', async () => {
    const c = await setupOwner();
    const u = (await post(c, '/rental-units', { name: 'T1', daily_rate: '100', deposit: '50' })).data.unit.id;
    const b = (await post(c, '/bookings', { unit_id: u, start_date: '2026-11-10', end_date: '2026-11-12', customer_name: 'ნინო' })).data;
    expect(b.calc.rent_due).toBe(20000);
    await put(c, `/bookings/${b.booking.id}`, { status: 'cancelled' });
    expect((await get(c, `/bookings/${b.booking.id}`)).calc).toMatchObject({ rent_due: 0, rent_paid: 0, deposit_held: 0 });
  });
  it('sale, also in the accountant file, where an offer is not a debt either', async () => {
    const c = await setupOwner();
    const sale = async (number, status) => (await post(c, '/sales', { number, title: number, date: '2026-11-10', price: '1000', cost: '1', status })).data;
    const x = await sale('S-X', 'reserved'); await sale('S-Q', 'quote'); await sale('S-R', 'reserved');
    expect(x.calc.balance_minor).toBe(100000);
    await post(c, `/sales/${x.sale.id}/cancel`);
    expect((await get(c, `/sales/${x.sale.id}`)).calc.balance_minor).toBe(0);
    const csv = await (await call(F + '/export/sales.csv?from=2026-11-01&to=2026-11-30', { cookie: c })).res.text();
    const left = (n) => csv.split('\r\n').find((l) => l.startsWith(n)).split(',')[10];
    expect([left('S-X'), left('S-Q'), left('S-R')]).toEqual(['0.00', '0.00', '1000.00']);
  });
});

it('report: rent received and days rented for each unit', async () => {
  const c = await setupOwner();
  const unit = async (name) => (await post(c, '/rental-units', { name, daily_rate: '100', deposit: '50' })).data.unit.id;
  const a = await unit('A'), b = await unit('B'); await unit('C');
  const book = async (unit_id, start_date, end_date) => (await post(c, '/bookings', { unit_id, start_date, end_date, customer_name: 'ნინო' })).data.booking.id;
  const pay = (id, kind, date, amount) => post(c, `/bookings/${id}/payments`, { kind, date, amount, account_id: 'acc-1110' });
  const a1 = await book(a, '2026-10-30', '2026-11-03'); // 2 of its 4 days are in November
  const a2 = await book(a, '2026-11-29', '2026-12-02'); // 2 of its 3 days
  const gone = await book(b, '2026-11-05', '2026-11-09');
  await put(c, `/bookings/${gone}`, { status: 'cancelled' });
  await pay(a1, 'rent', '2026-11-01', '400'); await pay(a1, 'deposit', '2026-11-01', '50');
  await pay(a2, 'rent', '2026-12-01', '300');
  const r = async (from, to) => (await get(c, `/reports/units?from=${from}&to=${to}`)).units;
  expect(await r('2026-11-01', '2026-11-30')).toEqual([{ id: a, name: 'A', bookings: 2, days: 4, income_gel: 40000 }]);
  // Registered for VAT: the report equals what was posted to rent income (6120).
  await put(c, '/settings/vat_from', { date: '2026-12-01' });
  const b2 = await book(b, '2026-12-10', '2026-12-11');
  await pay(b2, 'rent', '2026-12-10', '118');
  const units = await r('2026-11-01', '2026-12-31');
  expect(units.map((x) => [x.name, x.days, x.income_gel])).toEqual([['A', 5, 40000 + 30000], ['B', 1, 10000]]);
  const pl = (await get(c, '/reports/statements?from=2026-11-01&to=2026-12-31')).pl.income.find((x) => x.code === '6120');
  expect(units.reduce((t, x) => t + x.income_gel, 0)).toBe(pl.amount);
  expect((await call(F + '/reports/units?from=2026-12-31&to=2026-01-01', { cookie: c })).status).toBe(400);
  expect((await call(F + '/reports/units?from=2026-01-01&to=2026-12-31')).status).toBe(401);
});
