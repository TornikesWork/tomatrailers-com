// Google sign-in: authorization code + PKCE, id_token checked against Google's keys.
// Same rules as the app (toma-designer, cloud/src/rules.js).
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISS = ['https://accounts.google.com', 'accounts.google.com'];
const SKEW = 60;

const enc = new TextEncoder();
export const b64url = (a) => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
export const sha = async (t) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(t))));
export const cleanEmail = (v) => String(v ?? '').trim().toLowerCase();

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const part = (s) => JSON.parse(new TextDecoder().decode(bytes(s)));

/** `quiet`: the person is coming from our own menu, so Google is not asked to show its account chooser. */
export async function authUrl(env, redirect, { state, verifier, nonce }, quiet = false) {
  const to = new URL(AUTH);
  to.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: await sha(verifier), code_challenge_method: 'S256', ...(!quiet && { prompt: 'select_account' }),
  }).toString();
  return to.toString();
}

async function verifyIdToken(token, keys, { aud, nonce }) {
  const [h, p, s, more] = String(token).split('.');
  if (!h || !p || !s || more !== undefined) throw new Error('token shape');
  const head = part(h);
  if (head.alg !== 'RS256') throw new Error('token alg');
  const jwk = keys.find((k) => k.kid === head.kid && k.kty === 'RSA');
  if (!jwk) throw new Error('token key');
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(s), enc.encode(`${h}.${p}`)))) throw new Error('token signature');
  const c = part(p);
  if (c.aud !== aud) throw new Error('token aud');
  if (!ISS.includes(c.iss)) throw new Error('token iss');
  if (typeof c.exp !== 'number' || c.exp < Date.now() / 1000 - SKEW) throw new Error('token expired');
  if (!nonce || c.nonce !== nonce) throw new Error('token nonce');
  if (c.email_verified !== true || !cleanEmail(c.email)) throw new Error('email not verified');
  if (typeof c.sub !== 'string' || !c.sub) throw new Error('token sub');
  const picture = typeof c.picture === 'string' && /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(c.picture) ? c.picture : '';
  return { sub: c.sub, email: cleanEmail(c.email), name: String(c.name || c.email).slice(0, 100), picture };
}

/** The signed-in person's profile, or a throw. */
export async function exchange(env, redirect, code, { verifier, nonce }) {
  const t = await fetch(TOKEN, {
    method: 'POST',
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }),
  });
  if (!t.ok) throw new Error(`token ${t.status}`);
  const { id_token } = await t.json();
  const certs = await (await fetch(CERTS)).json();
  return verifyIdToken(id_token, certs.keys, { aud: env.GOOGLE_CLIENT_ID, nonce });
}
