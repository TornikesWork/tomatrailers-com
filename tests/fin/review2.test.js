import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';

const bal = async (id) => (await env.DB.prepare('SELECT COALESCE(SUM(debit_gel - credit_gel), 0) AS b FROM fin_lines WHERE account_id = ?').bind(id).first()).b;
const rev = (c, id) => call(`/api/fin/entries/${id}/reverse`, { method: 'POST', cookie: c, body: {} });

describe('review fixes', () => {
  it('payroll accrual cannot be reversed while paid; reversing in order re-opens cleanly', async () => {
    const c = await setupOwner();
    await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'ნიკა', salary: '1000' } });
    const r = await call('/api/fin/payroll', { method: 'POST', cookie: c, body: { period: '2026-11' } });
    const id = r.data.run.id;
    const p = await call(`/api/fin/payroll/${id}/post`, { method: 'POST', cookie: c });
    const pay = await call(`/api/fin/payroll/${id}/pay`, { method: 'POST', cookie: c, body: { account_id: 'acc-1210' } });
    expect((await rev(c, p.data.run.entry_id)).status).toBe(409);
    expect((await rev(c, pay.data.run.paid_entry_id)).status).toBe(200);
    expect((await rev(c, p.data.run.entry_id)).status).toBe(200);
    const l = await call(`/api/fin/payroll/${id}/line`, { method: 'PUT', cookie: c, body: { employee_id: r.data.lines[0].employee_id, gross: '2000' } });
    expect(l.status).toBe(200);
    expect(l.data.totals.net).toBe(156800);
    expect(await bal('acc-3130')).toBe(0);
  });

  it('employees starting after the month are left out', async () => {
    const c = await setupOwner();
    await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'A', salary: '1000' } });
    await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'B', salary: '1000', start_date: '2026-12-01' } });
    const r = await call('/api/fin/payroll', { method: 'POST', cookie: c, body: { period: '2026-11' } });
    expect(r.data.lines).toHaveLength(1);
  });

  it('posting uses the tax rules in force at posting time', async () => {
    const c = await setupOwner();
    await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'A', salary: '1000', pension: false } });
    const r = await call('/api/fin/payroll', { method: 'POST', cookie: c, body: { period: '2027-01' } });
    await call('/api/fin/payroll/rules', { method: 'POST', cookie: c, body: { key: 'income_tax', effective_from: '2027-01-01', value: 10, source: 't' } });
    await call(`/api/fin/payroll/${r.data.run.id}/post`, { method: 'POST', cookie: c });
    expect(await bal('acc-3140')).toBe(-10000);
  });

  it('recurring: reversing a later month does not re-open earlier ones; an older month can be re-posted', async () => {
    const c = await setupOwner();
    const cr = await call('/api/fin/recurring', { method: 'POST', cookie: c, body: { name: 'RENTX', amount: '100', day: 1, expense_account_id: 'acc-7310', pay_account_id: 'acc-1210' } });
    const id = cr.data.items[0].id;
    const nov = await call(`/api/fin/recurring/${id}/post`, { method: 'POST', cookie: c, body: { date: '2026-11-02' } });
    expect(nov.status).toBe(200);
    const novEntry = nov.data.items[0].last_entry_id;
    const dec = await call(`/api/fin/recurring/${id}/post`, { method: 'POST', cookie: c, body: {} });
    expect((await rev(c, dec.data.items[0].last_entry_id)).status).toBe(200);
    expect((await call(`/api/fin/recurring/${id}/post`, { method: 'POST', cookie: c, body: { date: '2026-11-03' } })).status).toBe(409);
    expect((await rev(c, novEntry)).status).toBe(200);
    expect((await call(`/api/fin/recurring/${id}/post`, { method: 'POST', cookie: c, body: { date: '2026-11-03' } })).status).toBe(200);
    expect((await call(`/api/fin/recurring/${id}/post`, { method: 'POST', cookie: c, body: { date: '2027-06-01' } })).status).toBe(400);
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM fin_entries WHERE memo = 'RENTX · 2026-11' AND status = 'posted'").first()).n;
    expect(n).toBe(1);
  });

  it('a returned deposit cannot be reversed before its return', async () => {
    const c = await setupOwner();
    const u = await call('/api/fin/rental-units', { method: 'POST', cookie: c, body: { name: 'T1', daily_rate: '100', deposit: '100' } });
    const bk = await call('/api/fin/bookings', { method: 'POST', cookie: c, body: { unit_id: u.data.unit.id, start_date: '2026-12-10', end_date: '2026-12-12', customer_name: 'X', price: '200' } });
    const pay = (kind) => call(`/api/fin/bookings/${bk.data.booking.id}/payments`, { method: 'POST', cookie: c, body: { kind, date: '2026-12-10', amount: '100', account_id: 'acc-1110' } });
    const d = await pay('deposit');
    await pay('deposit_return');
    const depEntry = d.data.payments.find((x) => x.kind === 'deposit').entry_id;
    expect((await rev(c, depEntry)).status).toBe(409);
  });

  it('party statement ignores quotes and draft purchases; company save keeps other fields', async () => {
    const c = await setupOwner();
    const pt = await call('/api/fin/parties', { method: 'POST', cookie: c, body: { kind: 'both', name: 'P' } });
    await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'Q-1', date: '2026-12-01', title: 'x', customer_id: pt.data.party.id, currency: 'GEL', price: '500', cost: '0', status: 'quote' } });
    await call('/api/fin/purchases', { method: 'POST', cookie: c, body: { number: 'PO-D', supplier_id: pt.data.party.id, date: '2026-12-01', currency: 'GEL', status: 'draft', items: [{ name: 'a', qty: 1, unit_price: '10' }] } });
    const s = await call(`/api/fin/parties/${pt.data.party.id}/statement`, { cookie: c });
    expect(s.data.receivable).toEqual({});
    expect(s.data.payable).toEqual({});
    await call('/api/fin/settings/company', { method: 'PUT', cookie: c, body: { company_name: 'Toma', company_code: '123' } });
    await call('/api/fin/settings/company', { method: 'PUT', cookie: c, body: { company_phone: '555' } });
    const st = (await call('/api/fin/settings', { cookie: c })).data.settings;
    expect(st).toMatchObject({ company_name: 'Toma', company_code: '123', company_phone: '555' });
  });
});
