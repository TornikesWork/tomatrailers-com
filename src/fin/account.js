// Finance accounts for people who sign in with Google. There is no password: the two values match nothing.
// The role lives only in fin_users, so the site's panel and finance's own users page change the same row.
import { audit } from './audit.js';

/** Stands in the address column of somebody without a confirmed address; the person's number follows. No real address looks like this. */
export const NO_EMAIL = 'auth:';
export const ROLES = ['owner', 'accountant', 'staff'];

export async function createAccount(db, { email, name, auth = null }, role, actorId) {
  const id = crypto.randomUUID(), now = Date.now();
  await db.batch([
    db.prepare("INSERT INTO fin_users (id,email,name,role,pw_hash,pw_salt,active,created,auth) VALUES (?,?,?,?,'-','-',1,?,?)").bind(id, email, name, role, now, auth),
    audit(db, actorId || id, 'user.create', 'user', id, null, { id, email, name, role }),
  ]);
  return id;
}

export const rolesByEmail = async (db) =>
  Object.fromEntries((await db.prepare('SELECT email, role FROM fin_users').all()).results.map((u) => [u.email, u.role]));

/** The site's owner chose `role` for this person: make the account say so. false: it would leave finance without an owner. */
export async function setRole(db, person, role, actorEmail) {
  const actor = await db.prepare('SELECT id FROM fin_users WHERE email = ?').bind(actorEmail).first();
  const before = await db.prepare('SELECT id, email, name, role, active FROM fin_users WHERE email = ?').bind(person.email).first();
  if (!before) return !!(await createAccount(db, person, role || 'staff', actor?.id));
  const next = { ...before, role: role || before.role, active: 1 };
  if (before.role === 'owner' && next.role !== 'owner') {
    const o = await db.prepare("SELECT COUNT(*) n FROM fin_users WHERE role = 'owner' AND active = 1 AND id != ?").bind(before.id).first();
    if (!o.n) return false;
  }
  if (next.role === before.role && before.active) return true;
  await db.batch([
    db.prepare('UPDATE fin_users SET role = ?, active = 1 WHERE id = ?').bind(next.role, before.id),
    audit(db, actor?.id || null, 'user.update', 'user', before.id, before, next),
  ]);
  return true;
}
