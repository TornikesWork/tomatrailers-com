// The shopping list: tools, equipment, consumables.
import { json } from '../fin/http.js';
import { landed, summary, withImport } from './cost.js';
import { listRates, rateMap } from './rates.js';
import { blank, body, fail, mm, number, oneOf, price, text, TIERS } from './form.js';
import { archiveRoute, insert, update } from './store.js';

export const CATEGORIES = ['weld', 'cut', 'measure', 'hand', 'ppe', 'bench', 'shelf', 'electric', 'consumable', 'safety', 'office'];
export const ZONES = ['metal', 'weld', 'paint', 'plywood', 'shelves', 'assembly', 'safety', 'office', 'gate'];
const STATUSES = ['planned', 'ordered', 'transit', 'received'];

/** A checked row from what the form sent; throws a 400 with the reason. */
export function parseItem(b) {
  const it = {
    name: text(b.name, 160), spec: text(b.spec, 300),
    category: oneOf(b.category, CATEGORIES, 'კატეგორია'), zone: oneOf(b.zone, ZONES, 'ზონა'),
    qty: number(b.qty, 'რაოდენობა', 1e6, 3), unit: text(b.unit, 20),
    ...price(b),
    status: oneOf(b.status, STATUSES, 'სტატუსი'), scenario: oneOf(Number(b.scenario), TIERS, 'სცენარი'),
    kw: number(b.kw, 'kW', 1000, 2), phase: blank(b.phase) ? null : oneOf(Number(b.phase), [1, 3], 'ფაზა'), note: text(b.note, 1000),
    floor: b.floor ? 1 : 0, l_mm: mm(b.l_mm, 'სიგრძე'), w_mm: mm(b.w_mm, 'სიგანე'),
  };
  if (!it.name || !it.unit) fail('სახელი და ერთეული სავალდებულოა');
  if (!it.qty) fail('რაოდენობა ნულზე მეტი უნდა იყოს');
  return it;
}

async function list({ env }) {
  const rates = await listRates(env.DB), general = (await env.DB.prepare("SELECT key, value FROM ent_settings WHERE key LIKE 'imp_%' AND value <> ''").all()).results,
    map = withImport(rateMap(rates), Object.fromEntries(general.map((r) => [r.key, Number(r.value)])));
  const items = (await env.DB.prepare('SELECT * FROM ent_items ORDER BY sort, name').all()).results.map((r) => ({ ...r, cost: landed(r, map) }));
  return json({ items, rates, summary: summary(items) });
}

async function create(c) {
  const id = crypto.randomUUID();
  await insert(c, 'ent_items', 'item', { id, ...parseItem(await body(c.req)), sort: 10000 });
  return json({ id });
}
async function save(c) {
  const b = await body(c.req);
  // Once the owner has saved a line it is theirs, no longer our proposal.
  return update(c, 'ent_items', 'item', b.version, { ...parseItem(b), proposed: 0 });
}

export const routes = [
  { method: 'GET', path: '/items', handler: list },
  { method: 'POST', path: '/items', handler: create },
  { method: 'PUT', path: '/items/:id', handler: save },
  archiveRoute('/items', 'ent_items', 'item'),
];
