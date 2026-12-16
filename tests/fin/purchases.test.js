import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner, createUser } from './helpers.js';
import { allocate, landed } from '../../src/fin/purchases.js';

describe('allocate', () => {
  it('splits exactly and by weight', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1000, [3, 1])).toEqual([750, 250]);
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
    expect(allocate(5, [0, 0])).toEqual([0, 0]);
    const a = allocate(99999, [7, 13, 29, 1]);
    expect(a.reduce((s, x) => s + x, 0)).toBe(99999);
  });
});

describe('landed', () => {
  const p = { rate_micro: 2_700_000, alloc: 'value', currency: 'USD' };
  const items = [
    { name: 'axle', qty: 10, unit_price_minor: 10000, unit_weight_g: 20000 }, // $1000
    { name: 'lamp', qty: 100, unit_price_minor: 1000, unit_weight_g: 500 }, //  $1000
  ];
  const costs = () => [
    { kind: 'payment', date: '2026-12-01', currency: 'USD', amount_minor: 150000, rate_micro: 2_710_000 },
    { kind: 'freight', date: '2026-12-10', currency: 'GEL', amount_minor: 60000, rate_micro: 1_000_000 },
    { kind: 'customs', date: '2026-12-12', currency: 'GEL', amount_minor: 20000, rate_micro: 1_000_000 },
    { kind: 'vat', date: '2026-12-12', currency: 'GEL', amount_minor: 100000, rate_micro: 1_000_000 },
  ];
  it('adds freight, duty and VAT by value when not VAT-registered', () => {
    const r = landed(p, items, costs(), '');
    expect(r.goods_gel).toBe(540000);
    expect(r.extra_gel).toBe(180000);
    expect(r.items.map((i) => i.landed_gel)).toEqual([360000, 360000]);
    expect(r.items.map((i) => i.unit_landed_gel)).toEqual([36000, 3600]);
    expect(r.supplier_balance_minor).toBe(50000);
  });
  it('keeps recoverable VAT out after registration and splits by weight', () => {
    const r = landed({ ...p, alloc: 'weight' }, items, costs(), '2026-12-01');
    expect(r.vat_recoverable_gel).toBe(100000);
    expect(r.extra_gel).toBe(80000);
    // weights 200 kg vs 50 kg
    expect(r.items.map((i) => i.extra_gel)).toEqual([64000, 16000]);
    expect(r.alloc_used).toBe('weight');
  });
});

describe('purchases API', () => {
  async function make(c) {
    const s = await call('/api/fin/parties', { method: 'POST', cookie: c, body: { kind: 'supplier', name: 'Ningbo Axle Co', country: 'CN' } });
    expect(s.status).toBe(200);
    const r = await call('/api/fin/purchases', { method: 'POST', cookie: c, body: {
      number: 'PO-1', supplier_id: s.data.party.id, date: '2026-12-01', currency: 'USD', rate: '2.7',
      items: [{ name: 'ღერძი 750 კგ', qty: '10', unit_price: '100', unit_weight_kg: '20' }, { name: 'ფარი', qty: 100, unit_price: '10,00', unit_weight_kg: '0,5' }],
    } });
    expect(r.status).toBe(200);
    return r.data;
  }
  it('creates a purchase, adds costs and computes landed cost', async () => {
    const c = await setupOwner();
    const d = await make(c);
    expect(d.purchase.supplier_name).toBe('Ningbo Axle Co');
    expect(d.calc.goods_gel).toBe(540000);
    const id = d.purchase.id;
    const r = await call(`/api/fin/purchases/${id}/costs`, { method: 'POST', cookie: c, body: { kind: 'freight', date: '2026-12-10', amount: '1 800', currency: 'GEL' } });
    expect(r.status).toBe(200);
    expect(r.data.calc.items.map((i) => i.unit_landed_gel)).toEqual([36000, 3600]);
    const list = await call('/api/fin/purchases', { cookie: c });
    expect(list.data.purchases[0]).toMatchObject({ number: 'PO-1', goods_minor: 200000, item_count: 2 });
  });
  it('posts a cost to the ledger once and blocks deleting it', async () => {
    const c = await setupOwner();
    const { purchase } = await make(c);
    const a = await call(`/api/fin/purchases/${purchase.id}/costs`, { method: 'POST', cookie: c, body: { kind: 'customs', date: '2026-12-12', amount: '200' } });
    const cost = a.data.costs[0];
    const post = () => call(`/api/fin/purchases/${purchase.id}/costs/${cost.id}/post`, { method: 'POST', cookie: c, body: { account_id: 'acc-1210' } });
    const [p1, p2] = await Promise.all([post(), post()]);
    expect([p1.status, p2.status].sort()).toEqual([200, 409]);
    const lines = (await env.DB.prepare("SELECT account_id, debit_gel, credit_gel FROM fin_lines ORDER BY id").all()).results;
    expect(lines).toEqual([{ account_id: 'acc-1610', debit_gel: 20000, credit_gel: 0 }, { account_id: 'acc-1210', debit_gel: 0, credit_gel: 20000 }]);
    expect((await call(`/api/fin/purchases/${purchase.id}/costs/${cost.id}`, { method: 'DELETE', cookie: c })).status).toBe(409);
  });
  it('sends recoverable import VAT to 1810 after the VAT date', async () => {
    const c = await setupOwner();
    expect((await call('/api/fin/settings/vat_from', { method: 'PUT', cookie: c, body: { date: '2026-12-01' } })).status).toBe(200);
    const { purchase } = await make(c);
    const a = await call(`/api/fin/purchases/${purchase.id}/costs`, { method: 'POST', cookie: c, body: { kind: 'vat', date: '2026-12-12', amount: '1000' } });
    expect(a.data.calc.vat_recoverable_gel).toBe(100000);
    await call(`/api/fin/purchases/${purchase.id}/costs/${a.data.costs[0].id}/post`, { method: 'POST', cookie: c, body: { account_id: 'acc-1210' } });
    expect((await env.DB.prepare("SELECT account_id FROM fin_lines WHERE debit_gel > 0").first()).account_id).toBe('acc-1810');
  });
  it('validates input and hides purchases from staff', async () => {
    const c = await setupOwner();
    const bad = await call('/api/fin/purchases', { method: 'POST', cookie: c, body: { number: 'X', date: '2026-12-01', currency: 'GEL', items: [{ name: '', qty: 1, unit_price: 1 }] } });
    expect(bad.status).toBe(422);
    const { cookie } = await createUser(c, { email: 's@toma.ge', name: 'S', password: 'staff-pass-123', role: 'staff' });
    expect((await call('/api/fin/purchases', { cookie })).status).toBe(403);
    expect((await call('/api/fin/settings/vat_from', { method: 'PUT', cookie, body: { date: '' } })).status).toBe(403);
  });
  it('updates items and status', async () => {
    const c = await setupOwner();
    const { purchase } = await make(c);
    const r = await call(`/api/fin/purchases/${purchase.id}`, { method: 'PUT', cookie: c, body: { status: 'received', items: [{ name: 'ღერძი', qty: 5, unit_price: '100' }] } });
    expect(r.status).toBe(200);
    expect(r.data.purchase.status).toBe('received');
    expect(r.data.calc.goods_gel).toBe(135000);
  });
});

describe('company settings', () => {
  it('owner saves details; IBAN is validated and normalised', async () => {
    const c = await setupOwner();
    const badIban = await call('/api/fin/settings/company', { method: 'PUT', cookie: c, body: { company_iban: 'GE12' } });
    expect(badIban.status).toBe(400);
    const ok = await call('/api/fin/settings/company', { method: 'PUT', cookie: c, body: { company_name: 'Toma Trailers LLC', company_iban: 'ge29 nb00 0000 0101 9049 17' } });
    expect(ok.status).toBe(200);
    const s = await call('/api/fin/settings', { cookie: c });
    expect(s.data.settings.company_iban).toBe('GE29NB0000000101904917');
  });
});

describe('party statement', () => {
  it('shows what a supplier is owed and what a customer owes', async () => {
    const c = await setupOwner();
    const sup = await call('/api/fin/parties', { method: 'POST', cookie: c, body: { kind: 'both', name: 'Partner' } });
    const id = sup.data.party.id;
    const p = await call('/api/fin/purchases', { method: 'POST', cookie: c, body: { number: 'PO-9', supplier_id: id, date: '2026-12-01', currency: 'USD', rate: '2.7', items: [{ name: 'ღერძი', qty: 2, unit_price: '100' }] } });
    await call(`/api/fin/purchases/${p.data.purchase.id}/costs`, { method: 'POST', cookie: c, body: { kind: 'payment', date: '2026-12-02', amount: '50', currency: 'USD', rate: '2.7' } });
    await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-1', date: '2026-12-01', title: 'Trailer', customer_id: id, currency: 'GEL', price: '3000', cost: '0' } });
    const r = await call(`/api/fin/parties/${id}/statement`, { cookie: c });
    expect(r.status).toBe(200);
    expect(r.data.payable).toEqual({ USD: 15000 });
    expect(r.data.receivable).toEqual({ GEL: 300000 });
    expect(r.data.purchases[0]).toMatchObject({ number: 'PO-9', balance_minor: 15000 });
  });
});
