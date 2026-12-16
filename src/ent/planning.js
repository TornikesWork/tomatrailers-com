// Material lists, other costs and scenarios: reading everything at once, and the writes.
import { json } from '../fin/http.js';
import { landed } from './cost.js';
import { planAll, lineFor } from './plan.js';
import { rateMap } from './rates.js';
import { blank, body, fail, money, must, number, oneOf, percent, price, priceStatus, text, TIERS } from './form.js';
import { archiveRoute, insert, update } from './store.js';
import { logIfChanged } from './log.js';

async function load(db) {
  const q = ['SELECT * FROM ent_settings', 'SELECT * FROM ent_products ORDER BY sort', 'SELECT * FROM ent_bom ORDER BY sort, name', 'SELECT * FROM ent_costs ORDER BY sort, name',
    'SELECT * FROM ent_scenarios ORDER BY tier', 'SELECT * FROM ent_items WHERE archived = 0', 'SELECT * FROM ent_rates'];
  const [set, products, bom, costs, scenarios, items, rateRows] = (await db.batch(q.map((s) => db.prepare(s)))).map((r) => r.results);
  const rates = rateMap(rateRows), settings = Object.fromEntries(set.map((r) => [r.key, r.value === '' ? null : Number(r.value)]));
  return { settings, rates, bom, costs, products: products.map((p) => ({ ...p, variants: JSON.parse(p.variants) })),
    scenarios: scenarios.map((s) => ({ ...s, units: JSON.parse(s.units) })), items: items.map((i) => ({ ...i, cost: landed(i, rates) })) };
}

async function show({ env }) {
  const d = await load(env.DB);
  const { settings, products, costs, scenarios } = d;
  return json({ settings, products, costs, scenarios, bom: d.bom.map((l) => ({ ...l, cost: lineFor(l, 1, settings.waste_bp, d.rates) })), plan: planAll(d) });
}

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
  return update(c, 'ent_products', 'product', b.version, { hours: number(b.hours, 'სამუშაო საათები', 10000, 1) || null, variants: JSON.stringify([...new Set(variants)]) });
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
  await env.DB.batch(Object.entries(next).flatMap(([k, v]) => [
    env.DB.prepare('INSERT INTO ent_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value <> excluded.value').bind(k, v === null ? '' : String(v)),
    logIfChanged(env.DB, user, 'setting.update', 'setting', k, null, { value: v }),
  ]));
  return json({ ok: true });
}

export const routes = [
  { method: 'GET', path: '/plan', handler: show },
  ...editor('/bom', 'ent_bom', 'bom', bomRow), ...editor('/costs', 'ent_costs', 'cost', costRow),
  { method: 'PUT', path: '/products/:id', handler: saveProduct },
  { method: 'PUT', path: '/scenarios/:tier', handler: saveScenario },
  { method: 'PUT', path: '/settings', handler: saveSettings },
];
