import { dailyRates } from './rates.js';

// Daily JSON dump of every enterprise table to R2, apart from finance's. New ent_ tables are included by themselves.
export async function backupEnterprise(env, now = new Date()) {
  const names = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ent\\_%' ESCAPE '\\' AND name <> 'ent_sessions' ORDER BY name").all())
    .results.map((r) => r.name);
  const tables = {};
  if (names.length) {
    const all = await env.DB.batch(names.map((t) => env.DB.prepare(`SELECT * FROM ${t}`))); // one batch: one query of the per-request limit
    names.forEach((t, i) => { tables[t] = all[i].results; });
  }
  const key = `ent-backups/${now.toISOString().slice(0, 10)}.json`; // not under backups/: finance lists that prefix
  await env.DOCS.put(key, JSON.stringify({ version: 1, created: now.toISOString(), tables }), { httpMetadata: { contentType: 'application/json' } });
  return key;
}

/** Never throws: finance shares this run. */
export async function entDaily(env) {
  for (const job of [() => backupEnterprise(env), () => dailyRates(env), () => env.DB.prepare('DELETE FROM ent_sessions WHERE expires < ?').bind(Date.now()).run()]) {
    try { await job(); } catch (e) { console.error('enterprise daily job', e); }
  }
}
