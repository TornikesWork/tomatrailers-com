import { allowed, financeGoogle, financeShared, isSiteOwner } from '../site/access.js';
import { audit } from './audit.js';
import { NO_EMAIL } from './account.js';
const enc = new TextEncoder();
export const COOKIE = 'toma_fin';
export const SESSION_HOURS = 7 * 24; // 7 days; Google sign-in and the site's people list are checked too
const ITERATIONS = 100000; // Workers maximum for PBKDF2
const MAX_FAILS = 10;
const FAIL_WINDOW_MS = 15 * 60 * 1000;

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function safeEq(a, b) {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

export async function hashPassword(pw, saltB64) {
  const salt = saltB64 ? fromB64u(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256);
  return { hash: b64u(bits), salt: b64u(salt) };
}

export async function verifyPassword(pw, hash, salt) {
  const h = await hashPassword(pw, salt);
  return safeEq(h.hash, hash);
}

export async function sha256(data) {
  const buf = typeof data === 'string' ? enc.encode(data) : data;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(db, userId) {
  const token = b64u(crypto.getRandomValues(new Uint8Array(32)));
  await db.prepare('INSERT INTO fin_sessions (token_hash, user_id, expires) VALUES (?,?,?)')
    .bind(await sha256(token), userId, Date.now() + SESSION_HOURS * 3600e3).run();
  return token;
}

export const sessionCookie = (token) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`;
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function readToken(req) {
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find((s) => s.startsWith(COOKIE + '='));
  return c ? c.slice(COOKIE.length + 1) : null;
}

/** The levels auth.tomatrailers.com can give here. The owner is known by OWNER_EMAIL only; any other level opens nothing. */
export const LEVELS = ['accountant', 'staff'];

/** This account's role right now, or null: not let in. Anything but a clear yes is a no. `u`: a fin_users row with email, role and auth. */
async function levelOf(env, u) {
  if (!financeGoogle(env)) return u.role;
  if (!financeShared(env)) return (await allowed(env, u.email, 'finance')) ? u.role : null;
  if (isSiteOwner(env, u.email)) return 'owner'; // the owner does not depend on the other service
  try {
    // No `auth`: from before the shared window. That person signs in once more.
    const right = u.auth ? await env.AUTH.may({ site: 'finance', person: u.auth }) : null;
    return right && LEVELS.includes(right.role) ? right.role : null;
  } catch (e) {
    console.error('auth.may failed:', e.message);
    return null;
  }
}
/** Every door asks: the app, Telegram and email. */
export const mayEnter = async (env, u) => !!(await levelOf(env, u));

export async function requireUser(req, env) {
  const token = readToken(req);
  if (!token) return null;
  const user = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.ai_consent_at, u.auth FROM fin_sessions s
     JOIN fin_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND u.active = 1`
  ).bind(await sha256(token), Date.now()).first();
  if (!user) return null;
  // The list is asked on every request, so taking a permission away or changing the level works at once.
  const role = await levelOf(env, user);
  if (!role) return null;
  if (role !== user.role) {
    const r = await env.DB.prepare('UPDATE fin_users SET role = ? WHERE id = ? AND role = ?').bind(role, user.id, user.role).run();
    if (r.meta.changes) await audit(env.DB, null, 'user.update', 'user', user.id, { role: user.role }, { role, by: 'auth.tomatrailers.com' }).run();
  }
  return { id: user.id, email: shownEmail(user.email), name: user.name, role, ai_consent_at: user.ai_consent_at };
}

export const shownEmail = (email) => (email.startsWith(NO_EMAIL) ? '' : email);
export const requireRole = (user, ...roles) => !!user && roles.includes(user.role);

export async function tooManyFailures(db, ip) {
  const r = await db.prepare('SELECT COUNT(*) n FROM fin_login_attempts WHERE ip = ? AND at > ?').bind(ip, Date.now() - FAIL_WINDOW_MS).first();
  return r.n >= MAX_FAILS;
}
export async function recordFailure(db, ip) {
  await db.batch([
    db.prepare('DELETE FROM fin_login_attempts WHERE at < ?').bind(Date.now() - FAIL_WINDOW_MS),
    db.prepare('INSERT INTO fin_login_attempts (ip, at) VALUES (?,?)').bind(ip, Date.now()),
  ]);
}
