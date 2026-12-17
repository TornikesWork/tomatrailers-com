import { json, bad } from './http.js';
import { formatMinor } from './money.js';
import { isDate } from './rates.js';
import { stock, stockGroups } from './production.js';
import { SALE_PAID, PAYMENT_WORTH } from './paid.js';
import { WAITING } from './documents.js';
import { openPeriods, closedByCost, oldestPeriod } from './recurring.js';

const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
// Tbilisi is UTC+4 all year.
const thisMonth = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 7);
export function monthsBack(month, n) {
  let [y, m] = month.split('-').map(Number);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, '0')}`);
    if (--m === 0) { m = 12; y--; }
  }
  return out;
}

// Cash, bank and card accounts: assets coded 1100–1299.
export const MONEY = "a.type = 'asset' AND a.code >= '1100' AND a.code < '1300'";

async function summary({ req, env }) {
  const u = new URL(req.url).searchParams;
  const month = u.get('month') || thisMonth();
  if (!isMonth(month)) return bad('არასწორი თვე');
  const n = Math.min(Math.max(parseInt(u.get('months') || '6', 10) || 6, 1), 24);
  const list = monthsBack(month, n);
  const db = env.DB;
  const [money, pl, cats, inbox] = await db.batch([
    db.prepare(
      `SELECT a.code, a.name, a.active, COALESCE(SUM(l.debit_gel - l.credit_gel), 0) AS balance_gel
       FROM fin_accounts a LEFT JOIN fin_lines l ON l.account_id = a.id
       WHERE ${MONEY} GROUP BY a.id ORDER BY a.code`
    ),
    db.prepare(
      `SELECT substr(e.date, 1, 7) AS month,
         SUM(CASE WHEN a.type = 'income' THEN l.credit_gel - l.debit_gel ELSE 0 END) AS income_gel,
         SUM(CASE WHEN a.type = 'expense' THEN l.debit_gel - l.credit_gel ELSE 0 END) AS expense_gel
       FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id JOIN fin_accounts a ON a.id = l.account_id
       WHERE e.date >= ? AND e.date <= ? GROUP BY month`
    ).bind(list[0] + '-01', month + '-31'),
    db.prepare(
      `SELECT a.code, a.name, SUM(l.debit_gel - l.credit_gel) AS amount_gel
       FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id JOIN fin_accounts a ON a.id = l.account_id
       WHERE a.type = 'expense' AND substr(e.date, 1, 7) = ? GROUP BY a.id HAVING amount_gel != 0 ORDER BY amount_gel DESC`
    ).bind(month),
    db.prepare('SELECT status, COUNT(*) AS n FROM fin_documents GROUP BY status'),
  ]);
  const byMonth = Object.fromEntries(pl.results.map((r) => [r.month, r]));
  const counts = Object.fromEntries(inbox.results.map((r) => [r.status, r.n]));
  return json({
    month,
    money: money.results.filter((r) => r.active || r.balance_gel).map(({ code, name, balance_gel }) => ({ code, name, balance_gel })),
    months: list.map((m) => ({ month: m, income_gel: byMonth[m]?.income_gel || 0, expense_gel: byMonth[m]?.expense_gel || 0 })),
    categories: cats.results,
    inbox: { new: counts.new || 0, extracted: counts.extracted || 0, failed: counts.failed || 0, waiting: WAITING.reduce((t, s) => t + (counts[s] || 0), 0) },
  });
}


// What needs attention today: money owed by customers, rentals going out or due back, payroll and goods on the way.
const todayTbs = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
async function todo({ env }) {
  const db = env.DB;
  const day = todayTbs();
  const soon = new Date(Date.parse(day) + 3 * 864e5).toISOString().slice(0, 10);
  const [owed, pickups, returns, payroll, transit, recurring, bank, wo, owedTotals, unsettled, recPosts, reminders, offers] = await db.batch([
    db.prepare(
      `SELECT s.id, s.number, s.title, s.currency, s.status, s.price_minor - COALESCE(SUM(${PAYMENT_WORTH}), 0) AS balance_minor
       FROM fin_sales s LEFT JOIN fin_sale_payments p ON p.sale_id = s.id
       WHERE s.status IN ('reserved','delivered') GROUP BY s.id HAVING balance_minor > 0 ORDER BY s.status DESC, s.date LIMIT 20`
    ),
    db.prepare(
      `SELECT b.id, b.start_date, COALESCE(c.name, b.customer_name) AS customer_name, u.name AS unit FROM fin_bookings b
       JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id
       WHERE b.status = 'booked' AND b.start_date <= ? ORDER BY b.start_date LIMIT 20`
    ).bind(soon),
    db.prepare(
      `SELECT b.id, b.end_date, COALESCE(c.name, b.customer_name) AS customer_name, u.name AS unit FROM fin_bookings b
       JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id
       WHERE b.status = 'active' AND b.end_date <= ? ORDER BY b.end_date LIMIT 20`
    ).bind(soon),
    db.prepare(
      `SELECT r.id, r.period, r.paid_entry_id IS NOT NULL AS paid, r.tax_entry_id IS NOT NULL AS taxes_paid
       FROM fin_payroll_runs r WHERE r.status = 'posted' AND (r.paid_entry_id IS NULL OR r.tax_entry_id IS NULL) ORDER BY r.period`
    ),
    db.prepare("SELECT id, number, date FROM fin_purchases WHERE status IN ('ordered','shipped') ORDER BY date LIMIT 20"),
    db.prepare('SELECT id, name, amount_minor, day, created FROM fin_recurring WHERE active = 1 ORDER BY day'),
    db.prepare("SELECT COUNT(*) AS n FROM fin_bank_lines WHERE status = 'new'"),
    db.prepare("SELECT SUM(status = 'open') AS open, SUM(status = 'done' AND sale_id IS NULL) AS unsold FROM fin_work_orders"),
    // Every unpaid sale, not only the 20 listed above; currencies are never added together.
    db.prepare(
      `SELECT currency, SUM(balance) AS balance_minor, COUNT(*) AS n FROM (
         SELECT s.currency, s.price_minor - COALESCE(SUM(${PAYMENT_WORTH}), 0) AS balance
         FROM fin_sales s LEFT JOIN fin_sale_payments p ON p.sale_id = s.id
         WHERE s.status IN ('reserved','delivered') GROUP BY s.id)
       WHERE balance > 0 GROUP BY currency ORDER BY currency = 'GEL' DESC, currency`
    ),
    // Returned rentals where rent is still unpaid or the deposit was not given back.
    db.prepare(
      `SELECT * FROM (SELECT b.id, b.end_date, u.name AS unit, COALESCE(c.name, b.customer_name) AS customer_name,
         b.price_minor - COALESCE((SELECT SUM(amount_minor) FROM fin_booking_payments p WHERE p.booking_id = b.id AND p.kind = 'rent'), 0) AS rent_due,
         COALESCE((SELECT SUM(CASE kind WHEN 'deposit' THEN amount_minor WHEN 'deposit_return' THEN -amount_minor ELSE 0 END) FROM fin_booking_payments p WHERE p.booking_id = b.id), 0) AS deposit_held
       FROM fin_bookings b JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id WHERE b.status = 'returned')
       WHERE rent_due > 0 OR deposit_held > 0 ORDER BY end_date LIMIT 20`
    ),
    db.prepare('SELECT recurring_id, period FROM fin_recurring_posts WHERE period >= ?').bind(oldestPeriod(day.slice(0, 7))),
    db.prepare('SELECT id, title, due_date FROM fin_reminders WHERE done_at IS NULL AND due_date <= ? ORDER BY due_date, created LIMIT 20').bind(new Date(Date.parse(day) + 7 * 864e5).toISOString().slice(0, 10)),
    // Offers that are a week old or more and still neither sold nor cancelled.
    db.prepare(`SELECT s.id, s.number, s.title, c.name AS customer_name, CAST(julianday(?1) - julianday(s.date) AS INTEGER) AS days FROM fin_sales s LEFT JOIN fin_parties c ON c.id = s.customer_id
      WHERE s.status = 'quote' AND s.date <= date(?1, '-7 days') ORDER BY s.date LIMIT 10`).bind(day),
  ]);
  const closed = closedByCost(recPosts.results), month = day.slice(0, 7);
  const recurringDue = recurring.results.flatMap(({ created, ...r }) => openPeriods({ created }, closed.get(r.id) || new Set(), month)
    .filter((p) => p < month || `${p}-${String(r.day).padStart(2, '0')}` <= soon).map((period) => ({ ...r, period, late: period < month })))
    .sort((a, b) => a.period.localeCompare(b.period) || a.day - b.day);
  const st = await stock(db);
  const stock_value_gel = st.reduce((t, i) => t + Math.round(Math.max(0, i.left) * i.unit_cost_gel), 0);
  const low_stock = (await stockGroups(db, st)).filter((g) => g.low);
  return json({ today: day, reminders: reminders.results, offers: offers.results, low_stock, owed: owed.results, owed_totals: owedTotals.results, pickups: pickups.results, returns: returns.results, unsettled: unsettled.results, payroll: payroll.results, transit: transit.results, recurring: recurringDue, bank_new: bank.results[0].n, production: { open: wo.results[0].open || 0, unsold: wo.results[0].unsold || 0, stock_value_gel } });
}

/* ---------- CSV ---------- */
function cell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // keep Excel from running formulas
  return /[",\r\n']/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export const csv = (name, header, rows) =>
  new Response('﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
    },
  });

// The accountant reads these files, so headers and codes are in Georgian.
const ENTRY_KA = { posted: 'გატარებული', reversed: 'შებრუნებული' };
const TYPE_KA = { asset: 'აქტივი', liability: 'ვალდებულება', equity: 'კაპიტალი', income: 'შემოსავალი', expense: 'ხარჯი' };
const SALE_KA = { quote: 'შეთავაზება', reserved: 'დაჯავშნილი', delivered: 'მიწოდებული', cancelled: 'გაუქმებული' };

export function range(req) {
  const u = new URL(req.url).searchParams;
  const from = u.get('from'), to = u.get('to');
  if (!isDate(from) || !isDate(to) || from > to) return null;
  return { from, to };
}
const rate = (micro) => (micro / 1e6).toFixed(6);

async function journal({ req, env }) {
  const r = range(req);
  if (!r) return bad('მიუთითეთ სწორი პერიოდი (from ≤ to)');
  const { results } = await env.DB.prepare(
    `SELECT e.date, e.id, e.memo, e.status, a.code, a.name, l.currency, l.amount_minor, l.rate_micro, l.debit_gel, l.credit_gel
     FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id JOIN fin_accounts a ON a.id = l.account_id
     WHERE e.date >= ? AND e.date <= ? ORDER BY e.date, e.created, l.id`
  ).bind(r.from, r.to).all();
  return csv(`journal_${r.from}_${r.to}.csv`,
    ['თარიღი', 'ჩანაწერის ID', 'აღწერა', 'სტატუსი', 'ანგარიშის კოდი', 'ანგარიში', 'ვალუტა', 'თანხა ვალუტაში', 'კურსი', 'დებეტი ₾', 'კრედიტი ₾'],
    results.map((x) => [x.date, x.id, x.memo, ENTRY_KA[x.status], x.code, x.name, x.currency, formatMinor(x.amount_minor), rate(x.rate_micro), formatMinor(x.debit_gel), formatMinor(x.credit_gel)]));
}

async function trialBalance({ req, env }) {
  const r = range(req);
  if (!r) return bad('მიუთითეთ სწორი პერიოდი (from ≤ to)');
  const { results } = await env.DB.prepare(
    `SELECT a.code, a.name, a.type,
       COALESCE(SUM(CASE WHEN e.date < ?1 THEN l.debit_gel - l.credit_gel END), 0) AS opening,
       COALESCE(SUM(CASE WHEN e.date >= ?1 AND e.date <= ?2 THEN l.debit_gel END), 0) AS debit,
       COALESCE(SUM(CASE WHEN e.date >= ?1 AND e.date <= ?2 THEN l.credit_gel END), 0) AS credit
     FROM fin_accounts a
     LEFT JOIN fin_lines l ON l.account_id = a.id
     LEFT JOIN fin_entries e ON e.id = l.entry_id AND e.date <= ?2
     GROUP BY a.id ORDER BY a.code`
  ).bind(r.from, r.to).all();
  return csv(`trial-balance_${r.from}_${r.to}.csv`,
    ['ანგარიშის კოდი', 'ანგარიში', 'ტიპი', 'საწყისი ნაშთი ₾', 'დებეტი ₾', 'კრედიტი ₾', 'საბოლოო ნაშთი ₾'],
    results.map((x) => [x.code, x.name, TYPE_KA[x.type], formatMinor(x.opening), formatMinor(x.debit), formatMinor(x.credit), formatMinor(x.opening + x.debit - x.credit)]));
}


// The period to compare with. Whole months from the 1st step back by as many months (a month to date → the same days
// of the month before, a year to date → the same days last year); any other range → as many days just before it.
export function previousRange(from, to) {
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  if (from.endsWith('-01')) {
    const [y, m] = from.split('-').map(Number), [ty, tm, td] = to.split('-').map(Number);
    const n = (ty - y) * 12 + tm - m + 1;
    const lastDay = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const end = new Date(Date.UTC(ty, tm - 1 - n, 1)), max = lastDay(end.getUTCFullYear(), end.getUTCMonth() + 1);
    const day = td === lastDay(ty, tm) ? max : Math.min(td, max);
    return { from: iso(Date.UTC(y, m - 1 - n, 1)), to: iso(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), day)) };
  }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  return { from: iso(Date.parse(from) - days * 864e5), to: iso(Date.parse(from) - 864e5) };
}

// Profit & loss for a period and balance sheet at its end date, from the ledger.
async function statements({ req, env }) {
  const r = range(req);
  if (!r) return bad('მიუთითეთ სწორი პერიოდი (from ≤ to)');
  const prev = previousRange(r.from, r.to);
  const [{ results }, before] = await env.DB.batch([env.DB.prepare(
    `SELECT a.code, a.name, a.type,
       COALESCE(SUM(CASE WHEN e.date >= ?1 THEN l.debit_gel - l.credit_gel END), 0) AS period,
       COALESCE(SUM(l.debit_gel - l.credit_gel), 0) AS closing
     FROM fin_accounts a
     LEFT JOIN fin_lines l ON l.account_id = a.id
     LEFT JOIN fin_entries e ON e.id = l.entry_id
     WHERE e.id IS NULL OR e.date <= ?2
     GROUP BY a.id ORDER BY a.code`
  ).bind(r.from, r.to), env.DB.prepare(
    `SELECT a.code, a.name, a.type, SUM(l.debit_gel - l.credit_gel) AS period
     FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id JOIN fin_accounts a ON a.id = l.account_id
     WHERE a.type IN ('income','expense') AND e.date >= ? AND e.date <= ? GROUP BY a.id ORDER BY a.code`
  ).bind(prev.from, prev.to)]);
  const pick = (type, key, sign, list = results) => list.filter((x) => x.type === type && x[key]).map((x) => ({ code: x.code, name: x.name, amount: sign * x[key] }));
  const total = (rows) => rows.reduce((t, x) => t + x.amount, 0);
  const income = pick('income', 'period', -1), expense = pick('expense', 'period', 1);
  const prevIncome = pick('income', 'period', -1, before.results), prevExpense = pick('expense', 'period', 1, before.results);
  const assets = pick('asset', 'closing', 1), liabilities = pick('liability', 'closing', -1), equity = pick('equity', 'closing', -1);
  // All-time profit not yet closed into equity belongs on the equity side as retained earnings.
  const retained = -results.filter((x) => x.type === 'income' || x.type === 'expense').reduce((t, x) => t + x.closing, 0);
  return json({
    ...r,
    prev: { ...prev, income: prevIncome, expense: prevExpense, income_total: total(prevIncome), expense_total: total(prevExpense), profit: total(prevIncome) - total(prevExpense) },
    pl: { income, expense, income_total: total(income), expense_total: total(expense), profit: total(income) - total(expense) },
    bs: { assets, liabilities, equity, retained, assets_total: total(assets), liabilities_total: total(liabilities), equity_total: total(equity) + retained },
  });
}

async function salesCsv({ req, env }) {
  const r = range(req);
  if (!r) return bad('მიუთითეთ სწორი პერიოდი (from ≤ to)');
  const { results } = await env.DB.prepare(
    `SELECT s.number, s.date, s.title, s.serial, s.currency, s.price_minor, s.cost_gel, s.status, c.name AS customer, c.tax_id,
       ${SALE_PAID} AS paid_minor
     FROM fin_sales s LEFT JOIN fin_parties c ON c.id = s.customer_id
     WHERE s.date >= ? AND s.date <= ? ORDER BY s.date, s.number`
  ).bind(r.from, r.to).all();
  return csv(`sales_${r.from}_${r.to}.csv`,
    ['ნომერი', 'თარიღი', 'კლიენტი', 'საიდენტიფიკაციო კოდი', 'დასახელება', 'სერიული / VIN', 'სტატუსი', 'ვალუტა', 'ფასი', 'გადახდილი', 'დარჩა', 'თვითღირებულება ₾'],
    results.map((x) => [x.number, x.date, x.customer, x.tax_id, x.title, x.serial, SALE_KA[x.status], x.currency, formatMinor(x.price_minor), formatMinor(x.paid_minor), formatMinor(['reserved', 'delivered'].includes(x.status) ? x.price_minor - x.paid_minor : 0), formatMinor(x.cost_gel)]));
}

// A sheet for counting the parts by hand: what the app thinks is left, and an empty column for the real number.
async function stockCsv({ env }) {
  const items = (await stock(env.DB)).filter((i) => i.left > 0).sort((a, b) => a.name.localeCompare(b.name) || a.date.localeCompare(b.date));
  return csv(`stock_${todayTbs()}.csv`, ['დასახელება', 'კოდი', 'შესყიდვა', 'თარიღი', 'ნაშთი აპში', 'დათვლილი', 'ერთეული ₾', 'ღირებულება ₾'],
    items.map((i) => [i.name, i.sku, i.purchase_number, i.date, i.left, '', formatMinor(i.unit_cost_gel), formatMinor(Math.round(i.left * i.unit_cost_gel))]));
}

// VAT position for a period: output VAT (3410) minus input VAT (1810), from the ledger.
async function vatReport({ req, env }) {
  const r = range(req);
  if (!r) return bad('მიუთითეთ სწორი პერიოდი (from ≤ to)');
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN a.code = '3410' THEN l.credit_gel - l.debit_gel END), 0) AS output_vat,
            COALESCE(SUM(CASE WHEN a.code = '1810' THEN l.debit_gel - l.credit_gel END), 0) AS input_vat
     FROM fin_lines l JOIN fin_entries e ON e.id = l.entry_id JOIN fin_accounts a ON a.id = l.account_id
     WHERE e.date >= ? AND e.date <= ? AND a.code IN ('3410','1810')`
  ).bind(r.from, r.to).first();
  return json({ ...r, output_vat: row.output_vat, input_vat: row.input_vat, payable: row.output_vat - row.input_vat });
}

const OA = ['owner', 'accountant'];
export const routes = [
  { method: 'GET', path: '/export/sales.csv', roles: OA, handler: salesCsv },
  { method: 'GET', path: '/export/stock.csv', roles: OA, handler: stockCsv },
  { method: 'GET', path: '/reports/vat', roles: OA, handler: vatReport },
  { method: 'GET', path: '/reports/summary', roles: OA, handler: summary },
  { method: 'GET', path: '/reports/todo', roles: OA, handler: todo },
  { method: 'GET', path: '/reports/statements', roles: OA, handler: statements },
  { method: 'GET', path: '/export/journal.csv', roles: OA, handler: journal },
  { method: 'GET', path: '/export/trial-balance.csv', roles: OA, handler: trialBalance },
];
