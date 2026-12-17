import { allowed, financeGoogle } from '../site/access.js';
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

/** Does the site's list still let this person into finance? Every door asks: the app, Telegram and email. */
export const mayEnter = async (env, email) => !financeGoogle(env) || allowed(env, email, 'finance');

export async function requireUser(req, env) {
  const token = readToken(req);
  if (!token) return null;
  const user = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.ai_consent_at FROM fin_sessions s
     JOIN fin_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND u.active = 1`
  ).bind(await sha256(token), Date.now()).first();
  // The site's list is asked on every request, so taking a permission away works at once.
  if (user && !(await mayEnter(env, user.email))) return null;
  return user;
}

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
