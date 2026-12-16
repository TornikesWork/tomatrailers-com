import { json, bad } from '../fin/http.js';
import { currentUser, endSession, sessionCookie } from './auth.js';
import { routes as rateRoutes } from './rates.js';
import { routes as itemRoutes } from './items.js';
import { routes as planRoutes } from './planning.js';
import { routes as historyRoutes } from './history.js';

const routes = [
  { method: 'GET', path: '/me', handler: ({ user }) => json({ user: { email: user.email, name: user.name, owner: user.owner } }) },
  { method: 'POST', path: '/logout', anyone: true, handler: async ({ req, env }) => {
    await endSession(req, env.DB);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('') });
  } },
  ...rateRoutes, ...itemRoutes, ...planRoutes, ...historyRoutes,
];
const ROUTES = routes.map((r) => ({ ...r, re: new RegExp('^/api/ent' + r.path.replace(/:(\w+)/g, '(?<$1>[\\w-]+)') + '$') }));

/** People with the grant read; only the owner changes things. `anyone` marks a change to one's own session. */
export const mayUse = (user, route) => user.owner || route.method === 'GET' || !!route.anyone;

export async function handleEnterprise(req, env, ctx) {
  const url = new URL(req.url);
  const here = ROUTES.map((r) => [r, url.pathname.match(r.re)]).filter(([, m]) => m);
  if (!here.length) return bad('Not found', 404);
  const hit = here.find(([r]) => r.method === req.method);
  if (!hit) return bad('Method not allowed', 405);
  const [route, match] = hit;
  // Another site must not be able to act with this person's cookie.
  if (route.method !== 'GET' && req.headers.get('origin') !== url.origin) return bad('Forbidden', 403);
  const user = await currentUser(req, env);
  if (!user) return bad('Unauthorized', 401);
  if (!mayUse(user, route)) return bad('Forbidden', 403);
  try {
    return await route.handler({ req, env, ctx, url, user, params: match.groups || {} });
  } catch (e) {
    if (e && e.status) return bad(e.message, e.status);
    console.error('enterprise error', e);
    return bad('Server error', 500);
  }
}
