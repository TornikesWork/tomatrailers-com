// Sign-in through the one window of all Toma sites (auth.tomatrailers.com). It asks the owner about new people and sends back only those let in.
import { cleanEmail } from '../site/google.js';
import { begin, finish } from '../site/toma-auth.js';
import { createSession, currentUser, sessionCookie } from './auth.js';

const SITE = 'enterprise';
const go = (to, ...cookies) => {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
};

export async function windowStart(req, env, url) {
  const quiet = url.searchParams.get('auto') === '1';
  if (quiet && (await currentUser(req, env))) return go('/#/'); // already in
  return begin(SITE, { choose: !quiet, lang: 'ka', auth: env.AUTH_URL || undefined });
}

export async function windowReturn(req, env) {
  let got;
  try { got = await finish(req, env, SITE); } catch (e) {
    console.error('enterprise sign-in failed:', e.message); // the reason only: no names, addresses or codes
    return go('/#/login/failed');
  }
  if (!got.who) return go('/#/login/failed', got.clear);
  return go('/#/', got.clear, sessionCookie(await createSession(env.DB, await rowOf(env.DB, got.who))));
}

/**
 * Our row for this person: by their number there, by a Google number proven there, or by a number from before two accounts were joined. Never by address.
 * An address already in the row stays: finance knows its people and their receipts by it. An unconfirmed one is never written: the site's lists and the owner are found by address.
 */
export async function rowOf(db, { person: p, accounts, was }) {
  const find = async (column, keys) => {
    for (const k of keys) { const r = await db.prepare(`SELECT id FROM site_people WHERE ${column} = ?`).bind(k).first('id'); if (r) return r; }
  };
  const google = accounts.filter((a) => a.provider === 'google').map((a) => a.subject), now = Date.now();
  const email = p.emailOk === true ? cleanEmail(p.email) : '', name = String(p.name || email || '?').slice(0, 100);
  const picture = /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(p.picture || '') ? p.picture : '';
  const id = (await find('auth', [p.id])) || (await find('sub', google)) || (await find('auth', was || []));
  if (id) {
    await db.prepare(`UPDATE site_people SET auth = ?, email = CASE email WHEN '' THEN ? ELSE email END, name = ?, picture = ?, seen = ? WHERE id = ?`).bind(p.id, email, name, picture, now, id).run();
    return id;
  }
  await db.prepare('INSERT OR IGNORE INTO site_people (id, sub, auth, email, name, picture, created, seen) VALUES (?,?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), google[0] || `auth:${p.id}`, p.id, email, name, picture, now, now).run();
  return find('auth', [p.id]); // read back: two tabs may have come at once
}
