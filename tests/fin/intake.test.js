import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner, createUser } from './helpers.js';
import { handleEmail, telegramWebhook, guessMime } from '../../src/fin/intake.js';

const ctx = { waitUntil: () => {} };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function mail(from, attachments) {
  const b = 'XBOUNDARY';
  const parts = attachments.map(([name, type, data]) =>
    `--${b}\r\nContent-Type: ${type}; name="${name}"\r\nContent-Disposition: attachment; filename="${name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${data}\r\n`).join('');
  const raw = `From: ${from}\r\nTo: docs@tomatrailers.com\r\nSubject: invoice\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${b}"\r\n\r\n--${b}\r\nContent-Type: text/plain\r\n\r\nsee attached\r\n${parts}--${b}--\r\n`;
  const bytes = new TextEncoder().encode(raw);
  const m = { from, to: 'docs@tomatrailers.com', rawSize: bytes.length, raw: new Response(bytes).body, rejected: null, setReject(r) { this.rejected = r; } };
  return m;
}
const docs = () => env.DB.prepare('SELECT filename, mime, source, status FROM fin_documents ORDER BY created').all().then((r) => r.results);

describe('guessMime', () => {
  it('fixes common mistakes and uses the extension for octet-stream', () => {
    expect(guessMime('image/jpg', 'a.jpg')).toBe('image/jpeg');
    expect(guessMime('application/octet-stream', 'scan.PDF')).toBe('application/pdf');
    expect(guessMime('', 'x.heic')).toBe('image/heic');
  });
});

describe('email intake', () => {
  it('rejects unknown senders and stores attachments from allowed ones', async () => {
    const c = await setupOwner();
    const stranger = mail('evil@x.com', [['a.png', 'image/png', PNG]]);
    await handleEmail(stranger, env, ctx);
    expect(stranger.rejected).toBeTruthy();
    expect((await call('/api/fin/intake/email-senders', { method: 'PUT', cookie: c, body: { email_senders: 'Supplier@Ningbo.cn, me@gmail.com' } })).status).toBe(200);
    const ok = mail('supplier@ningbo.cn', [['inv.png', 'image/png', PNG], ['notes.txt', 'text/plain', 'aGk=']]);
    const r = await handleEmail(ok, env, ctx);
    expect(ok.rejected).toBeNull();
    expect(r).toEqual({ stored: 1, skipped: 1 });
    expect(await docs()).toEqual([{ filename: 'inv.png', mime: 'image/png', source: 'email', status: 'new' }]);
  });
  it('validates the sender list', async () => {
    const c = await setupOwner();
    expect((await call('/api/fin/intake/email-senders', { method: 'PUT', cookie: c, body: { email_senders: 'not-an-email' } })).status).toBe(400);
  });
});

describe('telegram intake', () => {
  const tenv = () => Object.assign({}, env, { TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_WEBHOOK_SECRET: 'sec' });
  const hook = (body, secret = 'sec') => new Request('https://tomatrailers.com/hooks/telegram', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify(body),
  });
  function fake() {
    const f = async (url, init) => {
      f.calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
      if (String(url).endsWith('/getFile')) return Response.json({ ok: true, result: { file_path: 'photos/x.jpg' } });
      if (String(url).includes('/file/bot')) return new Response(Uint8Array.from(atob(PNG), (ch) => ch.charCodeAt(0)));
      return Response.json({ ok: true, result: {} });
    };
    f.calls = [];
    f.texts = () => f.calls.filter((x) => x.url.endsWith('/sendMessage')).map((x) => x.body.text);
    return f;
  }
  it('refuses a wrong secret and stays off without configuration', async () => {
    expect((await telegramWebhook(hook({}), env, ctx)).status).toBe(404);
    expect((await telegramWebhook(hook({}, 'bad'), tenv(), ctx)).status).toBe(403);
  });
  it('links a chat with a one-time code, then stores photos', async () => {
    const c = await setupOwner();
    const f = fake();
    const photo = { message: { message_id: 7, chat: { id: 42 }, photo: [{ file_id: 's' }, { file_id: 'big' }] } };
    await telegramWebhook(hook(photo), tenv(), ctx, f);
    expect(await docs()).toEqual([]); // not linked yet
    const { data } = await call('/api/fin/telegram/code', { method: 'POST', cookie: c });
    await telegramWebhook(hook({ message: { message_id: 1, chat: { id: 42 }, text: '/start ' + data.code.toLowerCase() } }), tenv(), ctx, f);
    expect(f.texts().pop()).toContain('დაკავშირებულია');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM fin_telegram_codes').first()).n).toBe(0);
    await telegramWebhook(hook(photo), tenv(), ctx, f);
    expect(f.calls.find((x) => x.url.endsWith('/getFile')).body).toEqual({ file_id: 'big' });
    expect(await docs()).toEqual([{ filename: 'telegram-7.jpg', mime: 'image/jpeg', source: 'telegram', status: 'new' }]);
    await telegramWebhook(hook(photo), tenv(), ctx, f);
    expect(f.texts().pop()).toContain('უკვე ატვირთულია');
    expect((await call('/api/fin/telegram/status', { cookie: c })).data.linked).toBe(true);
  });
  it('an expired or wrong code does not link', async () => {
    const c = await setupOwner();
    const f = fake();
    const { data } = await call('/api/fin/telegram/code', { method: 'POST', cookie: c });
    await env.DB.prepare('UPDATE fin_telegram_codes SET expires = 1').run();
    await telegramWebhook(hook({ message: { message_id: 1, chat: { id: 9 }, text: data.code } }), tenv(), ctx, f);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM fin_telegram_links').first()).n).toBe(0);
  });
});

// With Google sign-in the site's list decides who may enter: losing the permission must close these doors too.
describe('intake after a permission is taken away', () => {
  const genv = () => Object.assign({}, env, { FINANCE_GOOGLE: '1', AUTH: undefined, TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_WEBHOOK_SECRET: 'sec' });
  const W = { email: 'worker@example.test', name: 'W', password: 'worker-pass-123', role: 'staff' };
  const grant = () => env.DB.batch([
    env.DB.prepare("INSERT INTO site_people (id, sub, email, name, picture, status, created, seen) VALUES ('pw','sub-w',?,'W','','approved',1,1)").bind(W.email),
    env.DB.prepare("INSERT INTO site_grants (person, resource) VALUES ('pw','finance')"),
  ]);
  const revoke = () => env.DB.prepare("DELETE FROM site_grants WHERE person = 'pw'").run();
  const switchOff = () => env.DB.prepare('UPDATE fin_users SET active = 0 WHERE email = ?').bind(W.email).run();
  async function worker() {
    const owner = await setupOwner();
    const { cookie } = await createUser(owner, W);
    await call('/api/fin/intake/email-senders', { method: 'PUT', cookie: owner, body: { email_senders: `${W.email}, supplier@ningbo.cn` } });
    await grant();
    return cookie;
  }
  const send = async (from) => { const m = mail(from, [['a.png', 'image/png', PNG]]); await handleEmail(m, genv(), ctx); return m.rejected; };
  const texts = [];
  const tg = async (url, init) => {
    if (String(url).endsWith('/sendMessage')) texts.push(JSON.parse(init.body).text);
    if (String(url).endsWith('/getFile')) return Response.json({ ok: true, result: { file_path: 'x.jpg' } });
    if (String(url).includes('/file/bot')) return new Response(Uint8Array.from(atob(PNG), (ch) => ch.charCodeAt(0)));
    return Response.json({ ok: true, result: {} });
  };
  const chat = (message) => telegramWebhook(new Request('https://tomatrailers.com/hooks/telegram', {
    method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'sec' }, body: JSON.stringify({ message: { message_id: 1, chat: { id: 5 }, ...message } }),
  }), genv(), ctx, tg);
  const photo = { photo: [{ file_id: 'f' }] };
  const code = async (cookie) => (await call('/api/fin/telegram/code', { method: 'POST', cookie })).data.code;
  const links = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM fin_telegram_links').first()).n;

  it('email: stored while allowed', async () => {
    await worker();
    expect(await send(W.email)).toBeNull();
    expect(await docs()).toHaveLength(1);
  });
  it('email: refused without the permission; a supplier without an account still gets through', async () => {
    await worker();
    await revoke();
    expect(await send(W.email)).toBeTruthy();
    expect(await docs()).toEqual([]);
    expect(await send('supplier@ningbo.cn')).toBeNull();
    expect(await docs()).toHaveLength(1);
  });
  it('email: an account switched off in finance is refused, not stored in the name of the owner', async () => {
    await worker();
    await switchOff();
    expect(await send(W.email)).toBeTruthy();
    expect(await docs()).toEqual([]);
  });
  it('telegram: a linked chat stops at once and works again when the permission returns', async () => {
    const cookie = await worker();
    await chat({ text: await code(cookie) });
    expect(await links()).toBe(1);
    await revoke();
    await chat(photo);
    expect(await docs()).toEqual([]);
    expect(texts.pop()).toContain('წვდომა');
    await env.DB.prepare("INSERT INTO site_grants (person, resource) VALUES ('pw','finance')").run();
    await chat(photo);
    expect(await docs()).toHaveLength(1);
  });
  it('telegram: a code made before the permission was taken away does not link', async () => {
    const text = await code(await worker());
    await revoke();
    await chat({ text });
    expect(await links()).toBe(0);
  });
});
