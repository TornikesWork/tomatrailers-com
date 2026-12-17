// enterprise.tomatrailers.com: only the enterprise app (files under public/enterprise) and /api/ent/*.
import { bad } from '../fin/http.js';
import { enterpriseSignIn } from './google.js';
import { windowReturn, windowStart } from './window.js';
import { handleEnterprise } from './router.js';

const HEADERS = {
  'x-robots-tag': 'noindex, nofollow', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

export async function enterpriseHost(req, env, ctx, url) {
  const p = url.pathname;
  if (env.AUTH && p === '/auth/start' && req.method === 'GET') return windowStart(req, env, url);
  if (env.AUTH && p === '/auth/return' && req.method === 'GET') return windowReturn(req, env);
  if (!env.AUTH && (p === '/auth/start' || p === '/auth/callback') && req.method === 'GET') return enterpriseSignIn(req, env, url);
  if (p.startsWith('/api/ent/')) return handleEnterprise(req, env, ctx);
  if (p.startsWith('/api/') || p.startsWith('/img/')) return bad('Not found', 404);
  const assetUrl = new URL(url);
  assetUrl.pathname = p === '/' ? '/enterprise/' : '/enterprise' + p;
  const res = await env.ASSETS.fetch(new Request(assetUrl, req));
  // The asset store answers an unknown path with the public site's page; that does not belong here.
  if (p !== '/' && (res.headers.get('content-type') || '').includes('text/html')) return new Response(null, { status: 302, headers: { location: '/' } });
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(HEADERS)) out.headers.set(k, v);
  return out;
}
