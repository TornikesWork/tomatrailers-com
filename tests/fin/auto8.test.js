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

it('an open work order takes a new name, VIN, model and hours; a finished one takes no hours', async () => {
  const c = await setupOwner();
  const p = (await post(c, '/products', { name: 'M750', kind: 'camper', price: '1', cost: '1' })).data.product.id;
  const w = (await post(c, '/work-orders', { number: 'WO-1', title: 'A', start_date: '2026-12-01' })).data.work_order.id;
  const r = await put(c, `/work-orders/${w}`, { number: 'WO-1', title: 'B', serial: 'VIN9', product_id: p, start_date: '2026-12-02', labor_hours: '3', labor_rate: '10', note: '' });
  expect(r.data.work_order).toMatchObject({ title: 'B', serial: 'VIN9', product_id: p, product_name: 'M750', start_date: '2026-12-02', labor_hours: 3 });
  expect((await put(c, `/work-orders/${w}`, { product_id: 'nope' })).status).toBe(422);
  await post(c, `/work-orders/${w}/done`, {});
  expect((await put(c, `/work-orders/${w}`, { title: 'C', labor_hours: '4' })).status).toBe(409);
});

it('a repeated purchase number or VIN is saved, and the page is told where else it is used', async () => {
  const c = await setupOwner();
  const buy = async (number) => (await post(c, '/purchases', { number, date: '2026-12-01', currency: 'GEL', items: [] })).data;
  const a = await buy('PO-1'), b = await buy('po-1 '), other = await buy('PO-2');
  expect(a.same).toEqual([]);
  expect(b.same.map((x) => x.id)).toEqual([a.purchase.id]);
  expect(other.same).toEqual([]);
  const sell = async (number, serial) => (await post(c, '/sales', { number, title: 'T', date: '2026-12-01', price: '10', serial })).data;
  const s = await sell('S-1', 'ab 123'), t = await sell('S-2', 'AB 123'), none = await sell('S-3', '');
  expect(t.same.map((x) => x.number)).toEqual(['S-1']);
  expect(none.same).toEqual([]);
  expect((await sell('S-4', '')).same).toEqual([]); // no VIN is not a repeated VIN
  await post(c, `/sales/${s.sale.id}/cancel`);
  expect((await get(c, `/sales/${t.sale.id}`)).same).toEqual([]);
  const make = async (number, serial) => (await post(c, '/work-orders', { number, title: 'T', start_date: '2026-12-01', serial })).data;
  await make('WO-1', 'X1');
  expect((await make('WO-2', 'x1')).same.map((x) => x.number)).toEqual(['WO-1']);
});

it('the stock sheet lists what is left, with an empty column for the count', async () => {
  const c = await setupOwner();
  await post(c, '/purchases', { number: 'PO-1', date: '2026-12-01', currency: 'GEL', status: 'received', items: [{ name: 'Axle', sku: 'AX', qty: '4', unit_price: '100' }] });
  const r = await call(F + '/export/stock.csv', { cookie: c });
  expect(r.status).toBe(200);
  const lines = (await r.res.text()).trim().split('\r\n');
  expect(lines).toHaveLength(2);
  expect(lines[1]).toBe('Axle,AX,PO-1,2026-12-01,4,,100.00,400.00');
});
