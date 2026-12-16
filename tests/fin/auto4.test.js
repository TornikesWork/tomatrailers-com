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
