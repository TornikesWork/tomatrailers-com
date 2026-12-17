import { json, bad, readJson } from './http.js';
import { audit } from './audit.js';
import { listQuery } from './listing.js';
import { sha256 } from './auth.js';
import { extractDocument } from './ai.js';

export const MAX_BYTES = 20 * 1024 * 1024;
export const MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
const COLS = 'd.id, d.filename, d.mime, d.size, d.sha256, d.source, d.uploaded_by, d.no_ai, d.status, d.extracted, d.ai_error, d.ai_attempts, d.entry_id, (SELECT e.date FROM fin_entries e WHERE e.id = d.entry_id) AS entry_date, d.created, u.name AS uploaded_by_name';
const STATUSES = ['new', 'extracted', 'failed', 'confirmed', 'rejected', 'skipped'];
// Not entered in the books yet. 'skipped' only means that AI did not read it: a person still has to.
export const WAITING = ['new', 'extracted', 'failed', 'skipped'];
export const WAITING_SQL = "('new','extracted','failed','skipped')";
const canSeeAll = (user) => user.role === 'owner' || user.role === 'accountant';

const decodeName = (h) => {
  try { return decodeURIComponent(h || '').replace(/[\r\n\\/]/g, '_').slice(0, 200) || 'document'; } catch { return 'document'; }
};
const shape = (d) => (d ? { ...d, extracted: d.extracted ? JSON.parse(d.extracted) : null } : d);

export async function loadDocument(db, user, id) {
  const d = await db.prepare(`SELECT ${COLS}, d.r2_key FROM fin_documents d LEFT JOIN fin_users u ON u.id = d.uploaded_by WHERE d.id = ?`).bind(id).first();
  if (!d || (!canSeeAll(user) && d.uploaded_by !== user.id)) return null;
  return d;
}

// Staff only see their own documents, so the existing id is shared only with someone who can open it.
const dupError = (user, d) => bad('ეს დოკუმენტი უკვე ატვირთულია', 409, user.role !== 'staff' || d.uploaded_by === user.id ? { id: d.id } : {});

// Stores bytes and creates the document row. Used by upload route (and later by email/Telegram intake).
export async function storeDocument(env, ctx, user, { bytes, mime, filename, source = 'upload', noAi = false }) {
  const db = env.DB;
  if (!MIME.includes(mime)) return { error: bad('ფაილის ეს ტიპი არ მიიღება (JPG, PNG, WEBP, HEIC, PDF)', 415) };
  if (!bytes.byteLength) return { error: bad('ცარიელი ფაილი') };
  if (bytes.byteLength > MAX_BYTES) return { error: bad('ფაილი ძალიან დიდია (მაქს. 20 MB)', 413) };
  const hash = await sha256(bytes);
  const dup = await db.prepare('SELECT id, uploaded_by FROM fin_documents WHERE sha256 = ?').bind(hash).first();
  if (dup) return { error: dupError(user, dup) };
  const id = crypto.randomUUID(), now = new Date();
  const key = `docs/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}`;
  const status = noAi || !user.ai_consent_at ? 'skipped' : 'new';
  await env.DOCS.put(key, bytes, { httpMetadata: { contentType: mime } });
  try {
    await db.batch([
      db.prepare('INSERT INTO fin_documents (id, r2_key, filename, mime, size, sha256, source, uploaded_by, no_ai, status, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, key, filename, mime, bytes.byteLength, hash, source, user.id, noAi ? 1 : 0, status, now.getTime()),
      audit(db, user.id, 'document.upload', 'document', id, null, { id, filename, mime, size: bytes.byteLength, source, status }),
    ]);
  } catch (e) {
    await env.DOCS.delete(key);
    const again = await db.prepare('SELECT id, uploaded_by FROM fin_documents WHERE sha256 = ?').bind(hash).first();
    if (again) return { error: dupError(user, again) };
    throw e;
  }
  if (status === 'new' && ctx?.waitUntil) ctx.waitUntil(extractDocument(env, id).catch((e) => console.error('extract failed', e)));
  const { r2_key, ...doc } = await loadDocument(db, user, id);
  return { document: shape(doc) };
}

async function uploadRoute({ req, env, ctx, user }) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_BYTES) return bad('ფაილი ძალიან დიდია (მაქს. 20 MB)', 413);
  const mime = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!MIME.includes(mime)) return bad('ფაილის ეს ტიპი არ მიიღება (JPG, PNG, WEBP, HEIC, PDF)', 415);
  const bytes = new Uint8Array(await req.arrayBuffer());
  const r = await storeDocument(env, ctx, user, {
    bytes, mime, filename: decodeName(req.headers.get('x-filename')), noAi: req.headers.get('x-no-ai') === '1',
  });
  return r.error || json(r);
}

async function listRoute({ req, env, user }) {
  const f = listQuery(req, {
    statusCol: 'd.status', statuses: STATUSES, special: { waiting: `d.status IN ${WAITING_SQL}` },
    text: ['d.filename', ...['vendor_name', 'doc_number', 'total', 'doc_date'].map((k) => `json_extract(d.extracted, '$.${k}')`)],
  });
  const all = canSeeAll(user);
  const where = all ? f.where : 'WHERE d.uploaded_by = ?' + f.where.replace('WHERE', ' AND');
  const { results } = await env.DB.prepare(
    `SELECT ${COLS} FROM fin_documents d LEFT JOIN fin_users u ON u.id = d.uploaded_by
     ${where} ORDER BY d.created DESC, d.id LIMIT ? OFFSET ?`
  ).bind(...(all ? [] : [user.id]), ...f.binds).all();
  const { rows, more } = f.page(results);
  return json({ documents: rows.map(shape), more });
}

async function getRoute({ env, user, params }) {
  const d = await loadDocument(env.DB, user, params.id);
  if (!d) return bad('Not found', 404);
  const { r2_key, ...doc } = d;
  return json({ document: shape(doc) });
}

async function fileRoute({ env, user, params }) {
  const d = await loadDocument(env.DB, user, params.id);
  if (!d) return bad('Not found', 404);
  const obj = await env.DOCS.get(d.r2_key);
  if (!obj) return bad('ფაილი ვერ მოიძებნა', 404);
  return new Response(obj.body, {
    headers: {
      'content-type': d.mime,
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(d.filename)}`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function rejectRoute({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  const d = await loadDocument(env.DB, user, params.id);
  if (!d) return bad('Not found', 404);
  if (d.status === 'confirmed' || d.status === 'rejected') return bad('დოკუმენტი უკვე დამუშავებულია', 409);
  const r = await env.DB.prepare("UPDATE fin_documents SET status = 'rejected' WHERE id = ? AND status IN ('new','extracted','failed','skipped') AND entry_id IS NULL").bind(d.id).run();
  if (!r.meta.changes) return bad('დოკუმენტი უკვე დამუშავებულია', 409);
  await audit(env.DB, user.id, 'document.reject', 'document', d.id, { status: d.status }, { status: 'rejected', reason: String(b.reason || '').slice(0, 500) }).run();
  return json({ ok: true });
}

// Undo a mistaken rejection: the same file cannot be uploaded again, so without this the receipt would be lost.
async function restoreRoute({ env, user, params }) {
  const d = await loadDocument(env.DB, user, params.id);
  if (!d) return bad('Not found', 404);
  const to = d.extracted ? 'extracted' : 'skipped';
  const r = await env.DB.prepare("UPDATE fin_documents SET status = ? WHERE id = ? AND status = 'rejected' AND entry_id IS NULL").bind(to, d.id).run();
  if (!r.meta.changes) return bad('მხოლოდ უარყოფილი დოკუმენტი ბრუნდება', 409);
  await audit(env.DB, user.id, 'document.restore', 'document', d.id, { status: 'rejected' }, { status: to }).run();
  return json({ ok: true });
}

export const routes = [
  { method: 'POST', path: '/documents', handler: uploadRoute },
  { method: 'GET', path: '/documents', handler: listRoute },
  { method: 'GET', path: '/documents/:id', handler: getRoute },
  { method: 'GET', path: '/documents/:id/file', handler: fileRoute },
  { method: 'POST', path: '/documents/:id/reject', roles: ['owner', 'accountant'], handler: rejectRoute },
  { method: 'POST', path: '/documents/:id/restore', roles: ['owner', 'accountant'], handler: restoreRoute },
];
