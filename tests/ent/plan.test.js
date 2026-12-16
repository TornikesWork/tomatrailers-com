import { describe, it, expect } from 'vitest';
import { planOne, lineFor, active } from '../../src/ent/plan.js';

const line = (o = {}) => ({ id: 'l', product: 'a', variant: '', archived: 0, qty: 1, whole: 1, waste: 0, source: 'local', currency: 'GEL', price_minor: 1000, freight_gel: null, customs_bp: null, vat_bp: null, price_status: 'verified', ...o });
const cost = (o = {}) => ({ kind: 'once', product: '', amount_minor: 10000, scenario: 50, price_status: 'verified', archived: 0, ...o });
const item = (o = {}) => ({ scenario: 50, archived: 0, qty: 1, kw: null, category: 'hand', price_status: 'verified', cost: { total: 100000, missing: [] }, ...o });
const data = (o = {}) => ({ settings: { rent_minor: 250000, deposit_months: 1, reserve_bp: 1500, waste_bp: 1000, load_pct: null }, rates: {},
  products: [{ id: 'a', variants: [], hours: null }, { id: 'b', variants: [], hours: null }], bom: [line()], items: [item()], costs: [], ...o });
const s = (o = {}) => ({ tier: 50, budget_minor: 5000000, rent_months: 4, stock_months: 1, units: { a: 1, b: 0 }, ...o });

describe('a material line', () => {
  it('waste goes on sheets and lengths, never buys a second axle', () => {
    expect(lineFor(line(), 1, 1000, {}, true).total).toBe(1000);
    expect(lineFor(line({ qty: 2, waste: 1 }), 1, 1000, {}, true).total).toBe(3000); // 2.2 sheets: 3 to buy
    expect(lineFor(line({ qty: 2, waste: 1 }), 1, 1000, {}).total).toBe(2200); // but 2.2 in the unit cost
  });
  it('10 sheets with 10% are 11, not 12', () => expect(lineFor(line({ qty: 10, waste: 1 }), 1, 1000, {}, true).total).toBe(11000));
  it('an unknown quantity is missing, not zero', () => expect(lineFor(line({ qty: null }), 3, 1000, {}, true)).toMatchObject({ total: 0, missing: ['qty'] }));
  it('transport grows with the number of units', () => expect(lineFor(line({ freight_gel: 500 }), 3, 0, {}).total).toBe(4500));
  it('only the chosen variants count', () => {
    const bom = [line(), line({ variant: 'x' }), line({ variant: 'y' }), line({ archived: 1 }), line({ product: 'b' })];
    expect(active({ id: 'a', variants: ['x'] }, bom)).toEqual([bom[0], bom[1]]);
  });
});

describe('a scenario', () => {
  it('adds up as in the design: rent and deposit outside the reserve', () => {
    const p = planOne(s(), data({ costs: [cost(), cost({ kind: 'monthly', amount_minor: 20000 }), cost({ kind: 'unit', amount_minor: 3000 })] }));
    // tools 100000 + once 10000 + monthly 20000×4 + stock 1000+3000 = 194000; reserve 29100
    expect(p).toMatchObject({ rent: 1000000, deposit: 250000, reserve: 29100, need: 1473100, left: 3526900, incomplete: 0, unverified: 0 });
    // one unit: material 1000, extra 3000, and the whole month: rent 250000 + 20000
    expect(p.units).toEqual([{ product: 'a', units: 1, material: 1000, extra: 3000, overhead: 270000, total: 274000, incomplete: 0, gaps: { material: 0, extra: 0, overhead: 0 } }]);
    expect(p.rent_per_unit).toBe(250000);
  });
  it('unknown amounts are counted, so the sum is only a minimum', () => {
    const p = planOne(s(), data({ bom: [line({ qty: null, price_status: 'unverified' })], costs: [cost({ kind: 'monthly', amount_minor: null, price_status: 'unverified' })] }));
    expect(p).toMatchObject({ incomplete: 2, unverified: 2 });
    expect(p.units[0].incomplete).toBe(2);
  });
  it('no output: no unit cost and no division by zero', () => {
    expect(planOne(s({ units: {} }), data())).toMatchObject({ units: [], rent_per_unit: null, stock: { total: 0 } });
  });
  it('a product without a material list yet is not a confident number', () => {
    const p = planOne(s({ units: { b: 1 } }), data());
    expect(p.units[0]).toMatchObject({ material: 0, incomplete: 1 });
    expect(p.stock.incomplete).toBe(1);
  });
  it('splits the month by hours only when all are known', () => {
    const products = [{ id: 'a', variants: [], hours: 30 }, { id: 'b', variants: [], hours: 10 }], both = s({ units: { a: 1, b: 1 } });
    expect(planOne(both, data({ products })).units.map((u) => u.overhead)).toEqual([187500, 62500]);
    products[1].hours = null;
    expect(planOne(both, data({ products }))).toMatchObject({ by_hours: false, units: [{ overhead: 125000 }, { overhead: 125000 }] });
  });
  it('later scenarios include the earlier ones, not the other way round', () => {
    const d = data({ items: [item(), item({ scenario: 75 })], costs: [cost({ scenario: 100 })] });
    expect([50, 75, 100].map((tier) => { const p = planOne(s({ tier }), d); return [p.tools.total, p.once.total]; })).toEqual([[100000, 0], [200000, 0], [200000, 10000]]);
  });
  it('power: installed kW, unknown ones counted, load only with a coefficient', () => {
    const items = [item({ kw: 2.5, qty: 2, category: 'cut' }), item({ category: 'weld' }), item()];
    expect(planOne(s(), data({ items })).power).toEqual({ kw: 5, unknown: 1, load: null });
    const d = data({ items }); d.settings.load_pct = 60;
    expect(planOne(s(), d).power.load).toBe(3);
  });
});
