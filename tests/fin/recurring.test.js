import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';

const bal = async (id) => (await env.DB.prepare('SELECT COALESCE(SUM(debit_gel - credit_gel), 0) AS b FROM fin_lines WHERE account_id = ?').bind(id).first()).b;

describe('recurring costs', () => {
  it('validates, posts once per month, shows in todo', async () => {
    const c = await setupOwner();
    const bad = await call('/api/fin/recurring', { method: 'POST', cookie: c, body: { name: 'ქირა', amount: '800', day: 5, expense_account_id: 'acc-1210', pay_account_id: 'acc-1210' } });
    expect(bad.status).toBe(422);
    const r = await call('/api/fin/recurring', { method: 'POST', cookie: c, body: { name: 'სახელოსნოს ქირა', amount: '800', day: 1, expense_account_id: 'acc-7310', pay_account_id: 'acc-1210' } });
    expect(r.status).toBe(200);
    const it0 = r.data.items[0];
    expect(it0.due).toBe(true);
    const td = await call('/api/fin/reports/todo', { cookie: c });
    expect(td.data.recurring).toHaveLength(1);
    const [a, b] = await Promise.all([
      call(`/api/fin/recurring/${it0.id}/post`, { method: 'POST', cookie: c, body: { amount: '850' } }),
      call(`/api/fin/recurring/${it0.id}/post`, { method: 'POST', cookie: c, body: {} }),
    ]);
    expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
    expect(await bal('acc-7310')).toBeGreaterThanOrEqual(80000);
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM fin_entries WHERE memo LIKE 'სახელოსნოს ქირა%'").first()).n;
    expect(n).toBe(1);
    const after = await call('/api/fin/recurring', { cookie: c });
    expect(after.data.items[0].due).toBe(false);
    expect((await call('/api/fin/reports/todo', { cookie: c })).data.recurring).toHaveLength(0);
    // reversing the posted entry makes it due again
    const rev = await call(`/api/fin/entries/${after.data.items[0].last_entry_id}/reverse`, { method: 'POST', cookie: c, body: {} });
    expect(rev.status).toBe(200);
    expect((await call('/api/fin/recurring', { cookie: c })).data.items[0].due).toBe(true);
  });
});
