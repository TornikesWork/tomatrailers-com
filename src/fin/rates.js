import { json, bad, readJson } from './http.js';
import { CURRENCIES } from './money.js';
import { audit } from './audit.js';

// NBG official rates JSON. Endpoint shape taken from public client code
// (e.g. github.com/obalunenko/georgia-tax-calculator pkg/nbggovge): an array with
// { date, currencies: [{ code, quantity, rate, rateFormated }] }; rate is GEL per `quantity` units.
// TODO verify against nbg.gov.ge before relying on it; manual rates always override.
export const NBG_URL = 'https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/';
export const isDate = (d) => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(d + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().slice(0, 10) === d; // rejects 2026-02-30 etc.
};

// "2.7" / "2,6543" → GEL per unit × 1e6 (integer), null if invalid or <= 0.
export function parseRateMicro(input) {
  const s = String(input ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [i, d = ''] = s.split('.');
  const v = Number(i) * 1e6 + Number((d + '000000').slice(0, 6));
  return v > 0 ? v : null;
}

const toMicro = (rate, qty) => {
  const r = parseRateMicro(String(rate));
  const q = Number(qty) || 1;
  return r ? Math.round(r / q) : null;
};

export async function getRate(db, date, currency, fetchFn = fetch, now = Date.now()) {
  if (currency === 'GEL') return 1_000_000;
  if (!CURRENCIES.includes(currency) || !isDate(date)) return null;
  const cached = await db.prepare('SELECT rate_micro FROM fin_rates WHERE date = ? AND currency = ?').bind(date, currency).first();
  if (cached) return cached.rate_micro;
  let data;
  try {
    const r = await fetchFn(NBG_URL + '?date=' + date);
    if (!r.ok) return null;
    data = await r.json();
  } catch {
    return null;
  }
  const list = (Array.isArray(data) ? data[0]?.currencies : data?.currencies) || [];
  const stmts = [];
  let found = null;
  for (const c of list) {
    if (!CURRENCIES.includes(c?.code) || c.code === 'GEL') continue;
    const micro = toMicro(c.rate ?? c.rateFormated, c.quantity);
    if (!micro) continue;
    stmts.push(db.prepare("INSERT OR IGNORE INTO fin_rates (date, currency, rate_micro, source) VALUES (?,?,?,'nbg')").bind(date, c.code, micro));
    if (c.code === currency) found = micro;
  }
  // For a day that has not come yet NBG answers with the latest rate. Use it, but do not store it as that day's official rate.
  if (stmts.length && date <= new Date(now + 4 * 3600e3).toISOString().slice(0, 10)) await db.batch(stmts);
  return found;
}

export async function setManualRate(db, date, currency, rateMicro) {
  await db.prepare(
    "INSERT INTO fin_rates (date, currency, rate_micro, source) VALUES (?,?,?,'manual') ON CONFLICT(date, currency) DO UPDATE SET rate_micro = excluded.rate_micro, source = 'manual'"
  ).bind(date, currency, rateMicro).run();
}

async function putRate({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const micro = parseRateMicro(b.rate);
  if (!isDate(b.date) || !CURRENCIES.includes(b.currency) || b.currency === 'GEL' || !micro) return bad('არასწორი თარიღი, ვალუტა ან კურსი');
  await setManualRate(env.DB, b.date, b.currency, micro);
  await audit(env.DB, user.id, 'rate.set', 'rate', b.date + ':' + b.currency, null, { date: b.date, currency: b.currency, rate_micro: micro }).run();
  return json({ ok: true, rate_micro: micro });
}

async function getRateRoute({ req, env }) {
  const u = new URL(req.url);
  const micro = await getRate(env.DB, u.searchParams.get('date'), u.searchParams.get('currency'));
  return micro ? json({ rate_micro: micro }) : bad('კურსი ვერ მოიძებნა', 404);
}

export const routes = [
  { method: 'PUT', path: '/rates', roles: ['owner', 'accountant'], handler: putRate },
  { method: 'GET', path: '/rates', roles: ['owner', 'accountant'], handler: getRateRoute },
];
