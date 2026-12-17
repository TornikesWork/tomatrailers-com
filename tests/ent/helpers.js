import { vi, expect } from 'vitest';
import { env } from 'cloudflare:workers';
import worker from '../../src/worker.js';

export const E = 'https://enterprise.tomatrailers.com';
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const part = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
let pair, jwk, claims;

/** Google stand-in: the token endpoint signs whatever `claims` says now. Call in beforeEach. */
export async function fakeGoogle() {
  pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => {
    if (String(u).includes('/certs')) return Response.json({ keys: [jwk] });
    const body = `${part({ alg: 'RS256', kid: 'k1' })}.${part(claims)}`;
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body));
    return Response.json({ id_token: `${body}.${b64u(sig)}` });
  });
}

/** Without the shared sign-in: the old way, which stays as the way back. window.test.js covers the new one. */
export const old = { ...env, AUTH: undefined };
export const hit = (path, init = {}, e = old, host = E) => worker.fetch(new Request(host + path, init), e, { waitUntil() {}, passThroughOnException() {} });
export const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]);

export async function google(who, over = {}) {
  const a = await hit('/auth/start');
  const to = new URL(a.headers.get('location'));
  expect(to.searchParams.get('redirect_uri')).toBe(E + '/auth/callback');
  claims = { iss: 'https://accounts.google.com', aud: 'test-client', exp: Date.now() / 1000 + 600, nonce: to.searchParams.get('nonce'),
    sub: `sub-${who}`, email: `${who}@example.test`, email_verified: true, name: who, ...over };
  const b = await hit(`/auth/callback?code=x&state=${to.searchParams.get('state')}`, { headers: { cookie: cookies(a)[0] } });
  return { to: b.headers.get('location'), cookie: cookies(b).find((c) => c.startsWith('__Host-toma_ent=') && !c.endsWith('=')) };
}

export async function grant(who, status, ...what) {
  const p = await env.DB.prepare('SELECT id FROM site_people WHERE sub = ?').bind(`sub-${who}`).first();
  await env.DB.batch([
    env.DB.prepare('UPDATE site_people SET status = ? WHERE id = ?').bind(status, p.id),
    env.DB.prepare('DELETE FROM site_grants WHERE person = ?').bind(p.id),
    ...what.map((r) => env.DB.prepare('INSERT INTO site_grants VALUES (?, ?)').bind(p.id, r)),
  ]);
}
/** A signed-in person with the enterprise grant (reader). */
export async function reader(who = 'friend') {
  await google(who);
  await grant(who, 'approved', 'enterprise');
  return (await google(who)).cookie;
}
export const me = (cookie = '') => hit('/api/ent/me', { headers: { cookie } });
export { env };
