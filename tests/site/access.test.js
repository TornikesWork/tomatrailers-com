import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { check } from '../../src/site/access.js';

const M = 'https://tomatrailers.com';
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const part = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));

let pair, jwk, claims;
beforeEach(async () => {
  pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  // Google stand-in: the token endpoint signs whatever `claims` says now.
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => {
    if (String(u).includes('/certs')) return Response.json({ keys: [jwk] });
    const body = `${part({ alg: 'RS256', kid: 'k1' })}.${part(claims)}`;
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body));
    return Response.json({ id_token: `${body}.${b64u(sig)}` });
  });
});
afterEach(() => vi.restoreAllMocks());

const get = (path, init = {}) => SELF.fetch(M + path, { redirect: 'manual', ...init });
const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]);

async function signIn(who, over = {}) {
  const a = await get('/auth/start');
  expect(a.status).toBe(302);
  const to = new URL(a.headers.get('location'));
  expect(to.searchParams.get('redirect_uri')).toBe(M + '/auth/callback');
  claims = {
    iss: 'https://accounts.google.com', aud: 'test-client', exp: Date.now() / 1000 + 600,
    nonce: to.searchParams.get('nonce'), sub: `sub-${who}`, email: `${who}@example.test`, email_verified: true, name: who, ...over,
  };
  const b = await get(`/auth/callback?code=x&state=${to.searchParams.get('state')}`, { headers: { cookie: cookies(a)[0] } });
  return { res: b, cookie: cookies(b).find((c) => c.startsWith('__Host-toma_site=') && !c.endsWith('=')) };
}
const me = async (cookie) => (await get('/api/me', { headers: { cookie } })).json();
const people = async (cookie) => get('/api/people', { headers: { cookie } });
const set = (cookie, id, body, origin = M) =>
  get('/api/people/' + id, { method: 'PUT', body: JSON.stringify(body), headers: { cookie, origin, 'content-type': 'application/json' } });
const idOf = async (owner, who) => (await (await people(owner)).json()).people.find((p) => p.email === `${who}@example.test`).id;

describe('sign-in', () => {
  it('a visitor is nobody, and the public site stays open', async () => {
    expect(await me('')).toEqual({ enabled: true, user: null });
    expect((await get('/')).status).toBe(200);
    expect((await get('/api/models')).status).toBe(200);
  });

  it('a bad nonce, an unverified address or a wrong state gives no session', async () => {
    for (const over of [{ nonce: 'other' }, { email_verified: false }, { aud: 'x' }]) {
      const r = await signIn('mallory', over);
      expect(r.cookie).toBeUndefined();
      expect(r.res.headers.get('location')).toBe('/?signin=failed');
    }
    expect((await get('/auth/callback?code=x&state=wrong')).headers.get('location')).toBe('/?signin=failed');
  });

  it('the owner gets every link and counts who is waiting', async () => {
    const owner = (await signIn('owner')).cookie;
    await signIn('friend');
    const { user } = await me(owner);
    expect(user.owner).toBe(true);
    expect(user.links.map((l) => l.id)).toEqual(['app', 'finance', 'enterprise']);
    expect(user.waiting).toBe(1);
  });

  it('a newcomer waits and sees no links', async () => {
    const { user } = await me((await signIn('friend')).cookie);
    expect(user).toMatchObject({ status: 'pending', owner: false, links: [] });
  });
});

describe('permissions are checked on the server', () => {
  it('only the owner lists and changes people', async () => {
    const owner = (await signIn('owner')).cookie, friend = (await signIn('friend')).cookie;
    const id = await idOf(owner, 'friend');
    expect((await people('')).status).toBe(401);
    expect((await people(friend)).status).toBe(403);
    expect((await set(friend, id, { status: 'approved', grants: ['app'] })).status).toBe(403);
    expect((await set(owner, id, { status: 'approved', grants: ['app'] }, 'https://evil.example')).status).toBe(403);
    expect((await set(owner, id, { status: 'approved', grants: ['root'] })).status).toBe(400);
    expect((await set(owner, await idOf(owner, 'owner'), { status: 'blocked', grants: [] })).status).toBe(403);
    expect((await me(friend)).user.links).toEqual([]);
  });

  it('a grant shows exactly that link; blocking removes it at once', async () => {
    const owner = (await signIn('owner')).cookie, friend = (await signIn('friend')).cookie;
    const id = await idOf(owner, 'friend');
    expect((await set(owner, id, { status: 'approved', grants: ['app'] })).status).toBe(200);
    expect((await me(friend)).user.links).toEqual([{ id: 'app', url: 'https://app.tomatrailers.com/auth/start?auto=1' }]);
    await set(owner, id, { status: 'blocked', grants: ['app'] });
    expect((await me(friend)).user.links).toEqual([]);
  });

  it('signing out ends the session on the server', async () => {
    const owner = (await signIn('owner')).cookie;
    expect((await get('/api/logout', { method: 'POST', headers: { cookie: owner, origin: M } })).status).toBe(200);
    expect((await me(owner)).user).toBeNull();
  });
});

describe('the answer to the app (service binding)', () => {
  const who = (n) => ({ sub: `sub-${n}`, email: `${n}@example.test`, name: n, picture: '' });

  it('an unknown person is refused and appears as waiting', async () => {
    expect(await check(env, who('new'), 'app')).toBe('pending');
    const owner = (await signIn('owner')).cookie;
    expect((await me(owner)).user.waiting).toBe(1);
  });

  it('the owner is approved; others need the grant', async () => {
    expect(await check(env, who('owner'), 'app')).toBe('approved');
    const owner = (await signIn('owner')).cookie;
    await signIn('friend');
    const id = await idOf(owner, 'friend');
    await set(owner, id, { status: 'approved', grants: ['finance'] });
    expect(await check(env, who('friend'), 'app')).toBe('pending');
    await set(owner, id, { status: 'approved', grants: ['app'] });
    expect(await check(env, who('friend'), 'app')).toBe('approved');
    await set(owner, id, { status: 'blocked', grants: ['app'] });
    expect(await check(env, who('friend'), 'app')).toBe('blocked');
    expect(await check(env, who('friend'), 'nothing')).toBe('blocked');
  });
});

describe('www', () => {
  it('goes to the apex, keeping path and query', async () => {
    const r = await SELF.fetch('https://www.tomatrailers.com/about?x=1', { redirect: 'manual' });
    expect(r.status).toBe(301);
    expect(r.headers.get('location')).toBe(M + '/about?x=1');
  });
});
