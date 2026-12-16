import { describe, it, expect } from 'vitest';
import { call, setupOwner, createUser, env } from './helpers.js';
import { postEntry } from '../../src/fin/ledger.js';

const L = (account_id, side, amount, currency = 'GEL', rate) => ({ account_id, side, amount, currency, ...(rate ? { rate } : {}) });
const post = (cookie, body) => call('/api/fin/entries', { method: 'POST', cookie, body });
const bal = async (cookie) => Object.fromEntries((await call('/api/fin/balances', { cookie })).data.balances.map((b) => [b.code, b.balance_gel]));

describe('posting', () => {
  it('GEL expense moves balances', async () => {
    const c = await setupOwner();
    const r = await post(c, { date: '2026-12-10', memo: 'ქირა', lines: [L('acc-7310', 'debit', '150'), L('acc-1110', 'credit', '150,00')] });
    expect(r.status).toBe(200);
    const b = await bal(c);
    expect(b['7310']).toBe(15000);
    expect(b['1110']).toBe(-15000);
  });
  it('USD with explicit rate converts to GEL', async () => {
    const c = await setupOwner();
    const r = await post(c, { date: '2026-12-10', lines: [L('acc-7110', 'debit', '100', 'USD', '2.7'), L('acc-1220', 'credit', '100', 'USD', '2.7')] });
    expect(r.status).toBe(200);
    const lines = (await env.DB.prepare('SELECT debit_gel, credit_gel, amount_minor, rate_micro FROM fin_lines ORDER BY id').all()).results;
    expect(lines).toEqual([
      { debit_gel: 27000, credit_gel: 0, amount_minor: 10000, rate_micro: 2_700_000 },
      { debit_gel: 0, credit_gel: 27000, amount_minor: 10000, rate_micro: 2_700_000 },
    ]);
  });
  it('mixed currency absorbs 1-tetri rounding', async () => {
    const c = await setupOwner();
    // 33.33 USD @2.7 = 89.991 → 89.99 GEL; paid 89.99 GEL cash
    const r = await post(c, { date: '2026-12-10', lines: [L('acc-7110', 'debit', '33.33', 'USD', '2.7'), L('acc-1110', 'credit', '89.99')] });
    expect(r.status).toBe(200);
  });
  it('rejects invalid entries', async () => {
    const c = await setupOwner();
    const cases = [
      { date: '2026-12-10', lines: [L('acc-7310', 'debit', '100'), L('acc-1110', 'credit', '90')] },
      { date: '2026-12-10', lines: [L('acc-7310', 'debit', '100')] },
      { date: '2026-12-10', lines: [L('acc-7310', 'debit', '0'), L('acc-1110', 'credit', '0')] },
      { date: '2026-12-10', lines: [L('acc-7310', 'debit', '10'), L('nope', 'credit', '10')] },
      { date: '2026-12-10', lines: [L('acc-7310', 'debit', '10', 'RUB'), L('acc-1110', 'credit', '10')] },
      { date: '10/12/2026', lines: [L('acc-7310', 'debit', '10'), L('acc-1110', 'credit', '10')] },
    ];
    for (const body of cases) expect((await post(c, body)).status).toBe(422);
    await env.DB.prepare("UPDATE fin_accounts SET active = 0 WHERE id = 'acc-7910'").run();
    expect((await post(c, { date: '2026-12-10', lines: [L('acc-7910', 'debit', '10'), L('acc-1110', 'credit', '10')] })).status).toBe(422);
    expect((await env.DB.prepare('SELECT COUNT(*) n FROM fin_entries').first()).n).toBe(0);
  });
  it('USD without rate and NBG unavailable → 422 mentioning კურსი', async () => {
    const c = await setupOwner();
    // the network is stubbed: a real NBG answer must not decide this test
    const user = await env.DB.prepare('SELECT id FROM fin_users').first();
    const offline = async () => { throw new Error('offline'); };
    const err = await postEntry(env, user, { date: '2026-12-10', lines: [L('acc-7110', 'debit', '10', 'USD'), L('acc-1220', 'credit', '10', 'USD')] }, offline).catch((e) => e);
    expect(err.status).toBe(422);
    expect(err.message).toContain('კურსი');
  });
  it('uses a cached rate when no explicit rate', async () => {
    const c = await setupOwner();
    await call('/api/fin/rates', { method: 'PUT', cookie: c, body: { date: '2026-12-10', currency: 'USD', rate: '2.5' } });
    const r = await post(c, { date: '2026-12-10', lines: [L('acc-7110', 'debit', '10', 'USD'), L('acc-1220', 'credit', '10', 'USD')] });
    expect(r.status).toBe(200);
    expect((await bal(c))['7110']).toBe(2500);
  });
});

describe('reversal and lock', () => {
  it('reverses once', async () => {
    const c = await setupOwner();
    const { data } = await post(c, { date: '2026-12-10', lines: [L('acc-7310', 'debit', '150'), L('acc-1110', 'credit', '150')] });
    const r = await call(`/api/fin/entries/${data.id}/reverse`, { method: 'POST', cookie: c, body: { memo: 'შეცდომა' } });
    expect(r.status).toBe(200);
    const b = await bal(c);
    expect(b['7310']).toBe(0);
    expect(b['1110']).toBe(0);
    expect((await env.DB.prepare('SELECT status FROM fin_entries WHERE id = ?').bind(data.id).first()).status).toBe('reversed');
    expect((await call(`/api/fin/entries/${data.id}/reverse`, { method: 'POST', cookie: c, body: {} })).status).toBe(409);
    expect((await call(`/api/fin/entries/${r.data.id}/reverse`, { method: 'POST', cookie: c, body: {} })).status).toBe(409);
  });
  it('locked period blocks posting and reversal', async () => {
    const c = await setupOwner();
    const { data } = await post(c, { date: '2026-11-15', lines: [L('acc-7310', 'debit', '1'), L('acc-1110', 'credit', '1')] });
    expect((await call('/api/fin/settings/locked_until', { method: 'PUT', cookie: c, body: { date: '2026-11-30' } })).status).toBe(200);
    expect((await post(c, { date: '2026-11-15', lines: [L('acc-7310', 'debit', '1'), L('acc-1110', 'credit', '1')] })).status).toBe(423);
    expect((await call(`/api/fin/entries/${data.id}/reverse`, { method: 'POST', cookie: c, body: {} })).status).toBe(423);
    expect((await post(c, { date: '2026-12-01', lines: [L('acc-7310', 'debit', '1'), L('acc-1110', 'credit', '1')] })).status).toBe(200);
  });
});

describe('access and audit', () => {
  it('staff blocked from ledger; accountant allowed but cannot lock', async () => {
    const owner = await setupOwner();
    const { cookie: staff } = await createUser(owner, { email: 's@t.ge', name: 'S', role: 'staff', password: 'staff-pass-123' });
    const { cookie: acc } = await createUser(owner, { email: 'a@t.ge', name: 'A', role: 'accountant', password: 'acc-pass-1234' });
    for (const p of ['/api/fin/entries', '/api/fin/balances', '/api/fin/accounts']) expect((await call(p, { cookie: staff })).status).toBe(403);
    expect((await call('/api/fin/entries', { cookie: acc })).status).toBe(200);
    expect((await call('/api/fin/settings/locked_until', { method: 'PUT', cookie: acc, body: { date: '2026-11-30' } })).status).toBe(403);
  });
  it('writes audit rows and lists entries with lines', async () => {
    const c = await setupOwner();
    const { data } = await post(c, { date: '2026-12-10', memo: 'x', lines: [L('acc-7310', 'debit', '5'), L('acc-1110', 'credit', '5')] });
    await call(`/api/fin/entries/${data.id}/reverse`, { method: 'POST', cookie: c, body: {} });
    const a = (await env.DB.prepare("SELECT action FROM fin_audit WHERE entity = 'entry' ORDER BY id").all()).results.map((x) => x.action);
    expect(a).toEqual(['entry.post', 'entry.reverse']);
    const list = await call('/api/fin/entries?from=2026-12-01&to=2026-12-31', { cookie: c });
    expect(list.data.entries.length).toBe(2);
    expect(list.data.entries[0].lines.length).toBe(2);
  });
  it('accounts CRUD', async () => {
    const c = await setupOwner();
    const r = await call('/api/fin/accounts', { method: 'POST', cookie: c, body: { code: '7920', name: 'საბანკო საკომისიო', type: 'expense' } });
    expect(r.status).toBe(200);
    expect((await call('/api/fin/accounts', { method: 'POST', cookie: c, body: { code: '7920', name: 'dup', type: 'expense' } })).status).toBe(409);
    expect((await call('/api/fin/accounts', { method: 'POST', cookie: c, body: { code: '7930', name: 'x', type: 'weird' } })).status).toBe(400);
    const u = await call('/api/fin/accounts/' + r.data.account.id, { method: 'PUT', cookie: c, body: { active: false } });
    expect(u.data.account.active).toBe(0);
  });
});
