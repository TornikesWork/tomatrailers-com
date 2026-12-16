// The planning app's own exchange rates (finance keeps its own by date; this must not write there).
import { json, bad, readJson } from '../fin/http.js';
import { NBG_URL, parseRateMicro } from '../fin/rates.js';
import { logIfChanged } from './log.js';

export const FOREIGN = ['USD', 'EUR', 'CNY', 'UAH'];
export const today = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); // Tbilisi

export const listRates = async (db) => (await db.prepare('SELECT * FROM ent_rates ORDER BY currency').all()).results;
export const rateMap = (rows) => Object.fromEntries(rows.map((r) => [r.currency, r.rate_micro]));

const save = (db, user, currency, micro, date, source) => [
  db.prepare('INSERT INTO ent_rates (currency, rate_micro, date, source) VALUES (?,?,?,?) ON CONFLICT(currency) DO UPDATE SET rate_micro = excluded.rate_micro, date = excluded.date, source = excluded.source')
    .bind(currency, micro, date, source),
  logIfChanged(db, user, 'rate.set', 'rate', currency, null, { rate_micro: micro, date, source }),
];

/** [currency, GEL per unit ×1e6] from the National Bank's answer. */
export function fromNbg(data) {
  const list = (Array.isArray(data) ? data[0]?.currencies : null) || [];
  return list.flatMap((c) => {
    const micro = FOREIGN.includes(c?.code) && Number(c.quantity) > 0 ? parseRateMicro(c.rate) : null;
    return micro ? [[c.code, Math.round(micro / Number(c.quantity))]] : [];
  });
}

/** Today's official rates; [] when the bank does not answer. */
async function official(date) {
  try {
    const r = await fetch(`${NBG_URL}?date=${date}`);
    return r.ok ? fromNbg(await r.json()) : [];
  } catch { return []; }
}

async function refresh({ env, user }) {
  const date = today(), found = await official(date);
  if (!found.length) return bad('ეროვნული ბანკიდან კურსი ვერ მოვიდა. ძველი კურსი დარჩა; შეგიძლიათ ხელით ჩაწეროთ.', 502);
  await env.DB.batch(found.flatMap(([c, micro]) => save(env.DB, user, c, micro, date, 'nbg')));
  return json({ rates: await listRates(env.DB) });
}

/** The daily run. A rate typed by hand stays until the owner presses the refresh button; a failure leaves the old rates. */
export async function dailyRates(env) {
  const date = today(), manual = (await listRates(env.DB)).filter((r) => r.source === 'manual').map((r) => r.currency);
  const found = (await official(date)).filter(([c]) => !manual.includes(c));
  if (found.length) await env.DB.batch(found.flatMap(([c, micro]) => save(env.DB, { id: 'daily' }, c, micro, date, 'nbg')));
}

async function put({ req, env, user, params }) {
  const micro = parseRateMicro((await readJson(req))?.rate);
  if (!FOREIGN.includes(params.currency) || !micro) return bad('კურსი არასწორია');
  await env.DB.batch(save(env.DB, user, params.currency, micro, today(), 'manual'));
  return json({ rates: await listRates(env.DB) });
}

export const routes = [
  { method: 'GET', path: '/rates', handler: async ({ env }) => json({ rates: await listRates(env.DB) }) },
  { method: 'POST', path: '/rates/refresh', handler: refresh },
  { method: 'PUT', path: '/rates/:currency', handler: put },
];
