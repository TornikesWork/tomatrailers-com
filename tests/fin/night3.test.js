import { describe, it, expect } from 'vitest';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body = {}) => call(F + p, { method: 'POST', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;

describe('a new work order with the same parts', () => {
  it('takes the oldest stock first, never more than is left, and says what is missing', async () => {
    const c = await setupOwner();
    const buy = (number, date, qty, price) => post(c, '/purchases', { number, date, currency: 'GEL', status: 'received', items: [{ name: 'ღერძი', sku: 'AX-1', qty, unit_price: price }, { name: 'ფარი', qty: 2, unit_price: '20' }] });
    await buy('PO-1', '2026-11-01', 3, '300'); await buy('PO-2', '2026-11-20', 2, '400');
    const st = (await get(c, '/materials')).items, item = (n, po) => st.find((i) => i.name === n && i.purchase_number === po);
    const w = (await post(c, '/work-orders', { number: 'WO-001', title: 'Teardrop', serial: 'V1', start_date: '2026-11-25', labor_hours: 5, labor_rate: '10' })).data.work_order;
    const add = (b) => post(c, `/work-orders/${w.id}/materials`, b);
    await add({ purchase_item_id: item('ღერძი', 'PO-1').id, qty: 2 });
    await add({ purchase_item_id: item('ფარი', 'PO-1').id, qty: 2 });
    await add({ name: 'საღებავი', unit_cost: '15', qty: 1 });
    // left: axles 1 (PO-1) + 2 (PO-2), lights 2 (PO-2)
    const a = (await post(c, `/work-orders/${w.id}/copy`)).data;
    expect(a.work_order).toMatchObject({ number: 'WO-002', title: 'Teardrop', serial: null, status: 'open', labor_hours: 0, labor_rate_minor: 1000 });
    expect(a.missing).toEqual([]);
    expect(a.materials.map((m) => [m.name, m.qty, m.unit_cost_gel])).toEqual([['საღებავი', 1, 1500], ['ღერძი', 1, 30000], ['ღერძი', 1, 40000], ['ფარი', 2, 2000]]);
    const b = (await post(c, `/work-orders/${w.id}/copy`)).data;
    expect(b.missing).toEqual([{ name: 'ღერძი', qty: 1 }, { name: 'ფარი', qty: 2 }]);
    expect((await get(c, '/materials')).items.every((i) => i.left === 0)).toBe(true);
    expect((await post(c, '/work-orders/none/copy')).status).toBe(404);
  });
  it('two copies at once do not take the same part twice', async () => {
    const c = await setupOwner();
    await post(c, '/purchases', { number: 'PO-1', date: '2026-11-01', currency: 'GEL', status: 'received', items: [{ name: 'ღერძი', qty: 2, unit_price: '300' }] });
    const i = (await get(c, '/materials')).items[0];
    const w = (await post(c, '/work-orders', { number: 'WO-001', title: 'T', start_date: '2026-11-25' })).data.work_order;
    await post(c, `/work-orders/${w.id}/materials`, { purchase_item_id: i.id, qty: 1 });
    await Promise.all([post(c, `/work-orders/${w.id}/copy`), post(c, `/work-orders/${w.id}/copy`)]);
    expect((await get(c, '/materials')).items[0].left).toBe(0);
  });
});

describe('is the month ready to be closed', () => {
  it('counts only what belongs to the month or earlier', async () => {
    const c = await setupOwner(), check = (m) => get(c, '/reports/month-check?month=' + m);
    expect(await check('2026-11')).toMatchObject({ end: '2026-11-30', ended: true, locked: false, documents: 0, bank: 0, recurring: [], employees: 0, payroll: null, negative: [], costs: { n: 0 } });
    const pay = (date, amount) => post(c, '/entries', { date, memo: 'x', lines: [{ account_id: 'acc-7110', side: 'debit', amount, currency: 'GEL' }, { account_id: 'acc-1110', side: 'credit', amount, currency: 'GEL' }] });
    await pay('2026-11-30', '10'); await pay('2026-12-01', '5');
    const p = (await post(c, '/purchases', { number: 'PO-1', date: '2026-11-10', currency: 'GEL', status: 'ordered', items: [{ name: 'a', qty: 1, unit_price: '1' }] })).data.purchase;
    await post(c, `/purchases/${p.id}/costs`, { kind: 'freight', date: '2026-11-12', amount: '140' });
    await post(c, '/employees', { name: 'ნინო', salary: '1000', start_date: '2026-11-15' });
    const n = await check('2026-11');
    expect(n.negative).toEqual([expect.objectContaining({ code: '1110', balance: -1000 })]);
    expect(n.costs).toEqual({ n: 1, purchase: p.id });
    expect(n.employees).toBe(1);
    expect(await check('2026-10')).toMatchObject({ negative: [], costs: { n: 0 }, employees: 0 });
    await call(F + '/settings/locked_until', { method: 'PUT', cookie: c, body: { date: '2026-11-30' } });
    expect((await check('2026-11')).locked).toBe(true);
    expect((await check('2026-12')).locked).toBe(false);
    for (const m of ['2026-13', '', '2999-01']) expect((await call(F + '/reports/month-check?month=' + m, { cookie: c })).status, m).toBe(400);
  });
});
