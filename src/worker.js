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
import { site, loadContent, listModels } from './site/content.js';
import { renderPage, renderMissing, langOfPath, langOfRequest, sitemap } from './site/page.js';
import { handleContact } from './site/contact.js';

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
const bad = (msg, status = 400) => json({ error: msg }, status);

/* ---------- the public page ---------- */
const PAGE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
const html = (body, status = 200, cache = 'public, max-age=60') =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': cache, ...PAGE_HEADERS } });
// The old pages are sections of the one page now; bookmarks and search results land on the right one.
const MOVED = { '/cargo-trailers': '/#cargo', '/teardrop-campers': '/#campers', '/about': '/#about', '/partners': '/#contact', '/contact': '/#contact', '/admin': '/', '/index.html': '/' };
const IMAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function publicSite(req, env, url) {
  const p = url.pathname;
  if (req.method !== 'GET' && req.method !== 'HEAD') return bad('Not found', 404);
  const moved = MOVED[p.replace(/\/+$/, '') || '/'];
  if (moved && p !== '/') return Response.redirect(url.origin + moved, 301);
  const lang = langOfPath(p);
  if (lang) {
    if (p.length > 3 && p.endsWith('/')) return Response.redirect(url.origin + p.slice(0, -1), 301);
    const c = await loadContent(env);
    let models = [];
    try { models = await listModels(env.DB, true); } catch { models = []; } // a fresh database has no models table until the panel adds one
    // ?sent= is where the contact form comes back to: that answer is for one visitor and is never cached.
    const sent = url.searchParams.get('sent');
    const note = sent === '1' ? 'sent' : sent === '0' ? 'fail' : '';
    return html(renderPage(lang, c.content, models, { note }), 200, note ? 'no-store' : undefined);
  }
  if (p === '/sitemap.xml') return new Response(sitemap(), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  const res = await env.ASSETS.fetch(req);
  if (res.status === 404 || (res.headers.get('content-type') || '').startsWith('text/html') && p !== '/privacy' && p !== '/privacy.html') {
    return html(renderMissing(langOfRequest(req)), 404, 'no-store');
  }
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(PAGE_HEADERS)) out.headers.set(k, v);
  // Files named with ?v= change their name when they change: browsers may keep them for a year.
  if (url.searchParams.has('v')) out.headers.set('cache-control', 'public, max-age=31536000, immutable');
  else if (/\.(svg|png|ico)$/.test(p)) out.headers.set('cache-control', 'public, max-age=86400');
  return out;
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

/* ---------- the page's texts, photos and models, edited from auth.tomatrailers.com ---------- */
// Like Access: only a Worker with a service binding reaches it. The panel decides who may edit; this only checks the data.
export class SiteContent extends WorkerEntrypoint {
  get() { return site.get(this.env); }
  save(q) { return site.save(this.env, q); }
  history() { return site.history(this.env); }
  restore(q) { return site.restore(this.env, q); }
  upload(q) { return site.upload(this.env, q); }
  saveModel(q) { return site.saveModel(this.env, q); }
  deleteModel(q) { return site.deleteModel(this.env, q); }
  orderModels(q) { return site.orderModels(this.env, q); }
  messages(q) { return site.messages(this.env, q); }
}

/* ---------- router ---------- */
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    const method = req.method;
    // One address for the site: the sign-in cookie and Google's return address belong to the apex.
    if (url.host === 'www.tomatrailers.com' || (url.host === 'tomatrailers.com' && url.protocol === 'http:')) return Response.redirect(`https://tomatrailers.com${p}${url.search}`, 301);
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
      const key = p.slice(5);
      const obj = await env.IMAGES.get(key, { type: 'stream', cacheTtl: 86400 });
      if (!obj) return new Response('Not found', { status: 404 });
      return new Response(obj, {
        headers: { 'content-type': IMAGE_TYPES[key.split('.').pop()] || 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
      });
    }

    const access = await handleAccess(req, env, url);
    if (access) return access;

    if (!p.startsWith('/api/')) return publicSite(req, env, url);
    if (method !== 'GET' && method !== 'HEAD') {
      const origin = req.headers.get('origin');
      let ok = !origin;
      try { ok = ok || new URL(origin).host === url.host; } catch { ok = false; } // "null" origin and junk are refused
      if (!ok) return bad('Forbidden', 403);
    }
    if (p.startsWith('/api/fin/')) return handleFinance(req, env, ctx);
    if (p.startsWith('/api/ent/')) return handleEnterprise(req, env, ctx);
    if (p === '/api/contact' && method === 'POST') return handleContact(req, env, url);
    if (p === '/api/models' && method === 'GET') {
      let models = [];
      try { models = await listModels(env.DB, true); } catch { models = []; }
      return json({ models }, 200, { 'cache-control': 'public, max-age=60' });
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
