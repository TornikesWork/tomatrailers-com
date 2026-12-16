// Material lists, other costs and scenarios: reading everything at once, and the writes.
import { json, bad } from '../fin/http.js';
import { landed, withImport } from './cost.js';
import { planAll, lineFor } from './plan.js';
import { gaps } from './gaps.js';
import { rateMap, today } from './rates.js';
import { blank, body, fail, mm, money, must, number, oneOf, percent, price, priceStatus, text, TIERS } from './form.js';
import { archiveRoute, insert, update } from './store.js';
import { logIfChanged } from './log.js';
import { ZONES } from './items.js';

async function load(db) {
  const q = ['SELECT * FROM ent_settings', 'SELECT * FROM ent_products ORDER BY sort', 'SELECT * FROM ent_bom ORDER BY sort, name', 'SELECT * FROM ent_costs ORDER BY sort, name',
    'SELECT * FROM ent_scenarios ORDER BY tier', 'SELECT * FROM ent_items WHERE archived = 0', 'SELECT * FROM ent_rates', 'SELECT * FROM ent_floor'];
  const [set, products, bom, costs, scenarios, items, rateRows, floor] = (await db.batch(q.map((s) => db.prepare(s)))).map((r) => r.results);
  const settings = Object.fromEntries(set.map((r) => [r.key, r.value === '' ? null : Number(r.value)])), rates = withImport(rateMap(rateRows), settings);
  return { settings, rates, bom, costs, floor: { ...floor[0], zones: JSON.parse(floor[0].zones) }, products: products.map((p) => ({ ...p, variants: JSON.parse(p.variants) })),
    scenarios: scenarios.map((s) => ({ ...s, units: JSON.parse(s.units) })), items: items.map((i) => ({ ...i, spots: JSON.parse(i.spots), cost: landed(i, rates) })) };
}

async function show({ env }) {
  const d = await load(env.DB);
  const { settings, products, costs, scenarios } = d;
  return json({ settings, products, costs, scenarios, bom: withCost(d), plan: planAll(d) });
}

async function showFloor({ env }) {
  const d = await load(env.DB);
  return json({ floor: d.floor, products: d.products, items: d.items, plan: planAll(d) });
}

const withCost = (d) => d.bom.map((l) => ({ ...l, cost: lineFor(l, 1, d.settings.waste_bp, d.rates) }));
async function showGaps({ env }) {
  const d = await load(env.DB);
  return json(gaps({ ...d, bom: withCost(d) }));
}

/** Only the price of a line: a new one, which is not confirmed yet, or a yes to the one that is there. */
const priceRoute = (path, table, entity) => ({ method: 'PUT', path: path + '/:id/price', handler: async (c) => {
  const b = await body(c.req);
  if (b.confirm) {
    const r = await c.env.DB.prepare(`SELECT price_minor FROM ${table} WHERE id = ?`).bind(c.params.id).first();
    if (!r) return bad('ვერ მოიძებნა', 404);
    return update(c, table, entity, b.version, { price_status: priceStatus('verified', r.price_minor) }, { action: 'price' });
  }
  return update(c, table, entity, b.version, { price_minor: must(money(b.price, 'ფასი'), 'ფასი'), price_status: 'unverified', price_source: text(b.price_source, 2000), price_date: today() }, { action: 'price' });
} });

const productIds = async (db) => (await db.prepare('SELECT id FROM ent_products').all()).results.map((r) => r.id);

async function bomRow({ env }, b) {
  const row = {
    product: oneOf(b.product, await productIds(env.DB), 'პროდუქტი'), grp: text(b.grp, 80), name: text(b.name, 160), spec: text(b.spec, 300), variant: text(b.variant, 40),
    qty: number(b.qty, 'რაოდენობა', 1e6, 3), unit: text(b.unit, 20), whole: b.whole ? 1 : 0, waste: b.waste ? 1 : 0, approx: b.approx ? 1 : 0, ...price(b), note: text(b.note, 1000),
  };
  if (!row.name || !row.unit || !row.grp) fail('ჯგუფი, სახელი და ერთეული სავალდებულოა');
  if (row.qty === 0) fail('რაოდენობა ნულზე მეტი უნდა იყოს; თუ არ იცით, ცარიელი დატოვეთ');
  return row;
}
async function costRow({ env }, b) {
  const amount_minor = money(b.amount, 'თანხა'), kind = oneOf(b.kind, ['once', 'monthly', 'unit'], 'ტიპი');
  const row = { name: text(b.name, 160), kind, product: kind !== 'unit' || blank(b.product) ? '' : oneOf(b.product, await productIds(env.DB), 'პროდუქტი'),
    amount_minor, scenario: oneOf(Number(b.scenario), TIERS, 'სცენარი'), price_status: priceStatus(b.price_status, amount_minor), note: text(b.note, 1000) };
  if (!row.name) fail('დასახელება სავალდებულოა');
  return row;
}
const editor = (path, table, entity, parse) => [
  { method: 'POST', path, handler: async (c) => { const id = crypto.randomUUID(); await insert(c, table, entity, { id, ...(await parse(c, await body(c.req))), sort: 10000 }); return json({ id }); } },
  { method: 'PUT', path: path + '/:id', handler: async (c) => { const b = await body(c.req); return update(c, table, entity, b.version, await parse(c, b)); } },
  archiveRoute(path, table, entity),
];

async function saveProduct(c) {
  const b = await body(c.req);
  const known = (await c.env.DB.prepare("SELECT DISTINCT variant FROM ent_bom WHERE product = ? AND variant <> ''").bind(c.params.id).all()).results.map((r) => r.variant);
  const variants = (Array.isArray(b.variants) ? b.variants : fail('ვერსია არასწორია')).map((v) => oneOf(v, known, 'ვერსია'));
  // Gravel and off-road exclude each other: both would put two axles on one trailer.
  if (new Set(variants.filter((v) => !v.startsWith('ოფც'))).size > 1) fail('ვერსია: აირჩიეთ ერთი ძირითადი ვერსია');
  return update(c, 'ent_products', 'product', b.version, { hours: number(b.hours, 'სამუშაო საათები', 10000, 1) || null, variants: JSON.stringify([...new Set(variants)]),
    l_mm: mm(b.l_mm, 'სიგრძე'), w_mm: mm(b.w_mm, 'სიგანე') });
}

async function saveScenario(c) {
  const b = await body(c.req), units = {};
  for (const id of await productIds(c.env.DB)) units[id] = number(b.units?.[id], 'გამოშვება', 1000, 2) ?? 0;
  return update(c, 'ent_scenarios', 'scenario', b.version, {
    budget_minor: must(money(b.budget, 'ბიუჯეტი'), 'ბიუჯეტი'), rent_months: must(number(b.rent_months, 'ქირის თვეები', 60, 1), 'ქირის თვეები'),
    stock_months: must(number(b.stock_months, 'მასალის მარაგი', 24, 1), 'მასალის მარაგი'), units: JSON.stringify(units), confirmed: b.confirmed ? 1 : 0,
  }, { key: 'tier' });
}

async function saveSettings({ req, env, user }) {
  const b = await body(req);
  const next = { rent_minor: must(money(b.rent, 'ქირა'), 'ქირა'), deposit_months: must(number(b.deposit_months, 'დეპოზიტი', 24, 1), 'დეპოზიტი'),
    reserve_bp: must(percent(b.reserve, 'რეზერვი'), 'რეზერვი'), waste_bp: must(percent(b.waste, 'დანაკარგი'), 'დანაკარგი'), load_pct: number(b.load, 'ერთდროულობა', 100, 0) };
  for (const [k, what] of [['freight', 'ტრანსპორტი'], ['customs', 'ბაჟი'], ['vat', 'დღგ']]) if (b['imp_' + k] !== undefined) next[`imp_${k}_bp`] = percent(b['imp_' + k], what);
  for (const id of await productIds(env.DB)) if (b['sale_' + id] !== undefined) next['sale_' + id] = money(b['sale_' + id], 'გასაყიდი ფასი');
  await env.DB.batch(Object.entries(next).flatMap(([k, v]) => [
    env.DB.prepare('INSERT INTO ent_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value <> excluded.value').bind(k, v === null ? '' : String(v)),
    logIfChanged(env.DB, user, 'setting.update', 'setting', k, null, { value: v }),
  ]));
  return json({ ok: true });
}

async function saveFloor(c) {
  const b = await body(c.req), size = (v, what) => must(mm(v, what), what);
  const l_mm = size(b.l_mm, 'შენობის სიგრძე'), w_mm = size(b.w_mm, 'შენობის სიგანე'), zones = {};
  for (const z of ZONES) {
    const r = b.zones?.[z];
    if (!Array.isArray(r) || r.length !== 4) fail('ზონა არასწორია');
    const [x, y, w, h] = r.map((v) => must(number(v, 'ზონა', 100000, 0), 'ზონა'));
    if (!w || !h) fail('ზონის სიგრძე და სიგანე ნულზე მეტი უნდა იყოს');
    if (x + w > l_mm || y + h > w_mm) fail('ზონა შენობას სცდება');
    zones[z] = [x, y, w, h];
  }
  return update({ ...c, params: { id: 'main' } }, 'ent_floor', 'floor', b.version, { l_mm, w_mm, gate_mm: mm(b.gate_mm, 'ჭიშკარი'), zones: JSON.stringify(zones) });
}

/** Where the pieces of one line stand; null for a piece means "place it by itself". */
async function saveSpots(c) {
  const b = await body(c.req), at = (v) => Number.isInteger(v) && v >= 0 && v <= 100000;
  const ok = (s) => s === null || (Array.isArray(s) && s.length === 3 && at(s[0]) && at(s[1]) && (s[2] === 0 || s[2] === 1));
  if (!Array.isArray(b.spots) || b.spots.length > 50 || !b.spots.every(ok)) fail('ადგილი არასწორია');
  return update(c, 'ent_items', 'item', b.version, { spots: JSON.stringify(b.spots) }, { action: 'move' });
}

export const routes = [
  { method: 'GET', path: '/floor', handler: showFloor },
  { method: 'PUT', path: '/floor', handler: saveFloor },
  { method: 'PUT', path: '/items/:id/spots', handler: saveSpots },
  { method: 'GET', path: '/plan', handler: show },
  { method: 'GET', path: '/gaps', handler: showGaps },
  priceRoute('/bom', 'ent_bom', 'bom'), priceRoute('/items', 'ent_items', 'item'),
  ...editor('/bom', 'ent_bom', 'bom', bomRow), ...editor('/costs', 'ent_costs', 'cost', costRow),
  { method: 'PUT', path: '/products/:id', handler: saveProduct },
  { method: 'PUT', path: '/scenarios/:tier', handler: saveScenario },
  { method: 'PUT', path: '/settings', handler: saveSettings },
];
