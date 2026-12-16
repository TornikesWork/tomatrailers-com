import { json, bad, readJson } from './http.js';
import { parseAmount } from './money.js';
import { isDate } from './rates.js';
import { postEntry, LedgerError } from './ledger.js';
import { audit } from './audit.js';

// Payroll: employees, dated tax rules and monthly runs.
// Rates live in fin_tax_rules (with their source) so a law change is a new dated row, not a code change.
const OA = ['owner', 'accountant'];
const txt = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const amt = (v) => parseAmount(typeof v === 'number' ? v : String(v ?? ''));
const isPeriod = (p) => typeof p === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const RULE_LABEL = { income_tax: 'საშემოსავლო გადასახადი', pension_employee: 'საპენსიო — დასაქმებული', pension_employer: 'საპენსიო — დამსაქმებელი', pension_deductible: 'საპენსიო აკლდება საშემოსავლოს ბაზას' };
const RULE_KEYS = ['income_tax', 'pension_employee', 'pension_employer', 'pension_deductible'];

/* ---------- rules ---------- */
export async function rulesFor(db, period) {
  const day = `${period}-01`;
  const rows = (await db.prepare(
    `SELECT r.* FROM fin_tax_rules r WHERE r.effective_from = (
       SELECT MAX(effective_from) FROM fin_tax_rules x WHERE x.key = r.key AND x.effective_from <= ?)`
  ).bind(day).all()).results;
  const out = {};
  for (const k of RULE_KEYS) {
    const r = rows.find((x) => x.key === k);
    if (!r) throw new LedgerError(`საგადასახადო წესი „${RULE_LABEL[k]}“ ამ პერიოდისთვის არ არის`, 422);
    out[k] = r.value_bp;
  }
  return out;
}

// One employee's month. Pension 2%+2% (if a participant), income tax on gross minus the employee's pension.
export function calcLine(gross, pension, r) {
  const pension_ee = pension ? Math.round((gross * r.pension_employee) / 10000) : 0;
  const pension_er = pension ? Math.round((gross * r.pension_employer) / 10000) : 0;
  const base = gross - (r.pension_deductible ? pension_ee : 0);
  const income_tax = Math.round((base * r.income_tax) / 10000);
  return { gross_minor: gross, pension_ee, pension_er, income_tax, net_minor: gross - pension_ee - income_tax };
}

async function listRules({ env }) {
  return json({ rules: (await env.DB.prepare('SELECT * FROM fin_tax_rules ORDER BY key, effective_from DESC').all()).results });
}
async function addRule({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  if (!RULE_KEYS.includes(b.key)) return bad('უცნობი წესი');
  if (!isDate(b.effective_from)) return bad('არასწორი თარიღი');
  const v = b.key === 'pension_deductible' ? (b.value ? 1 : 0) : Math.round(Number(b.value) * 100);
  if (!Number.isFinite(v) || v < 0 || v > 10000) return bad('არასწორი განაკვეთი');
  const source = txt(b.source, 500);
  if (!source) return bad('მიუთითეთ წყარო (კანონი/rs.ge ბმული)');
  await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO fin_tax_rules (key, effective_from, value_bp, source, verified_by, verified_at) VALUES (?,?,?,?,?,?)')
      .bind(b.key, b.effective_from, v, source, user.id, Date.now()),
    audit(env.DB, user.id, 'tax_rule.set', 'tax_rule', `${b.key}@${b.effective_from}`, null, { value_bp: v, source }),
  ]);
  return listRules({ env });
}

/* ---------- employees ---------- */
function employeeFrom(b, base) {
  const e = { ...base };
  for (const k of ['name', 'position']) if (b[k] !== undefined) e[k] = txt(b[k], 120);
  if (b.personal_id !== undefined) {
    e.personal_id = txt(b.personal_id, 20) || null;
    if (e.personal_id && !/^\d{11}$/.test(e.personal_id)) throw new LedgerError('პირადი ნომერი 11 ციფრია');
  }
  if (b.salary !== undefined) e.base_salary_minor = amt(b.salary);
  if (b.pension !== undefined) e.pension = b.pension ? 1 : 0;
  if (b.active !== undefined) e.active = b.active ? 1 : 0;
  if (b.start_date !== undefined) e.start_date = b.start_date || null;
  if (!e.name) throw new LedgerError('სახელი სავალდებულოა');
  if (e.base_salary_minor == null) throw new LedgerError('არასწორი ხელფასი');
  if (e.start_date && !isDate(e.start_date)) throw new LedgerError('არასწორი თარიღი');
  return e;
}
async function listEmployees({ env }) {
  return json({ employees: (await env.DB.prepare('SELECT * FROM fin_employees ORDER BY active DESC, name').all()).results });
}
async function createEmployee({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const e = employeeFrom(b, { id: crypto.randomUUID(), position: '', personal_id: null, base_salary_minor: 0, pension: 1, active: 1, start_date: null, created: Date.now() });
  await env.DB.batch([
    env.DB.prepare('INSERT INTO fin_employees (id, name, personal_id, position, base_salary_minor, pension, start_date, active, created) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(e.id, e.name, e.personal_id, e.position, e.base_salary_minor, e.pension, e.start_date, e.active, e.created),
    audit(env.DB, user.id, 'employee.create', 'employee', e.id, null, { ...e, personal_id: e.personal_id ? '***' : null }),
  ]);
  return json({ employee: e });
}
async function updateEmployee({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const before = await env.DB.prepare('SELECT * FROM fin_employees WHERE id = ?').bind(params.id).first();
  if (!before) return bad('Not found', 404);
  const e = employeeFrom(b, before);
  const mask = (x) => ({ ...x, personal_id: x.personal_id ? '***' : null });
  await env.DB.batch([
    env.DB.prepare('UPDATE fin_employees SET name=?, personal_id=?, position=?, base_salary_minor=?, pension=?, start_date=?, active=? WHERE id=?')
      .bind(e.name, e.personal_id, e.position, e.base_salary_minor, e.pension, e.start_date, e.active, e.id),
    audit(env.DB, user.id, 'employee.update', 'employee', e.id, mask(before), mask(e)),
  ]);
  return json({ employee: e });
}

/* ---------- runs ---------- */
async function view(db, id) {
  const run = await db.prepare('SELECT * FROM fin_payroll_runs WHERE id = ?').bind(id).first();
  if (!run) return null;
  const lines = (await db.prepare(
    'SELECT l.*, e.name, e.position FROM fin_payroll_lines l JOIN fin_employees e ON e.id = l.employee_id WHERE run_id = ? ORDER BY e.name'
  ).bind(id).all()).results;
  const sum = (k) => lines.reduce((t, l) => t + l[k], 0);
  const totals = { gross: sum('gross_minor'), pension_ee: sum('pension_ee'), pension_er: sum('pension_er'), income_tax: sum('income_tax'), net: sum('net_minor') };
  totals.cost = totals.gross + totals.pension_er;
  totals.taxes_due = totals.income_tax + totals.pension_ee + totals.pension_er;
  // Active people who are not in this draft: hired after it was made, or taken out by mistake.
  const missing = run.status !== 'draft' ? [] : (await db.prepare(
    `SELECT id, name, base_salary_minor FROM fin_employees WHERE active = 1 AND (start_date IS NULL OR start_date <= ?1)
       AND id NOT IN (SELECT employee_id FROM fin_payroll_lines WHERE run_id = ?2) ORDER BY name`
  ).bind(lastDay(run.period), id).all()).results;
  return { run, lines, totals, missing, rules: await rulesFor(db, run.period) };
}
// Line writes and deletes only take effect while the run is still an unpaid draft (checked inside the same statement).
const EDITABLE = "EXISTS (SELECT 1 FROM fin_payroll_runs r WHERE r.id = ?1 AND r.status = 'draft' AND r.entry_id IS NULL AND r.paid_entry_id IS NULL AND r.tax_entry_id IS NULL)";
const lineStmt = (db, runId, empId, c) => db.prepare(
  `INSERT OR REPLACE INTO fin_payroll_lines (run_id, employee_id, gross_minor, pension_ee, pension_er, income_tax, net_minor) SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE ${EDITABLE}`
).bind(runId, empId, c.gross_minor, c.pension_ee, c.pension_er, c.income_tax, c.net_minor);
// Fails the whole batch (NOT NULL) when the run no longer exists.
const runMustExist = (db, runId) => db.prepare(
  "INSERT INTO fin_payroll_lines (run_id, employee_id, gross_minor, pension_ee, pension_er, income_tax, net_minor) SELECT NULL, '', 0, 0, 0, 0, 0 WHERE NOT EXISTS (SELECT 1 FROM fin_payroll_runs WHERE id = ?)"
).bind(runId);

async function listRuns({ env }) {
  return json({ runs: (await env.DB.prepare(
    `SELECT r.*, COALESCE(SUM(l.gross_minor),0) AS gross, COALESCE(SUM(l.net_minor),0) AS net, COUNT(l.id) AS people
     FROM fin_payroll_runs r LEFT JOIN fin_payroll_lines l ON l.run_id = r.id GROUP BY r.id ORDER BY r.period DESC LIMIT 60`
  ).all()).results });
}
// A new draft run for a month, prefilled with every active employee's base salary.
async function createRun({ req, env, user }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  if (!isPeriod(b.period)) return bad('არასწორი თვე (YYYY-MM)');
  const date = b.date || lastDay(b.period);
  if (!isDate(date)) return bad('არასწორი თარიღი');
  const db = env.DB;
  if (await db.prepare('SELECT 1 FROM fin_payroll_runs WHERE period = ?').bind(b.period).first()) return bad('ამ თვის უწყისი უკვე არსებობს', 409);
  const r = await rulesFor(db, b.period);
  const emps = (await db.prepare('SELECT * FROM fin_employees WHERE active = 1 AND (start_date IS NULL OR start_date <= ?)').bind(lastDay(b.period)).all()).results;
  if (!emps.length) return bad('ჯერ დაამატეთ თანამშრომელი');
  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare("INSERT INTO fin_payroll_runs (id, period, date, status, created_by, created) VALUES (?,?,?,'draft',?,?)").bind(id, b.period, date, user.id, Date.now()),
      ...emps.map((e) => lineStmt(db, id, e.id, calcLine(e.base_salary_minor, e.pension, r))),
      audit(db, user.id, 'payroll.create', 'payroll', id, null, { period: b.period }),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) return bad('ამ თვის უწყისი უკვე არსებობს', 409);
    throw e;
  }
  return json(await view(db, id));
}
function lastDay(period) {
  const [y, m] = period.split('-').map(Number);
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}
async function getRun({ env, params }) {
  const v = await view(env.DB, params.id);
  return v ? json(v) : bad('Not found', 404);
}
// Draft only: change one employee's gross for the month (bonus, part month) or drop them.
async function setLine({ req, env, user, params }) {
  const b = await readJson(req);
  if (!b) return bad('Invalid request');
  const db = env.DB;
  const run = await db.prepare('SELECT * FROM fin_payroll_runs WHERE id = ?').bind(params.id).first();
  if (!run) return bad('Not found', 404);
  const locked = () => bad('დარიცხული ან გადახდილი უწყისი აღარ იცვლება. ჯერ შეაბრუნეთ შესაბამისი ჩანაწერები.', 409);
  if (run.status !== 'draft' || run.paid_entry_id || run.tax_entry_id) return locked();
  const emp = await db.prepare('SELECT * FROM fin_employees WHERE id = ?').bind(b.employee_id).first();
  if (!emp) return bad('თანამშრომელი ვერ მოიძებნა');
  let res;
  if (b.remove) {
    [res] = await db.batch([
      db.prepare(`DELETE FROM fin_payroll_lines WHERE run_id = ?1 AND employee_id = ?2 AND ${EDITABLE}`).bind(run.id, emp.id),
      audit(db, user.id, 'payroll.line_remove', 'payroll', run.id, { employee_id: emp.id }, null),
    ]);
  } else {
    const gross = amt(b.gross);
    if (gross == null) return bad('არასწორი თანხა');
    [res] = await db.batch([
      lineStmt(db, run.id, emp.id, calcLine(gross, emp.pension, await rulesFor(db, run.period))),
      audit(db, user.id, 'payroll.line', 'payroll', run.id, null, { employee_id: emp.id, gross }),
    ]);
  }
  if (!res.meta.changes) return locked();
  return json(await view(db, run.id));
}
async function deleteRun({ env, user, params }) {
  const run = await env.DB.prepare('SELECT * FROM fin_payroll_runs WHERE id = ?').bind(params.id).first();
  if (!run) return bad('Not found', 404);
  if (run.status !== 'draft' || run.paid_entry_id || run.tax_entry_id) return bad('გატარებულ უწყისს ვერ წაშლით', 409);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM fin_payroll_lines WHERE run_id = ?1 AND ${EDITABLE}`).bind(run.id),
    env.DB.prepare("DELETE FROM fin_payroll_runs WHERE id = ? AND status = 'draft' AND entry_id IS NULL AND paid_entry_id IS NULL AND tax_entry_id IS NULL").bind(run.id),
    audit(env.DB, user.id, 'payroll.delete', 'payroll', run.id, { period: run.period }, null),
  ]);
  return json({ ok: true });
}

const L = (account_id, side, minor) => ({ account_id, side, amount: minor / 100, currency: 'GEL' });
async function guarded(fn) {
  try {
    return await fn();
  } catch (e) {
    if (/CHECK constraint/i.test(String(e?.message))) throw new LedgerError('უკვე გატარებულია', 409);
    if (/NOT NULL constraint/i.test(String(e?.message))) throw new LedgerError('უწყისი წაიშალა', 409);
    throw e;
  }
}

// Accrual: salary expense and employer pension against what is owed to people, RS and the pension fund.
async function postRun({ env, user, params }) {
  const db = env.DB;
  const v = await view(db, params.id);
  if (!v) return bad('Not found', 404);
  if (v.run.status !== 'draft' || v.run.entry_id) return bad('უკვე დარიცხულია', 409);
  if (v.run.paid_entry_id || v.run.tax_entry_id) return bad('უწყისს გადახდა აქვს მიბმული: ჯერ შეაბრუნეთ გადახდის ჩანაწერები.', 409);
  // Recalculate every line with the rules in force now, so what is posted is what the rules say.
  const emps = new Map((await db.prepare('SELECT id, pension FROM fin_employees').all()).results.map((e) => [e.id, e.pension]));
  const lines = v.lines.map((l) => ({ employee_id: l.employee_id, ...calcLine(l.gross_minor, emps.get(l.employee_id), v.rules) }));
  const sum = (k) => lines.reduce((t, l) => t + l[k], 0);
  const t = { gross: sum('gross_minor'), net: sum('net_minor'), income_tax: sum('income_tax'), pension_ee: sum('pension_ee'), pension_er: sum('pension_er') };
  if (!t.gross) return bad('უწყისი ცარიელია');
  const entryLines = [
    L('acc-7410', 'debit', t.gross), L('acc-7420', 'debit', t.pension_er),
    L('acc-3130', 'credit', t.net), L('acc-3140', 'credit', t.income_tax), L('acc-3150', 'credit', t.pension_ee + t.pension_er),
  ].filter((l) => l.amount > 0);
  await guarded(() => postEntry(env, user, { date: v.run.date, memo: `ხელფასი ${v.run.period}: დარიცხვა`, lines: entryLines }, fetch, (entryId) => [
    runMustExist(db, v.run.id),
    ...lines.map((l) => lineStmt(db, v.run.id, l.employee_id, l)),
    db.prepare("UPDATE fin_payroll_runs SET status = 'posted', entry_id = CASE WHEN entry_id IS NULL AND status = 'draft' AND paid_entry_id IS NULL AND tax_entry_id IS NULL THEN ? ELSE 'stale' END WHERE id = ?").bind(entryId, v.run.id),
  ]));
  return json(await view(db, v.run.id));
}

// Paying people (net) or paying RS + pension fund (withheld amounts), from a money account.
function payment(kind) {
  return async ({ req, env, user, params }) => {
    const b = (await readJson(req)) || {};
    const db = env.DB;
    const v = await view(db, params.id);
    if (!v) return bad('Not found', 404);
    if (v.run.status !== 'posted') return bad('ჯერ დაარიცხეთ ხელფასი', 409);
    const col = kind === 'net' ? 'paid_entry_id' : 'tax_entry_id';
    if (v.run[col]) return bad('უკვე გადახდილია', 409);
    const date = b.date || v.run.date;
    if (!isDate(date)) return bad('არასწორი თარიღი');
    const acc = String(b.account_id || '');
    const t = v.totals;
    const lines = kind === 'net'
      ? [L('acc-3130', 'debit', t.net), L(acc, 'credit', t.net)]
      : [L('acc-3140', 'debit', t.income_tax), L('acc-3150', 'debit', t.pension_ee + t.pension_er), L(acc, 'credit', t.taxes_due)];
    const memo = `ხელფასი ${v.run.period}: ${kind === 'net' ? 'გაცემა' : 'საშემოსავლო + საპენსიო გადახდა'}`;
    await guarded(() => postEntry(env, user, { date, memo, lines: lines.filter((l) => l.amount > 0) }, fetch, (entryId) => [
      db.prepare(`UPDATE fin_payroll_runs SET ${col} = CASE WHEN ${col} IS NULL AND status = 'posted' AND entry_id IS NOT NULL THEN ? ELSE 'stale' END WHERE id = ?`).bind(entryId, v.run.id),
    ]));
    return json(await view(db, v.run.id));
  };
}

export const routes = [
  { method: 'GET', path: '/payroll/rules', roles: OA, handler: listRules },
  { method: 'POST', path: '/payroll/rules', roles: ['owner'], handler: addRule },
  { method: 'GET', path: '/employees', roles: OA, handler: listEmployees },
  { method: 'POST', path: '/employees', roles: OA, handler: createEmployee },
  { method: 'PUT', path: '/employees/:id', roles: OA, handler: updateEmployee },
  { method: 'GET', path: '/payroll', roles: OA, handler: listRuns },
  { method: 'POST', path: '/payroll', roles: OA, handler: createRun },
  { method: 'GET', path: '/payroll/:id', roles: OA, handler: getRun },
  { method: 'PUT', path: '/payroll/:id/line', roles: OA, handler: setLine },
  { method: 'DELETE', path: '/payroll/:id', roles: OA, handler: deleteRun },
  { method: 'POST', path: '/payroll/:id/post', roles: OA, handler: postRun },
  { method: 'POST', path: '/payroll/:id/pay', roles: OA, handler: payment('net') },
  { method: 'POST', path: '/payroll/:id/pay-taxes', roles: OA, handler: payment('taxes') },
];
