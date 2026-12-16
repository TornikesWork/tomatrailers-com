import { describe, it, expect } from 'vitest';
import { call, setupOwner, createUser, env } from './helpers.js';

const bytes = (n, seed = 1) => { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = (i * 31 + seed) & 255; return a; };
const upload = (cookie, data, type = 'image/jpeg', name = 'ჩეკი.jpg', extra = {}) =>
  call('/api/fin/documents', { method: 'POST', cookie, raw: data, headers: { 'content-type': type, 'x-filename': encodeURIComponent(name), ...extra } });
const r2count = async () => (await env.DOCS.list({ prefix: 'docs/' })).objects.length;

describe('upload', () => {
  it('stores file in R2 and creates a new document', async () => {
    const c = await setupOwner();
    const r = await upload(c, bytes(1000));
    expect(r.status).toBe(200);
    expect(r.data.document.status).toBe('new');
    expect(r.data.document.filename).toBe('ჩეკი.jpg');
    expect(r.data.document.r2_key).toBeUndefined();
    expect(await r2count()).toBe(1);
    const a = await env.DB.prepare("SELECT COUNT(*) n FROM fin_audit WHERE action = 'document.upload'").first();
    expect(a.n).toBe(1);
  });
  it('duplicate bytes → 409 with existing id, no new object', async () => {
    const c = await setupOwner();
    const first = await upload(c, bytes(1000));
    const again = await upload(c, bytes(1000), 'image/jpeg', 'other-name.jpg');
    expect(again.status).toBe(409);
    expect(again.data.id).toBe(first.data.document.id);
    expect(await r2count()).toBe(1);
  });
  it('accepts HEIC and PDF, rejects other types and big files', async () => {
    const c = await setupOwner();
    expect((await upload(c, bytes(100, 2), 'image/heic', 'IMG_0001.HEIC')).status).toBe(200);
    expect((await upload(c, bytes(100, 3), 'application/pdf', 'inv.pdf')).status).toBe(200);
    expect((await upload(c, bytes(100, 4), 'text/plain', 'a.txt')).status).toBe(415);
    expect((await upload(c, bytes(21 * 1024 * 1024, 5))).status).toBe(413);
    expect((await upload(c, new Uint8Array(0))).status).toBe(400);
  });
  it('no-ai flag or missing consent → skipped', async () => {
    const owner = await setupOwner();
    expect((await upload(owner, bytes(50, 6), 'image/png', 'a.png', { 'x-no-ai': '1' })).data.document.status).toBe('skipped');
    const { cookie: staff } = await createUser(owner, { email: 's@t.ge', name: 'S', role: 'staff', password: 'staff-pass-123' });
    expect((await upload(staff, bytes(50, 7))).data.document.status).toBe('skipped');
  });
});

describe('access', () => {
  it('staff sees only own documents; owner sees all; file bytes round-trip', async () => {
    const owner = await setupOwner();
    const { cookie: a } = await createUser(owner, { email: 'a@t.ge', name: 'A', role: 'staff', password: 'staff-pass-123' });
    const { cookie: b } = await createUser(owner, { email: 'b@t.ge', name: 'B', role: 'staff', password: 'staff-pass-123' });
    const data = bytes(500, 9);
    const d = (await upload(a, data)).data.document;
    expect((await call('/api/fin/documents/' + d.id, { cookie: b })).status).toBe(404);
    expect((await call('/api/fin/documents/' + d.id + '/file', { cookie: b })).status).toBe(404);
    expect((await call('/api/fin/documents', { cookie: b })).data.documents.length).toBe(0);
    expect((await call('/api/fin/documents', { cookie: a })).data.documents.length).toBe(1);
    expect((await call('/api/fin/documents', { cookie: owner })).data.documents.length).toBe(1);
    const f = await call('/api/fin/documents/' + d.id + '/file', { cookie: owner });
    expect(f.status).toBe(200);
    expect(f.res.headers.get('content-type')).toBe('image/jpeg');
    expect(f.res.headers.get('cache-control')).toContain('no-store');
    expect(new Uint8Array(await f.res.arrayBuffer())).toEqual(data);
    expect((await call('/api/fin/documents/' + d.id + '/reject', { method: 'POST', cookie: a, body: {} })).status).toBe(403);
  });
  it('reject sets status and audits; filter by status', async () => {
    const c = await setupOwner();
    const d = (await upload(c, bytes(10, 11))).data.document;
    expect((await call('/api/fin/documents/' + d.id + '/reject', { method: 'POST', cookie: c, body: { reason: 'არა ჩვენი' } })).status).toBe(200);
    expect((await call('/api/fin/documents?status=rejected', { cookie: c })).data.documents.length).toBe(1);
    expect((await call('/api/fin/documents?status=new', { cookie: c })).data.documents.length).toBe(0);
    expect((await call('/api/fin/documents/' + d.id + '/reject', { method: 'POST', cookie: c, body: {} })).status).toBe(409);
  });
  it('unauthenticated upload is 401', async () => {
    expect((await upload(null, bytes(10))).status).toBe(401);
  });
});
