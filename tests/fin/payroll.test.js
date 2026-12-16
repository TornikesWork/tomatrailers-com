import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner, createUser } from './helpers.js';
import { calcLine } from '../../src/fin/payroll.js';

const balance = async (id) => (await env.DB.prepare('SELECT COALESCE(SUM(debit_gel - credit_gel), 0) AS b FROM fin_lines WHERE account_id = ?').bind(id).first()).b;
const R = { income_tax: 2000, pension_employee: 200, pension_employer: 200, pension_deductible: 1 };

describe('calcLine', () => {
  it('1000 gross: 20 pension, 196 tax, 784 net', () => {
    expect(calcLine(100000, 1, R)).toEqual({ gross_minor: 100000, pension_ee: 2000, pension_er: 2000, income_tax: 19600, net_minor: 78400 });
  });
  it('non-participant: no pension, 20% tax', () => {
    expect(calcLine(100000, 0, R)).toEqual({ gross_minor: 100000, pension_ee: 0, pension_er: 0, income_tax: 20000, net_minor: 80000 });
  });
  it('pension not deductible when the rule says so', () => {
    expect(calcLine(100000, 1, { ...R, pension_deductible: 0 }).income_tax).toBe(20000);
  });
});

describe('payroll API', () => {
  it('employees, run, accrual, payments, reversal', async () => {
    const c = await setupOwner();
    const bad = await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'X', salary: '1000', personal_id: '123' } });
    expect(bad.status).toBe(422);
    const e1 = await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'ნიკა', salary: '1000', personal_id: '01001012345' } });
    expect(e1.status).toBe(200);
    await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'ლუკა', salary: '1500', pension: false } });
    const r = await call('/api/fin/payroll', { method: 'POST', cookie: c, body: { period: '2026-11' } });
    expect(r.status).toBe(200);
    expect(r.data.run.date).toBe('2026-11-30');
    expect(r.data.totals).toMatchObject({ gross: 250000, net: 78400 + 120000, income_tax: 19600 + 30000, pension_ee: 2000, pension_er: 2000 });
    const dup = await call('/api/fin/payroll', { method: 'POST', cookie: c, body: { period: '2026-11' } });
    expect(dup.status).toBe(409);
    const id = r.data.run.id;
    // bonus for one person
    const l = await call(`/api/fin/payroll/${id}/line`, { method: 'PUT', cookie: c, body: { employee_id: e1.data.employee.id, gross: '1200' } });
    expect(l.data.totals.gross).toBe(270000);
    const early = await call(`/api/fin/payroll/${id}/pay`, { method: 'POST', cookie: c, body: { account_id: 'acc-1210' } });
    expect(early.status).toBe(409);
    const p = await call(`/api/fin/payroll/${id}/post`, { method: 'POST', cookie: c });
    expect(p.status).toBe(200);
    const t = p.data.totals;
    expect(await balance('acc-7410')).toBe(270000);
    expect(await balance('acc-7420')).toBe(t.pension_er);
    expect(await balance('acc-3130')).toBe(-t.net);
    expect((await call(`/api/fin/payroll/${id}/post`, { method: 'POST', cookie: c })).status).toBe(409);
    expect((await call(`/api/fin/payroll/${id}/line`, { method: 'PUT', cookie: c, body: { employee_id: e1.data.employee.id, gross: '1' } })).status).toBe(409);
    const pay = await call(`/api/fin/payroll/${id}/pay`, { method: 'POST', cookie: c, body: { account_id: 'acc-1210', date: '2026-12-05' } });
    expect(pay.status).toBe(200);
    const tax = await call(`/api/fin/payroll/${id}/pay-taxes`, { method: 'POST', cookie: c, body: { account_id: 'acc-1210', date: '2026-12-15' } });
    expect(tax.status).toBe(200);
    expect(await balance('acc-3130')).toBe(0);
    expect(await balance('acc-3140')).toBe(0);
    expect(await balance('acc-3150')).toBe(0);
    expect(await balance('acc-1210')).toBe(-t.cost);
    // reversing the payment re-opens it
    const rev = await call(`/api/fin/entries/${tax.data.run.tax_entry_id}/reverse`, { method: 'POST', cookie: c, body: {} });
    expect(rev.status).toBe(200);
    const after = await call(`/api/fin/payroll/${id}`, { cookie: c });
    expect(after.data.run.tax_entry_id).toBeNull();
    expect((await call(`/api/fin/payroll/${id}`, { method: 'DELETE', cookie: c })).status).toBe(409);
  });

  it('rules: owner adds a dated rate with a source; staff are locked out', async () => {
    const c = await setupOwner();
    const noSrc = await call('/api/fin/payroll/rules', { method: 'POST', cookie: c, body: { key: 'income_tax', effective_from: '2027-01-01', value: 15 } });
    expect(noSrc.status).toBe(400);
    const ok = await call('/api/fin/payroll/rules', { method: 'POST', cookie: c, body: { key: 'income_tax', effective_from: '2027-01-01', value: 15, source: 'test' } });
    expect(ok.status).toBe(200);
    await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'ნიკა', salary: '1000', pension: false } });
    const r = await call('/api/fin/payroll', { method: 'POST', cookie: c, body: { period: '2027-01' } });
    expect(r.data.totals.income_tax).toBe(15000);
    const old = await call('/api/fin/payroll', { method: 'POST', cookie: c, body: { period: '2026-12' } });
    expect(old.data.totals.income_tax).toBe(20000);
    const { cookie: s } = await createUser(c, { email: 'staff@toma.ge', name: 'S', password: 'staff-pass-123', role: 'staff' });
    expect((await call('/api/fin/employees', { cookie: s })).status).toBe(403);
    expect((await call('/api/fin/payroll', { cookie: s })).status).toBe(403);
  });
});
