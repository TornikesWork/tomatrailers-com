// Once finance asks auth.tomatrailers.com, the site's own sign-in and its people page are gone; their tables stay.
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:workers';
import worker from '../../src/worker.js';

const M = 'https://tomatrailers.com', ctx = { waitUntil() {}, passThroughOnException() {} };
const e = { ...env, FINANCE_GOOGLE: '1', AUTH: { may: async () => null, exchange: async () => null } };
const get = (path, init = {}, en = e) => worker.fetch(new Request(M + path, init), en, ctx);

describe('the site without a sign-in of its own', () => {
  it('has no sign-in, no account and no people list; the people page goes to the panel', async () => {
    await env.DB.prepare("INSERT INTO site_people (id, sub, email, name, status, created, seen) VALUES ('p1','s1','a@example.test','A','approved',1,1)").run();
    expect(await (await get('/api/me')).json()).toEqual({ enabled: false, user: null });
    for (const p of ['/auth/start', '/auth/callback?code=x&state=y']) expect((await get(p)).headers.get('location')).toBe('/');
    expect((await get('/people')).headers.get('location')).toBe('https://auth.tomatrailers.com/panel');
    expect((await get('/api/people')).status).toBe(410);
    expect((await get('/api/people/p1', { method: 'PUT', headers: { origin: M }, body: '{}' })).status).toBe(410);
    const out = await get('/api/logout', { method: 'POST', headers: { origin: M } });
    expect(out.headers.get('set-cookie')).toMatch(/^__Host-toma_site=;/);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM site_people').first()).n).toBe(1);
  });

  it('the rest of the site works as before', async () => {
    expect((await get('/api/models')).status).toBe(200);
    expect((await get('/')).status).toBe(200);
  });

  it('without the AUTH binding the old sign-in comes back', async () => {
    const old = { ...e, AUTH: undefined };
    expect(new URL((await get('/auth/start', {}, old)).headers.get('location')).host).toBe('accounts.google.com');
    expect((await get('/api/people', {}, old)).status).toBe(401);
  });
});
