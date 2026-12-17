import { it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { extractDocument } from '../../src/fin/ai.js';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;

it('a failed second reading keeps what was already read from the receipt', async () => {
  await setupOwner();
  const owner = await env.DB.prepare('SELECT id FROM fin_users').first();
  await env.DOCS.put('docs/t/1', new Uint8Array([1]));
  await env.DB.prepare("INSERT INTO fin_documents (id, r2_key, filename, mime, size, sha256, uploaded_by, status, extracted, created) VALUES ('d','docs/t/1','a.png','image/png',1,'h',?,'extracted','{\"total\":\"5.00\"}',1)").bind(owner.id).run();
  for (const status of [429, 500]) {
    await extractDocument(env, 'd', async () => new Response('{}', { status }), { force: true });
    const d = await env.DB.prepare("SELECT status, extracted, ai_error FROM fin_documents WHERE id = 'd'").first();
    expect(d).toMatchObject({ status: 'extracted', extracted: '{"total":"5.00"}' });
    expect(d.ai_error).toBeTruthy();
  }
});

it('bank: the suggestion follows the direction of the money, and the total is reported', async () => {
  const c = await setupOwner();
  const rows = (d, list) => post(c, '/bank/import', { account_id: 'acc-1210', currency: 'GEL', rows: list.map((amount) => ({ date: d, amount, description: 'TOMA TRANSFER' })) });
  await rows('2026-12-01', ['-10.00']);
  const first = (await get(c, '/bank')).lines[0];
  expect((await post(c, `/bank/${first.id}/post`, { category_id: 'acc-7910' })).status).toBe(200);
  await rows('2026-12-02', ['-20.00', '30.00']);
  const d = await get(c, '/bank');
  expect(d.total).toBe(2);
  expect(Object.fromEntries(d.lines.map((l) => [l.amount_minor, l.suggest]))).toEqual({ '-2000': 'acc-7910', 3000: null });
});

it('profit by model counts delivered sales of the period, in GEL', async () => {
  const c = await setupOwner();
  const pr = (await post(c, '/products', { name: 'Teardrop 750', kind: 'camper' })).data;
  const product_id = (pr.product || pr.products.find((p) => p.name === 'Teardrop 750')).id;
  const mk = async (n, more, deliver) => {
    const s = (await post(c, '/sales', { number: n, date: '2026-12-01', title: 'T', currency: 'GEL', price: '1000', cost: '400', product_id, ...more })).data.sale;
    if (deliver) expect((await post(c, `/sales/${s.id}/deliver`, { date: deliver })).status).toBe(200);
  };
  await mk('1', {}, '2026-12-05');
  await mk('2', { currency: 'USD', rate: '2.5' }, '2026-12-06');
  await mk('3', { product_id: null, price: '50', cost: '60' }, '2026-12-07');
  await mk('4', {}, '2026-11-30'); // another period
  await mk('5', {}); // not delivered
  const { models } = await get(c, '/reports/models?from=2026-12-01&to=2026-12-31');
  expect(models).toEqual([
    { id: product_id, name: 'Teardrop 750', units: 2, no_cost: 0, net_gel: 350000, cost_gel: 80000, profit_gel: 270000 },
    { id: null, name: null, units: 1, no_cost: 0, net_gel: 5000, cost_gel: 6000, profit_gel: -1000 },
  ]);
  const { pl } = await get(c, '/reports/statements?from=2026-12-01&to=2026-12-31');
  expect(pl.profit).toBe(269000); // the same money as in the P&L
  expect((await call(F + '/reports/models?from=x&to=y', { cookie: c })).status).toBe(400);
});
