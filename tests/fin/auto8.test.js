import { it, expect } from 'vitest';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;

it('a sale or booking with money on it says how to free it, and after undoing the payment it can be cancelled', async () => {
  const c = await setupOwner();
  const s = (await post(c, '/sales', { number: 'S-1', title: 'T', date: '2026-12-01', price: '1000' })).data.sale.id;
  const paid = await post(c, `/sales/${s}/payments`, { date: '2026-12-02', amount: '300', account_id: 'acc-1110' });
  const no = await post(c, `/sales/${s}/cancel`);
  expect(no.status).toBe(409);
  expect(no.data.error).toContain('შეაბრუნეთ');
  expect(no.data.error).not.toContain('ხარჯად'); // an expense would not free the sale and would count the money twice
  expect((await post(c, `/entries/${paid.data.payments[0].entry_id}/reverse`, {})).status).toBe(200);
  expect((await post(c, `/sales/${s}/cancel`)).data.sale.status).toBe('cancelled');

  const u = (await post(c, '/rental-units', { name: 'U', daily_rate: '100', deposit: '0' })).data.unit.id;
  const b = (await post(c, '/bookings', { unit_id: u, start_date: '2026-12-01', end_date: '2026-12-03', customer_name: 'N' })).data.booking.id;
  const rent = await post(c, `/bookings/${b}/payments`, { kind: 'rent', date: '2026-12-01', amount: '200', account_id: 'acc-1110' });
  const held = await put(c, `/bookings/${b}`, { status: 'cancelled' });
  expect(held.status).toBe(409);
  expect(held.data.error).toContain('შეაბრუნეთ');
  await post(c, `/entries/${rent.data.payments[0].entry_id}/reverse`, {});
  expect((await put(c, `/bookings/${b}`, { status: 'cancelled' })).data.booking.status).toBe('cancelled');
  const cash = (await get(c, '/balances')).balances.find((a) => a.code === '1110');
  expect(cash.balance_gel).toBe(0);
});
