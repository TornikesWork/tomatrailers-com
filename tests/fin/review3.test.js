import { it, expect } from 'vitest';
import { call, setupOwner } from './helpers.js';

it('stock cannot be over-used by parallel requests; closed orders are frozen', async () => {
  const c = await setupOwner();
  await call('/api/fin/purchases', { method: 'POST', cookie: c, body: { number: 'PO-1', date: '2026-12-01', currency: 'GEL', status: 'received', items: [{ name: 'ღერძი', qty: 2, unit_price: '300' }] } });
  const item = (await call('/api/fin/materials', { cookie: c })).data.items[0];
  const mk = async (n) => (await call('/api/fin/work-orders', { method: 'POST', cookie: c, body: { number: n, title: n, start_date: '2026-12-05' } })).data.work_order.id;
  const [a, b] = [await mk('W1'), await mk('W2')];
  const res = await Promise.all([a, b].map((id) => call(`/api/fin/work-orders/${id}/materials`, { method: 'POST', cookie: c, body: { purchase_item_id: item.id, qty: 2 } })));
  expect(res.filter((r) => r.status === 200)).toHaveLength(1);
  expect((await call('/api/fin/materials', { cookie: c })).data.items[0].left).toBe(0);
  const done = res[0].status === 200 ? a : b;
  const m = (await call(`/api/fin/work-orders/${done}`, { cookie: c })).data.materials[0];
  await call(`/api/fin/work-orders/${done}/done`, { method: 'POST', cookie: c, body: {} });
  expect((await call(`/api/fin/work-orders/${done}/materials/${m.id}`, { method: 'DELETE', cookie: c })).status).toBe(409);
  const todo = (await call('/api/fin/reports/todo', { cookie: c })).data.production;
  expect(todo).toMatchObject({ open: 1, unsold: 1, stock_value_gel: 0 });
});

it('bank import refuses a currency that differs from the account', async () => {
  const c = await setupOwner();
  const r = await call('/api/fin/bank/import', { method: 'POST', cookie: c, body: { account_id: 'acc-1210', currency: 'USD', rows: [{ date: '2026-12-01', amount: '10', description: 'x' }] } });
  expect(r.status).toBe(400);
  const ok = await call('/api/fin/bank/import', { method: 'POST', cookie: c, body: { account_id: 'acc-1220', currency: 'USD', rows: [{ date: '2026-12-01', amount: '10', description: 'x' }] } });
  expect(ok.status).toBe(200);
  const acc = await call('/api/fin/accounts/acc-1230', { method: 'PUT', cookie: c, body: { currency: 'XXX' } });
  expect(acc.status).toBe(400);
});
