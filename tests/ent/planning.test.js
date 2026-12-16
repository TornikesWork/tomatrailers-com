import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, E, fakeGoogle, google, reader, hit } from './helpers.js';

let owner;
beforeEach(async () => { await fakeGoogle(); owner = (await google('owner')).cookie; });
afterEach(() => vi.restoreAllMocks());
const send = (method, path, body, cookie = owner) => hit('/api/ent' + path, { method, body: JSON.stringify(body), headers: { cookie, origin: E, 'content-type': 'application/json' } });
const plan = async (cookie = owner) => (await hit('/api/ent/plan', { headers: { cookie } })).json();
const bom = (o = {}) => ({ product: 'cargo', grp: 'ჩარჩო', name: 'მილი', unit: 'მ', qty: '10', waste: true, source: 'local', currency: 'GEL', price: '5', price_status: 'unverified', ...o });
const cost = (o = {}) => ({ name: 'ინტერნეტი', kind: 'monthly', amount: '50', scenario: '50', price_status: 'unverified', ...o });

describe('seeded plan', () => {
  it('has the Excel lines, all approximate and unverified, and nothing invented', async () => {
    const d = await plan(), td = d.bom.filter((l) => l.product === 'teardrop');
    expect(td.length).toBe(124);
    expect(td.filter((l) => l.price_minor !== null).length).toBe(7);
    expect(d.bom.every((l) => l.approx === 1 && l.price_status === 'unverified')).toBe(true);
    expect(d.bom.filter((l) => l.product === 'cargo').every((l) => l.qty === null && l.price_minor === null)).toBe(true);
    expect(d.costs.every((c) => c.amount_minor === null)).toBe(true);
    expect(d.scenarios.every((s) => s.confirmed === 0)).toBe(true);
    expect(d.plan['50']).toMatchObject({ rent: 1000000, deposit: 250000 });
    expect(d.plan['50'].incomplete).toBeGreaterThan(0);
  });
});

describe('writes', () => {
  it('a material line: saved, counted with waste, archived', async () => {
    const { id } = await (await send('POST', '/bom', bom())).json();
    const l = (await plan()).bom.find((x) => x.id === id);
    expect(l).toMatchObject({ qty: 10, waste: 1, whole: 0, price_minor: 500, cost: { total: 5500 } });
    expect((await send('PUT', `/bom/${id}/archive`, { version: 1, archived: true })).status).toBe(200);
    expect((await plan()).bom.find((x) => x.id === id).archived).toBe(1);
  });
  it('an empty quantity stays unknown; zero is refused', async () => {
    expect((await send('POST', '/bom', bom({ qty: '' }))).status).toBe(200);
    expect((await send('POST', '/bom', bom({ qty: '0' }))).status).toBe(400);
  });
  it('wrong values are refused', async () => {
    for (const [path, b] of [['/bom', bom({ product: 'x' })], ['/bom', bom({ name: '' })], ['/costs', cost({ kind: 'x' })], ['/costs', cost({ amount: 'ბევრი' })], ['/costs', cost({ amount: '', price_status: 'verified' })]]) {
      expect((await send('POST', path, b)).status, JSON.stringify(b)).toBe(400);
    }
  });
  it('a cost reaches the scenarios from its own tier on', async () => {
    const before = (await plan()).plan;
    await send('POST', '/costs', cost({ scenario: '75', kind: 'once', amount: '100' }));
    const after = (await plan()).plan;
    expect([50, 75, 100].map((t) => after[t].once.total - before[t].once.total)).toEqual([0, 10000, 10000]);
  });
  it('a scenario: saved and confirmed; the second of two edits gets 409', async () => {
    const b = { budget: '60 000', rent_months: '3', stock_months: '1', units: { teardrop: '2', cargo: '' }, confirmed: true, version: 1 };
    expect((await send('PUT', '/scenarios/50', b)).status).toBe(200);
    expect((await send('PUT', '/scenarios/50', b)).status).toBe(409);
    expect((await plan()).scenarios[0]).toMatchObject({ budget_minor: 6000000, rent_months: 3, units: { teardrop: 2, cargo: 0 }, confirmed: 1 });
    expect((await send('PUT', '/scenarios/60', b)).status).toBe(404);
    expect((await send('PUT', '/scenarios/75', { ...b, budget: '' })).status).toBe(400);
  });
  it('a product takes known variants, and one base version', async () => {
    expect((await send('PUT', '/products/teardrop', { version: 1, variants: ['ხრეში', 'ოფროუდი'] })).status).toBe(400);
    expect((await send('PUT', '/products/teardrop', { version: 1, variants: ['?'] })).status).toBe(400);
    expect((await send('PUT', '/products/teardrop', { version: 1, hours: '120', variants: ['ოფროუდი', 'ოფც: 100Ah'] })).status).toBe(200);
    expect((await plan()).products[0]).toMatchObject({ hours: 120, variants: ['ოფროუდი', 'ოფც: 100Ah'] });
  });
  it('settings: saved, and only the changed ones are logged', async () => {
    const n = async () => (await env.DB.prepare("SELECT COUNT(*) n FROM ent_log WHERE entity = 'setting'").first()).n, was = await n();
    expect((await send('PUT', '/settings', { rent: '3000', deposit_months: '1', reserve: '15', waste: '10', load: '' })).status).toBe(200);
    expect((await plan()).settings).toMatchObject({ rent_minor: 300000, load_pct: null });
    expect(await n()).toBe(was + 1);
    expect((await send('PUT', '/settings', { rent: '' })).status).toBe(400);
  });
  it('a reader sees the plan but cannot change it', async () => {
    const c = await reader();
    expect((await plan(c)).bom.length).toBeGreaterThan(0);
    for (const [m, p, b] of [['POST', '/bom', bom()], ['POST', '/costs', cost()], ['PUT', '/settings', {}], ['PUT', '/scenarios/50', {}], ['PUT', '/products/teardrop', {}]]) expect((await send(m, p, b, c)).status, p).toBe(403);
    expect((await hit('/api/ent/plan')).status).toBe(401);
  });
});
