// The contact form on tomatrailers.com: a plain HTML form, so it works without JavaScript.
// Each message is kept in `messages` and sent by mail to CONTACT_TO (the MAILER send_email binding).
import { EmailMessage } from 'cloudflare:email';
import { LANGS } from './content.js';
import { pathOf } from './page.js';

const enc = new TextEncoder();
const b64 = (s) => {
  let bin = '';
  for (const b of enc.encode(s)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/.{76}/g, '$&\r\n');
};
const hdr = (s) => '=?UTF-8?B?' + btoa(String.fromCharCode(...enc.encode(s))) + '?=';
const oneLine = (s) => s.replace(/[\r\n]+/g, ' ');
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

async function sendMail(env, m) {
  if (!env.MAILER || !env.CONTACT_TO) return false;
  const from = env.CONTACT_FROM || 'website@tomatrailers.com';
  const body = `Name: ${m.name}\nEmail: ${m.email}\nPhone: ${m.phone || '-'}\nLanguage: ${m.lang}\n\n${m.msg}\n`;
  const raw = [
    `From: ${hdr('Toma Trailers website')} <${from}>`,
    `To: <${env.CONTACT_TO}>`,
    `Reply-To: <${oneLine(m.email)}>`,
    `Subject: ${hdr('tomatrailers.com: ' + oneLine(m.name).slice(0, 80))}`,
    `Message-ID: <${crypto.randomUUID()}@tomatrailers.com>`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(body),
  ].join('\r\n');
  await env.MAILER.send(new EmailMessage(from, env.CONTACT_TO, raw));
  return true;
}

/** POST /contact from the form: always answers with a redirect back to the page, ?sent=1 or ?sent=0. */
export async function handleContact(req, env, url) {
  let f;
  try { f = await req.formData(); } catch { f = new FormData(); }
  const val = (k, n) => String(f.get(k) ?? '').replace(/\r\n?/g, '\n').trim().slice(0, n);
  const lang = LANGS.includes(f.get('lang')) ? f.get('lang') : 'en';
  const back = (ok) => Response.redirect(`${url.origin}${pathOf(lang)}?sent=${ok ? 1 : 0}#contact`, 303);
  if (val('web', 10)) return back(true); // filled only by robots
  const m = { name: val('name', 120), email: val('email', 200), phone: val('phone', 50), msg: val('msg', 5000), lang };
  if (!m.name || !m.msg || !EMAIL.test(m.email)) return back(false);
  const ip = req.headers.get('cf-connecting-ip') || '';
  try {
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE ip = ? AND created > ?').bind(ip, Date.now() - 3600e3).first();
    if (recent.n >= 5) return back(false);
    const r = await env.DB.prepare('INSERT INTO messages (name, email, phone, msg, lang, ip, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(m.name, m.email, m.phone, m.msg, m.lang, ip, Date.now()).run();
    let sent = false;
    try { sent = await sendMail(env, m); } catch (e) { console.error('contact mail failed', e); }
    if (sent) await env.DB.prepare('UPDATE messages SET sent = 1 WHERE id = ?').bind(r.meta.last_row_id).run();
    return back(true);
  } catch (e) {
    console.error('contact form failed', e);
    return back(false);
  }
}
