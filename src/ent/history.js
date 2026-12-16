// Who changed what: the latest lines of the log, with names people know.
import { json } from '../fin/http.js';

const PAGE = 100;
async function list({ env, url }) {
  const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
  const { results } = await env.DB.prepare(`SELECT l.id, l.person, l.action, l.entity, l.entity_id, l.before, l.after, l.at, p.name AS who,
      CASE l.entity WHEN 'item' THEN (SELECT name FROM ent_items WHERE id = l.entity_id) WHEN 'bom' THEN (SELECT name FROM ent_bom WHERE id = l.entity_id)
        WHEN 'cost' THEN (SELECT name FROM ent_costs WHERE id = l.entity_id) WHEN 'product' THEN (SELECT name FROM ent_products WHERE id = l.entity_id) END AS name
    FROM ent_log l LEFT JOIN site_people p ON p.id = l.person WHERE l.id < ? ORDER BY l.id DESC LIMIT ?`).bind(before, PAGE + 1).all();
  const rows = results.slice(0, PAGE).map(({ before: b, after: a, ...r }) => {
    const was = JSON.parse(b || 'null'), now = JSON.parse(a || 'null') || {};
    // Only what really changed; for a new row everything is new and its name is enough.
    const changes = was ? Object.keys(now).filter((k) => (was[k] ?? null) !== (now[k] ?? null)).map((k) => [k, was[k] ?? null, now[k] ?? null]) : [];
    return { ...r, name: r.name ?? now.name ?? null, currency: now.currency ?? was?.currency ?? 'GEL', changes, value: was ? undefined : now.value ?? now.rate_micro ?? null };
  });
  return json({ rows, more: results.length > PAGE ? rows.at(-1).id : null });
}
export const routes = [{ method: 'GET', path: '/history', handler: list }];
