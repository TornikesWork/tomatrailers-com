import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, E, fakeGoogle, google, reader, hit } from './helpers.js';

let owner;
beforeEach(async () => { await fakeGoogle(); owner = (await google('owner')).cookie; });
afterEach(() => vi.restoreAllMocks());
const send = (method, path, body) => hit('/api/ent' + path, { method, body: JSON.stringify(body), headers: { cookie: owner, origin: E, 'content-type': 'application/json' } });
const history = async (q = '', cookie = owner) => (await hit('/api/ent/history' + q, { headers: { cookie } })).json();

it('says who changed what, only the fields that changed', async () => {
  const l = (await (await hit('/api/ent/gaps', { headers: { cookie: owner } })).json()).price.find((x) => x.table === 'bom');
  await send('PUT', `/bom/${l.id}/price`, { version: 1, price: '12' });
  const [r] = (await history()).rows;
  expect(r).toMatchObject({ who: 'owner', action: 'bom.price', name: l.name, entity_id: l.id, currency: l.currency });
  expect(r.changes.find(([k]) => k === 'price_minor')).toEqual(['price_minor', null, 1200]);
  expect(r.changes.some(([k]) => k === 'price_status')).toBe(false);
});
it('a new line, a setting and a rate are readable too', async () => {
  await send('POST', '/costs', { name: 'ინტერნეტი', kind: 'monthly', amount: '50', scenario: '50', price_status: 'unverified' });
  await send('PUT', '/settings', { rent: '3000', deposit_months: '1', reserve: '15', waste: '10', load: '' });
  await send('PUT', '/rates/USD', { rate: '2,6' });
  const { rows } = await history();
  expect(rows[0]).toMatchObject({ entity: 'rate', entity_id: 'USD', value: 2600000 });
  expect(rows.find((r) => r.entity === 'setting')).toMatchObject({ entity_id: 'rent_minor', value: 300000 });
  expect(rows.find((r) => r.entity === 'cost')).toMatchObject({ name: 'ინტერნეტი', changes: [] });
});
it('comes in pages, the newest first, and needs a sign-in', async () => {
  await env.DB.batch(Array.from({ length: 130 }, (_, i) => env.DB.prepare("INSERT INTO ent_log (person, action, entity, entity_id, before, after, at) VALUES ('claude', 'bom.price', 'bom', 'td-001', '{}', '{}', ?)").bind(i)));
  const a = await history(), b = await history('?before=' + a.more);
  expect([a.rows.length, b.rows.length, b.more]).toEqual([100, 30, null]);
  expect(new Set([...a.rows, ...b.rows].map((r) => r.id)).size).toBe(130);
  expect((await history('', await reader())).rows.length).toBe(100);
  expect((await hit('/api/ent/history')).status).toBe(401);
});
