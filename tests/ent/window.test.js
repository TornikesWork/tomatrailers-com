// The shared window and its list (AUTH binding). The other service is played here; its own tests live in toma-auth.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, E, cookies, fakeGoogle, google, grant, hit, old } from './helpers.js';
import { allowed } from '../../src/site/access.js';

let got, may, e;
beforeEach(() => {
  got = null; may = () => null;
  e = { ...env, AUTH: { exchange: async () => got, may: async (q) => may(q) } };
});
afterEach(() => vi.restoreAllMocks());

const who = (id, over = {}, subs = [`sub-${id}`]) => ({
  person: { id: `a-${id}`, name: id, email: `${id}@example.test`, emailOk: true, picture: '', ...over },
  accounts: subs.length ? subs.map((subject) => ({ provider: 'google', subject })) : [{ provider: 'facebook', subject: `fb-${id}` }], was: [],
});
async function enter(answer, path = '/auth/start?auto=1') {
  const a = await hit(path, {}, e), to = new URL(a.headers.get('location'));
  expect(to.origin + to.pathname).toBe('https://auth.tomatrailers.com/login');
  expect(to.searchParams.get('site')).toBe('enterprise');
  got = answer;
  const b = await hit(`/auth/return?code=x&state=${to.searchParams.get('state')}`, { headers: { cookie: cookies(a)[0] } }, e);
  return { to: b.headers.get('location'), cookie: cookies(b).find((c) => c.startsWith('__Host-toma_ent=') && !c.endsWith('=')) };
}
const me = (cookie = '') => hit('/api/ent/me', { headers: { cookie } }, e);
const row = (id) => env.DB.prepare('SELECT * FROM site_people WHERE auth = ?').bind(`a-${id}`).first();
const viewer = () => ({ role: 'viewer' });

describe('enterprise through the shared window', () => {
  it('somebody known keeps their own number; the old list is not asked', async () => {
    await fakeGoogle(); await google('ana'); vi.restoreAllMocks();
    const { id } = await env.DB.prepare("SELECT id FROM site_people WHERE sub = 'sub-ana'").first(), asked = [];
    may = (q) => { asked.push(q); return { role: 'viewer' }; };
    const { to, cookie } = await enter(who('ana'));
    expect(to).toBe('/#/');
    expect((await (await me(cookie)).json()).user).toEqual({ email: 'ana@example.test', name: 'ana', owner: false });
    expect(asked).toEqual([{ site: 'enterprise', person: 'a-ana' }]);
    expect((await row('ana')).id).toBe(id);
  });

  it('a viewer reads and changes nothing', async () => {
    may = viewer;
    const { cookie } = await enter(who('ana'));
    expect((await hit('/api/ent/history', { headers: { cookie } }, e)).status).toBe(200);
    expect((await hit('/api/ent/rates', { method: 'PUT', body: '{}', headers: { cookie, origin: E } }, e)).status).not.toBe(200);
  });

  it('a removed right, an unknown level and a failure close an open session at once', async () => {
    may = viewer;
    const { cookie } = await enter(who('ana'));
    for (const no of [() => null, () => ({ role: 'boss' }), () => ({}), () => { throw new Error('down'); }]) {
      may = viewer; expect((await me(cookie)).status).toBe(200);
      may = no; expect((await me(cookie)).status).toBe(401);
    }
  });

  it('an old permission at /people opens nothing here, and an old session has to sign in again', async () => {
    await fakeGoogle(); await google('ana'); await grant('ana', 'approved', 'enterprise');
    const { cookie } = await google('ana'); vi.restoreAllMocks();
    expect((await hit('/api/ent/me', { headers: { cookie } }, old)).status).toBe(200);
    may = viewer;
    expect((await me(cookie)).status).toBe(401);
  });

  it("the owner gets in while the list is down; their address on somebody's Facebook opens nothing, finance neither", async () => {
    may = () => { throw new Error('down'); };
    expect((await (await me((await enter(who('owner'))).cookie)).json()).user.owner).toBe(true);
    const { cookie } = await enter(who('thief', { email: 'owner@example.test', emailOk: false }, []));
    expect((await me(cookie)).status).toBe(401);
    may = viewer;
    expect((await (await me(cookie)).json()).user).toEqual({ email: '', name: 'thief', owner: false });
    expect((await row('thief')).email).toBe('');
  });

  it('an unproven address does not borrow the finance permission of its real holder', async () => {
    await fakeGoogle(); await google('ana'); await grant('ana', 'approved', 'finance'); vi.restoreAllMocks();
    await enter(who('thief', { email: 'ana@example.test', emailOk: false }, []));
    const rows = (await env.DB.prepare("SELECT sub FROM site_people WHERE email = 'ana@example.test'").all()).results;
    expect(rows).toEqual([{ sub: 'sub-ana' }]);
    expect(await allowed(env, '', 'finance')).toBe(false);
  });

  it('signing in here never changes the address finance knows somebody by', async () => {
    await fakeGoogle(); await google('ana'); await grant('ana', 'approved', 'finance'); vi.restoreAllMocks();
    for (const over of [{ email: '', emailOk: false }, { email: 'ana@example.test', emailOk: false }, { email: 'new@example.test' }]) {
      await enter(who('ana', over));
      expect((await row('ana')).email).toBe('ana@example.test');
      expect(await allowed(env, 'ana@example.test', 'finance')).toBe(true);
    }
  });

  it('a row without an address gets the first confirmed one', async () => {
    await enter(who('bo', { emailOk: false }, []));
    expect((await row('bo')).email).toBe('');
    await enter(who('bo'));
    expect((await row('bo')).email).toBe('bo@example.test');
  });

  it('after two accounts are joined the person keeps their number', async () => {
    await enter(who('one', {}, []));
    const { id } = await row('one');
    await enter({ ...who('two', {}, []), was: ['a-one'] });
    expect((await row('two')).id).toBe(id);
  });

  it("no code, somebody else's state, a refusal and a failure give no session; the old return address is closed", async () => {
    for (const path of ['/auth/return', '/auth/return?code=x&state=wrong', '/auth/return?state=wrong']) {
      const r = await hit(path, {}, e);
      expect(r.headers.get('location')).toBe('/#/login/failed');
      expect(cookies(r).some((c) => /^__Host-toma_ent=./.test(c))).toBe(false);
    }
    expect((await enter(null)).cookie).toBeUndefined();
    e.AUTH.exchange = async () => { throw new Error('down'); };
    expect(await enter(null)).toEqual({ to: '/#/login/failed', cookie: undefined });
    expect((await hit('/auth/callback?code=x&state=y', {}, e)).headers.get('location')).toBe('/');
  });

  it('the button lets the person choose an account; from the menu an open session goes straight in', async () => {
    may = viewer;
    const { cookie } = await enter(who('ana'));
    expect((await hit('/auth/start?auto=1', { headers: { cookie } }, e)).headers.get('location')).toBe('/#/');
    expect(new URL((await hit('/auth/start', {}, e)).headers.get('location')).searchParams.get('choose')).toBe('1');
  });
});
