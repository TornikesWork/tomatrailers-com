import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, E, fakeGoogle, google, reader, hit } from './helpers.js';

let owner;
beforeEach(async () => { await fakeGoogle(); owner = (await google('owner')).cookie; await env.DB.prepare('DELETE FROM ent_items').run(); });
afterEach(() => vi.restoreAllMocks());

const send = (method, path, body, cookie = owner) => hit('/api/ent' + path, { method, body: JSON.stringify(body), headers: { cookie, origin: E, 'content-type': 'application/json' } });
const list = async (cookie = owner) => (await hit('/api/ent/items', { headers: { cookie } })).json();
const form = (o = {}) => ({ name: 'ბოლგარკა', spec: '', category: 'cut', zone: 'metal', qty: '2', unit: 'ც', source: 'local', currency: 'GEL', price: '199,90', freight: '', customs: '', vat: '',
  price_status: 'unverified', price_source: 'https://example.test/x', price_date: '2026-12-16', status: 'planned', scenario: '50', kw: '1,4', phase: '1', note: '', ...o });

describe('items', () => {
  it('saves a line and returns its cost and the scenario sums', async () => {
    expect((await send('POST', '/items', form())).status).toBe(200);
    const { items, summary } = await list();
    expect(items[0]).toMatchObject({ qty: 2, price_minor: 19990, freight_gel: null, kw: 1.4, phase: 1, version: 1, cost: { total: 39980, missing: [] } });
    expect(summary['50']).toEqual({ total: 39980, lines: 1, incomplete: 0, unverified: 1 });
  });

  it('reads numbers the way people type them', async () => {
    await send('POST', '/items', form({ price: '1 200,50', qty: '1,5', customs: '5,5', vat: '18', freight: '0' }));
    expect((await list()).items[0]).toMatchObject({ price_minor: 120050, qty: 1.5, customs_bp: 550, vat_bp: 1800, freight_gel: 0 });
  });

  it('refuses wrong values and says which', async () => {
    for (const [bad, word] of [[{ price: '-5' }, 'ფასი'], [{ price: 'ბევრი' }, 'ფასი'], [{ qty: '0' }, 'რაოდენობა'], [{ qty: '' }, 'რაოდენობა'], [{ vat: '180' }, 'დღგ'], [{ customs: '-1' }, 'ბაჟი'],
      [{ name: ' ' }, 'სახელი'], [{ source: 'mars' }, 'წყარო'], [{ scenario: '60' }, 'სცენარი'], [{ price_date: '2026-02-30' }, 'თარიღი'], [{ price: '', price_status: 'verified' }, 'ფასი']]) {
      const r = await send('POST', '/items', form(bad));
      expect(r.status, JSON.stringify(bad)).toBe(400);
      expect((await r.json()).error).toContain(word);
    }
    expect((await list()).items).toEqual([]);
  });

  it('the second of two simultaneous edits gets 409, changes nothing and is not logged', async () => {
    const { id } = await (await send('POST', '/items', form())).json();
    expect((await send('PUT', '/items/' + id, form({ name: 'A', version: 1 }))).status).toBe(200);
    expect((await send('PUT', '/items/' + id, form({ name: 'B', version: 1 }))).status).toBe(409);
    expect((await list()).items[0]).toMatchObject({ name: 'A', version: 2 });
    const log = (await env.DB.prepare('SELECT action, before, after FROM ent_log ORDER BY id').all()).results;
    expect(log.map((l) => l.action)).toEqual(['item.create', 'item.update']);
    expect(JSON.parse(log[1].before).name).toBe('ბოლგარკა');
    expect((await send('PUT', '/items/nope', form({ version: 1 }))).status).toBe(404);
  });

  it('archiving takes a line out of the sums and can be undone', async () => {
    const { id } = await (await send('POST', '/items', form())).json();
    await send('PUT', `/items/${id}/archive`, { version: 1, archived: true });
    expect((await list()).summary['50'].lines).toBe(0);
    await send('PUT', `/items/${id}/archive`, { version: 2, archived: false });
    expect((await list()).summary['50'].lines).toBe(1);
  });

  it('a person with the grant sees the list but cannot change it', async () => {
    await send('POST', '/items', form());
    const cookie = await reader();
    expect((await list(cookie)).items.length).toBe(1);
    expect((await send('POST', '/items', form(), cookie)).status).toBe(403);
    expect((await send('PUT', '/rates/USD', { rate: '1' }, cookie)).status).toBe(403);
    expect((await send('POST', '/rates/refresh', {}, cookie)).status).toBe(403);
  });
});

describe('rates', () => {
  const nbg = (answer) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer());
  const get = async () => (await (await hit('/api/ent/rates', { headers: { cookie: owner } })).json()).rates;
  const good = [{ currencies: [{ code: 'UAH', quantity: 10, rate: 0.5704 }, { code: 'USD', quantity: 1, rate: 2.5867 }, { code: 'GBP', quantity: 1, rate: 3 }] }];

  it('takes the National Bank rates per one unit and leaves finance alone', async () => {
    const before = (await env.DB.prepare('SELECT COUNT(*) n FROM fin_rates').first()).n;
    nbg(() => Response.json(good));
    expect((await send('POST', '/rates/refresh', {})).status).toBe(200);
    expect((await get()).map((r) => [r.currency, r.rate_micro, r.source])).toEqual([['UAH', 57040, 'nbg'], ['USD', 2586700, 'nbg']]);
    expect((await env.DB.prepare('SELECT COUNT(*) n FROM fin_rates').first()).n).toBe(before);
  });

  it('keeps the old rate when the bank is down or sends junk', async () => {
    expect((await send('PUT', '/rates/USD', { rate: '2,7' })).status).toBe(200);
    for (const answer of [() => { throw new Error('down'); }, () => new Response('x', { status: 500 }), () => new Response('<html>'), () => Response.json([]), () => Response.json([{ currencies: [{ code: 'USD', quantity: 0, rate: 'abc' }] }])]) {
      nbg(answer);
      expect((await send('POST', '/rates/refresh', {})).status).toBe(502);
    }
    expect(await get()).toMatchObject([{ currency: 'USD', rate_micro: 2700000, source: 'manual' }]);
  });

  it('refuses a wrong rate or currency', async () => {
    for (const [c, rate] of [['USD', '0'], ['USD', '-1'], ['USD', 'x'], ['GEL', '1'], ['GBP', '3']]) expect((await send('PUT', '/rates/' + c, { rate })).status).toBe(400);
  });
});
