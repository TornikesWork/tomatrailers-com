// Enterprise sessions. Who a session belongs to is a site_people row. The list of permissions is asked on every request:
// auth.tomatrailers.com (AUTH binding), or without that binding the site's old list.
import { random, sha } from '../site/google.js';
import { allowed, isSiteOwner } from '../site/access.js';

const COOKIE = '__Host-toma_ent';
/** The levels this app knows. Any other level opens nothing. Both only read here; changing is for the owner's own address. */
const LEVELS = ['viewer', 'owner'];
const DAYS = 7;

export const readCookie = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).find((s) => s.startsWith(name + '='))?.slice(name.length + 1) || '';
export const sessionCookie = (token) => `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${token ? DAYS * 86400 : 0}`;

export async function createSession(db, personId) {
  const token = random();
  await db.prepare('INSERT INTO ent_sessions (token_hash, person, expires) VALUES (?,?,?)').bind(await sha(token), personId, Date.now() + DAYS * 864e5).run();
  return token;
}

export async function endSession(req, db) {
  const token = readCookie(req, COOKIE);
  if (token) await db.prepare('DELETE FROM ent_sessions WHERE token_hash = ?').bind(await sha(token)).run();
}

/** Anything but a clear yes is a no. `auth` is empty for a session from before the shared window: that person signs in once more. */
async function mayEnter(env, p) {
  if (!env.AUTH) return allowed(env, p.email, 'enterprise');
  if (isSiteOwner(env, p.email)) return true; // the owner does not depend on the other service
  try {
    const right = p.auth ? await env.AUTH.may({ site: 'enterprise', person: p.auth }) : null;
    return !!right && LEVELS.includes(right.role);
  } catch (e) {
    console.error('auth.may failed:', e.message);
    return false;
  }
}

/** The signed-in person, or null when there is no session or the permission is gone. */
export async function currentUser(req, env) {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const p = await env.DB.prepare('SELECT p.id, p.email, p.name, p.auth FROM ent_sessions s JOIN site_people p ON p.id = s.person WHERE s.token_hash = ? AND s.expires > ?')
    .bind(await sha(token), Date.now()).first();
  if (!p || !(await mayEnter(env, p))) return null;
  return { id: p.id, email: p.email, name: p.name, owner: isSiteOwner(env, p.email) };
}
