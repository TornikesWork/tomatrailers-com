import { it, expect } from 'vitest';
import { call, setupOwner, createUser } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;
const day = (n) => new Date(Date.now() + 4 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const upload = async (c, seed, name) => (await call(F + '/documents', { method: 'POST', cookie: c, raw: new Uint8Array([seed, 2, 3]), headers: { 'content-type': 'image/jpeg', 'x-filename': encodeURIComponent(name), 'x-no-ai': '1' } })).data.document.id;

it('a receipt uploaded without AI still waits for an entry: home page and month closing count it', async () => {
  const c = await setupOwner(), month = day(0).slice(0, 7);
  const id = await upload(c, 1, 'a.jpg');
  expect((await get(c, '/reports/month-check?month=' + month)).documents).toBe(1);
  expect((await get(c, '/reports/summary')).inbox.waiting).toBe(1);
  await post(c, `/documents/${id}/reject`, {});
  expect((await get(c, '/reports/month-check?month=' + month)).documents).toBe(0);
  expect((await get(c, '/reports/summary')).inbox.waiting).toBe(0);
});
