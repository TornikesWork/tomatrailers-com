// Writes with a log line and a version check. Table and column names come from our code only, never from a request.
import { json, bad } from '../fin/http.js';
import { body } from './form.js';
import { logIfChanged } from './log.js';

export async function insert({ env, user }, table, entity, row) {
  const all = { ...row, updated: Date.now() }, cols = Object.keys(all);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...Object.values(all)),
    logIfChanged(env.DB, user, entity + '.create', entity, row.id, null, row),
  ]);
}

/** Writes `next` only over the version the person was looking at. */
export async function update({ env, user, params }, table, entity, version, next, { key = 'id', action = 'update' } = {}) {
  const id = params[key], cols = Object.keys(next);
  const before = await env.DB.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).bind(id).first();
  if (!before) return bad('ვერ მოიძებნა', 404);
  const [done] = await env.DB.batch([
    env.DB.prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')}, version = version + 1, updated = ? WHERE ${key} = ? AND version = ?`)
      .bind(...Object.values(next), Date.now(), id, Number(version) || 0),
    logIfChanged(env.DB, user, `${entity}.${action}`, entity, id, before, next),
  ]);
  return done.meta.changes ? json({ ok: true }) : bad('ეს ჩანაწერი ამასობაში შეიცვალა. განაახლეთ გვერდი და თავიდან სცადეთ.', 409);
}

export const archiveRoute = (path, table, entity) => ({ method: 'PUT', path: path + '/:id/archive', handler: async (c) => {
  const b = await body(c.req);
  return update(c, table, entity, b.version, { archived: b.archived ? 1 : 0 }, { action: 'archive' });
} });
