// Who may open what. One list, in D1, checked on the server on every request.
import { authUrl, exchange, random, sha, cleanEmail } from './google.js';
import { ROLES, rolesByEmail, setRole } from '../fin/account.js';

/** Add a new protected thing here; its name and link then appear in the menu and the owner panel. */
export const RESOURCES = [
  // /auth/start?auto=1: straight in if already signed in there, otherwise Google without the account chooser.
  { id: 'app', url: 'https://app.tomatrailers.com/auth/start?auto=1' },
  { id: 'finance', url: 'https://finance.tomatrailers.com/auth/start?auto=1' },
  { id: 'enterprise', url: 'https://enterprise.tomatrailers.com/auth/start?auto=1' },
];
const IDS = RESOURCES.map((r) => r.id);
const STATUSES = ['pending', 'approved', 'blocked'];
const DAYS = 60;
const MAX_PENDING = 200;
const SESSION = '__Host-toma_site';
const FLOW = '__Host-toma_site_in';

export const enabled = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.OWNER_EMAIL);
const isOwner = (env, person) => !!cleanEmail(env.OWNER_EMAIL) && cleanEmail(person.email) === cleanEmail(env.OWNER_EMAIL);

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const cookie = (name, value, age) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const readCookie = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).find((s) => s.startsWith(name + '='))?.slice(name.length + 1) || '';
const go = (to, ...cookies) => {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
};

/** Keeps the person's row current. false: too many people are already waiting. */
async function remember(env, { sub, email, name, picture }) {
  const db = env.DB, now = Date.now();
  const was = await db.prepare('SELECT id FROM site_people WHERE sub = ?').bind(sub).first();
  if (was) {
    await db.prepare('UPDATE site_people SET email = ?, name = ?, picture = ?, seen = ? WHERE id = ?').bind(email, name, picture, now, was.id).run();
    return true;
  }
  if (!isOwner(env, { email })) {
    const n = await db.prepare("SELECT COUNT(*) AS n FROM site_people WHERE status = 'pending'").first();
    if (n.n >= MAX_PENDING) return false;
  }
  await db.prepare('INSERT OR IGNORE INTO site_people (id, sub, email, name, picture, created, seen) VALUES (?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), sub, email, name, picture, now, now).run();
  return true;
}

const grantsOf = async (db, id) => (await db.prepare('SELECT resource FROM site_grants WHERE person = ?').bind(id).all()).results.map((r) => r.resource);

/** The row plus what it means right now: the owner is always approved with everything. */
async function view(env, p) {
  if (isOwner(env, p)) return { ...p, owner: true, status: 'approved', grants: IDS };
  const have = await grantsOf(env.DB, p.id);
  return { ...p, owner: false, grants: IDS.filter((r) => have.includes(r)) };
}

/** Finance signs in with Google only when this is switched on and sign-in is configured. */
export const financeGoogle = (env) => env.FINANCE_GOOGLE === '1' && !!env.FINANCE_HOST && enabled(env);

/** Finance asks auth.tomatrailers.com (AUTH binding) instead of this list. Without the binding the old way comes back. */
export const financeShared = (env) => financeGoogle(env) && !!env.AUTH;

/** Does the list let this verified address into `resource` right now? */
export async function allowed(env, email, resource) {
  if (isOwner(env, { email })) return true;
  const row = await env.DB.prepare(
    "SELECT 1 FROM site_people p JOIN site_grants g ON g.person = p.id WHERE p.email = ? AND p.status = 'approved' AND g.resource = ?"
  ).bind(cleanEmail(email), resource).first();
  return !!row;
}
export const isSiteOwner = (env, email) => isOwner(env, { email });

/**
 * For another Worker (service binding): may this Google account open `resource`?
 * Someone new is recorded as waiting, so every request shows up in the one panel.
 */
export async function check(env, profile, resource) {
  const who = { sub: String(profile.sub), email: cleanEmail(profile.email), name: String(profile.name || profile.email).slice(0, 100), picture: String(profile.picture || '') };
  if (!who.sub || !who.email || !(await remember(env, who))) return 'pending';
  const p = await view(env, await env.DB.prepare('SELECT * FROM site_people WHERE sub = ?').bind(who.sub).first());
  if (p.status === 'blocked') return 'blocked';
  return p.status === 'approved' && p.grants.includes(resource) ? 'approved' : 'pending';
}

async function signedIn(req, env) {
  const token = readCookie(req, SESSION);
  if (!token || !enabled(env)) return null;
  const p = await env.DB.prepare('SELECT p.* FROM site_sessions s JOIN site_people p ON p.id = s.person WHERE s.token_hash = ? AND s.expires > ?')
    .bind(await sha(token), Date.now()).first();
  return p ? view(env, p) : null;
}

async function start(env, url) {
  const flow = { state: random(), verifier: random(), nonce: random() };
  const to = await authUrl(env, `${url.origin}/auth/callback`, flow);
  return go(to, cookie(FLOW, `${flow.state}.${flow.verifier}.${flow.nonce}`, 600));
}

async function callback(req, env, url) {
  const clear = cookie(FLOW, '', 0), fail = () => go('/?signin=failed', clear);
  const [state, verifier, nonce] = readCookie(req, FLOW).split('.');
  const code = url.searchParams.get('code');
  if (!state || !nonce || url.searchParams.get('state') !== state || !code) return fail();
  let who;
  try {
    who = await exchange(env, `${url.origin}/auth/callback`, code, { verifier, nonce });
  } catch (e) {
    console.log('sign-in failed:', e.message); // the reason only: no names, addresses or tokens
    return fail();
  }
  if (!(await remember(env, who))) return fail();
  const token = random(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM site_sessions WHERE expires < ?').bind(now),
    env.DB.prepare('INSERT INTO site_sessions (token_hash, person, expires) VALUES (?, (SELECT id FROM site_people WHERE sub = ?), ?)')
      .bind(await sha(token), who.sub, now + DAYS * 864e5),
  ]);
  return go('/', clear, cookie(SESSION, token, DAYS * 86400));
}

async function meRoute(req, env) {
  const p = await signedIn(req, env);
  if (!p) return json({ enabled: enabled(env), user: null });
  const links = p.status === 'approved' ? RESOURCES.filter((r) => p.grants.includes(r.id)) : [];
  const user = { email: p.email, name: p.name, picture: p.picture, status: p.status, owner: p.owner, links };
  if (p.owner) {
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM site_people WHERE status = 'pending' AND email != ?").bind(cleanEmail(env.OWNER_EMAIL)).first();
    user.waiting = n.n;
  }
  return json({ enabled: true, user });
}

async function listPeople(env) {
  const { results } = await env.DB.prepare('SELECT id, email, name, picture, status, seen FROM site_people ORDER BY created DESC').all();
  const roles = await rolesByEmail(env.DB);
  return json({ people: await Promise.all(results.map(async (p) => ({ ...(await view(env, p)), financeRole: roles[cleanEmail(p.email)] || null }))), resources: IDS });
}

async function setPerson(req, env, id) {
  const b = await req.json().catch(() => null);
  if (!b || !STATUSES.includes(b.status) || !Array.isArray(b.grants) || !b.grants.every((g) => IDS.includes(g)) || (b.financeRole !== undefined && !ROLES.includes(b.financeRole))) return json({ error: 'bad request' }, 400);
  const p = await env.DB.prepare('SELECT id, email, name FROM site_people WHERE id = ?').bind(id).first();
  if (!p) return json({ error: 'not found' }, 404);
  if (isOwner(env, p)) return json({ error: 'the owner cannot be changed' }, 403);
  if (b.status === 'approved' && b.grants.includes('finance') && !financeShared(env)
    && !(await setRole(env.DB, { email: cleanEmail(p.email), name: p.name }, b.financeRole, cleanEmail(env.OWNER_EMAIL)))) return json({ error: 'ფინანსებს მფლობელის გარეშე ვერ დავტოვებ' }, 409);
  await env.DB.batch([
    env.DB.prepare('UPDATE site_people SET status = ? WHERE id = ?').bind(b.status, id),
    env.DB.prepare('DELETE FROM site_grants WHERE person = ?').bind(id),
    ...[...new Set(b.grants)].map((g) => env.DB.prepare('INSERT INTO site_grants (person, resource) VALUES (?,?)').bind(id, g)),
  ]);
  return json({ ok: true });
}

const PANEL = 'https://auth.tomatrailers.com/panel';

/** null: not one of our paths. */
export async function handleAccess(req, env, url) {
  const p = url.pathname, method = req.method;
  // All three apps ask auth.tomatrailers.com now: the site has no sign-in of its own, and people are managed in its panel.
  // The tables stay; without the AUTH binding everything here comes back.
  if (financeShared(env)) {
    if (p === '/people') return go(PANEL);
    if (p === '/auth/start' || p === '/auth/callback') return go('/');
    if (p === '/api/me') return json({ enabled: false, user: null });
    if (p === '/api/logout') return json({ ok: true }, 200, { 'set-cookie': cookie(SESSION, '', 0) });
    if (p.startsWith('/api/people')) return json({ error: 'moved', panel: PANEL }, 410);
    return null;
  }
  if (p === '/auth/start' || p === '/auth/callback') {
    if (!enabled(env) || method !== 'GET') return go('/');
    return p === '/auth/start' ? start(env, url) : callback(req, env, url);
  }
  const person = p.match(/^\/api\/people(?:\/([\w-]+))?$/);
  if (p !== '/api/me' && p !== '/api/logout' && !person) return null;
  // Another site must not be able to act with this person's cookie.
  if (method !== 'GET' && req.headers.get('origin') !== url.origin) return json({ error: 'origin' }, 403);
  if (p === '/api/me' && method === 'GET') return meRoute(req, env);
  if (p === '/api/logout' && method === 'POST') {
    const token = readCookie(req, SESSION);
    if (token) await env.DB.prepare('DELETE FROM site_sessions WHERE token_hash = ?').bind(await sha(token)).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie(SESSION, '', 0) });
  }
  if (person) {
    const me = await signedIn(req, env);
    if (!me) return json({ error: 'sign in' }, 401);
    if (!me.owner) return json({ error: 'owner only' }, 403);
    if (!person[1] && method === 'GET') return listPeople(env);
    if (person[1] && method === 'PUT') return setPerson(req, env, person[1]);
  }
  return json({ error: 'not found' }, 404);
}
