import { json, bad, readJson } from './http.js';
import { audit } from './audit.js';
import { postEntry } from './ledger.js';
import { loadDocument } from './documents.js';

export const CONFIRMABLE = ['new', 'extracted', 'failed', 'skipped'];

// Statements run in the same batch as the entry. If the document stopped being confirmable
// after we read it (e.g. rejected meanwhile), the CASE writes an invalid status, the CHECK
// constraint fails and the whole batch (entry included) rolls back.
export function confirmStmts(env, user, d, entryId) {
  return [
    env.DB.prepare(
      `UPDATE fin_documents SET status = CASE WHEN status IN ('new','extracted','failed','skipped') AND entry_id IS NULL THEN 'confirmed' ELSE 'stale' END, entry_id = ? WHERE id = ?`
    ).bind(entryId, d.id),
    audit(env.DB, user.id, 'document.confirm', 'document', d.id, { status: d.status }, { status: 'confirmed', entry_id: entryId }),
  ];
}

async function confirmRoute({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const d = await loadDocument(env.DB, user, params.id);
  if (!d) return bad('Not found', 404);
  if (!CONFIRMABLE.includes(d.status)) return bad('დოკუმენტი უკვე დამუშავებულია', 409);
  try {
    const r = await postEntry(env, user, { date: b.date, memo: b.memo, lines: b.lines, document_id: d.id }, fetch, (entryId) => confirmStmts(env, user, d, entryId));
    return json(r);
  } catch (e) {
    if (/UNIQUE|CHECK/i.test(String(e?.message))) return bad('დოკუმენტი უკვე დამუშავებულია', 409);
    throw e;
  }
}

export const routes = [{ method: 'POST', path: '/documents/:id/confirm', roles: ['owner', 'accountant'], handler: confirmRoute }];
