import { json, bad, readJson } from './http.js';
import { parseAmount, CURRENCIES } from './money.js';
import { isDate } from './rates.js';
import { postEntry, LedgerError } from './ledger.js';
import { audit } from './audit.js';

const OA = ['owner', 'accountant'];
const MONEY = (a) => a && a.type === 'asset' && a.code >= '1100' && a.code < '1300';
async function sha(s) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// "-1 234,50" → -123450; the sign carries direction (minus = money out).
export function signedAmount(v) {
  const s = String(v ?? '').trim().replace(/[\s ]/g, '');
  const neg = /^[-−(]/.test(s) || /\)$/.test(s);
  const abs = parseAmount(s.replace(/^[-−+(]|\)$/g, ''));
  return abs ? (neg ? -abs : abs) : null;
}

// Rows come already mapped by the browser: { date: 'YYYY-MM-DD', amount: signed, description }.
async function importLines({ req, env, user }) {
  const b = await readJson(req);
  if (!b || !Array.isArray(b.rows)) return bad('Invalid request');
  if (b.rows.length > 2000) return bad('მაქსიმუმ 2000 სტრიქონი ერთ ჯერზე');
  const db = env.DB;
  const acc = await db.prepare('SELECT * FROM fin_accounts WHERE id = ? AND active = 1').bind(String(b.account_id || '')).first();
  if (!MONEY(acc)) return bad('აირჩიეთ საბანკო ანგარიში');
  const currency = b.currency || 'GEL';
  if (!CURRENCIES.includes(currency)) return bad('არასწორი ვალუტა');
  if (acc.currency && acc.currency !== currency) return bad(`ანგარიში ${acc.code} არის ${acc.currency}-ში, ამონაწერი კი ${currency}-ში`);
  const seen = new Map(), stmts = [], errors = [];
  let valid = 0;
  for (const [i, r] of b.rows.entries()) {
    const amount = signedAmount(r?.amount);
    const description = String(r?.description ?? '').trim().slice(0, 300);
    if (!isDate(r?.date) || !amount) { errors.push(i + 1); continue; }
    // Two identical lines on one day are both real: the occurrence number keeps them apart and makes re-imports idempotent.
    const key = `${acc.id}|${r.date}|${amount}|${description}`;
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    const hash = await sha(`${key}|${n}`);
    stmts.push(db.prepare("INSERT OR IGNORE INTO fin_bank_lines (id, account_id, date, currency, amount_minor, description, hash, status, imported_by, created) VALUES (?,?,?,?,?,?,?,'new',?,?)")
      .bind(crypto.randomUUID(), acc.id, r.date, currency, amount, description, hash, user.id, Date.now()));
    valid++;
  }
  let added = 0;
  for (let i = 0; i < stmts.length; i += 100) {
    const res = await db.batch(stmts.slice(i, i + 100));
    added += res.reduce((t, x) => t + (x.meta?.changes || 0), 0);
  }
  await audit(db, user.id, 'bank.import', 'account', acc.id, null, { rows: b.rows.length, added, skipped: valid - added, errors: errors.length }).run();
  return json({ added, duplicates: valid - added, errors });
}

async function list({ req, env }) {
  const status = new URL(req.url).searchParams.get('status') || 'new';
  if (!['new', 'posted', 'ignored'].includes(status)) return bad('არასწორი სტატუსი');
  const db = env.DB;
  const { n: total } = await db.prepare('SELECT COUNT(*) AS n FROM fin_bank_lines WHERE status = ?').bind(status).first();
  const { results } = await db.prepare(
    `SELECT l.*, a.code AS acc_code, a.name AS acc_name FROM fin_bank_lines l JOIN fin_accounts a ON a.id = l.account_id
     WHERE l.status = ? ORDER BY l.date ${status === 'new' ? 'ASC' : 'DESC'} LIMIT 300`
  ).bind(status).all();
  // Suggest the category used last time for a line with the same description start and the same direction (money in or out).
  const past = (await db.prepare("SELECT (amount_minor < 0) || substr(description, 1, 24) AS k, category_id, MAX(date) FROM fin_bank_lines WHERE status = 'posted' AND category_id IS NOT NULL GROUP BY k").all()).results;
  const memory = new Map(past.map((p) => [p.k, p.category_id]));
  return json({ total, lines: results.map((l) => ({ ...l, suggest: memory.get((l.amount_minor < 0 ? '1' : '0') + l.description.slice(0, 24)) || null })) });
}

async function postLine({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  const db = env.DB;
  const l = await db.prepare('SELECT * FROM fin_bank_lines WHERE id = ?').bind(params.id).first();
  if (!l) return bad('Not found', 404);
  if (l.status !== 'new') return bad('უკვე დამუშავებულია', 409);
  const cat = String(b.category_id || '');
  if (!cat || cat === l.account_id) return bad('აირჩიეთ კატეგორია');
  const abs = Math.abs(l.amount_minor);
  const line = (account_id, side) => ({ account_id, side, amount: abs / 100, currency: l.currency, ...(b.rate ? { rate: b.rate } : {}) });
  const lines = l.amount_minor > 0 ? [line(l.account_id, 'debit'), line(cat, 'credit')] : [line(cat, 'debit'), line(l.account_id, 'credit')];
  const memo = String(b.memo || l.description || 'საბანკო ოპერაცია').slice(0, 500);
  try {
    await postEntry(env, user, { date: l.date, memo, lines }, fetch, (entryId) => [
      db.prepare("UPDATE fin_bank_lines SET status = 'posted', category_id = ?, entry_id = CASE WHEN entry_id IS NULL AND status = 'new' THEN ? ELSE 'stale' END WHERE id = ?").bind(cat, entryId, l.id),
    ]);
  } catch (e) {
    if (/CHECK constraint/i.test(String(e?.message))) throw new LedgerError('უკვე დამუშავებულია', 409);
    throw e;
  }
  return json({ ok: true });
}
async function setStatus({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  const to = b.status === 'new' ? 'new' : 'ignored';
  const from = to === 'new' ? 'ignored' : 'new';
  const r = await env.DB.prepare('UPDATE fin_bank_lines SET status = ? WHERE id = ? AND status = ?').bind(to, params.id, from).run();
  if (!r.meta.changes) return bad('სტატუსის შეცვლა ვერ მოხერხდა', 409);
  await audit(env.DB, user.id, 'bank.' + to, 'bank_line', params.id, { status: from }, { status: to }).run();
  return json({ ok: true });
}

export const routes = [
  { method: 'POST', path: '/bank/import', roles: OA, handler: importLines },
  { method: 'GET', path: '/bank', roles: OA, handler: list },
  { method: 'POST', path: '/bank/:id/post', roles: OA, handler: postLine },
  { method: 'POST', path: '/bank/:id/status', roles: OA, handler: setStatus },
];
