import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, E, fakeGoogle, google, grant, reader, me, hit } from './helpers.js';
import { mayUse } from '../../src/ent/router.js';

beforeEach(fakeGoogle);
afterEach(() => vi.restoreAllMocks());

describe('enterprise sign-in', () => {
  it('lets the owner in as the one who can edit', async () => {
    const r = await google('owner');
    expect(r.to).toBe('/#/');
    expect((await (await me(r.cookie)).json()).user).toEqual({ email: 'owner@example.test', name: 'owner', owner: true });
  });

  it('refuses a stranger and shows them as waiting in the site panel', async () => {
    const r = await google('friend');
    expect(r.to).toBe('/#/login/pending');
    expect(r.cookie).toBeUndefined();
    expect((await env.DB.prepare("SELECT status FROM site_people WHERE sub = 'sub-friend'").first()).status).toBe('pending');
  });

  it('a finance or app grant does not open enterprise; the enterprise grant does, for reading', async () => {
    await google('friend');
    await grant('friend', 'approved', 'finance', 'app');
    expect((await google('friend')).cookie).toBeUndefined();
    const cookie = await reader();
    expect((await (await me(cookie)).json()).user.owner).toBe(false);
  });

  it('a bad nonce, an unverified address or a wrong state gives no session', async () => {
    for (const over of [{ nonce: 'other' }, { email_verified: false }, { aud: 'x' }]) {
      const r = await google('owner', over);
      expect(r.cookie).toBeUndefined();
      expect(r.to).toBe('/#/login/failed');
    }
    expect((await hit('/auth/callback?code=x&state=wrong')).headers.get('location')).toBe('/#/login/failed');
  });

  it('taking the grant away or blocking closes an open session at once', async () => {
    const cookie = await reader();
    expect((await me(cookie)).status).toBe(200);
    await grant('friend', 'approved', 'finance');
    expect((await me(cookie)).status).toBe(401);
    await grant('friend', 'blocked', 'enterprise');
    expect((await me(cookie)).status).toBe(401);
  });

  it('refuses no cookie, a made-up cookie and an expired session', async () => {
    expect((await me()).status).toBe(401);
    expect((await me('__Host-toma_ent=nope')).status).toBe(401);
    const { cookie } = await google('owner');
    await env.DB.prepare('UPDATE ent_sessions SET expires = 1').run();
    expect((await me(cookie)).status).toBe(401);
  });

  it('coming from the menu with an open session goes straight in', async () => {
    const { cookie } = await google('owner');
    expect((await hit('/auth/start?auto=1', { headers: { cookie } })).headers.get('location')).toBe('/#/');
    expect(new URL((await hit('/auth/start?auto=1')).headers.get('location')).searchParams.get('prompt')).toBeNull();
  });

  it('signing out ends the session on the server', async () => {
    const cookie = await reader();
    expect((await hit('/api/ent/logout', { method: 'POST', headers: { cookie, origin: E } })).status).toBe(200);
    expect((await me(cookie)).status).toBe(401);
  });

  it('a change needs our own Origin', async () => {
    const { cookie } = await google('owner');
    for (const headers of [{ cookie }, { cookie, origin: 'https://evil.example' }, { cookie, origin: 'null' }])
      expect((await hit('/api/ent/logout', { method: 'POST', headers })).status).toBe(403);
    expect((await me(cookie)).status).toBe(200);
  });

  it('only the owner may use a route that changes something', () => {
    const write = { method: 'PUT' }, read = { method: 'GET' }, own = { method: 'POST', anyone: true };
    expect(mayUse({ owner: false }, write)).toBe(false);
    expect(mayUse({ owner: true }, write)).toBe(true);
    expect(mayUse({ owner: false }, read)).toBe(true);
    expect(mayUse({ owner: false }, own)).toBe(true);
  });
});
