import { EmailMessage } from 'cloudflare:email';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { handleAccess, check, financeGoogle, financeShared } from './site/access.js';
import { financeSignIn } from './fin/google.js';
import { financeWindow } from './fin/window.js';
import { handleFinance } from './fin/router.js';
import { handleScheduled } from './fin/scheduled.js';
import { handleEmail, telegramWebhook } from './fin/intake.js';
import { enterpriseHost } from './ent/host.js';
import { handleEnterprise } from './ent/router.js';
import { entDaily } from './ent/backup.js';

const LANGS = ['en', 'ka', 'hy', 'az', 'ru', 'zh'];
const CATS = ['cargo', 'camper'];
const COOKIE = 'toma_admin';
const SESSION_HOURS = 12;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
const bad = (msg, status = 400) => json({ error: msg }, status);

let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS models (
      id TEXT PRIMARY KEY, cat TEXT NOT NULL, vis INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL, updated INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, email TEXT, phone TEXT, msg TEXT,
      lang TEXT, ip TEXT, sent INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)`),
  ]);
  ready = true;
}

const row2model = (r) => {
  const d = JSON.parse(r.data);
  return { id: r.id, cat: r.cat, vis: !!r.vis, img: d.img || [], t: d.t || {} };
};
async function listModels(db, onlyVisible) {
  const q = onlyVisible
    ? 'SELECT * FROM models WHERE vis = 1 ORDER BY sort, updated DESC'
    : 'SELECT * FROM models ORDER BY sort, updated DESC';
  const { results } = await db.prepare(q).all();
  return results.map(row2model);
}

function clean(m) {
  const str = (v, n) => String(v ?? '').slice(0, n);
  const t = {};
  for (const l of LANGS) {
    const x = m?.t?.[l];
    if (x && (x.n || x.d || x.f)) t[l] = { n: str(x.n, 120).trim(), d: str(x.d, 2000).trim(), f: str(x.f, 2000) };
  }
  if (!Object.values(t).some((x) => x.n)) return null;
  const img = (Array.isArray(m.img) ? m.img : []).filter((u) => typeof u === 'string' && /^\/img\/m\/[\w-]+\.jpg$/.test(u)).slice(0, 20);
  return { cat: CATS.includes(m.cat) ? m.cat : 'cargo', vis: m.vis ? 1 : 0, data: JSON.stringify({ t, img }) };
}

/* ---------- auth ---------- */
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
function safeEq(a, b) {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
async function isAdmin(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find((s) => s.startsWith(COOKIE + '='));
  if (!c) return false;
  const [exp, sig] = c.slice(COOKIE.length + 1).split('.');
  if (!exp || !sig || Date.now() > +exp) return false;
  return safeEq(sig, await hmac(env.ADMIN_PASSWORD, 'admin:' + exp));
}

/* ---------- email ---------- */
const b64 = (s) => {
  const bytes = enc.encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/.{76}/g, '$&\r\n');
};
const hdr = (s) => '=?UTF-8?B?' + btoa(String.fromCharCode(...enc.encode(s))) + '?=';
async function sendMail(env, m) {
  if (!env.MAILER || !env.CONTACT_TO) return false;
  const from = env.CONTACT_FROM || 'website@tomatrailers.com';
  const body = `Name: ${m.name}\nEmail: ${m.email}\nPhone: ${m.phone || '-'}\nLanguage: ${m.lang}\n\n${m.msg}\n`;
  const safe = (s) => s.replace(/[\r\n]/g, ' ');
  const raw = [
    `From: ${hdr('TomaTrailers website')} <${from}>`,
    `To: <${env.CONTACT_TO}>`,
    /^[^\s@<>]+@[^\s@<>]+$/.test(m.email) ? `Reply-To: <${safe(m.email)}>` : null,
    `Subject: ${hdr('tomatrailers.com: ' + safe(m.name).slice(0, 80))}`,
    `Message-ID: <${crypto.randomUUID()}@tomatrailers.com>`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(body),
  ].filter((x) => x !== null).join('\r\n');
  await env.MAILER.send(new EmailMessage(from, env.CONTACT_TO, raw));
  return true;
}

/* ---------- finance subdomain ---------- */
const sameOrigin = (req, url) => {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try { return new URL(origin).host === url.host; } catch { return false; }
};

// finance.tomatrailers.com: only the finance app (files under public/finance) and /api/fin/*.
async function financeHost(req, env, ctx, url) {
  const p = url.pathname;
  if (['/auth/start', '/auth/return', '/auth/callback'].includes(p) && financeShared(env) && req.method === 'GET') return financeWindow(req, env, url);
  if ((p === '/auth/start' || p === '/auth/callback') && financeGoogle(env) && req.method === 'GET') return financeSignIn(req, env, url);
  if (p.startsWith('/api/fin/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req, url)) return bad('Forbidden', 403);
    return handleFinance(req, env, ctx);
  }
  if (p.startsWith('/api/') || p.startsWith('/img/')) return bad('Not found', 404);
  // Android share before the service worker is installed: just open the inbox.
  if (p === '/share-target' && req.method === 'POST') return Response.redirect(`https://${url.host}/#/inbox`, 303);
  const assetUrl = new URL(url);
  assetUrl.pathname = p === '/' ? '/finance/' : '/finance' + p;
  const res = await env.ASSETS.fetch(new Request(assetUrl, req));
  const out = new Response(res.body, res);
  out.headers.set('x-robots-tag', 'noindex, nofollow');
  out.headers.set('x-frame-options', 'DENY');
  out.headers.set('referrer-policy', 'same-origin');
  out.headers.set('x-content-type-options', 'nosniff');
  return out;
}

/* ---------- permissions, asked by the app ---------- */
// Reachable only through a service binding from another of our Workers, never over the internet.
export class Access extends WorkerEntrypoint {
  check(profile, resource) {
    return check(this.env, profile, resource);
  }
}

/* ---------- router ---------- */
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    const method = req.method;
    // One address for the site: the sign-in cookie and Google's return address belong to the apex.
    if (url.host === 'www.tomatrailers.com') return Response.redirect(`https://tomatrailers.com${p}${url.search}`, 301);
    const FH = env.FINANCE_HOST; // empty in local dev: finance then lives at /finance on the same host
    if (FH) {
      if (url.host === FH) return financeHost(req, env, ctx, url);
      if (p === '/finance' || p.startsWith('/finance/')) return Response.redirect(`https://${FH}/`, 301);
      if (p.startsWith('/api/fin/')) return bad('Not found', 404);
    }

    const EH = env.ENTERPRISE_HOST; // same scheme as finance; empty in local dev: /enterprise on the same host
    if (EH) {
      if (url.host === EH) return enterpriseHost(req, env, ctx, url);
      if (p === '/enterprise' || p.startsWith('/enterprise/')) return Response.redirect(`https://${EH}/`, 301);
      if (p.startsWith('/api/ent/')) return bad('Not found', 404);
    }

    // Telegram calls this on the public host: the finance host sits behind Cloudflare Access.
    if (p === '/hooks/telegram' && method === 'POST') return telegramWebhook(req, env, ctx);

    if (p.startsWith('/img/')) {
      const obj = await env.IMAGES.get(p.slice(5), { type: 'stream', cacheTtl: 86400 });
      if (!obj) return new Response('Not found', { status: 404 });
      return new Response(obj, {
        headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' },
      });
    }

    const access = await handleAccess(req, env, url);
    if (access) return access;

    if (!p.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (method !== 'GET' && method !== 'HEAD') {
      const origin = req.headers.get('origin');
      let ok = !origin;
      try { ok = ok || new URL(origin).host === url.host; } catch { ok = false; } // "null" origin and junk are refused
      if (!ok) return bad('Forbidden', 403);
    }
    if (p.startsWith('/api/fin/')) return handleFinance(req, env, ctx);
    if (p.startsWith('/api/ent/')) return handleEnterprise(req, env, ctx);
    await init(env.DB);
    const db = env.DB;

    if (p === '/api/models' && method === 'GET') return json({ models: await listModels(db, true) }, 200, { 'cache-control': 'public, max-age=60' });

    if (p === '/api/contact' && method === 'POST') {
      let b;
      try { b = await req.json(); } catch { return bad('Invalid request'); }
      if (b.web) return json({ ok: true }); // honeypot
      const m = {
        name: String(b.name || '').trim().slice(0, 120),
        email: String(b.email || '').trim().slice(0, 200),
        phone: String(b.phone || '').trim().slice(0, 50),
        msg: String(b.msg || '').trim().slice(0, 5000),
        lang: LANGS.includes(b.lang) ? b.lang : 'en',
      };
      if (!m.name || !m.msg || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.email)) return bad('Please fill in name, email and message.');
      const ip = req.headers.get('cf-connecting-ip') || '';
      const recent = await db.prepare('SELECT COUNT(*) AS n FROM messages WHERE ip = ? AND created > ?').bind(ip, Date.now() - 3600e3).first();
      if (recent.n >= 5) return bad('Too many messages. Please call or email us.', 429);
      const r = await db.prepare('INSERT INTO messages (name,email,phone,msg,lang,ip,created) VALUES (?,?,?,?,?,?,?)')
        .bind(m.name, m.email, m.phone, m.msg, m.lang, ip, Date.now()).run();
      let sent = false;
      try { sent = await sendMail(env, m); } catch (e) { console.error('mail failed', e); }
      if (sent) await db.prepare('UPDATE messages SET sent = 1 WHERE id = ?').bind(r.meta.last_row_id).run();
      return json({ ok: true });
    }

    if (p === '/api/admin/login' && method === 'POST') {
      let b;
      try { b = await req.json(); } catch { return bad('Invalid request'); }
      if (!env.ADMIN_PASSWORD) return bad('ADMIN_PASSWORD is not set', 500);
      if (!safeEq(String(b.password || ''), env.ADMIN_PASSWORD)) {
        await new Promise((r) => setTimeout(r, 800));
        return bad('Wrong password', 401);
      }
      const exp = Date.now() + SESSION_HOURS * 3600e3;
      const tok = exp + '.' + (await hmac(env.ADMIN_PASSWORD, 'admin:' + exp));
      return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=${tok}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}` });
    }
    if (p === '/api/admin/logout' && method === 'POST')
      return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });

    if (p.startsWith('/api/admin/')) {
      if (!(await isAdmin(req, env))) return bad('Unauthorized', 401);
      const all = async () => json({ models: await listModels(db, false) });

      if (p === '/api/admin/models' && method === 'GET') return all();
      if (p === '/api/admin/models' && method === 'POST') {
        let b; try { b = await req.json(); } catch { return bad('Invalid request'); }
        const c = clean(b); if (!c) return bad('Name is required');
        const min = await db.prepare('SELECT MIN(sort) AS s FROM models').first();
        await db.prepare('INSERT INTO models (id,cat,vis,sort,data,updated) VALUES (?,?,?,?,?,?)')
          .bind(crypto.randomUUID(), c.cat, c.vis, (min.s ?? 1) - 1, c.data, Date.now()).run();
        return all();
      }
      const mm = p.match(/^\/api\/admin\/models\/([\w-]+)$/);
      if (mm && method === 'PUT') {
        let b; try { b = await req.json(); } catch { return bad('Invalid request'); }
        const c = clean(b); if (!c) return bad('Name is required');
        await db.prepare('UPDATE models SET cat=?, vis=?, data=?, updated=? WHERE id=?').bind(c.cat, c.vis, c.data, Date.now(), mm[1]).run();
        return all();
      }
      if (mm && method === 'DELETE') {
        await db.prepare('DELETE FROM models WHERE id=?').bind(mm[1]).run();
        return all();
      }
      if (p === '/api/admin/order' && method === 'POST') {
        let b; try { b = await req.json(); } catch { return bad('Invalid request'); }
        const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x) => typeof x === 'string').slice(0, 500);
        if (ids.length) await db.batch(ids.map((id, i) => db.prepare('UPDATE models SET sort=? WHERE id=?').bind(i, id)));
        return all();
      }
      if (p === '/api/admin/upload' && method === 'POST') {
        const type = req.headers.get('content-type') || '';
        if (!type.startsWith('image/')) return bad('Image expected');
        const buf = await req.arrayBuffer();
        if (buf.byteLength > 8 * 1024 * 1024) return bad('Image too large (max 8 MB)');
        const key = 'm/' + crypto.randomUUID() + '.jpg';
        await env.IMAGES.put(key, buf);
        return json({ url: '/img/' + key });
      }
      if (p === '/api/admin/messages' && method === 'GET') {
        const { results } = await db.prepare('SELECT id,name,email,phone,msg,lang,sent,created FROM messages ORDER BY created DESC LIMIT 200').all();
        return json({ messages: results });
      }
    }
    return bad('Not found', 404);
  },
  async email(message, env, ctx) {
    await handleEmail(message, env, ctx);
  },
  async scheduled(event, env, ctx) {
    try { await handleScheduled(event, env, ctx); }
    finally { if (event.cron === '0 2 * * *') await entDaily(env); }
  },
};
