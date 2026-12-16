import { json, bad, readJson } from './http.js';
import { audit } from './audit.js';
import { postEntry } from './ledger.js';
import { loadDocument } from './documents.js';

const CONFIRMABLE = ['new', 'extracted', 'failed', 'skipped'];

async function confirmRoute({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const d = await loadDocument(env.DB, user, params.id);
  if (!d) return bad('Not found', 404);
  if (!CONFIRMABLE.includes(d.status)) return bad('დოკუმენტი უკვე დამუშავებულია', 409);
  try {
    const r = await postEntry(env, user, { date: b.date, memo: b.memo, lines: b.lines, document_id: d.id }, fetch, (entryId) => [
      env.DB.prepare("UPDATE fin_documents SET status = 'confirmed', entry_id = ? WHERE id = ?").bind(entryId, d.id),
      audit(env.DB, user.id, 'document.confirm', 'document', d.id, { status: d.status }, { status: 'confirmed', entry_id: entryId }),
    ]);
    return json(r);
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) return bad('დოკუმენტი უკვე დადასტურებულია', 409);
    throw e;
  }
}

export const routes = [{ method: 'POST', path: '/documents/:id/confirm', roles: ['owner', 'accountant'], handler: confirmRoute }];
