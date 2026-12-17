import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env } from 'cloudflare:workers';
import worker from '../../src/worker.js';
import { setupOwner } from './helpers.js';

// Google sign-in for the finance app, switched on by FINANCE_GOOGLE.
const F = 'https://finance.tomatrailers.com';
const on = () => ({ ...env, FINANCE_GOOGLE: '1', AUTH: undefined }) /* the old way, kept as the way back; window.test.js covers the new one */;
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

// The site owner signed in on the public host, for the panel.
async function siteOwner() {
  const M = 'https://tomatrailers.com';
  const run = (path, init = {}) => worker.fetch(new Request(M + path, init), on(), { waitUntil() {}, passThroughOnException() {} });
  const a = await run('/auth/start');
  const to = new URL(a.headers.get('location'));
  claims = { iss: 'https://accounts.google.com', aud: 'test-client', exp: Date.now() / 1000 + 600, nonce: to.searchParams.get('nonce'),
    sub: 'sub-owner', email: 'owner@example.test', email_verified: true, name: 'owner' };
  const b = await run(`/auth/callback?code=x&state=${to.searchParams.get('state')}`, { headers: { cookie: cookies(a)[0] } });
  const cookie = cookies(b).find((c) => c.startsWith('__Host-toma_site=') && !c.endsWith('='));
  return { go: (path, init = {}) => run(path, { ...init, headers: { cookie, origin: M, 'content-type': 'application/json' } }) };
}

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

  it('a finance grant alone lets a person in, as staff (the smallest role)', async () => {
    await google('acc');
    await grant('acc', 'finance');
    const r = await google('acc');
    expect(r.to).toBe('/#/');
    expect((await (await me(r.cookie)).json()).user.role).toBe('staff');
  });

  it('the role is chosen in the site panel', async () => {
    await google('owner'); // makes the finance owner account
    await google('acc');
    const owner = await siteOwner();
    const list = async () => (await (await owner.go('/api/people')).json()).people.find((p) => p.email === 'acc@example.test');
    const id = (await list()).id;
    const save = (body) => owner.go('/api/people/' + id, { method: 'PUT', body: JSON.stringify({ status: 'approved', grants: ['finance'], ...body }) });
    expect((await save({ financeRole: 'root' })).status).toBe(400);
    expect((await save({ financeRole: 'accountant' })).status).toBe(200);
    expect((await list()).financeRole).toBe('accountant');
    const r = await google('acc');
    expect((await (await me(r.cookie)).json()).user.role).toBe('accountant');
    expect((await save({ financeRole: 'staff' })).status).toBe(200);
    expect((await (await me(r.cookie)).json()).user.role).toBe('staff');
  });

  it('an account switched off inside finance stays out until the panel saves it again', async () => {
    await google('acc');
    await grant('acc', 'finance');
    await addFinUser('acc', 'accountant');
    await env.DB.prepare("UPDATE fin_users SET active = 0 WHERE id = 'u-acc'").run();
    expect((await google('acc')).to).toBe('/#/login/off');
  });

  it('coming from the site menu skips the account chooser, and an open session goes straight in', async () => {
    const fresh = await hit('/auth/start?auto=1');
    expect(new URL(fresh.headers.get('location')).searchParams.get('prompt')).toBeNull();
    expect(new URL((await hit('/auth/start')).headers.get('location')).searchParams.get('prompt')).toBe('select_account');
    const { cookie } = await google('owner');
    expect((await hit('/auth/start?auto=1', { headers: { cookie } })).headers.get('location')).toBe('/#/');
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
