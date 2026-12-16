import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';
import { splitVat } from '../../src/fin/sales.js';

const balance = async (id) => {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(debit_gel - credit_gel), 0) AS b FROM fin_lines WHERE account_id = ?').bind(id).first();
  return r.b;
};

async function sale(c, extra = {}) {
  const cu = await call('/api/fin/parties', { method: 'POST', cookie: c, body: { kind: 'customer', name: 'გიორგი' } });
  const pr = await call('/api/fin/products', { method: 'POST', cookie: c, body: { kind: 'camper', name: 'Teardrop 750', price: '18 000', cost: '9 500' } });
  expect(pr.status).toBe(200);
  const r = await call('/api/fin/sales', { method: 'POST', cookie: c, body: {
    number: 'S-1', date: '2026-12-01', customer_id: cu.data.party.id, product_id: pr.data.product.id,
    title: 'Teardrop 750 #001', serial: 'TT-001', currency: 'GEL', price: '18000', cost: '9500', ...extra,
  } });
  expect(r.status).toBe(200);
  return r.data;
}

describe('splitVat', () => {
  it('splits 18% only from the registration date', () => {
    expect(splitVat(11800, '2026-12-01', '')).toEqual({ net: 11800, vat: 0 });
    expect(splitVat(11800, '2026-11-30', '2026-12-01')).toEqual({ net: 11800, vat: 0 });
    expect(splitVat(11800, '2026-12-01', '2026-12-01')).toEqual({ net: 10000, vat: 1800 });
  });
});

describe('sales API', () => {
  it('advance, delivery, profit and balances', async () => {
    const c = await setupOwner();
    const { sale: s } = await sale(c);
    const p = await call(`/api/fin/sales/${s.id}/payments`, { method: 'POST', cookie: c, body: { date: '2026-12-02', amount: '5000', account_id: 'acc-1210', note: 'ავანსი' } });
    expect(p.status).toBe(200);
    expect(p.data.calc).toMatchObject({ paid_minor: 500000, balance_minor: 1300000 });
    expect(await balance('acc-1410')).toBe(-500000); // advance shows as a credit on the customer
    const d = await call(`/api/fin/sales/${s.id}/deliver`, { method: 'POST', cookie: c, body: { date: '2026-12-10' } });
    expect(d.status).toBe(200);
    expect(d.data.sale.status).toBe('delivered');
    expect(d.data.calc.profit_gel).toBe(850000);
    expect(await balance('acc-1410')).toBe(1300000);
    expect(await balance('acc-6110')).toBe(-1800000);
    expect(await balance('acc-7010')).toBe(950000);
    expect((await call(`/api/fin/sales/${s.id}/deliver`, { method: 'POST', cookie: c, body: {} })).status).toBe(409);
    expect((await call(`/api/fin/sales/${s.id}`, { method: 'PUT', cookie: c, body: { price: '1' } })).status).toBe(409);
  });
  it('books output VAT after registration', async () => {
    const c = await setupOwner();
    await call('/api/fin/settings/vat_from', { method: 'PUT', cookie: c, body: { date: '2026-12-01' } });
    const { sale: s } = await sale(c, { price: '11800', cost: '0' });
    const d = await call(`/api/fin/sales/${s.id}/deliver`, { method: 'POST', cookie: c, body: {} });
    expect(d.data.calc).toMatchObject({ net_gel: 1000000, vat_gel: 180000, profit_gel: 1000000 });
    expect(await balance('acc-3410')).toBe(-180000);
  });
  it('reversing the delivery entry reopens the sale; a payment reversal removes it', async () => {
    const c = await setupOwner();
    const { sale: s } = await sale(c);
    await call(`/api/fin/sales/${s.id}/payments`, { method: 'POST', cookie: c, body: { date: '2026-12-02', amount: '100', account_id: 'acc-1110' } });
    const d = await call(`/api/fin/sales/${s.id}/deliver`, { method: 'POST', cookie: c, body: {} });
    expect((await call(`/api/fin/entries/${d.data.sale.revenue_entry_id}/reverse`, { method: 'POST', cookie: c, body: { memo: 'x' } })).status).toBe(200);
    let v = await call(`/api/fin/sales/${s.id}`, { cookie: c });
    expect(v.data.sale).toMatchObject({ status: 'reserved', revenue_entry_id: null });
    expect((await call(`/api/fin/entries/${v.data.payments[0].entry_id}/reverse`, { method: 'POST', cookie: c, body: { memo: 'x' } })).status).toBe(200);
    v = await call(`/api/fin/sales/${s.id}`, { cookie: c });
    expect(v.data.payments).toEqual([]);
    expect((await call(`/api/fin/sales/${s.id}/cancel`, { method: 'POST', cookie: c })).data.sale.status).toBe('cancelled');
  });
  it('cannot cancel with payments; delivery status cannot be set by PUT', async () => {
    const c = await setupOwner();
    const { sale: s } = await sale(c);
    expect((await call(`/api/fin/sales/${s.id}`, { method: 'PUT', cookie: c, body: { status: 'delivered' } })).status).toBe(422);
    await call(`/api/fin/sales/${s.id}/payments`, { method: 'POST', cookie: c, body: { date: '2026-12-02', amount: '100', account_id: 'acc-1110' } });
    expect((await call(`/api/fin/sales/${s.id}/cancel`, { method: 'POST', cookie: c })).status).toBe(409);
    const list = await call('/api/fin/sales', { cookie: c });
    expect(list.data.sales[0]).toMatchObject({ number: 'S-1', paid_minor: 10000, customer_name: 'გიორგი' });
  });
});
