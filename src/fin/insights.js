// Read-only views over the ledger and the modules: one account in detail, months side by side, the next 30 days, look-alike entries.
import { json, bad } from './http.js';
import { parseAmount, formatMinor } from './money.js';
import { isDate } from './rates.js';
import { csv, range, monthsBack, MONEY } from './reports.js';
import { openPeriods, closedByCost, oldestPeriod } from './recurring.js';
import { SALE_PAID } from './paid.js';
import { WAITING_SQL } from './documents.js';
import { loadMany, landed, vatFromSetting } from './purchases.js';

const OA = ['owner', 'accountant'];
const tbsToday = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plusDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);

/* ---------- one account: opening balance, every movement with the running balance, closing balance ---------- */
const PAGE = 500;
async function accountMoves(req, env, code, limit) {
  const r = range(req);
  if (!r) return { error: bad('მიუთითეთ სწორი პერიოდი (from ≤ to)') };
  const account = await env.DB.prepare('SELECT id, code, name, type FROM fin_accounts WHERE code = ?').bind(code).first();
  if (!account) return { error: bad('Not found', 404) };
  // Assets and expenses grow with debit, the others with credit.
  const sign = ['asset', 'expense'].includes(account.type) ? 1 : -1;
  const [tot, moves] = await env.DB.batch([
    env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN e.date < ?2 THEN l.debit_gel - l.credit_gel END), 0) AS opening,
         COALESCE(SUM(CASE WHEN e.date >= ?2 THEN l.debit_gel END), 0) AS debit,
         COALESCE(SUM(CASE WHEN e.date >= ?2 THEN l.credit_gel END), 0) AS credit, COUNT(CASE WHEN e.date >= ?2 THEN 1 END) AS n
       FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id WHERE l.account_id = ?1 AND e.date <= ?3`
    ).bind(account.id, r.from, r.to),
    env.DB.prepare(
      `SELECT * FROM (SELECT e.date, e.id AS entry_id, e.memo, e.status, e.reverses_id, e.document_id, l.currency, l.amount_minor, l.debit_gel, l.credit_gel,
         SUM(l.debit_gel - l.credit_gel) OVER (ORDER BY e.date, e.created, l.id) AS running,
         (SELECT group_concat(DISTINCT a.code || ' ' || a.name) FROM fin_lines o JOIN fin_accounts a ON a.id = o.account_id WHERE o.entry_id = e.id AND o.account_id <> l.account_id) AS other,
         e.created, l.id AS line_id
       FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id WHERE l.account_id = ?1 AND e.date >= ?2 AND e.date <= ?3)
       ORDER BY date DESC, created DESC, line_id DESC LIMIT ?4`
    ).bind(account.id, r.from, r.to, limit),
  ]);
  const t = tot.results[0];
  return {
    ...r, account, total: t.n, opening: sign * t.opening, debit: t.debit, credit: t.credit, closing: sign * (t.opening + t.debit - t.credit),
    moves: moves.results.map(({ created, line_id, running, ...m }) => ({ ...m, balance: sign * (t.opening + running) })),
  };
}
async function accountCard({ req, env, params }) {
  const d = await accountMoves(req, env, params.code, PAGE);
  return d.error || json(d);
}
async function accountCsv({ req, env, params }) {
  const d = await accountMoves(req, env, params.code, 20000);
  if (d.error) return d.error;
  return csv(`account-${d.account.code}_${d.from}_${d.to}.csv`,
    ['თარიღი', 'აღწერა', 'მეორე ანგარიში', 'ვალუტა', 'თანხა ვალუტაში', 'დებეტი ₾', 'კრედიტი ₾', 'ნაშთი ₾'],
    [[d.from, 'საწყისი ნაშთი', '', '', '', '', '', formatMinor(d.opening)],
      ...d.moves.reverse().map((m) => [m.date, m.memo, m.other, m.currency, formatMinor(m.amount_minor), formatMinor(m.debit_gel), formatMinor(m.credit_gel), formatMinor(m.balance)]),
      [d.to, 'საბოლოო ნაშთი', '', '', '', formatMinor(d.debit), formatMinor(d.credit), formatMinor(d.closing)]]);
}

/* ---------- income and expense accounts month by month ---------- */
async function trendData(req, env) {
  const n = Math.min(Math.max(parseInt(new URL(req.url).searchParams.get('months') || '6', 10) || 6, 2), 12);
  const months = monthsBack(tbsToday().slice(0, 7), n);
  const { results } = await env.DB.prepare(
    `SELECT a.code, a.name, a.type, substr(e.date, 1, 7) AS month, SUM(l.credit_gel - l.debit_gel) AS v
     FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id JOIN fin_accounts a ON a.id = l.account_id
     WHERE a.type IN ('income','expense') AND e.date >= ? AND e.date <= ? GROUP BY a.id, month ORDER BY a.code`
  ).bind(months[0] + '-01', months[n - 1] + '-31').all();
  const rows = new Map();
  for (const x of results) {
    if (!rows.has(x.code)) rows.set(x.code, { code: x.code, name: x.name, type: x.type, values: months.map(() => 0) });
    rows.get(x.code).values[months.indexOf(x.month)] = x.type === 'income' ? x.v : -x.v;
  }
  const all = [...rows.values()].map((r) => ({ ...r, total: r.values.reduce((a, b) => a + b, 0) })).filter((r) => r.values.some(Boolean));
  const sum = (list) => months.map((_, i) => list.reduce((t, r) => t + r.values[i], 0));
  const income = all.filter((r) => r.type === 'income'), expense = all.filter((r) => r.type === 'expense');
  const income_total = sum(income), expense_total = sum(expense);
  return { months, income, expense, income_total, expense_total, profit: months.map((_, i) => income_total[i] - expense_total[i]) };
}
async function trend({ req, env }) { return json(await trendData(req, env)); }
async function trendCsv({ req, env }) {
  const d = await trendData(req, env);
  const row = (code, name, v) => [code, name, ...v.map(formatMinor), formatMinor(v.reduce((a, b) => a + b, 0))];
  return csv(`months_${d.months[0]}_${d.months.at(-1)}.csv`, ['კოდი', 'ანგარიში', ...d.months, 'სულ ₾'], [
    ...d.income.map((r) => row(r.code, r.name, r.values)), row('', 'შემოსავალი სულ', d.income_total),
    ...d.expense.map((r) => row(r.code, r.name, r.values)), row('', 'ხარჯი სულ', d.expense_total), row('', 'მოგება (ზარალი)', d.profit)]);
}

/* ---------- the next 30 days: what is already known to come in and go out ---------- */
// Nothing is guessed: only open sales, rentals, monthly costs, payroll, orders and debts that are in the app. Lari and other currencies are never added together.
const DAYS = 30;
async function forecast({ env }) {
  const db = env.DB, day = tbsToday(), until = plusDays(day, DAYS), month = day.slice(0, 7);
  const [money, sales, bookings, recurring, posts, payroll, orders, debt] = await db.batch([
    db.prepare(`SELECT COALESCE(SUM(l.debit_gel - l.credit_gel), 0) AS v FROM fin_lines l JOIN fin_accounts a ON a.id = l.account_id WHERE ${MONEY}`),
    db.prepare(
      `SELECT * FROM (SELECT s.id, s.number, s.title, s.status, s.currency, s.price_minor - ${SALE_PAID} AS amount
       FROM fin_sales s WHERE s.status IN ('reserved','delivered')) WHERE amount > 0 ORDER BY amount DESC`),
    db.prepare(
      `SELECT b.id, b.status, b.start_date, b.end_date, u.name AS unit, COALESCE(c.name, b.customer_name) AS customer,
         b.price_minor - COALESCE((SELECT SUM(amount_minor) FROM fin_booking_payments p WHERE p.booking_id = b.id AND p.kind = 'rent'), 0) AS rent,
         COALESCE((SELECT SUM(CASE kind WHEN 'deposit' THEN amount_minor WHEN 'deposit_return' THEN -amount_minor ELSE 0 END) FROM fin_booking_payments p WHERE p.booking_id = b.id), 0) AS held
       FROM fin_bookings b JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id
       WHERE b.status IN ('booked','active','returned') AND b.start_date <= ? ORDER BY b.start_date`).bind(until),
    db.prepare('SELECT id, name, amount_minor, day, created FROM fin_recurring WHERE active = 1'),
    db.prepare('SELECT recurring_id, period FROM fin_recurring_posts WHERE period >= ?').bind(oldestPeriod(month)),
    db.prepare(
      `SELECT r.id, r.period, r.paid_entry_id IS NULL AS net_open, r.tax_entry_id IS NULL AS tax_open, SUM(l.net_minor) AS net, SUM(l.income_tax + l.pension_ee + l.pension_er) AS taxes
       FROM fin_payroll_runs r JOIN fin_payroll_lines l ON l.run_id = r.id WHERE r.status = 'posted' AND (r.paid_entry_id IS NULL OR r.tax_entry_id IS NULL) GROUP BY r.id ORDER BY r.period`),
    db.prepare("SELECT id FROM fin_purchases WHERE status IN ('ordered','shipped','received') ORDER BY date DESC LIMIT 200"),
    db.prepare("SELECT COALESCE(SUM(credit_gel - debit_gel), 0) AS v FROM fin_lines WHERE account_id = 'acc-3110'"),
  ]);
  const ins = [], outs = [];
  // `when` stays empty where the app does not know the date.
  const add = (list, kind, text, amount, o = {}) => { if (amount > 0) list.push({ kind, text, amount, currency: 'GEL', when: null, href: null, ...o }); };
  for (const s of sales.results) add(ins, 'sale', `${s.number} ${s.title}`, s.amount, { currency: s.currency, href: '#/sale/' + s.id });
  for (const b of bookings.results) {
    const o = { href: '#/booking/' + b.id }, who = `${b.unit} — ${b.customer}`;
    add(ins, 'rent', who, b.rent, { ...o, when: b.status === 'booked' ? b.start_date : b.end_date });
    if (b.status === 'returned' || b.end_date <= until) add(outs, 'deposit', who, b.held, { ...o, when: b.end_date });
  }
  const closed = closedByCost(posts.results), next = until.slice(0, 7);
  for (const r of recurring.results) {
    const done = closed.get(r.id) || new Set(), dd = String(r.day).padStart(2, '0');
    const periods = openPeriods(r, done, month);
    // 30 days can touch two later months (31 January → 2 March).
    for (const p of new Set([plusDays(month + '-01', 31).slice(0, 7), next])) if (p > month && !done.has(p)) periods.push(p);
    for (const p of periods) if (`${p}-${dd}` <= until) add(outs, 'recurring', r.name, r.amount_minor, { when: `${p}-${dd}`, href: '#/recurring' });
  }
  for (const r of payroll.results) {
    if (r.net_open) add(outs, 'payroll', `${r.period} · ხელზე გასაცემი`, r.net, { href: '#/run/' + r.id });
    if (r.tax_open) add(outs, 'payroll', `${r.period} · საშემოსავლო და საპენსიო`, r.taxes, { href: '#/run/' + r.id });
  }
  const vatFrom = await vatFromSetting(db);
  for (const r of await loadMany(db, orders.results.map((x) => x.id))) {
    add(outs, 'purchase', `${r.p.number}${r.p.supplier_name ? ' · ' + r.p.supplier_name : ''}`, landed(r.p, r.items, r.costs, vatFrom).supplier_balance_minor, { currency: r.p.currency, href: '#/purchase/' + r.p.id });
  }
  add(outs, 'debt', 'ხარჯები, რომლებიც ჯერ არ გადაგიხდიათ (3110)', debt.results[0].v, { href: '#/account/3110' });
  const order = (a, b) => (a.when || '9').localeCompare(b.when || '9');
  ins.sort(order); outs.sort(order);
  const total = (list) => list.reduce((o, x) => ({ ...o, [x.currency]: (o[x.currency] || 0) + x.amount }), {});
  const inT = total(ins), outT = total(outs), now = money.results[0].v;
  return json({ today: day, until, now, ins, outs, in_total: inT, out_total: outT, worst: now - (outT.GEL || 0), best: now + (inT.GEL || 0) - (outT.GEL || 0) });
}

/* ---------- is the month ready to be closed ---------- */
async function monthCheck({ req, env }) {
  const day = tbsToday(), month = new URL(req.url).searchParams.get('month') || '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > day.slice(0, 7)) return bad('არასწორი თვე');
  const [y, m] = month.split('-').map(Number), end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const endMs = Date.parse(end) + 864e5 - 4 * 3600e3; // midnight in Tbilisi
  const [docs, bank, recurring, posts, staff, run, negative, costs, lock, noCost] = await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM fin_documents WHERE status IN ${WAITING_SQL} AND created < ?`).bind(endMs),
    env.DB.prepare("SELECT COUNT(*) AS n FROM fin_bank_lines WHERE status = 'new' AND date <= ?").bind(end),
    env.DB.prepare('SELECT id, name, created FROM fin_recurring WHERE active = 1'),
    env.DB.prepare('SELECT recurring_id, period FROM fin_recurring_posts WHERE period >= ?').bind(oldestPeriod(month)),
    env.DB.prepare('SELECT COUNT(*) AS n FROM fin_employees WHERE active = 1 AND (start_date IS NULL OR start_date <= ?)').bind(end),
    env.DB.prepare('SELECT id, status, paid_entry_id IS NOT NULL AS paid, tax_entry_id IS NOT NULL AS taxes FROM fin_payroll_runs WHERE period = ?').bind(month),
    env.DB.prepare(`SELECT a.code, a.name, SUM(l.debit_gel - l.credit_gel) AS balance FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id JOIN fin_accounts a ON a.id = l.account_id
      WHERE ${MONEY} AND e.date <= ? GROUP BY a.id HAVING balance < 0 ORDER BY a.code`).bind(end),
    env.DB.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT purchase_id) AS p, MIN(purchase_id) AS id FROM fin_purchase_costs WHERE entry_id IS NULL AND date <= ?').bind(end),
    env.DB.prepare("SELECT value FROM fin_settings WHERE key = 'locked_until'"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM fin_sales WHERE status = 'delivered' AND cost_gel = 0 AND delivered_on BETWEEN ? AND ?").bind(month + '-01', end),
  ]);
  const closed = closedByCost(posts.results);
  const open = recurring.results.filter((r) => openPeriods(r, closed.get(r.id) || new Set(), month).includes(month) && new Date(r.created + 4 * 3600e3).toISOString().slice(0, 7) <= month);
  return json({
    month, end, ended: end < day, locked: (lock.results[0]?.value || '') >= end, locked_until: lock.results[0]?.value || '',
    documents: docs.results[0].n, bank: bank.results[0].n, recurring: open.map((r) => r.name), employees: staff.results[0].n, payroll: run.results[0] || null,
    no_cost: noCost.results[0].n, negative: negative.results, costs: { n: costs.results[0].n, purchase: costs.results[0].p === 1 ? costs.results[0].id : null },
  });
}

/* ---------- an entry that looks the same: same two accounts, same amount, at most 3 days apart ---------- */
async function similar({ req, env }) {
  const u = new URL(req.url).searchParams;
  const amount = parseAmount(u.get('amount') || ''), date = u.get('date');
  if (!amount || !isDate(date) || !u.get('debit') || !u.get('credit')) return json({ entries: [] }); // saving it gives the exact reason
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT e.id, e.date, e.memo FROM fin_entries e JOIN fin_lines d ON d.entry_id = e.id JOIN fin_lines c ON c.entry_id = e.id
     WHERE e.status = 'posted' AND e.reverses_id IS NULL AND e.date BETWEEN ?1 AND ?2
       AND d.account_id = ?3 AND d.debit_gel > 0 AND d.amount_minor = ?5 AND d.currency = ?6
       AND c.account_id = ?4 AND c.credit_gel > 0 AND c.amount_minor = ?5 AND c.currency = ?6 ORDER BY e.date DESC LIMIT 3`
  ).bind(plusDays(date, -3), plusDays(date, 3), u.get('debit'), u.get('credit'), amount, u.get('currency') || 'GEL').all();
  return json({ entries: results });
}

export const routes = [
  { method: 'GET', path: '/reports/account/:code', roles: OA, handler: accountCard },
  { method: 'GET', path: '/export/account/:code', roles: OA, handler: accountCsv },
  { method: 'GET', path: '/reports/trend', roles: OA, handler: trend },
  { method: 'GET', path: '/export/trend.csv', roles: OA, handler: trendCsv },
  { method: 'GET', path: '/reports/forecast', roles: OA, handler: forecast },
  { method: 'GET', path: '/reports/month-check', roles: OA, handler: monthCheck },
  { method: 'GET', path: '/entries/similar', roles: OA, handler: similar },
];
