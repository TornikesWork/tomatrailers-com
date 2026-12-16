import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';

const bal = async (id) => (await env.DB.prepare('SELECT COALESCE(SUM(debit_gel - credit_gel), 0) AS b FROM fin_lines WHERE account_id = ?').bind(id).first()).b;
async function unit(c) {
  const r = await call('/api/fin/rental-units', { method: 'POST', cookie: c, body: { name: 'Teardrop #1', daily_rate: '150', deposit: '500' } });
  expect(r.status).toBe(200);
  return r.data.unit.id;
}
const book = (c, unit_id, start_date, end_date, extra = {}) =>
  call('/api/fin/bookings', { method: 'POST', cookie: c, body: { unit_id, start_date, end_date, customer_name: 'ნინო', phone: '599', ...extra } });

describe('rentals', () => {
  it('prices by days, blocks overlaps and allows same-day turnover', async () => {
    const c = await setupOwner();
    const u = await unit(c);
    const a = await book(c, u, '2026-12-10', '2026-12-13');
    expect(a.status).toBe(200);
    expect(a.data.booking).toMatchObject({ price_minor: 45000, deposit_minor: 50000 });
    expect(a.data.calc.days).toBe(3);
    expect((await book(c, u, '2026-12-12', '2026-12-14')).status).toBe(409);
    expect((await book(c, u, '2026-12-09', '2026-12-11')).status).toBe(409);
    expect((await book(c, u, '2026-12-13', '2026-12-15')).status).toBe(200);
    expect((await book(c, u, '2026-12-05', '2026-12-05')).status).toBe(422);
    // concurrent bookings of the same days: only one wins
    const [x, y] = await Promise.all([book(c, u, '2026-12-20', '2026-12-22'), book(c, u, '2026-12-21', '2026-12-23')]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
  });
  it('moving a booking onto another is refused; cancelling frees the days', async () => {
    const c = await setupOwner();
    const u = await unit(c);
    const a = await book(c, u, '2026-12-01', '2026-12-03');
    const b = await book(c, u, '2026-12-05', '2026-12-07');
    expect((await call(`/api/fin/bookings/${b.data.booking.id}`, { method: 'PUT', cookie: c, body: { start_date: '2026-12-02' } })).status).toBe(409);
    expect((await call(`/api/fin/bookings/${a.data.booking.id}`, { method: 'PUT', cookie: c, body: { status: 'cancelled' } })).status).toBe(200);
    expect((await call(`/api/fin/bookings/${b.data.booking.id}`, { method: 'PUT', cookie: c, body: { start_date: '2026-12-02' } })).status).toBe(200);
  });
  it('rent, deposit and deposit return post to the right accounts', async () => {
    const c = await setupOwner();
    const u = await unit(c);
    const { booking } = (await book(c, u, '2026-12-10', '2026-12-13')).data;
    const pay = (kind, amount) => call(`/api/fin/bookings/${booking.id}/payments`, { method: 'POST', cookie: c, body: { kind, date: '2026-12-10', amount, account_id: 'acc-1110' } });
    expect((await pay('rent', '450')).status).toBe(200);
    expect((await pay('deposit', '500')).status).toBe(200);
    expect((await pay('deposit_return', '600')).status).toBe(400);
    // two returns of the full deposit at once: only one goes through, nothing half-posted
    const [r1, r2] = await Promise.all([pay('deposit_return', '500'), pay('deposit_return', '500')]);
    expect([r1.status, r2.status].filter((x) => x === 200)).toHaveLength(1);
    const r = (r1.status === 200 ? r1 : r2);
    expect(r.data.calc).toMatchObject({ rent_paid: 45000, rent_due: 0, deposit_held: 0 });
    expect(await bal('acc-6120')).toBe(-45000);
    expect(await bal('acc-3320')).toBe(0);
    expect(await bal('acc-1110')).toBe(45000);
    expect((await call(`/api/fin/bookings/${booking.id}`, { method: 'PUT', cookie: c, body: { status: 'cancelled' } })).status).toBe(409);
  });
  it('month view gives occupancy', async () => {
    const c = await setupOwner();
    const u = await unit(c);
    await unit(c);
    await book(c, u, '2026-11-28', '2026-12-03'); // 2 days in December
    await book(c, u, '2026-12-30', '2027-01-04'); // 2 days in December
    const r = await call('/api/fin/bookings?month=2026-12', { cookie: c });
    expect(r.data.bookings.length).toBe(2);
    expect(r.data.occupancy).toMatchObject({ booked_days: 4, capacity_days: 62, percent: 6.5 });
  });
});
