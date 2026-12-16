import { json, bad, readJson } from './http.js';
import { parseAmount } from './money.js';
import { postEntry, LedgerError } from './ledger.js';
import { audit } from './audit.js';
import { isDate } from './rates.js';

const OA = ['owner', 'accountant'];
const tbsToday = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);

// Months that still need an answer: the current one and up to three before it, not older than the cost itself.
// A month is closed by posting it or by marking it as skipped (entry_id 'skipped').
export const SKIPPED = 'skipped';
const addMonths = (p, n) => { const [y, m] = p.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
export const oldestPeriod = (current) => addMonths(current, -3);
export function openPeriods(r, closed, current) {
  const since = new Date(r.created + 4 * 3600e3).toISOString().slice(0, 7);
  return [-3, -2, -1, 0].map((n) => addMonths(current, n)).filter((p) => (p >= since || p === current) && !closed.has(p));
}
export function closedByCost(posts) {
  const m = new Map();
  for (const p of posts) m.set(p.recurring_id, (m.get(p.recurring_id) || new Set()).add(p.period));
  return m;
}

async function fields(db, b, base) {
  const r = { ...base };
  if (b.name !== undefined) r.name = String(b.name).trim().slice(0, 120);
  if (b.expense_account_id !== undefined) r.expense_account_id = String(b.expense_account_id);
  if (b.pay_account_id !== undefined) r.pay_account_id = String(b.pay_account_id);
  if (b.amount !== undefined) r.amount_minor = parseAmount(typeof b.amount === 'number' ? b.amount : String(b.amount));
  if (b.day !== undefined) r.day = Number(b.day);
  if (b.active !== undefined) r.active = b.active ? 1 : 0;
  if (!r.name) throw new LedgerError('სახელი სავალდებულოა');
  if (!r.amount_minor) throw new LedgerError('თანხა უნდა იყოს 0-ზე მეტი');
  if (!Number.isInteger(r.day) || r.day < 1 || r.day > 28) throw new LedgerError('დღე 1-დან 28-მდე');
  const ex = await db.prepare("SELECT type FROM fin_accounts WHERE id = ? AND active = 1").bind(r.expense_account_id).first();
  if (!ex || ex.type !== 'expense') throw new LedgerError('აირჩიეთ ხარჯის ანგარიში');
  const pay = await db.prepare("SELECT type FROM fin_accounts WHERE id = ? AND active = 1").bind(r.pay_account_id).first();
  if (!pay || !['asset', 'liability'].includes(pay.type)) throw new LedgerError('აირჩიეთ, საიდან იხდით');
  return r;
}

async function list({ env }) {
  const day = tbsToday();
  const { results } = await env.DB.prepare(
    `SELECT r.*, e.code AS exp_code, e.name AS exp_name, p.code AS pay_code, p.name AS pay_name FROM fin_recurring r
     JOIN fin_accounts e ON e.id = r.expense_account_id JOIN fin_accounts p ON p.id = r.pay_account_id ORDER BY r.active DESC, r.day`
  ).all();
  const period = day.slice(0, 7);
  const posts = (await env.DB.prepare('SELECT recurring_id, period, entry_id FROM fin_recurring_posts WHERE period >= ? ORDER BY period').bind(oldestPeriod(period)).all()).results;
  const closed = closedByCost(posts);
  return json({ period, items: results.map((r) => {
    const open = r.active ? openPeriods(r, closed.get(r.id) || new Set(), period) : [];
    return { ...r, due: open.includes(period), open, skipped: posts.filter((p) => p.recurring_id === r.id && p.entry_id === SKIPPED).map((p) => p.period) };
  }) });
}
async function create({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const r = await fields(env.DB, b, { id: crypto.randomUUID(), active: 1, last_period: null, created: Date.now() });
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_recurring (id, name, expense_account_id, pay_account_id, amount_minor, day, last_period, active, created) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(r.id, r.name, r.expense_account_id, r.pay_account_id, r.amount_minor, r.day, r.last_period, r.active, r.created),
    audit(env.DB, user.id, 'recurring.create', 'recurring', r.id, null, r),
  ]);
  return list({ env });
}
async function update({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_recurring WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  const r = await fields(env.DB, b, before);
  await env.DB.batch([
    env.DB.prepare('UPDATE fin_recurring SET name=?, expense_account_id=?, pay_account_id=?, amount_minor=?, day=?, active=? WHERE id=?')
      .bind(r.name, r.expense_account_id, r.pay_account_id, r.amount_minor, r.day, r.active, r.id),
    audit(env.DB, user.id, 'recurring.update', 'recurring', r.id, before, r),
  ]);
  return list({ env });
}
// Closes a month without a cost (nothing was paid), or opens it again with { undo: true }.
async function skip({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  const db = env.DB;
  const period = String(b.period || '');
  if (!isDate(period + '-01') || period > tbsToday().slice(0, 7)) return bad('არასწორი თვე');
  if (!(await db.prepare('SELECT 1 FROM fin_recurring WHERE id = ?').bind(params.id).first())) return bad('Not found', 404);
  const r = await (b.undo
    ? db.prepare('DELETE FROM fin_recurring_posts WHERE recurring_id = ? AND period = ? AND entry_id = ?').bind(params.id, period, SKIPPED)
    : db.prepare('INSERT INTO fin_recurring_posts (recurring_id, period, entry_id, created) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING').bind(params.id, period, SKIPPED, Date.now())
  ).run();
  if (!r.meta.changes) return bad(b.undo ? 'ეს თვე გამოტოვებული არ არის' : 'ეს თვე უკვე დახურულია', 409);
  await audit(db, user.id, b.undo ? 'recurring.unskip' : 'recurring.skip', 'recurring', params.id, null, { period }).run();
  return list({ env });
}

// Posts this month's cost, or that of an earlier month with { period }. The amount may be changed for this month only (e.g. a bigger electricity bill).
async function post({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  const db = env.DB;
  const r = await db.prepare('SELECT * FROM fin_recurring WHERE id = ?').bind(params.id).first();
  if (!r) return bad('Not found', 404);
  if (!r.active) return bad('არააქტიურია', 409);
  const now = tbsToday();
  if (b.period !== undefined && !isDate(String(b.period) + '-01')) return bad('არასწორი თვე');
  const date = b.date || (b.period && b.period !== now.slice(0, 7) ? `${b.period}-${String(r.day).padStart(2, '0')}` : now);
  if (!isDate(date)) return bad('არასწორი თარიღი');
  const period = String(date).slice(0, 7);
  if (period > tbsToday().slice(0, 7)) return bad('მომავალი თვის ხარჯს წინასწარ ვერ გაატარებთ');
  if (await db.prepare('SELECT 1 FROM fin_recurring_posts WHERE recurring_id = ? AND period = ?').bind(r.id, period).first()) return bad('ამ თვის ხარჯი უკვე გატარებულია', 409);
  const amount = b.amount !== undefined && b.amount !== '' ? parseAmount(typeof b.amount === 'number' ? Math.round(b.amount * 100) / 100 : String(b.amount)) : r.amount_minor;
  if (!amount) return bad('თანხა უნდა იყოს 0-ზე მეტი');
  const L = (a, side) => ({ account_id: a, side, amount: amount / 100, currency: 'GEL' });
  try {
    await postEntry(env, user, { date, memo: `${r.name} · ${period}`, lines: [L(r.expense_account_id, 'debit'), L(r.pay_account_id, 'credit')] }, fetch, (entryId) => [
      // The primary key on (recurring_id, period) makes a second post of the same month fail the whole batch.
      db.prepare('INSERT INTO fin_recurring_posts (recurring_id, period, entry_id, created) VALUES (?,?,?,?)').bind(r.id, period, entryId, Date.now()),
      db.prepare("UPDATE fin_recurring SET last_period = CASE WHEN COALESCE(last_period, '') < ?1 THEN ?1 ELSE last_period END, last_entry_id = ?3 WHERE id = ?2").bind(period, r.id, entryId),
    ]);
  } catch (e) {
    if (/UNIQUE|PRIMARY KEY/i.test(String(e?.message))) return bad('ამ თვის ხარჯი უკვე გატარებულია', 409);
    throw e;
  }
  return list({ env });
}

export const routes = [
  { method: 'GET', path: '/recurring', roles: OA, handler: list },
  { method: 'POST', path: '/recurring', roles: OA, handler: create },
  { method: 'PUT', path: '/recurring/:id', roles: OA, handler: update },
  { method: 'POST', path: '/recurring/:id/post', roles: OA, handler: post },
  { method: 'POST', path: '/recurring/:id/skip', roles: OA, handler: skip },
];
