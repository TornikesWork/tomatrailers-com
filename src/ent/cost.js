// Landed cost of a line, in tetri. An empty field is unknown: it is named in `missing`, and the total is then a minimum.
import { toGelMinor } from '../fin/money.js';

const share = (amount, bp) => Math.round((amount * bp) / 10000);

/** `rates`: { USD: rate_micro, ... }. The local price is final; an import also needs transport, customs and VAT. */
export function landed(item, rates) {
  const missing = [];
  const rate = item.currency === 'GEL' ? 1_000_000 : rates[item.currency];
  if (item.qty == null) missing.push('qty');
  if (item.price_minor == null) missing.push('price');
  if (!rate) missing.push('rate');
  const goods = item.qty == null || item.price_minor == null || !rate ? 0 : toGelMinor(Math.round(item.qty * item.price_minor), rate);
  const freight = item.freight_gel ?? 0;
  let customs = 0, vat = 0;
  if (item.source !== 'local') {
    for (const [k, name] of [['freight_gel', 'freight'], ['customs_bp', 'customs'], ['vat_bp', 'vat']]) if (item[k] == null) missing.push(name);
    customs = share(goods + freight, item.customs_bp ?? 0);
    vat = share(goods + freight + customs, item.vat_bp ?? 0);
  }
  const total = goods + freight + customs + vat;
  return { goods, freight, customs, vat, total, unit: item.qty ? Math.round(total / item.qty) : 0, missing };
}

/** What each scenario buys: 75 includes 50, 100 includes all. `rows` carry `cost` from landed(). */
export function summary(rows) {
  return Object.fromEntries([50, 75, 100].map((tier) => {
    const mine = rows.filter((r) => !r.archived && r.scenario <= tier);
    return [tier, {
      total: mine.reduce((s, r) => s + r.cost.total, 0), lines: mine.length,
      incomplete: mine.filter((r) => r.cost.missing.length).length,
      unverified: mine.filter((r) => r.price_status !== 'verified').length,
    }];
  }));
}
