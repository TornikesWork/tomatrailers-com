import { json, bad } from './http.js';

// "Column contains the text", with any sign taken literally. Not LIKE: D1 refuses patterns over 50 bytes, which is only 16 Georgian letters.
export const contains = (col, value = '?') => `instr(lower(${col}), lower(${value})) > 0`;

// Filters of the long lists: ?q= text, ?status=, ?limit=, ?offset=. Asks for one row more than the limit to know if there is a next page.
export function listQuery(req, { statusCol, statuses, special = {}, text }) {
  const u = new URL(req.url).searchParams;
  const int = (k, d, max) => Math.min(Math.max(parseInt(u.get(k) || d, 10) || 0, 0), max);
  const limit = int('limit', 300, 300) || 300, offset = int('offset', 0, 1e6);
  const where = [], binds = [];
  const status = u.get('status');
  if (Object.hasOwn(special, status || '')) where.push(special[status]);
  else if (statuses.includes(status)) { where.push(`${statusCol} = ?`); binds.push(status); }
  const q = (u.get('q') || '').trim().slice(0, 100);
  if (q) {
    where.push('(' + text.map((c) => contains(c)).join(' OR ') + ')');
    binds.push(...text.map(() => q));
  }
  return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', binds: [...binds, limit + 1, offset], page: (rows) => ({ rows: rows.slice(0, limit), more: rows.length > limit }) };
}

// Other live records with the same VIN. Only to warn: the save itself is never refused.
export async function sameSerial(db, kind, r) {
  if (!r.serial || r.status === 'cancelled') return [];
  const table = { sale: 'fin_sales', wo: 'fin_work_orders' }[kind];
  return (await db.prepare(`SELECT id, number FROM ${table} WHERE id <> ?1 AND status <> 'cancelled' AND upper(replace(serial, ' ', '')) = upper(replace(?2, ' ', '')) ORDER BY created DESC LIMIT 5`).bind(r.id, r.serial).all()).results;
}

const KINDS = {
  sale: ['fin_sales', (y) => `S-${y}-01`],
  purchase: ['fin_purchases', (y) => `PO-${y}-01`],
  wo: ['fin_work_orders', () => 'WO-001'],
};
// Continues the numbering the owner already uses: same prefix as the newest one, highest number + 1.
// A year in the prefix moves on with the calendar and the count starts again.
export async function nextNumber(db, kind, year = new Date(Date.now() + 4 * 3600e3).getUTCFullYear()) {
  const [table, first] = KINDS[kind];
  const last = (await db.prepare(`SELECT number FROM ${table} ORDER BY created DESC LIMIT 1`).first())?.number;
  const m = last && last.match(/^(.*?)(\d{1,9})$/);
  if (!m) return first(year);
  const prefix = m[1].replace(/(^|\D)20\d\d(?=\D)/, `$1${year}`);
  const { results } = await db.prepare(`SELECT substr(number, length(?1) + 1) AS n FROM ${table} WHERE substr(number, 1, length(?1)) = ?1`).bind(prefix).all();
  const top = Math.max(0, ...results.map((r) => r.n).filter((n) => /^\d{1,9}$/.test(n)).map(Number));
  return prefix + String(top + 1).padStart(prefix === m[1] ? m[2].length : 2, '0');
}

async function nextRoute({ req, env }) {
  const kind = new URL(req.url).searchParams.get('kind');
  if (!Object.hasOwn(KINDS, kind || '')) return bad('Invalid request');
  return json({ number: await nextNumber(env.DB, kind) });
}

export const routes = [{ method: 'GET', path: '/next-number', roles: ['owner', 'accountant'], handler: nextRoute }];
