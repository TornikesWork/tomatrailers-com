import { json, bad } from './http.js';

const TABLES = ['fin_users', 'fin_accounts', 'fin_rates', 'fin_entries', 'fin_lines', 'fin_documents', 'fin_audit', 'fin_settings'];

// Daily JSON dump to R2. Password hashes and sessions are left out on purpose:
// after a restore every user sets a new password.
export async function backupToR2(env, now = new Date()) {
  const tables = {};
  for (const t of TABLES) {
    const { results } = await env.DB.prepare(`SELECT * FROM ${t}`).all();
    tables[t] = t === 'fin_users' ? results.map(({ pw_hash, pw_salt, ...u }) => u) : results;
  }
  const key = `backups/${now.toISOString().slice(0, 10)}.json`;
  await env.DOCS.put(key, JSON.stringify({ version: 1, created: now.toISOString(), tables }), {
    httpMetadata: { contentType: 'application/json' },
  });
  return key;
}

async function latest({ env }) {
  let last = null, cursor;
  do { // R2 lists at most 1000 keys per page; daily backups pass that in about three years
    const page = await env.DOCS.list({ prefix: 'backups/', cursor });
    for (const o of page.objects) if (!last || o.key > last.key) last = o;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return last ? json({ key: last.key, created: last.uploaded }) : bad('სარეზერვო ასლი ჯერ არ არის', 404);
}

export const routes = [{ method: 'GET', path: '/backups/latest', roles: ['owner'], handler: latest }];
