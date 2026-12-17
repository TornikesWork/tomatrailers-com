import { json, bad, readJson } from './http.js';
import { parseAmount } from './money.js';
import { isDate } from './rates.js';
import { LedgerError } from './ledger.js';
import { audit } from './audit.js';
import { listQuery, nextNumber, sameSerial } from './listing.js';
import { landed, loadMany, vatFromSetting } from './purchases.js';

// Production work orders. Materials stay in 1610 until the camper is sold: the sale's delivery
// credits 1610 by the work order's material cost. Labour is shown for full-cost analysis only,
// because wages are already expensed through payroll (putting it in the sale cost would double-count it).
const OA = ['owner', 'accountant'];
const txt = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const qtyOf = (v) => {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 1e6 ? Math.round(n * 1000) / 1000 : null;
};
const STOCK_STATUSES = "('received','closed')";

// Landed unit cost (GEL tetri) and stock left for every line of received purchases.
export async function stock(db, onlyItemIds) {
  const vatFrom = await vatFromSetting(db);
  const pur = (await (onlyItemIds
    ? db.prepare(`SELECT id FROM fin_purchases WHERE status IN ${STOCK_STATUSES} AND id IN (SELECT purchase_id FROM fin_purchase_items WHERE id IN (SELECT value FROM json_each(?))) ORDER BY date DESC`).bind(JSON.stringify(onlyItemIds))
    : db.prepare(`SELECT id FROM fin_purchases WHERE status IN ${STOCK_STATUSES} ORDER BY date DESC`)).all()).results;
  const used = new Map((await db.prepare(
    "SELECT m.purchase_item_id AS id, SUM(m.qty) AS q FROM fin_wo_materials m JOIN fin_work_orders w ON w.id = m.wo_id WHERE w.status <> 'cancelled' AND m.purchase_item_id IS NOT NULL GROUP BY m.purchase_item_id"
  ).all()).results.map((r) => [r.id, r.q]));
  const out = [];
  for (const r of await loadMany(db, pur.map((x) => x.id))) {
    const c = landed(r.p, r.items, r.costs, vatFrom);
    for (const it of c.items) {
      if (onlyItemIds && !onlyItemIds.includes(it.id)) continue;
      const u = used.get(it.id) || 0;
      out.push({ id: it.id, purchase_id: r.p.id, purchase_number: r.p.number, date: r.p.date, name: it.name, sku: it.sku, qty: it.qty,
        used: Math.round(u * 1000) / 1000, left: Math.round((it.qty - u) * 1000) / 1000, unit_cost_gel: it.unit_landed_gel });
    }
  }
  return out;
}
// The same part bought several times is one row here: matched by code, or by name when there is no code.
const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const partKey = (i) => (norm(i.sku) ? 'sku:' + norm(i.sku) : 'name:' + norm(i.name));
export async function stockGroups(db, items) {
  const mins = new Map((await db.prepare('SELECT key, min_qty FROM fin_stock_min').all()).results.map((r) => [r.key, r.min_qty]));
  const groups = new Map();
  for (const i of items) { // newest purchase first, so its name is the one shown
    const key = partKey(i);
    const g = groups.get(key) || { key, name: i.name, sku: i.sku, left: 0, min_qty: mins.get(key) ?? null };
    g.left = Math.round((g.left + i.left) * 1000) / 1000;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ ...g, low: g.min_qty != null && g.left <= g.min_qty }))
    .sort((a, b) => b.low - a.low || a.name.localeCompare(b.name));
}
async function setMin({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const db = env.DB;
  const raw = String(b.min_qty ?? '').trim();
  const min = raw === '' ? null : /^0+([.,]0+)?$/.test(raw) ? 0 : qtyOf(raw);
  if (raw !== '' && min == null) return bad('არასწორი რაოდენობა');
  const g = (await stockGroups(db, await stock(db))).find((x) => x.key === b.key);
  if (!g) return bad('მასალა ვერ მოიძებნა', 404);
  await db.batch([
    min == null ? db.prepare('DELETE FROM fin_stock_min WHERE key = ?').bind(g.key)
      : db.prepare('INSERT INTO fin_stock_min (key, min_qty, updated) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET min_qty = ?2, updated = ?3').bind(g.key, min, Date.now()),
    audit(db, user.id, 'stock.min', 'stock', g.key, { min_qty: g.min_qty }, { min_qty: min }),
  ]);
  return json({ key: g.key, min_qty: min, low: min != null && g.left <= min });
}
async function materials({ env }) {
  const items = await stock(env.DB);
  const value = items.reduce((t, i) => t + Math.round(Math.max(0, i.left) * i.unit_cost_gel), 0);
  return json({ items, groups: await stockGroups(env.DB, items), stock_value_gel: value });
}

async function view(db, id) {
  const wo = await db.prepare('SELECT w.*, p.name AS product_name, s.number AS sale_number FROM fin_work_orders w LEFT JOIN fin_products p ON p.id = w.product_id LEFT JOIN fin_sales s ON s.id = w.sale_id WHERE w.id = ?').bind(id).first();
  if (!wo) return null;
  const mats = (await db.prepare('SELECT * FROM fin_wo_materials WHERE wo_id = ? ORDER BY id').bind(id).all()).results;
  // While open, linked materials follow the purchase's current landed cost (freight/customs added later count too).
  if (wo.status === 'open') {
    const ids = [...new Set(mats.filter((m) => m.purchase_item_id).map((m) => m.purchase_item_id))];
    if (ids.length) {
      const live = new Map((await stock(db, ids)).map((s) => [s.id, s.unit_cost_gel]));
      for (const m of mats) if (live.has(m.purchase_item_id)) m.unit_cost_gel = live.get(m.purchase_item_id);
    }
  }
  for (const m of mats) m.total_gel = Math.round(m.qty * m.unit_cost_gel);
  const material_gel = mats.reduce((t, m) => t + m.total_gel, 0);
  const labor_gel = Math.round(wo.labor_hours * wo.labor_rate_minor);
  return { work_order: wo, same: await sameSerial(db, 'wo', wo), materials: mats, material_gel, labor_gel, full_cost_gel: material_gel + labor_gel };
}
export const materialCost = async (db, id) => (await view(db, id))?.material_gel ?? null;

function header(b, base) {
  const w = { ...base };
  for (const k of ['number', 'title', 'note']) if (b[k] !== undefined) w[k] = txt(b[k], k === 'note' ? 1000 : 120);
  if (b.serial !== undefined) w.serial = txt(b.serial, 60) || null;
  if (b.product_id !== undefined) w.product_id = b.product_id || null;
  if (b.start_date !== undefined) w.start_date = b.start_date;
  if (b.labor_hours !== undefined) {
    const h = Number(String(b.labor_hours).replace(',', '.'));
    if (!Number.isFinite(h) || h < 0 || h > 10000) throw new LedgerError('არასწორი საათები');
    w.labor_hours = Math.round(h * 100) / 100;
  }
  if (b.labor_rate !== undefined) {
    w.labor_rate_minor = b.labor_rate === '' ? 0 : parseAmount(String(b.labor_rate));
    if (w.labor_rate_minor == null) throw new LedgerError('არასწორი საათობრივი ღირებულება');
  }
  if (!w.number || !w.title) throw new LedgerError('ნომერი და დასახელება სავალდებულოა');
  if (!isDate(w.start_date)) throw new LedgerError('არასწორი თარიღი');
  return w;
}
async function knownProduct(db, id) {
  if (id && !(await db.prepare('SELECT 1 FROM fin_products WHERE id = ?').bind(id).first())) throw new LedgerError('პროდუქტი ვერ მოიძებნა');
}
async function list({ req, env }) {
  const f = listQuery(req, { statusCol: 'w.status', statuses: ['open', 'done', 'cancelled'], special: { unsold: "(w.status = 'done' AND w.sale_id IS NULL)" }, text: ['w.number', 'w.title', 'w.serial', 'w.note', 's.number'] });
  const p = f.page((await env.DB.prepare(
    `SELECT w.*, s.number AS sale_number, (SELECT COALESCE(SUM(ROUND(qty * unit_cost_gel)), 0) FROM fin_wo_materials m WHERE m.wo_id = w.id) AS material_gel
     FROM fin_work_orders w LEFT JOIN fin_sales s ON s.id = w.sale_id ${f.where} ORDER BY w.status = 'open' DESC, w.start_date DESC, w.created DESC, w.id LIMIT ? OFFSET ?`
  ).bind(...f.binds).all()).results);
  return json({ work_orders: p.rows, more: p.more });
}
async function create({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const w = header(b, { id: crypto.randomUUID(), status: 'open', serial: null, product_id: null, labor_hours: 0, labor_rate_minor: 0, note: '', start_date: b.start_date });
  await knownProduct(env.DB, w.product_id);
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO fin_work_orders (id, number, title, serial, product_id, status, start_date, labor_hours, labor_rate_minor, note, created_by, created) VALUES (?,?,?,?,?,'open',?,?,?,?,?,?)")
        .bind(w.id, w.number, w.title, w.serial, w.product_id, w.start_date, w.labor_hours, w.labor_rate_minor, w.note, user.id, Date.now()),
      audit(env.DB, user.id, 'wo.create', 'work_order', w.id, null, w),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) return bad('ეს ნომერი უკვე არსებობს', 409);
    throw e;
  }
  return json(await view(env.DB, w.id));
}
// A new open order with the same parts. Stock parts are matched by code (or name) and taken from the oldest purchases that still have some;
// what the stock cannot cover is left out and reported. Parts typed in by hand keep their earlier price.
async function copy({ env, user, params }) {
  const db = env.DB;
  const src = await view(db, params.id);
  if (!src) return bad('Not found', 404);
  const all = await stock(db), byId = new Map(all.map((i) => [i.id, i]));
  const free = new Map(all.map((i) => [i.id, i.left]));
  const rows = [], missing = [];
  const want = new Map();
  for (const m of src.materials) {
    if (!m.purchase_item_id) { rows.push({ item: null, name: m.name, qty: m.qty, cost: m.unit_cost_gel }); continue; }
    const key = partKey(byId.get(m.purchase_item_id) || m);
    const w = want.get(key) || { name: m.name, qty: 0 };
    w.qty += m.qty;
    want.set(key, w);
  }
  const round = (n) => Math.round(n * 1000) / 1000;
  for (const [key, w] of want) {
    let need = round(w.qty);
    for (const i of all.filter((x) => partKey(x) === key).reverse()) {
      const q = round(Math.min(need, free.get(i.id)));
      if (q <= 0) continue;
      rows.push({ item: i.id, name: i.name, qty: q, cost: i.unit_cost_gel });
      free.set(i.id, round(free.get(i.id) - q));
      need = round(need - q);
      if (need <= 0) break;
    }
    if (need > 0) missing.push({ name: w.name, qty: need });
  }
  const o = src.work_order, id = crypto.randomUUID(), now = Date.now();
  const w = { id, number: await nextNumber(db, 'wo'), title: o.title, product_id: o.product_id, start_date: new Date(now + 4 * 3600e3).toISOString().slice(0, 10), labor_rate_minor: o.labor_rate_minor };
  let res;
  try {
    res = await db.batch([
      db.prepare("INSERT INTO fin_work_orders (id, number, title, serial, product_id, status, start_date, labor_hours, labor_rate_minor, note, created_by, created) VALUES (?,?,?,NULL,?,'open',?,0,?,'',?,?)")
        .bind(id, w.number, w.title, w.product_id, w.start_date, w.labor_rate_minor, user.id, now),
      audit(db, user.id, 'wo.copy', 'work_order', id, null, { ...w, from: o.id, materials: rows.length }),
      ...rows.map((r) => db.prepare(MATERIAL_SQL).bind(id, r.item, r.name, r.qty, r.cost, now)),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) return bad('ეს ნომერი უკვე არსებობს', 409);
    throw e;
  }
  // Taken by another order in the meantime: the insert adds nothing and the part counts as missing.
  rows.forEach((r, i) => { if (!res[i + 2].meta.changes) missing.push({ name: r.name, qty: r.qty }); });
  return json({ ...(await view(db, id)), missing });
}
async function get({ env, params }) {
  const v = await view(env.DB, params.id);
  return v ? json(v) : bad('Not found', 404);
}
// What may still be corrected once the order is finished: none of it changes the cost.
const AFTER_DONE = ['title', 'serial', 'product_id', 'note'];
async function update({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_work_orders WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  const CLOSED = before.status === 'cancelled' ? 'გაუქმებულ შეკვეთას ვეღარ შეცვლით' : 'შეკვეთა უკვე დასრულებულია. განაახლეთ გვერდი: შესწორდება მხოლოდ დასახელება, მოდელი, VIN და შენიშვნა.';
  if (before.status === 'cancelled' || (before.status === 'done' && Object.keys(b).some((k) => !AFTER_DONE.includes(k)))) return bad(CLOSED, 409);
  const w = header(b, before);
  if (w.product_id !== before.product_id) await knownProduct(env.DB, w.product_id);
  // Only while the status is the same: it may have been finished, reopened or cancelled since it was read.
  const r = await env.DB.prepare("UPDATE fin_work_orders SET number=?, title=?, serial=?, product_id=?, start_date=?, labor_hours=?, labor_rate_minor=?, note=? WHERE id=? AND status=?")
    .bind(w.number, w.title, w.serial, w.product_id, w.start_date, w.labor_hours, w.labor_rate_minor, w.note, w.id, before.status).run()
    .catch((e) => { throw /UNIQUE/i.test(String(e?.message)) ? new LedgerError('ეს ნომერი უკვე არსებობს', 409) : e; });
  if (!r.meta.changes) return bad('შეკვეთის სტატუსი ამასობაში შეიცვალა. განაახლეთ გვერდი.', 409);
  await audit(env.DB, user.id, 'wo.update', 'work_order', w.id, before, w).run();
  return json(await view(env.DB, w.id));
}
const MATERIAL_SQL = `INSERT INTO fin_wo_materials (wo_id, purchase_item_id, name, qty, unit_cost_gel, created)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM fin_work_orders WHERE id = ?1 AND status = 'open')
    AND (?2 IS NULL OR ?4 <= (SELECT i.qty FROM fin_purchase_items i WHERE i.id = ?2) - (SELECT COALESCE(SUM(m.qty), 0) FROM fin_wo_materials m
      JOIN fin_work_orders w ON w.id = m.wo_id WHERE m.purchase_item_id = ?2 AND w.status <> 'cancelled') + 1e-9)`;
async function addMaterial({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const db = env.DB;
  const wo = await db.prepare('SELECT * FROM fin_work_orders WHERE id = ?').bind(params.id).first();
  if (!wo) return bad('Not found', 404);
  if (wo.status !== 'open') return bad('შეკვეთა დახურულია', 409);
  const qty = qtyOf(b.qty);
  if (!qty) return bad('არასწორი რაოდენობა');
  let row;
  if (b.purchase_item_id) {
    const [it] = await stock(db, [Number(b.purchase_item_id)]);
    if (!it) return bad('მასალა ვერ მოიძებნა (შესყიდვა უნდა იყოს „მიღებული“)');
    if (qty > it.left + 1e-9) return bad(`საწყობში დარჩა მხოლოდ ${it.left}`, 409);
    row = { purchase_item_id: it.id, name: it.name, unit_cost_gel: it.unit_cost_gel };
  } else {
    const cost = parseAmount(String(b.unit_cost ?? ''));
    if (!txt(b.name) || cost == null) return bad('მიუთითეთ დასახელება და ერთეულის ფასი');
    row = { purchase_item_id: null, name: txt(b.name), unit_cost_gel: cost };
  }
  // Re-checked inside the insert: the order is still open and (for stock items) enough is left, even with parallel requests.
  const [ins] = await db.batch([
    db.prepare(MATERIAL_SQL).bind(wo.id, row.purchase_item_id, row.name, qty, row.unit_cost_gel, Date.now()),
    audit(db, user.id, 'wo.material', 'work_order', wo.id, null, { ...row, qty }),
  ]);
  if (!ins.meta.changes) return bad('ვერ დაემატა: შეკვეთა დახურულია ან საწყობში საკმარისი აღარ არის', 409);
  return json(await view(db, wo.id));
}
async function removeMaterial({ env, user, params }) {
  const db = env.DB;
  const wo = await db.prepare('SELECT status FROM fin_work_orders WHERE id = ?').bind(params.id).first();
  if (!wo) return bad('Not found', 404);
  if (wo.status !== 'open') return bad('შეკვეთა დახურულია', 409);
  const r = await db.prepare("DELETE FROM fin_wo_materials WHERE id = ?1 AND wo_id = ?2 AND EXISTS (SELECT 1 FROM fin_work_orders WHERE id = ?2 AND status = 'open')").bind(Number(params.mid), params.id).run();
  if (!r.meta.changes) return bad('Not found', 404);
  await audit(db, user.id, 'wo.material.remove', 'work_order', params.id, { material_id: params.mid }, null).run();
  return json(await view(db, params.id));
}
// Finishing freezes the material costs at their current landed values.
async function finish({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  const db = env.DB;
  const v = await view(db, params.id);
  if (!v) return bad('Not found', 404);
  if (v.work_order.status !== 'open') return bad('უკვე დახურულია', 409);
  const date = b.date || new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  if (!isDate(date)) return bad('არასწორი თარიღი');
  const r = await db.batch([
    db.prepare("UPDATE fin_work_orders SET status = 'done', done_date = ? WHERE id = ? AND status = 'open'").bind(date, v.work_order.id),
    ...v.materials.map((m) => db.prepare("UPDATE fin_wo_materials SET unit_cost_gel = ? WHERE id = ? AND EXISTS (SELECT 1 FROM fin_work_orders WHERE id = ? AND done_date = ?)").bind(m.unit_cost_gel, m.id, v.work_order.id, date)),
    audit(db, user.id, 'wo.done', 'work_order', v.work_order.id, { status: 'open' }, { status: 'done', material_gel: v.material_gel }),
  ]);
  if (!r[0].meta.changes) return bad('უკვე დახურულია', 409);
  return json(await view(db, v.work_order.id));
}
// Finished by mistake: back to production. Nothing is posted when an order is finished, so nothing has to be reversed;
// while it is open the parts follow the purchase's cost again, and finishing it freezes them anew.
async function reopen({ env, user, params }) {
  const wo = await env.DB.prepare('SELECT * FROM fin_work_orders WHERE id = ?').bind(params.id).first();
  if (!wo) return bad('Not found', 404);
  if (wo.sale_id) return bad('შეკვეთა გაყიდვაზეა მიბმული. ჯერ გაყიდვა გააუქმეთ.', 409);
  const r = await env.DB.prepare("UPDATE fin_work_orders SET status = 'open', done_date = NULL WHERE id = ? AND status = 'done' AND sale_id IS NULL").bind(wo.id).run();
  if (!r.meta.changes) return bad('წარმოებაში მხოლოდ დასრულებული, გაუყიდავი შეკვეთა ბრუნდება. განაახლეთ გვერდი.', 409);
  await audit(env.DB, user.id, 'wo.reopen', 'work_order', wo.id, { status: 'done', done_date: wo.done_date }, { status: 'open' }).run();
  return json(await view(env.DB, wo.id));
}
async function cancel({ env, user, params }) {
  const wo = await env.DB.prepare('SELECT * FROM fin_work_orders WHERE id = ?').bind(params.id).first();
  if (!wo) return bad('Not found', 404);
  if (wo.sale_id) return bad('უკვე გაყიდვაზეა მიბმული', 409);
  if (wo.status === 'cancelled') return bad('უკვე გაუქმებულია', 409);
  // Sold in the meantime: nothing changes, and the history must not say it was cancelled.
  const r = await env.DB.prepare("UPDATE fin_work_orders SET status = 'cancelled' WHERE id = ? AND sale_id IS NULL AND status <> 'cancelled'").bind(wo.id).run();
  if (!r.meta.changes) return bad('უკვე გაყიდვაზეა მიბმული ან გაუქმებულია', 409);
  await audit(env.DB, user.id, 'wo.cancel', 'work_order', wo.id, { status: wo.status }, { status: 'cancelled' }).run();
  return json(await view(env.DB, wo.id));
}

export const routes = [
  { method: 'GET', path: '/materials', roles: OA, handler: materials },
  { method: 'PUT', path: '/materials/min', roles: OA, handler: setMin },
  { method: 'GET', path: '/work-orders', roles: OA, handler: list },
  { method: 'POST', path: '/work-orders', roles: OA, handler: create },
  { method: 'GET', path: '/work-orders/:id', roles: OA, handler: get },
  { method: 'PUT', path: '/work-orders/:id', roles: OA, handler: update },
  { method: 'POST', path: '/work-orders/:id/materials', roles: OA, handler: addMaterial },
  { method: 'DELETE', path: '/work-orders/:id/materials/:mid', roles: OA, handler: removeMaterial },
  { method: 'POST', path: '/work-orders/:id/copy', roles: OA, handler: copy },
  { method: 'POST', path: '/work-orders/:id/done', roles: OA, handler: finish },
  { method: 'POST', path: '/work-orders/:id/reopen', roles: OA, handler: reopen },
  { method: 'POST', path: '/work-orders/:id/cancel', roles: OA, handler: cancel },
];
