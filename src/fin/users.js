import { json, bad, readJson } from './http.js';
import { financeGoogle, financeShared } from '../site/access.js';
import { audit } from './audit.js';
import { hashPassword, verifyPassword, createSession, sessionCookie, clearCookie, readToken, sha256, tooManyFailures, recordFailure, safeEq, shownEmail } from './auth.js';

const ROLES = ['owner', 'accountant', 'staff'];
const MIN_PW = 10;
const PUBLIC_COLS = 'id, email, name, role, active, ai_consent_at, created';
const normEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 200);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const getUser = (db, id) => db.prepare(`SELECT ${PUBLIC_COLS} FROM fin_users WHERE id = ?`).bind(id).first();

const shown = (u) => ({ ...u, email: shownEmail(u.email) });
const PANEL = 'https://auth.tomatrailers.com/panel#work';

const useGoogle = () => bad('შესვლა მხოლოდ Google-ით შეიძლება', 403);

async function setup({ req, env }) {
  if (financeGoogle(env)) return useGoogle();
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM fin_users').first();
  if (n.n > 0 || !env.FIN_SETUP_TOKEN || !safeEq(String(b.token || ''), env.FIN_SETUP_TOKEN)) return bad('Forbidden', 403);
  const email = normEmail(b.email), name = String(b.name || '').trim().slice(0, 120);
  if (!validEmail(email) || !name) return bad('ელფოსტა და სახელი სავალდებულოა');
  if (String(b.password || '').length < MIN_PW) return bad(`პაროლი მინიმუმ ${MIN_PW} სიმბოლო`);
  const { hash, salt } = await hashPassword(String(b.password));
  const id = crypto.randomUUID(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_users (id,email,name,role,pw_hash,pw_salt,active,ai_consent_at,created) VALUES (?,?,?,?,?,?,1,?,?)')
      .bind(id, email, name, 'owner', hash, salt, now, now),
    audit(env.DB, id, 'user.create', 'user', id, null, { id, email, name, role: 'owner' }),
  ]);
  return json({ ok: true });
}

async function login({ req, env }) {
  if (financeGoogle(env)) return useGoogle();
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  if (await tooManyFailures(env.DB, ip)) return bad('ძალიან ბევრი მცდელობა. სცადეთ 15 წუთში.', 429);
  const u = await env.DB.prepare('SELECT id, pw_hash, pw_salt FROM fin_users WHERE email = ? AND active = 1').bind(normEmail(b.email)).first();
  const ok = u ? await verifyPassword(String(b.password || ''), u.pw_hash, u.pw_salt) : (await hashPassword('x'), false);
  if (!ok) {
    await recordFailure(env.DB, ip);
    return bad('არასწორი ელფოსტა ან პაროლი', 401);
  }
  const token = await createSession(env.DB, u.id);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(token) });
}

async function logout({ req, env }) {
  const t = readToken(req);
  if (t) await env.DB.prepare('DELETE FROM fin_sessions WHERE token_hash = ?').bind(await sha256(t)).run();
  return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
}

const me = async ({ user }) => json({ user });

async function listUsers({ env }) {
  const { results } = await env.DB.prepare(`SELECT ${PUBLIC_COLS} FROM fin_users ORDER BY created`).all();
  return json({ users: results.map(shown) });
}

async function createUserRoute({ req, env, user }) {
  if (financeShared(env)) return bad('ახალ ადამიანს პანელიდან უშვებთ: ' + PANEL, 403);
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const email = normEmail(b.email), name = String(b.name || '').trim().slice(0, 120);
  if (!validEmail(email) || !name) return bad('ელფოსტა და სახელი სავალდებულოა');
  if (!ROLES.includes(b.role)) return bad('არასწორი როლი');
  // With Google sign-in nobody types a password; a random one keeps the column meaningful if it is ever switched off.
  const password = String(b.password || '') || (financeGoogle(env) ? crypto.randomUUID() : '');
  if (password.length < MIN_PW) return bad(`პაროლი მინიმუმ ${MIN_PW} სიმბოლო`);
  if (await env.DB.prepare('SELECT 1 FROM fin_users WHERE email = ?').bind(email).first()) return bad('ეს ელფოსტა უკვე არსებობს', 409);
  const { hash, salt } = await hashPassword(password);
  const id = crypto.randomUUID(), now = Date.now();
  const consent = b.ai_consent ? now : null;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_users (id,email,name,role,pw_hash,pw_salt,active,ai_consent_at,created) VALUES (?,?,?,?,?,?,1,?,?)')
      .bind(id, email, name, b.role, hash, salt, consent, now),
    audit(env.DB, user.id, 'user.create', 'user', id, null, { id, email, name, role: b.role, ai_consent_at: consent }),
  ]);
  return json({ user: await getUser(env.DB, id) });
}

async function updateUser({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await getUser(env.DB, params.id);
  if (!before) return bad('Not found', 404);
  const next = { ...before };
  if (financeShared(env)) for (const k of ['email', 'role', 'password']) delete b[k]; // these come from the panel
  if (b.email !== undefined) {
    next.email = normEmail(b.email);
    if (!validEmail(next.email)) return bad('არასწორი ელფოსტა');
    if (next.email !== before.email && (await env.DB.prepare('SELECT 1 FROM fin_users WHERE email = ?').bind(next.email).first())) return bad('ეს ელფოსტა უკვე არსებობს', 409);
  }
  if (b.name !== undefined) { next.name = String(b.name).trim().slice(0, 120); if (!next.name) return bad('სახელი სავალდებულოა'); }
  if (b.role !== undefined) { if (!ROLES.includes(b.role)) return bad('არასწორი როლი'); next.role = b.role; }
  if (b.active !== undefined) next.active = b.active ? 1 : 0;
  if (b.ai_consent !== undefined) next.ai_consent_at = b.ai_consent ? before.ai_consent_at || Date.now() : null;
  if (before.role === 'owner' && before.active && (next.role !== 'owner' || !next.active)) {
    const o = await env.DB.prepare("SELECT COUNT(*) n FROM fin_users WHERE role = 'owner' AND active = 1").first();
    if (o.n <= 1) return bad('ბოლო მფლობელის შეცვლა შეუძლებელია');
  }
  const stmts = [
    env.DB.prepare('UPDATE fin_users SET email=?, name=?, role=?, active=?, ai_consent_at=? WHERE id=?')
      .bind(next.email, next.name, next.role, next.active, next.ai_consent_at, params.id),
  ];
  if (b.password !== undefined && b.password !== '') {
    if (String(b.password).length < MIN_PW) return bad(`პაროლი მინიმუმ ${MIN_PW} სიმბოლო`);
    const { hash, salt } = await hashPassword(String(b.password));
    stmts.push(env.DB.prepare('UPDATE fin_users SET pw_hash=?, pw_salt=? WHERE id=?').bind(hash, salt, params.id));
  }
  if (!next.active || (b.password !== undefined && b.password !== '')) stmts.push(env.DB.prepare('DELETE FROM fin_sessions WHERE user_id = ?').bind(params.id));
  stmts.push(audit(env.DB, user.id, 'user.update', 'user', params.id, before, { ...next, password_changed: !!b.password }));
  await env.DB.batch(stmts);
  return json({ user: shown(await getUser(env.DB, params.id)) });
}

const signin = async ({ env }) => json({ google: financeGoogle(env), ...(financeShared(env) && { panel: PANEL }) });

export const routes = [
  { method: 'GET', path: '/signin', public: true, handler: signin },
  { method: 'POST', path: '/setup', public: true, handler: setup },
  { method: 'POST', path: '/login', public: true, handler: login },
  { method: 'POST', path: '/logout', public: true, handler: logout },
  { method: 'GET', path: '/me', handler: me },
  { method: 'GET', path: '/users', roles: ['owner'], handler: listUsers },
  { method: 'POST', path: '/users', roles: ['owner'], handler: createUserRoute },
  { method: 'PUT', path: '/users/:id', roles: ['owner'], handler: updateUser },
];
