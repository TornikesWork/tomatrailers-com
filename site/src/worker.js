// tomatrailers.com: the one-page showcase, in its own Worker (tomatrailers-site) so that releasing it never redeploys finance or enterprise.
// Everything on this address that is not the page (the Telegram hook, the old sign-in paths, the contact form for now,
// /finance and /enterprise redirects) is handed to the tomatrailers-com Worker through the FIN service binding, unchanged.
import { WorkerEntrypoint } from 'cloudflare:workers';
import { site, loadContent, listModels } from './content.js';
import { renderPage, renderMissing, langOfPath, langOfRequest, sitemap } from './page.js';

const PAGE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
const html = (body, status = 200, cache = 'public, max-age=60') =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': cache, ...PAGE_HEADERS } });
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

// The old pages are sections of the one page now; bookmarks and search results land on the right one.
const MOVED = { '/cargo-trailers': '/#cargo', '/teardrop-campers': '/#campers', '/about': '/#about', '/partners': '/#contact', '/contact': '/#contact', '/admin': '/', '/index.html': '/' };
const IMAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
// Paths of the tomatrailers-com Worker that live on this address.
export const FORWARD = /^\/(?:hooks\/telegram$|people$|auth\/|finance(?:\/|$)|enterprise(?:\/|$)|api\/(?:me$|logout$|people|fin\/|ent\/|contact$))/;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    // One address for the site: the apex over https.
    if (url.host === 'www.tomatrailers.com' || (url.host === 'tomatrailers.com' && url.protocol === 'http:')) return Response.redirect(`https://tomatrailers.com${p}${url.search}`, 301);
    if (FORWARD.test(p)) return env.FIN.fetch(req);

    if (p.startsWith('/img/')) {
      const key = p.slice(5);
      const obj = await env.IMAGES.get(key, { type: 'stream', cacheTtl: 86400 });
      if (!obj) return new Response('Not found', { status: 404 });
      return new Response(obj, {
        headers: { 'content-type': IMAGE_TYPES[key.split('.').pop()] || 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
      });
    }
    if (p === '/api/models') {
      let models = [];
      try { models = await listModels(env.DB, true); } catch { models = []; }
      return json({ models }, 200, { 'cache-control': 'public, max-age=60' });
    }
    if (p.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    if (req.method !== 'GET' && req.method !== 'HEAD') return json({ error: 'Not found' }, 404);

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
    if (res.status === 404 || ((res.headers.get('content-type') || '').startsWith('text/html') && p !== '/privacy' && p !== '/privacy.html')) {
      return html(renderMissing(langOfRequest(req)), 404, 'no-store');
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(PAGE_HEADERS)) out.headers.set(k, v);
    // Files named with ?v= change their name when they change: browsers may keep them for a year.
    if (url.searchParams.has('v')) out.headers.set('cache-control', 'public, max-age=31536000, immutable');
    else if (/\.(svg|png|ico)$/.test(p)) out.headers.set('cache-control', 'public, max-age=86400');
    return out;
  },
};

/* ---------- the page's texts, photos, models and messages, edited from auth.tomatrailers.com ---------- */
// Only a Worker with a service binding reaches it. The panel decides who may edit; this only checks the data.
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
