// The shopping list: tools, equipment, consumables.
import { json, bad, readJson } from '../fin/http.js';
import { parseAmount } from '../fin/money.js';
import { isDate } from '../fin/rates.js';
import { landed, summary } from './cost.js';
import { FOREIGN, listRates, rateMap } from './rates.js';
import { logIfChanged } from './log.js';

export const CATEGORIES = ['weld', 'cut', 'measure', 'hand', 'ppe', 'bench', 'shelf', 'electric', 'consumable', 'safety', 'office'];
export const ZONES = ['metal', 'weld', 'paint', 'plywood', 'shelves', 'assembly', 'safety', 'office', 'gate'];
const SOURCES = ['local', 'china', 'ukraine', 'other'], STATUSES = ['planned', 'ordered', 'transit', 'received'];
const FIELDS = ['name', 'spec', 'category', 'zone', 'qty', 'unit', 'source', 'currency', 'price_minor', 'freight_gel', 'customs_bp', 'vat_bp',
  'price_status', 'price_source', 'price_date', 'status', 'scenario', 'kw', 'phase', 'note'];

const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
const blank = (v) => v === undefined || v === null || String(v).trim() === '';
const text = (v, n) => String(v ?? '').trim().slice(0, n);
const oneOf = (v, list, what) => (list.includes(v) ? v : fail(`${what}: აირჩიეთ სიიდან`));
const money = (v, what) => (blank(v) ? null : parseAmount(typeof v === 'number' ? v : String(v)) ?? fail(`${what}: თანხა არასწორია`));
function number(v, what, max, places) {
  if (blank(v)) return null;
  const s = String(v).replace(/\s/g, '').replace(',', '.');
  const n = Number(s);
  if (!/^\d+(\.\d+)?$/.test(s) || n > max) fail(`${what}: რიცხვი არასწორია`);
  return Math.round(n * 10 ** places) / 10 ** places;
}
const percent = (v, what) => { const n = number(v, what, 100, 2); return n === null ? null : Math.round(n * 100); };

/** A checked row from what the form sent; throws a 400 with the reason. */
export function parseItem(b) {
  const it = {
    name: text(b.name, 160), spec: text(b.spec, 300),
    category: oneOf(b.category, CATEGORIES, 'კატეგორია'), zone: oneOf(b.zone, ZONES, 'ზონა'),
    qty: number(b.qty, 'რაოდენობა', 1e6, 3), unit: text(b.unit, 20),
    source: oneOf(b.source, SOURCES, 'წყარო'), currency: oneOf(b.currency, ['GEL', ...FOREIGN], 'ვალუტა'),
    price_minor: money(b.price, 'ფასი'), freight_gel: money(b.freight, 'ტრანსპორტი'),
    customs_bp: percent(b.customs, 'ბაჟი'), vat_bp: percent(b.vat, 'დღგ'),
    price_status: oneOf(b.price_status, ['unverified', 'verified'], 'ფასის სტატუსი'), price_source: text(b.price_source, 2000), price_date: text(b.price_date, 10) || null,
    status: oneOf(b.status, STATUSES, 'სტატუსი'), scenario: oneOf(Number(b.scenario), [50, 75, 100], 'სცენარი'),
    kw: number(b.kw, 'kW', 1000, 2), phase: blank(b.phase) ? null : oneOf(Number(b.phase), [1, 3], 'ფაზა'), note: text(b.note, 1000),
  };
  if (!it.name || !it.unit) fail('სახელი და ერთეული სავალდებულოა');
  if (!it.qty) fail('რაოდენობა ნულზე მეტი უნდა იყოს');
  if (it.price_date && !isDate(it.price_date)) fail('ფასის თარიღი არასწორია');
  if (it.price_status === 'verified' && it.price_minor === null) fail('დადასტურებულს ფასი უნდა ჰქონდეს');
  return it;
}

async function list({ env }) {
  const rates = await listRates(env.DB), map = rateMap(rates);
  const items = (await env.DB.prepare('SELECT * FROM ent_items ORDER BY sort, name').all()).results.map((r) => ({ ...r, cost: landed(r, map) }));
  return json({ items, rates, summary: summary(items) });
}

const body = async (req) => (await readJson(req)) || fail('მოთხოვნა არასწორია');

async function create({ req, env, user }) {
  const it = parseItem(await body(req)), id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO ent_items (id, ${FIELDS.join(', ')}, sort, updated) VALUES (?, ${FIELDS.map(() => '?').join(', ')}, 10000, ?)`)
      .bind(id, ...FIELDS.map((f) => it[f]), Date.now()),
    logIfChanged(env.DB, user, 'item.create', 'item', id, null, it),
  ]);
  return json({ id });
}

/** Writes `next` only over the version the person was looking at. */
async function write({ env, user, params }, version, action, fields, next) {
  const before = await env.DB.prepare('SELECT * FROM ent_items WHERE id = ?').bind(params.id).first();
  if (!before) return bad('ვერ მოიძებნა', 404);
  const [done] = await env.DB.batch([
    env.DB.prepare(`UPDATE ent_items SET ${fields.map((f) => `${f} = ?`).join(', ')}, version = version + 1, updated = ? WHERE id = ? AND version = ?`)
      .bind(...fields.map((f) => next[f]), Date.now(), params.id, Number(version) || 0),
    logIfChanged(env.DB, user, action, 'item', params.id, before, next),
  ]);
  return done.meta.changes ? json({ ok: true }) : bad('ეს ნივთი ამასობაში შეიცვალა. განაახლეთ გვერდი და თავიდან სცადეთ.', 409);
}
async function update(c) {
  const b = await body(c.req);
  // Once the owner has saved a line it is theirs, no longer our proposal.
  return write(c, b.version, 'item.update', [...FIELDS, 'proposed'], { ...parseItem(b), proposed: 0 });
}
async function archive(c) {
  const b = await body(c.req);
  return write(c, b.version, 'item.archive', ['archived'], { archived: b.archived ? 1 : 0 });
}

export const routes = [
  { method: 'GET', path: '/items', handler: list },
  { method: 'POST', path: '/items', handler: create },
  { method: 'PUT', path: '/items/:id', handler: update },
  { method: 'PUT', path: '/items/:id/archive', handler: archive },
];
