import { json, bad } from './http.js';
import { parseAmount, formatMinor, CURRENCIES } from './money.js';
import { isDate } from './rates.js';
import { loadDocument } from './documents.js';
import { audit } from './audit.js';

export const MAX_ATTEMPTS = 5;
const API = 'https://generativelanguage.googleapis.com/v1beta/models/';

const S = (type, extra = {}) => ({ type, nullable: true, ...extra });
const SCHEMA = {
  type: 'OBJECT',
  properties: {
    vendor_name: S('STRING'), vendor_tax_id: S('STRING'), doc_number: S('STRING'),
    doc_date: S('STRING', { description: 'YYYY-MM-DD' }),
    currency: S('STRING', { enum: CURRENCIES }),
    total: S('STRING', { description: 'grand total as decimal, e.g. 1234.50' }),
    vat: S('STRING', { description: 'VAT (დღგ) amount if shown' }),
    items: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { description: S('STRING'), quantity: S('STRING'), unit_price: S('STRING'), amount: S('STRING') } },
    },
    suggested_account_code: S('STRING'),
    confidence: { type: 'NUMBER' },
  },
  required: ['items', 'confidence'],
};

const str = (v, n = 200) => (v == null || v === '' ? null : String(v).trim().slice(0, n) || null);
const money = (v) => { const m = v == null ? null : parseAmount(String(v)); return m == null ? null : formatMinor(m); };

export function validateExtraction(o, accountCodes = []) {
  o = o && typeof o === 'object' ? o : {};
  const conf = Number(o.confidence);
  return {
    vendor_name: str(o.vendor_name),
    vendor_tax_id: str(o.vendor_tax_id, 40),
    doc_number: str(o.doc_number, 80),
    doc_date: isDate(o.doc_date) ? o.doc_date : null,
    currency: CURRENCIES.includes(o.currency) ? o.currency : null,
    total: money(o.total),
    vat: money(o.vat),
    items: (Array.isArray(o.items) ? o.items : []).slice(0, 100).map((i) => ({
      description: str(i?.description, 300), quantity: str(i?.quantity, 30), unit_price: money(i?.unit_price), amount: money(i?.amount),
    })),
    suggested_account_code: accountCodes.includes(o.suggested_account_code) ? o.suggested_account_code : null,
    confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0,
  };
}

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const prompt = (accounts) => `You read Georgian business receipts and invoices (also English, Russian, Chinese) for Toma Trailers LLC.
Extract the fields. Dates as YYYY-MM-DD. Amounts as decimal strings with a dot. Currency as ISO code (GEL if ₾ or ლარი).
vendor_tax_id is the Georgian identification code (საიდენტიფიკაციო კოდი) if present.
Choose suggested_account_code from this chart of accounts (code — name), or null if unsure:
${accounts.map((a) => `${a.code} — ${a.name} (${a.type})`).join('\n')}
confidence: 0..1, how sure you are about total and date. Use null for anything not visible.`;

// count=false: the failure is not the document's fault (free-tier quota), so it is retried later without using up its attempts.
// A receipt that was already read stays readable when a second reading fails.
async function markFailed(db, id, msg, count = true) {
  await db.prepare(`UPDATE fin_documents SET status = CASE WHEN extracted IS NULL THEN 'failed' ELSE 'extracted' END, ai_error = ?, ai_attempts = ai_attempts + ${count ? 1 : 0} WHERE id = ? AND status IN ('new','failed','extracted')`).bind(String(msg).slice(0, 300), id).run();
}

const models = (env) => [...new Set([env.GEMINI_MODEL || 'gemini-flash-latest',
  ...String(env.GEMINI_FALLBACK_MODELS || 'gemini-flash-lite-latest').split(',').map((m) => m.trim()).filter(Boolean)])];

export async function extractDocument(env, docId, fetchFn = fetch, { force = false } = {}) {
  const db = env.DB;
  const d = await db.prepare(
    'SELECT d.id, d.r2_key, d.mime, d.status, d.ai_attempts, d.no_ai, u.ai_consent_at FROM fin_documents d LEFT JOIN fin_users u ON u.id = d.uploaded_by WHERE d.id = ?'
  ).bind(docId).first();
  if (!d || !['new', 'failed', 'extracted'].includes(d.status)) return;
  if (!d.ai_consent_at || d.no_ai) {
    // consent revoked (or no-AI document): never send it to Gemini
    await db.prepare("UPDATE fin_documents SET status = 'skipped' WHERE id = ? AND status IN ('new','failed')").bind(d.id).run();
    return;
  }
  if (d.status === 'extracted' && !force) return;
  if (!force && d.ai_attempts >= MAX_ATTEMPTS) return;
  if (!env.GEMINI_API_KEY) return markFailed(db, d.id, 'GEMINI_API_KEY არ არის დაყენებული');
  try {
    const obj = await env.DOCS.get(d.r2_key);
    if (!obj) return markFailed(db, d.id, 'ფაილი ვერ მოიძებნა');
    const bytes = new Uint8Array(await obj.arrayBuffer());
    const accounts = (await db.prepare("SELECT code, name, type FROM fin_accounts WHERE active = 1 ORDER BY code").all()).results;
    const body = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt(accounts) }, { inline_data: { mime_type: d.mime, data: toBase64(bytes) } }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0 },
    });
    // Busy, rate-limited or retired model: try the next one instead of failing the document.
    let r;
    for (const model of models(env)) {
      r = await fetchFn(API + encodeURIComponent(model) + ':generateContent', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, body,
      });
      if (r.ok || ![404, 429, 500, 503].includes(r.status)) break;
    }
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      let m = t;
      try { m = JSON.parse(t)?.error?.message || t; } catch {}
      if (r.status === 429) {
        await markFailed(db, d.id, 'Gemini-ს უფასო ლიმიტი ამოიწურა — ავტომატურად ვცდი ხელახლა მოგვიანებით', false);
        return 'quota';
      }
      return markFailed(db, d.id, `${r.status} ${String(m).slice(0, 290)}`);
    }
    const data = await r.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    let parsed;
    try { parsed = JSON.parse(text); } catch { return markFailed(db, d.id, 'AI-მ არასწორი პასუხი დააბრუნა'); }
    const x = validateExtraction(parsed, accounts.map((a) => a.code));
    await db.prepare("UPDATE fin_documents SET status = 'extracted', extracted = ?, ai_error = NULL, ai_attempts = ai_attempts + 1 WHERE id = ? AND status IN ('new','failed','extracted')")
      .bind(JSON.stringify(x), d.id).run();
  } catch (e) {
    await markFailed(db, d.id, 'ქსელის შეცდომა: ' + (e?.message || e));
  }
}

export async function retryPending(env, fetchFn = fetch) {
  const { results } = await env.DB.prepare(
    "SELECT id FROM fin_documents WHERE status IN ('new','failed') AND ai_attempts < ? ORDER BY created LIMIT 10"
  ).bind(MAX_ATTEMPTS).all();
  for (const r of results) {
    // Out of free quota: stop here instead of spending more calls; the next run (every 15 min) tries again.
    if ((await extractDocument(env, r.id, fetchFn)) === 'quota') break;
  }
}

async function extractRoute({ env, user, params }) {
  const d = await loadDocument(env.DB, user, params.id);
  if (!d) return bad('Not found', 404);
  if (!['new', 'failed', 'extracted'].includes(d.status)) return bad('ამ სტატუსზე ამოკითხვა შეუძლებელია', 409);
  await extractDocument(env, d.id, fetch, { force: true });
  await audit(env.DB, user.id, 'document.extract', 'document', d.id, { status: d.status }, null).run();
  const { r2_key, ...doc } = await loadDocument(env.DB, user, d.id);
  return json({ document: { ...doc, extracted: doc.extracted ? JSON.parse(doc.extracted) : null } });
}

// Lists the models this API key may call, so the owner can pick a current GEMINI_MODEL.
export async function listModels(env, fetchFn = fetch) {
  const r = await fetchFn(API.replace(/\/$/, '') + '?pageSize=1000', { headers: { 'x-goog-api-key': env.GEMINI_API_KEY } });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text().catch(() => '')).slice(0, 290)}`);
  const data = await r.json();
  const models = (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => String(m.name).replace(/^models\//, ''));
  return { current: env.GEMINI_MODEL || 'gemini-flash-latest', models };
}

async function modelsRoute({ env }) {
  try { return json(await listModels(env)); } catch (e) { return bad(String(e.message || e), 502); }
}

export const routes = [
  { method: 'POST', path: '/documents/:id/extract', roles: ['owner', 'accountant'], handler: extractRoute },
  { method: 'GET', path: '/ai/models', roles: ['owner'], handler: modelsRoute },
];
