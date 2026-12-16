import { it, expect } from 'vitest';
import { hit, env } from './helpers.js';

const M = 'https://tomatrailers.com', F = 'https://finance.tomatrailers.com';

it('the enterprise host serves its own app, closed to search and frames', async () => {
  const r = await hit('/');
  expect(r.status).toBe(200);
  expect(await r.text()).toContain('Toma Enterprise');
  expect(r.headers.get('x-robots-tag')).toContain('noindex');
  expect(r.headers.get('x-frame-options')).toBe('DENY');
  expect(r.headers.get('content-security-policy')).toContain("default-src 'self'");
  expect(await (await hit('/app.js')).text()).toContain('Toma Enterprise');
  expect((await hit('/no/such/page')).headers.get('location')).toBe('/');
});

it('does not expose the public site, its admin or finance', async () => {
  for (const p of ['/api/models', '/api/admin/models', '/api/fin/me', '/api/people', '/img/m/x.jpg']) expect((await hit(p)).status).toBe(404);
});

it('other hosts send people here and refuse the enterprise API', async () => {
  for (const p of ['/enterprise', '/enterprise/']) {
    const r = await hit(p, {}, env, M);
    expect(r.status).toBe(301);
    expect(r.headers.get('location')).toBe('https://enterprise.tomatrailers.com/');
  }
  expect((await hit('/api/ent/me', {}, env, M)).status).toBe(404);
  expect((await hit('/api/ent/me', {}, env, F)).status).toBe(404);
});

it('an unknown route is 404 and a wrong method 405', async () => {
  expect((await hit('/api/ent/nope')).status).toBe(404);
  expect((await hit('/api/ent/logout')).status).toBe(405);
});
