import { json, bad, readJson } from './http.js';
import { parseAmount, toGelMinor, CURRENCIES } from './money.js';
import { isDate, getRate, parseRateMicro } from './rates.js';
import { postEntry, LedgerError } from './ledger.js';
import { audit } from './audit.js';
import { listQuery } from './listing.js';
import { SALE_PAID } from './paid.js';

const OA = ['owner', 'accountant'];
const txt = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const now = () => Date.now();

export async function resolveRate(db, date, currency, input, fetchFn = fetch) {
  if (!CURRENCIES.includes(currency)) throw new LedgerError('ვალუტა არ არის მხარდაჭერილი');
  if (currency === 'GEL') return 1_000_000;
  if (input !== undefined && input !== null && String(input).trim() !== '') {
    const r = parseRateMicro(String(input));
    if (!r) throw new LedgerError('არასწორი კურსი');
    return r;
  }
  const r = await getRate(db, date, currency, fetchFn);
  if (!r) throw new LedgerError(`კურსი ვერ მოიძებნა: ${currency} ${date}. ჩაწერეთ ხელით.`);
  return r;
}

/* ---------- counterparties ---------- */
const KINDS = ['supplier', 'customer', 'both'];
function partyFrom(b, base = {}) {
  const p = { ...base };
  for (const k of ['name', 'tax_id', 'country', 'contact', 'note']) if (b[k] !== undefined) p[k] = txt(b[k], k === 'note' ? 1000 : 200) || null;
  if (b.kind !== undefined) p.kind = b.kind;
  if (b.active !== undefined) p.active = b.active ? 1 : 0;
  if (!p.name) throw new LedgerError('სახელი სავალდებულოა');
  if (!KINDS.includes(p.kind)) throw new LedgerError('არასწორი ტიპი');
  return p;
}
async function listParties({ req, env }) {
  const kind = new URL(req.url).searchParams.get('kind');
  const q = kind && KINDS.includes(kind)
    ? env.DB.prepare("SELECT * FROM fin_parties WHERE kind = ? OR kind = 'both' ORDER BY active DESC, name").bind(kind)
    : env.DB.prepare('SELECT * FROM fin_parties ORDER BY active DESC, name');
  return json({ parties: (await q.all()).results });
}
async function createParty({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const p = partyFrom(b, { id: crypto.randomUUID(), active: 1, created: now() });
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_parties (id, kind, name, tax_id, country, contact, note, active, created) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(p.id, p.kind, p.name, p.tax_id ?? null, p.country ?? null, p.contact ?? null, p.note ?? null, p.active, p.created),
    audit(env.DB, user.id, 'party.create', 'party', p.id, null, p),
  ]);
  return json({ party: p });
}
async function updateParty({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_parties WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  const p = partyFrom(b, before);
  await env.DB.batch([
    env.DB.prepare('UPDATE fin_parties SET kind=?, name=?, tax_id=?, country=?, contact=?, note=?, active=? WHERE id=?')
      .bind(p.kind, p.name, p.tax_id, p.country, p.contact, p.note, p.active, p.id),
    audit(env.DB, user.id, 'party.update', 'party', p.id, before, p),
  ]);
  return json({ party: p });
}

/* ---------- landed cost ---------- */
// Splits `total` (integer) by weights so the parts are integers that add up exactly (largest remainder).
export function allocate(total, weights) {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!total || !sum) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map((x) => Math.trunc(x));
  let left = total - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => [Math.abs(x - out[i]), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left !== 0 && k < order.length; k++) { const i = order[k][1]; out[i] += Math.sign(left); left -= Math.sign(left); }
  return out;
}

export const vatRecoverable = (cost, vatFrom) => cost.kind === 'vat' && !!vatFrom && cost.date >= vatFrom;

export function landed(p, items, costs, vatFrom) {
  const rows = items.map((it) => {
    const ccy = Math.round(it.qty * it.unit_price_minor);
    return { ...it, goods_minor: ccy, goods_gel: toGelMinor(ccy, p.rate_micro), weight_g: Math.round(it.qty * it.unit_weight_g) };
  });
  const goods_minor = rows.reduce((s, r) => s + r.goods_minor, 0);
  const goods_gel = rows.reduce((s, r) => s + r.goods_gel, 0);
  let paid_gel = 0, paid_minor = 0, extra_gel = 0, vat_recoverable_gel = 0;
  const byKind = { freight: 0, customs: 0, vat: 0, other: 0 };
  for (const c of costs) {
    const gel = toGelMinor(c.amount_minor, c.rate_micro);
    c.gel = gel;
    c.vat_recoverable = vatRecoverable(c, vatFrom);
    if (c.kind === 'payment') { paid_gel += gel; if (c.currency === p.currency) paid_minor += c.amount_minor; }
    else if (c.vat_recoverable) vat_recoverable_gel += gel;
    else { extra_gel += gel; byKind[c.kind] += gel; }
  }
  const totalWeight = rows.reduce((s, r) => s + r.weight_g, 0);
  const mode = p.alloc === 'weight' && totalWeight > 0 ? 'weight' : 'value';
  const shares = allocate(extra_gel, rows.map((r) => (mode === 'weight' ? r.weight_g : r.goods_gel)));
  rows.forEach((r, i) => {
    r.extra_gel = shares[i];
    r.landed_gel = r.goods_gel + shares[i];
    r.unit_landed_gel = r.qty ? Math.round(r.landed_gel / r.qty) : 0;
  });
  return {
    alloc_used: mode, goods_minor, goods_gel, paid_gel, extra_gel, by_kind: byKind, vat_recoverable_gel,
    landed_gel: goods_gel + extra_gel, paid_minor, supplier_balance_minor: goods_minor - paid_minor, items: rows,
  };
}

/* ---------- purchases ---------- */
const STATUSES = ['draft', 'ordered', 'shipped', 'received', 'closed'];
export const vatFromSetting = async (db) => (await db.prepare("SELECT value FROM fin_settings WHERE key = 'vat_from'").first())?.value || '';

function parseQty(v) {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 1e6 ? Math.round(n * 1000) / 1000 : null;
}
function parseKg(v) {
  if (v === undefined || v === null || String(v).trim() === '') return 0;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 1e5 ? Math.round(n * 1000) : null;
}
function parseItems(list) {
  if (!Array.isArray(list) || list.length > 200) throw new LedgerError('პოზიციების სია არასწორია (მაქს. 200)');
  return list.map((it, i) => {
    const name = txt(it?.name);
    const qty = parseQty(it?.qty);
    const price = parseAmount(typeof it?.unit_price === 'number' ? it.unit_price : String(it?.unit_price ?? ''));
    const w = parseKg(it?.unit_weight_kg);
    if (!name || qty == null || price == null || w == null) throw new LedgerError(`პოზიცია ${i + 1}: შეავსეთ დასახელება, რაოდენობა და ფასი`);
    return { name, sku: txt(it?.sku, 60) || null, qty, unit_price_minor: price, unit_weight_g: w };
  });
}

export async function load(db, id) {
  const p = await db.prepare(
    'SELECT p.*, s.name AS supplier_name FROM fin_purchases p LEFT JOIN fin_parties s ON s.id = p.supplier_id WHERE p.id = ?'
  ).bind(id).first();
  if (!p) return null;
  const [items, costs] = await db.batch([
    db.prepare('SELECT * FROM fin_purchase_items WHERE purchase_id = ? ORDER BY id').bind(id),
    db.prepare('SELECT * FROM fin_purchase_costs WHERE purchase_id = ? ORDER BY date, created').bind(id),
  ]);
  return { p, items: items.results, costs: costs.results };
}
// Many purchases in one round trip. D1 allows 50 queries per request on the free plan (a batch counts as one), so never load them in a loop.
export async function loadMany(db, ids) {
  if (!ids.length) return [];
  const list = JSON.stringify(ids); // one bound value: D1 allows 100 per query
  const [ps, items, costs] = await db.batch([
    db.prepare('SELECT p.*, s.name AS supplier_name FROM fin_purchases p LEFT JOIN fin_parties s ON s.id = p.supplier_id WHERE p.id IN (SELECT value FROM json_each(?))').bind(list),
    db.prepare('SELECT * FROM fin_purchase_items WHERE purchase_id IN (SELECT value FROM json_each(?)) ORDER BY id').bind(list),
    db.prepare('SELECT * FROM fin_purchase_costs WHERE purchase_id IN (SELECT value FROM json_each(?)) ORDER BY date, created').bind(list),
  ]);
  const by = new Map(ps.results.map((p) => [p.id, { p, items: [], costs: [] }]));
  for (const i of items.results) by.get(i.purchase_id)?.items.push(i);
  for (const c of costs.results) by.get(c.purchase_id)?.costs.push(c);
  return ids.map((id) => by.get(id)).filter(Boolean);
}
async function view(db, id) {
  const r = await load(db, id);
  if (!r) return null;
  const vatFrom = await vatFromSetting(db);
  const calc = landed(r.p, r.items, r.costs, vatFrom);
  // Suppliers may share numbers, so a repeated one is only pointed out.
  const same = (await db.prepare('SELECT p.id, p.number, p.date, s.name AS supplier_name FROM fin_purchases p LEFT JOIN fin_parties s ON s.id = p.supplier_id WHERE p.id <> ?1 AND upper(trim(p.number)) = upper(trim(?2)) ORDER BY p.date DESC LIMIT 5')
    .bind(id, r.p.number).all()).results;
  return { purchase: r.p, same, costs: r.costs, calc, vat_from: vatFrom };
}

async function headerFrom(db, b, base, fetchFn) {
  const h = { ...base };
  if (b.number !== undefined) h.number = txt(b.number, 60);
  if (b.date !== undefined) h.date = b.date;
  if (b.currency !== undefined) h.currency = b.currency;
  if (b.status !== undefined) h.status = b.status;
  if (b.alloc !== undefined) h.alloc = b.alloc;
  if (b.note !== undefined) h.note = txt(b.note, 1000);
  if (b.supplier_id !== undefined) h.supplier_id = b.supplier_id || null;
  if (!h.number) throw new LedgerError('შეკვეთის ნომერი სავალდებულოა');
  if (!isDate(h.date)) throw new LedgerError('არასწორი თარიღი');
  if (!STATUSES.includes(h.status)) throw new LedgerError('არასწორი სტატუსი');
  if (!['value', 'weight'].includes(h.alloc)) throw new LedgerError('არასწორი განაწილების წესი');
  if (h.supplier_id && !(await db.prepare('SELECT 1 FROM fin_parties WHERE id = ?').bind(h.supplier_id).first())) throw new LedgerError('მომწოდებელი ვერ მოიძებნა');
  // The form always sends date and currency: look the rate up again only when they really changed, so a hand-entered rate survives a save.
  if (!base.rate_micro || b.rate !== undefined || h.currency !== base.currency || h.date !== base.date) {
    h.rate_micro = await resolveRate(db, h.date, h.currency, b.rate, fetchFn);
  }
  return h;
}
const ITEM_KEYS = ['name', 'sku', 'qty', 'unit_price_minor', 'unit_weight_g'];
const sameItems = (a, b) => a.length === b.length && a.every((x, i) => ITEM_KEYS.every((k) => (x[k] ?? null) === (b[i][k] ?? null)));
const itemStmts = (db, pid, items) => [
  db.prepare('DELETE FROM fin_purchase_items WHERE purchase_id = ?').bind(pid),
  ...items.map((it) => db.prepare('INSERT INTO fin_purchase_items (purchase_id, name, sku, qty, unit_price_minor, unit_weight_g) VALUES (?,?,?,?,?,?)')
    .bind(pid, it.name, it.sku, it.qty, it.unit_price_minor, it.unit_weight_g)),
];

async function listPurchases({ req, env }) {
  const f = listQuery(req, { statusCol: 'p.status', statuses: STATUSES, special: { unposted: 'EXISTS (SELECT 1 FROM fin_purchase_costs c WHERE c.purchase_id = p.id AND c.entry_id IS NULL)' }, text: ['p.number', 'p.note', 's.name',
    "(SELECT group_concat(i.name || ' ' || COALESCE(i.sku, ''), ' | ') FROM fin_purchase_items i WHERE i.purchase_id = p.id)"] });
  const q = `SELECT p.*, s.name AS supplier_name,
      (SELECT COALESCE(SUM(ROUND(qty * unit_price_minor)), 0) FROM fin_purchase_items i WHERE i.purchase_id = p.id) AS goods_minor,
      (SELECT COUNT(*) FROM fin_purchase_items i WHERE i.purchase_id = p.id) AS item_count
    FROM fin_purchases p LEFT JOIN fin_parties s ON s.id = p.supplier_id
    ${f.where} ORDER BY p.date DESC, p.created DESC, p.id LIMIT ? OFFSET ?`;
  const p = f.page((await env.DB.prepare(q).bind(...f.binds).all()).results);
  return json({ purchases: p.rows, more: p.more });
}
export async function createPurchase({ req, env, user }, fetchFn = fetch) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const h = await headerFrom(env.DB, b, { id: crypto.randomUUID(), status: 'ordered', alloc: 'value', currency: 'USD', note: '', supplier_id: null }, fetchFn);
  const items = parseItems(b.items || []);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_purchases (id, number, supplier_id, date, currency, rate_micro, status, alloc, note, created_by, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(h.id, h.number, h.supplier_id, h.date, h.currency, h.rate_micro, h.status, h.alloc, h.note, user.id, now()),
    ...itemStmts(env.DB, h.id, items),
    audit(env.DB, user.id, 'purchase.create', 'purchase', h.id, null, { ...h, items }),
  ]);
  return json(await view(env.DB, h.id));
}
async function getPurchase({ env, params }) {
  const v = await view(env.DB, params.id);
  return v ? json(v) : bad('Not found', 404);
}
async function updatePurchase({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_purchases WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  const h = await headerFrom(env.DB, b, before);
  let items = b.items !== undefined ? parseItems(b.items) : null;
  const usedInProduction = () => env.DB.prepare("SELECT 1 FROM fin_wo_materials m JOIN fin_purchase_items i ON i.id = m.purchase_item_id JOIN fin_work_orders w ON w.id = m.wo_id WHERE i.purchase_id = ? AND w.status <> 'cancelled' LIMIT 1").bind(h.id).first();
  const inStock = (s) => s === 'received' || s === 'closed';
  if (inStock(before.status) && !inStock(h.status) && await usedInProduction()) {
    return bad('ამ შესყიდვის მასალა უკვე გამოყენებულია წარმოებაში: სტატუსი „მიღებული“ ან „დახურული“ უნდა დარჩეს.', 409);
  }
  // Unchanged items are left alone, so status and notes stay editable after a material was used in production.
  if (items && sameItems(items, (await load(env.DB, h.id)).items)) items = null;
  if (items && await env.DB.prepare('SELECT 1 FROM fin_wo_materials m JOIN fin_purchase_items i ON i.id = m.purchase_item_id WHERE i.purchase_id = ? LIMIT 1').bind(h.id).first()) {
    return bad('ამ შესყიდვის მასალა უკვე გამოყენებულია წარმოებაში: პოზიციებს ვეღარ შეცვლით (ხარჯების დამატება შეიძლება).', 409);
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE fin_purchases SET number=?, supplier_id=?, date=?, currency=?, rate_micro=?, status=?, alloc=?, note=? WHERE id=?')
      .bind(h.number, h.supplier_id, h.date, h.currency, h.rate_micro, h.status, h.alloc, h.note, h.id),
    ...(items ? itemStmts(env.DB, h.id, items) : []),
    audit(env.DB, user.id, 'purchase.update', 'purchase', h.id, before, { ...h, ...(items ? { items } : {}) }),
  ]);
  return json(await view(env.DB, h.id));
}

const COST_KINDS = ['payment', 'freight', 'customs', 'vat', 'other'];
async function addCost({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  if (!(await env.DB.prepare('SELECT 1 FROM fin_purchases WHERE id = ?').bind(params.id).first())) return bad('Not found', 404);
  if (!COST_KINDS.includes(b.kind)) return bad('არასწორი ხარჯის ტიპი');
  if (!isDate(b.date)) return bad('არასწორი თარიღი');
  const amount = parseAmount(typeof b.amount === 'number' ? b.amount : String(b.amount ?? ''));
  if (!amount) return bad('თანხა უნდა იყოს 0-ზე მეტი');
  const currency = b.currency || 'GEL';
  const rate = await resolveRate(env.DB, b.date, currency, b.rate);
  const c = { id: crypto.randomUUID(), purchase_id: params.id, kind: b.kind, date: b.date, currency, amount_minor: amount, rate_micro: rate, note: txt(b.note, 500), created: now() };
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_purchase_costs (id, purchase_id, kind, date, currency, amount_minor, rate_micro, note, created) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(c.id, c.purchase_id, c.kind, c.date, c.currency, c.amount_minor, c.rate_micro, c.note, c.created),
    audit(env.DB, user.id, 'purchase.cost.add', 'purchase', params.id, null, c),
  ]);
  return json(await view(env.DB, params.id));
}
async function deleteCost({ env, user, params }) {
  const c = await env.DB.prepare('SELECT * FROM fin_purchase_costs WHERE id = ? AND purchase_id = ?').bind(params.cid, params.id).first();
  if (!c) return bad('Not found', 404);
  if (c.entry_id) return bad('ბუღალტერიაში უკვე ჩაწერილია. ჯერ ჩანაწერი შეაბრუნეთ.', 409);
  const r = await env.DB.batch([
    env.DB.prepare('DELETE FROM fin_purchase_costs WHERE id = ? AND entry_id IS NULL').bind(c.id),
    audit(env.DB, user.id, 'purchase.cost.delete', 'purchase', params.id, c, null),
  ]);
  if (!r[0].meta.changes) return bad('ბუღალტერიაში უკვე ჩაწერილია', 409);
  return json(await view(env.DB, params.id));
}

// Debit side for a posted purchase cost: goods and capitalised costs go to inventory,
// recoverable import VAT to its own asset account.
export async function postCost(env, user, purchaseId, costId, creditAccountId, fetchFn = fetch) {
  const db = env.DB;
  const c = await db.prepare('SELECT * FROM fin_purchase_costs WHERE id = ? AND purchase_id = ?').bind(costId, purchaseId).first();
  if (!c) throw new LedgerError('Not found', 404);
  if (c.entry_id) throw new LedgerError('უკვე ჩაწერილია', 409);
  const p = await db.prepare('SELECT number FROM fin_purchases WHERE id = ?').bind(purchaseId).first();
  const debit = vatRecoverable(c, await vatFromSetting(db)) ? 'acc-1810' : 'acc-1610';
  const label = { payment: 'გადახდა მომწოდებელს', freight: 'ტრანსპორტი', customs: 'ბაჟი', vat: 'იმპორტის დღგ', other: 'სხვა ხარჯი' }[c.kind];
  const rate = c.currency === 'GEL' ? undefined : (c.rate_micro / 1e6).toFixed(6);
  const line = (account_id, side) => ({ account_id, side, amount: c.amount_minor / 100, currency: c.currency, rate });
  try {
    return await postEntry(env, user, {
      date: c.date, memo: `შესყიდვა ${p.number}: ${label}${c.note ? ' — ' + c.note : ''}`,
      lines: [line(debit, 'debit'), line(creditAccountId, 'credit')],
    }, fetchFn, (entryId) => [
      db.prepare("UPDATE fin_purchase_costs SET entry_id = CASE WHEN entry_id IS NULL THEN ? ELSE 'stale' END WHERE id = ?").bind(entryId, c.id),
    ]);
  } catch (e) {
    if (/CHECK constraint/i.test(String(e?.message))) throw new LedgerError('უკვე ჩაწერილია', 409);
    throw e;
  }
}
async function postCostRoute({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  if (!b.account_id) return bad('აირჩიეთ, საიდან გადაიხადეთ');
  await postCost(env, user, params.id, params.cid, String(b.account_id));
  return json(await view(env.DB, params.id));
}

async function setVatFrom({ req, env, user }) {
  const b = await readJson(req);
  const v = b?.date ? String(b.date) : '';
  if (v && !isDate(v)) return bad('არასწორი თარიღი');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO fin_settings (key, value) VALUES ('vat_from', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(v),
    audit(env.DB, user.id, 'settings.vat_from', 'settings', 'vat_from', null, { vat_from: v }),
  ]);
  return json({ vat_from: v });
}

// Everything with one party: purchases (what I owe), sales and rentals (what they owe), balances per currency.
async function partyStatement({ env, params }) {
  const db = env.DB;
  const party = await db.prepare('SELECT * FROM fin_parties WHERE id = ?').bind(params.id).first();
  if (!party) return bad('Not found', 404);
  const [pur, sales, bookings] = await db.batch([
    db.prepare("SELECT id FROM fin_purchases WHERE supplier_id = ? AND status <> 'draft' ORDER BY date DESC LIMIT 200").bind(party.id),
    db.prepare(
      `SELECT s.id, s.number, s.title, s.date, s.status, s.currency, s.price_minor,
         ${SALE_PAID} AS paid_minor
       FROM fin_sales s WHERE s.customer_id = ? AND s.status IN ('reserved','delivered') ORDER BY s.date DESC LIMIT 200`
    ).bind(party.id),
    db.prepare(
      `SELECT b.id, b.start_date, b.end_date, b.status, b.price_minor, u.name AS unit,
         COALESCE((SELECT SUM(CASE kind WHEN 'rent' THEN amount_minor ELSE 0 END) FROM fin_booking_payments p WHERE p.booking_id = b.id), 0) AS paid_minor,
         COALESCE((SELECT SUM(CASE kind WHEN 'deposit' THEN amount_minor WHEN 'deposit_return' THEN -amount_minor ELSE 0 END) FROM fin_booking_payments p WHERE p.booking_id = b.id), 0) AS deposit_held
       FROM fin_bookings b JOIN fin_rental_units u ON u.id = b.unit_id WHERE b.customer_id = ? AND b.status <> 'cancelled' ORDER BY b.start_date DESC LIMIT 200`
    ).bind(party.id),
  ]);
  const vatFrom = await vatFromSetting(db);
  const purchases = [];
  for (const r of await loadMany(db, pur.results.map((x) => x.id))) {
    const c = landed(r.p, r.items, r.costs, vatFrom);
    purchases.push({ id: r.p.id, number: r.p.number, date: r.p.date, status: r.p.status, currency: r.p.currency, goods_minor: c.goods_minor, paid_minor: c.paid_minor, balance_minor: c.supplier_balance_minor });
  }
  const add = (o, k, v) => { if (v) o[k] = (o[k] || 0) + v; };
  const receivable = {}, payable = {}, deposits = {};
  for (const x of sales.results) add(receivable, x.currency, x.price_minor - x.paid_minor);
  for (const x of bookings.results) { add(receivable, 'GEL', x.price_minor - x.paid_minor); add(deposits, 'GEL', x.deposit_held); }
  for (const x of purchases) add(payable, x.currency, x.balance_minor);
  return json({ party, purchases, sales: sales.results, bookings: bookings.results, receivable, payable, deposits });
}

// Company details printed on invoices and rental agreements.
export const COMPANY_KEYS = ['company_name', 'company_code', 'company_address', 'company_phone', 'company_bank', 'company_iban'];
async function setCompany({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  // Only the fields sent are changed.
  const vals = COMPANY_KEYS.filter((k) => b[k] !== undefined).map((k) => [k, String(b[k] ?? '').trim().slice(0, 200)]);
  const ib = vals.find(([k]) => k === 'company_iban');
  if (ib) {
    ib[1] = ib[1].replace(/\s/g, '').toUpperCase();
    if (ib[1] && !/^GE\d{2}[A-Z]{2}\d{16}$/.test(ib[1])) return bad('IBAN უნდა იყოს ფორმატით GE00XX0000000000000000');
  }
  if (!vals.length) return bad('ცვლილება არ არის');
  await env.DB.batch([
    ...vals.map(([k, v]) => env.DB.prepare('INSERT INTO fin_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v)),
    audit(env.DB, user.id, 'settings.company', 'settings', 'company', null, Object.fromEntries(vals)),
  ]);
  return json({ ok: true });
}
async function getSettings({ env }) {
  const { results } = await env.DB.prepare('SELECT key, value FROM fin_settings').all();
  return json({ settings: Object.fromEntries(results.map((r) => [r.key, r.value])) });
}

export const routes = [
  { method: 'GET', path: '/parties', roles: OA, handler: listParties },
  { method: 'POST', path: '/parties', roles: OA, handler: createParty },
  { method: 'PUT', path: '/parties/:id', roles: OA, handler: updateParty },
  { method: 'GET', path: '/parties/:id/statement', roles: OA, handler: partyStatement },
  { method: 'GET', path: '/purchases', roles: OA, handler: listPurchases },
  { method: 'POST', path: '/purchases', roles: OA, handler: (c) => createPurchase(c) },
  { method: 'GET', path: '/purchases/:id', roles: OA, handler: getPurchase },
  { method: 'PUT', path: '/purchases/:id', roles: OA, handler: updatePurchase },
  { method: 'POST', path: '/purchases/:id/costs', roles: OA, handler: addCost },
  { method: 'DELETE', path: '/purchases/:id/costs/:cid', roles: OA, handler: deleteCost },
  { method: 'POST', path: '/purchases/:id/costs/:cid/post', roles: OA, handler: postCostRoute },
  { method: 'GET', path: '/settings', roles: OA, handler: getSettings },
  { method: 'PUT', path: '/settings/vat_from', roles: ['owner'], handler: setVatFrom },
  { method: 'PUT', path: '/settings/company', roles: ['owner'], handler: setCompany },
];
