// What is still unknown, and which prices wait for a check. Pure: the same rows the scenarios are made of.
import { active } from './plan.js';

const line = (table, r, tiers) => ({ table, id: r.id, name: r.name, spec: r.spec, grp: r.grp || '', qty: r.qty, unit: r.unit, source: r.source, currency: r.currency, note: r.note,
  price_minor: r.price_minor, price_status: r.price_status, price_source: r.price_source, price_date: r.price_date, version: r.version, total: r.cost.total, missing: r.cost.missing, tiers });

/**
 * `tiers` of an entry: the scenarios it counts in. `bom` rows carry `cost`, like `items`.
 * owner: only the owner can answer; price: lines without a price; check: prices nobody has confirmed, the dearest first.
 */
export function gaps({ settings, products, bom, items, costs, scenarios, floor }) {
  const every = scenarios.map((s) => s.tier), from = (tier) => every.filter((t) => t >= tier);
  const makes = (id) => scenarios.filter((s) => s.units[id] > 0).map((s) => s.tier);
  const lines = [...products.flatMap((p) => active(p, bom).map((l) => line('bom', l, makes(p.id)))), ...items.filter((i) => !i.archived).map((i) => line('items', i, from(i.scenario)))];

  const owner = costs.filter((c) => !c.archived && c.amount_minor === null).map((c) => ({ kind: 'cost', id: c.id, name: c.name, type: c.kind, tiers: from(c.scenario) }));
  for (const p of products) {
    const tiers = makes(p.id), mine = active(p, bom), count = mine.filter((l) => l.qty === null).length;
    if (count || !mine.length) owner.push({ kind: 'qty', id: p.id, name: p.name, count, tiers });
    if (settings['sale_' + p.id] == null) owner.push({ kind: 'sale', id: p.id, name: p.name, tiers });
    if (!p.hours) owner.push({ kind: 'hours', id: p.id, name: p.name, tiers });
  }
  const imports = lines.filter((l) => l.source !== 'local' && l.missing.some((m) => ['freight', 'customs', 'vat'].includes(m)));
  if (imports.length) owner.push({ kind: 'import', count: imports.length, tiers: every.filter((t) => imports.some((l) => l.tiers.includes(t))) });
  if (floor.version === 1) owner.push({ kind: 'building', tiers: every }); // never saved by the owner: still our assumption
  if (floor.gate_mm === null) owner.push({ kind: 'gate', tiers: every });
  for (const s of scenarios) if (!s.confirmed) owner.push({ kind: 'scenario', id: s.tier, tiers: [s.tier] });

  return { owner, price: lines.filter((l) => l.price_minor === null && l.qty !== null),
    check: lines.filter((l) => l.price_minor !== null && l.price_status === 'unverified').sort((a, b) => b.total - a.total) };
}
