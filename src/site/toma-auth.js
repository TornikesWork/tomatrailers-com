// What a site copies to use the one sign-in window. The site needs in wrangler.jsonc:
//   "services": [{ "binding": "AUTH", "service": "toma-auth", "entrypoint": "Sites" }]
// and its name and return address in toma-auth/src/sites.js.
const FLOW = '__Host-toma_sso';
const b64url = (a) => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const sha = async (t) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))));
const bake = (value, age) => `${FLOW}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;

/** Sends the person to the window. `to`: a short word of the site's own about where to continue, letters and digits only. `choose`: show the window even when already signed in, for use after signing out. `lang`: ka, en or ru, the language the site is shown in. */
export async function begin(site, { to = '', choose = false, lang = '', auth = 'https://auth.tomatrailers.com' } = {}) {
  const state = random(), verifier = random();
  const query = new URLSearchParams({ site, state, challenge: await sha(verifier), ...(choose && { choose: '1' }), ...(lang && { lang }) });
  return new Response(null, { status: 303, headers: { location: `${auth}/login?${query}`, 'cache-control': 'no-store', 'set-cookie': bake(`${site}.${state}.${verifier}.${/^\w*$/.test(to) ? to : ''}`, 1800) } });
}
/**
 * On the return address. { who, to, clear }; who is null when the sign-in is not good. Send `clear` as a set-cookie header either way.
 * who.person: the profile. who.accounts: proven numbers, for finding an old customer. who.was: older ids of the same person.
 * who.google: only when this sign-in began with Google. Only this may be shown to a list of permissions, never who.person.email.
 */
export async function finish(req, env, site) {
  const q = new URL(req.url).searchParams, raw = (req.headers.get('cookie') || '').split(/;\s*/).find((s) => s.startsWith(FLOW + '='))?.slice(FLOW.length + 1) || '';
  const [forSite, state, verifier, to = ''] = raw.split('.'), clear = bake('', 0);
  if (!state || !verifier || forSite !== site || q.get('state') !== state || !q.get('code')) return { who: null, to, clear };
  return { who: await env.AUTH.exchange({ site, code: q.get('code'), verifier }), to, clear };
}
