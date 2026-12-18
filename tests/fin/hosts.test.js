import { it, expect } from 'vitest';
import { SELF } from 'cloudflare:test';

const F = 'https://finance.tomatrailers.com';
const M = 'https://tomatrailers.com';
const get = (u, init) => SELF.fetch(u, { redirect: 'manual', ...init });

it('finance host serves the finance app at / with no-index and frame protection', async () => {
  const r = await get(F + '/');
  expect(r.status).toBe(200);
  expect(await r.text()).toContain('Toma Finance');
  expect(r.headers.get('x-robots-tag')).toContain('noindex');
  expect(r.headers.get('x-frame-options')).toBe('DENY');
  const js = await get(F + '/app.js');
  expect(js.status).toBe(200);
  expect(await js.text()).toContain('Toma Finance');
  expect((await get(F + '/favicon.svg')).status).toBe(200);
  expect(await (await get(F + '/robots.txt')).text()).toContain('Disallow: /');
});

it('finance host does not expose the public site API or admin', async () => {
  for (const p of ['/api/models', '/api/admin/models', '/img/m/x.jpg']) expect((await get(F + p)).status).toBe(404);
  expect((await get(F + '/api/contact', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(404);
});

it('main host redirects /finance to the finance host and refuses the finance API', async () => {
  const r = await get(M + '/finance/');
  expect(r.status).toBe(301);
  expect(r.headers.get('location')).toBe(F + '/');
  expect((await get(M + '/finance')).status).toBe(301);
  expect((await get(M + '/api/fin/me')).status).toBe(404);
});

it('the main address is the tomatrailers-site Worker now, and finance never shows there', async () => {
  expect((await get(M + '/api/models')).status).toBe(404);
  expect(await (await get(M + '/')).text()).not.toContain('Toma Finance');
});
