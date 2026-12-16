import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { backupToR2 } from '../../src/fin/backup.js';
import { handleScheduled } from '../../src/fin/scheduled.js';
import { call, setupOwner } from './helpers.js';

it('writes a JSON dump without password data', async () => {
  const c = await setupOwner();
  await call('/api/fin/entries', { method: 'POST', cookie: c, body: { date: '2026-12-10', lines: [{ account_id: 'acc-7310', side: 'debit', amount: '5' }, { account_id: 'acc-1110', side: 'credit', amount: '5' }] } });
  const key = await backupToR2(env, new Date('2026-12-16T02:00:00Z'));
  expect(key).toBe('backups/2026-12-16.json');
  const dump = JSON.parse(await (await env.DOCS.get(key)).text());
  expect(dump.version).toBe(1);
  expect(dump.tables.fin_entries.length).toBe(1);
  expect(dump.tables.fin_lines.length).toBe(2);
  expect(dump.tables.fin_accounts.length).toBe(24);
  expect(dump.tables.fin_purchases).toEqual([]);
  expect(dump.tables.fin_users[0].pw_hash).toBeUndefined();
  expect(dump.tables.fin_users[0].pw_salt).toBeUndefined();
  expect(dump.tables.fin_sessions).toBeUndefined();
  const latest = await call('/api/fin/backups/latest', { cookie: c });
  expect(latest.data.key).toBe(key);
});

it('daily cron backs up, 15-minute cron does not', async () => {
  await handleScheduled({ cron: '*/15 * * * *' }, env, {});
  expect((await env.DOCS.list({ prefix: 'backups/' })).objects.length).toBe(0);
  await handleScheduled({ cron: '0 2 * * *' }, env, {});
  expect((await env.DOCS.list({ prefix: 'backups/' })).objects.length).toBe(1);
});

describe('daily cleanup', () => {
  it('drops expired sessions and old login attempts only', async () => {
    const { cleanup } = await import('../../src/fin/scheduled.js');
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO fin_sessions (token_hash, user_id, expires) VALUES ('old','u',?),('live','u',?)").bind(now - 1, now + 1000),
      env.DB.prepare("INSERT INTO fin_login_attempts (ip, at) VALUES ('1.1.1.1',?),('2.2.2.2',?)").bind(now - 25 * 3600e3, now - 60e3),
    ]);
    await cleanup(env, now);
    expect((await env.DB.prepare('SELECT token_hash FROM fin_sessions').all()).results.map((r) => r.token_hash)).toEqual(['live']);
    expect((await env.DB.prepare('SELECT ip FROM fin_login_attempts').all()).results.map((r) => r.ip)).toEqual(['2.2.2.2']);
  });
});
