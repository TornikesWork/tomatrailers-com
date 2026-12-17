// Finance sign-in through the one window of all Toma sites (auth.tomatrailers.com). It asks the owner about new people and sends back only those let in.
import { cleanEmail } from '../site/google.js';
import { isSiteOwner } from '../site/access.js';
import { begin, finish } from '../site/toma-auth.js';
import { LEVELS, createSession, requireUser, sessionCookie } from './auth.js';
import { createAccount, NO_EMAIL } from './account.js';

const SITE = 'finance';
const go = (to, ...cookies) => {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
};

export async function financeWindow(req, env, url) {
  if (url.pathname === '/auth/start') {
    const quiet = url.searchParams.get('auto') === '1';
    if (quiet && (await requireUser(req, env))) return go('/#/'); // already in
    return begin(SITE, { choose: !quiet, lang: 'ka', auth: env.AUTH_URL || undefined });
  }
  if (url.pathname !== '/auth/return') return go('/#/login/failed'); // the old return address
  let got, u;
  try {
    got = await finish(req, env, SITE);
    u = got.who && (await accountOf(env, got.who));
  } catch (e) {
    console.error('finance sign-in failed:', e.message); // the reason only: no names, addresses or codes
    return go('/#/login/failed');
  }
  if (!u) return go('/#/login/failed', got.clear);
  if (!u.active) return go('/#/login/off', got.clear);
  return go('/#/', got.clear, sessionCookie(await createSession(env.DB, u.id)));
}

/**
 * The finance account of this person: by their number there, or an older number of theirs, or through the Google number the site's list already knew.
 * The address alone never finds an account. An account found keeps its address and everything else.
 */
async function accountOf(env, { person: p, accounts, was, role, google }) {
  const db = env.DB;
  const mine = (id) => db.prepare('SELECT id, active FROM fin_users WHERE auth = ?').bind(id).first();
  const now = await mine(p.id);
  if (now) return now;
  const take = async (u) => {
    if (u) await db.prepare('UPDATE fin_users SET auth = ? WHERE id = ?').bind(p.id, u.id).run();
    return u;
  };
  for (const id of was || []) { const u = await take(await mine(id)); if (u) return u; }
  for (const { provider, subject } of accounts) {
    if (provider !== 'google') continue;
    const u = await take(await db.prepare("SELECT u.id, u.active FROM site_people s JOIN fin_users u ON u.email = s.email WHERE s.sub = ? AND s.email <> '' AND u.auth IS NULL").bind(subject).first());
    if (u) return u;
  }
  // A new owner account only for the owner's own Google sign-in, as the window says too; the profile's address never decides it.
  const level = role === 'owner' && google && isSiteOwner(env, google.email) ? 'owner' : LEVELS.includes(role) ? role : null;
  if (level === 'owner') {
    // The owner is known by their own Google address everywhere: their account keeps it, so it stays theirs even after a restore.
    const email = cleanEmail(google.email);
    const u = await take(await db.prepare('SELECT id, active FROM fin_users WHERE lower(email) = ? AND auth IS NULL').bind(email).first());
    if (u) return u;
    if (await db.prepare('SELECT 1 FROM fin_users WHERE lower(email) = ?').bind(email).first()) return null; // held by somebody else's number: the owner's address is never moved
    try {
      await createAccount(db, { email, name: String(p.name || '?').slice(0, 100), auth: p.id }, 'owner');
    } catch (e) {
      if (!(await mine(p.id))) throw e; // two tabs at once: the other one made it
    }
    return mine(p.id);
  }
  let email = p.emailOk === true ? cleanEmail(p.email) : '';
  if (!level) return null;
  // Somebody else's account may hold the address: theirs stays theirs.
  if (!email || (await db.prepare('SELECT 1 FROM fin_users WHERE lower(email) = ?').bind(email).first())) email = NO_EMAIL + p.id;
  try {
    await createAccount(db, { email, name: String(p.name || '?').slice(0, 100), auth: p.id }, level);
  } catch (e) {
    if (!(await mine(p.id))) throw e; // two tabs at once: the other one made it
  }
  return mine(p.id);
}
