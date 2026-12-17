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

it('the inbox goes past the first page, finds by name and shows only what waits', async () => {
  const c = await setupOwner();
  const ids = [];
  for (const [i, n] of ['ბენზინი.jpg', 'ღერძი.jpg', 'ქირა.jpg'].entries()) ids.push(await upload(c, i + 1, n));
  const first = await get(c, '/documents?limit=2'), rest = await get(c, '/documents?limit=2&offset=2');
  expect([first.documents.length, first.more, rest.documents.length, rest.more]).toEqual([2, true, 1, false]);
  expect(new Set([...first.documents, ...rest.documents].map((d) => d.id)).size).toBe(3);
  expect((await get(c, '/documents?q=' + encodeURIComponent('ღერძი'))).documents.map((d) => d.id)).toEqual([ids[1]]);
  await post(c, `/documents/${ids[0]}/reject`, {});
  expect((await get(c, '/documents?status=waiting')).documents.length).toBe(2);
  // The search must not show staff what others uploaded.
  const { cookie } = await createUser(c, { email: 's@toma.ge', name: 'S', role: 'staff', password: 'staff-pass-123' });
  expect((await get(cookie, '/documents?q=jpg&status=waiting')).documents).toEqual([]);
});

it('a reminder marked as done by mistake comes back', async () => {
  const c = await setupOwner();
  const r = (await post(c, '/reminders', { title: 'დაზღვევა', due_date: day(3) })).data.reminder.id;
  expect((await post(c, `/reminders/${r}/reopen`)).status).toBe(409); // still open
  await post(c, `/reminders/${r}/done`, {});
  expect((await post(c, `/reminders/${r}/reopen`)).status).toBe(200);
  const l = await get(c, '/reminders');
  expect([l.reminders.map((x) => x.id), l.done]).toEqual([[r], []]);
  expect((await post(c, '/reminders/none/reopen')).status).toBe(404);
});

it('purchases whose costs are not in the books yet can be listed', async () => {
  const c = await setupOwner(), ids = [];
  for (const n of ['A', 'B']) ids.push((await post(c, '/purchases', { number: n, date: '2026-12-01', currency: 'GEL', items: [] })).data.purchase.id);
  const cost = (await post(c, `/purchases/${ids[1]}/costs`, { kind: 'freight', date: '2026-12-02', amount: '10', currency: 'GEL' })).data.costs[0].id;
  const open = async () => (await get(c, '/purchases?status=unposted')).purchases.map((p) => p.number);
  expect(await open()).toEqual(['B']);
  expect((await post(c, `/purchases/${ids[1]}/costs/${cost}/post`, { account_id: 'acc-1110' })).status).toBe(200);
  expect(await open()).toEqual([]);
});

it('a confirmed receipt knows the day of its entry, so its link opens the right day', async () => {
  const c = await setupOwner(), id = await upload(c, 9, 'old.jpg');
  expect((await get(c, '/documents/' + id)).document.entry_date).toBe(null);
  const lines = ['debit', 'credit'].map((side, i) => ({ account_id: i ? 'acc-1110' : 'acc-7110', side, amount: '5', currency: 'GEL' }));
  expect((await post(c, `/documents/${id}/confirm`, { date: '2026-03-04', memo: 'x', lines })).status).toBe(200);
  expect((await get(c, '/documents/' + id)).document.entry_date).toBe('2026-03-04');
});
