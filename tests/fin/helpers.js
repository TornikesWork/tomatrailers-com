import { SELF, env } from 'cloudflare:test';

export const OWNER = { email: 'owner@toma.ge', name: 'Owner', password: 'owner-pass-123' };

export async function call(path, { method = 'GET', body, cookie, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  let b;
  if (raw !== undefined) b = raw;
  else if (body !== undefined) { b = JSON.stringify(body); h['content-type'] = 'application/json'; }
  const r = await SELF.fetch('https://finance.tomatrailers.com' + path, { method, body: b, headers: h });
  let data = null;
  const ct = r.headers.get('content-type') || '';
  if (ct.includes('application/json')) data = await r.json();
  return { status: r.status, data, res: r };
}

export async function setupOwner() {
  await call('/api/fin/setup', { method: 'POST', body: { token: 'setup-test', ...OWNER } });
  return login(OWNER.email, OWNER.password);
}

export async function login(email, password, ip = '1.1.1.1') {
  const r = await call('/api/fin/login', { method: 'POST', body: { email, password }, headers: { 'cf-connecting-ip': ip } });
  const sc = r.res.headers.get('set-cookie') || '';
  return sc ? sc.split(';')[0] : null;
}

export async function createUser(ownerCookie, u) {
  const r = await call('/api/fin/users', { method: 'POST', cookie: ownerCookie, body: u });
  return { r, cookie: await login(u.email, u.password) };
}

export { env };
