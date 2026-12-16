import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { extractDocument, retryPending, validateExtraction, listModels } from '../../src/fin/ai.js';
import { call, setupOwner } from './helpers.js';

const gem = (obj, status = 200) => {
  const f = async (url, init) => {
    f.calls.push({ url, init, body: JSON.parse(init.body) });
    if (status !== 200) return new Response('{"error":{"message":"quota"}}', { status });
    const text = typeof obj === 'string' ? obj : JSON.stringify(obj);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { headers: { 'content-type': 'application/json' } });
  };
  f.calls = [];
  return f;
};
const good = { vendor_name: 'შპს ტესტი', vendor_tax_id: '123456789', doc_number: 'INV-1', doc_date: '2026-12-10', currency: 'GEL', total: '150.00', vat: '22.88', items: [{ description: 'ქირა', quantity: '1', unit_price: '150', amount: '150' }], suggested_account_code: '7310', confidence: 0.9 };

async function newDoc(seed = 1, mime = 'image/png') {
  const c = await setupOwner();
  // insert directly so the upload route's background extraction doesn't race the test
  const owner = await env.DB.prepare('SELECT id FROM fin_users').first();
  const id = crypto.randomUUID();
  await env.DOCS.put('docs/t/' + id, new Uint8Array([1, 2, 3, seed]));
  await env.DB.prepare("INSERT INTO fin_documents (id, r2_key, filename, mime, size, sha256, uploaded_by, status, created) VALUES (?,?,?,?,?,?,?,'new',?)")
    .bind(id, 'docs/t/' + id, 'a.png', mime, 4, 'h' + id, owner.id, Date.now()).run();
  return { id, cookie: c };
}
const doc = (id) => env.DB.prepare('SELECT status, extracted, ai_error, ai_attempts FROM fin_documents WHERE id = ?').bind(id).first();

describe('extractDocument', () => {
  it('stores validated extraction and sends the file inline with API key header', async () => {
    const { id } = await newDoc();
    const f = gem(good);
    await extractDocument(env, id, f);
    const d = await doc(id);
    expect(d.status).toBe('extracted');
    expect(d.ai_attempts).toBe(1);
    const x = JSON.parse(d.extracted);
    expect(x.total).toBe('150.00');
    expect(x.suggested_account_code).toBe('7310');
    expect(f.calls[0].url).toContain(':generateContent');
    expect(f.calls[0].init.headers['x-goog-api-key']).toBe('test');
    const part = f.calls[0].body.contents[0].parts.find((p) => p.inline_data);
    expect(part.inline_data.mime_type).toBe('image/png');
    expect(part.inline_data.data).toBe(btoa(String.fromCharCode(1, 2, 3, 1)));
    expect(JSON.stringify(f.calls[0].body)).toContain('7310');
  });
  it('nulls invalid fields', async () => {
    const { id } = await newDoc();
    await extractDocument(env, id, gem({ ...good, doc_date: '15/12/2026', currency: 'RUB', suggested_account_code: '9999', total: 'abc', confidence: 7 }));
    const x = JSON.parse((await doc(id)).extracted);
    expect([x.doc_date, x.currency, x.suggested_account_code, x.total]).toEqual([null, null, null, null]);
    expect(x.confidence).toBe(1);
  });
  it('429 (free quota) marks failed without using attempts, and retry batch stops early', async () => {
    const a = await newDoc();
    const b = await newDoc();
    const f = gem(null, 429);
    expect(await extractDocument(env, a.id, f)).toBe('quota');
    let d = await doc(a.id);
    expect(d.status).toBe('failed');
    expect(d.ai_error).toContain('ლიმიტი');
    expect(d.ai_attempts).toBe(0);
    f.calls.length = 0;
    for (let i = 0; i < 6; i++) await retryPending(env, f);
    expect((await doc(a.id)).ai_attempts).toBe(0);
    expect((await doc(b.id)).ai_attempts).toBe(0);
    expect(f.calls.length).toBe(12); // one doc per run (main + fallback), then stop
    // a later working key (e.g. a paid one) picks them up
    await retryPending(env, gem(good));
    expect((await doc(a.id)).status).toBe('extracted');
    expect((await doc(b.id)).status).toBe('extracted');
  });
  it('other HTTP errors still count attempts; retryPending stops after 5', async () => {
    const { id } = await newDoc();
    const f = gem(null, 500);
    for (let i = 0; i < 7; i++) await retryPending(env, f);
    expect((await doc(id)).ai_attempts).toBe(5);
  });
  it('non-JSON answer and network error mark failed', async () => {
    const { id } = await newDoc();
    await extractDocument(env, id, gem('sorry, I cannot'));
    expect((await doc(id)).status).toBe('failed');
    await extractDocument(env, id, async () => { throw new Error('net down'); });
    const d = await doc(id);
    expect(d.status).toBe('failed');
    expect(d.ai_attempts).toBe(2);
  });
  it('does not touch confirmed or skipped documents', async () => {
    const { id } = await newDoc();
    await env.DB.prepare("UPDATE fin_documents SET status = 'skipped' WHERE id = ?").bind(id).run();
    const f = gem(good);
    await extractDocument(env, id, f);
    expect(f.calls.length).toBe(0);
  });
});

it('validateExtraction keeps items and coerces types', () => {
  const v = validateExtraction({ ...good, items: 'x', vat: '1 234,5' }, ['7310']);
  expect(v.items).toEqual([]);
  expect(v.vat).toBe('1234.50');
});

it('manual extract route resets attempts limit for owner', async () => {
  const { id, cookie } = await newDoc();
  await env.DB.prepare("UPDATE fin_documents SET status = 'failed', ai_attempts = 5 WHERE id = ?").bind(id).run();
  const r = await call(`/api/fin/documents/${id}/extract`, { method: 'POST', cookie });
  expect(r.status).toBe(200);
  // real network is unavailable in tests → stays failed but attempt counted
  expect((await doc(id)).ai_attempts).toBe(6);
});

it('a document rejected while AI is running stays rejected', async () => {
  const { id } = await newDoc();
  const f = async () => { await env.DB.prepare("UPDATE fin_documents SET status = 'rejected' WHERE id = ?").bind(id).run(); return new Response('x', { status: 429 }); };
  await extractDocument(env, id, f);
  expect((await doc(id)).status).toBe('rejected');
  const g = async () => { await env.DB.prepare("UPDATE fin_documents SET status = 'confirmed' WHERE id = ?").bind(id).run(); throw new Error('net'); };
  await env.DB.prepare("UPDATE fin_documents SET status = 'new' WHERE id = ?").bind(id).run();
  await extractDocument(env, id, g);
  expect((await doc(id)).status).toBe('confirmed');
});

describe('gemini errors and model list', () => {
  it('stores the full Google error message, not raw JSON', async () => {
    const { id } = await newDoc(7);
    const msg = 'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-9-flash instead.';
    const f = async () => new Response(JSON.stringify({ error: { code: 404, message: msg, status: 'NOT_FOUND' } }), { status: 404 });
    await extractDocument(env, id, f);
    const d = await doc(id);
    expect(d.status).toBe('failed');
    expect(d.ai_error).toContain('gemini-9-flash instead');
    expect(d.ai_error.startsWith('404 ')).toBe(true);
  });
  it('lists generateContent models for the owner', async () => {
    const f = async (url, init) => {
      expect(url).toContain('/v1beta/models');
      expect(init.headers['x-goog-api-key']).toBe('test');
      return new Response(JSON.stringify({ models: [
        { name: 'models/gemini-9-flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
        { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] },
      ] }), { headers: { 'content-type': 'application/json' } });
    };
    const r = await listModels(env, f);
    expect(r).toEqual({ current: env.GEMINI_MODEL || 'gemini-flash-latest', models: ['gemini-9-flash'] });
  });
  it('model list route is owner-only', async () => {
    const c = await setupOwner();
    const { createUser } = await import('./helpers.js');
    const { cookie } = await createUser(c, { email: 'acc@toma.ge', name: 'A', password: 'acc-pass-1234', role: 'accountant' });
    expect((await call('/api/fin/ai/models', { cookie })).status).toBe(403);
  });
});

describe('model fallback', () => {
  it('tries the fallback model when the main one is overloaded', async () => {
    const { id } = await newDoc(8);
    const urls = [];
    const ok = gem(good);
    const f = async (url, init) => {
      urls.push(url);
      if (urls.length === 1) return new Response(JSON.stringify({ error: { code: 503, message: 'high demand' } }), { status: 503 });
      return ok(url, init);
    };
    await extractDocument(env, id, f);
    expect((await doc(id)).status).toBe('extracted');
    expect(urls.length).toBe(2);
    expect(urls[1]).toContain('/models/gemini-flash-lite-latest:generateContent');
  });
  it('does not fall back on a request error such as 400', async () => {
    const { id } = await newDoc(9);
    let n = 0;
    const f = async () => { n++; return new Response(JSON.stringify({ error: { code: 400, message: 'bad image' } }), { status: 400 }); };
    await extractDocument(env, id, f);
    expect(n).toBe(1);
    expect((await doc(id)).ai_error).toContain('400 bad image');
  });
});
