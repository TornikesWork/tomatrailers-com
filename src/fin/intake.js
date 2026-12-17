import PostalMime from 'postal-mime';
import { json, bad, readJson } from './http.js';
import { storeDocument } from './documents.js';
import { audit } from './audit.js';
import { mayEnter } from './auth.js';

const MAX_EMAIL = 25 * 1024 * 1024;
const MIME_FIX = { 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'application/x-pdf': 'application/pdf' };
const EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' };
// Mail and messenger clients often send application/octet-stream: fall back to the file extension.
export function guessMime(mime, filename) {
  const m = MIME_FIX[(mime || '').toLowerCase()] || (mime || '').toLowerCase();
  if (m && m !== 'application/octet-stream') return m;
  const ext = String(filename || '').toLowerCase().split('.').pop();
  return EXT[ext] || m;
}

const setting = async (db, key) => (await db.prepare('SELECT value FROM fin_settings WHERE key = ?').bind(key).first())?.value || '';
const owner = (db) => db.prepare("SELECT * FROM fin_users WHERE role = 'owner' AND active = 1 ORDER BY created LIMIT 1").first();
const senders = (v) => v.split(/[,\s;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/* ---------- email ---------- */
// Email Routing → this Worker. Only allowed senders; every attachment of a supported type goes to the inbox.
export async function handleEmail(message, env, ctx) {
  const db = env.DB;
  const from = String(message.from || '').toLowerCase();
  if (!senders(await setting(db, 'email_senders')).includes(from)) {
    message.setReject('Sender not allowed');
    return { stored: 0, rejected: 'sender' };
  }
  if (message.rawSize > MAX_EMAIL) { message.setReject('Message too large'); return { stored: 0, rejected: 'size' }; }
  const known = await db.prepare('SELECT * FROM fin_users WHERE lower(email) = ?').bind(from).first();
  // Someone with an account must still have access. An allowed sender without one (a supplier) is stored in the owner's name.
  if (known && (!known.active || !(await mayEnter(env, known.email)))) {
    message.setReject('Sender not allowed');
    return { stored: 0, rejected: 'access' };
  }
  const user = known || (await owner(db));
  if (!user) { message.setReject('Not set up'); return { stored: 0, rejected: 'setup' }; }
  const mail = await PostalMime.parse(await new Response(message.raw).arrayBuffer());
  let stored = 0, skipped = 0;
  for (const a of mail.attachments || []) {
    const mime = guessMime(a.mimeType, a.filename);
    const bytes = a.content instanceof Uint8Array ? a.content : new Uint8Array(a.content);
    const r = await storeDocument(env, ctx, user, { bytes, mime, filename: String(a.filename || 'email-attachment').slice(0, 200), source: 'email' });
    if (r.error) skipped++; else stored++;
  }
  await audit(db, user.id, 'intake.email', 'email', null, null, { from, subject: String(mail.subject || '').slice(0, 200), stored, skipped }).run();
  return { stored, skipped };
}

/* ---------- Telegram ---------- */
const TG = 'https://api.telegram.org';
const tg = (env, method, body, fetchFn) =>
  fetchFn(`${TG}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const reply = (env, chat, text, fetchFn) => tg(env, 'sendMessage', { chat_id: chat, text }, fetchFn).catch(() => {});

function codeChars(n) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.getRandomValues(new Uint8Array(n))].map((b) => abc[b % abc.length]).join('');
}

async function linkCode({ env, user }) {
  const code = codeChars(8);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM fin_telegram_codes WHERE user_id = ? OR expires < ?').bind(user.id, Date.now()),
    env.DB.prepare('INSERT INTO fin_telegram_codes (code, user_id, expires) VALUES (?,?,?)').bind(code, user.id, Date.now() + 15 * 60e3),
  ]);
  return json({ code, expires_in_min: 15, configured: !!env.TELEGRAM_BOT_TOKEN });
}

async function linkStatus({ env, user }) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM fin_telegram_links WHERE user_id = ?').bind(user.id).first();
  return json({ linked: r.n > 0, configured: !!env.TELEGRAM_BOT_TOKEN });
}

async function unlink({ env, user }) {
  await env.DB.prepare('DELETE FROM fin_telegram_links WHERE user_id = ?').bind(user.id).run();
  return json({ linked: false });
}

// Owner: point the bot's webhook at the public (non-Access) host.
async function setup({ env, user }, fetchFn = fetch) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) return bad('Cloudflare-ში დააყენეთ TELEGRAM_BOT_TOKEN და TELEGRAM_WEBHOOK_SECRET', 400);
  const url = `https://${env.PUBLIC_HOST || 'tomatrailers.com'}/hooks/telegram`;
  const r = await tg(env, 'setWebhook', { url, secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message'], drop_pending_updates: true }, fetchFn);
  const data = await r.json().catch(() => ({}));
  const me = await (await tg(env, 'getMe', {}, fetchFn)).json().catch(() => ({}));
  await audit(env.DB, user.id, 'intake.telegram.setup', 'settings', 'telegram', null, { ok: !!data.ok }).run();
  return data.ok ? json({ ok: true, url, bot: me?.result?.username || null }) : bad('Telegram: ' + (data.description || r.status), 502);
}

export async function telegramWebhook(req, env, ctx, fetchFn = fetch) {
  const secret = env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !env.TELEGRAM_BOT_TOKEN) return new Response('Not found', { status: 404 });
  if (req.headers.get('x-telegram-bot-api-secret-token') !== secret) return new Response('Forbidden', { status: 403 });
  let u;
  try { u = await req.json(); } catch { return new Response('ok'); }
  const m = u?.message;
  if (!m?.chat?.id) return new Response('ok');
  const chat = String(m.chat.id);
  const db = env.DB;
  const text = String(m.text || '').trim();
  const link = await db.prepare('SELECT l.user_id, u.* FROM fin_telegram_links l JOIN fin_users u ON u.id = l.user_id AND u.active = 1 WHERE l.chat_id = ?').bind(chat).first();

  const noAccess = async () => {
    await reply(env, chat, 'ფინანსების აპში წვდომა აღარ გაქვთ. მიმართეთ მფლობელს.', fetchFn);
    return new Response('ok');
  };
  if (link && !(await mayEnter(env, link.email))) return noAccess();

  if (!link) {
    const code = text.replace(/^\/start\s*/i, '').trim().toUpperCase();
    const c = code && (await db.prepare('SELECT c.user_id, u.email, u.active FROM fin_telegram_codes c JOIN fin_users u ON u.id = c.user_id WHERE c.code = ? AND c.expires > ?').bind(code, Date.now()).first());
    if (!c) { await reply(env, chat, 'გამარჯობა! დასაკავშირებლად ფინანსების აპში გახსენით „მეტი → Telegram“ და აქ გამოგზავნეთ კოდი.', fetchFn); return new Response('ok'); }
    if (!c.active || !(await mayEnter(env, c.email))) return noAccess();
    await db.batch([
      db.prepare('INSERT INTO fin_telegram_links (chat_id, user_id, created) VALUES (?,?,?) ON CONFLICT(chat_id) DO UPDATE SET user_id = excluded.user_id').bind(chat, c.user_id, Date.now()),
      db.prepare('DELETE FROM fin_telegram_codes WHERE code = ?').bind(code),
      audit(db, c.user_id, 'intake.telegram.link', 'telegram', chat, null, { chat }),
    ]);
    await reply(env, chat, '✅ დაკავშირებულია. ახლა გამომიგზავნეთ ქვითრის ფოტო ან PDF და შემოსულებში ჩავდებ.', fetchFn);
    return new Response('ok');
  }

  let fileId, filename, mime;
  if (Array.isArray(m.photo) && m.photo.length) {
    const big = m.photo[m.photo.length - 1];
    fileId = big.file_id; filename = `telegram-${m.message_id}.jpg`; mime = 'image/jpeg';
  } else if (m.document) {
    fileId = m.document.file_id; filename = m.document.file_name || `telegram-${m.message_id}`; mime = guessMime(m.document.mime_type, filename);
  }
  if (!fileId) { await reply(env, chat, 'გამომიგზავნეთ ქვითრის ფოტო ან PDF ფაილი.', fetchFn); return new Response('ok'); }
  try {
    const f = await (await tg(env, 'getFile', { file_id: fileId }, fetchFn)).json();
    if (!f.ok) throw new Error(f.description || 'getFile');
    const res = await fetchFn(`${TG}/file/bot${env.TELEGRAM_BOT_TOKEN}/${f.result.file_path}`);
    if (!res.ok) throw new Error('download ' + res.status);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const r = await storeDocument(env, ctx, link, { bytes, mime, filename: filename.slice(0, 200), source: 'telegram' });
    if (r.error) {
      const e = await r.error.json();
      await reply(env, chat, '⚠️ ' + e.error, fetchFn);
    } else {
      await reply(env, chat, `📥 მიღებულია: ${filename}. ${r.document.status === 'new' ? 'AI წაიკითხავს და აპში დაადასტურებთ.' : 'აპში შეავსეთ ხელით.'}`, fetchFn);
    }
  } catch (e) {
    console.error('telegram intake', e);
    await reply(env, chat, '⚠️ ფაილის მიღება ვერ მოხერხდა. სცადეთ თავიდან (მაქს. 20 MB).', fetchFn);
  }
  return new Response('ok');
}

/* ---------- settings ---------- */
async function getIntake({ env }) {
  return json({ email_senders: await setting(env.DB, 'email_senders'), telegram_configured: !!env.TELEGRAM_BOT_TOKEN });
}
async function setSenders({ req, env, user }) {
  const b = await readJson(req);
  const list = senders(String(b?.email_senders || ''));
  if (list.length > 20 || list.some((s) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))) return bad('არასწორი ელფოსტა (მაქს. 20)');
  const v = list.join(', ');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO fin_settings (key, value) VALUES ('email_senders', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(v),
    audit(env.DB, user.id, 'settings.email_senders', 'settings', 'email_senders', null, { email_senders: v }),
  ]);
  return json({ email_senders: v });
}

export const routes = [
  { method: 'GET', path: '/intake', roles: ['owner'], handler: getIntake },
  { method: 'PUT', path: '/intake/email-senders', roles: ['owner'], handler: setSenders },
  { method: 'POST', path: '/telegram/code', handler: linkCode },
  { method: 'GET', path: '/telegram/status', handler: linkStatus },
  { method: 'POST', path: '/telegram/unlink', handler: unlink },
  { method: 'POST', path: '/telegram/setup', roles: ['owner'], handler: (c) => setup(c) },
];
export { setup as telegramSetup };
