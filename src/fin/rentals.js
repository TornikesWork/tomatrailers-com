import { json, bad, readJson } from './http.js';
import { parseAmount } from './money.js';
import { isDate } from './rates.js';
import { postEntry, LedgerError } from './ledger.js';
import { splitVat } from './sales.js';
import { audit } from './audit.js';
import { listQuery } from './listing.js';

const OA = ['owner', 'accountant'];
const txt = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const amt = (v) => parseAmount(typeof v === 'number' ? v : String(v ?? ''));
const DAY = 86400e3;
export const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const addDays = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

/* ---------- units ---------- */
function unitFrom(b, base) {
  const u = { ...base };
  if (b.name !== undefined) u.name = txt(b.name);
  if (b.daily_rate !== undefined) u.daily_rate_minor = amt(b.daily_rate);
  if (b.deposit !== undefined) u.deposit_minor = amt(b.deposit);
  if (b.active !== undefined) u.active = b.active ? 1 : 0;
  if (!u.name || u.daily_rate_minor == null || u.deposit_minor == null) throw new LedgerError('შეავსეთ სახელი, დღიური ფასი და გირაო');
  return u;
}
async function listUnits({ env }) {
  return json({ units: (await env.DB.prepare('SELECT * FROM fin_rental_units ORDER BY active DESC, name').all()).results });
}
async function createUnit({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const u = unitFrom(b, { id: crypto.randomUUID(), daily_rate_minor: 0, deposit_minor: 0, active: 1, created: Date.now() });
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_rental_units (id, name, daily_rate_minor, deposit_minor, active, created) VALUES (?,?,?,?,?,?)').bind(u.id, u.name, u.daily_rate_minor, u.deposit_minor, u.active, u.created),
    audit(env.DB, user.id, 'unit.create', 'rental_unit', u.id, null, u),
  ]);
  return json({ unit: u });
}
async function updateUnit({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_rental_units WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  const u = unitFrom(b, before);
  await env.DB.batch([
    env.DB.prepare('UPDATE fin_rental_units SET name=?, daily_rate_minor=?, deposit_minor=?, active=? WHERE id=?').bind(u.name, u.daily_rate_minor, u.deposit_minor, u.active, u.id),
    audit(env.DB, user.id, 'unit.update', 'rental_unit', u.id, before, u),
  ]);
  return json({ unit: u });
}

/* ---------- bookings ---------- */
const STATUSES = ['booked', 'active', 'returned', 'cancelled'];
const HAS_MONEY = 'გადახდილი თანხა ან გირაო აქვს. თუ ქირა დაუბრუნეთ, გადახდების სიაში შეაბრუნეთ ის გადახდა; გირაოზე ჩაწერეთ „გირაოს დაბრუნება“. მერე გააუქმეთ.';
// Inserts/updates only when no other live booking of the unit overlaps [start, end).
const NO_OVERLAP = `NOT EXISTS (SELECT 1 FROM fin_bookings o WHERE o.unit_id = ?1 AND o.id <> ?2 AND o.status <> 'cancelled' AND o.start_date < ?4 AND ?3 < o.end_date)`;

export function bookingCalc(b, payments) {
  const sum = (k) => payments.filter((p) => p.kind === k).reduce((s, p) => s + p.amount_minor, 0);
  const rent_paid = sum('rent'), deposit_in = sum('deposit'), deposit_out = sum('deposit_return');
  return { days: days(b.start_date, b.end_date), rent_paid, rent_due: b.status === 'cancelled' ? 0 : b.price_minor - rent_paid, deposit_held: deposit_in - deposit_out };
}

async function fields(db, b, base) {
  const k = { ...base };
  for (const f of ['customer_name', 'phone', 'note']) if (b[f] !== undefined) k[f] = txt(b[f], f === 'note' ? 1000 : 120);
  for (const f of ['unit_id', 'start_date', 'end_date']) if (b[f] !== undefined) k[f] = b[f];
  if (b.customer_id !== undefined) k.customer_id = b.customer_id || null;
  if (b.price !== undefined) k.price_minor = amt(b.price);
  if (b.deposit !== undefined) k.deposit_minor = amt(b.deposit);
  if (b.status !== undefined) k.status = b.status;
  if (!isDate(k.start_date) || !isDate(k.end_date) || k.end_date <= k.start_date) throw new LedgerError('დაბრუნების დღე აღების დღის შემდეგ უნდა იყოს');
  if (days(k.start_date, k.end_date) > 366) throw new LedgerError('მაქსიმუმ 366 დღე');
  if (!STATUSES.includes(k.status)) throw new LedgerError('არასწორი სტატუსი');
  if (k.price_minor == null || k.deposit_minor == null) throw new LedgerError('არასწორი ფასი ან გირაო');
  if (!(await db.prepare('SELECT 1 FROM fin_rental_units WHERE id = ?').bind(k.unit_id).first())) throw new LedgerError('ერთეული ვერ მოიძებნა');
  if (k.customer_id && !(await db.prepare('SELECT 1 FROM fin_parties WHERE id = ?').bind(k.customer_id).first())) throw new LedgerError('კლიენტი ვერ მოიძებნა');
  if (!k.customer_id && !k.customer_name) throw new LedgerError('მიუთითეთ კლიენტი');
  return k;
}

async function view(db, id) {
  const k = await db.prepare(
    `SELECT b.*, u.name AS unit_name, c.name AS party_name FROM fin_bookings b
     JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id WHERE b.id = ?`
  ).bind(id).first();
  if (!k) return null;
  const payments = (await db.prepare(
    'SELECT p.*, a.code, a.name AS account_name FROM fin_booking_payments p JOIN fin_accounts a ON a.id = p.account_id WHERE booking_id = ? ORDER BY date, created'
  ).bind(id).all()).results;
  return { booking: k, payments, calc: bookingCalc(k, payments) };
}

const monthRange = (m) => {
  const [y, mo] = m.split('-').map(Number);
  const start = `${m}-01`;
  const end = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10);
  return { start, end, len: days(start, end) };
};

async function listBookings({ req, env }) {
  const m = new URL(req.url).searchParams.get('month') || new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return bad('არასწორი თვე');
  const { start, end, len } = monthRange(m);
  const [units, bookings] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM fin_rental_units WHERE active = 1 ORDER BY name'),
    env.DB.prepare(
      `SELECT b.*, u.name AS unit_name, c.name AS party_name,
         (SELECT COALESCE(SUM(amount_minor), 0) FROM fin_booking_payments p WHERE p.booking_id = b.id AND p.kind = 'rent') AS rent_paid
       FROM fin_bookings b JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id
       WHERE b.status <> 'cancelled' AND b.start_date < ? AND ? < b.end_date ORDER BY b.start_date`
    ).bind(end, start),
  ]);
  // Occupancy: booked days inside the month over available unit-days.
  const occ = {};
  for (const u of units.results) occ[u.id] = 0;
  for (const b of bookings.results) {
    const s = b.start_date > start ? b.start_date : start, e = b.end_date < end ? b.end_date : end;
    if (b.unit_id in occ) occ[b.unit_id] += days(s, e);
  }
  const booked = Object.values(occ).reduce((a, x) => a + x, 0);
  const cap = units.results.length * len;
  return json({
    month: m, days_in_month: len, units: units.results, bookings: bookings.results,
    occupancy: { booked_days: booked, capacity_days: cap, percent: cap ? Math.round((booked / cap) * 1000) / 10 : 0, by_unit: occ },
  });
}

// Every booking, newest first, the cancelled ones too (the month view leaves those out). status=money: rent not paid in full or a deposit still held.
const PAID = "(SELECT COALESCE(SUM(amount_minor), 0) FROM fin_booking_payments p WHERE p.booking_id = b.id AND p.kind = 'rent')";
const HELD = "(SELECT COALESCE(SUM(CASE kind WHEN 'deposit' THEN amount_minor WHEN 'deposit_return' THEN -amount_minor ELSE 0 END), 0) FROM fin_booking_payments p WHERE p.booking_id = b.id)";
async function bookingHistory({ req, env }) {
  const f = listQuery(req, {
    statusCol: 'b.status', statuses: STATUSES, special: { money: `b.status <> 'cancelled' AND (b.price_minor > ${PAID} OR ${HELD} > 0)` },
    text: ['b.customer_name', 'c.name', 'b.phone', 'b.note', 'u.name'],
  });
  const { results } = await env.DB.prepare(
    `SELECT b.*, u.name AS unit_name, c.name AS party_name, ${PAID} AS rent_paid, ${HELD} AS deposit_held
     FROM fin_bookings b JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id
     ${f.where} ORDER BY b.start_date DESC, b.created DESC LIMIT ? OFFSET ?`
  ).bind(...f.binds).all();
  const { rows, more } = f.page(results);
  return json({ bookings: rows, more });
}

// For a customer on the phone: which units can be taken on these days, and for how much.
async function freeUnits({ req, env }) {
  const u = new URL(req.url).searchParams, start = u.get('start'), end = u.get('end');
  if (!isDate(start) || !isDate(end) || end <= start) return bad('დაბრუნების დღე აღების დღის შემდეგ უნდა იყოს');
  const n = days(start, end);
  if (n > 366) return bad('მაქსიმუმ 366 დღე');
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, u.daily_rate_minor, u.deposit_minor, NOT EXISTS (SELECT 1 FROM fin_bookings o WHERE o.unit_id = u.id AND o.status <> 'cancelled' AND o.start_date < ?2 AND ?1 < o.end_date) AS free
     FROM fin_rental_units u WHERE u.active = 1 ORDER BY u.name`
  ).bind(start, end).all();
  return json({ start, end, days: n, units: results.map((x) => ({ ...x, free: !!x.free, price_gel: x.daily_rate_minor * n })) });
}

async function createBooking({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const unit = b.unit_id && (await env.DB.prepare('SELECT * FROM fin_rental_units WHERE id = ?').bind(b.unit_id).first());
  const base = { id: crypto.randomUUID(), status: 'booked', customer_id: null, customer_name: '', phone: null, note: '', price_minor: null, deposit_minor: unit ? unit.deposit_minor : 0 };
  if (b.price === undefined && unit && isDate(b.start_date) && isDate(b.end_date)) base.price_minor = unit.daily_rate_minor * Math.max(days(b.start_date, b.end_date), 0);
  const k = await fields(env.DB, b, base);
  const r = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO fin_bookings (id, unit_id, customer_id, customer_name, phone, start_date, end_date, price_minor, deposit_minor, status, note, created_by, created)
       SELECT ?2, ?1, ?5, ?6, ?7, ?3, ?4, ?8, ?9, ?10, ?11, ?12, ?13 WHERE ${NO_OVERLAP}`
    ).bind(k.unit_id, k.id, k.start_date, k.end_date, k.customer_id, k.customer_name, k.phone, k.price_minor, k.deposit_minor, k.status, k.note, user.id, Date.now()),
  ]);
  if (!r[0].meta.changes) return bad('ეს ერთეული ამ დღეებში დაკავებულია', 409);
  await audit(env.DB, user.id, 'booking.create', 'booking', k.id, null, k).run();
  return json(await view(env.DB, k.id));
}
async function getBooking({ env, params }) {
  const v = await view(env.DB, params.id);
  return v ? json(v) : bad('Not found', 404);
}
async function updateBooking({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_bookings WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  const k = await fields(env.DB, b, before);
  if (k.status === 'cancelled') {
    const v = await view(env.DB, k.id);
    if (v.calc.rent_paid || v.calc.deposit_held) return bad(HAS_MONEY, 409);
  }
  const r = await env.DB.batch([
    env.DB.prepare(
      `UPDATE fin_bookings SET unit_id = ?1, customer_id = ?5, customer_name = ?6, phone = ?7, start_date = ?3, end_date = ?4,
         price_minor = ?8, deposit_minor = ?9, status = ?10, note = ?11
       WHERE id = ?2 AND CASE WHEN ?10 = 'cancelled'
         THEN (SELECT COALESCE(SUM(CASE kind WHEN 'deposit_return' THEN -amount_minor ELSE amount_minor END), 0) FROM fin_booking_payments WHERE booking_id = ?2) = 0
         ELSE ${NO_OVERLAP} END`
    ).bind(k.unit_id, k.id, k.start_date, k.end_date, k.customer_id, k.customer_name, k.phone, k.price_minor, k.deposit_minor, k.status, k.note),
  ]);
  if (!r[0].meta.changes) return bad(k.status === 'cancelled' ? HAS_MONEY : 'ეს ერთეული ამ დღეებში დაკავებულია', 409);
  await audit(env.DB, user.id, 'booking.update', 'booking', k.id, before, k).run();
  return json(await view(env.DB, k.id));
}

// rent: money in → rent income (6120, with VAT once registered); deposit: money in → 3320; deposit_return: 3320 → money out.
async function addPayment({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const v = await view(env.DB, params.id);
  if (!v) return bad('Not found', 404);
  const k = v.booking;
  const CANCELLED = 'ჯავშანი გაუქმებულია და თანხას ვერ მიიღებს. ჯერ შეუცვალეთ სტატუსი.';
  if (k.status === 'cancelled') return bad(CANCELLED, 409);
  if (!['rent', 'deposit', 'deposit_return'].includes(b.kind)) return bad('არასწორი ტიპი');
  if (!isDate(b.date)) return bad('არასწორი თარიღი');
  const amount = amt(b.amount);
  if (!amount) return bad('თანხა უნდა იყოს 0-ზე მეტი');
  if (b.kind === 'deposit_return' && amount > v.calc.deposit_held) return bad('დასაბრუნებელი თანხა აღემატება შენახულ გირაოს');
  const account_id = String(b.account_id || '');
  const note = txt(b.note, 500);
  const L = (a, side, m) => ({ account_id: a, side, amount: m / 100, currency: 'GEL' });
  let lines;
  if (b.kind === 'rent') {
    const vf = (await env.DB.prepare("SELECT value FROM fin_settings WHERE key = 'vat_from'").first())?.value || '';
    const { net, vat } = splitVat(amount, b.date, vf);
    lines = [L(account_id, 'debit', amount), L('acc-6120', 'credit', net), ...(vat ? [L('acc-3410', 'credit', vat)] : [])];
  } else if (b.kind === 'deposit') lines = [L(account_id, 'debit', amount), L('acc-3320', 'credit', amount)];
  else lines = [L('acc-3320', 'debit', amount), L(account_id, 'credit', amount)];
  const label = { rent: 'ქირა', deposit: 'გირაო', deposit_return: 'გირაოს დაბრუნება' }[b.kind];
  const id = crypto.randomUUID();
  await postEntry(env, user, {
    date: b.date, memo: `ქირა ${k.unit_name} ${k.start_date}→${k.end_date}: ${label}${note ? ' — ' + note : ''}`, lines,
  }, fetch, (entryId) => [
    // A booking cancelled in the meantime takes no money, and for a deposit return the held amount is re-checked inside the batch: an invalid kind fails the CHECK and rolls everything back.
    env.DB.prepare(
      `INSERT INTO fin_booking_payments (id, booking_id, kind, date, amount_minor, account_id, entry_id, note, created)
       SELECT ?1, ?2, CASE WHEN EXISTS (SELECT 1 FROM fin_bookings WHERE id = ?2 AND status = 'cancelled') THEN 'cancelled' WHEN ?3 <> 'deposit_return' OR ?5 <= (SELECT COALESCE(SUM(CASE kind WHEN 'deposit' THEN amount_minor WHEN 'deposit_return' THEN -amount_minor ELSE 0 END), 0)
         FROM fin_booking_payments WHERE booking_id = ?2) THEN ?3 ELSE 'over_return' END, ?4, ?5, ?6, ?7, ?8, ?9`
    ).bind(id, k.id, b.kind, b.date, amount, account_id, entryId, note, Date.now()),
  ]).catch(async (e) => {
    if (!/CHECK constraint/i.test(String(e?.message))) throw e;
    const now = await env.DB.prepare('SELECT status FROM fin_bookings WHERE id = ?').bind(k.id).first();
    throw new LedgerError(now?.status === 'cancelled' ? CANCELLED : 'დასაბრუნებელი თანხა აღემატება შენახულ გირაოს', 409);
  });
  return json(await view(env.DB, k.id));
}

// What each unit brought in: rent received in the period exactly as posted to rent income (6120, so without VAT), and its booked days inside the period.
async function unitReport({ req, env }) {
  const u = new URL(req.url).searchParams, from = u.get('from'), to = u.get('to');
  if (!isDate(from) || !isDate(to) || from > to) return bad('მიუთითეთ სწორი პერიოდი (from ≤ to)');
  const end = addDays(to, 1); // the return day itself is not a rented day
  const [stays, income] = await env.DB.batch([
    env.DB.prepare(
      `SELECT unit_id, COUNT(*) AS bookings, SUM(CAST(julianday(MIN(end_date, ?2)) - julianday(MAX(start_date, ?1)) AS INTEGER)) AS days
       FROM fin_bookings WHERE status <> 'cancelled' AND start_date < ?2 AND end_date > ?1 GROUP BY unit_id`
    ).bind(from, end),
    env.DB.prepare(
      `SELECT b.unit_id, SUM(l.credit_gel - l.debit_gel) AS income_gel FROM fin_booking_payments p JOIN fin_bookings b ON b.id = p.booking_id
       JOIN fin_lines l ON l.entry_id = p.entry_id AND l.account_id = 'acc-6120'
       WHERE p.kind = 'rent' AND p.date >= ? AND p.date <= ? GROUP BY b.unit_id`
    ).bind(from, to),
  ]);
  const { results: units } = await env.DB.prepare('SELECT id, name FROM fin_rental_units ORDER BY name').all();
  const s = new Map(stays.results.map((x) => [x.unit_id, x])), i = new Map(income.results.map((x) => [x.unit_id, x.income_gel]));
  return json({ units: units.filter((x) => s.has(x.id) || i.has(x.id))
    .map((x) => ({ ...x, bookings: s.get(x.id)?.bookings || 0, days: s.get(x.id)?.days || 0, income_gel: i.get(x.id) || 0 }))
    .sort((a, b) => b.income_gel - a.income_gel) });
}

export const routes = [
  { method: 'GET', path: '/reports/units', roles: OA, handler: unitReport },
  { method: 'GET', path: '/rental-units', roles: OA, handler: listUnits },
  { method: 'POST', path: '/rental-units', roles: OA, handler: createUnit },
  { method: 'PUT', path: '/rental-units/:id', roles: OA, handler: updateUnit },
  { method: 'GET', path: '/rental-free', roles: OA, handler: freeUnits },
  { method: 'GET', path: '/bookings', roles: OA, handler: listBookings },
  { method: 'GET', path: '/booking-list', roles: OA, handler: bookingHistory },
  { method: 'POST', path: '/bookings', roles: OA, handler: createBooking },
  { method: 'GET', path: '/bookings/:id', roles: OA, handler: getBooking },
  { method: 'PUT', path: '/bookings/:id', roles: OA, handler: updateBooking },
  { method: 'POST', path: '/bookings/:id/payments', roles: OA, handler: addPayment },
];
export { addDays };
