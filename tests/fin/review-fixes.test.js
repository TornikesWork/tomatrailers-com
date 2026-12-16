import { it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner, createUser } from './helpers.js';
import { isDate } from '../../src/fin/rates.js';
import { extractDocument } from '../../src/fin/ai.js';

const L = (account_id, side, amount, currency = 'GEL', rate) => ({ account_id, side, amount, currency, ...(rate ? { rate } : {}) });
const lines = [L('acc-7310', 'debit', '150'), L('acc-1110', 'credit', '150')];
async function mkDoc(c, status = 'extracted', extracted = '{"total":"150.00"}') {
  const owner = await env.DB.prepare("SELECT id FROM fin_users WHERE role='owner'").first();
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO fin_documents (id, r2_key, filename, mime, size, sha256, uploaded_by, status, extracted, created) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(id, 'k/' + id, 'a.png', 'image/png', 1, 'h' + id, owner.id, status, extracted, Date.now()).run();
  return id;
}

it('a second reversal of the same entry is blocked by the database (race)', async () => {
  const c = await setupOwner();
  const { data } = await call('/api/fin/entries', { method: 'POST', cookie: c, body: { date: '2026-12-10', lines } });
  expect((await call(`/api/fin/entries/${data.id}/reverse`, { method: 'POST', cookie: c, body: {} })).status).toBe(200);
  await env.DB.prepare("UPDATE fin_entries SET status = 'posted' WHERE id = ?").bind(data.id).run(); // stale read
  expect((await call(`/api/fin/entries/${data.id}/reverse`, { method: 'POST', cookie: c, body: {} })).status).toBe(409);
  expect((await env.DB.prepare('SELECT COUNT(*) n FROM fin_entries WHERE reverses_id = ?').bind(data.id).first()).n).toBe(1);
});

it('reversing a confirmed document entry returns the document to the inbox and allows re-confirmation', async () => {
  const c = await setupOwner();
  const id = await mkDoc(c);
  const r1 = await call(`/api/fin/documents/${id}/confirm`, { method: 'POST', cookie: c, body: { date: '2026-12-10', lines } });
  await call(`/api/fin/entries/${r1.data.id}/reverse`, { method: 'POST', cookie: c, body: {} });
  const d = await env.DB.prepare('SELECT status, entry_id FROM fin_documents WHERE id = ?').bind(id).first();
  expect(d).toEqual({ status: 'extracted', entry_id: null });
  const r2 = await call(`/api/fin/documents/${id}/confirm`, { method: 'POST', cookie: c, body: { date: '2026-12-11', lines } });
  expect(r2.status).toBe(200);
});

it('revoked AI consent is honoured on retry', async () => {
  const c = await setupOwner();
  const id = await mkDoc(c, 'failed', null);
  await env.DB.prepare('UPDATE fin_users SET ai_consent_at = NULL').run();
  let called = 0;
  await extractDocument(env, id, async () => { called++; return new Response('{}'); });
  expect(called).toBe(0);
  expect((await env.DB.prepare('SELECT status FROM fin_documents WHERE id = ?').bind(id).first()).status).toBe('skipped');
});

it('isDate rejects impossible calendar dates', () => {
  for (const d of ['2026-02-30', '2026-02-31', '2026-04-31', '2026-13-01']) expect(isDate(d)).toBe(false);
  expect(isDate('2028-02-29')).toBe(true);
});

it('confirm cannot succeed on a document rejected after it was read (race)', async () => {
  const c = await setupOwner();
  const id = await mkDoc(c);
  // simulate: confirm read the doc, then a reject committed before the confirm batch
  const { postEntry } = await import('../../src/fin/ledger.js');
  const user = await env.DB.prepare("SELECT id FROM fin_users").first();
  await env.DB.prepare("UPDATE fin_documents SET status = 'rejected' WHERE id = ?").bind(id).run();
  const { confirmStmts } = await import('../../src/fin/confirm.js');
  await expect(postEntry(env, user, { date: '2026-12-10', lines, document_id: id }, fetch, (eid) => confirmStmts(env, user, { id, status: 'extracted' }, eid))).rejects.toThrow();
  expect((await env.DB.prepare('SELECT COUNT(*) n FROM fin_entries').first()).n).toBe(0);
  expect((await env.DB.prepare('SELECT status FROM fin_documents WHERE id = ?').bind(id).first()).status).toBe('rejected');
});

it('reject of an already confirmed document (stale read) is 409', async () => {
  const c = await setupOwner();
  const id = await mkDoc(c);
  await call(`/api/fin/documents/${id}/confirm`, { method: 'POST', cookie: c, body: { date: '2026-12-10', lines } });
  expect((await call(`/api/fin/documents/${id}/reject`, { method: 'POST', cookie: c, body: {} })).status).toBe(409);
  expect((await env.DB.prepare('SELECT status FROM fin_documents WHERE id = ?').bind(id).first()).status).toBe('confirmed');
});

it('rounding fix-up stays on the line\'s own side', async () => {
  const c = await setupOwner();
  // 0.01 CNY @0.38 → 0 GEL debit; paid 0.01 GEL. Adjustment must land on the debit side.
  const r = await call('/api/fin/entries', { method: 'POST', cookie: c, body: { date: '2026-12-10', lines: [L('acc-7110', 'debit', '0.01', 'CNY', '0.38'), L('acc-1110', 'credit', '0.01')] } });
  expect(r.status).toBe(200);
  const l = await env.DB.prepare("SELECT debit_gel, credit_gel FROM fin_lines WHERE account_id = 'acc-7110'").first();
  expect(l).toEqual({ debit_gel: 1, credit_gel: 0 });
});
