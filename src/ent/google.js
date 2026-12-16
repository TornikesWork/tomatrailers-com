// Google sign-in for the enterprise app: the same client and the same list as the site, its own session.
import { authUrl, exchange, random } from '../site/google.js';
import { check, enabled } from '../site/access.js';
import { createSession, currentUser, readCookie, sessionCookie } from './auth.js';

const FLOW = '__Host-toma_ent_in';
const flowCookie = (value, age) => `${FLOW}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const go = (to, ...cookies) => {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
};

export async function enterpriseSignIn(req, env, url) {
  const clear = flowCookie('', 0), refuse = (why) => go(`/#/login/${why}`, clear);
  if (!enabled(env)) return refuse('off');
  const redirect = `${url.origin}/auth/callback`;
  if (url.pathname === '/auth/start') {
    const quiet = url.searchParams.get('auto') === '1';
    if (quiet && (await currentUser(req, env))) return go('/#/'); // already in
    const flow = { state: random(), verifier: random(), nonce: random() };
    return go(await authUrl(env, redirect, flow, quiet), flowCookie(`${flow.state}.${flow.verifier}.${flow.nonce}`, 600));
  }
  const [state, verifier, nonce] = readCookie(req, FLOW).split('.');
  const code = url.searchParams.get('code');
  if (!state || !nonce || url.searchParams.get('state') !== state || !code) return refuse('failed');
  let who;
  try {
    who = await exchange(env, redirect, code, { verifier, nonce });
  } catch (e) {
    console.log('enterprise sign-in failed:', e.message); // the reason only: no names, addresses or tokens
    return refuse('failed');
  }
  const answer = await check(env, who, 'enterprise');
  if (answer !== 'approved') return refuse(answer);
  const p = await env.DB.prepare('SELECT id FROM site_people WHERE sub = ?').bind(who.sub).first();
  return go('/#/', clear, sessionCookie(await createSession(env.DB, p.id)));
}
