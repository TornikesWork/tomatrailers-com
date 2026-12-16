import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';

const bal = async (id) => (await env.DB.prepare('SELECT COALESCE(SUM(debit_gel - credit_gel), 0) AS b FROM fin_lines WHERE account_id = ?').bind(id).first()).b;

async function received(c) {
  const p = await call('/api/fin/purchases', { method: 'POST', cookie: c, body: {
    number: 'PO-1', date: '2026-12-01', currency: 'GEL', status: 'received',
    items: [{ name: 'ღერძი', qty: 4, unit_price: '300' }, { name: 'ფარი', qty: 10, unit_price: '20' }],
  } });
  expect(p.status).toBe(200);
  return p.data;
}

describe('production', () => {
  it('stock, work order materials at landed cost, sale takes material cost', async () => {
    const c = await setupOwner();
    const { purchase } = await received(c);
    // freight 140 GEL spread by value (1200 : 200)
    await call(`/api/fin/purchases/${purchase.id}/costs`, { method: 'POST', cookie: c, body: { kind: 'freight', date: '2026-12-02', amount: '140' } });
    const m = await call('/api/fin/materials', { cookie: c });
    const axle = m.data.items.find((i) => i.name === 'ღერძი');
    expect(axle).toMatchObject({ left: 4, unit_cost_gel: 33000 });
    const w = await call('/api/fin/work-orders', { method: 'POST', cookie: c, body: { number: 'WO-1', title: 'Teardrop #1', serial: 'TT-001', start_date: '2026-12-05', labor_hours: 40, labor_rate: '10' } });
    expect(w.status).toBe(200);
    const id = w.data.work_order.id;
    expect((await call(`/api/fin/work-orders/${id}/materials`, { method: 'POST', cookie: c, body: { purchase_item_id: axle.id, qty: 5 } })).status).toBe(409);
    await call(`/api/fin/work-orders/${id}/materials`, { method: 'POST', cookie: c, body: { purchase_item_id: axle.id, qty: 2 } });
    const v = await call(`/api/fin/work-orders/${id}/materials`, { method: 'POST', cookie: c, body: { name: 'ხის ფირფიტა', qty: 3, unit_cost: '50' } });
    expect(v.data).toMatchObject({ material_gel: 66000 + 15000, labor_gel: 40000, full_cost_gel: 121000 });
    expect((await call('/api/fin/materials', { cookie: c })).data.items.find((i) => i.id === axle.id).left).toBe(2);
    // item edits are blocked once material is used
    expect((await call(`/api/fin/purchases/${purchase.id}`, { method: 'PUT', cookie: c, body: { items: [{ name: 'x', qty: 1, unit_price: '1' }] } })).status).toBe(409);
    // selling before it's done is refused
    const early = await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-1', date: '2026-12-20', title: 'Teardrop', currency: 'GEL', price: '15000', work_order_id: id } });
    expect(early.status).toBe(400);
    expect((await call(`/api/fin/work-orders/${id}/done`, { method: 'POST', cookie: c, body: { date: '2026-12-15' } })).status).toBe(200);
    expect((await call(`/api/fin/work-orders/${id}/materials`, { method: 'POST', cookie: c, body: { name: 'x', qty: 1, unit_cost: '1' } })).status).toBe(409);
    const s = await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-1', date: '2026-12-20', title: 'Teardrop', currency: 'GEL', price: '15000', work_order_id: id } });
    expect(s.status).toBe(200);
    expect(s.data.sale).toMatchObject({ cost_gel: 81000, serial: 'TT-001' });
    const again = await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-2', date: '2026-12-20', title: 'Teardrop', currency: 'GEL', price: '15000', work_order_id: id } });
    expect(again.status).toBe(409);
    await call(`/api/fin/sales/${s.data.sale.id}/deliver`, { method: 'POST', cookie: c, body: { date: '2026-12-21' } });
    expect(await bal('acc-7010')).toBe(81000);
    expect((await call(`/api/fin/work-orders/${id}`, { cookie: c })).data.work_order.sale_number).toBe('S-1');
  });
  it('cancelled sale frees the work order', async () => {
    const c = await setupOwner();
    const w = await call('/api/fin/work-orders', { method: 'POST', cookie: c, body: { number: 'WO-2', title: 'Trailer', start_date: '2026-12-05' } });
    const id = w.data.work_order.id;
    await call(`/api/fin/work-orders/${id}/materials`, { method: 'POST', cookie: c, body: { name: 'ჩარჩო', qty: 1, unit_cost: '500' } });
    await call(`/api/fin/work-orders/${id}/done`, { method: 'POST', cookie: c, body: {} });
    const s = await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-3', date: '2026-12-20', title: 'Trailer', currency: 'GEL', price: '2000', work_order_id: id } });
    await call(`/api/fin/sales/${s.data.sale.id}/cancel`, { method: 'POST', cookie: c });
    expect((await call(`/api/fin/work-orders/${id}`, { cookie: c })).data.work_order.sale_id).toBeNull();
    expect((await call('/api/fin/work-orders', { method: 'POST', cookie: c, body: { number: 'WO-2', title: 'dup', start_date: '2026-12-05' } })).status).toBe(409);
  });
});
