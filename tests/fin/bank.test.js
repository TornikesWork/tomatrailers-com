import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';
import { signedAmount } from '../../src/fin/bank.js';

const bal = async (id) => (await env.DB.prepare('SELECT COALESCE(SUM(debit_gel - credit_gel), 0) AS b FROM fin_lines WHERE account_id = ?').bind(id).first()).b;

describe('signedAmount', () => {
  it('reads signs and formats', () => {
    expect(signedAmount('-1 234,50')).toBe(-123450);
    expect(signedAmount('(50.00)')).toBe(-5000);
    expect(signedAmount('+20')).toBe(2000);
    expect(signedAmount('abc')).toBeNull();
  });
});

describe('bank import', () => {
  it('imports, dedupes, posts with suggestion memory, reversal re-opens', async () => {
    const c = await setupOwner();
    const rows = [
      { date: '2026-12-01', amount: '-50', description: 'Magti internet' },
      { date: '2026-12-01', amount: '-50', description: 'Magti internet' },
      { date: '2026-12-03', amount: '1500', description: 'Transfer from client' },
      { date: 'bad', amount: '1', description: 'x' },
    ];
    const bad = await call('/api/fin/bank/import', { method: 'POST', cookie: c, body: { account_id: 'acc-7310', rows } });
    expect(bad.status).toBe(400);
    const r = await call('/api/fin/bank/import', { method: 'POST', cookie: c, body: { account_id: 'acc-1210', rows } });
    expect(r.data).toEqual({ added: 3, duplicates: 0, errors: [4] });
    const again = await call('/api/fin/bank/import', { method: 'POST', cookie: c, body: { account_id: 'acc-1210', rows } });
    expect(again.data.added).toBe(0);
    const l = (await call('/api/fin/bank', { cookie: c })).data.lines;
    expect(l).toHaveLength(3);
    const out = l.find((x) => x.amount_minor < 0);
    expect((await call(`/api/fin/bank/${out.id}/post`, { method: 'POST', cookie: c, body: { category_id: 'acc-7910' } })).status).toBe(200);
    expect((await call(`/api/fin/bank/${out.id}/post`, { method: 'POST', cookie: c, body: { category_id: 'acc-7910' } })).status).toBe(409);
    expect(await bal('acc-7910')).toBe(5000);
    expect(await bal('acc-1210')).toBe(-5000);
    const l2 = (await call('/api/fin/bank', { cookie: c })).data.lines;
    expect(l2.find((x) => x.amount_minor < 0).suggest).toBe('acc-7910');
    const inc = l2.find((x) => x.amount_minor > 0);
    expect((await call(`/api/fin/bank/${inc.id}/post`, { method: 'POST', cookie: c, body: { category_id: 'acc-6110' } })).status).toBe(200);
    expect(await bal('acc-6110')).toBe(-150000);
    expect((await call(`/api/fin/bank/${l2.find((x) => x.amount_minor < 0).id}/status`, { method: 'POST', cookie: c, body: { status: 'ignored' } })).status).toBe(200);
    expect((await call('/api/fin/bank?status=ignored', { cookie: c })).data.lines).toHaveLength(1);
    const posted = (await call('/api/fin/bank?status=posted', { cookie: c })).data.lines;
    const e = posted.find((x) => x.amount_minor > 0).entry_id;
    expect((await call(`/api/fin/entries/${e}/reverse`, { method: 'POST', cookie: c, body: {} })).status).toBe(200);
    expect((await call('/api/fin/bank', { cookie: c })).data.lines).toHaveLength(1);
  });
});
