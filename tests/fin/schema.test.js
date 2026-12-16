import { env, SELF } from 'cloudflare:test';
import { it, expect } from 'vitest';

it('creates finance tables and seeds accounts', async () => {
  const t = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'fin_%'").all();
  expect(t.results.map((r) => r.name).sort()).toEqual(expect.arrayContaining(['fin_accounts', 'fin_audit', 'fin_documents', 'fin_entries', 'fin_lines', 'fin_login_attempts', 'fin_rates', 'fin_sessions', 'fin_settings', 'fin_users']));
  const a = await env.DB.prepare('SELECT COUNT(*) n FROM fin_accounts').first();
  expect(a.n).toBe(24);
});

it('unknown finance route is 404 JSON and site routes still work', async () => {
  const r = await SELF.fetch('https://finance.tomatrailers.com/api/fin/nope');
  expect(r.status).toBe(404);
  expect((await r.json()).error).toBeTruthy();
  expect((await SELF.fetch('https://tomatrailers.com/api/models')).status).toBe(200);
});
