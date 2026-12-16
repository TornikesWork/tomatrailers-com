import { describe, it, expect } from 'vitest';
import { SELF } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';
import { today } from '../../src/fin/ledger.js';

const F = 'https://finance.tomatrailers.com';
const asset = async (p) => (await SELF.fetch(F + p)).text();
const post = (c, path, body) => call('/api/fin' + path, { method: 'POST', cookie: c, body });
const put = (c, path, body) => call('/api/fin' + path, { method: 'PUT', cookie: c, body });
const get = async (c, path) => (await call('/api/fin' + path, { cookie: c })).data;

describe('server', () => {
  it('a reversal is dated by the Tbilisi calendar, not UTC', () => {
    expect(today(Date.parse('2026-12-31T20:30:00Z'))).toBe('2027-01-01'); // 00:30 in Tbilisi
    expect(today(Date.parse('2026-12-31T19:59:00Z'))).toBe('2026-12-31');
  });

  it('a hand-entered rate survives saving a purchase or a sale', async () => {
    const c = await setupOwner();
    // a different official rate is cached: before the fix every save replaced 2.7 with it
    await put(c, '/rates', { date: '2026-12-01', currency: 'USD', rate: '2.5' });
    await put(c, '/rates', { date: '2026-12-02', currency: 'USD', rate: '2.6' });
    const items = [{ name: 'ღერძი', qty: 1, unit_price: '100' }];
    const head = { number: 'PO-1', date: '2026-12-01', currency: 'USD' };
    const p = (await post(c, '/purchases', { ...head, rate: '2.7', items })).data.purchase;
    const saved = await put(c, '/purchases/' + p.id, { ...head, note: 'x', items });
    expect(saved.data.purchase.rate_micro).toBe(2_700_000);
    expect((await put(c, '/purchases/' + p.id, { ...head, date: '2026-12-02', items })).data.purchase.rate_micro).toBe(2_600_000);
    expect((await put(c, '/purchases/' + p.id, { ...head, date: '2026-12-02', rate: '2.8', items })).data.purchase.rate_micro).toBe(2_800_000);

    const sh = { number: 'S-1', date: '2026-12-01', title: 'T', currency: 'USD', price: '100', cost: '0' };
    const s = (await post(c, '/sales', { ...sh, rate: '2.7' })).data.sale;
    expect((await put(c, '/sales/' + s.id, { ...sh, note: 'x' })).data.sale.rate_micro).toBe(2_700_000);
    expect((await put(c, '/sales/' + s.id, { ...sh, date: '2026-12-02' })).data.sale.rate_micro).toBe(2_600_000);
    expect((await put(c, '/sales/' + s.id, { ...sh, date: '2026-12-02', currency: 'GEL' })).data.sale.rate_micro).toBe(1_000_000);
  });

  it('a purchase used in production can still change status, but not its items', async () => {
    const c = await setupOwner();
    const items = [{ name: 'ღერძი', sku: '', qty: '2', unit_price: '300.00', unit_weight_kg: '22.5' }];
    const head = { number: 'PO-1', date: '2026-12-01', currency: 'GEL' };
    const p = (await post(c, '/purchases', { ...head, status: 'received', items })).data.purchase;
    const item = (await get(c, '/materials')).items[0];
    const wo = (await post(c, '/work-orders', { number: 'W1', title: 'W1', start_date: '2026-12-05' })).data.work_order.id;
    expect((await post(c, `/work-orders/${wo}/materials`, { purchase_item_id: item.id, qty: 1 })).status).toBe(200);
    const ok = await put(c, '/purchases/' + p.id, { ...head, status: 'closed', items });
    expect(ok.status).toBe(200);
    expect(ok.data.purchase.status).toBe('closed');
    expect((await get(c, '/materials')).items[0]).toMatchObject({ id: item.id, left: 1 });
    expect((await put(c, '/purchases/' + p.id, { ...head, items: [{ ...items[0], qty: '5' }] })).status).toBe(409);
  });

  it('home reminders and search name a customer picked from the list', async () => {
    const c = await setupOwner();
    const party = (await post(c, '/parties', { name: 'გიორგი მაისურაძე', kind: 'customer' })).data.party.id;
    const unit = (await post(c, '/rental-units', { name: 'Teardrop #1', daily_rate: '150', deposit: '0' })).data.unit.id;
    const day = today(), end = new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10);
    const b = (await post(c, '/bookings', { unit_id: unit, start_date: day, end_date: end, customer_id: party, customer_name: '' })).data.booking;
    expect((await get(c, '/reports/todo')).pickups[0].customer_name).toBe('გიორგი მაისურაძე');
    await put(c, '/bookings/' + b.id, { status: 'active' });
    expect((await get(c, '/reports/todo')).returns[0].customer_name).toBe('გიორგი მაისურაძე');
    await post(c, '/sales', { number: 'S-1', date: day, title: 'T', price: '10', cost: '0', customer_id: party });
    const r = await get(c, '/search?q=' + encodeURIComponent('მაისურაძე'));
    expect(r.bookings[0].customer_name).toBe('გიორგი მაისურაძე');
    expect(r.sales[0].number).toBe('S-1');
  });

  it('entries can be read page by page', async () => {
    const c = await setupOwner();
    for (const n of [1, 2, 3]) await post(c, '/entries', { date: '2026-12-0' + n, memo: 'm' + n, lines: [{ account_id: 'acc-1110', side: 'debit', amount: '1' }, { account_id: 'acc-5110', side: 'credit', amount: '1' }] });
    expect((await get(c, '/entries?limit=2&offset=0')).entries.map((e) => e.memo)).toEqual(['m3', 'm2']);
    expect((await get(c, '/entries?limit=2&offset=2')).entries.map((e) => e.memo)).toEqual(['m1']);
  });
});

describe('screen', () => {
  // The app has no build step, so its small pure helpers are taken from the served file and run as they are.
  const line = (js, name) => js.split('\n').find((l) => l.startsWith(`const ${name} = `));

  it('amounts never break across lines; default date follows Tbilisi', async () => {
    const js = await asset('/app.js');
    expect(line(js, 'money')).toContain("'\\u00a0'");
    expect(line(js, 'today')).toContain('4 * 3600e3');
  });
  it('technical errors are shown in Georgian', async () => {
    const js = await asset('/app.js');
    for (const m of ['Not found', 'Invalid request', 'Forbidden', 'Unauthorized', 'Server error']) expect(line(js, 'ERR_KA')).toContain(m);
    expect(js).toContain('ERR_KA[data.error] || data.error');
  });
  it('broken and foreign wording is gone', async () => {
    const js = await asset('/app.js');
    for (const bad of ['გმართთ', 'მან გმართებთ', 'landed cost', 'იგნორი', 'საპენსიო 2%</th>']) expect(js).not.toContain(bad);
  });
  it('booking payment amount follows its type; entries offer the next page', async () => {
    const js = await asset('/app.js');
    expect(js).toContain('pf.kind.onchange');
    expect(js).toContain('data-more=');
  });
  it('logo opens home; phone tables become cards; fields do not trigger the iPhone zoom', async () => {
    expect(await asset('/')).toContain('class="logo" href="#/"');
    const css = await asset('/style.css');
    expect(css).toContain('table.cards [data-l]::before');
    expect(css).toContain('input,select,textarea{font-size:16px}');
    expect((await asset('/app.js')).match(/<table class="cards">/g).length).toBeGreaterThan(10);
  });
});

it('empty screens say what to do first', async () => {
  const js = await asset('/app.js');
  for (const href of ['#/purchase/new', '#/sale/new', '#/quick/expense']) expect(js).toMatch(new RegExp(`empty\\('[^']+', '[^']+', '${href}'`));
  expect(js).toContain('საიდან დავიწყო');
});
