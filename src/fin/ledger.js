import { json, bad, readJson } from './http.js';
import { audit } from './audit.js';
import { parseAmount, toGelMinor, CURRENCIES } from './money.js';
import { getRate, parseRateMicro, isDate } from './rates.js';
import { contains } from './listing.js';

export class LedgerError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}

const TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];
// Tbilisi is UTC+4 all year: with plain UTC a reversal made between 00:00 and 04:00 would be dated yesterday.
export const today = (now = Date.now()) => new Date(now + 4 * 3600e3).toISOString().slice(0, 10);

export async function lockedUntil(db) {
  const r = await db.prepare("SELECT value FROM fin_settings WHERE key = 'locked_until'").first();
  return r ? r.value : '0000-00-00';
}

// Validates and converts lines; returns rows ready for insert.
async function buildLines(db, date, lines, fetchFn) {
  if (!Array.isArray(lines) || lines.length < 2) throw new LedgerError('მინიმუმ ორი სტრიქონი');
  if (lines.length > 100) throw new LedgerError('ძალიან ბევრი სტრიქონი');
  const ids = [...new Set(lines.map((l) => String(l?.account_id || '')))];
  const accs = (await db.prepare(`SELECT id, active FROM fin_accounts WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
  const active = new Set(accs.filter((a) => a.active).map((a) => a.id));
  const rows = [];
  for (const l of lines) {
    const account_id = String(l?.account_id || '');
    if (!active.has(account_id)) throw new LedgerError('ანგარიში ვერ მოიძებნა ან არააქტიურია');
    if (l.side !== 'debit' && l.side !== 'credit') throw new LedgerError('არასწორი მხარე');
    const currency = l.currency || 'GEL';
    if (!CURRENCIES.includes(currency)) throw new LedgerError('ვალუტა არ არის მხარდაჭერილი: ' + currency);
    const amount = parseAmount(l.amount);
    if (!amount) throw new LedgerError('თანხა უნდა იყოს 0-ზე მეტი');
    let rate;
    if (currency === 'GEL') rate = 1_000_000;
    else if (l.rate !== undefined && l.rate !== null && l.rate !== '') {
      rate = parseRateMicro(l.rate);
      if (!rate) throw new LedgerError('არასწორი კურსი');
    } else {
      rate = await getRate(db, date, currency, fetchFn);
      if (!rate) throw new LedgerError(`კურსი ვერ მოიძებნა: ${currency} ${date}. ჩაწერეთ ხელით.`);
    }
    const gel = toGelMinor(amount, rate);
    rows.push({ side: l.side, account_id, currency, amount_minor: amount, rate_micro: rate, debit_gel: l.side === 'debit' ? gel : 0, credit_gel: l.side === 'credit' ? gel : 0 });
  }
  const diff = rows.reduce((s, r) => s + r.debit_gel - r.credit_gel, 0);
  if (diff !== 0) {
    const fx = rows.filter((r) => r.currency !== 'GEL');
    if (!fx.length || Math.abs(diff) > fx.length) throw new LedgerError('დებეტი და კრედიტი არ ემთხვევა');
    const big = fx.reduce((a, b) => (a.debit_gel + a.credit_gel >= b.debit_gel + b.credit_gel ? a : b));
    if (big.side === 'debit') big.debit_gel -= diff; else big.credit_gel += diff;
    if (big.debit_gel < 0 || big.credit_gel < 0) throw new LedgerError('დებეტი და კრედიტი არ ემთხვევა');
  }
  return rows;
}

function insertStmts(db, entryId, rows) {
  return rows.map((r) =>
    db.prepare('INSERT INTO fin_lines (entry_id, account_id, currency, amount_minor, rate_micro, debit_gel, credit_gel) VALUES (?,?,?,?,?,?,?)')
      .bind(entryId, r.account_id, r.currency, r.amount_minor, r.rate_micro, r.debit_gel, r.credit_gel));
}

// extraStmts: optional statements to run atomically with the entry (e.g. document status).
export async function postEntry(env, user, input, fetchFn = fetch, extraStmts = () => []) {
  const db = env.DB;
  const date = input?.date;
  if (!isDate(date)) throw new LedgerError('არასწორი თარიღი (YYYY-MM-DD)');
  if (date <= (await lockedUntil(db))) throw new LedgerError('პერიოდი დახურულია', 423);
  const rows = await buildLines(db, date, input.lines, fetchFn);
  const id = crypto.randomUUID();
  const memo = String(input.memo || '').slice(0, 500);
  const document_id = input.document_id || null;
  await db.batch([
    db.prepare("INSERT INTO fin_entries (id, date, memo, document_id, status, created_by, created) VALUES (?,?,?,?,'posted',?,?)")
      .bind(id, date, memo, document_id, user.id, Date.now()),
    ...insertStmts(db, id, rows),
    audit(db, user.id, 'entry.post', 'entry', id, null, { date, memo, document_id, lines: rows }),
    ...extraStmts(id),
  ]);
  return { id };
}

export async function reverseEntry(env, user, entryId, memo) {
  const db = env.DB;
  const e = await db.prepare('SELECT * FROM fin_entries WHERE id = ?').bind(entryId).first();
  if (!e) throw new LedgerError('Not found', 404);
  if (e.status === 'reversed' || e.reverses_id) throw new LedgerError('ჩანაწერი უკვე შებრუნებულია ან თავად შებრუნებაა', 409);
  const lock = await lockedUntil(db);
  const date = today();
  if (e.date <= lock || date <= lock) throw new LedgerError('პერიოდი დახურულია', 423);
  // Module records that would be left inconsistent must be undone in order.
  const run = await db.prepare('SELECT 1 FROM fin_payroll_runs WHERE entry_id = ? AND (paid_entry_id IS NOT NULL OR tax_entry_id IS NOT NULL)').bind(entryId).first();
  if (run) throw new LedgerError('ჯერ შეაბრუნეთ ხელფასის გაცემის და გადასახადის გადახდის ჩანაწერები, მერე დარიცხვა.', 409);
  const dep = await db.prepare(
    `SELECT p.amount_minor, (SELECT COALESCE(SUM(CASE kind WHEN 'deposit' THEN amount_minor WHEN 'deposit_return' THEN -amount_minor ELSE 0 END), 0)
       FROM fin_booking_payments x WHERE x.booking_id = p.booking_id) AS held
     FROM fin_booking_payments p WHERE p.entry_id = ? AND p.kind = 'deposit'`
  ).bind(entryId).first();
  if (dep && dep.held - dep.amount_minor < 0) throw new LedgerError('გირაო უკვე დაბრუნებულია: ჯერ შეაბრუნეთ დაბრუნების ჩანაწერი.', 409);
  // Undoing a deposit return would leave the deposit held on a cancelled booking, which no list shows.
  const HELD_CANCELLED = 'ეს ჯავშანი გაუქმებულია. ჯერ ჯავშანს შეუცვალეთ სტატუსი, მერე შეაბრუნეთ გირაოს დაბრუნება.';
  const onCancelled = "kind = 'deposit_return' AND EXISTS (SELECT 1 FROM fin_bookings b WHERE b.id = booking_id AND b.status = 'cancelled')";
  if (await db.prepare(`SELECT 1 FROM fin_booking_payments WHERE entry_id = ? AND ${onCancelled}`).bind(entryId).first()) throw new LedgerError(HELD_CANCELLED, 409);
  const lines = (await db.prepare('SELECT account_id, currency, amount_minor, rate_micro, debit_gel, credit_gel FROM fin_lines WHERE entry_id = ?').bind(entryId).all()).results;
  const rows = lines.map((l) => ({ ...l, debit_gel: l.credit_gel, credit_gel: l.debit_gel }));
  const id = crypto.randomUUID();
  const stmts = [
    db.prepare("INSERT INTO fin_entries (id, date, memo, document_id, status, reverses_id, created_by, created) VALUES (?,?,?,?,'posted',?,?,?)")
      .bind(id, date, String(memo || 'შებრუნება').slice(0, 500), e.document_id, entryId, user.id, Date.now()),
    ...insertStmts(db, id, rows),
    db.prepare("UPDATE fin_entries SET status = 'reversed' WHERE id = ? AND status = 'posted'").bind(entryId),
    audit(db, user.id, 'entry.reverse', 'entry', entryId, { status: 'posted' }, { status: 'reversed', reversal_id: id }),
    // A reversed document entry sends the document back to the inbox so it can be confirmed again.
    ...(e.document_id ? [db.prepare(
      "UPDATE fin_documents SET status = CASE WHEN extracted IS NOT NULL THEN 'extracted' ELSE 'skipped' END, entry_id = NULL WHERE id = ? AND entry_id = ?"
    ).bind(e.document_id, entryId)] : []),
    // Module records that point at this entry go back to "not posted" so they can be posted again.
    db.prepare('UPDATE fin_purchase_costs SET entry_id = NULL WHERE entry_id = ?').bind(entryId),
    db.prepare('DELETE FROM fin_sale_payments WHERE entry_id = ?').bind(entryId),
    // Cancelled in the meantime: the invalid kind fails the CHECK and nothing is reversed.
    db.prepare(`UPDATE fin_booking_payments SET kind = 'stale' WHERE entry_id = ? AND ${onCancelled}`).bind(entryId),
    db.prepare('DELETE FROM fin_booking_payments WHERE entry_id = ?').bind(entryId),
    db.prepare("UPDATE fin_sales SET status = 'reserved', delivered_on = NULL, revenue_entry_id = NULL WHERE revenue_entry_id = ?").bind(entryId),
    db.prepare("UPDATE fin_payroll_runs SET status = 'draft', entry_id = NULL WHERE entry_id = ?").bind(entryId),
    db.prepare('UPDATE fin_payroll_runs SET paid_entry_id = NULL WHERE paid_entry_id = ?').bind(entryId),
    db.prepare('UPDATE fin_payroll_runs SET tax_entry_id = NULL WHERE tax_entry_id = ?').bind(entryId),
    db.prepare("UPDATE fin_recurring SET last_period = (SELECT MAX(period) FROM fin_recurring_posts p WHERE p.recurring_id = fin_recurring.id AND p.entry_id NOT IN (?1, 'skipped')) WHERE id IN (SELECT recurring_id FROM fin_recurring_posts WHERE entry_id = ?1)").bind(entryId),
    db.prepare('DELETE FROM fin_recurring_posts WHERE entry_id = ?').bind(entryId),
    db.prepare("UPDATE fin_bank_lines SET status = 'new', entry_id = NULL, category_id = NULL WHERE entry_id = ?").bind(entryId),
  ];
  try {
    await db.batch(stmts);
  } catch (err) {
    if (/UNIQUE/i.test(String(err?.message))) throw new LedgerError('ჩანაწერი უკვე შებრუნებულია', 409);
    if (/CHECK constraint failed: kind/i.test(String(err?.message))) throw new LedgerError(HELD_CANCELLED, 409);
    throw err;
  }
  return { id };
}

export async function getBalances(db, { to } = {}) {
  const cond = to && isDate(to) ? 'AND e.date <= ?' : '';
  const stmt = db.prepare(
    `SELECT a.id AS account_id, a.code, a.name, a.type, a.active,
       COALESCE(SUM(l.debit_gel), 0) AS debit_gel, COALESCE(SUM(l.credit_gel), 0) AS credit_gel
     FROM fin_accounts a
     LEFT JOIN fin_lines l ON l.account_id = a.id
       AND l.entry_id IN (SELECT e.id FROM fin_entries e WHERE 1=1 ${cond})
     GROUP BY a.id ORDER BY a.code`
  );
  const { results } = await (cond ? stmt.bind(to) : stmt).all();
  return results.map((r) => ({ ...r, balance_gel: r.debit_gel - r.credit_gel }));
}

/* ---------- routes ---------- */
const getAccount = (db, id) => db.prepare('SELECT * FROM fin_accounts WHERE id = ?').bind(id).first();

async function listAccounts({ env }) {
  return json({ accounts: (await env.DB.prepare('SELECT * FROM fin_accounts ORDER BY code').all()).results });
}
async function createAccount({ req, env, user }) {
  const b = await readJson(req);
  const code = String(b?.code || '').trim().slice(0, 20), name = String(b?.name || '').trim().slice(0, 120);
  if (!code || !name || !TYPES.includes(b?.type)) return bad('კოდი, სახელი და ტიპი სავალდებულოა');
  if (await env.DB.prepare('SELECT 1 FROM fin_accounts WHERE code = ?').bind(code).first()) return bad('ეს კოდი უკვე არსებობს', 409);
  const currency = b.currency ? String(b.currency) : null;
  if (currency && !CURRENCIES.includes(currency)) return bad('არასწორი ვალუტა');
  const id = crypto.randomUUID();
  const acc = { id, code, name, type: b.type, active: 1, currency };
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_accounts (id, code, name, type, active, currency) VALUES (?,?,?,?,1,?)').bind(id, code, name, b.type, currency),
    audit(env.DB, user.id, 'account.create', 'account', id, null, acc),
  ]);
  return json({ account: acc });
}
async function updateAccount({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await getAccount(env.DB, params.id);
  if (!before) return bad('Not found', 404);
  const next = { ...before };
  if (b.code !== undefined) {
    next.code = String(b.code).trim().slice(0, 20);
    if (!next.code) return bad('კოდი სავალდებულოა');
    if (next.code !== before.code && (await env.DB.prepare('SELECT 1 FROM fin_accounts WHERE code = ?').bind(next.code).first())) return bad('ეს კოდი უკვე არსებობს', 409);
  }
  if (b.name !== undefined) { next.name = String(b.name).trim().slice(0, 120); if (!next.name) return bad('სახელი სავალდებულოა'); }
  if (b.type !== undefined) {
    if (!TYPES.includes(b.type)) return bad('არასწორი ტიპი');
    if (b.type !== before.type && (await env.DB.prepare('SELECT 1 FROM fin_lines WHERE account_id = ? LIMIT 1').bind(params.id).first())) return bad('ტიპის შეცვლა შეუძლებელია: ანგარიშზე ჩანაწერებია');
    next.type = b.type;
  }
  if (b.active !== undefined) next.active = b.active ? 1 : 0;
  if (b.currency !== undefined) {
    next.currency = b.currency ? String(b.currency) : null;
    if (next.currency && !CURRENCIES.includes(next.currency)) return bad('არასწორი ვალუტა');
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE fin_accounts SET code=?, name=?, type=?, active=?, currency=? WHERE id=?').bind(next.code, next.name, next.type, next.active, next.currency ?? null, params.id),
    audit(env.DB, user.id, 'account.update', 'account', params.id, before, next),
  ]);
  return json({ account: next });
}

async function listEntries({ req, env }) {
  const u = new URL(req.url).searchParams;
  const where = [], args = [];
  if (isDate(u.get('from'))) { where.push('e.date >= ?'); args.push(u.get('from')); }
  if (isDate(u.get('to'))) { where.push('e.date <= ?'); args.push(u.get('to')); }
  if (u.get('account_id')) { where.push('e.id IN (SELECT entry_id FROM fin_lines WHERE account_id = ?)'); args.push(u.get('account_id')); }
  const text = (u.get('q') || '').trim().slice(0, 100);
  if (text) { where.push(contains('e.memo')); args.push(text); }
  const limit = Math.min(Math.max(parseInt(u.get('limit')) || 100, 1), 500);
  const offset = Math.max(parseInt(u.get('offset')) || 0, 0);
  const q = `SELECT e.*, us.name AS created_by_name FROM fin_entries e LEFT JOIN fin_users us ON us.id = e.created_by
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.date DESC, e.created DESC LIMIT ? OFFSET ?`;
  const entries = (await env.DB.prepare(q).bind(...args, limit, offset).all()).results;
  if (entries.length) {
    const ids = entries.map((e) => e.id);
    const lines = (await env.DB.prepare(
      `SELECT l.*, a.code, a.name AS account_name FROM fin_lines l JOIN fin_accounts a ON a.id = l.account_id
       WHERE l.entry_id IN (SELECT value FROM json_each(?)) ORDER BY l.id`
    ).bind(JSON.stringify(ids)).all()).results;
    for (const e of entries) e.lines = lines.filter((l) => l.entry_id === e.id);
  }
  return json({ entries });
}
async function createEntry({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  if (b.document_id) return bad('დოკუმენტზე მიბმა მხოლოდ დადასტურებით', 400);
  return json(await postEntry(env, user, b));
}
async function reverseRoute({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  return json(await reverseEntry(env, user, params.id, b.memo));
}
async function balancesRoute({ req, env }) {
  const to = new URL(req.url).searchParams.get('to');
  return json({ balances: await getBalances(env.DB, { to }), locked_until: await lockedUntil(env.DB) });
}
async function setLock({ req, env, user }) {
  const b = await readJson(req);
  if (!isDate(b?.date)) return bad('არასწორი თარიღი');
  const before = await lockedUntil(env.DB);
  await env.DB.batch([
    env.DB.prepare("UPDATE fin_settings SET value = ? WHERE key = 'locked_until'").bind(b.date),
    audit(env.DB, user.id, 'settings.lock', 'settings', 'locked_until', { value: before }, { value: b.date }),
  ]);
  return json({ locked_until: b.date });
}

const OA = ['owner', 'accountant'];
export const routes = [
  { method: 'GET', path: '/accounts', roles: OA, handler: listAccounts },
  { method: 'POST', path: '/accounts', roles: OA, handler: createAccount },
  { method: 'PUT', path: '/accounts/:id', roles: OA, handler: updateAccount },
  { method: 'GET', path: '/entries', roles: OA, handler: listEntries },
  { method: 'POST', path: '/entries', roles: OA, handler: createEntry },
  { method: 'POST', path: '/entries/:id/reverse', roles: OA, handler: reverseRoute },
  { method: 'GET', path: '/balances', roles: OA, handler: balancesRoute },
  { method: 'PUT', path: '/settings/locked_until', roles: ['owner'], handler: setLock },
];
