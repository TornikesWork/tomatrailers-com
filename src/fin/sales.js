import { json, bad, readJson } from './http.js';
import { parseAmount, toGelMinor } from './money.js';
import { isDate } from './rates.js';
import { postEntry, LedgerError } from './ledger.js';
import { resolveRate } from './purchases.js';
import { audit } from './audit.js';
import { listQuery, sameSerial } from './listing.js';
import { materialCost } from './production.js';
import { SALE_PAID as PAID, paymentWorth, convert } from './paid.js';

const OA = ['owner', 'accountant'];
const txt = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const amt = (v) => parseAmount(typeof v === 'number' ? v : String(v ?? ''));
// Georgian standard VAT rate, 18% (Tax Code, Section VI; rs.ge "Value Added Tax": https://old.rs.ge/en/5340).
export const VAT_RATE = 18;

/* ---------- products ---------- */
const PKINDS = ['camper', 'trailer', 'other'];
function productFrom(b, base) {
  const p = { ...base };
  if (b.kind !== undefined) p.kind = b.kind;
  if (b.name !== undefined) p.name = txt(b.name);
  if (b.price !== undefined) p.price_minor = amt(b.price);
  if (b.cost !== undefined) p.cost_minor = amt(b.cost);
  if (b.active !== undefined) p.active = b.active ? 1 : 0;
  if (!p.name || !PKINDS.includes(p.kind) || p.price_minor == null || p.cost_minor == null) throw new LedgerError('შეავსეთ სახელი, ტიპი, ფასი და თვითღირებულება');
  return p;
}
async function listProducts({ env }) {
  return json({ products: (await env.DB.prepare('SELECT * FROM fin_products ORDER BY active DESC, kind, name').all()).results });
}
async function createProduct({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const p = productFrom(b, { id: crypto.randomUUID(), kind: 'camper', price_minor: 0, cost_minor: 0, active: 1, created: Date.now() });
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_products (id, kind, name, price_minor, cost_minor, active, created) VALUES (?,?,?,?,?,?,?)')
      .bind(p.id, p.kind, p.name, p.price_minor, p.cost_minor, p.active, p.created),
    audit(env.DB, user.id, 'product.create', 'product', p.id, null, p),
  ]);
  return json({ product: p });
}
async function updateProduct({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_products WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  const p = productFrom(b, before);
  await env.DB.batch([
    env.DB.prepare('UPDATE fin_products SET kind=?, name=?, price_minor=?, cost_minor=?, active=? WHERE id=?').bind(p.kind, p.name, p.price_minor, p.cost_minor, p.active, p.id),
    audit(env.DB, user.id, 'product.update', 'product', p.id, before, p),
  ]);
  return json({ product: p });
}

/* ---------- sales ---------- */
const vatFrom = async (db) => (await db.prepare("SELECT value FROM fin_settings WHERE key = 'vat_from'").first())?.value || '';

// Splits a VAT-inclusive GEL amount into net and VAT when the company is VAT-registered on that date.
export function splitVat(grossGel, date, from) {
  if (!from || date < from) return { net: grossGel, vat: 0 };
  const net = Math.round((grossGel * 100) / (100 + VAT_RATE));
  return { net, vat: grossGel - net };
}

export function saleCalc(s, payments, from) {
  const price_gel = toGelMinor(s.price_minor, s.rate_micro);
  const paid_gel = payments.reduce((t, p) => t + toGelMinor(p.amount_minor, p.rate_micro), 0);
  const paid_minor = payments.reduce((t, p) => t + paymentWorth(p, s), 0);
  const { net, vat } = splitVat(price_gel, s.delivered_on || s.date, from);
  return { price_gel, net_gel: net, vat_gel: vat, paid_gel, paid_minor, balance_minor: s.status === 'cancelled' ? 0 : s.price_minor - paid_minor, profit_gel: net - s.cost_gel };
}

// Two invoices with one number cannot be told apart. Sales that already share a number can still be saved.
const NUMBER_TAKEN = 'ეს ნომერი უკვე არსებობს';
const CHANGED = 'გაყიდვა ამასობაში შეიცვალა. განაახლეთ გვერდი და სცადეთ თავიდან.';
const STATUSES = ['quote', 'reserved', 'delivered', 'cancelled'];
async function view(db, id) {
  const s = await db.prepare(
    `SELECT s.*, c.name AS customer_name, pr.name AS product_name FROM fin_sales s
     LEFT JOIN fin_parties c ON c.id = s.customer_id LEFT JOIN fin_products pr ON pr.id = s.product_id WHERE s.id = ?`
  ).bind(id).first();
  if (!s) return null;
  const payments = (await db.prepare(
    'SELECT p.*, a.code, a.name AS account_name FROM fin_sale_payments p JOIN fin_accounts a ON a.id = p.account_id WHERE sale_id = ? ORDER BY date, created'
  ).bind(id).all()).results;
  for (const p of payments) if (p.currency !== s.currency) p.worth_minor = paymentWorth(p, s);
  return { sale: s, same: await sameSerial(db, 'sale', s), payments, calc: saleCalc(s, payments, await vatFrom(db)) };
}

async function fields(db, b, base, fetchFn) {
  const s = { ...base };
  if (s.revenue_entry_id && ['currency', 'price', 'rate', 'cost'].some((k) => b[k] !== undefined)) throw new LedgerError('მიწოდებულ გაყიდვაზე ფასს და თვითღირებულებას ვეღარ შეცვლით', 409);
  for (const k of ['number', 'title', 'serial', 'note']) if (b[k] !== undefined) s[k] = txt(b[k], k === 'note' ? 1000 : 120) || (k === 'serial' ? null : '');
  if (b.date !== undefined) s.date = b.date;
  if (b.currency !== undefined) s.currency = b.currency;
  if (b.customer_id !== undefined) s.customer_id = b.customer_id || null;
  if (b.product_id !== undefined) s.product_id = b.product_id || null;
  if (b.price !== undefined) s.price_minor = amt(b.price);
  if (b.cost !== undefined) s.cost_gel = amt(b.cost);
  if (b.status !== undefined) {
    if (s.revenue_entry_id && b.status !== base.status) throw new LedgerError('მიწოდებულია. სტატუსის დასაბრუნებლად მიწოდების ჩანაწერი შეაბრუნეთ „ჩანაწერებში“.', 409);
    if (!['quote', 'reserved'].includes(b.status) && b.status !== base.status) throw new LedgerError('მიწოდება და გაუქმება ცალკე ღილაკით');
    s.status = b.status;
  }
  if (!s.number || !s.title) throw new LedgerError('ნომერი და დასახელება სავალდებულოა');
  if (!isDate(s.date)) throw new LedgerError('არასწორი თარიღი');
  if (s.price_minor == null || s.cost_gel == null) throw new LedgerError('არასწორი ფასი ან თვითღირებულება');
  if (s.customer_id && !(await db.prepare('SELECT 1 FROM fin_parties WHERE id = ?').bind(s.customer_id).first())) throw new LedgerError('კლიენტი ვერ მოიძებნა');
  if (s.product_id && !(await db.prepare('SELECT 1 FROM fin_products WHERE id = ?').bind(s.product_id).first())) throw new LedgerError('პროდუქტი ვერ მოიძებნა');
  // The form always sends date and currency: look the rate up again only when they really changed, so a hand-entered rate survives a save.
  if (!base.rate_micro || b.rate !== undefined || s.currency !== base.currency || s.date !== base.date) {
    if (!s.revenue_entry_id) s.rate_micro = await resolveRate(db, s.date, s.currency, b.rate, fetchFn);
  }
  return s;
}

const UNPAID = `(s.status IN ('reserved','delivered') AND s.price_minor > ${PAID})`;
async function listSales({ req, env }) {
  const f = listQuery(req, { statusCol: 's.status', statuses: STATUSES, special: { unpaid: UNPAID, nocost: "s.status = 'delivered' AND s.cost_gel = 0" }, text: ['s.number', 's.title', 's.serial', 's.note', 'c.name'] });
  const [rows, unpaid] = await env.DB.batch([
    env.DB.prepare(`SELECT s.*, c.name AS customer_name, ${PAID} AS paid_minor
      FROM fin_sales s LEFT JOIN fin_parties c ON c.id = s.customer_id ${f.where} ORDER BY s.date DESC, s.created DESC, s.id LIMIT ? OFFSET ?`).bind(...f.binds),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM fin_sales s WHERE ${UNPAID}`),
  ]);
  const p = f.page(rows.results);
  return json({ sales: p.rows, more: p.more, unpaid: unpaid.results[0].n });
}
export async function createSale({ req, env, user }, fetchFn = fetch) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  // Selling a built camper: its cost is the work order's material cost, and the order is linked once.
  let wo = null;
  if (b.work_order_id) {
    wo = await env.DB.prepare('SELECT * FROM fin_work_orders WHERE id = ?').bind(String(b.work_order_id)).first();
    if (!wo || wo.status !== 'done') return bad('წარმოების შეკვეთა უნდა იყოს დასრულებული');
    if (wo.sale_id) return bad('ეს შეკვეთა უკვე გაყიდულია', 409);
    b.cost = (await materialCost(env.DB, wo.id)) / 100;
    if (b.serial === undefined && wo.serial) b.serial = wo.serial;
    if (b.product_id === undefined && wo.product_id) b.product_id = wo.product_id;
  }
  const s = await fields(env.DB, b, { id: crypto.randomUUID(), currency: 'GEL', status: 'reserved', cost_gel: 0, note: '', serial: null, customer_id: null, product_id: null }, fetchFn);
  const link = wo ? [env.DB.prepare("UPDATE fin_work_orders SET sale_id = CASE WHEN sale_id IS NULL AND status = 'done' THEN ? ELSE 'stale' END WHERE id = ?").bind(s.id, wo.id)] : [];
  try {
  await env.DB.batch([
    ...link,
    env.DB.prepare('INSERT INTO fin_sales (id, number, date, customer_id, product_id, title, serial, currency, price_minor, rate_micro, cost_gel, status, note, created_by, created) VALUES (?1,(SELECT ?2 WHERE NOT EXISTS (SELECT 1 FROM fin_sales WHERE number = ?2)),?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)')
      .bind(s.id, s.number, s.date, s.customer_id, s.product_id, s.title, s.serial, s.currency, s.price_minor, s.rate_micro, s.cost_gel, s.status, s.note, user.id, Date.now()),
    audit(env.DB, user.id, 'sale.create', 'sale', s.id, null, { ...s, work_order_id: wo?.id }),
  ]);
  } catch (e) {
    // A used number gives NULL above: nothing is saved and the work order is not linked either.
    if (/NOT NULL constraint/i.test(String(e?.message))) return bad(NUMBER_TAKEN, 409);
    if (/CHECK constraint/i.test(String(e?.message))) return bad('ეს შეკვეთა უკვე გაყიდულია ან აღარ არის დასრულებული', 409);
    throw e;
  }
  return json(await view(env.DB, s.id));
}
async function getSale({ env, params }) {
  const v = await view(env.DB, params.id);
  return v ? json(v) : bad('Not found', 404);
}
async function updateSale({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_sales WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  if (before.status === 'cancelled') return bad('გაუქმებულია', 409);
  const s = await fields(env.DB, b, before);
  // Only if it was not delivered or cancelled since it was read: otherwise this save would undo that.
  const r = await env.DB.prepare('UPDATE fin_sales SET number=?, date=?, customer_id=?, product_id=?, title=?, serial=?, currency=?, price_minor=?, rate_micro=?, cost_gel=?, status=?, note=? WHERE id=? AND status=? AND revenue_entry_id IS ? AND (? = ? OR NOT EXISTS (SELECT 1 FROM fin_sales WHERE number = ?))')
    .bind(s.number, s.date, s.customer_id, s.product_id, s.title, s.serial, s.currency, s.price_minor, s.rate_micro, s.cost_gel, s.status, s.note, s.id, before.status, before.revenue_entry_id, s.number, before.number, s.number).run();
  if (!r.meta.changes) return bad(s.number !== before.number && (await env.DB.prepare('SELECT 1 FROM fin_sales WHERE number = ?').bind(s.number).first()) ? NUMBER_TAKEN : CHANGED, 409);
  await audit(env.DB, user.id, 'sale.update', 'sale', s.id, before, s).run();
  return json(await view(env.DB, s.id));
}

// A customer payment: money in, against the customer's balance (1410). Before delivery it shows as an advance.
async function addPayment({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const s = await env.DB.prepare('SELECT * FROM fin_sales WHERE id = ?').bind(params.id).first();
  if (!s) return bad('Not found', 404);
  if (s.status === 'cancelled') return bad('გაუქმებულია', 409);
  if (!isDate(b.date)) return bad('არასწორი თარიღი');
  const amount = amt(b.amount);
  if (!amount) return bad('თანხა უნდა იყოს 0-ზე მეტი');
  const currency = b.currency || s.currency;
  const rate = await resolveRate(env.DB, b.date, currency, b.rate);
  // Another currency than the price: what it is worth in the currency of the price on this day (no rate found → the rate of the sale).
  const worth = currency === s.currency ? null
    : convert(amount, rate, await resolveRate(env.DB, b.date, s.currency).catch((e) => { if (e instanceof LedgerError) return s.rate_micro; throw e; }));
  const account_id = String(b.account_id || '');
  const id = crypto.randomUUID();
  const note = txt(b.note, 500);
  const r = (rate / 1e6).toFixed(6);
  const line = (account, side) => ({ account_id: account, side, amount: amount / 100, currency, rate: currency === 'GEL' ? undefined : r });
  await postEntry(env, user, {
    date: b.date, memo: `გაყიდვა ${s.number}: გადახდა${note ? ' — ' + note : ''}`,
    lines: [line(account_id, 'debit'), line('acc-1410', 'credit')],
  }, fetch, (entryId) => [
    // NULL breaks the NOT NULL rule, so a sale cancelled meanwhile takes no payment and the entry rolls back too.
    env.DB.prepare("INSERT INTO fin_sale_payments (id, sale_id, date, currency, amount_minor, rate_micro, account_id, entry_id, note, created, sale_currency, sale_minor) VALUES (?1,(SELECT id FROM fin_sales WHERE id = ?2 AND status <> 'cancelled'),?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)")
      .bind(id, s.id, b.date, currency, amount, rate, account_id, entryId, note, Date.now(), worth == null ? null : s.currency, worth),
  ]).catch((e) => {
    if (/NOT NULL constraint/i.test(String(e?.message))) throw new LedgerError(CHANGED, 409);
    throw e;
  });
  return json(await view(env.DB, s.id));
}

// Delivery recognises revenue (and output VAT once registered) and moves the unit's cost to 7010.
async function deliver({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  const db = env.DB;
  const s = await db.prepare('SELECT * FROM fin_sales WHERE id = ?').bind(params.id).first();
  if (!s) return bad('Not found', 404);
  if (s.status === 'delivered' || s.revenue_entry_id) return bad('უკვე მიწოდებულია', 409);
  if (s.status === 'cancelled') return bad('გაუქმებულია', 409);
  const date = b.date || s.date;
  if (!isDate(date)) return bad('არასწორი თარიღი');
  const price = toGelMinor(s.price_minor, s.rate_micro);
  const { net, vat } = splitVat(price, date, await vatFrom(db));
  const L = (account_id, side, gel) => ({ account_id, side, amount: gel / 100, currency: 'GEL' });
  const lines = [L('acc-1410', 'debit', price), L('acc-6110', 'credit', net)];
  if (vat) lines.push(L('acc-3410', 'credit', vat));
  if (s.cost_gel) lines.push(L('acc-7010', 'debit', s.cost_gel), L('acc-1610', 'credit', s.cost_gel));
  if (!price && !s.cost_gel) return bad('ფასი 0-ია');
  try {
    await postEntry(env, user, { date, memo: `გაყიდვა ${s.number}: მიწოდება — ${s.title}`, lines: lines.filter((l) => l.amount > 0) }, fetch, (entryId) => [
      // The entry is built from the price read above: if the sale changed meanwhile, the CHECK fails and nothing is posted.
      db.prepare(`UPDATE fin_sales SET status = 'delivered', delivered_on = ?, revenue_entry_id = CASE WHEN revenue_entry_id IS NULL AND status <> 'cancelled'
        AND currency = ? AND price_minor = ? AND rate_micro = ? AND cost_gel = ? THEN ? ELSE 'stale' END WHERE id = ?`).bind(date, s.currency, s.price_minor, s.rate_micro, s.cost_gel, entryId, s.id),
    ]);
  } catch (e) {
    if (/CHECK constraint/i.test(String(e?.message))) return bad(CHANGED, 409);
    throw e;
  }
  return json(await view(db, s.id));
}

async function cancel({ env, user, params }) {
  const s = await env.DB.prepare('SELECT * FROM fin_sales WHERE id = ?').bind(params.id).first();
  if (!s) return bad('Not found', 404);
  if (s.revenue_entry_id) return bad('მიწოდებული გაყიდვა: ჯერ შეაბრუნეთ მიწოდების ჩანაწერი „ჩანაწერებში“', 409);
  const paid = await env.DB.prepare('SELECT COUNT(*) AS n FROM fin_sale_payments WHERE sale_id = ?').bind(s.id).first();
  if (paid.n) return bad('გადახდები აქვს. თუ თანხა დაუბრუნეთ, გადახდების სიაში შეაბრუნეთ თითოეული გადახდა, მერე გააუქმეთ.', 409);
  const [r] = await env.DB.batch([
    env.DB.prepare("UPDATE fin_sales SET status = 'cancelled' WHERE id = ?1 AND revenue_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM fin_sale_payments WHERE sale_id = ?1)").bind(s.id),
    env.DB.prepare("UPDATE fin_work_orders SET sale_id = NULL WHERE sale_id = ?1 AND EXISTS (SELECT 1 FROM fin_sales WHERE id = ?1 AND status = 'cancelled')").bind(s.id),
  ]);
  if (!r.meta.changes) return bad(CHANGED, 409);
  await audit(env.DB, user.id, 'sale.cancel', 'sale', s.id, { status: s.status }, { status: 'cancelled' }).run();
  return json(await view(env.DB, s.id));
}

// What each model really earned: delivered sales of the period, without VAT, in GEL (the same numbers as on the sale page).
async function models({ req, env }) {
  const u = new URL(req.url).searchParams, from = u.get('from'), to = u.get('to');
  if (!isDate(from) || !isDate(to) || from > to) return bad('მიუთითეთ სწორი პერიოდი (from ≤ to)');
  const vf = await vatFrom(env.DB);
  const { results } = await env.DB.prepare(
    `SELECT s.*, p.name AS product_name FROM fin_sales s LEFT JOIN fin_products p ON p.id = s.product_id
     WHERE s.status = 'delivered' AND s.delivered_on >= ? AND s.delivered_on <= ?`
  ).bind(from, to).all();
  const by = new Map();
  for (const s of results) {
    const c = saleCalc(s, [], vf), id = s.product_id || null;
    const m = by.get(id) || { id, name: s.product_name ?? null, units: 0, no_cost: 0, net_gel: 0, cost_gel: 0, profit_gel: 0 };
    if (!s.cost_gel) m.no_cost++;
    m.units++; m.net_gel += c.net_gel; m.cost_gel += s.cost_gel; m.profit_gel += c.profit_gel;
    by.set(id, m);
  }
  return json({ models: [...by.values()].sort((a, b) => b.profit_gel - a.profit_gel) });
}

export const routes = [
  { method: 'GET', path: '/reports/models', roles: ['owner', 'accountant'], handler: models },
  { method: 'GET', path: '/products', roles: OA, handler: listProducts },
  { method: 'POST', path: '/products', roles: OA, handler: createProduct },
  { method: 'PUT', path: '/products/:id', roles: OA, handler: updateProduct },
  { method: 'GET', path: '/sales', roles: OA, handler: listSales },
  { method: 'POST', path: '/sales', roles: OA, handler: (c) => createSale(c) },
  { method: 'GET', path: '/sales/:id', roles: OA, handler: getSale },
  { method: 'PUT', path: '/sales/:id', roles: OA, handler: updateSale },
  { method: 'POST', path: '/sales/:id/payments', roles: OA, handler: addPayment },
  { method: 'POST', path: '/sales/:id/deliver', roles: OA, handler: deliver },
  { method: 'POST', path: '/sales/:id/cancel', roles: OA, handler: cancel },
];
