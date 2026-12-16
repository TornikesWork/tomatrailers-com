import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, E, fakeGoogle, google, reader, hit } from './helpers.js';
import { planOne } from '../../src/ent/plan.js';
import { landed, withImport } from '../../src/ent/cost.js';

let owner;
beforeEach(async () => { await fakeGoogle(); owner = (await google('owner')).cookie; });
afterEach(() => vi.restoreAllMocks());
const send = (method, path, body, cookie = owner) => hit('/api/ent' + path, { method, body: JSON.stringify(body), headers: { cookie, origin: E, 'content-type': 'application/json' } });
const get = async (path, cookie = owner) => (await hit('/api/ent' + path, { headers: { cookie } })).json();
const settings = { rent: '2500', deposit_months: '1', reserve: '15', waste: '10', load: '' };

describe('what is missing', () => {
  it('names every line that keeps a scenario from being exact', async () => {
    const g = await get('/gaps'), { plan, bom } = await get('/plan');
    const at50 = (list) => list.filter((x) => x.tiers.includes(50));
    expect(at50(g.price).length).toBeGreaterThan(50);
    expect(g.price.every((l) => l.price_minor === null)).toBe(true);
    expect(g.check.every((l) => l.price_minor !== null && l.price_status === 'unverified')).toBe(true);
    expect(g.check.map((l) => l.total)).toEqual(g.check.map((l) => l.total).sort((a, b) => b - a));
    // Cargo is not made in the first scenario, and an option that is off counts nowhere.
    expect(at50(g.owner).some((o) => o.id === 'cargo')).toBe(false);
    expect(g.owner.find((o) => o.kind === 'qty')).toMatchObject({ id: 'cargo', tiers: [75, 100] });
    const off = bom.find((l) => l.variant === 'ოფროუდი');
    expect(g.price.some((l) => l.id === off.id)).toBe(false);
    expect(plan['50'].tools.incomplete).toBeLessThanOrEqual(at50([...g.price, ...g.check]).filter((l) => l.table === 'items' && l.missing.length).length);
    for (const kind of ['cost', 'sale', 'hours', 'building', 'gate', 'scenario']) expect(g.owner.some((o) => o.kind === kind), kind).toBe(true);
  });
  it('an answer leaves the list', async () => {
    const c = (await get('/gaps')).owner.find((o) => o.kind === 'cost' && o.type === 'unit');
    await send('PUT', '/costs/' + c.id, { name: c.name, kind: 'unit', amount: '300', scenario: '50', price_status: 'unverified', version: 1 });
    await send('PUT', '/settings', { ...settings, sale_teardrop: '30000' });
    const { owner: left } = await get('/gaps');
    expect(left.some((o) => o.id === c.id)).toBe(false);
    expect(left.filter((o) => o.kind === 'sale').map((o) => o.id)).toEqual(['cargo']);
  });
  it('a reader sees it', async () => expect((await get('/gaps', await reader())).price.length).toBeGreaterThan(0));
});

describe('only the price of a line', () => {
  const first = async (key) => (await get('/gaps'))[key].find((l) => l.table === 'bom' && l.source === 'local');
  it('a new price is unverified and dated; the rest of the line stays', async () => {
    const l = await first('price'), was = (await get('/plan')).bom.find((x) => x.id === l.id);
    expect((await send('PUT', `/bom/${l.id}/price`, { version: l.version, price: '12,50', price_source: 'მაღაზია' })).status).toBe(200);
    const now = (await get('/plan')).bom.find((x) => x.id === l.id);
    expect(now).toMatchObject({ price_minor: 1250, price_status: 'unverified', price_source: 'მაღაზია', qty: was.qty, name: was.name, waste: was.waste, source: 'local' });
    expect(now.price_date).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect((await send('PUT', `/bom/${l.id}/price`, { version: l.version, price: '1' })).status).toBe(409);
  });
  it('a yes confirms it; there is nothing to confirm without a price', async () => {
    const c = await first('check'), p = await first('price');
    expect((await send('PUT', `/bom/${c.id}/price`, { version: c.version, confirm: true })).status).toBe(200);
    expect((await get('/gaps')).check.some((l) => l.id === c.id)).toBe(false);
    expect((await send('PUT', `/bom/${p.id}/price`, { version: p.version, confirm: true })).status).toBe(400);
    expect((await send('PUT', '/bom/nope/price', { version: 1, confirm: true })).status).toBe(404);
  });
  it('an empty or wrong price and a reader are refused', async () => {
    const l = await first('price');
    for (const price of ['', 'x', '-1']) expect((await send('PUT', `/bom/${l.id}/price`, { version: l.version, price })).status, price).toBe(400);
    expect((await send('PUT', `/bom/${l.id}/price`, { version: l.version, price: '1' }, await reader())).status).toBe(403);
  });
  it('works for the shopping list too', async () => {
    const l = (await get('/gaps')).price.find((x) => x.table === 'items');
    expect((await send('PUT', `/items/${l.id}/price`, { version: l.version, price: '99' })).status).toBe(200);
    expect((await get('/items')).items.find((x) => x.id === l.id)).toMatchObject({ price_minor: 9900, name: l.name });
  });
});

describe('profit of a month', () => {
  const line = (product, price_minor) => ({ id: product, product, variant: '', archived: 0, qty: 1, whole: 1, waste: 0, source: 'local', currency: 'GEL', price_minor, price_status: 'verified' });
  const run = (sale, units, bom = [line('a', 100000), line('b', 50000)]) => planOne({ tier: 50, budget_minor: 1e7, rent_months: 1, stock_months: 1, units },
    { settings: { rent_minor: 250000, deposit_months: 1, reserve_bp: 0, waste_bp: 0, load_pct: null, ...sale }, rates: {}, products: ['a', 'b'].map((id) => ({ id, variants: [], hours: null })), bom, items: [], costs: [] }).profit;
  it('sale minus material minus the month, and how many pay for the month', () => {
    expect(run({ sale_a: 200000 }, { a: 4 })).toMatchObject({ month: 150000, breakeven: 3, incomplete: 0 }); // 250000 / 100000 = 2.5
    expect(run({ sale_a: 225000 }, { a: 2 })).toMatchObject({ month: 0, breakeven: 2 });
    expect(run({ sale_a: 200000, sale_b: 60000 }, { a: 1, b: 1 })).toMatchObject({ month: -140000, breakeven: 5 }); // 110000 for two
  });
  it('no price, no profit; a price under the material has no break-even', () => {
    expect(run({}, { a: 1 })).toBeNull();
    expect(run({ sale_a: 200000 }, { a: 1, b: 1 })).toBeNull();
    expect(run({ sale_a: 90000 }, { a: 1 }).breakeven).toBeNull();
  });
  it('an unknown material makes it incomplete', () => expect(run({ sale_a: 200000 }, { a: 1 }, [line('a', null)]).incomplete).toBe(1));
  it('the prices are saved, and leaving them out keeps them', async () => {
    expect((await send('PUT', '/settings', { ...settings, sale_teardrop: '30 000' })).status).toBe(200);
    await send('PUT', '/settings', settings);
    const d = await get('/plan');
    expect(d.settings.sale_teardrop).toBe(3000000);
    expect(d.plan['50'].profit.incomplete).toBeGreaterThan(0);
    expect(d.plan['75'].profit).toBeNull(); // cargo has no price
    await send('PUT', '/settings', { ...settings, sale_teardrop: '' });
    expect((await get('/plan')).settings.sale_teardrop).toBeNull();
  });
});

describe('general import percents', () => {
  it('fill only what a line does not have itself', () => {
    const r = withImport({ USD: 2_000_000 }, { imp_freight_bp: 2000, imp_customs_bp: 500, imp_vat_bp: 1800 });
    const l = { qty: 1, price_minor: 10000, currency: 'USD', source: 'china', freight_gel: null, customs_bp: null, vat_bp: null };
    // goods 20000, freight 4000, customs 5% of 24000 = 1200, VAT 18% of 25200 = 4536
    expect(landed(l, r)).toMatchObject({ goods: 20000, freight: 4000, customs: 1200, vat: 4536, total: 29736, missing: [], assumed: ['freight', 'customs', 'vat'] });
    expect(landed({ ...l, freight_gel: 1000, customs_bp: 0, vat_bp: 0 }, r)).toMatchObject({ total: 21000, missing: [], assumed: [] });
    expect(landed({ ...l, source: 'local' }, r)).toMatchObject({ total: 20000, assumed: [] });
    expect(landed({ ...l, price_minor: null }, r)).toMatchObject({ total: 0, missing: ['price'] });
    expect(landed(l, withImport({ USD: 2_000_000 }, { imp_vat_bp: 1800 })).missing).toEqual(['freight', 'customs']);
  });
  it('saved once, they reach the plan, the shopping list and the list of gaps; empty by default', async () => {
    await send('PUT', '/rates/USD', { rate: '2,6' });
    const l = (await get('/gaps')).price.find((x) => x.table === 'items' && x.source === 'china');
    await send('PUT', `/items/${l.id}/price`, { version: l.version, price: '10' });
    const item = async () => (await get('/items')).items.find((x) => x.id === l.id).cost;
    const before = (await get('/plan')).plan['100'];
    expect((await item()).missing).toContain('vat');
    expect((await get('/gaps')).owner.find((o) => o.kind === 'import').count).toBeGreaterThan(0);
    expect((await send('PUT', '/settings', { ...settings, imp_freight: '25', imp_customs: '0', imp_vat: '18' })).status).toBe(200);
    expect((await item()).missing).toEqual([]);
    const after = (await get('/plan')).plan['100'];
    expect(after.incomplete).toBeLessThan(before.incomplete);
    expect(after.need).toBeGreaterThan(before.need);
    expect((await get('/gaps')).owner.some((o) => o.kind === 'import')).toBe(false);
    expect((await send('PUT', '/settings', { ...settings, imp_vat: '101' })).status).toBe(400);
  });
});
