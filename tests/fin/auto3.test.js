import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner } from './helpers.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const put = (c, p, body) => call(F + p, { method: 'PUT', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;

describe('rentals', () => {
  const setup = async () => {
    const c = await setupOwner();
    const u = (await post(c, '/rental-units', { name: 'Teardrop #1', daily_rate: '100', deposit: '50' })).data.unit.id;
    const book = async (d, name) => (await post(c, '/bookings', { unit_id: u, start_date: `2026-11-${d}`, end_date: `2026-11-${d + 1}`, customer_name: name, phone: '599' + d })).data.booking.id;
    const pay = (id, kind, amount) => post(c, `/bookings/${id}/payments`, { kind, date: '2026-11-20', amount, account_id: 'acc-1110' });
    return { c, book, pay };
  };
  it('the history shows returned and cancelled bookings, with filters and pages', async () => {
    const { c, book, pay } = await setup();
    const a = await book(10, 'ნინო'), b = await book(12, 'გია'), d = await book(14, 'ლევანი');
    await pay(a, 'rent', '100'); await pay(a, 'deposit', '50');
    await put(c, `/bookings/${a}`, { status: 'returned' });
    await put(c, `/bookings/${b}`, { status: 'cancelled' });
    const ids = async (q) => (await get(c, '/booking-list?' + q)).bookings.map((x) => x.id);
    expect(await ids('')).toEqual([d, b, a]);
    expect(await ids('status=returned')).toEqual([a]);
    expect(await ids('status=cancelled')).toEqual([b]);
    expect(await ids('q=59914')).toEqual([d]);
    expect(await ids('q=%25')).toEqual([]);
    expect(await ids('q=teardrop&status=cancelled')).toEqual([b]);
    expect(await ids('status=money')).toEqual([d, a]); // unpaid rent, or a deposit still held; never a cancelled one
    await pay(a, 'deposit_return', '50');
    expect(await ids('status=money')).toEqual([d]);
    const p = await get(c, '/booking-list?limit=2');
    expect([p.bookings.length, p.more]).toEqual([2, true]);
    expect((await get(c, '/booking-list?status=returned')).bookings[0]).toMatchObject({ rent_paid: 10000, deposit_held: 0, unit_name: 'Teardrop #1' });
    expect((await call(F + '/booking-list')).status).toBe(401);
  });
  it('a cancelled booking takes no money, also when both happen at once', async () => {
    const { c, book, pay } = await setup();
    const a = await book(10, 'ნინო');
    await put(c, `/bookings/${a}`, { status: 'cancelled' });
    for (const k of ['rent', 'deposit']) expect((await pay(a, k, '10')).status).toBe(409);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM fin_entries').first()).n).toBe(0);
    for (let d = 12; d < 24; d += 2) {
      const b = await book(d, 'გია');
      await Promise.all([pay(b, 'rent', '10'), put(c, `/bookings/${b}`, { status: 'cancelled' })]);
      const v = await get(c, '/bookings/' + b);
      expect(v.booking.status === 'cancelled' && v.calc.rent_paid > 0).toBe(false);
    }
  });
});

it('entries: filter by text and account together', async () => {
  const c = await setupOwner();
  const buy = (memo, acc) => post(c, '/entries', { date: '2026-12-05', memo, lines: [{ account_id: acc, side: 'debit', amount: '5', currency: 'GEL' }, { account_id: 'acc-1110', side: 'credit', amount: '5', currency: 'GEL' }] });
  await buy('Axle 50%', 'acc-7310'); await buy('axle 2', 'acc-7410'); await buy('სხვა', 'acc-7310');
  const memos = async (q) => (await get(c, '/entries?' + q)).entries.map((e) => e.memo).sort();
  expect(await memos('q=axle')).toEqual(['Axle 50%', 'axle 2']);
  expect(await memos('q=' + encodeURIComponent('0%'))).toEqual(['Axle 50%']);
  expect(await memos('q=axle&account_id=acc-7310')).toEqual(['Axle 50%']);
  expect(await memos('q=&account_id=')).toHaveLength(3);
});

it('a person left out of a payroll draft can be added, once, and it is logged', async () => {
  const c = await setupOwner();
  const emp = async (name) => (await post(c, '/employees', { name, salary: '1000' })).data.employee.id;
  const a = await emp('ა'), run = (await post(c, '/payroll', { period: '2026-11' })).data.run.id;
  const b = await emp('ბ');
  expect((await get(c, '/payroll/' + run)).missing).toEqual([{ id: b, name: 'ბ', base_salary_minor: 100000 }]);
  const r = await put(c, `/payroll/${run}/line`, { employee_id: b, gross: '1000' });
  expect([r.data.lines.length, r.data.missing]).toEqual([2, []]);
  await put(c, `/payroll/${run}/line`, { employee_id: a, remove: true });
  expect((await get(c, '/payroll/' + run)).missing.map((x) => x.id)).toEqual([a]);
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fin_audit WHERE action = 'payroll.line_remove'").first()).n).toBe(1);
  await post(c, `/payroll/${run}/post`);
  expect((await get(c, '/payroll/' + run)).missing).toEqual([]);
});

it('a long Georgian phrase can be searched everywhere', async () => {
  const c = await setupOwner();
  const name = 'სახელოსნოს ელექტროენერგიის გადასახადი 100%';
  await post(c, '/entries', { date: '2026-12-05', memo: name, lines: [{ account_id: 'acc-7310', side: 'debit', amount: '5', currency: 'GEL' }, { account_id: 'acc-1110', side: 'credit', amount: '5', currency: 'GEL' }] });
  await post(c, '/sales', { number: 'S-1', date: '2026-12-01', title: name, currency: 'GEL', price: '1', cost: '0' });
  const q = encodeURIComponent(name);
  expect((await get(c, '/search?q=' + q))).toMatchObject({ entries: [{ memo: name }], sales: [{ number: 'S-1' }] });
  expect((await get(c, '/sales?q=' + q)).sales).toHaveLength(1);
  expect((await get(c, '/entries?q=' + q)).entries).toHaveLength(1);
});
