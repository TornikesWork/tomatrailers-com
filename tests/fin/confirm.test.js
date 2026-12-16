import { it, expect } from 'vitest';
import { call, setupOwner, createUser, env } from './helpers.js';

async function mkDoc(status = 'extracted') {
  const c = await setupOwner();
  const owner = await env.DB.prepare('SELECT id FROM fin_users').first();
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO fin_documents (id, r2_key, filename, mime, size, sha256, uploaded_by, status, created) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(id, 'k/' + id, 'a.png', 'image/png', 1, 'h' + id, owner.id, status, Date.now()).run();
  return { id, c };
}
const lines = (a = '150') => [{ account_id: 'acc-7310', side: 'debit', amount: a, currency: 'GEL' }, { account_id: 'acc-1110', side: 'credit', amount: '150', currency: 'GEL' }];
const confirm = (c, id, body) => call(`/api/fin/documents/${id}/confirm`, { method: 'POST', cookie: c, body });
const doc = (id) => env.DB.prepare('SELECT status, entry_id FROM fin_documents WHERE id = ?').bind(id).first();

it('confirms an extracted document into a linked entry', async () => {
  const { id, c } = await mkDoc();
  const r = await confirm(c, id, { date: '2026-12-10', memo: 'ქირა დეკ', lines: lines() });
  expect(r.status).toBe(200);
  const d = await doc(id);
  expect(d.status).toBe('confirmed');
  expect(d.entry_id).toBe(r.data.id);
  const e = await env.DB.prepare('SELECT document_id FROM fin_entries WHERE id = ?').bind(r.data.id).first();
  expect(e.document_id).toBe(id);
  const a = await env.DB.prepare("SELECT COUNT(*) n FROM fin_audit WHERE action = 'document.confirm'").first();
  expect(a.n).toBe(1);
  expect((await confirm(c, id, { date: '2026-12-10', lines: lines() })).status).toBe(409);
  expect((await env.DB.prepare('SELECT COUNT(*) n FROM fin_entries').first()).n).toBe(1);
});

it('unbalanced lines leave the document unchanged', async () => {
  const { id, c } = await mkDoc();
  expect((await confirm(c, id, { date: '2026-12-10', lines: lines('140') })).status).toBe(422);
  expect((await doc(id)).status).toBe('extracted');
});

it('skipped and failed documents can be confirmed manually; rejected cannot', async () => {
  for (const s of ['skipped', 'failed', 'new']) {
    const { id, c } = await mkDoc(s);
    expect((await confirm(c, id, { date: '2026-12-10', lines: lines() })).status).toBe(200);
  }
  const { id, c } = await mkDoc('rejected');
  expect((await confirm(c, id, { date: '2026-12-10', lines: lines() })).status).toBe(409);
});

it('staff cannot confirm', async () => {
  const { id, c } = await mkDoc();
  const { cookie: staff } = await createUser(c, { email: 's@t.ge', name: 'S', role: 'staff', password: 'staff-pass-123' });
  expect((await confirm(staff, id, { date: '2026-12-10', lines: lines() })).status).toBe(403);
});

it('database guard blocks a second entry for the same document (race)', async () => {
  const { id, c } = await mkDoc();
  expect((await confirm(c, id, { date: '2026-12-10', lines: lines() })).status).toBe(200);
  // simulate a racing request that read the document before it was confirmed
  await env.DB.prepare("UPDATE fin_documents SET status = 'extracted' WHERE id = ?").bind(id).run();
  expect((await confirm(c, id, { date: '2026-12-10', lines: lines() })).status).toBe(409);
  expect((await env.DB.prepare('SELECT COUNT(*) n FROM fin_entries').first()).n).toBe(1);
});
