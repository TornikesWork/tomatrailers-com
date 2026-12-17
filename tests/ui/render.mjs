// Renders pages of public/finance/app.js with a stand-in for the browser and made-up server answers.
// Run: node --test tests/ui/render.mjs   (not part of vitest: its runtime has no node:vm). It checks the HTML text, not the look.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../../public/finance/app.js', import.meta.url), 'utf8');

// An element that accepts everything, except that what is written to it can be read back.
function stub(own = {}) {
  return new Proxy(function () {}, {
    get: (_, k) => (k in own ? own[k] : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : stub()),
    set: (_, k, v) => { own[k] = v; return true; },
    apply: () => stub(),
  });
}

async function render(hash, answers, out = {}) {
  const app = stub({ innerHTML: '', querySelectorAll: () => [] });
  const missing = [];
  const fetch = async (url) => {
    const path = url.replace('/api/fin', '');
    const key = Object.keys(answers).find((k) => path === k || path.startsWith(k + '?'));
    if (!key && path !== '/me') missing.push(path);
    const body = path === '/me' ? { user: { role: 'owner', email: 'o@example.test' } } : answers[key] || {};
    return { ok: true, status: 200, type: 'basic', headers: { get: () => 'application/json' }, json: async () => structuredClone(body) };
  };
  const ctx = vm.createContext({
    document: stub({ querySelector: (s) => (s === '#app' ? app : stub()), querySelectorAll: () => [], addEventListener() {} }),
    window: { addEventListener() {} }, navigator: {}, location: { hash }, history: { replaceState() {} },
    MutationObserver: class { observe() {} }, scrollTo() {}, scrollY: 0, fetch, URL, URLSearchParams, FormData, setTimeout, clearTimeout, setInterval() {}, clearInterval() {}, console,
  });
  vm.runInContext(code, ctx);
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(missing, [], 'pages asked for something this test does not answer');
  assert.ok(!app.innerHTML.includes('class="err">Cannot') && !/undefined|NaN|\[object/.test(app.innerHTML), app.innerHTML.slice(0, 300));
  Object.assign(out, { bookingText: ctx.bookingText, offerText: ctx.offerText, freeHtml: ctx.freeHtml, sameParty: ctx.sameParty });
  return app.innerHTML;
}
const ACC = { '/accounts': { accounts: [{ id: 'acc-1110', code: '1110', name: 'სალარო', type: 'asset', active: 1 }] } };
const party = (id, name, active = 1) => ({ id, name, kind: 'customer', active });
const options = (html, name) => [...html.match(new RegExp(`<select name="${name}"[^>]*>(.*?)</select>`, 's'))[1].matchAll(/<option value="([^"]*)" ?(selected)?[^>]*>([^<]*)/g)].map((m) => [m[1], m[3], !!m[2]]);
const sale = (over = {}, calc = {}) => ({
  sale: { id: 's1', number: 'S-1', title: 'Teardrop', date: '2026-12-01', status: 'reserved', currency: 'GEL', rate_micro: 1e6, price_minor: 100000, cost_gel: 0, note: '', serial: null, customer_id: null, customer_name: null, product_id: null, revenue_entry_id: null, ...over },
  payments: [], calc: { price_gel: 100000, net_gel: 100000, vat_gel: 0, paid_gel: 0, paid_minor: 0, balance_minor: 100000, profit_gel: 100000, ...calc },
});
const booking = (over = {}, calc = {}) => ({
  booking: { id: 'b1', unit_id: 'u1', unit_name: 'T1', start_date: '2026-12-01', end_date: '2026-12-03', status: 'booked', customer_id: null, party_name: null, customer_name: 'ნინო', phone: '', note: '', price_minor: 20000, deposit_minor: 0, ...over },
  payments: [], calc: { days: 2, rent_paid: 0, rent_due: 20000, deposit_held: 0, ...calc },
});
const UNITS = { '/rental-units': { units: [{ id: 'u1', name: 'T1', daily_rate_minor: 10000, deposit_minor: 0, active: 1 }] } };
const saleWorld = (d, parties = []) => ({ ...ACC, '/parties': { parties }, '/products': { products: [] }, '/sales/s1': d });

test('cancelled sale and booking show no debt', async () => {
  assert.match(await render('#/sale/s1', saleWorld(sale())), /class="small neg">დარჩა/);
  assert.doesNotMatch(await render('#/sale/s1', saleWorld(sale({ status: 'cancelled' }, { balance_minor: 0 }))), /დარჩა/);
  const world = (d) => ({ ...ACC, ...UNITS, '/parties': { parties: [] }, '/bookings/b1': d });
  assert.match(await render('#/booking/b1', world(booking())), /class="small neg">დარჩა/);
  assert.doesNotMatch(await render('#/booking/b1', world(booking({ status: 'cancelled' }, { rent_due: 0 }))), /დარჩა/);
});

test('a customer who is no longer in the customer list stays on the sale, booking and purchase', async () => {
  const list = [party('a', 'აქტიური'), party('z', 'გათიშული', 0)];
  const want = [['', '—', false], ['x', 'ძველი', true], ['a', 'აქტიური', false]];
  assert.deepEqual(options(await render('#/sale/s1', saleWorld(sale({ customer_id: 'x', customer_name: 'ძველი' }), list)), 'customer_id'), want);
  assert.deepEqual(options(await render('#/booking/b1', { ...ACC, ...UNITS, '/parties': { parties: list }, '/bookings/b1': booking({ customer_id: 'x', party_name: 'ძველი' }) }), 'customer_id'), want);
  const purchase = { purchase: { id: 'p1', number: 'PO-1', date: '2026-12-01', currency: 'USD', rate_micro: 2.7e6, status: 'ordered', alloc: 'value', note: '', supplier_id: 'x', supplier_name: 'ძველი' }, costs: [], vat_from: '',
    calc: { alloc_used: 'value', goods_minor: 0, goods_gel: 0, paid_gel: 0, paid_minor: 0, extra_gel: 0, by_kind: { freight: 0, customs: 0, vat: 0, other: 0 }, vat_recoverable_gel: 0, landed_gel: 0, supplier_balance_minor: 0, items: [] } };
  assert.deepEqual(options(await render('#/purchase/p1', { ...ACC, '/parties': { parties: list }, '/purchases/p1': purchase }), 'supplier_id'), want);
  // Switched off but chosen here: still shown as chosen, once.
  assert.deepEqual(options(await render('#/sale/s1', saleWorld(sale({ customer_id: 'z', customer_name: 'გათიშული' }), list)), 'customer_id'), [['', '—', false], ['a', 'აქტიური', false], ['z', 'გათიშული', true]]);
});

test('an offer prints as an offer, not as a demand for payment', async () => {
  const world = (status) => ({ '/settings': { settings: { company_iban: 'GE00TB0000000000000000' } }, '/parties': { parties: [party('x', 'ნინო')] }, '/sales/s1': sale({ status, customer_id: 'x' }) });
  const offer = await render('#/print/sale/s1', world('quote')), invoice = await render('#/print/sale/s1', world('reserved'));
  assert.match(offer, /<h1[^>]*>ფასის შეთავაზება<\/h1>/);
  assert.doesNotMatch(offer, /ინვოისი|IBAN|მოთხოვნა/);
  assert.match(invoice, /<h1[^>]*>ინვოისი<\/h1>/);
  assert.match(invoice, /IBAN/);
  assert.match(invoice, /თარიღი: 2026-12-01/); // the day of the sale, the same on every print
  assert.match(await render('#/sale/s1', saleWorld(sale({ status: 'quote' }))), /🖨 შეთავაზება/);
});

test('reports page shows rent by unit, and nothing about rent when there is none', async () => {
  const side = { income: [], expense: [], income_total: 0, expense_total: 0, profit: 0 };
  const world = (units) => ({ '/reports/statements': { pl: side, prev: { ...side, from: '2025-01-01', to: '2025-12-31' }, bs: { assets: [], liabilities: [], equity: [], retained: 0, assets_total: 0, liabilities_total: 0, equity_total: 0 } },
    '/reports/vat': { output_vat: 0, input_vat: 0, payable: 0 }, '/reports/models': { models: [] }, '/reports/units': { units } });
  assert.match(await render('#/reports', world([{ id: 'u', name: 'T1', bookings: 2, days: 4, income_gel: 40000 }])), /<td>T1<\/td><td class="num">2<\/td><td class="num">4<\/td><td class="num">400,00<\/td>/);
  assert.doesNotMatch(await render('#/reports', world([])), /ქირა ერთეულების/);
});

test('the 30-day page warns only when the money may not be enough, and keeps currencies apart', async () => {
  const world = (worst) => ({ '/reports/forecast': { today: '2026-12-17', until: '2027-01-16', now: 100000, worst, best: 250000, in_total: { GEL: 200000 }, out_total: { USD: 5000, GEL: 50000 },
    ins: [{ kind: 'sale', text: 'S-1 <b>', amount: 200000, currency: 'GEL', when: null, href: '#/sale/s1' }], outs: [{ kind: 'recurring', text: 'ქირა', amount: 50000, currency: 'GEL', when: '2026-12-10', href: '#/recurring' }] } });
  const ok = await render('#/forecast', world(50000)), low = await render('#/forecast', world(-30000));
  assert.doesNotMatch(ok, /არ გეყოთ/);
  assert.match(low, /არ გეყოთ[\s\S]*300,00 ₾/);
  assert.match(ok, /500,00 ₾ · 50,00 USD/);
  assert.match(ok, /S-1 &lt;b&gt;/);
});

test('"repeat" is offered for an expense or a transfer, not for money from a customer or a reversed entry', async () => {
  const line = (account_id, code, side) => ({ account_id, code, account_name: code, currency: 'GEL', amount_minor: 4550, rate_micro: 1e6, debit_gel: side === 'd' ? 4550 : 0, credit_gel: side === 'c' ? 4550 : 0 });
  const entry = (lines, over = {}) => ({ id: 'e', date: '2026-12-01', memo: 'ჭანჭიკი', status: 'posted', reverses_id: null, lines, ...over });
  const code = readFileSync(new URL('../../public/finance/app.js', import.meta.url), 'utf8');
  const fn = vm.runInNewContext(code.match(/const dec = .*/)[0] + '\n' + code.match(/function repeatHref[\s\S]*?\n}/)[0] + '\nrepeatHref', { URLSearchParams });
  const exp = [line('acc-7110', '7110', 'd'), line('acc-1210', '1210', 'c')];
  assert.match(fn(entry(exp)), /^#\/quick\/expense\?amount=45\.50&currency=GEL&debit=acc-7110&credit=acc-1210/);
  assert.match(fn(entry([line('acc-1110', '1110', 'd'), line('acc-1210', '1210', 'c')])), /quick\/transfer/);
  assert.equal(fn(entry([line('acc-1210', '1210', 'd'), line('acc-6110', '6110', 'c')])), '');
  assert.equal(fn(entry(exp, { status: 'reversed' })), '');
});

test('booking: next step and text for the customer; order again copies the parts', async () => {
  const world = (d) => ({ ...ACC, ...UNITS, '/parties': { parties: [] }, '/bookings/b1': d });
  assert.match(await render('#/booking/b1', world(booking())), /id="step">🚐 კლიენტმა გაიტანა/);
  assert.match(await render('#/booking/b1', world(booking({ status: 'active' }))), /id="step">✓ დაბრუნდა/);
  assert.doesNotMatch(await render('#/booking/b1', world(booking({ status: 'cancelled' }, { rent_due: 0 }))), /id="step"|id="msg"/);
  const item = { name: 'ღერძი', sku: 'AX', qty: 2, unit_price_minor: 5000, unit_weight_g: 1000 };
  const html = await render('#/purchase/new?from=p1', { ...ACC, '/next-number': { number: 'PO-2' }, '/parties': { parties: [party('x', 'Factory')] },
    '/purchases/p1': { purchase: { id: 'p1', number: 'PO-1', supplier_id: 'x', supplier_name: 'Factory', currency: 'CNY', alloc: 'weight', status: 'received', note: 'ძველი' }, costs: [], calc: { items: [item] } } });
  assert.match(html, /value="ღერძი"/); assert.match(html, /name="number" required value="PO-2"/); assert.match(html, /<option selected>CNY/);
  assert.match(html, /value="x" selected/); assert.match(html, /value="ordered" selected/); assert.doesNotMatch(html, /ძველი|id="cf"/);
});

test('texts for the customer', async () => {
  const ctx = {}; await render('#/more', { '/settings': { settings: {} }, '/telegram/status': {}, '/intake': {} }, ctx);
  const st = { company_name: 'Toma', company_iban: 'GE00TB0000000000000000', company_phone: '555' };
  const b = ctx.bookingText(booking({ deposit_minor: 5000 }), st);
  assert.match(b, /T1\nაღება: 2026-12-01\nდაბრუნება: 2026-12-03 \(2 დღე\)/); assert.match(b, /200,00 ₾/); assert.match(b, /IBAN GE00TB/); assert.match(b, /გირაო: 50,00/);
  const offer = ctx.offerText(sale({ status: 'quote' }), st);
  assert.match(offer, /ფასის შეთავაზება: Teardrop\nფასი: 1\s000,00 ₾/); assert.doesNotMatch(offer, /IBAN|დარჩენილი/);
  assert.match(await render('#/sale/s1', saleWorld(sale({ status: 'quote' }))), /id="msg"/);
  assert.doesNotMatch(await render('#/sale/s1', saleWorld(sale())), /id="msg"/); // it has the reminder text instead
});

test('reminders', async () => {
  const r = { id: 'r1', title: 'დაზღვევა', due_date: '2020-01-01', repeat_months: 12 };
  const html = await render('#/reminders', { '/reminders': { reminders: [r], done: [{ ...r, id: 'r9' }] } });
  assert.match(html, /class="neg">2020-01-01/); assert.match(html, /data-stop="r1"/); assert.match(html, /data-reopen="r9"/);
});

test('a customer or supplier can be added from inside the form', async () => {
  assert.match(await render('#/sale/s1', saleWorld(sale())), /data-addparty="customer"/);
  assert.match(await render('#/booking/b1', { ...ACC, ...UNITS, '/parties': { parties: [] }, '/bookings/b1': booking() }), /data-addparty="customer"/);
  assert.match(await render('#/purchase/new', { ...ACC, '/parties': { parties: [] }, '/next-number': { number: 'PO-1' } }), /data-addparty="supplier"/);
});

test('rentals: free units on chosen days are offered, the taken ones are named', async () => {
  const out = {};
  const html = await render('#/rentals/2026-12', { ...UNITS, '/bookings': { days_in_month: 31, units: UNITS['/rental-units'].units, bookings: [], occupancy: { percent: 0, booked_days: 0, capacity_days: 31, by_unit: { u1: 0 } } } }, out);
  assert.match(html, /id="ff"/);
  const unit = (id, name, free) => ({ id, name, free, price_gel: 30000, deposit_minor: 5000 });
  const r = { start: '2026-12-20', end: '2026-12-23', days: 3 };
  const some = out.freeHtml({ ...r, units: [unit('u1', 'T1', true), unit('u2', '<T2>', false)] });
  assert.match(some, /href="#\/booking\/new\?unit=u1&amp;start=2026-12-20&amp;end=2026-12-23"/);
  assert.match(some, /დაკავებულია: &lt;T2&gt;/);
  assert.match(out.freeHtml({ ...r, units: [unit('u2', 'T2', false)] }), /ყველა დაკავებულია/);
});

test('a payment can be undone on the page of the sale or the booking', async () => {
  const pay = { entry_id: 'e1', date: '2026-12-02', code: '1110', account_name: 'სალარო', amount_minor: 5000, currency: 'GEL', note: '', kind: 'rent' };
  assert.match(await render('#/sale/s1', saleWorld({ ...sale(), payments: [pay] })), /data-undo="e1"/);
  assert.match(await render('#/booking/b1', { ...ACC, ...UNITS, '/parties': { parties: [] }, '/bookings/b1': { ...booking(), payments: [pay] } }), /data-undo="e1"/);
  // Undoing a deposit return here would leave a held deposit on a cancelled booking, where nobody sees it.
  assert.doesNotMatch(await render('#/booking/b1', { ...ACC, ...UNITS, '/parties': { parties: [] }, '/bookings/b1': { ...booking({ status: 'cancelled' }, { rent_due: 0 }), payments: [pay] } }), /data-undo/);
});

test('an open work order can be corrected, a finished one only in name, model, VIN and note', async () => {
  const world = (status) => ({ '/materials': { items: [], groups: [], stock_value_gel: 0 }, '/products': { products: [{ id: 'm1', name: 'M750', active: 1 }] },
    '/work-orders/w1': { work_order: { id: 'w1', number: 'WO-1', title: 'A', serial: 'VIN9', status, start_date: '2026-12-01', labor_hours: 0, labor_rate_minor: 0, note: '', product_id: 'm1', product_name: 'M750' }, materials: [], material_gel: 0, labor_gel: 0, full_cost_gel: 0, same: [{ id: 'w2', number: 'WO-0' }] } });
  const html = await render('#/wo/w1', world('open'));
  assert.match(html, /name="serial" value="VIN9"/); assert.match(html, /value="m1" selected/); assert.match(html, /name="title"[^>]*value="A"/);
  assert.match(html, /href="#\/wo\/w2">WO-0</);
  const done = await render('#/wo/w1', world('done'));
  assert.match(done, /id="reop"/); assert.doesNotMatch(html, /id="reop"/);
  assert.match(done, /name="serial" value="VIN9"/); assert.match(done, /name="note"/);
  assert.doesNotMatch(done, /name="(number|start_date|labor_hours|qty)"/);
  assert.doesNotMatch(await render('#/wo/w1', world('cancelled')), /name="serial"/);
});

test('a customer who is already in the list is recognised by tax code or name', async () => {
  const ctx = {}; await render('#/more', { '/settings': { settings: {} }, '/telegram/status': {}, '/intake': {} }, ctx);
  const list = [{ id: 'a', name: 'Factory  Ltd', tax_id: '123' }, { id: 'b', name: 'ნინო', tax_id: null }];
  assert.equal(ctx.sameParty(list, { name: 'factory ltd ', tax_id: '' }).id, 'a');
  assert.equal(ctx.sameParty(list, { name: 'Other', tax_id: ' 123 ' }).id, 'a');
  assert.equal(ctx.sameParty(list, { name: 'გიორგი', tax_id: '' }), undefined);
  assert.equal(ctx.sameParty(list, { id: 'b', name: 'ნინო', tax_id: '' }), undefined);
});

test('a handover sheet prints for a sale and for a booking, without prices of the sale', async () => {
  const base = { '/settings': { settings: {} }, '/parties': { parties: [party('x', 'ნინო')] } };
  const s = await render('#/print/sale-act/s1', { ...base, '/sales/s1': sale({ customer_id: 'x', serial: 'VIN9' }) });
  assert.match(s, /მიღება-ჩაბარების ფურცელი/); assert.match(s, /VIN9/); assert.match(s, /ნინო/); assert.doesNotMatch(s, /1\s000,00|IBAN/);
  assert.match(s, /href="#\/sale\/s1"/);
  const b = await render('#/print/booking-act/b1', { ...base, '/bookings/b1': booking({ deposit_minor: 5000 }) });
  assert.match(b, /გატანისას/); assert.match(b, /დაბრუნებისას/); assert.match(b, /50,00 ₾/); assert.match(b, /href="#\/booking\/b1"/);
  assert.match(await render('#/sale/s1', saleWorld(sale())), /print\/sale-act\/s1/);
  assert.doesNotMatch(await render('#/sale/s1', saleWorld(sale({ status: 'quote' }))), /sale-act/);
});
