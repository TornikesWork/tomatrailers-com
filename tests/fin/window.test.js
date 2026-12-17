// Finance through the shared window and its list (AUTH binding). The other service is played here; its own tests live in toma-auth.
import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:workers';
import worker from '../../src/worker.js';
import { handleEmail, telegramWebhook } from '../../src/fin/intake.js';

const F = 'https://finance.tomatrailers.com', ctx = { waitUntil() {}, passThroughOnException() {} };
let got, may, e;
beforeEach(() => {
  got = null; may = () => null;
  e = Object.assign({}, env, { FINANCE_GOOGLE: '1', TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_WEBHOOK_SECRET: 'sec', AUTH: { exchange: async () => got, may: async (q) => may(q) } });
});
const hit = (path, init = {}) => worker.fetch(new Request(F + path, init), e, ctx);
const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]);
const down = () => { throw new Error('down'); };
const as = (role) => () => ({ role });
const who = (id, { role = 'staff', google = true, was = [], gmail, ...over } = {}) => ({
  person: { id: `a-${id}`, name: id, email: `${id}@example.test`, emailOk: true, picture: '', ...over }, role, was,
  google: google ? { sub: `sub-${id}`, email: gmail || over.email || `${id}@example.test`, name: id } : null,
  accounts: [google ? { provider: 'google', subject: `sub-${id}` } : { provider: 'facebook', subject: `fb-${id}` }],
});
async function enter(answer) {
  const a = await hit('/auth/start?auto=1'), to = new URL(a.headers.get('location'));
  expect(to.origin + to.pathname).toBe('https://auth.tomatrailers.com/login');
  expect(to.searchParams.get('site')).toBe('finance');
  got = answer;
  const b = await hit(`/auth/return?code=x&state=${to.searchParams.get('state')}`, { headers: { cookie: cookies(a)[0] } });
  return { to: b.headers.get('location'), cookie: cookies(b).find((c) => /^toma_fin=./.test(c)) };
}
const api = (path, cookie = '', method = 'GET', body) => hit('/api/fin' + path, { method, headers: { cookie, origin: F, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
const me = async (cookie) => { const r = await api('/me', cookie); return r.status === 200 ? (await r.json()).user : r.status; };
const row = (where, v) => env.DB.prepare(`SELECT * FROM fin_users WHERE ${where} = ?`).bind(v).first();
/** An account from before: Google number known to the site's list, finance account by the same address. */
const before = (id, role) => env.DB.batch([
  env.DB.prepare("INSERT INTO site_people (id, sub, email, name, status, created, seen) VALUES (?,?,?,?,'approved',1,1)").bind(`p-${id}`, `sub-${id}`, `${id}@example.test`, id),
  env.DB.prepare("INSERT INTO site_grants VALUES (?, 'finance')").bind(`p-${id}`),
  env.DB.prepare("INSERT INTO fin_users (id,email,name,role,pw_hash,pw_salt,active,created) VALUES (?,?,?,?,'x','x',1,1)").bind(`u-${id}`, `${id}@example.test`, id, role),
]);

describe('finance through the shared window', () => {
  it('somebody known keeps their account; the level comes from the panel and follows it at once', async () => {
    await before('acc', 'staff');
    may = as('accountant');
    const { to, cookie } = await enter(who('acc', { role: 'accountant' }));
    expect(to).toBe('/#/');
    expect(await me(cookie)).toEqual({ id: 'u-acc', email: 'acc@example.test', name: 'acc', role: 'accountant', ai_consent_at: null });
    expect((await row('id', 'u-acc')).role).toBe('accountant');
    expect((await api('/reports/trend', cookie)).status).not.toBe(403);
    may = as('staff');
    expect((await me(cookie)).role).toBe('staff');
    expect((await api('/reports/trend', cookie)).status).toBe(403);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fin_audit WHERE action = 'user.update' AND entity_id = 'u-acc'").first()).n).toBe(2);
  });

  it('a removed right, an unknown level, the level "owner" for somebody else and a failure close an open session at once', async () => {
    may = as('staff');
    const { cookie } = await enter(who('ana'));
    for (const no of [() => null, as('boss'), as('owner'), () => ({}), down]) {
      may = as('staff'); expect((await me(cookie)).role).toBe('staff');
      may = no; expect(await me(cookie)).toBe(401);
    }
  });

  it('an old permission opens nothing and an old session has to sign in again', async () => {
    await before('ana', 'accountant');
    const { createSession } = await import('../../src/fin/auth.js');
    const cookie = 'toma_fin=' + (await createSession(env.DB, 'u-ana'));
    const asked = []; may = (q) => { asked.push(q); return { role: 'accountant' }; };
    expect(await me(cookie)).toBe(401);
    expect(asked).toEqual([]);
    await enter(who('ana', { role: 'accountant' }));
    expect((await me(cookie)).id).toBe('u-ana');
    expect(asked).toEqual([{ site: 'finance', person: 'a-ana' }]);
  });

  it("the owner's first sign-in makes the owner account", async () => {
    may = down;
    const { cookie } = await enter(who('owner', { role: 'owner' }));
    expect(await me(cookie)).toMatchObject({ email: 'owner@example.test', role: 'owner' });
  });

  it('the owner is the owner on a fresh or restored database too, whatever address their profile shows', async () => {
    may = down;
    await env.DB.prepare("INSERT INTO fin_users (id,email,name,role,pw_hash,pw_salt,active,created) VALUES ('u-old','owner@example.test','owner','owner','x','x',1,1)").run();
    const a = await enter(who('owner', { role: 'owner', emailOk: false, email: 'other@example.test', gmail: 'owner@example.test' }));
    expect(await me(a.cookie)).toMatchObject({ id: 'u-old', role: 'owner' });
    await env.DB.prepare("DELETE FROM fin_users").run();
    const b = await enter(who('owner2', { role: 'owner', emailOk: false, email: '', gmail: 'owner@example.test' }));
    expect(await me(b.cookie)).toMatchObject({ email: 'owner@example.test', role: 'owner' });
  });

  it('the owner keeps the account, their open session and the app while the list is down', async () => {
    await before('owner', 'owner');
    const { createSession } = await import('../../src/fin/auth.js');
    may = down;
    expect((await me('toma_fin=' + (await createSession(env.DB, 'u-owner')))).role).toBe('owner');
    const { cookie } = await enter(who('owner', { role: 'owner' }));
    expect(await me(cookie)).toMatchObject({ id: 'u-owner', role: 'owner' });
  });

  it("nobody gets somebody else's account by address: not by Facebook, not by another Google account", async () => {
    await before('owner', 'owner');
    may = as('staff');
    for (const thief of [who('t1', { email: 'owner@example.test', emailOk: false, google: false }), who('t2', { email: 'owner@example.test' })]) {
      const { cookie } = await enter(thief), user = await me(cookie);
      expect(user).toMatchObject({ email: '', role: 'staff' });
      expect(user.id).not.toBe('u-owner');
    }
    expect(await row('id', 'u-owner')).toMatchObject({ email: 'owner@example.test', role: 'owner', auth: null });
    may = down;
    for (const [id, over] of [['t3', { role: 'owner', email: 'owner@example.test', google: false }], ['t4', { role: 'owner' }], ['t5', { email: 'owner@example.test' }]]) await enter(who(id, over));
    const owners = (await env.DB.prepare("SELECT COUNT(*) AS n FROM fin_users WHERE role = 'owner'").first()).n;
    expect(owners).toBe(1);
  });

  it('an account already joined to one person is not given to another with the same old Google number', async () => {
    await before('ana', 'staff'); may = as('staff');
    await enter(who('ana'));
    const { cookie } = await enter({ ...who('eve', { google: false }), accounts: [{ provider: 'google', subject: 'sub-ana' }] });
    expect((await me(cookie)).id).not.toBe('u-ana');
  });

  it('after two accounts are joined the person keeps theirs; a second sign-in makes no second account', async () => {
    may = as('staff');
    await enter(who('one', { google: false }));
    const { id } = await row('auth', 'a-one');
    const { cookie } = await enter(who('two', { google: false, was: ['a-one'] }));
    expect((await me(cookie)).id).toBe(id);
    await enter(who('two', { google: false }));
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM fin_users').first()).n).toBe(1);
  });

  it('an account switched off in finance stays out', async () => {
    await before('ana', 'staff'); may = as('staff');
    await env.DB.prepare('UPDATE fin_users SET active = 0').run();
    expect(await enter(who('ana'))).toEqual({ to: '/#/login/off', cookie: undefined });
  });

  it('a bad return, an unknown level, a failure, the old return address and the password give no session', async () => {
    for (const path of ['/auth/return', '/auth/return?code=x&state=wrong', '/auth/callback?code=x&state=y']) {
      const r = await hit(path);
      expect(r.headers.get('location')).toBe('/#/login/failed');
      expect(cookies(r).some((c) => /^toma_fin=./.test(c))).toBe(false);
    }
    const no = { to: '/#/login/failed', cookie: undefined };
    expect(await enter(null)).toEqual(no);
    expect(await enter(who('ana', { role: 'boss' }))).toEqual(no);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM fin_users').first()).n).toBe(0);
    e.AUTH.exchange = async () => down();
    expect(await enter(null)).toEqual(no);
    expect((await api('/login', '', 'POST', { email: 'a@b.ge', password: 'x' })).status).toBe(403);
    expect(await (await api('/signin')).json()).toEqual({ google: true, panel: 'https://auth.tomatrailers.com/panel#work' });
  });

  it('here the owner changes only the name, the AI consent and on/off; people and levels are in the panel', async () => {
    await before('owner', 'owner'); may = as('staff');
    await enter(who('fb', { google: false, emailOk: false }));
    const { id } = await row('auth', 'a-fb'), { cookie } = await enter(who('owner', { role: 'owner' }));
    expect((await api('/users', cookie, 'POST', { email: 'n@example.test', name: 'N', role: 'owner' })).status).toBe(403);
    const r = await api('/users/' + id, cookie, 'PUT', { name: 'New', email: 'x@example.test', role: 'owner', ai_consent: true, active: true });
    expect((await r.json()).user).toMatchObject({ name: 'New', email: '', role: 'staff', ai_consent_at: expect.any(Number) });
    expect((await row('id', id)).email).toBe('auth:a-fb');
    expect((await (await api('/users', cookie)).json()).users.map((u) => u.email).sort()).toEqual(['', 'owner@example.test']);
  });

  it('receipts by email and Telegram follow the same list', async () => {
    await before('owner', 'owner'); await before('ana', 'staff'); may = as('staff');
    await enter(who('ana'));
    await env.DB.batch([
      env.DB.prepare("INSERT INTO fin_settings (key, value) VALUES ('email_senders', 'ana@example.test') ON CONFLICT(key) DO UPDATE SET value = excluded.value"),
      env.DB.prepare("INSERT INTO fin_telegram_links (chat_id, user_id, created) VALUES ('5', 'u-ana', 1)"),
    ]);
    const send = async () => { let no = null; await handleEmail({ from: 'ana@example.test', rawSize: 9, raw: new TextEncoder().encode('Subject: x\r\n\r\nx'), setReject: (w) => { no = w; } }, e, ctx); return no; };
    const texts = [];
    const tell = async () => {
      await telegramWebhook(new Request(F + '/hooks/telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'sec' }, body: JSON.stringify({ message: { message_id: 1, chat: { id: 5 }, text: 'x' } }) }), e, ctx,
        async (u, init) => { texts.push(JSON.parse(init.body).text); return Response.json({ ok: true, result: {} }); });
      return texts.at(-1);
    };
    expect(await send()).toBeNull();
    expect(await tell()).not.toContain('წვდომა აღარ');
    for (const no of [() => null, down]) {
      may = no;
      expect(await send()).toBeTruthy();
      expect(await tell()).toContain('წვდომა აღარ');
    }
  });
});
