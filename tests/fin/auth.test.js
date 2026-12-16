import { describe, it, expect } from 'vitest';
import { call, setupOwner, login, createUser, OWNER, env } from './helpers.js';

describe('setup', () => {
  it('requires correct token and runs only once', async () => {
    expect((await call('/api/fin/setup', { method: 'POST', body: { token: 'wrong', ...OWNER } })).status).toBe(403);
    expect((await call('/api/fin/setup', { method: 'POST', body: { token: 'setup-test', ...OWNER } })).status).toBe(200);
    expect((await call('/api/fin/setup', { method: 'POST', body: { token: 'setup-test', ...OWNER, email: 'x@y.ge' } })).status).toBe(403);
    const u = await env.DB.prepare('SELECT role, ai_consent_at FROM fin_users').first();
    expect(u.role).toBe('owner');
    expect(u.ai_consent_at).toBeGreaterThan(0);
  });
  it('rejects short passwords', async () => {
    expect((await call('/api/fin/setup', { method: 'POST', body: { token: 'setup-test', ...OWNER, password: 'short' } })).status).toBe(400);
  });
});

describe('login / me / logout', () => {
  it('logs in, reports me, logs out', async () => {
    const cookie = await setupOwner();
    expect(cookie).toMatch(/^toma_fin=/);
    const me = await call('/api/fin/me', { cookie });
    expect(me.status).toBe(200);
    expect(me.data.user.role).toBe('owner');
    expect((await call('/api/fin/me')).status).toBe(401);
    await call('/api/fin/logout', { method: 'POST', cookie });
    expect((await call('/api/fin/me', { cookie })).status).toBe(401);
  });
  it('wrong password is 401 and rate-limits after 10 failures', async () => {
    await setupOwner();
    const bad = () => call('/api/fin/login', { method: 'POST', body: { email: OWNER.email, password: 'nope-nope-nope' }, headers: { 'cf-connecting-ip': '9.9.9.9' } });
    expect((await bad()).status).toBe(401);
    for (let i = 0; i < 9; i++) await bad();
    expect((await bad()).status).toBe(429);
    // other IP unaffected
    expect(await login(OWNER.email, OWNER.password, '8.8.8.8')).toMatch(/^toma_fin=/);
  });
  it('expired session is rejected', async () => {
    const cookie = await setupOwner();
    await env.DB.prepare('UPDATE fin_sessions SET expires = 1').run();
    expect((await call('/api/fin/me', { cookie })).status).toBe(401);
  });
});

describe('users', () => {
  it('owner manages users; staff cannot; audit is written without secrets', async () => {
    const owner = await setupOwner();
    const { r, cookie: staff } = await createUser(owner, { email: 's@toma.ge', name: 'Staff', role: 'staff', password: 'staff-pass-123' });
    expect(r.status).toBe(200);
    expect(r.data.user.role).toBe('staff');
    expect(r.data.user.pw_hash).toBeUndefined();
    expect((await call('/api/fin/users', { cookie: staff })).status).toBe(403);
    const list = await call('/api/fin/users', { cookie: owner });
    expect(list.data.users.length).toBe(2);
    const upd = await call('/api/fin/users/' + r.data.user.id, { method: 'PUT', cookie: owner, body: { ai_consent: true, name: 'Staff 2' } });
    expect(upd.status).toBe(200);
    expect(upd.data.user.ai_consent_at).toBeGreaterThan(0);
    const a = await env.DB.prepare("SELECT action, after FROM fin_audit WHERE action IN ('user.create','user.update') ORDER BY id").all();
    expect(a.results.map((x) => x.action)).toEqual(['user.create', 'user.create', 'user.update']) // setup owner + staff + update;
    for (const x of a.results) { expect(x.after).not.toMatch(/pw_hash|pw_salt/); }
  });
  it('deactivated user loses access', async () => {
    const owner = await setupOwner();
    const { r, cookie: staff } = await createUser(owner, { email: 's@toma.ge', name: 'S', role: 'staff', password: 'staff-pass-123' });
    await call('/api/fin/users/' + r.data.user.id, { method: 'PUT', cookie: owner, body: { active: false } });
    expect((await call('/api/fin/me', { cookie: staff })).status).toBe(401);
  });
  it('cannot demote or deactivate the last owner', async () => {
    const owner = await setupOwner();
    const me = (await call('/api/fin/me', { cookie: owner })).data.user;
    expect((await call('/api/fin/users/' + me.id, { method: 'PUT', cookie: owner, body: { role: 'accountant' } })).status).toBe(400);
    expect((await call('/api/fin/users/' + me.id, { method: 'PUT', cookie: owner, body: { active: false } })).status).toBe(400);
  });
  it('duplicate email is 409', async () => {
    const owner = await setupOwner();
    const u = { email: 'a@toma.ge', name: 'A', role: 'accountant', password: 'acc-pass-1234' };
    await createUser(owner, u);
    expect((await call('/api/fin/users', { method: 'POST', cookie: owner, body: u })).status).toBe(409);
  });
});

describe('session lifetime', () => {
  it('lasts 7 days in cookie and in DB', async () => {
    await setupOwner();
    const before = Date.now();
    const r = await call('/api/fin/login', { method: 'POST', body: { email: OWNER.email, password: OWNER.password } });
    expect(r.status).toBe(200);
    expect(r.res.headers.get('set-cookie')).toContain('Max-Age=604800');
    const s = await env.DB.prepare('SELECT expires FROM fin_sessions ORDER BY expires DESC LIMIT 1').first();
    expect(s.expires - before).toBeGreaterThanOrEqual(7 * 24 * 3600e3 - 5000);
    expect(s.expires - before).toBeLessThanOrEqual(7 * 24 * 3600e3 + 5000);
  });
});
