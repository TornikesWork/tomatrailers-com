import { it, expect } from 'vitest';
import { call, setupOwner, createUser } from './helpers.js';
import { addMonths } from '../../src/fin/reminders.js';

const F = '/api/fin';
const post = (c, p, body) => call(F + p, { method: 'POST', cookie: c, body });
const get = async (c, p) => (await call(F + p, { cookie: c })).data;
const day = (n) => new Date(Date.now() + 4 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

it('month steps keep the wanted day', () => {
  expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  expect(addMonths('2027-02-28', 1, 31)).toBe('2027-03-31');
  expect(addMonths('2026-12-15', 12)).toBe('2027-12-15');
  expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
});
it('a reminder shows on the home page when it is near, and done closes it or moves it on', async () => {
  const c = await setupOwner();
  const once = (await post(c, '/reminders', { title: 'დაზღვევა', due_date: day(3) })).data.reminder.id;
  await post(c, '/reminders', { title: 'შორს', due_date: day(40) });
  const monthly = (await post(c, '/reminders', { title: 'ქირა', due_date: day(-100), repeat_months: 1 })).data.reminder.id;
  const near = async () => (await get(c, '/reports/todo')).reminders.map((r) => r.title);
  expect(await near()).toEqual(['ქირა', 'დაზღვევა']);
  expect((await post(c, `/reminders/${once}/done`, {})).data.next).toBe(null);
  const taps = await Promise.all([1, 2].map(() => post(c, `/reminders/${monthly}/done`, { due_date: day(-100) })));
  expect(taps.map((r) => r.status).sort()).toEqual([200, 409]);
  const next = taps.find((r) => r.status === 200).data.next;
  expect(next > day(0) && next <= day(31)).toBe(true); // missed months are not repeated one by one
  const l = await get(c, '/reminders');
  expect(l.reminders.find((r) => r.id === monthly).due_date).toBe(next);
  expect(l.done.map((r) => r.id)).toEqual([once]);
  expect((await post(c, `/reminders/${monthly}/done`, { stop: true })).data.next).toBe(null);
  expect((await call(`${F}/reminders/${once}`, { method: 'PUT', cookie: c, body: { title: 'x', due_date: day(1) } })).status).toBe(409);
});
it('wrong input and roles', async () => {
  const c = await setupOwner();
  for (const b of [{ title: '', due_date: day(1) }, { title: 'x', due_date: '2026-02-30' }, { title: 'x', due_date: day(1), repeat_months: 2 }, null]) expect((await post(c, '/reminders', b)).status).toBe(400);
  const { cookie } = await createUser(c, { email: 's@toma.ge', name: 'S', role: 'staff', password: 'staff-pass-123' });
  expect((await call(F + '/reminders', { cookie })).status).toBe(403);
  expect((await call(F + '/reminders')).status).toBe(401);
});
