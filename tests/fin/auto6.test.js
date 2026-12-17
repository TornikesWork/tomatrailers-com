import { it, expect } from 'vitest';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;

it('which units are free on the given days', async () => {
  const c = await setupOwner();
  const unit = async (name, active = true) => (await post(c, '/rental-units', { name, daily_rate: '100', deposit: '50', active })).data.unit.id;
  const a = await unit('A'), b = await unit('B'); await unit('C'); await unit('Old', false);
  const book = (unit_id, start_date, end_date) => post(c, '/bookings', { unit_id, start_date, end_date, customer_name: 'ნინო' });
  await book(a, '2026-11-01', '2026-11-05'); await book(a, '2026-11-08', '2026-11-12');
  const gone = (await book(b, '2026-11-05', '2026-11-08')).data.booking.id;
  const free = async (q) => (await get(c, '/rental-free?' + q)).units.map((u) => [u.name, u.free, u.price_gel]);
  // The return day is free for the next customer.
  expect(await free('start=2026-11-05&end=2026-11-08')).toEqual([['A', true, 30000], ['B', false, 30000], ['C', true, 30000]]);
  expect((await free('start=2026-11-04&end=2026-11-06'))[0]).toEqual(['A', false, 20000]);
  await put(c, `/bookings/${gone}`, { status: 'cancelled' });
  expect((await free('start=2026-11-05&end=2026-11-08'))[1][1]).toBe(true);
  expect((await call(F + '/rental-free?start=2026-11-08&end=2026-11-08', { cookie: c })).status).toBe(400);
  expect((await call(F + '/rental-free?start=2026-11-05&end=2026-11-08')).status).toBe(401);
});
