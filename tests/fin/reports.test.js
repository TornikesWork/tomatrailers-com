import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { call, setupOwner, createUser } from './helpers.js';

const post = (cookie, date, memo, lines) => call('/api/fin/entries', { method: 'POST', cookie, body: { date, memo, lines } });
const L = (account_id, side, amount) => ({ account_id, side, amount, currency: 'GEL' });

async function seed() {
  const c = await setupOwner();
  // capital into bank, a sale paid in cash, two expenses, one reversed expense
  expect((await post(c, '2026-11-05', 'კაპიტალი', [L('acc-1210', 'debit', '1000'), L('acc-5110', 'credit', '1000')])).status).toBe(200);
  expect((await post(c, '2026-12-02', 'კემპერი', [L('acc-1110', 'debit', '500'), L('acc-6110', 'credit', '500')])).status).toBe(200);
  expect((await post(c, '2026-12-03', 'ღერძი', [L('acc-7110', 'debit', '120.50'), L('acc-1210', 'credit', '120.50')])).status).toBe(200);
  expect((await post(c, '2026-11-20', 'TikTok', [L('acc-7510', 'debit', '30'), L('acc-1230', 'credit', '30')])).status).toBe(200);
  return c;
}

describe('summary report', () => {
  it('returns money balances, monthly P&L and category spend', async () => {
    const c = await seed();
    const r = await call('/api/fin/reports/summary?month=2026-12&months=3', { cookie: c });
    expect(r.status).toBe(200);
    const money = Object.fromEntries(r.data.money.map((m) => [m.code, m.balance_gel]));
    expect(money).toEqual({ '1110': 50000, '1210': 87950, '1220': 0, '1230': -3000 });
    expect(r.data.months).toEqual([
      { month: '2026-10', income_gel: 0, expense_gel: 0 },
      { month: '2026-11', income_gel: 0, expense_gel: 3000 },
      { month: '2026-12', income_gel: 50000, expense_gel: 12050 },
    ]);
    expect(r.data.categories).toEqual([{ code: '7110', name: 'მასალები', amount_gel: 12050 }]);
    expect(r.data.inbox).toEqual({ new: 0, extracted: 0, failed: 0, waiting: 0 });
  });
  it('rejects a bad month and hides from staff', async () => {
    const c = await setupOwner();
    expect((await call('/api/fin/reports/summary?month=2026-13', { cookie: c })).status).toBe(400);
    const { cookie } = await createUser(c, { email: 's@toma.ge', name: 'S', password: 'staff-pass-123', role: 'staff' });
    expect((await call('/api/fin/reports/summary', { cookie })).status).toBe(403);
  });
});

describe('csv export', () => {
  it('journal lists every line in the period with BOM', async () => {
    const c = await seed();
    // a reversal is dated today, so use an open-ended range
    const x = await post(c, '2026-12-04', 'შეცდომა', [L('acc-7910', 'debit', '99'), L('acc-1110', 'credit', '99')]);
    expect((await call(`/api/fin/entries/${x.data.id}/reverse`, { method: 'POST', cookie: c, body: { memo: 'x' } })).status).toBe(200);
    const r = await call('/api/fin/export/journal.csv?from=2026-12-01&to=2099-12-31', { cookie: c });
    expect(r.status).toBe(200);
    expect(r.res.headers.get('content-type')).toContain('text/csv');
    expect(r.res.headers.get('content-disposition')).toContain('journal_2026-12-01_2099-12-31.csv');
    const bytes = new Uint8Array(await r.res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM so Excel reads Georgian as UTF-8
    const text = new TextDecoder().decode(bytes); // the decoder drops the BOM
    const rows = text.trim().split('\r\n');
    expect(rows[0]).toBe('თარიღი,ჩანაწერის ID,აღწერა,სტატუსი,ანგარიშის კოდი,ანგარიში,ვალუტა,თანხა ვალუტაში,კურსი,დებეტი ₾,კრედიტი ₾');
    expect(rows.length).toBe(1 + 2 * 4); // sale, expense, reversed entry, reversal
    expect(rows.filter((x) => x.includes(',შებრუნებული,')).length).toBe(2);
    expect(rows.some((x) => x.startsWith('2026-12-03,') && x.includes(',7110,') && x.endsWith(',120.50,0.00'))).toBe(true);
  });
  it('quotes cells with commas, quotes and formula starts', async () => {
    const c = await setupOwner();
    await post(c, '2026-12-05', '=HYPERLINK("x"), test', [L('acc-7910', 'debit', '1'), L('acc-1110', 'credit', '1')]);
    const text = await (await call('/api/fin/export/journal.csv?from=2026-12-01&to=2026-12-31', { cookie: c })).res.text();
    expect(text).toContain(`"'=HYPERLINK(""x""), test"`);
  });
  it('trial balance gives opening, turnover and closing per account', async () => {
    const c = await seed();
    const text = await (await call('/api/fin/export/trial-balance.csv?from=2026-12-01&to=2026-12-31', { cookie: c })).res.text();
    const rows = text.trim().split('\r\n');
    expect(rows[0]).toBe('ანგარიშის კოდი,ანგარიში,ტიპი,საწყისი ნაშთი ₾,დებეტი ₾,კრედიტი ₾,საბოლოო ნაშთი ₾');
    expect(rows).toContain('1210,საბანკო ანგარიში GEL,აქტივი,1000.00,0.00,120.50,879.50');
    expect(rows).toContain('7510,მარკეტინგი,ხარჯი,30.00,0.00,0.00,30.00');
  });
  it('needs a valid range', async () => {
    const c = await setupOwner();
    expect((await call('/api/fin/export/journal.csv?from=2026-12-31&to=2026-12-01', { cookie: c })).status).toBe(400);
  });
});

describe('todo', () => {
  it('lists unpaid sales and unpaid payroll', async () => {
    const c = await setupOwner();
    await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-9', date: '2026-12-01', title: 'Trailer', currency: 'GEL', price: '3000', cost: '0' } });
    await call('/api/fin/employees', { method: 'POST', cookie: c, body: { name: 'ნიკა', salary: '1000' } });
    const r = await call('/api/fin/payroll', { method: 'POST', cookie: c, body: { period: '2026-11' } });
    await call(`/api/fin/payroll/${r.data.run.id}/post`, { method: 'POST', cookie: c });
    const t = await call('/api/fin/reports/todo', { cookie: c });
    expect(t.status).toBe(200);
    expect(t.data.owed).toHaveLength(1);
    expect(t.data.owed[0].balance_minor).toBe(300000);
    expect(t.data.payroll).toHaveLength(1);
    expect(t.data.payroll[0].paid).toBe(0);
  });
});

describe('owed totals', () => {
  it('adds up every unpaid sale per currency, beyond the 20 listed', async () => {
    const c = await setupOwner();
    const sale = (n, currency, price) => call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-' + n, date: '2026-12-01', title: 'T', currency, ...(currency === 'GEL' ? {} : { rate: '2.7' }), price, cost: '0' } });
    for (let i = 0; i < 22; i++) await sale(i, 'GEL', '10');
    const usd = (await sale('usd', 'USD', '1000')).data.sale;
    const p = await call(`/api/fin/sales/${usd.id}/payments`, { method: 'POST', cookie: c, body: { date: '2026-12-02', amount: '400', currency: 'USD', rate: '2.7', account_id: 'acc-1220' } });
    expect(p.status).toBe(200);
    const t = (await call('/api/fin/reports/todo', { cookie: c })).data;
    expect(t.owed).toHaveLength(20);
    expect(t.owed_totals).toEqual([{ currency: 'GEL', balance_minor: 22000, n: 22 }, { currency: 'USD', balance_minor: 60000, n: 1 }]);
  });
});

describe('statements', () => {
  it('P&L for the period, balance sheet balances', async () => {
    const c = await setupOwner();
    await post(c, '2026-11-05', 'capital', [{ account_id: 'acc-1210', side: 'debit', amount: 5000, currency: 'GEL' }, { account_id: 'acc-5110', side: 'credit', amount: 5000, currency: 'GEL' }]);
    await post(c, '2026-11-10', 'old sale', [{ account_id: 'acc-1210', side: 'debit', amount: 300, currency: 'GEL' }, { account_id: 'acc-6110', side: 'credit', amount: 300, currency: 'GEL' }]);
    await post(c, '2026-12-02', 'sale', [{ account_id: 'acc-1210', side: 'debit', amount: 1000, currency: 'GEL' }, { account_id: 'acc-6110', side: 'credit', amount: 1000, currency: 'GEL' }]);
    await post(c, '2026-12-03', 'rent', [{ account_id: 'acc-7310', side: 'debit', amount: 400, currency: 'GEL' }, { account_id: 'acc-3110', side: 'credit', amount: 400, currency: 'GEL' }]);
    const r = await call('/api/fin/reports/statements?from=2026-12-01&to=2026-12-31', { cookie: c });
    expect(r.status).toBe(200);
    expect(r.data.pl).toMatchObject({ income_total: 100000, expense_total: 40000, profit: 60000 });
    const b = r.data.bs;
    expect(b.assets_total).toBe(630000);
    expect(b.retained).toBe(90000);
    expect(b.assets_total).toBe(b.liabilities_total + b.equity_total);
  });
});

describe('vat report', () => {
  it('output minus input VAT within the period only', async () => {
    const c = await setupOwner();
    await post(c, '2026-12-02', 'sale vat', [{ account_id: 'acc-1210', side: 'debit', amount: 118, currency: 'GEL' }, { account_id: 'acc-6110', side: 'credit', amount: 100, currency: 'GEL' }, { account_id: 'acc-3410', side: 'credit', amount: 18, currency: 'GEL' }]);
    await post(c, '2026-12-03', 'buy vat', [{ account_id: 'acc-7310', side: 'debit', amount: 50, currency: 'GEL' }, { account_id: 'acc-1810', side: 'debit', amount: 9, currency: 'GEL' }, { account_id: 'acc-1210', side: 'credit', amount: 59, currency: 'GEL' }]);
    await post(c, '2026-11-03', 'old', [{ account_id: 'acc-1210', side: 'debit', amount: 118, currency: 'GEL' }, { account_id: 'acc-6110', side: 'credit', amount: 100, currency: 'GEL' }, { account_id: 'acc-3410', side: 'credit', amount: 18, currency: 'GEL' }]);
    const r = await call('/api/fin/reports/vat?from=2026-12-01&to=2026-12-31', { cookie: c });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ output_vat: 1800, input_vat: 900, payable: 900 });
    expect((await call('/api/fin/reports/vat?from=2026-12-31&to=2026-12-01', { cookie: c })).status).toBe(400);
  });
});

describe('sales csv', () => {
  it('exports sales for the period, owner only', async () => {
    const c = await setupOwner();
    await call('/api/fin/sales', { method: 'POST', cookie: c, body: { number: 'S-1', date: '2026-12-01', title: 'Trailer', currency: 'USD', rate: '2.7', price: '3000', cost: '0' } });
    const r = await call('/api/fin/export/sales.csv?from=2026-01-01&to=2026-12-31', { cookie: c });
    expect(r.status).toBe(200);
    const rows = (await r.res.text()).trim().split('\r\n');
    expect(rows[0]).toContain('ნომერი,თარიღი,კლიენტი,საიდენტიფიკაციო კოდი');
    expect(rows[1]).toMatch(/^S-1,2026-12-01,,,Trailer,,(შეთავაზება|დაჯავშნილი),USD,3000\.00,0\.00,3000\.00,/);
    expect((await call('/api/fin/export/sales.csv?from=2026-12-31&to=2026-01-01', { cookie: c })).status).toBe(400);
  });
});
