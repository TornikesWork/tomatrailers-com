import { it, expect } from 'vitest';
import { call, env, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;

it('the deposit return of a cancelled booking can only be undone once the booking is active again', async () => {
  const c = await setupOwner();
  const u = (await post(c, '/rental-units', { name: 'U', daily_rate: '100', deposit: '50' })).data.unit.id;
  const b = (await post(c, '/bookings', { unit_id: u, start_date: '2026-12-01', end_date: '2026-12-03', customer_name: 'N' })).data.booking.id;
  for (const kind of ['deposit', 'deposit_return']) expect((await post(c, `/bookings/${b}/payments`, { kind, date: '2026-12-01', amount: '50', account_id: 'acc-1110' })).status).toBe(200);
  expect((await put(c, `/bookings/${b}`, { status: 'cancelled' })).status).toBe(200);
  const back = (await get(c, `/bookings/${b}`)).payments.find((p) => p.kind === 'deposit_return').entry_id;
  const no = await post(c, `/entries/${back}/reverse`, {});
  expect(no.status).toBe(409);
  expect(no.data.error).toContain('გაუქმებულია');
  expect((await get(c, `/bookings/${b}`)).calc.deposit_held).toBe(0);
  expect((await put(c, `/bookings/${b}`, { status: 'booked' })).status).toBe(200);
  expect((await post(c, `/entries/${back}/reverse`, {})).status).toBe(200);
  expect((await get(c, `/bookings/${b}`)).calc.deposit_held).toBe(5000);
});
