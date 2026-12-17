import { it, expect } from 'vitest';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;
const tbs = (n = 0) => new Date(Date.now() + 4 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

it('offers without an answer for a week are in the to-do list', async () => {
  const c = await setupOwner();
  const offer = (number, days, status = 'quote') => post(c, '/sales', { number, title: 'T', date: tbs(days), price: '1000', status });
  await offer('OLD', -8); await offer('NEW', -2); await offer('SOLD', -9, 'reserved');
  expect((await get(c, '/reports/todo')).offers.map((s) => [s.number, s.days])).toEqual([['OLD', 8]]);
});
