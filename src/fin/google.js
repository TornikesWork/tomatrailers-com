// Google sign-in for the finance app. Who may enter is the site's list; what they may do is their finance role.
import { authUrl, exchange, random } from '../site/google.js';
import { check, isSiteOwner } from '../site/access.js';
import { createSession, sessionCookie, requireUser } from './auth.js';
import { createAccount } from './account.js';

const FLOW = '__Host-toma_fin_in';
const flowCookie = (value, age) => `${FLOW}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const go = (to, ...cookies) => {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
};

/** The finance account behind this Google address. Who the site let in gets one on first sign-in: staff, the smallest role. */
async function account(env, who) {
  const found = await env.DB.prepare('SELECT id, active FROM fin_users WHERE email = ?').bind(who.email).first();
  if (found) return found.active ? found.id : null;
  return createAccount(env.DB, who, isSiteOwner(env, who.email) ? 'owner' : 'staff');
}

export async function financeSignIn(req, env, url) {
  const redirect = `${url.origin}/auth/callback`;
  if (url.pathname === '/auth/start') {
    const quiet = url.searchParams.get('auto') === '1';
    if (quiet && (await requireUser(req, env))) return go('/#/'); // already in
    const flow = { state: random(), verifier: random(), nonce: random() };
    return go(await authUrl(env, redirect, flow, quiet), flowCookie(`${flow.state}.${flow.verifier}.${flow.nonce}`, 600));
  }
  const clear = flowCookie('', 0), refuse = (why) => go(`/#/login/${why}`, clear);
  const raw = (req.headers.get('cookie') || '').split(/;\s*/).find((s) => s.startsWith(FLOW + '='))?.slice(FLOW.length + 1) || '';
  const [state, verifier, nonce] = raw.split('.');
  const code = url.searchParams.get('code');
  if (!state || !nonce || url.searchParams.get('state') !== state || !code) return refuse('failed');
  let who;
  try {
    who = await exchange(env, redirect, code, { verifier, nonce });
  } catch (e) {
    console.log('finance sign-in failed:', e.message);
    return refuse('failed');
  }
  const answer = await check(env, who, 'finance');
  if (answer !== 'approved') return refuse(answer);
  const id = await account(env, who);
  if (!id) return refuse('off');
  return go('/#/', clear, sessionCookie(await createSession(env.DB, id)));
}
