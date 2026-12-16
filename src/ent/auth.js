// Enterprise sessions. Who a session belongs to is a site_people row; the site's list is asked on every request.
import { random, sha } from '../site/google.js';
import { allowed, isSiteOwner } from '../site/access.js';

const COOKIE = '__Host-toma_ent';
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

/** The signed-in person, or null when there is no session or the permission is gone. */
export async function currentUser(req, env) {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const p = await env.DB.prepare('SELECT p.id, p.email, p.name FROM ent_sessions s JOIN site_people p ON p.id = s.person WHERE s.token_hash = ? AND s.expires > ?')
    .bind(await sha(token), Date.now()).first();
  if (!p || !(await allowed(env, p.email, 'enterprise'))) return null;
  return { ...p, owner: isSiteOwner(env, p.email) };
}
