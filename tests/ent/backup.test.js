import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env } from 'cloudflare:workers';
import worker from '../../src/worker.js';
import { backupEnterprise } from '../../src/ent/backup.js';

const bank = (rate) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json([{ currencies: [{ code: 'USD', quantity: 1, rate }, { code: 'UAH', quantity: 10, rate: 0.6 }] }]));
beforeEach(() => { bank(2.6); }); // braces: a returned function would be run as a clean-up
afterEach(() => vi.restoreAllMocks());
const keys = async (prefix) => (await env.DOCS.list({ prefix })).objects.map((o) => o.key);
const daily = (e = env) => worker.scheduled({ cron: '0 2 * * *' }, e, {});
const broken = (bad) => ({ ...env, DOCS: { put: (k, ...r) => (k.startsWith(bad) ? Promise.reject(new Error('R2 down')) : env.DOCS.put(k, ...r)) } });

it('dumps every enterprise table except sessions', async () => {
  await env.DB.prepare("CREATE TABLE ent_probe (id TEXT)").run();
  await env.DB.prepare("INSERT INTO ent_probe VALUES ('x')").run();
  const key = await backupEnterprise(env, new Date('2026-12-16T02:00:00Z'));
  expect(key).toBe('ent-backups/2026-12-16.json');
  const { tables } = JSON.parse(await (await env.DOCS.get(key)).text());
  expect(tables.ent_probe).toEqual([{ id: 'x' }]);
  expect(Object.keys(tables).every((t) => t.startsWith('ent_') && t !== 'ent_sessions')).toBe(true);
});

it('the daily run makes both backups and drops expired sessions', async () => {
  await env.DB.prepare("INSERT INTO ent_sessions VALUES ('old','p',1),('live','p',?)").bind(Date.now() + 1e6).run();
  await daily();
  expect((await keys('backups/')).length).toBe(1);
  expect((await keys('ent-backups/')).length).toBe(1);
  expect((await env.DB.prepare('SELECT token_hash FROM ent_sessions').all()).results).toEqual([{ token_hash: 'live' }]);
});

it('the 15-minute run makes no enterprise backup', async () => {
  await worker.scheduled({ cron: '*/15 * * * *' }, env, {});
  expect(await keys('ent-backups/')).toEqual([]);
});

it('one backup failing does not stop the other', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await daily(broken('ent-backups/')); // finance is fine, so the run is too
  expect((await keys('backups/')).length).toBe(1);
  await env.DOCS.delete(await keys('backups/'));
  await expect(daily(broken('backups/'))).rejects.toThrow('R2 down'); // finance errors stay visible, as today
  expect((await keys('ent-backups/')).length).toBe(1);
});

it('the daily run brings the rates, keeps one typed by hand, and survives the bank being down', async () => {
  const rates = async () => Object.fromEntries((await env.DB.prepare('SELECT * FROM ent_rates').all()).results.map((r) => [r.currency, [r.rate_micro, r.source]]));
  await daily();
  expect(await rates()).toEqual({ USD: [2600000, 'nbg'], UAH: [60000, 'nbg'] });
  await env.DB.prepare("UPDATE ent_rates SET rate_micro = 2700000, source = 'manual' WHERE currency = 'USD'").run();
  await env.DB.prepare("UPDATE ent_rates SET rate_micro = 1 WHERE currency = 'UAH'").run();
  await daily();
  expect(await rates()).toEqual({ USD: [2700000, 'manual'], UAH: [60000, 'nbg'] });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('down'); });
  await daily();
  expect(await rates()).toEqual({ USD: [2700000, 'manual'], UAH: [60000, 'nbg'] });
});
