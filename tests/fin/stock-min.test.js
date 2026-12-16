import { it, expect } from 'vitest';
import { call, setupOwner, createUser } from './helpers.js';

const buy = (c, number, items, status = 'received') => call('/api/fin/purchases', { method: 'POST', cookie: c, body: { number, date: '2026-12-01', currency: 'GEL', status, items } });
const groups = async (c) => (await call('/api/fin/materials', { cookie: c })).data.groups;
const low = async (c) => (await call('/api/fin/reports/todo', { cookie: c })).data.low_stock;
const setMin = (c, key, min_qty) => call('/api/fin/materials/min', { method: 'PUT', cookie: c, body: { key, min_qty } });

it('warns when the total left of a part reaches its minimum', async () => {
  const c = await setupOwner();
  await buy(c, 'PO-1', [{ name: 'ღერძი', sku: 'AX-1', qty: 4, unit_price: '100' }, { name: 'ფარი', qty: 10, unit_price: '5' }]);
  await buy(c, 'PO-2', [{ name: 'ღერძი ახალი', sku: 'ax-1', qty: 2, unit_price: '110' }]);
  await buy(c, 'PO-3', [{ name: 'ღერძი', sku: 'AX-1', qty: 50, unit_price: '100' }], 'ordered'); // not here yet
  const axle = (await groups(c)).find((g) => g.key === 'sku:ax-1');
  expect(axle).toMatchObject({ left: 6, min_qty: null, low: false });
  expect((await setMin(c, axle.key, '5')).status).toBe(200);
  expect(await low(c)).toEqual([]);

  const wo = (await call('/api/fin/work-orders', { method: 'POST', cookie: c, body: { number: 'WO-1', title: 'T', start_date: '2026-12-10' } })).data.work_order;
  const item = (await call('/api/fin/materials', { cookie: c })).data.items.find((i) => i.sku === 'AX-1');
  expect((await call(`/api/fin/work-orders/${wo.id}/materials`, { method: 'POST', cookie: c, body: { purchase_item_id: item.id, qty: '1' } })).status).toBe(200);
  expect(await low(c)).toMatchObject([{ key: 'sku:ax-1', left: 5, min_qty: 5 }]);

  await setMin(c, axle.key, '');
  expect(await low(c)).toEqual([]);
});

it('refuses bad minimums, unknown parts and staff', async () => {
  const c = await setupOwner();
  await buy(c, 'PO-1', [{ name: 'ფარი', qty: 10, unit_price: '5' }]);
  expect((await setMin(c, 'name:ფარი', '-1')).status).toBe(400);
  expect((await setMin(c, 'name:ფარი', 'abc')).status).toBe(400);
  expect((await setMin(c, 'name:სხვა', '1')).status).toBe(404);
  expect((await setMin(c, 'name:ფარი', '0')).data.min_qty).toBe(0);
  const { cookie } = await createUser(c, { email: 's@toma.ge', name: 'S', role: 'staff', password: 'staff-pass-123' });
  expect((await setMin(cookie, 'name:ფარი', '1')).status).toBe(403);
});
