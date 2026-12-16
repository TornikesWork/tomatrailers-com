// The arithmetic of the scenarios. Pure: rows in, tetri out. Unknown values are counted in `incomplete`, and the sum is then a minimum.
import { landed } from './cost.js';

const TIERS = [50, 75, 100];
const round3 = (n) => Math.round(n * 1000) / 1000; // 10 × 1.1 is 11.000000000000002, which must not round up to 12

/** Lines of a product that count now: the common ones and the chosen variants. */
export const active = (product, bom) => bom.filter((l) => !l.archived && l.product === product.id && (!l.variant || product.variants.includes(l.variant)));

/** The line for `n` units. Waste goes on sheets and lengths only; `buy` rounds up to what can be bought. */
export function lineFor(line, n, wasteBp, rates, buy = false) {
  let qty = line.qty == null ? null : round3(line.qty * n * (line.waste ? 1 + wasteBp / 10000 : 1));
  if (buy && line.whole && qty != null) qty = Math.ceil(qty);
  return landed({ ...line, qty, freight_gel: line.freight_gel == null ? null : Math.round(line.freight_gel * n) }, rates);
}

const tally = () => ({ total: 0, incomplete: 0, unverified: 0 });
const add = (t, amount, missing, unverified) => { t.total += amount; t.incomplete += missing ? 1 : 0; t.unverified += unverified ? 1 : 0; return t; };
const addCost = (t, c, n = 1) => add(t, Math.round((c.amount_minor ?? 0) * n), c.amount_minor == null, c.price_status !== 'verified');
const materials = (lines, n, waste, rates, buy) => lines.reduce((t, l) => { const c = lineFor(l, n, waste, rates, buy); return add(t, c.total, c.missing.length, l.price_status !== 'verified'); }, { ...tally(), incomplete: lines.length ? 0 : 1 }); // no list at all is unknown, not free

export function planOne(s, { settings, products, bom, items, costs, rates }) {
  const waste = settings.waste_bp, mine = (c) => !c.archived && c.scenario <= s.tier;
  const of = (kind) => costs.filter((c) => mine(c) && c.kind === kind);
  const rent = Math.round(settings.rent_minor * s.rent_months), deposit = Math.round(settings.rent_minor * settings.deposit_months);

  const tools = items.filter(mine).reduce((t, i) => add(t, i.cost.total, i.cost.missing.length, i.price_status !== 'verified'), tally());
  const once = of('once').reduce((t, c) => addCost(t, c), tally());
  const perMonth = of('monthly').reduce((t, c) => addCost(t, c), tally());
  const monthly = { ...perMonth, total: Math.round(perMonth.total * s.rent_months) };

  const made = products.map((p) => ({ p, units: s.units[p.id] || 0, lines: active(p, bom) })).filter((x) => x.units > 0);
  const stock = tally();
  for (const { p, units, lines } of made) {
    const n = units * s.stock_months;
    if (!n) continue;
    const m = materials(lines, n, waste, rates, true);
    stock.total += m.total; stock.incomplete += m.incomplete; stock.unverified += m.unverified;
    for (const c of of('unit')) if (!c.product || c.product === p.id) addCost(stock, c, n);
  }

  // The reserve covers what may turn out dearer; the rent and its deposit are agreed.
  const base = tools.total + once.total + monthly.total + stock.total;
  const reserve = Math.round((base * settings.reserve_bp) / 10000);
  const need = rent + deposit + base + reserve;

  // Every monthly cost with the rent, shared out by working hours; equally while any of the hours is unknown.
  const overhead = settings.rent_minor + perMonth.total;
  const byHours = made.length > 0 && made.every((x) => x.p.hours > 0);
  const weight = made.reduce((t, x) => t + x.units * (byHours ? x.p.hours : 1), 0);
  const units = made.map(({ p, units: n, lines }) => {
    const m = materials(lines, 1, waste, rates), extra = of('unit').filter((c) => !c.product || c.product === p.id).reduce((t, c) => addCost(t, c), tally());
    const share = Math.round((overhead * (byHours ? p.hours : 1)) / weight);
    return { product: p.id, units: n, material: m.total, extra: extra.total, overhead: share, total: m.total + extra.total + share,
      incomplete: m.incomplete + extra.incomplete + perMonth.incomplete, gaps: { material: m.incomplete, extra: extra.incomplete, overhead: perMonth.incomplete } };
  });
  const count = made.reduce((t, x) => t + x.units, 0);
  const profit = earn(units, overhead, settings);
  const parts = [tools, once, monthly, stock];
  return {
    tier: s.tier, budget: s.budget_minor, rent, deposit, tools, once, monthly, stock, reserve, need, left: s.budget_minor - need,
    incomplete: parts.reduce((t, x) => t + x.incomplete, 0), unverified: parts.reduce((t, x) => t + x.unverified, 0),
    by_hours: byHours, units, profit, rent_per_unit: count ? Math.round(settings.rent_minor / count) : null, power: power(items.filter(mine), settings.load_pct),
  };
}
export const planAll = (data) => Object.fromEntries(TIERS.map((t) => [t, planOne(data.scenarios.find((s) => s.tier === t), data)]));

/** A month of selling everything that is made, at the owner's prices without VAT. null: a price is not set yet. */
function earn(units, overhead, settings) {
  const price = (u) => settings['sale_' + u.product];
  if (!units.length || units.some((u) => price(u) == null)) return null;
  const margins = units.map((u) => ({ product: u.product, sale: price(u), margin: price(u) - u.material - u.extra }));
  const month = units.reduce((t, u, i) => t + Math.round(u.units * margins[i].margin), 0), count = units.reduce((t, u) => t + u.units, 0);
  // How many a month, in the same mix, pay for the month itself.
  return { margins, month: month - overhead, breakeven: month > 0 ? Math.ceil((overhead * count) / month - 1e-9) : null, incomplete: units.reduce((t, u) => t + u.gaps.material + u.gaps.extra, 0) + units[0].gaps.overhead };
}

const POWERED = ['weld', 'cut', 'electric'];
/** Installed kW. The working load only with the owner's own coefficient. */
function power(items, loadPct) {
  const kw = round3(items.reduce((t, i) => t + (i.kw || 0) * i.qty, 0));
  return { kw, unknown: items.filter((i) => i.kw == null && POWERED.includes(i.category)).length, load: loadPct == null ? null : round3((kw * loadPct) / 100) };
}
