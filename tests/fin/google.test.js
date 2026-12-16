import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env } from 'cloudflare:workers';
import worker from '../../src/worker.js';
import { setupOwner } from './helpers.js';

// Google sign-in for the finance app, switched on by FINANCE_GOOGLE.
const F = 'https://finance.tomatrailers.com';
const on = () => ({ ...env, FINANCE_GOOGLE: '1' });
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const part = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));

let pair, jwk, claims;
beforeEach(async () => {
  pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => {
    if (String(u).includes('/certs')) return Response.json({ keys: [jwk] });
    const body = `${part({ alg: 'RS256', kid: 'k1' })}.${part(claims)}`;
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body));
    return Response.json({ id_token: `${body}.${b64u(sig)}` });
  });
});
afterEach(() => vi.restoreAllMocks());

const hit = (path, init = {}, e = on()) => worker.fetch(new Request(F + path, init), e, { waitUntil() {}, passThroughOnException() {} });
const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]);

async function google(who) {
  const a = await hit('/auth/start');
  const to = new URL(a.headers.get('location'));
  expect(to.searchParams.get('redirect_uri')).toBe(F + '/auth/callback');
  claims = { iss: 'https://accounts.google.com', aud: 'test-client', exp: Date.now() / 1000 + 600, nonce: to.searchParams.get('nonce'),
    sub: `sub-${who}`, email: `${who}@example.test`, email_verified: true, name: who };
  const b = await hit(`/auth/callback?code=x&state=${to.searchParams.get('state')}`, { headers: { cookie: cookies(a)[0] } });
  return { to: b.headers.get('location'), cookie: cookies(b).find((c) => c.startsWith('toma_fin=') && !c.endsWith('=')) };
}
const me = (cookie, e) => hit('/api/fin/me', { headers: { cookie } }, e);
const grant = async (who, ...what) => {
  const p = await env.DB.prepare('SELECT id FROM site_people WHERE sub = ?').bind(`sub-${who}`).first();
  await env.DB.batch([
    env.DB.prepare("UPDATE site_people SET status = 'approved' WHERE id = ?").bind(p.id),
    env.DB.prepare('DELETE FROM site_grants WHERE person = ?').bind(p.id),
    ...what.map((r) => env.DB.prepare('INSERT INTO site_grants VALUES (?, ?)').bind(p.id, r)),
  ]);
};
const addFinUser = (who, role) => env.DB.prepare("INSERT INTO fin_users (id,email,name,role,pw_hash,pw_salt,active,created) VALUES (?,?,?,?,'x','x',1,1)")
  .bind(`u-${who}`, `${who}@example.test`, who, role).run();

describe('finance sign-in with Google', () => {
  it('the site owner gets a finance owner account on the first sign-in', async () => {
    const r = await google('owner');
    expect(r.to).toBe('/#/');
    const user = (await (await me(r.cookie)).json()).user;
    expect(user).toMatchObject({ email: 'owner@example.test', role: 'owner' });
  });

  it('a stranger is refused and shows up as waiting in the site panel', async () => {
    const r = await google('friend');
    expect(r.to).toBe('/#/login/pending');
    expect(r.cookie).toBeUndefined();
    expect((await env.DB.prepare("SELECT status FROM site_people WHERE sub = 'sub-friend'").first()).status).toBe('pending');
  });

  it('a grant without a finance role is not enough; with a role it is', async () => {
    await google('acc');
    await grant('acc', 'finance');
    expect((await google('acc')).to).toBe('/#/login/norole');
    await addFinUser('acc', 'accountant');
    const r = await google('acc');
    expect((await (await me(r.cookie)).json()).user.role).toBe('accountant');
  });

  it('taking the grant away closes an open session at once', async () => {
    await google('acc');
    await addFinUser('acc', 'accountant');
    await grant('acc', 'finance');
    const { cookie } = await google('acc');
    expect((await me(cookie)).status).toBe(200);
    await grant('acc', 'app');
    expect((await me(cookie)).status).toBe(401);
  });

  it('switches the password and first-run setup off, and says so to the login screen', async () => {
    await setupOwner();
    const body = JSON.stringify({ email: 'owner@toma.ge', password: 'owner-pass-123' });
    const headers = { 'content-type': 'application/json', origin: F };
    expect((await hit('/api/fin/login', { method: 'POST', body, headers })).status).toBe(403);
    expect((await hit('/api/fin/setup', { method: 'POST', body, headers })).status).toBe(403);
    expect(await (await hit('/api/fin/signin')).json()).toEqual({ google: true });
    expect(await (await hit('/api/fin/signin', {}, env)).json()).toEqual({ google: false });
  });

  it('the owner can add a person without a password', async () => {
    const { cookie } = await google('owner');
    const r = await hit('/api/fin/users', { method: 'POST', headers: { cookie, origin: F, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'new@example.test', name: 'New', role: 'staff' }) });
    expect(r.status).toBe(200);
  });
});
