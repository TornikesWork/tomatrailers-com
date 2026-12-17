import { json, bad, readJson } from './http.js';
import { isDate } from './rates.js';
import { audit } from './audit.js';

const OA = ['owner', 'accountant'];
const REPEAT = [0, 1, 3, 6, 12];

// The same day n months later; a month without that day gives its last day.
export function addMonths(date, n, day = Number(date.slice(8, 10))) {
  const [y, m] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
}

async function list({ env }) {
  const [open, done] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM fin_reminders WHERE done_at IS NULL ORDER BY due_date, created LIMIT 300'),
    env.DB.prepare('SELECT * FROM fin_reminders WHERE done_at IS NOT NULL ORDER BY done_at DESC LIMIT 20'),
  ]);
  return json({ reminders: open.results, done: done.results });
}
function read(b) {
  const title = String(b?.title ?? '').trim().slice(0, 200), repeat = Number(b?.repeat_months ?? 0);
  if (!title) return { error: 'ჩაწერეთ, რა უნდა შეგახსენოთ' };
  if (!isDate(b.due_date)) return { error: 'არასწორი თარიღი' };
  if (!REPEAT.includes(repeat)) return { error: 'არასწორი გამეორება' };
  return { title, due_date: b.due_date, day: Number(b.due_date.slice(8, 10)), repeat_months: repeat };
}
async function create({ req, env, user }) {
  const r = read(await readJson(req));
  if (r.error) return bad(r.error);
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_reminders (id, title, due_date, day, repeat_months, created_by, created) VALUES (?,?,?,?,?,?,?)')
      .bind(id, r.title, r.due_date, r.day, r.repeat_months, user.id, Date.now()),
    audit(env.DB, user.id, 'reminder.create', 'reminder', id, null, r),
  ]);
  return json({ reminder: { id, ...r } });
}
const find = (env, id) => env.DB.prepare('SELECT * FROM fin_reminders WHERE id = ?').bind(id).first();
async function update({ req, env, user, params }) {
  const r = read(await readJson(req));
  if (r.error) return bad(r.error);
  const before = await find(env, params.id);
  if (!before) return bad('Not found', 404);
  if (before.done_at) return bad('უკვე შესრულებულია', 409);
  // Saving a repeating one on an unchanged date keeps the wanted day (the 31st shown as the 28th).
  if (r.due_date === before.due_date) r.day = before.day;
  await env.DB.batch([
    env.DB.prepare('UPDATE fin_reminders SET title = ?, due_date = ?, day = ?, repeat_months = ? WHERE id = ? AND done_at IS NULL').bind(r.title, r.due_date, r.day, r.repeat_months, before.id),
    audit(env.DB, user.id, 'reminder.update', 'reminder', before.id, before, r),
  ]);
  return json({ reminder: { id: before.id, ...r } });
}
// Done: a repeating one moves to its next date after today, the others are closed. ?stop: closed for good.
async function done({ req, env, user, params }) {
  const b = (await readJson(req)) || {};
  const x = await find(env, params.id);
  if (!x) return bad('Not found', 404);
  // The date the person saw: a second tap must not skip the next time too.
  if (x.done_at || (b.due_date && b.due_date !== x.due_date)) return bad('უკვე შესრულებულია', 409);
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  let next = null;
  if (x.repeat_months && !b.stop) {
    let n = x.repeat_months;
    while ((next = addMonths(x.due_date, n, x.day)) <= today) n += x.repeat_months;
  }
  const r = await (next
    ? env.DB.prepare('UPDATE fin_reminders SET due_date = ? WHERE id = ? AND done_at IS NULL AND due_date = ?').bind(next, x.id, x.due_date)
    : env.DB.prepare('UPDATE fin_reminders SET done_at = ? WHERE id = ? AND done_at IS NULL AND due_date = ?').bind(Date.now(), x.id, x.due_date)).run();
  if (!r.meta.changes) return bad('უკვე შესრულებულია', 409);
  await audit(env.DB, user.id, 'reminder.done', 'reminder', x.id, { due_date: x.due_date }, { next }).run();
  return json({ next });
}
// Closed by mistake: it is open again with the same date.
async function reopen({ env, user, params }) {
  const x = await find(env, params.id);
  if (!x) return bad('Not found', 404);
  const r = await env.DB.prepare('UPDATE fin_reminders SET done_at = NULL WHERE id = ? AND done_at IS NOT NULL').bind(x.id).run();
  if (!r.meta.changes) return bad('შეხსენება ისედაც აქტიურია', 409);
  await audit(env.DB, user.id, 'reminder.reopen', 'reminder', x.id, { done_at: x.done_at }, { done_at: null }).run();
  return json({ ok: true });
}

export const routes = [
  { method: 'GET', path: '/reminders', roles: OA, handler: list },
  { method: 'POST', path: '/reminders', roles: OA, handler: create },
  { method: 'PUT', path: '/reminders/:id', roles: OA, handler: update },
  { method: 'POST', path: '/reminders/:id/done', roles: OA, handler: done },
  { method: 'POST', path: '/reminders/:id/reopen', roles: OA, handler: reopen },
];
