import { it, expect } from 'vitest';
import { call, setupOwner, createUser } from './helpers.js';

it('finds sales by VIN and parties by name; wildcards are literal; staff refused', async () => {
  const c = await setupOwner();
  await call('/api/fin/parties', { method: 'POST', cookie: c, body: { kind: 'customer', name: 'გიორგი ბერიძე' } });
  await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-7', date: '2026-12-01', title: 'Teardrop', serial: 'TT-100_A', currency: 'GEL', price: '1000', cost: '0' } });
  const r = await call('/api/fin/search?q=' + encodeURIComponent('100_A'), { cookie: c });
  expect(r.status).toBe(200);
  expect(r.data.sales).toHaveLength(1);
  expect((await call('/api/fin/search?q=' + encodeURIComponent('100%'), { cookie: c })).data.sales).toHaveLength(0);
  expect((await call('/api/fin/search?q=' + encodeURIComponent('ბერიძე'), { cookie: c })).data.parties).toHaveLength(1);
  expect((await call('/api/fin/search?q=a', { cookie: c })).status).toBe(400);
  const { cookie: s } = await createUser(c, { email: 'st@toma.ge', name: 'S', password: 'staff-pass-123', role: 'staff' });
  expect((await call('/api/fin/search?q=abc', { cookie: s })).status).toBe(403);
});
