'use strict';
/* Toma Finance — Georgian UI, hash routing, no build step. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (m) => { const n = Math.abs(m || 0); const s = Math.floor(n / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + ',' + String(n % 100).padStart(2, '0'); return (m < 0 ? '−' : '') + s; };
// Tbilisi is UTC+4 all year; plain UTC would give yesterday between 00:00 and 04:00.
const today = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const dt = (ms) => new Date(ms).toLocaleString('ka-GE', { dateStyle: 'short', timeStyle: 'short' });
const S = { me: null, accounts: null };
const ROLE = { owner: 'მფლობელი', accountant: 'ბუღალტერი', staff: 'თანამშრომელი' };
const TYPE = { asset: 'აქტივი', liability: 'ვალდებულება', equity: 'კაპიტალი', income: 'შემოსავალი', expense: 'ხარჯი' };
const STATUS = { new: 'ახალი', extracted: 'ამოკითხული', failed: 'შეცდომა', confirmed: 'დადასტურებული', rejected: 'უარყოფილი', skipped: 'AI-ს გარეშე' };
const CUR = ['GEL', 'USD', 'EUR', 'CNY'];
const isOA = () => S.me && (S.me.role === 'owner' || S.me.role === 'accountant');
const liveCheck = () => { const my = route.seq; return () => my === route.seq; };
const badge = (s) => `<span class="badge b-${esc(s)}">${esc(STATUS[s] || s)}</span>`;

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); }

// In-page replacement for the browser's alert/confirm/prompt, whose buttons are in English on many phones.
// ask(text) → true/null; with `input` → the typed value/null; `only` → a message with one button.
function ask(text, { input, ok = 'დიახ', danger = false, only = false } = {}) {
  return new Promise((done) => {
    const d = document.createElement('dialog');
    d.className = 'card ask';
    d.innerHTML = `<form><label ${input ? 'for="askv"' : ''}>${esc(text)}</label>
      ${input ? `<input id="askv" name="v" type="${input.type || 'text'}" ${input.mode ? `inputmode="${input.mode}"` : ''} value="${esc(input.value || '')}" ${input.required ? 'required' : ''}>` : ''}
      <div class="row">${only ? '' : '<button type="button" class="btn ghost" data-no>არა</button>'}<button class="btn ${danger ? 'danger' : 'acc'}">${only ? 'გასაგებია' : ok}</button></div></form>`;
    document.body.append(d);
    let out = null;
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); out = input ? d.querySelector('#askv').value : true; d.close(); };
    if (!only) d.querySelector('[data-no]').onclick = () => d.close();
    d.onclose = () => { d.remove(); done(out); };
    d.showModal();
    (d.querySelector('#askv') || d.querySelector('form .btn:last-child')).focus();
  });
}
const say = (text) => ask(text, { only: true });
// A ready text the owner can change and copy into WhatsApp, Viber or SMS. The app itself sends nothing.
function copyText(title, text, note = '') {
  const d = document.createElement('dialog');
  d.className = 'card ask';
  d.innerHTML = `<form method="dialog"><label for="cpt">${esc(title)}</label><textarea id="cpt" rows="9">${esc(text)}</textarea>
    <p class="small muted">${note ? esc(note) + ' ' : ''}აპი თვითონ არაფერს აგზავნის: დააკოპირეთ და ჩასვით შეტყობინებაში.</p>
    <div class="row"><button class="btn ghost">დახურვა</button><button type="button" class="btn acc">📋 კოპირება</button></div></form>`;
  document.body.append(d);
  d.onclose = () => d.remove();
  d.querySelector('.acc').onclick = async () => {
    const t = d.querySelector('textarea');
    try { await navigator.clipboard.writeText(t.value); d.close(); toast('დაკოპირდა'); } catch { t.select(); d.querySelector('p').textContent = 'ტექსტი მონიშნულია: დააჭირეთ და აირჩიეთ კოპირება.'; }
  };
  d.showModal();
}

// The server's few technical messages, in Georgian.
const ERR_KA = { 'Not found': 'ვერ მოიძებნა.', 'Invalid request': 'მოთხოვნა არასწორია. განაახლეთ გვერდი და სცადეთ თავიდან.', Forbidden: 'ამის უფლება არ გაქვთ.', Unauthorized: 'შესვლის ვადა გავიდა. განაახლეთ გვერდი და თავიდან შედით.', 'Server error': 'სერვერის შეცდომა. სცადეთ თავიდან.', 'Method not allowed': 'ეს მოქმედება მიუწვდომელია.' };
// Phones show table.cards as one card per row: every cell gets its column title as a label.
// An empty list says what the page is for and gives the first step.
const empty = (title, hint, href, label) => `<div class="card empty"><b>${title}</b><p class="small muted">${hint}</p>${href ? `<a class="btn ghost small" href="${href}">${label}</a>` : ''}</div>`;
function labelCells() {
  $$('table.cards', app).forEach((t) => {
    const heads = [...t.rows[0].cells].map((h) => h.textContent.trim());
    [...t.rows].slice(1).forEach((r) => [...r.cells].forEach((c, i) => {
      if (i && c.colSpan === 1 && heads[i]) c.dataset.l = heads[i];
      if (/^\d{4}-\d{2}-\d{2}$/.test(c.textContent.trim())) c.classList.add('nw');
    }));
  });
}
// Ties every label to the field right after it, so tapping the label and screen readers work.
let fieldNo = 0;
function tieLabels() {
  $$('label:not([for])', app).forEach((l) => {
    const el = l.nextElementSibling;
    if (l.querySelector('input,select,textarea') || !el || !el.matches('input,select,textarea')) return;
    if (!el.id) el.id = 'fld-' + (++fieldNo);
    l.htmlFor = el.id;
  });
}
new MutationObserver(tieLabels).observe(app, { childList: true, subtree: true });
new MutationObserver(labelCells).observe(app, { childList: true, subtree: true });
window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || 'შეცდომა'));

// A second tap on the same button while the first request is still running must not record the money twice.
const inflight = new Map();
function api(path, opt = {}) {
  if (!opt.method || opt.method === 'GET' || opt.raw !== undefined) return request(path, opt);
  const key = `${opt.method} ${path} ${JSON.stringify(opt.body)}`;
  if (!inflight.has(key)) inflight.set(key, request(path, opt).finally(() => inflight.delete(key)));
  return inflight.get(key);
}
async function request(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const opt = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (raw !== undefined) opt.body = raw;
  else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['content-type'] = 'application/json'; }
  opt.redirect = 'manual'; // a redirect means a sign-in page, never data
  let r;
  try { r = await fetch('/api/fin' + path, opt); }
  catch { const e = new Error('საიტს ვერ ვუკავშირდები. შეამოწმეთ ინტერნეტი ან განაახლეთ გვერდი.'); e.status = 0; throw e; }
  if (r.type === 'opaqueredirect' || r.status === 0) {
    const e = new Error('შესვლის ვადა გავიდა. განაახლეთ გვერდი და თავიდან შედით.'); e.status = 0; throw e;
  }
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
  if (!r.ok) { const e = new Error((data && (ERR_KA[data.error] || data.error)) || 'შეცდომა ' + r.status); e.status = r.status; e.data = data; throw e; }
  return data;
}

async function accounts(force) {
  if (!S.accounts || force) S.accounts = (await api('/accounts')).accounts;
  return S.accounts;
}

/* ---------- unsaved changes ---------- */
// The main form of a page, as it was when drawn. Recording a payment redraws the page and a link leaves it: ask before typed text is lost.
let watched = null;
const formState = (f) => JSON.stringify($$('input,select,textarea', f).map((el) => (el.type === 'checkbox' ? el.checked : el.value)));
const watch = (form) => { watched = { form, was: formState(form) }; };
const unsaved = () => !!watched && watched.form.isConnected && formState(watched.form) !== watched.was;
async function mayLeave() {
  if (!unsaved()) return true;
  if (!(await ask('ამ გვერდზე ცვლილებები შენახული არ არის და დაიკარგება. გავაგრძელო?', { ok: 'გაგრძელება შენახვის გარეშე', danger: true }))) return false;
  return true;
}
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#/"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || !unsaved()) return;
  e.preventDefault(); e.stopPropagation();
  const to = a.getAttribute('href');
  mayLeave().then((ok) => { if (ok) { watched = null; byLink = true; location.hash = to; setTimeout(() => { byLink = false; }, 100); } });
}, true);
window.addEventListener('beforeunload', (e) => { if (unsaved()) e.preventDefault(); });

// Ready texts for the customer, shown in copyText.
const left = (minor, cur) => (minor > 0 ? `დარჩენილი გადასახდელი: ${money(minor)} ${cur}` : 'სრულად გადახდილია');
const payTo = (st, why) => (st.company_iban ? [`გადახდა: ${st.company_bank ? st.company_bank + ', ' : ''}IBAN ${st.company_iban}`, `დანიშნულება: ${why}`] : []);
function bookingText({ booking: k, calc: c }, st) {
  return ['გამარჯობა!', `თქვენი ჯავშანი: ${k.unit_name}`, `აღება: ${k.start_date}`, `დაბრუნება: ${k.end_date} (${c.days} დღე)`, `ქირა: ${money(k.price_minor)} ₾`, left(c.rent_due, '₾'),
    ...(k.deposit_minor ? [`გირაო: ${money(k.deposit_minor)} ₾ (გიბრუნდებათ)`] : []), ...(c.rent_due > 0 ? payTo(st, 'ქირა ' + k.start_date) : []), st.company_name || 'Toma Trailers LLC', ...(st.company_phone ? [st.company_phone] : [])].join('\n');
}
function offerText({ sale: s }, st) {
  return ['გამარჯობა!', `ფასის შეთავაზება: ${s.title}`, `ფასი: ${money(s.price_minor)} ${s.currency === 'GEL' ? '₾' : s.currency}`, st.company_name || 'Toma Trailers LLC', ...(st.company_phone ? [st.company_phone] : [])].join('\n');
}
const textFor = (make) => api('/settings').then((r) => copyText('ტექსტი კლიენტს', make(r.settings))).catch((e) => toast(e.message));

/* ---------- nav & router ---------- */
function nav(route) {
  const items = isOA() ? [['home', 'მთავარი'], ['inbox', 'შემოსულები'], ['sales', 'გაყიდვები'], ['production', 'წარმოება'], ['rentals', 'ქირა'], ['purchases', 'შესყიდვები'], ['entries', 'ჩანაწერები'], ['more', 'მეტი'], ['search', '🔍']] : [['inbox', 'შემოსულები'], ['more', 'მეტი']];
  $('#nav').innerHTML = S.me
    ? items.map(([k, t]) => `<a href="#/${k}" class="${route === k ? 'on' : ''}" ${route === k ? 'aria-current="page"' : ''} ${k === 'search' ? 'aria-label="ძიება"' : ''}>${t}</a>`).join('') + `<button id="logout" title="${esc(S.me.email)}">გასვლა</button>`
    : '';
  const on = $('#nav a.on');
  if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'center', block: 'nearest' });
  const lo = $('#logout');
  if (lo) lo.onclick = async () => { await api('/logout', { method: 'POST' }).catch(() => {}); S.me = null; S.accounts = null; location.hash = '#/login'; };
}

// A new page opens at its top; going back returns to where the list was left.
const scrollPos = new Map();
let byLink = false;
document.addEventListener('click', (e) => { byLink = !!e.target.closest?.('a[href^="#"]'); setTimeout(() => { byLink = false; }, 100); }, true);
function arrived(hash) {
  scrollTo(0, hash ? 0 : scrollPos.get(location.hash) || 0);
  const h = $('h1', app);
  if (!h) return;
  document.title = `${(h.firstChild?.textContent || h.textContent).trim()} · Toma Finance`;
  // Screen readers announce the new page; a page that focuses its own field keeps it.
  if (!app.contains(document.activeElement)) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}

async function route(ev) {
  const moved = ev?.type === 'hashchange', viaLink = byLink;
  if (moved && unsaved()) { // the browser's back button: return to the page first, then ask
    const to = location.hash;
    history.pushState(null, '', ev.oldURL);
    mayLeave().then((ok) => { if (ok) { watched = null; location.hash = to; } });
    return;
  }
  if (moved) scrollPos.set(new URL(ev.oldURL).hash, scrollY);
  clearInterval(route.poll);
  const seq = (route.seq = (route.seq || 0) + 1);
  const [name, arg, arg2] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  if (!S.me && name !== 'setup') {
    try { S.me = (await api('/me')).user; } catch { S.me = null; }
  }
  if (!S.me) { nav(); return name === 'setup' ? viewSetup() : viewLogin(arg); }
  const r = name || (isOA() ? 'home' : 'inbox');
  const SECTION = { doc: 'inbox', quick: 'home', purchase: 'purchases', sale: 'sales', booking: 'rentals', bookings: 'rentals', accounts: 'more', parties: 'more', users: 'more', products: 'more', payroll: 'more', run: 'more', reports: 'more', print: 'more', recurring: 'more', help: 'more', party: 'more', bank: 'more', wo: 'production', stock: 'production', account: 'more', trend: 'more', forecast: 'home', close: 'more', reminders: 'more' };
  nav(SECTION[r] || r);
  app.onclick = null;
  const views = {
    home: viewHome, quick: () => viewQuick(arg), inbox: viewInbox, doc: () => viewDoc(arg), entries: viewEntries,
    purchases: viewPurchases, purchase: () => viewPurchase(arg), sales: viewSales, sale: () => viewSale(arg), rentals: () => viewRentals(arg), booking: () => viewBooking(arg), bookings: viewBookings, products: viewProducts, parties: viewParties, more: viewMore, accounts: viewAccounts, users: viewUsers, payroll: viewPayroll, run: () => viewRun(arg), reports: viewReports, print: () => viewPrint(arg, arg2), recurring: viewRecurring, help: viewHelp, search: viewSearch, party: () => viewParty(arg), bank: () => viewBank(arg), production: viewProduction, wo: () => viewWorkOrder(arg), stock: viewStock,
    account: () => viewAccount(arg), trend: viewTrend, forecast: viewForecast, reminders: viewReminders, close: viewClose,
  };
  const v = views[r];
  if (!v || (!isOA() && !['inbox', 'doc', 'more', 'help'].includes(r)) || (r === 'users' && S.me.role !== 'owner')) { location.hash = isOA() ? '#/' : '#/inbox'; return; }
  try { await v(); if (moved && seq === route.seq) arrived(viaLink); } catch (e) { if (seq === route.seq) app.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
window.addEventListener('hashchange', route);

/* ---------- auth ---------- */
const WHY = {
  pending: 'მოთხოვნა გაგზავნილია. შესვლა მფლობელის დადასტურების შემდეგ შეგეძლებათ.',
  blocked: 'წვდომა არ გაქვთ.',
  off: 'თქვენი ანგარიში ფინანსებში გათიშულია. მფლობელმა აქ, „მეტი“ → „მომხმარებლები“, უნდა ჩართოს.',
  failed: 'შესვლა ვერ მოხერხდა. სცადეთ თავიდან.',
};
// google: no passwords anywhere in the app. panel: people and their levels are managed there, not here.
const signInWay = () => api('/signin').catch(() => ({}));

async function viewLogin(why) {
  const seq = route.seq;
  const { google, panel } = await signInWay();
  if (seq !== route.seq) return;
  if (google) {
    app.innerHTML = `<div class="auth card"><h1>შესვლა</h1>${WHY[why] ? `<p class="err">${WHY[why]}</p>` : ''}
      <p><a class="btn acc" href="/auth/start">${panel ? 'შესვლა' : 'Google-ით შესვლა'}</a></p></div>`;
    return;
  }
  app.innerHTML = `<div class="auth card"><h1>შესვლა</h1>
    <form id="f"><label>ელფოსტა</label><input name="email" type="email" autocomplete="username" required>
    <label>პაროლი</label><input name="password" type="password" autocomplete="current-password" required>
    <p class="err" id="e"></p><button class="btn acc">შესვლა</button></form>
    <p class="small muted">პირველი გაშვება? <a href="#/setup">მფლობელის ანგარიშის შექმნა</a></p></div>`;
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    try { await api('/login', { method: 'POST', body: f }); S.me = null; location.hash = '#/'; route(); } catch (e) { $('#e').textContent = e.message; }
  };
}

function viewSetup() {
  app.innerHTML = `<div class="auth card"><h1>მფლობელის ანგარიში</h1>
    <p class="small muted">ერთჯერადი. საჭიროა FIN_SETUP_TOKEN, რომელიც Cloudflare-ში დააყენეთ.</p>
    <form id="f"><label>Setup token</label><input name="token" required>
    <label>სახელი</label><input name="name" required>
    <label>ელფოსტა</label><input name="email" type="email" required>
    <label>პაროლი (მინ. 10 სიმბოლო)</label><input name="password" type="password" minlength="10" autocomplete="new-password" required>
    <p class="err" id="e"></p><button class="btn acc">შექმნა</button></form></div>`;
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    try {
      await api('/setup', { method: 'POST', body: f });
      await api('/login', { method: 'POST', body: { email: f.email, password: f.password } });
      location.hash = '#/';
    } catch (e) { $('#e').textContent = e.status === 403 ? 'არასწორი token, ან მფლობელი უკვე შექმნილია.' : e.message; }
  };
}

/* ---------- inbox ---------- */
const EXT_MIME = { heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const mimeOf = (f) => f.type || EXT_MIME[(f.name.split('.').pop() || '').toLowerCase()] || '';

async function uploadFiles(files, noAi) {
  const out = $('#prog');
  for (const f of files) {
    const line = document.createElement('div');
    line.textContent = `⏳ ${f.name}`;
    out.prepend(line);
    try {
      const r = await api('/documents', { method: 'POST', raw: f, headers: { 'content-type': mimeOf(f), 'x-filename': encodeURIComponent(f.name), ...(noAi ? { 'x-no-ai': '1' } : {}) } });
      line.innerHTML = `✅ <a href="#/doc/${esc(r.document.id)}">${esc(f.name)}</a>`;
    } catch (e) {
      line.innerHTML = e.status === 409 && e.data && e.data.id
        ? `↩️ ${esc(f.name)}: ეს დოკუმენტი უკვე ატვირთულია — <a href="#/doc/${esc(e.data.id)}">ნახვა</a>`
        : `❌ ${esc(f.name)}: ${esc(e.message)}`;
    }
  }
  loadList();
}

const docItem = (d) => {
  const x = d.extracted || {};
  const sub = [x.vendor_name, x.total && `${x.total} ${x.currency || ''}`, x.doc_date].filter(Boolean).join(' · ');
  return `<a class="item" data-doc="${esc(d.id)}" href="#/doc/${esc(d.id)}"><div><b>${esc(d.filename)}</b><div class="small muted">${esc(sub || dt(d.created))}${isOA() && d.uploaded_by_name ? ' · ' + esc(d.uploaded_by_name) : ''}</div></div>${badge(d.status)}</a>`;
};
async function loadList() {
  if (!$('#drop')) return; // an upload that ended after the page was left
  await filteredList({ page: 'inbox', path: '/documents', key: 'documents', statuses: { waiting: 'დასამუშავებელი', ...STATUS }, hint: 'ფაილი, მომწოდებელი, თანხა…', card: docItem,
    none: '<p class="muted pad">დოკუმენტები ჯერ არ არის. გადაუღეთ ქვითარს ფოტო და ზემოთ ატვირთეთ.</p>' });
}
// Receipts that AI is still reading are asked for again one by one, so the pages already opened stay in place.
async function refreshReading() {
  const live = liveCheck();
  for (const el of $$('#lrows [data-doc]').filter((x) => $('.b-new', x)).slice(0, 10)) {
    const { document: d } = await api('/documents/' + encodeURIComponent(el.dataset.doc));
    if (!live()) return;
    if (d.status !== 'new' && el.isConnected) el.outerHTML = docItem(d);
  }
}

async function viewInbox() {
  app.innerHTML = `<h1>შემოსულები</h1>
    <label class="drop" id="drop"><strong>ჩეკის ან ინვოისის ატვირთვა</strong><span class="muted small">ფოტო ან PDF · ჩააგდეთ აქ ან დააჭირეთ · მაქს. 20 MB</span>
      <input type="file" id="file" accept="image/*,application/pdf,.heic,.heif" multiple hidden></label>
    <div class="row" style="margin-top:8px"><label class="row small" style="margin:0"><input type="checkbox" id="noai"> AI-ს გარეშე (ხელით შევიყვან)</label></div>
    <div id="prog" class="prog"></div>
    <h2>დოკუმენტები</h2><div class="row lbar" id="lbar"></div>
    <div class="card list" id="lrows" style="padding:0"></div>`;
  const drop = $('#drop'), file = $('#file');
  file.onchange = () => { uploadFiles([...file.files], $('#noai').checked); file.value = ''; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); uploadFiles([...e.dataTransfer.files], $('#noai').checked); };
  route.poll = setInterval(() => refreshReading().catch(() => {}), 8000);
  await loadList();
  await takeShared();
}

// Files shared from another Android app wait in the service worker's cache until the inbox opens.
async function takeShared() {
  if (!('caches' in window)) return;
  const cache = await caches.open('toma-share');
  const keys = await cache.keys();
  if (!keys.length) return;
  const files = [];
  for (const k of keys) {
    const r = await cache.match(k);
    const blob = await r.blob();
    files.push(new File([blob], decodeURIComponent(r.headers.get('x-filename') || 'shared'), { type: blob.type }));
    await cache.delete(k);
  }
  toast(`გაზიარებული ფაილები: ${files.length}`);
  uploadFiles(files, false);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- document ---------- */
function preview(d) {
  const src = `/api/fin/documents/${encodeURIComponent(d.id)}/file`;
  if (/^image\/(jpeg|png|webp)$/.test(d.mime)) return `<img class="preview" src="${src}" alt="">`;
  if (d.mime === 'application/pdf') return `<iframe class="preview" src="${src}" title="PDF"></iframe>`;
  return `<div class="card"><p>ამ ფორმატის (${esc(d.mime)}) ჩვენება ბრაუზერში შეიძლება არ მუშაობდეს.</p><a class="btn ghost" href="${src}" target="_blank" rel="noopener">ფაილის გახსნა / ჩამოტვირთვა</a></div>`;
}

const accOpts = (accs, sel, filter = () => true) =>
  accs.filter((a) => a.active && filter(a)).map((a) => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.code)} ${esc(a.name)}</option>`).join('');

function lineRow(accs, l = {}) {
  return `<div class="ln">
    <select data-k="account_id" aria-label="ანგარიში">${accOpts(accs, l.account_id)}</select>
    <select data-k="side" aria-label="მხარე"><option value="debit" ${l.side !== 'credit' ? 'selected' : ''}>დებეტი</option><option value="credit" ${l.side === 'credit' ? 'selected' : ''}>კრედიტი</option></select>
    <input data-k="amount" inputmode="decimal" placeholder="თანხა" value="${esc(l.amount || '')}" aria-label="თანხა">
    <select data-k="currency" aria-label="ვალუტა">${CUR.map((c) => `<option ${c === (l.currency || 'GEL') ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <input data-k="rate" inputmode="decimal" placeholder="კურსი (NBG)" value="${esc(l.rate || '')}" aria-label="კურსი">
    <button type="button" class="btn danger" data-del title="წაშლა">✕</button></div>`;
}

function readLines() {
  return $$('.lines .ln').map((row) => {
    const o = {};
    $$('[data-k]', row).forEach((el) => { o[el.dataset.k] = el.value.trim(); });
    if (o.currency === 'GEL' || !o.rate) delete o.rate;
    return o;
  });
}

function parseLocal(s) {
  s = String(s || '').replace(/\s/g, '');
  if (!s) return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

function checkLines() {
  const ls = readLines(), el = $('#chk');
  const cur = new Set(ls.map((l) => l.currency));
  $$('.lines .ln').forEach((row) => { const c = $('[data-k=currency]', row).value; $('[data-k=rate]', row).style.visibility = c === 'GEL' ? 'hidden' : 'visible'; });
  if (cur.size > 1) { el.className = 'check muted'; el.textContent = 'სხვადასხვა ვალუტა — ბალანსს სერვერი შეამოწმებს ლარში.'; return; }
  let d = 0, c = 0;
  for (const l of ls) { const v = parseLocal(l.amount) || 0; if (l.side === 'debit') d += v; else c += v; }
  const ok = d === c && d > 0;
  el.className = 'check ' + (ok ? 'okc' : 'badc');
  el.textContent = `დებეტი ${money(d)} · კრედიტი ${money(c)} ${ok ? '✓' : '— არ ემთხვევა'}`;
}

async function viewDoc(id) {
  const live = liveCheck();
  const { document: d } = await api('/documents/' + encodeURIComponent(id));
  if (!live()) return;
  const x = d.extracted || {};
  let right = `<div class="card"><dl class="kv">
    <dt>სტატუსი</dt><dd>${badge(d.status)}</dd><dt>ფაილი</dt><dd>${esc(d.filename)}</dd>
    <dt>ატვირთა</dt><dd>${esc(d.uploaded_by_name || '')}, ${esc(dt(d.created))}</dd>
    ${d.ai_error ? `<dt>AI</dt><dd class="err" style="margin:0">${esc(d.ai_error)} (ცდა ${d.ai_attempts})</dd>` : ''}
    ${d.entry_id && isOA() ? `<dt>ჩანაწერი</dt><dd><a href="#/entries?from=${esc(d.entry_date)}&to=${esc(d.entry_date)}">${esc(d.entry_date)}: ნახვა ჩანაწერებში</a></dd>` : ''}</dl></div>`;
  if (d.extracted) {
    right += `<h2>AI-მ ამოიკითხა <span class="small muted">(სანდოობა ${Math.round((x.confidence || 0) * 100)}%)</span></h2><div class="card"><dl class="kv">
      <dt>მომწოდებელი</dt><dd>${esc(x.vendor_name || '—')}</dd><dt>ს/კ</dt><dd>${esc(x.vendor_tax_id || '—')}</dd>
      <dt>ნომერი</dt><dd>${esc(x.doc_number || '—')}</dd><dt>თარიღი</dt><dd>${esc(x.doc_date || '—')}</dd>
      <dt>ჯამი</dt><dd><b>${esc(x.total || '—')} ${esc(x.currency || '')}</b></dd><dt>დღგ</dt><dd>${esc(x.vat || '—')}</dd></dl>
      ${x.items && x.items.length ? `<div class="scroll"><table><tr><th>პოზიცია</th><th class="num">რაოდ.</th><th class="num">თანხა</th></tr>${x.items.map((i) => `<tr><td>${esc(i.description)}</td><td class="num">${esc(i.quantity || '')}</td><td class="num">${esc(i.amount || '')}</td></tr>`).join('')}</table></div>` : ''}</div>`;
  }
  if (isOA() && d.status === 'rejected') right += '<p><button class="btn ghost" id="res">↩ უარყოფის გაუქმება</button></p>';
  const canConfirm = isOA() && ['new', 'extracted', 'failed', 'skipped'].includes(d.status);
  if (canConfirm) {
    right += `<h2>დადასტურება და ჩაწერა</h2><form class="card" id="cf">
      <div class="row"><div style="flex:1"><label>თარიღი</label><input name="date" type="date" value="${esc(x.doc_date || today())}" required></div>
      <div style="flex:2"><label>აღწერა</label><input name="memo" value="${esc([x.vendor_name, x.doc_number].filter(Boolean).join(' · '))}"></div></div>
      <label>სტრიქონები</label><div class="lines" id="lines"></div>
      <button type="button" class="btn ghost" id="add">+ სტრიქონი</button>
      <p id="chk" class="check"></p><p class="err" id="e"></p>
      <div class="row"><button class="btn acc">დადასტურება</button>
      ${['new', 'failed', 'extracted'].includes(d.status) ? '<button type="button" class="btn ghost" id="rex">ხელახლა ამოკითხვა</button>' : ''}
      <button type="button" class="btn danger" id="rej">უარყოფა</button></div></form>`;
  }
  app.innerHTML = `<p><a href="#/inbox" class="small">← შემოსულები</a></p><h1>${esc(d.filename)}</h1><div class="grid2"><div>${preview(d)}</div><div>${right}</div></div>`;
  if ($('#res')) $('#res').onclick = async () => { try { await api(`/documents/${encodeURIComponent(d.id)}/restore`, { method: 'POST' }); toast('დაბრუნდა'); viewDoc(d.id); } catch (e) { say(e.message); } };
  if (!canConfirm) return;
  const accs = await accounts();
  if (!live()) return;
  const amt = x.total || '', cur = x.currency || 'GEL';
  const box = $('#lines');
  box.innerHTML = lineRow(accs, { account_id: accs.find((a) => a.code === x.suggested_account_code)?.id || accs.find((a) => a.type === 'expense')?.id, side: 'debit', amount: amt, currency: cur })
    + lineRow(accs, { account_id: 'acc-1110', side: 'credit', amount: amt, currency: cur });
  box.oninput = box.onchange = checkLines;
  box.onclick = (e) => { if (e.target.dataset.del !== undefined && $$('.lines .ln').length > 2) { e.target.closest('.ln').remove(); checkLines(); } };
  $('#add').onclick = () => { box.insertAdjacentHTML('beforeend', lineRow(accs, { side: 'credit', currency: cur })); checkLines(); };
  checkLines();
  $('#cf').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    try {
      await api(`/documents/${encodeURIComponent(d.id)}/confirm`, { method: 'POST', body: { date: f.date, memo: f.memo, lines: readLines() } });
      toast('ჩაიწერა ✓'); viewDoc(d.id);
    } catch (e) { $('#e').textContent = e.message; }
  };
  $('#rej').onclick = async () => {
    const reason = await ask('უარყოფის მიზეზი (არასავალდებულო)', { input: {}, ok: 'უარყოფა', danger: true });
    if (reason === null) return;
    try { await api(`/documents/${encodeURIComponent(d.id)}/reject`, { method: 'POST', body: { reason } }); toast('უარყოფილია'); viewDoc(d.id); } catch (e) { $('#e').textContent = e.message; }
  };
  const rex = $('#rex');
  if (rex) rex.onclick = async () => {
    rex.disabled = true; rex.textContent = 'იკითხება…';
    try { await api(`/documents/${encodeURIComponent(d.id)}/extract`, { method: 'POST' }); viewDoc(d.id); } catch (e) { $('#e').textContent = e.message; rex.disabled = false; }
  };
}

/* ---------- entries ---------- */
async function viewEntries() {
  const live = liveCheck();
  const accs = await accounts();
  if (!live()) return;
  const m = today().slice(0, 7), p0 = new URLSearchParams(location.hash.split('?')[1] || '');
  app.innerHTML = `<h1>ჩანაწერები</h1><form class="row" id="flt">
    <input type="date" name="from" aria-label="დან" value="${esc(p0.get('from') || m + '-01')}" style="width:auto"><input type="date" name="to" aria-label="მდე" value="${esc(p0.get('to') || today())}" style="width:auto">
    <select name="account_id" aria-label="ანგარიში" style="flex:1 1 180px;width:auto"><option value="">ყველა ანგარიში</option>${accOpts(accs)}</select>
    <input type="search" name="q" aria-label="ძიება აღწერაში" placeholder="სიტყვა აღწერიდან…" value="${esc(p0.get('q') || '')}" style="flex:1 1 160px;width:auto">
    <button class="btn ghost">ჩვენება</button></form><div id="ents" class="card" style="margin-top:12px"></div>`;
  const PAGE = 100;
  const load = async (offset = 0) => {
    const q = new URLSearchParams(new FormData($('#flt')));
    q.set('limit', PAGE); q.set('offset', offset);
    const { entries } = await api('/entries?' + q);
    if (!live()) return;
    const more = $('#moreE');
    if (more) more.remove();
    const html = entries.length || offset ? entries.map((e) => `<div class="entry ${e.status === 'reversed' ? 'rev' : ''}">
      <div class="row" style="justify-content:space-between"><div><b>${esc(e.date)}</b> · ${esc(e.memo || '—')}${e.reverses_id ? ' <span class="badge">შებრუნება</span>' : ''}${e.status === 'reversed' ? ' <span class="badge">შებრუნებულია</span>' : ''}${e.document_id ? ` <a class="small" href="#/doc/${esc(e.document_id)}">📎 დოკუმენტი</a>` : ''}
        <div class="small muted">${esc(e.created_by_name || '')}</div></div>
        <div class="row">${repeatHref(e) ? `<a class="btn ghost" href="${esc(repeatHref(e))}">↻ გამეორება</a>` : ''}${e.status === 'posted' && !e.reverses_id ? `<button class="btn danger" data-rev="${esc(e.id)}">შებრუნება</button>` : ''}</div></div>
      <table><tr><th>ანგარიში</th><th class="num">დებეტი ₾</th><th class="num">კრედიტი ₾</th></tr>
      ${e.lines.map((l) => `<tr><td>${esc(l.code)} ${esc(l.account_name)}${l.currency !== 'GEL' ? `<div class="small muted">${money(l.amount_minor)} ${esc(l.currency)} @ ${(l.rate_micro / 1e6).toFixed(4)}</div>` : ''}</td>
        <td class="num">${l.debit_gel ? money(l.debit_gel) : ''}</td><td class="num">${l.credit_gel ? money(l.credit_gel) : ''}</td></tr>`).join('')}</table></div>`).join('')
      : q.get('q') || q.get('account_id') ? '<p class="muted">ამ ფილტრით ვერაფერი მოიძებნა. შეცვალეთ თარიღები, ანგარიში ან სიტყვა.</p>'
      : empty('ამ პერიოდში ჩანაწერები არ არის', 'შეცვალეთ თარიღები ზემოთ, ან ჩაწერეთ პირველი ხარჯი.', '#/quick/expense', '− ხარჯის ჩაწერა');
    const next = entries.length === PAGE ? `<p id="moreE"><button class="btn ghost" data-more="${offset + PAGE}">მეტის ჩვენება</button></p>` : '';
    if (offset) $('#ents').insertAdjacentHTML('beforeend', html + next); else $('#ents').innerHTML = html + next;
  };
  $('#flt').onsubmit = (e) => { e.preventDefault(); load(); };
  $('#flt').account_id.onchange = () => load();
  $('#ents').onclick = async (e) => {
    if (e.target.dataset.more) { e.target.disabled = true; return load(Number(e.target.dataset.more)); }
    const id = e.target.dataset.rev;
    if (!id) return;
    const memo = await ask('რატომ აბრუნებთ ამ ჩანაწერს?', { input: {}, ok: 'შებრუნება', danger: true });
    if (memo === null) return;
    try { await api(`/entries/${encodeURIComponent(id)}/reverse`, { method: 'POST', body: { memo } }); toast('შებრუნდა'); load(); } catch (er) { say(er.message); }
  };
  await load();
}

/* ---------- home (dashboard) ---------- */
const MONTHS = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];
const mLabel = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(2, 4);
const isMoney = (a) => a.type === 'asset' && a.code >= '1100' && a.code < '1300';

async function viewHome() {
  const live = liveCheck();
  const [d, td] = await Promise.all([api('/reports/summary?months=6'), api('/reports/todo')]);
  if (!live()) return;
  const cur = d.months[d.months.length - 1];
  const res = cur.income_gel - cur.expense_gel;
  const total = d.money.reduce((s, m) => s + m.balance_gel, 0);
  const max = Math.max(1, ...d.months.flatMap((m) => [m.income_gel, m.expense_gel]));
  const catMax = Math.max(1, ...d.categories.map((c) => c.amount_gel));
  const owed = td.owed_totals || [], owedN = owed.reduce((t, x) => t + x.n, 0);
  // Nothing recorded in six months and no money anywhere: show the first steps instead of only zeros.
  const fresh = d.money.every((m) => !m.balance_gel) && d.months.every((m) => !m.income_gel && !m.expense_gel);
  const pending = d.inbox.waiting;
  const from = d.month + '-01', to = today();
  app.innerHTML = `<h1>მთავარი</h1>
    <div class="row quick">
      <a class="btn acc" href="#/quick/expense">− ხარჯი</a>
      <a class="btn" href="#/quick/income">+ შემოსავალი</a>
      <a class="btn ghost" href="#/quick/transfer">⇄ გადარიცხვა</a>
      <a class="btn ghost" href="#/inbox">📎 ქვითრის ატვირთვა</a>
    </div>
    ${pending ? `<a class="card notice" href="#/inbox?status=waiting">შემოსულებში დასამუშავებელია: <b>${pending}</b>
      ${d.inbox.extracted ? ` · ამოკითხული, დასადასტურებელი ${d.inbox.extracted}` : ''}${d.inbox.failed ? ` · შეცდომით ${d.inbox.failed}` : ''} →</a>` : ''}
    ${todoHtml(td)}
    ${fresh ? `<div class="card todo"><h2 style="margin-top:0">საიდან დავიწყო</h2><ul>
      <li><a href="#/quick/expense">1. ჩაწერეთ პირველი ხარჯი</a></li>
      <li><a href="#/inbox">2. ატვირთეთ ქვითრის ფოტო</a></li>
      <li><a href="#/purchase/new">3. შეიყვანეთ ნაწილების შესყიდვა</a></li>
      <li><a href="#/sale/new">4. ჩაწერეთ გაყიდვა</a></li></ul>
      <p class="small muted">თუ ბანკში ან სალაროში ფული უკვე გაქვთ, საწყისი ნაშთი ბუღალტერთან ერთად შეიტანეთ. შემოსავლად ნუ ჩაწერთ: მოგება გაიზრდება.</p></div>` : ''}
    <div class="tiles">
      <a class="card tile" href="#/forecast" style="text-decoration:none"><div class="small muted">ფული სულ</div><div class="big">${money(total)} ₾</div><div class="small muted">შემდეგი 30 დღე →</div></a>
      ${owed.length ? `<a class="card tile" href="#/sales?status=unpaid" style="text-decoration:none"><div class="small muted">მოსაკრები კლიენტებისგან</div>${owed.map((x) => `<div class="big">${money(x.balance_minor)} ${x.currency === 'GEL' ? '₾' : esc(x.currency)}</div>`).join('')}<div class="small muted">${owedN} გაყიდვა</div></a>` : ''}
      <div class="card tile"><div class="small muted">შემოსავალი · ${mLabel(cur.month)}</div><div class="big">${money(cur.income_gel)} ₾</div></div>
      <div class="card tile"><div class="small muted">ხარჯი · ${mLabel(cur.month)}</div><div class="big">${money(cur.expense_gel)} ₾</div></div>
      ${td.production && (td.production.open || td.production.unsold || td.production.stock_value_gel) ? `<a class="card tile" href="#/production" style="text-decoration:none"><div class="small muted">წარმოება · საწყობი</div><div class="big">${td.production.open} მიმდინარე</div><div class="small muted">${td.production.unsold ? td.production.unsold + ' მზა, გასაყიდი · ' : ''}მარაგი ${money(td.production.stock_value_gel)} ₾</div></a>` : ''}
      <div class="card tile"><div class="small muted">შედეგი · ${mLabel(cur.month)}</div><div class="big ${res < 0 ? 'neg' : res > 0 ? 'pos' : ''}">${res > 0 ? '+' : ''}${money(res)} ₾</div></div>
    </div>
    <div class="grid2">
      <div class="card"><h2 style="margin-top:0">ფული ანგარიშებზე</h2>
        <table>${d.money.map((m) => `<tr><td><a href="#/account/${esc(m.code)}">${esc(m.code)} ${esc(m.name)}</a></td><td class="num ${m.balance_gel < 0 ? 'neg' : ''}">${money(m.balance_gel)} ₾</td></tr>`).join('')}</table>
        ${d.money.some((m) => m.balance_gel < 0) ? '<p class="small muted">უარყოფითი ნაშთი ნიშნავს, რომ ანგარიშიდან მეტი გავიდა, ვიდრე ჩაწერილია შემოსულად. შეამოწმეთ, ყველა შემოსავალი ხომ შეყვანილია.</p>' : ''}
      </div>
      <div class="card"><h2 style="margin-top:0">შემოსავალი და ხარჯი, 6 თვე</h2>
        <div class="legend small"><span><i class="sw s1"></i>შემოსავალი</span><span><i class="sw s2"></i>ხარჯი</span></div>
        <div class="chart" role="img" aria-label="შემოსავალი და ხარჯი თვეების მიხედვით">
          ${d.months.map((m) => `<div class="col"><div class="bars">
            <i class="b s1" style="height:${(m.income_gel / max) * 100}%" title="${mLabel(m.month)} · შემოსავალი ${money(m.income_gel)} ₾"></i>
            <i class="b s2" style="height:${(m.expense_gel / max) * 100}%" title="${mLabel(m.month)} · ხარჯი ${money(m.expense_gel)} ₾"></i>
          </div><div class="small muted">${mLabel(m.month)}</div></div>`).join('')}
        </div>
        <p class="small" style="margin-bottom:0"><a href="#/trend">თვეები კატეგორიებით →</a></p>
        <details class="small"><summary>ცხრილად</summary><table><tr><th>თვე</th><th class="num">შემოსავალი ₾</th><th class="num">ხარჯი ₾</th><th class="num">შედეგი ₾</th></tr>
          ${d.months.map((m) => `<tr><td>${mLabel(m.month)}</td><td class="num">${money(m.income_gel)}</td><td class="num">${money(m.expense_gel)}</td><td class="num">${money(m.income_gel - m.expense_gel)}</td></tr>`).join('')}</table></details>
      </div>
    </div>
    <div class="grid2" style="margin-top:16px">
      <div class="card"><h2 style="margin-top:0">ხარჯები კატეგორიებით · ${mLabel(cur.month)}</h2>
        ${d.categories.length ? d.categories.map((c) => `<div class="hbar" title="${esc(c.name)} ${money(c.amount_gel)} ₾">
          <div class="row" style="justify-content:space-between"><a href="#/account/${esc(c.code)}">${esc(c.code)} ${esc(c.name)}</a><b>${money(c.amount_gel)} ₾</b></div>
          <div class="track"><i class="s1" style="width:${Math.max(2, (c.amount_gel / catMax) * 100)}%"></i></div></div>`).join('') : '<p class="muted">ამ თვეში ხარჯი ჯერ არ არის.</p>'}
      </div>
      <div class="card"><h2 style="margin-top:0">ექსპორტი ბუღალტრისთვის</h2>
        <p class="small muted">CSV ფაილი Excel-ში იხსნება. ჟურნალი: ყველა ოპერაცია. ბრუნვითი უწყისი: ნაშთი და ბრუნვა ანგარიშებით.</p>
        <form id="exp" class="row"><div><label>დან</label><input type="date" name="from" value="${from}" required></div>
          <div><label>მდე</label><input type="date" name="to" value="${to}" required></div></form>
        <div class="row" style="margin-top:10px"><button class="btn ghost" data-x="journal">⬇ ჟურნალი</button><button class="btn ghost" data-x="trial-balance">⬇ ბრუნვითი უწყისი</button><button class="btn ghost" data-x="sales">⬇ გაყიდვები</button></div>
      </div>
    </div>`;
  $$('[data-x]').forEach((b) => (b.onclick = () => {
    const f = $('#exp');
    if (!f.reportValidity()) return;
    if (f.from.value > f.to.value) return say('„დან“ თარიღი „მდე“-ზე გვიან არის.');
    location.href = `/api/fin/export/${b.dataset.x}.csv?` + new URLSearchParams({ from: f.from.value, to: f.to.value });
  }));
}

function todoHtml(t) {
  const li = (href, text, cls = '') => `<li><a href="${href}" class="${cls}">${text}</a></li>`;
  const items = [
    ...(t.reminders || []).map((r) => li('#/reminders', `⏰ ${r.due_date < t.today ? '<b class="neg">ვადა გავიდა</b> ' : ''}${esc(r.due_date)}: ${esc(r.title)}`)),
    ...t.returns.map((b) => li('#/booking/' + esc(b.id), `🔁 ${b.end_date < t.today ? '<b class="neg">დაგვიანებული</b> ' : ''}დასაბრუნებელია ${esc(b.end_date)}: ${esc(b.unit)} — ${esc(b.customer_name)}`)),
    ...t.pickups.map((b) => li('#/booking/' + esc(b.id), `🚐 გასატანია ${esc(b.start_date)}: ${esc(b.unit)} — ${esc(b.customer_name)}`)),
    ...(t.unsettled || []).map((b) => li('#/booking/' + esc(b.id), `💶 ${esc(b.unit)} — ${esc(b.customer_name)}: დაბრუნდა, ${[b.rent_due > 0 && `ქირიდან დარჩა ${money(b.rent_due)} ₾`, b.deposit_held > 0 && `დასაბრუნებელია გირაო ${money(b.deposit_held)} ₾`].filter(Boolean).join(', ')}`)),
    ...t.payroll.map((r) => li('#/run/' + esc(r.id), `💼 ხელფასი ${esc(r.period)}: ${[!r.paid && 'გასაცემია', !r.taxes_paid && 'საშემოსავლო/საპენსიო გადასახდელია (15 რიცხვამდე)'].filter(Boolean).join(', ')}`)),
    ...t.owed.map((s) => li('#/sale/' + esc(s.id), `💰 ${esc(s.number)} ${esc(s.title)}: ${s.status === 'delivered' ? 'მიწოდებულია, ' : ''}დარჩა ${money(s.balance_minor)} ${esc(s.currency)}`)),
    ...(t.offers || []).map((s) => li('#/sale/' + esc(s.id), `📞 შეთავაზება ${s.days} დღეა პასუხის გარეშეა: ${esc(s.number)} ${esc(s.title)}${s.customer_name ? ' — ' + esc(s.customer_name) : ''}`)),
    ...(t.bank_new ? [li('#/bank', `🏦 საბანკო ამონაწერში დასამუშავებელია ${t.bank_new} სტრიქონი`)] : []),
    ...(t.recurring || []).map((r) => li('#/recurring', `🧾 ${r.late ? '<b class="neg">გამორჩენილი</b> ' : ''}ყოველთვიური: ${esc(r.name)} · ${money(r.amount_minor)} ₾ (${r.late ? mLabel(r.period) : r.day + ' რიცხვი'})`)),
    ...(t.low_stock || []).slice(0, 10).map((g) => li('#/stock', `📦 მთავრდება: ${esc(g.name)} · დარჩა ${g.left} (მინიმუმი ${g.min_qty})`)),
    ...t.transit.map((p) => li('#/purchase/' + esc(p.id), `🚢 შესყიდვა ${esc(p.number)} (${esc(p.date)}) ჯერ არ მიგიღიათ`)),
  ];
  return items.length ? `<div class="card todo"><h2 style="margin-top:0">მისახედი</h2><ul>${items.join('')}</ul></div>` : '';
}

/* ---------- quick entry: expense / income / transfer ---------- */
const QUICK = {
  expense: { title: 'ხარჯი', cat: 'expense', catLabel: 'რაზე დაიხარჯა', srcLabel: 'საიდან გადავიხადე', debt: 'acc-3110', debtLabel: 'ჯერ არ გადამიხდია (ვალი მომწოდებელს)' },
  income: { title: 'შემოსავალი', cat: 'income', catLabel: 'რისგან შემოვიდა', srcLabel: 'სად შემოვიდა', debt: 'acc-1410', debtLabel: 'ჯერ არ გადაუხდია (კლიენტის ვალი)' },
  transfer: { title: 'გადარიცხვა ანგარიშებს შორის', srcLabel: 'საიდან', dstLabel: 'სად' },
};

// Link to the quick form filled in from a simple earlier entry: an expense or a transfer with two lines.
// Money received is left out: it usually belongs to a sale or a rental and has to be recorded there.
function repeatHref(e) {
  if (e.reverses_id || e.status !== 'posted' || e.lines.length !== 2) return '';
  const d = e.lines.find((l) => l.debit_gel), c = e.lines.find((l) => l.credit_gel);
  if (!d || !c || d.currency !== c.currency || d.amount_minor !== c.amount_minor) return '';
  const isM = (l) => l.code >= '1100' && l.code < '1300';
  const kind = /^7/.test(d.code) && (isM(c) || c.account_id === 'acc-3110') ? 'expense' : isM(d) && isM(c) ? 'transfer' : '';
  return kind && `#/quick/${kind}?` + new URLSearchParams({ amount: dec(d.amount_minor), currency: d.currency, debit: d.account_id, credit: c.account_id, memo: e.memo || '' });
}

async function viewQuick(kind) {
  const q = QUICK[kind];
  if (!q) { location.hash = '#/'; return; }
  const live = liveCheck();
  const accs = (await accounts()).filter((a) => a.active);
  if (!live()) return;
  const opt = (list) => list.map((a) => `<option value="${esc(a.id)}">${esc(a.code)} ${esc(a.name)}</option>`).join('');
  const moneyAccs = accs.filter(isMoney);
  const debt = q.debt && accs.find((a) => a.id === q.debt);
  const srcOpts = opt(moneyAccs) + (debt ? `<option value="${esc(debt.id)}">${esc(q.debtLabel)}</option>` : '');
  app.innerHTML = `<h1>${q.title}</h1>
    <div class="row" style="margin-bottom:12px">${Object.entries(QUICK).map(([k, v]) => `<a class="btn ${k === kind ? '' : 'ghost'}" href="#/quick/${k}">${v.title.split(' ')[0]}</a>`).join('')}</div>
    <form class="card" id="qf">
      <div class="row"><div style="flex:2"><label>თანხა</label><input name="amount" inputmode="decimal" placeholder="0,00" required autofocus></div>
        <div style="flex:1"><label>ვალუტა</label><select name="currency">${CUR.map((c) => `<option>${c}</option>`).join('')}</select></div>
        <div style="flex:1" id="rateBox" hidden><label>კურსი (ცარიელი = ეროვნული ბანკი)</label><input name="rate" inputmode="decimal" placeholder="ავტომატურად"></div></div>
      ${q.cat ? `<label>${q.catLabel}</label><select name="cat">${opt(accs.filter((a) => a.type === q.cat))}</select>` : `<label>${q.srcLabel}</label><select name="from">${opt(moneyAccs)}</select>`}
      <label>${q.cat ? q.srcLabel : q.dstLabel}</label><select name="${q.cat ? 'src' : 'to'}">${q.cat ? srcOpts : opt(moneyAccs)}</select>
      <div class="row"><div style="flex:1"><label>თარიღი</label><input type="date" name="date" value="${today()}" required></div>
        <div style="flex:3"><label>აღწერა</label><input name="memo" maxlength="500" placeholder="${kind === 'expense' ? 'მაგ. ღერძი 750 კგ, ფორვარდერი' : kind === 'income' ? 'მაგ. კემპერის ავანსი' : 'მაგ. ბანკიდან სალაროში'}"></div></div>
      <p class="err" id="qe"></p>
      <div class="row"><button class="btn acc">ჩაწერა</button><a class="btn ghost" href="#/">გაუქმება</a></div>
    </form>
    <p class="small muted">${kind === 'transfer' ? 'ერთ ვალუტაში გადარიცხვისთვის. ვალუტის კონვერტაცია (მაგ. USD → GEL) ჩაწერეთ „ჩანაწერებში“ ან ქვითრის დადასტურებით.' : 'ქვითარი თუ გაქვთ, ჯობს „შემოსულებში“ ატვირთოთ: დოკუმენტი ჩანაწერს მიებმება.'}</p>`;
  const f = $('#qf');
  if (f.to && f.to.options.length > 1) f.to.selectedIndex = 1; // don't start a transfer from and to the same account
  f.currency.onchange = () => { $('#rateBox').hidden = f.currency.value === 'GEL'; };
  const pre = new URLSearchParams(location.hash.split('?')[1] || '');
  if (pre.has('amount')) {
    // An account that was switched off since then is not in the list: the first choice stays.
    const pick = (el, v) => { if (el && [...el.options].some((o) => o.value === v)) el.value = v; };
    f.amount.value = pre.get('amount'); f.memo.value = pre.get('memo') || '';
    pick(f.currency, pre.get('currency')); f.currency.onchange();
    pick(f.cat || f.to, pre.get('debit')); pick(f.src || f.from, pre.get('credit'));
  }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const amount = f.amount.value.trim();
    const line = (account_id, side) => ({ account_id, side, amount, currency: f.currency.value, rate: f.currency.value === 'GEL' ? undefined : f.rate.value.trim() || undefined });
    let lines;
    if (kind === 'expense') lines = [line(f.cat.value, 'debit'), line(f.src.value, 'credit')];
    else if (kind === 'income') lines = [line(f.src.value, 'debit'), line(f.cat.value, 'credit')];
    else {
      if (f.from.value === f.to.value) { $('#qe').textContent = 'აირჩიეთ ორი სხვადასხვა ანგარიში.'; return; }
      lines = [line(f.to.value, 'debit'), line(f.from.value, 'credit')];
    }
    const btn = f.querySelector('button');
    btn.disabled = true;
    try {
      const { entries: same } = await api('/entries/similar?' + new URLSearchParams({ date: f.date.value, amount, currency: f.currency.value, debit: lines[0].account_id, credit: lines[1].account_id }));
      if (same.length && !(await ask(`ასეთი ჩანაწერი უკვე არის: ${same[0].date}${same[0].memo ? ', „' + same[0].memo + '“' : ''}. იგივე თანხა და იგივე ანგარიშებია. მაინც ჩაიწეროს?`, { ok: 'ჩაწერა' }))) { btn.disabled = false; return; }
      await api('/entries', { method: 'POST', body: { date: f.date.value, memo: f.memo.value.trim(), lines } });
      toast(q.title.split(' ')[0] + ' ჩაიწერა');
      location.hash = '#/';
    } catch (er) { $('#qe').textContent = er.message; btn.disabled = false; }
  };
}

/* ---------- counterparties ---------- */
const PKIND = { supplier: 'მომწოდებელი', customer: 'კლიენტი', both: 'ორივე' };
const dec = (minor) => (minor / 100).toFixed(2);
const optList = (list, sel, label = (x) => x.name) => list.map((x) => `<option value="${esc(x.id)}" ${x.id === sel ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
// Customers or suppliers to choose from. The one already chosen always stays, even if it was switched off or is now of another
// type: otherwise the next save would silently remove it.
const partyOpts = (list, id, name) => {
  const shown = list.filter((p) => p.active || p.id === id);
  return optList(id && !shown.some((p) => p.id === id) ? [{ id, name }, ...shown] : shown, id);
};
// "+ new" next to the list: adds a customer or supplier and chooses it, without leaving the half-filled form.
const sameLinks = (list, page) => list.map((x) => `<a href="#/${page}/${esc(x.id)}">${esc(x.number)}</a>${x.supplier_name ? ' (' + esc(x.supplier_name) + ', ' + esc(x.date) + ')' : ''}`).join(', ');
// The same customer or supplier entered twice splits their debts over two pages. Same tax code, or same name ignoring spaces and letter size.
function sameParty(list, p) {
  const n = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return list.find((x) => x.id !== p.id && ((n(p.tax_id) && n(x.tax_id) === n(p.tax_id)) || n(x.name) === n(p.name)));
}
const askSame = (x) => ask(`სიაში უკვე არის: ${x.name}${x.tax_id ? ', ს/კ ' + x.tax_id : ''}${x.active ? '' : ' (გათიშული)'}. მაინც დავამატო ცალკე?`, { ok: 'დამატება' });
const addPartyBtn = (kind) => `<button type="button" class="linkbtn" data-addparty="${kind}">+ ახალი</button>`;
function bindAddParty(form, field) {
  const b = form.querySelector('[data-addparty]');
  b.onclick = () => {
    const kind = b.dataset.addparty, d = document.createElement('dialog');
    d.className = 'card ask';
    d.innerHTML = `<form><h2 style="margin-top:0">${kind === 'customer' ? 'ახალი კლიენტი' : 'ახალი მომწოდებელი'}</h2>
      <label for="np1">სახელი</label><input id="np1" name="name" required maxlength="200">
      <label for="np2">კონტაქტი (ტელ., ელფოსტა, WeChat)</label><input id="np2" name="contact" maxlength="200">
      <label for="np3">საიდენტიფიკაციო კოდი (თუ აქვს)</label><input id="np3" name="tax_id" maxlength="60">
      <p class="err"></p><div class="row"><button type="button" class="btn ghost" data-no>დახურვა</button><button class="btn acc">დამატება</button></div></form>`;
    document.body.append(d);
    d.onclose = () => d.remove();
    d.querySelector('[data-no]').onclick = () => d.close();
    d.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const twin = sameParty((await api('/parties')).parties, { name: f.name.value, tax_id: f.tax_id.value });
        if (twin && !(await askSame(twin))) return;
        const { party } = await api('/parties', { method: 'POST', body: { kind, name: f.name.value, contact: f.contact.value, tax_id: f.tax_id.value } });
        form[field].add(new Option(party.name, party.id, true, true));
        d.close(); toast('დაემატა და არჩეულია');
      } catch (er) { d.querySelector('.err').textContent = er.message; }
    };
    d.showModal();
  };
}
// A wrong or returned payment is undone by reversing its entry: the money goes back out today and the payment leaves the sale or the booking.
function bindUndo(again) {
  app.onclick = async (e) => {
    const id = e.target.dataset.undo;
    if (!id || !(await mayLeave())) return;
    const memo = await ask('რატომ აბრუნებთ ამ გადახდას? (მაგ. თანხა დაუბრუნდა, შეცდომით ჩაიწერა) გადახდა სიიდან მოიხსნება, ჩანაწერი კი დღევანდელი თარიღით შებრუნდება.', { input: {}, ok: 'შებრუნება', danger: true });
    if (memo === null) return;
    try { await api(`/entries/${encodeURIComponent(id)}/reverse`, { method: 'POST', body: { memo } }); toast('გადახდა შებრუნდა'); again(); } catch (er) { say(er.message); }
  };
}
const moneyAccountsOpts = async (extra = []) => {
  const accs = (await accounts()).filter((a) => a.active && (isMoney(a) || extra.includes(a.id)));
  return accs.map((a) => `<option value="${esc(a.id)}">${esc(a.code)} ${esc(a.name)}</option>`).join('');
};

async function viewParties() {
  const live = liveCheck();
  const { parties } = await api('/parties');
  if (!live()) return;
  app.innerHTML = `<h1>კონტრაგენტები</h1>
    <p class="small muted">მომწოდებლები (მაგ. ჩინელი ქარხნები, ფორვარდერი) და კლიენტები.</p>
    <div class="card scroll"><table class="cards"><tr><th>სახელი</th><th>ტიპი</th><th>ს/კ</th><th>ქვეყანა</th><th>კონტაქტი</th><th></th></tr>
    ${parties.map((p) => `<tr class="${p.active ? '' : 'rev'}"><td><a href="#/party/${esc(p.id)}">${esc(p.name)}</a></td><td>${PKIND[p.kind]}</td><td>${esc(p.tax_id || '')}</td><td>${esc(p.country || '')}</td><td>${esc(p.contact || '')}</td>
      <td><button class="btn ghost small" data-edit="${esc(p.id)}">შეცვლა</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">ჯერ არავინ არის. დაამატეთ ქვემოთ.</td></tr>'}</table></div>
    <h2>დამატება / შეცვლა</h2><form class="card" id="pf"><input type="hidden" name="id">
      <div class="row"><div style="flex:3"><label>სახელი</label><input name="name" required maxlength="200"></div>
        <div style="flex:1"><label>ტიპი</label><select name="kind">${Object.entries(PKIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
      <div class="row"><div style="flex:1"><label>საიდენტიფიკაციო კოდი</label><input name="tax_id" maxlength="60"></div><div style="flex:1"><label>ქვეყანა</label><input name="country" maxlength="60" placeholder="GE, CN…"></div>
        <div style="flex:2"><label>კონტაქტი (ტელ., ელფოსტა, WeChat)</label><input name="contact" maxlength="200"></div></div>
      <label>შენიშვნა</label><input name="note" maxlength="1000">
      <label><input type="checkbox" name="active" checked> აქტიური</label>
      <p class="err" id="pe"></p><button class="btn">შენახვა</button> <button type="reset" class="btn ghost">გასუფთავება</button></form>`;
  const f = $('#pf');
  tableFilter([$('table', app)], 'სახელი, ს/კ, კონტაქტი…');
  $('table').onclick = (e) => {
    const p = parties.find((x) => x.id === e.target.dataset.edit);
    if (!p) return;
    for (const k of ['id', 'name', 'kind', 'tax_id', 'country', 'contact', 'note']) f[k].value = p[k] || '';
    f.active.checked = !!p.active; f.scrollIntoView({ behavior: 'smooth' });
  };
  f.onreset = () => { f.id.value = ''; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(['name', 'kind', 'tax_id', 'country', 'contact', 'note'].map((k) => [k, f[k].value]));
    body.active = f.active.checked;
    const twin = f.id.value ? null : sameParty(parties, body);
    if (twin && !(await askSame(twin))) return;
    try {
      if (f.id.value) await api('/parties/' + encodeURIComponent(f.id.value), { method: 'PUT', body });
      else await api('/parties', { method: 'POST', body });
      toast('შენახულია'); viewParties();
    } catch (er) { $('#pe').textContent = er.message; }
  };
}

/* ---------- purchases ---------- */
const PSTATUS = { draft: 'მონახაზი', ordered: 'შეკვეთილი', shipped: 'გზაშია', received: 'მიღებული', closed: 'დახურული' };
const CKIND = { payment: 'გადახდა მომწოდებელს', freight: 'ტრანსპორტი / ფორვარდერი', customs: 'ბაჟი', vat: 'იმპორტის დღგ', other: 'სხვა ხარჯი' };

// A quick text filter over tables that are already on the page; short tables do not need it.
function tableFilter(tables, hint) {
  const rows = tables.filter(Boolean).flatMap((t) => [...t.rows].slice(1));
  if (rows.length < 10) return;
  const i = document.createElement('input');
  i.type = 'search'; i.placeholder = hint; i.setAttribute('aria-label', 'ძიება სიაში'); i.style.marginBottom = '12px';
  i.oninput = () => { const q = i.value.trim().toLowerCase(); rows.forEach((r) => { r.hidden = !!q && !r.textContent.toLowerCase().includes(q); }); };
  tables[0].closest('.card').before(i);
}

// Long lists: text and status filter kept in the address, 50 rows at a time.
async function filteredList({ page, path, key, statuses, hint, card, none }) {
  const PAGE = 50, box = $('#lrows'), bar = $('#lbar');
  const q0 = new URLSearchParams(location.hash.split('?')[1] || '');
  bar.innerHTML = `<input type="search" id="lq" placeholder="${hint}" aria-label="ძიება სიაში" value="${esc(q0.get('q') || '')}">
    <select id="ls" aria-label="სტატუსი"><option value="">ყველა</option>${Object.entries(statuses).map(([k, v]) => `<option value="${k}" ${k === q0.get('status') ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
  const live = liveCheck();
  let n = 0, t;
  const load = async (offset = 0) => {
    const my = ++n, f = new URLSearchParams();
    if ($('#lq').value.trim()) f.set('q', $('#lq').value.trim());
    if ($('#ls').value) f.set('status', $('#ls').value);
    const filtered = !!f.toString();
    history.replaceState(null, '', `#/${page}${filtered ? '?' + f : ''}`);
    f.set('limit', PAGE); f.set('offset', offset);
    const d = await api(`${path}?${f}`);
    if (!live() || my !== n) return d;
    $('#lmore')?.remove();
    const html = d[key].map(card).join('');
    if (offset) box.insertAdjacentHTML('beforeend', html); else box.innerHTML = html || (filtered ? '<p class="muted">ამ ფილტრით ვერაფერი მოიძებნა.</p>' : none);
    bar.style.display = !filtered && !offset && !d[key].length ? 'none' : '';
    if (d.more) {
      box.insertAdjacentHTML('beforeend', '<button class="btn ghost" id="lmore">მეტის ჩვენება</button>');
      $('#lmore').onclick = (e) => { e.target.disabled = true; again(offset + PAGE); };
    }
    return d;
  };
  const again = (offset) => load(offset).catch((e) => { if (live()) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; } });
  $('#lq').oninput = () => { clearTimeout(t); t = setTimeout(() => live() && again(0), 300); };
  $('#ls').onchange = () => again(0);
  return load();
}

async function viewPurchases() {
  app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>შესყიდვები</h1><a class="btn acc" href="#/purchase/new">+ ახალი შესყიდვა</a></div>
    <p class="small muted">შეკვეთა მომწოდებელთან → გადახდები → ტრანსპორტი, ბაჟი, დღგ → ნაწილის საბოლოო თვითღირებულება.</p>
    <div class="row lbar" id="lbar"></div><div class="list" id="lrows"><p class="muted">იტვირთება…</p></div>`;
  await filteredList({ page: 'purchases', path: '/purchases', key: 'purchases', statuses: { unposted: 'ხარჯი ჟურნალში ჩასაწერია', ...PSTATUS }, hint: 'ნომერი, მომწოდებელი, ნაწილი…',
    card: (p) => `<a class="card entry" href="#/purchase/${esc(p.id)}" style="display:block;text-decoration:none;margin-bottom:8px">
      <div class="row" style="justify-content:space-between"><b>${esc(p.number)}</b><span class="badge">${PSTATUS[p.status]}</span></div>
      <div class="small muted">${esc(p.date)} · ${esc(p.supplier_name || 'მომწოდებელი არ არის მითითებული')} · ${p.item_count} პოზიცია</div>
      <div>${money(p.goods_minor)} ${esc(p.currency)}</div></a>`,
    none: empty('შესყიდვები ჯერ არ არის', 'დაამატეთ შეკვეთა მომწოდებელთან. მერე მიუწერეთ ტრანსპორტი და ბაჟი, და აპი გამოთვლის, რეალურად რა დაგიჯდათ თითო ნაწილი.', '#/purchase/new', '+ პირველი შესყიდვა') });
}

const itemRow = (it = {}) => `<tr>
  <td><input name="name" aria-label="დასახელება" value="${esc(it.name || '')}" placeholder="მაგ. ღერძი 750 კგ"></td>
  <td data-l="კოდი"><input name="sku" aria-label="კოდი" value="${esc(it.sku || '')}" placeholder="კოდი"></td>
  <td data-l="რაოდენობა"><input name="qty" aria-label="რაოდენობა" inputmode="decimal" value="${it.qty ?? ''}" placeholder="რაოდ."></td>
  <td data-l="ერთ. ფასი"><input name="unit_price" aria-label="ერთეულის ფასი" inputmode="decimal" value="${it.unit_price_minor != null ? dec(it.unit_price_minor) : ''}" placeholder="ერთ. ფასი"></td>
  <td data-l="ერთ. წონა, კგ"><input name="unit_weight_kg" aria-label="ერთეულის წონა, კგ" inputmode="decimal" value="${it.unit_weight_g ? it.unit_weight_g / 1000 : ''}" placeholder="წონა, კგ"></td>
  <td><button type="button" class="btn danger small" data-del aria-label="სტრიქონის წაშლა">✕</button></td></tr>`;

async function viewPurchase(id) {
  const live = liveCheck();
  const isNew = id === 'new';
  // ?from=…: a new order with the same supplier and parts as an earlier one.
  const from = isNew ? new URLSearchParams(location.hash.split('?')[1] || '').get('from') : null;
  const [{ parties }, d, srcOpts, next, old] = await Promise.all([
    api('/parties?kind=supplier'), isNew ? null : api('/purchases/' + encodeURIComponent(id)), moneyAccountsOpts(['acc-3110']), isNew ? api('/next-number?kind=purchase') : null, from ? api('/purchases/' + encodeURIComponent(from)) : null,
  ]);
  if (!live()) return;
  const p = d ? d.purchase : { number: next.number, date: today(), currency: 'USD', status: 'ordered', alloc: 'value', note: '' };
  if (old) for (const k of ['supplier_id', 'supplier_name', 'currency', 'alloc']) p[k] = old.purchase[k];
  const calc = d && d.calc;
  app.innerHTML = `<p><a href="#/purchases">← შესყიდვები</a>${isNew ? '' : ` · <a href="#/purchase/new?from=${esc(p.id)}">⟳ იგივეს თავიდან შეკვეთა</a>`}</p><h1>${isNew ? 'ახალი შესყიდვა' : 'შესყიდვა ' + esc(p.number)}</h1>
    ${old ? `<div class="card notice">პოზიციები და ფასები აღებულია შეკვეთიდან ${esc(old.purchase.number)}. გადაამოწმეთ ახალი ფასები და შეინახეთ.</div>` : ''}
    ${d?.same?.length ? `<div class="card notice">ეს ნომერი სხვა შესყიდვასაც აქვს: ${sameLinks(d.same, 'purchase')}. გადაამოწმეთ, შეცდომით ხომ არ განმეორდა.</div>` : ''}
    <form class="card" id="hf">
      <div class="row"><div style="flex:1"><label>შეკვეთის ნომერი</label><input name="number" required value="${esc(p.number)}" placeholder="PO-2026-01"></div>
        <div style="flex:2"><label>მომწოდებელი · ${addPartyBtn('supplier')}</label><select name="supplier_id"><option value="">—</option>${partyOpts(parties, p.supplier_id, p.supplier_name)}</select></div></div>
      <div class="row"><div style="flex:1"><label>თარიღი</label><input type="date" name="date" required value="${esc(p.date)}"></div>
        <div style="flex:1"><label>ვალუტა</label><select name="currency">${CUR.map((c) => `<option ${c === p.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div style="flex:1"><label>კურსი${p.rate_micro ? ' (ახლა ' + (p.rate_micro / 1e6).toFixed(4) + ')' : ''}</label><input name="rate" inputmode="decimal" placeholder="${p.rate_micro ? 'ცარიელი = არ იცვლება' : 'ცარიელი = ეროვნული ბანკი'}"></div></div>
      <div class="row"><div style="flex:1"><label>სტატუსი</label><select name="status">${Object.entries(PSTATUS).map(([k, v]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div style="flex:1"><label>ხარჯების განაწილება</label><select name="alloc"><option value="value" ${p.alloc === 'value' ? 'selected' : ''}>ღირებულების მიხედვით</option><option value="weight" ${p.alloc === 'weight' ? 'selected' : ''}>წონის მიხედვით</option></select></div></div>
      <label>შენიშვნა</label><input name="note" value="${esc(p.note)}" maxlength="1000">
      <h2>პოზიციები</h2>
      <div class="scroll"><table class="items stack"><tr><th>დასახელება</th><th>კოდი</th><th>რაოდ.</th><th>ერთ. ფასი</th><th>ერთ. წონა</th><th></th></tr>
        <tbody id="its">${(calc || old?.calc || { items: [{}] }).items.map(itemRow).join('')}</tbody></table></div>
      <button type="button" class="btn ghost" id="addIt">+ პოზიცია</button>
      <p class="err" id="he"></p><button class="btn acc">შენახვა</button>
    </form>
    ${calc ? `<h2>გადახდები და ხარჯები</h2><div class="card scroll"><table class="stack">
      <tr><th>თარიღი</th><th>ტიპი</th><th class="num">თანხა</th><th class="num">₾</th><th>ბუღალტერია</th></tr>
      ${d.costs.map((c) => `<tr><td>${esc(c.date)}</td><td>${CKIND[c.kind]}${c.note ? `<div class="small muted">${esc(c.note)}</div>` : ''}${calc && c.kind === 'vat' && c.date >= (d.vat_from || '9999') ? '<div class="small muted">ჩასათვლელი</div>' : ''}</td>
        <td class="num">${money(c.amount_minor)} ${esc(c.currency)}</td><td class="num">${money(Math.round(c.amount_minor * c.rate_micro / 1e6))}</td>
        <td>${c.entry_id ? '<span class="badge b-confirmed">ჩაწერილია</span>' : `<div class="row"><select data-src="${esc(c.id)}">${srcOpts}</select><button class="btn ghost small" data-post="${esc(c.id)}">ჩაწერა</button><button class="btn danger small" data-delc="${esc(c.id)}">✕</button></div>`}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">ჯერ არაფერია.</td></tr>'}
      </table></div>
      <form class="card" id="cf" style="margin-top:10px"><div class="row">
        <div style="flex:2"><label>ტიპი</label><select name="kind">${Object.entries(CKIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div style="flex:1"><label>თარიღი</label><input type="date" name="date" value="${today()}" required></div>
        <div style="flex:1"><label>თანხა</label><input name="amount" inputmode="decimal" required></div>
        <div style="flex:1"><label>ვალუტა</label><select name="currency">${CUR.map((c) => `<option ${c === (p.currency) ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div style="flex:1"><label>კურსი</label><input name="rate" inputmode="decimal" placeholder="ავტო"></div></div>
        <label>შენიშვნა</label><input name="note" maxlength="500" placeholder="მაგ. ავანსი 30%, ბაჟის დეკლარაცია №…">
        <p class="err" id="ce"></p><button class="btn">დამატება</button></form>
      <h2>საბოლოო თვითღირებულება</h2>
      <div class="tiles">
        <div class="card tile"><div class="small muted">საქონელი</div><div class="big">${money(calc.goods_minor)} ${esc(p.currency)}</div><div class="small muted">${money(calc.goods_gel)} ₾</div></div>
        <div class="card tile"><div class="small muted">გადახდილი მომწოდებელთან</div><div class="big">${money(calc.paid_minor)} ${esc(p.currency)}</div><div class="small muted">დარჩა: ${money(calc.supplier_balance_minor)} ${esc(p.currency)}</div></div>
        <div class="card tile"><div class="small muted">დამატებითი ხარჯები</div><div class="big">${money(calc.extra_gel)} ₾</div><div class="small muted">ტრანსპ. ${money(calc.by_kind.freight)} · ბაჟი ${money(calc.by_kind.customs)} · დღგ ${money(calc.by_kind.vat)} · სხვა ${money(calc.by_kind.other)}</div></div>
        <div class="card tile"><div class="small muted">სულ თვითღირებულება</div><div class="big">${money(calc.landed_gel)} ₾</div>${calc.vat_recoverable_gel ? `<div class="small muted">+ ჩასათვლელი დღგ ${money(calc.vat_recoverable_gel)} ₾ (არ შედის)</div>` : ''}</div>
      </div>
      <div class="card scroll"><table class="cards"><tr><th>პოზიცია</th><th class="num">რაოდ.</th><th class="num">საქონელი ₾</th><th class="num">ხარჯის წილი ₾</th><th class="num">სულ ₾</th><th class="num">1 ცალი ₾</th></tr>
        ${calc.items.map((i) => `<tr><td>${esc(i.name)}${i.sku ? ` <span class="small muted">${esc(i.sku)}</span>` : ''}</td><td class="num">${i.qty}</td><td class="num">${money(i.goods_gel)}</td><td class="num">${money(i.extra_gel)}</td><td class="num">${money(i.landed_gel)}</td><td class="num"><b>${money(i.unit_landed_gel)}</b></td></tr>`).join('')}</table>
        <p class="small muted">ხარჯები განაწილდა ${calc.alloc_used === 'weight' ? 'წონის' : 'ღირებულების'} მიხედვით.${p.alloc === 'weight' && calc.alloc_used !== 'weight' ? ' წონა მითითებული არ არის, ამიტომ გამოყენებულია ღირებულება.' : ''} ${d.vat_from ? 'დღგ-ის გადამხდელი ' + esc(d.vat_from) + '-დან: ამ თარიღიდან იმპორტის დღგ თვითღირებულებაში არ შედის.' : 'კომპანია დღგ-ის გადამხდელად არ არის მონიშნული, ამიტომ იმპორტის დღგ თვითღირებულებაში შედის („მეტი → პარამეტრები“).'}</p></div>` : ''}`;
  const tb = $('#its');
  $('#addIt').onclick = () => tb.insertAdjacentHTML('beforeend', itemRow());
  tb.onclick = (e) => { if (e.target.dataset.del !== undefined) e.target.closest('tr').remove(); };
  const hf = $('#hf');
  watch(hf);
  bindAddParty(hf, 'supplier_id');
  hf.onsubmit = async (e) => {
    e.preventDefault();
    const items = $$('tr', tb).map((tr) => Object.fromEntries($$('input', tr).map((i) => [i.name, i.value.trim()]))).filter((it) => it.name || it.qty || it.unit_price);
    const body = { number: hf.number.value, supplier_id: hf.supplier_id.value || null, date: hf.date.value, currency: hf.currency.value, status: hf.status.value, alloc: hf.alloc.value, note: hf.note.value, items };
    if (hf.rate.value.trim()) body.rate = hf.rate.value.trim();
    try {
      const r = isNew ? await api('/purchases', { method: 'POST', body }) : await api('/purchases/' + encodeURIComponent(id), { method: 'PUT', body });
      toast('შენახულია');
      watched = null;
      if (isNew) location.hash = '#/purchase/' + r.purchase.id; else viewPurchase(id);
    } catch (er) { $('#he').textContent = er.message; }
  };
  if (!calc) return;
  const cf = $('#cf');
  cf.onsubmit = async (e) => {
    e.preventDefault();
    if (!(await mayLeave())) return;
    const body = { kind: cf.kind.value, date: cf.date.value, amount: cf.amount.value, currency: cf.currency.value, note: cf.note.value };
    if (cf.rate.value.trim()) body.rate = cf.rate.value.trim();
    try { await api(`/purchases/${encodeURIComponent(id)}/costs`, { method: 'POST', body }); toast('დაემატა'); viewPurchase(id); } catch (er) { $('#ce').textContent = er.message; }
  };
  app.onclick = async (e) => {
    const t = e.target;
    if (t.dataset.post) {
      const src = $(`select[data-src="${t.dataset.post}"]`).value;
      if (!(await mayLeave())) return;
      if (!(await ask('ჩაიწეროს ბუღალტერიაში? ჩაწერილს მხოლოდ შებრუნებით შეცვლით.'))) return;
      try { await api(`/purchases/${encodeURIComponent(id)}/costs/${encodeURIComponent(t.dataset.post)}/post`, { method: 'POST', body: { account_id: src } }); toast('ჩაიწერა'); viewPurchase(id); } catch (er) { say(er.message); }
    } else if (t.dataset.delc) {
      if (!(await mayLeave())) return;
      if (!(await ask('წაიშალოს?'))) return;
      try { await api(`/purchases/${encodeURIComponent(id)}/costs/${encodeURIComponent(t.dataset.delc)}`, { method: 'DELETE' }); viewPurchase(id); } catch (er) { say(er.message); }
    }
  };
}

/* ---------- products ---------- */
const PRKIND = { camper: 'კემპერი', trailer: 'მისაბმელი', other: 'სხვა' };
async function viewProducts() {
  const live = liveCheck();
  const { products } = await api('/products');
  if (!live()) return;
  app.innerHTML = `<h1>პროდუქცია</h1>
    <p class="small muted">მოდელები, რომლებსაც ყიდით. ფასი და სავარაუდო თვითღირებულება (მასალა + შრომა) გაყიდვისას ავტომატურად ჩაიწერება.</p>
    <div class="card scroll"><table class="cards"><tr><th>მოდელი</th><th>ტიპი</th><th class="num">ფასი ₾</th><th class="num">თვითღირ. ₾</th><th class="num">მარჟა</th><th></th></tr>
    ${products.map((p) => `<tr class="${p.active ? '' : 'rev'}"><td>${esc(p.name)}</td><td>${PRKIND[p.kind]}</td><td class="num">${money(p.price_minor)}</td><td class="num">${money(p.cost_minor)}</td>
      <td class="num">${p.price_minor ? Math.round(((p.price_minor - p.cost_minor) / p.price_minor) * 100) + '%' : '—'}</td><td><button class="btn ghost small" data-edit="${esc(p.id)}">შეცვლა</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">მოდელი ჯერ არ არის. დაამატეთ ქვემოთ.</td></tr>'}</table></div>
    <h2>დამატება / შეცვლა</h2><form class="card" id="prf"><input type="hidden" name="id">
      <div class="row"><div style="flex:3"><label>მოდელი</label><input name="name" required maxlength="200" placeholder="მაგ. Teardrop 750 Off-road"></div>
        <div style="flex:1"><label>ტიპი</label><select name="kind">${Object.entries(PRKIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
      <div class="row"><div style="flex:1"><label>ფასი ₾</label><input name="price" inputmode="decimal" required></div><div style="flex:1"><label>თვითღირებულება ₾</label><input name="cost" inputmode="decimal" required></div></div>
      <label><input type="checkbox" name="active" checked> აქტიური</label>
      <p class="err" id="pre"></p><button class="btn">შენახვა</button> <button type="reset" class="btn ghost">გასუფთავება</button></form>`;
  const f = $('#prf');
  $('table').onclick = (e) => {
    const p = products.find((x) => x.id === e.target.dataset.edit);
    if (!p) return;
    f.id.value = p.id; f.name.value = p.name; f.kind.value = p.kind; f.price.value = dec(p.price_minor); f.cost.value = dec(p.cost_minor); f.active.checked = !!p.active;
    f.scrollIntoView({ behavior: 'smooth' });
  };
  f.onreset = () => { f.id.value = ''; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: f.name.value, kind: f.kind.value, price: f.price.value, cost: f.cost.value, active: f.active.checked };
    try {
      if (f.id.value) await api('/products/' + encodeURIComponent(f.id.value), { method: 'PUT', body }); else await api('/products', { method: 'POST', body });
      toast('შენახულია'); viewProducts();
    } catch (er) { $('#pre').textContent = er.message; }
  };
}

/* ---------- sales ---------- */
const SSTATUS = { quote: 'შეთავაზება', reserved: 'დაჯავშნილი', delivered: 'მიწოდებული', cancelled: 'გაუქმებული' };
async function viewSales() {
  const live = liveCheck();
  app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>გაყიდვები</h1><a class="btn acc" href="#/sale/new">+ ახალი გაყიდვა</a></div>
    <div id="unpaid"></div><div class="row lbar" id="lbar"></div><div class="list" id="lrows"><p class="muted">იტვირთება…</p></div>`;
  const d = await filteredList({ page: 'sales', path: '/sales', key: 'sales', statuses: { unpaid: 'გადაუხდელი', nocost: 'თვითღირებულების გარეშე', ...SSTATUS }, hint: 'ნომერი, კლიენტი, VIN…',
    card: (s) => `<a class="card entry ${s.status === 'cancelled' ? 'rev' : ''}" href="#/sale/${esc(s.id)}" style="display:block;text-decoration:none;margin-bottom:8px">
      <div class="row" style="justify-content:space-between"><b>${esc(s.number)} · ${esc(s.title)}</b><span class="badge">${SSTATUS[s.status]}</span></div>
      <div class="small muted">${esc(s.date)} · ${esc(s.customer_name || 'კლიენტი არ არის მითითებული')}</div>
      <div>${money(s.price_minor)} ${esc(s.currency)}${s.status !== 'cancelled' && s.price_minor - s.paid_minor > 0 ? ` · <span class="neg">დარჩა ${money(s.price_minor - s.paid_minor)}</span>` : s.status !== 'cancelled' ? ' · <span class="pos">გადახდილია</span>' : ''}</div></a>`,
    none: empty('გაყიდვები ჯერ არ არის', 'ჩაწერეთ კლიენტი, ფასი და ავანსი. აპი გაჩვენებთ, რამდენი დარჩა გადასახდელი და რა მოგება გაქვთ.', '#/sale/new', '+ პირველი გაყიდვა') });
  if (live() && d.unpaid && $('#ls').value !== 'unpaid') $('#unpaid').innerHTML = `<a class="card notice" href="#/sales?status=unpaid">გადაუხდელი ნაშთი ${d.unpaid} გაყიდვაზე →</a>`;
}

async function viewSale(id) {
  const live = liveCheck();
  const isNew = id === 'new';
  const [{ parties }, { products }, d, srcOpts, next] = await Promise.all([
    api('/parties?kind=customer'), api('/products'), isNew ? null : api('/sales/' + encodeURIComponent(id)), moneyAccountsOpts(), isNew ? api('/next-number?kind=sale') : null,
  ]);
  const woId = isNew ? new URLSearchParams(location.hash.split('?')[1] || '').get('wo') : null;
  const wo = woId ? await api('/work-orders/' + encodeURIComponent(woId)) : null;
  if (!live()) return;
  const s = d ? d.sale : { number: next.number, date: today(), currency: 'GEL', status: 'reserved', title: wo ? wo.work_order.title : '', serial: wo?.work_order.serial || '', note: '', price_minor: 0, cost_gel: wo ? wo.material_gel : 0, product_id: wo?.work_order.product_id || null };
  const locked = !!s.revenue_entry_id, closed = s.status === 'cancelled';
  const c = d && d.calc;
  app.innerHTML = `<p><a href="#/sales">← გაყიდვები</a>${d && !closed ? ` · <a href="#/print/sale/${esc(s.id)}">🖨 ${s.status === 'quote' ? 'შეთავაზება' : 'ინვოისი'}</a>${s.status === 'quote' ? '' : ` · <a href="#/print/sale-act/${esc(s.id)}">🖨 მიღება-ჩაბარება</a>`}${s.status === 'quote' ? ' · <button class="btn ghost small" id="msg">💬 ტექსტი კლიენტს</button>' : ''}` : ''}</p>${wo ? `<div class="card notice">წარმოების შეკვეთა ${esc(wo.work_order.number)}: თვითღირებულება = მასალა ${money(wo.material_gel)} ₾</div>` : ''}<h1>${isNew ? 'ახალი გაყიდვა' : esc(s.number) + ' · ' + esc(s.title)} ${d ? `<span class="badge">${SSTATUS[s.status]}</span>` : ''}</h1>
    ${d?.same?.length ? `<div class="card notice">ეს სერიული ნომერი / VIN სხვა გაყიდვასაც აქვს: ${sameLinks(d.same, 'sale')}. გადაამოწმეთ, შეცდომით ხომ არ განმეორდა.</div>` : ''}
    <form class="card" id="sf">
      <div class="row"><div style="flex:1"><label>ნომერი</label><input name="number" required value="${esc(s.number)}" placeholder="S-2026-01"></div>
        <div style="flex:1"><label>თარიღი</label><input type="date" name="date" required value="${esc(s.date)}"></div>
        <div style="flex:2"><label>კლიენტი · ${addPartyBtn('customer')}</label><select name="customer_id"><option value="">—</option>${partyOpts(parties, s.customer_id, s.customer_name)}</select></div></div>
      <div class="row"><div style="flex:2"><label>მოდელი · <a href="#/products">სია</a></label><select name="product_id"><option value="">—</option>${optList(products.filter((p) => p.active || p.id === s.product_id), s.product_id)}</select></div>
        <div style="flex:2"><label>დასახელება</label><input name="title" required value="${esc(s.title)}" placeholder="მაგ. Teardrop 750 #014"></div>
        <div style="flex:1"><label>სერიული / VIN</label><input name="serial" value="${esc(s.serial || '')}"></div></div>
      <div class="row"><div style="flex:1"><label>ფასი</label><input name="price" inputmode="decimal" required value="${d ? dec(s.price_minor) : ''}" ${locked ? 'disabled' : ''}></div>
        <div style="flex:1"><label>ვალუტა</label><select name="currency" ${locked ? 'disabled' : ''}>${CUR.map((x) => `<option ${x === s.currency ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div style="flex:1"><label>კურსი${s.rate_micro && s.currency !== 'GEL' ? ' (ახლა ' + (s.rate_micro / 1e6).toFixed(4) + ')' : ''}</label><input name="rate" inputmode="decimal" placeholder="${d ? 'არ იცვლება' : 'ავტო'}" ${locked ? 'disabled' : ''}></div>
        <div style="flex:1"><label>თვითღირებულება ₾</label><input name="cost" inputmode="decimal" value="${d || wo ? dec(s.cost_gel) : ''}" placeholder="მასალა + შრომა" ${locked || wo ? 'disabled' : ''}></div></div>
      ${!locked && !closed ? `<label>სტატუსი</label><select name="status"><option value="quote" ${s.status === 'quote' ? 'selected' : ''}>შეთავაზება</option><option value="reserved" ${s.status === 'reserved' ? 'selected' : ''}>დაჯავშნილი</option></select>` : ''}
      <label>შენიშვნა</label><input name="note" value="${esc(s.note)}" maxlength="1000">
      <p class="err" id="se"></p>${closed ? '' : '<button class="btn acc">შენახვა</button>'}
    </form>
    ${c ? `<div class="tiles" style="margin-top:16px">
      <div class="card tile"><div class="small muted">ფასი</div><div class="big">${money(s.price_minor)} ${esc(s.currency)}</div>${c.vat_gel ? `<div class="small muted">დღგ-ს გარეშე ${money(c.net_gel)} ₾ · დღგ ${money(c.vat_gel)} ₾</div>` : ''}</div>
      <div class="card tile"><div class="small muted">გადახდილი</div><div class="big">${money(c.paid_minor)} ${esc(s.currency)}</div>${closed ? '' : `<div class="small ${c.balance_minor > 0 ? 'neg' : 'pos'}">დარჩა ${money(c.balance_minor)} ${esc(s.currency)}</div>`}</div>
      <div class="card tile"><div class="small muted">მოგება</div>${s.cost_gel ? '' : '<div class="big">—</div><div class="small neg">თვითღირებულება ჩაწერილი არ არის, ამიტომ მოგება უცნობია.</div></div>'}${!s.cost_gel ? '' : `<div class="big ${c.profit_gel < 0 ? 'neg' : 'pos'}">${money(c.profit_gel)} ₾</div><div class="small muted">${c.net_gel ? Math.round((c.profit_gel / c.net_gel) * 100) + '% მარჟა' : ''}</div></div>`}
    </div>
    ${!closed && s.status !== 'quote' && c.balance_minor > 0 ? '<p><button class="btn ghost" id="rem">💬 შეხსენების ტექსტი კლიენტს</button></p>' : ''}
    <h2>გადახდები</h2><div class="card scroll"><table class="cards"><tr><th>თარიღი</th><th>სად შემოვიდა</th><th class="num">თანხა</th><th>შენიშვნა</th><th></th></tr>
      ${d.payments.map((p) => `<tr><td>${esc(p.date)}</td><td>${esc(p.code)} ${esc(p.account_name)}</td><td class="num">${money(p.amount_minor)} ${esc(p.currency)}${p.worth_minor != null ? `<div class="small muted">= ${money(p.worth_minor)} ${esc(s.currency)}</div>` : ''}</td><td>${esc(p.note)}</td><td><button class="btn ghost small" data-undo="${esc(p.entry_id)}">შებრუნება</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">ჯერ არ არის.</td></tr>'}</table></div>
    ${closed ? '' : `<form class="card" id="payf" style="margin-top:10px"><div class="row">
      <div style="flex:1"><label>თარიღი</label><input type="date" name="date" value="${today()}" required></div>
      <div style="flex:1"><label>თანხა</label><input name="amount" inputmode="decimal" required value="${c.balance_minor > 0 ? dec(c.balance_minor) : ''}"></div>
      <div style="flex:1"><label>ვალუტა</label><select name="currency">${CUR.map((x) => `<option ${x === s.currency ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div style="flex:2"><label>სად შემოვიდა</label><select name="account_id">${srcOpts}</select></div></div>
      <label>შენიშვნა</label><input name="note" maxlength="500" placeholder="მაგ. ავანსი 30%">
      <p class="err" id="paye"></p><button class="btn">გადახდის ჩაწერა</button></form>`}
    <div class="row" style="margin-top:16px">
      ${!locked && !closed ? `<button class="btn acc" id="dlv">✓ მიწოდება (შემოსავლის აღიარება)</button><button class="btn danger" id="cnl">გაუქმება</button>` : ''}
      ${locked ? `<span class="small muted">მიწოდებულია ${esc(s.delivered_on || '')}. შესაცვლელად „ჩანაწერებში“ შეაბრუნეთ მიწოდების ჩანაწერი.</span>` : ''}
    </div>
    <p class="small muted">სხვა ვალუტით გადახდა ვალს გადახდის დღის კურსით ამცირებს. გადახდა მიწოდებამდე აღირიცხება ავანსად (კლიენტის ანგარიშზე, 1410). მიწოდებისას ჩაიწერება შემოსავალი (6110)${c.vat_gel ? ', დღგ (3410)' : ''} და ერთეულის თვითღირებულება (7010 ← 1610).</p>` : ''}`;
  const sf = $('#sf');
  watch(sf);
  bindAddParty(sf, 'customer_id');
  bindUndo(() => viewSale(id));
  if ($('#msg')) $('#msg').onclick = () => textFor((st) => offerText(d, st));
  if (sf.product_id) sf.product_id.onchange = () => {
    const p = products.find((x) => x.id === sf.product_id.value);
    if (!p) return;
    if (!sf.title.value) sf.title.value = p.name;
    if (!sf.price.value && !sf.price.disabled) sf.price.value = dec(p.price_minor);
    if (!sf.cost.value && !sf.cost.disabled) sf.cost.value = dec(p.cost_minor);
  };
  sf.onsubmit = async (e) => {
    e.preventDefault();
    const body = { number: sf.number.value, date: sf.date.value, customer_id: sf.customer_id.value || null, product_id: sf.product_id.value || null, title: sf.title.value, serial: sf.serial.value, note: sf.note.value };
    if (!locked) { body.price = sf.price.value; body.currency = sf.currency.value; body.cost = sf.cost.value || '0'; if (sf.rate.value.trim()) body.rate = sf.rate.value.trim(); }
    if (sf.status) body.status = sf.status.value;
    if (wo) body.work_order_id = wo.work_order.id;
    try {
      const r = isNew ? await api('/sales', { method: 'POST', body }) : await api('/sales/' + encodeURIComponent(id), { method: 'PUT', body });
      toast('შენახულია');
      watched = null;
      if (isNew) location.hash = '#/sale/' + r.sale.id; else viewSale(id);
    } catch (er) { $('#se').textContent = er.message; }
  };
  if (!c) return;
  const rem = $('#rem');
  if (rem) rem.onclick = async () => {
    const { settings: st } = await api('/settings');
    const text = [`გამარჯობა${s.customer_name ? ', ' + s.customer_name : ''}!`,
      `შეგახსენებთ, რომ „${s.title}“ (№ ${s.number}) შეკვეთაზე გადასახდელი დარჩა ${money(c.balance_minor)} ${s.currency}.`,
      st.company_iban ? `ანგარიში: ${st.company_iban}${st.company_bank ? ' (' + st.company_bank + ')' : ''}, მიმღები: ${st.company_name || 'Toma Trailers LLC'}. დანიშნულება: ${s.number}.` : '',
      'თუ უკვე გადაიხადეთ, ამ შეტყობინებას ნუ მიაქცევთ ყურადღებას. გმადლობთ!'].filter(Boolean).join('\n');
    copyText('შეხსენების ტექსტი', text, st.company_iban ? '' : 'ანგარიშის ნომერი ტექსტში არ არის: ჩაწერეთ „მეტი → კომპანიის რეკვიზიტებში“.');
  };
  const pf = $('#payf');
  // The suggested amount is in the currency of the price: in another currency it would be wrong.
  if (pf) pf.currency.onchange = () => { pf.amount.value = pf.currency.value === s.currency && c.balance_minor > 0 ? dec(c.balance_minor) : ''; };
  if (pf) pf.onsubmit = async (e) => {
    e.preventDefault();
    if (!(await mayLeave())) return;
    const btn = pf.querySelector('button'); btn.disabled = true;
    try {
      await api(`/sales/${encodeURIComponent(id)}/payments`, { method: 'POST', body: { date: pf.date.value, amount: pf.amount.value, currency: pf.currency.value, account_id: pf.account_id.value, note: pf.note.value } });
      toast('გადახდა ჩაიწერა'); viewSale(id);
    } catch (er) { $('#paye').textContent = er.message; btn.disabled = false; }
  };
  const dl = $('#dlv');
  if (dl) dl.onclick = async () => {
    if (!(await mayLeave())) return;
    const date = await ask(`${s.cost_gel ? '' : 'ყურადღება: თვითღირებულება ჩაწერილი არ არის. მოგება ფასის ტოლი გამოჩნდება და საწყობიდან არაფერი ჩამოიწერება. '}მიწოდების თარიღი`, { input: { type: 'date', value: today(), required: true }, ok: 'მიწოდება' });
    if (!date) return;
    try { await api(`/sales/${encodeURIComponent(id)}/deliver`, { method: 'POST', body: { date } }); toast('მიწოდებულია'); viewSale(id); } catch (er) { say(er.message); }
  };
  const cn = $('#cnl');
  if (cn) cn.onclick = async () => {
    if (!(await mayLeave()) || !(await ask('გაუქმდეს გაყიდვა?'))) return;
    try { await api(`/sales/${encodeURIComponent(id)}/cancel`, { method: 'POST' }); viewSale(id); } catch (er) { say(er.message); }
  };
}

/* ---------- rentals ---------- */
const BSTATUS = { booked: 'დაჯავშნილი', active: 'გატანილი', returned: 'დაბრუნებული', cancelled: 'გაუქმებული' };
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const plusDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

function freeHtml(r) {
  const free = r.units.filter((u) => u.free), busy = r.units.filter((u) => !u.free);
  return `<p class="small muted">${esc(r.start)} → ${esc(r.end)} · ${r.days} დღე</p>${free.map((u) => `<div class="row" style="justify-content:space-between;margin:8px 0">
      <span><b>${esc(u.name)}</b><br><span class="small muted">${money(u.price_gel)} ₾${u.deposit_minor ? ` · გირაო ${money(u.deposit_minor)} ₾` : ''}</span></span>
      <a class="btn ghost" href="#/booking/new?${esc(new URLSearchParams({ unit: u.id, start: r.start, end: r.end }))}">დაჯავშნა</a></div>`).join('') || '<p><b>ამ დღეებში ყველა დაკავებულია.</b></p>'}${free.length && busy.length ? `<p class="small muted">დაკავებულია: ${busy.map((u) => esc(u.name)).join(', ')}</p>` : ''}`;
}
async function viewRentals(month) {
  const m = /^\d{4}-\d{2}$/.test(month || '') ? month : today().slice(0, 7);
  const live = liveCheck();
  const d = await api('/bookings?month=' + m);
  if (!live()) return;
  const n = d.days_in_month;
  const dayNums = Array.from({ length: n }, (_, i) => i + 1);
  const todayDay = today().slice(0, 7) === m ? Number(today().slice(8, 10)) : 0;
  const cell = (u, day) => {
    const date = `${m}-${String(day).padStart(2, '0')}`;
    const b = d.bookings.find((x) => x.unit_id === u.id && x.start_date <= date && date < x.end_date);
    return b ? `<a class="cal-b st-${b.status}" href="#/booking/${esc(b.id)}" title="${esc(b.party_name || b.customer_name)} · ${esc(b.start_date)} → ${esc(b.end_date)}">${b.start_date === date || day === 1 ? esc((b.party_name || b.customer_name).slice(0, 8)) : ''}</a>`
      : `<a class="cal-f" href="#/booking/new?unit=${esc(u.id)}&start=${date}" title="თავისუფალია ${date}"></a>`;
  };
  app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>ქირა</h1><span class="row"><a class="btn ghost" href="#/bookings">ყველა ჯავშანი</a><a class="btn acc" href="#/booking/new">+ ჯავშანი</a></span></div>
    <div class="row" style="margin-bottom:12px"><a class="btn ghost" href="#/rentals/${shiftMonth(m, -1)}">←</a><b>${mLabel(m)}</b><a class="btn ghost" href="#/rentals/${shiftMonth(m, 1)}">→</a>
      <span class="small muted" style="margin-inline-start:auto">დატვირთვა: <b>${d.occupancy.percent}%</b> (${d.occupancy.booked_days} / ${d.occupancy.capacity_days} დღე)</span></div>
    ${d.units.length ? `<div class="card scroll"><table class="cal"><tr><th class="unit">ერთეული</th>${dayNums.map((x) => `<th class="${x === todayDay ? 'today' : ''}">${x}</th>`).join('')}<th class="num">%</th></tr>
      ${d.units.map((u) => `<tr><td class="unit" title="${esc(u.name)}">${esc(u.name)}</td>${dayNums.map((x) => `<td class="${x === todayDay ? 'today' : ''}">${cell(u, x)}</td>`).join('')}<td class="num">${Math.round((d.occupancy.by_unit[u.id] / n) * 100)}</td></tr>`).join('')}
    </table></div><p class="small muted">ცარიელ უჯრაზე დაჭერა ქმნის ჯავშანს იმ დღიდან. დაბრუნების დღე თავისუფალია ახალი გატანისთვის.</p>`
    : '<p class="muted">ჯერ ერთეული არ გაქვთ. დაამატეთ ქვემოთ.</p>'}
    ${d.units.length ? `<form class="card" id="ff"><b>რომელია თავისუფალი?</b><div class="row">
      <div style="flex:1"><label>აღება</label><input type="date" name="start" required value="${today()}"></div>
      <div style="flex:1"><label>დაბრუნება</label><input type="date" name="end" required value="${plusDays(today(), 2)}"></div></div>
      <button class="btn" style="margin-top:10px">შემოწმება</button><div id="fr" aria-live="polite"></div></form>` : ''}
    <h2>ჯავშნები · ${mLabel(m)}</h2>
    <div class="list">${d.bookings.map((b) => `<a class="card entry" href="#/booking/${esc(b.id)}" style="display:block;text-decoration:none;margin-bottom:8px">
      <div class="row" style="justify-content:space-between"><b>${esc(b.unit_name)} · ${esc(b.party_name || b.customer_name)}</b><span class="badge">${BSTATUS[b.status]}</span></div>
      <div class="small muted">${esc(b.start_date)} → ${esc(b.end_date)} · ${dayDiff(b.start_date, b.end_date)} დღე</div>
      <div>${money(b.price_minor)} ₾${b.price_minor - b.rent_paid > 0 ? ` · <span class="neg">დარჩა ${money(b.price_minor - b.rent_paid)}</span>` : ' · <span class="pos">გადახდილია</span>'}</div></a>`).join('') || '<p class="muted">ამ თვეში ჯავშანი არ არის.</p>'}</div>
    <h2>ერთეულები</h2><div id="units"></div>`;
  const td = $('.cal th.today'); // on a phone the month is wider than the screen: start at today
  if (td) { const box = td.closest('.scroll'); box.scrollLeft += td.getBoundingClientRect().left - $('.cal th.unit').getBoundingClientRect().right - 26; }
  const ff = $('#ff');
  if (ff) ff.onsubmit = async (e) => {
    e.preventDefault();
    const q = { start: ff.start.value, end: ff.end.value }, box = $('#fr');
    try {
      const r = await api('/rental-free?' + new URLSearchParams(q));
      if (live()) box.innerHTML = freeHtml(r);
    } catch (er) { if (live()) box.innerHTML = `<p class="err">${esc(er.message)}</p>`; }
  };
  const { units } = await api('/rental-units');
  if (!live()) return;
  $('#units').innerHTML = `<div class="card scroll" ${units.length ? '' : 'hidden'}><table><tr><th>სახელი</th><th class="num">დღიური ₾</th><th class="num">გირაო ₾</th><th></th></tr>
    ${units.map((u) => `<tr class="${u.active ? '' : 'rev'}"><td>${esc(u.name)}</td><td class="num">${money(u.daily_rate_minor)}</td><td class="num">${money(u.deposit_minor)}</td><td><button class="btn ghost small" data-edit="${esc(u.id)}">შეცვლა</button></td></tr>`).join('')}</table></div>
    <form class="card" id="uf" style="margin-top:10px"><input type="hidden" name="id"><div class="row">
      <div style="flex:2"><label>სახელი</label><input name="name" required placeholder="მაგ. Teardrop #1 (თეთრი)"></div>
      <div style="flex:1"><label>დღიური ფასი ₾</label><input name="daily_rate" inputmode="decimal" required></div>
      <div style="flex:1"><label>გირაო ₾</label><input name="deposit" inputmode="decimal" value="0"></div></div>
      <label><input type="checkbox" name="active" checked> აქტიური</label>
      <p class="err" id="ue2"></p><button class="btn">შენახვა</button> <button type="reset" class="btn ghost">გასუფთავება</button></form>`;
  const f = $('#uf');
  $('#units table').onclick = (e) => {
    const u = units.find((x) => x.id === e.target.dataset.edit);
    if (!u) return;
    f.id.value = u.id; f.name.value = u.name; f.daily_rate.value = dec(u.daily_rate_minor); f.deposit.value = dec(u.deposit_minor); f.active.checked = !!u.active;
  };
  f.onreset = () => { f.id.value = ''; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: f.name.value, daily_rate: f.daily_rate.value, deposit: f.deposit.value || '0', active: f.active.checked };
    try {
      if (f.id.value) await api('/rental-units/' + encodeURIComponent(f.id.value), { method: 'PUT', body }); else await api('/rental-units', { method: 'POST', body });
      toast('შენახულია'); viewRentals(m);
    } catch (er) { $('#ue2').textContent = er.message; }
  };
}

async function viewBookings() {
  app.innerHTML = `<p><a href="#/rentals">← ქირა</a></p><h1>ყველა ჯავშანი</h1>
    <p class="small muted">აქ ჩანს დაბრუნებული და გაუქმებული ჯავშნებიც.</p>
    <div class="row lbar" id="lbar"></div><div class="list" id="lrows"><p class="muted">იტვირთება…</p></div>`;
  await filteredList({ page: 'bookings', path: '/booking-list', key: 'bookings', statuses: { money: 'დასახურია: ქირა ან გირაო', ...BSTATUS }, hint: 'კლიენტი, ტელეფონი, ერთეული…',
    card: (b) => { const due = b.price_minor - b.rent_paid; return `<a class="card entry" href="#/booking/${esc(b.id)}" style="display:block;text-decoration:none;margin-bottom:8px">
      <div class="row" style="justify-content:space-between"><b>${esc(b.unit_name)} · ${esc(b.party_name || b.customer_name)}</b><span class="badge">${BSTATUS[b.status]}</span></div>
      <div class="small muted">${esc(b.start_date)} → ${esc(b.end_date)} · ${dayDiff(b.start_date, b.end_date)} დღე${b.phone ? ' · ' + esc(b.phone) : ''}</div>
      <div>${money(b.price_minor)} ₾${b.status === 'cancelled' ? '' : due > 0 ? ` · <span class="neg">დარჩა ${money(due)}</span>` : ' · <span class="pos">გადახდილია</span>'}${b.deposit_held > 0 ? ` · გირაო ინახება ${money(b.deposit_held)}` : ''}</div></a>`; },
    none: empty('ჯავშნები ჯერ არ არის', 'დაამატეთ პირველი ჯავშანი: ერთეული, დღეები და კლიენტი.', '#/booking/new', '+ პირველი ჯავშანი') });
}

// The usual next step of a booking, one tap.
const STEP = { booked: ['active', '🚐 კლიენტმა გაიტანა'], active: ['returned', '✓ დაბრუნდა'] };
async function viewBooking(arg) {
  const [id, qs] = (arg || '').split('?');
  const isNew = id === 'new';
  const q = new URLSearchParams(qs || location.hash.split('?')[1] || '');
  const live = liveCheck();
  const [{ units }, { parties }, d, srcOpts] = await Promise.all([api('/rental-units'), api('/parties?kind=customer'), isNew ? null : api('/bookings/' + encodeURIComponent(id)), moneyAccountsOpts()]);
  if (!live()) return;
  const start = q.get('start') || today();
  const k = d ? d.booking : { unit_id: q.get('unit') || '', start_date: start, end_date: q.get('end') || plusDays(start, 2), customer_name: '', phone: '', note: '', status: 'booked' };
  const c = d && d.calc;
  const active = units.filter((u) => u.active || u.id === k.unit_id);
  app.innerHTML = `<p><a href="#/rentals/${esc(k.start_date.slice(0, 7))}">← ქირა</a>${d ? ` · <a href="#/print/booking/${esc(k.id)}">🖨 დადასტურება</a>${k.status === 'cancelled' ? '' : ` · <a href="#/print/booking-act/${esc(k.id)}">🖨 მიღება-ჩაბარება</a>` + ' · <button class="btn ghost small" id="msg">💬 ტექსტი კლიენტს</button>'}` : ''}</p><h1>${isNew ? 'ახალი ჯავშანი' : 'ჯავშანი · ' + esc(k.unit_name)} ${d ? `<span class="badge">${BSTATUS[k.status]}</span>` : ''}</h1>
    ${d && STEP[k.status] ? `<p><button class="btn" id="step">${STEP[k.status][1]}</button></p>` : ''}
    <form class="card" id="bf">
      <div class="row"><div style="flex:2"><label>ერთეული</label><select name="unit_id" required>${optList(active, k.unit_id)}</select></div>
        <div style="flex:1"><label>აღება</label><input type="date" name="start_date" required value="${esc(k.start_date)}"></div>
        <div style="flex:1"><label>დაბრუნება</label><input type="date" name="end_date" required value="${esc(k.end_date)}"></div></div>
      <div class="row"><div style="flex:2"><label>კლიენტი · ${addPartyBtn('customer')}</label><select name="customer_id"><option value="">—</option>${partyOpts(parties, k.customer_id, k.party_name)}</select></div>
        <div style="flex:2"><label>ან სახელი</label><input name="customer_name" value="${esc(k.customer_name)}"></div>
        <div style="flex:1"><label>ტელეფონი</label><input name="phone" value="${esc(k.phone || '')}" inputmode="tel"></div></div>
      <div class="row"><div style="flex:1"><label>ფასი ₾ <span id="calcd" class="muted"></span></label><input name="price" inputmode="decimal" value="${d ? dec(k.price_minor) : ''}" placeholder="ავტომატურად: დღე × ფასი"></div>
        <div style="flex:1"><label>გირაო ₾</label><input name="deposit" inputmode="decimal" value="${d ? dec(k.deposit_minor) : ''}" placeholder="ერთეულიდან"></div>
        ${d ? `<div style="flex:1"><label>სტატუსი</label><select name="status">${Object.entries(BSTATUS).map(([x, v]) => `<option value="${x}" ${x === k.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div>` : ''}</div>
      <div id="newp" aria-live="polite"></div>
      <label>შენიშვნა</label><input name="note" value="${esc(k.note)}" maxlength="1000">
      <p class="err" id="be">${active.length ? '' : 'ჯერ დაამატეთ ერთეული „ქირის“ გვერდზე.'}</p><button class="btn acc">შენახვა</button></form>
    ${c ? `<div class="tiles" style="margin-top:16px">
      <div class="card tile"><div class="small muted">ქირა · ${c.days} დღე</div><div class="big">${money(k.price_minor)} ₾</div>${k.status === 'cancelled' ? '' : `<div class="small ${c.rent_due > 0 ? 'neg' : 'pos'}">დარჩა ${money(c.rent_due)} ₾</div>`}</div>
      <div class="card tile"><div class="small muted">გირაო ინახება</div><div class="big">${money(c.deposit_held)} ₾</div><div class="small muted">მოთხოვნილი ${money(k.deposit_minor)} ₾</div></div></div>
    <h2>გადახდები</h2><div class="card scroll"><table class="cards"><tr><th>თარიღი</th><th>ტიპი</th><th>ანგარიში</th><th class="num">₾</th><th></th></tr>
      ${d.payments.map((p) => `<tr><td>${esc(p.date)}</td><td>${{ rent: 'ქირა', deposit: 'გირაო', deposit_return: 'გირაოს დაბრუნება' }[p.kind]}</td><td>${esc(p.code)} ${esc(p.account_name)}</td><td class="num">${money(p.amount_minor)}</td><td>${k.status === 'cancelled' ? '' : `<button class="btn ghost small" data-undo="${esc(p.entry_id)}">შებრუნება</button>`}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">ჯერ არ არის.</td></tr>'}</table></div>
    ${k.status === 'cancelled' ? '' : `<form class="card" id="bpf" style="margin-top:10px"><div class="row">
      <div style="flex:1"><label>ტიპი</label><select name="kind"><option value="rent">ქირა</option><option value="deposit">გირაო (მიღება)</option><option value="deposit_return">გირაოს დაბრუნება</option></select></div>
      <div style="flex:1"><label>თარიღი</label><input type="date" name="date" value="${today()}" required></div>
      <div style="flex:1"><label>თანხა ₾</label><input name="amount" inputmode="decimal" required value="${c.rent_due > 0 ? dec(c.rent_due) : ''}"></div>
      <div style="flex:2"><label>ანგარიში</label><select name="account_id">${srcOpts}</select></div></div>
      <p class="err" id="bpe"></p><button class="btn">ჩაწერა</button></form>`}` : ''}`;
  const f = $('#bf');
  watch(f);
  bindAddParty(f, 'customer_id');
  bindUndo(() => viewBooking(id));
  if ($('#msg')) $('#msg').onclick = () => textFor((st) => bookingText(d, st));
  if ($('#step')) $('#step').onclick = async (e) => {
    const btn = e.currentTarget;
    if (!(await mayLeave())) return;
    btn.disabled = true;
    try { await api('/bookings/' + encodeURIComponent(id), { method: 'PUT', body: { status: STEP[k.status][0] } }); toast('შენახულია'); } catch (er) { toast(er.message); }
    if (live()) viewBooking(id);
  };
  const upd = () => {
    const u = units.find((x) => x.id === f.unit_id.value);
    const n = dayDiff(f.start_date.value, f.end_date.value);
    $('#calcd').textContent = u && n > 0 ? `(${n} × ${money(u.daily_rate_minor)} = ${money(n * u.daily_rate_minor)})` : '';
    // A saved booking keeps its price when the days or the unit change (it may be an agreed one): say so and offer the new sum.
    const moved = d && u && n > 0 && (f.unit_id.value !== k.unit_id || n !== c.days);
    const sum = moved ? dec(n * u.daily_rate_minor) : '';
    $('#newp').innerHTML = moved && f.price.value !== sum ? `<div class="card notice">ფასი თავისით არ შეცვლილა. ${n} დღე გამოდის ${money(n * u.daily_rate_minor)} ₾. <button type="button" class="btn ghost small" id="setp">ამ ფასის ჩასმა</button></div>` : '';
    if ($('#setp')) $('#setp').onclick = () => { f.price.value = sum; upd(); f.price.focus(); };
  };
  f.unit_id.onchange = f.start_date.onchange = f.end_date.onchange = upd; upd();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { unit_id: f.unit_id.value, start_date: f.start_date.value, end_date: f.end_date.value, customer_id: f.customer_id.value || null, customer_name: f.customer_name.value, phone: f.phone.value, note: f.note.value };
    if (f.price.value.trim()) body.price = f.price.value.trim();
    if (f.deposit.value.trim()) body.deposit = f.deposit.value.trim();
    if (f.status) body.status = f.status.value;
    try {
      const r = isNew ? await api('/bookings', { method: 'POST', body }) : await api('/bookings/' + encodeURIComponent(id), { method: 'PUT', body });
      toast('შენახულია');
      watched = null;
      if (isNew) location.hash = '#/booking/' + r.booking.id; else viewBooking(id);
    } catch (er) { $('#be').textContent = er.message; }
  };
  const pf = $('#bpf');
  // The amount follows the payment type, so the rent balance is never booked as a deposit by accident.
  if (pf) pf.kind.onchange = () => {
    const v = { rent: c.rent_due, deposit: k.deposit_minor - c.deposit_held, deposit_return: c.deposit_held }[pf.kind.value];
    pf.amount.value = v > 0 ? dec(v) : '';
  };
  if (pf) pf.onsubmit = async (e) => {
    e.preventDefault();
    if (!(await mayLeave())) return;
    const btn = pf.querySelector('button'); btn.disabled = true;
    try {
      await api(`/bookings/${encodeURIComponent(id)}/payments`, { method: 'POST', body: { kind: pf.kind.value, date: pf.date.value, amount: pf.amount.value, account_id: pf.account_id.value } });
      toast('ჩაიწერა'); viewBooking(id);
    } catch (er) { $('#bpe').textContent = er.message; btn.disabled = false; }
  };
}

/* ---------- more / settings ---------- */
async function viewMore() {
  const live = liveCheck();
  if (!isOA()) {
    app.innerHTML = '<h1>მეტი</h1><h2>ქვითრების მიღება</h2><div id="intake"></div>';
    $('#intake').innerHTML = await intakeHtml(false);
    if (live()) bindIntake(false);
    return;
  }
  const { settings } = await api('/settings');
  if (!live()) return;
  const owner = S.me.role === 'owner';
  app.innerHTML = `<h1>მეტი</h1>
    <div class="tiles">
      <a class="card tile" href="#/reports" style="text-decoration:none"><b>ფინანსური ანგარიშგება</b><div class="small muted">მოგება-ზარალი და ბალანსი, ბეჭდვა</div></a>
      <a class="card tile" href="#/trend" style="text-decoration:none"><b>თვეები გვერდიგვერდ</b><div class="small muted">შემოსავალი და ხარჯი კატეგორიებით</div></a>
      <a class="card tile" href="#/forecast" style="text-decoration:none"><b>შემდეგი 30 დღე</b><div class="small muted">რა არის მისაღები და გადასახდელი</div></a>
      <a class="card tile" href="#/close" style="text-decoration:none"><b>თვის დახურვა</b><div class="small muted">რა დარჩა შესამოწმებელი</div></a>
      <a class="card tile" href="#/accounts" style="text-decoration:none"><b>ნაშთები და ანგარიშთა გეგმა</b><div class="small muted">ბალანსი ყველა ანგარიშზე</div></a>
      <a class="card tile" href="#/products" style="text-decoration:none"><b>პროდუქცია</b><div class="small muted">მოდელები, ფასები, თვითღირებულება</div></a>
      <a class="card tile" href="#/parties" style="text-decoration:none"><b>კონტრაგენტები</b><div class="small muted">მომწოდებლები და კლიენტები</div></a>
      <a class="card tile" href="#/bank" style="text-decoration:none"><b>საბანკო ამონაწერი</b><div class="small muted">CSV-ის ატვირთვა და კატეგორიზაცია</div></a>
      <a class="card tile" href="#/recurring" style="text-decoration:none"><b>ყოველთვიური ხარჯები</b><div class="small muted">ქირა, ინტერნეტი, გამოწერები</div></a>
      <a class="card tile" href="#/payroll" style="text-decoration:none"><b>ხელფასი</b><div class="small muted">თანამშრომლები, უწყისი, საშემოსავლო, საპენსიო</div></a>
      <a class="card tile" href="#/reminders" style="text-decoration:none"><b>შეხსენებები</b><div class="small muted">დაზღვევა, ტექდათვალიერება, ზარი მომწოდებელთან</div></a>
      <a class="card tile" href="#/help" style="text-decoration:none"><b>დახმარება</b><div class="small muted">Telegram, ელფოსტა, ბუღალტერი, თვის რუტინა</div></a>
      ${owner ? '<a class="card tile" href="#/users" style="text-decoration:none"><b>მომხმარებლები</b><div class="small muted">ბუღალტერი, თანამშრომლები</div></a>' : ''}
    </div>
    <h2>დღგ</h2><form class="card" id="vf">
      <p class="small muted">დღგ-ის გადამხდელად რეგისტრაციის თარიღი. ამ თარიღიდან იმპორტზე გადახდილი დღგ ჩასათვლელად (1810) აღირიცხება და თვითღირებულებაში აღარ შედის. ცარიელი = ჯერ არ ხართ რეგისტრირებული. ჩათვლის წესები გადაამოწმეთ rs.ge-ზე ან ბუღალტერთან.</p>
      <div class="row"><div><label>რეგისტრაციის თარიღი</label><input type="date" name="date" value="${esc(settings.vat_from || '')}" ${owner ? '' : 'disabled'}></div>
      ${owner ? '<button class="btn">შენახვა</button>' : ''}</div></form>
    <h2>კომპანიის რეკვიზიტები</h2><form class="card" id="cf"><p class="small muted">იბეჭდება ინვოისზე და ქირის დადასტურებაზე.</p>
      <div class="row"><div style="flex:2"><label>დასახელება</label><input name="company_name" value="${esc(settings.company_name || 'Toma Trailers LLC')}" ${owner ? '' : 'disabled'}></div><div><label>საიდენტიფიკაციო კოდი</label><input name="company_code" inputmode="numeric" value="${esc(settings.company_code || '')}" ${owner ? '' : 'disabled'}></div></div>
      <div class="row"><div style="flex:2"><label>მისამართი</label><input name="company_address" value="${esc(settings.company_address || '')}" ${owner ? '' : 'disabled'}></div><div><label>ტელეფონი</label><input name="company_phone" value="${esc(settings.company_phone || '')}" ${owner ? '' : 'disabled'}></div></div>
      <div class="row"><div><label>ბანკი</label><input name="company_bank" value="${esc(settings.company_bank || '')}" ${owner ? '' : 'disabled'}></div><div style="flex:2"><label>IBAN</label><input name="company_iban" value="${esc(settings.company_iban || '')}" placeholder="GE00TB0000000000000000" ${owner ? '' : 'disabled'}></div></div>
      ${owner ? '<p class="err" id="cfe"></p><button class="btn">შენახვა</button>' : ''}</form>
    <h2>ქვითრების მიღება</h2><div id="intake"></div>`;
  $('#intake').innerHTML = await intakeHtml(owner);
  bindIntake(owner);
  const cf = $('#cf');
  if (owner) cf.onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/settings/company', { method: 'PUT', body: Object.fromEntries(new FormData(cf)) }); toast('შენახულია'); viewMore(); } catch (er) { $('#cfe').textContent = er.message; }
  };
  const vf = $('#vf');
  if (owner) vf.onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/settings/vat_from', { method: 'PUT', body: { date: vf.date.value } }); toast('შენახულია'); } catch (er) { say(er.message); }
  };
}

/* ---------- financial statements ---------- */
async function viewReports() {
  const live = liveCheck();
  const t = today();
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const from = q.get('from') || t.slice(0, 4) + '-01-01', to = q.get('to') || t;
  const qs = new URLSearchParams({ from, to });
  const [d, vat, { models }, { units }] = await Promise.all([api('/reports/statements?' + qs), api('/reports/vat?' + qs), api('/reports/models?' + qs), api('/reports/units?' + qs)]);
  if (!live()) return;
  const acc = (x) => `<a href="#/account/${esc(x.code)}?from=${esc(from)}&to=${esc(to)}">${esc(x.code)} ${esc(x.name)}</a>`;
  const rows = (list) => list.map((x) => `<tr><td>${acc(x)}</td><td class="num">${money(x.amount)}</td></tr>`).join('') || '<tr><td class="muted" colspan="2">—</td></tr>';
  const tot = (label, v, cls = '') => `<tr><th>${label}</th><th class="num ${cls}">${money(v)}</th></tr>`;
  const { pl, bs, prev } = d;
  // Both periods side by side: an account used in only one of them still gets its row.
  const both = (a, b) => {
    const m = new Map([...a.map((x) => [x.code, { ...x, was: 0 }])]);
    b.forEach((x) => m.set(x.code, { amount: 0, ...m.get(x.code), code: x.code, name: x.name, was: x.amount }));
    return [...m.values()].sort((x, y) => x.code.localeCompare(y.code)).map((x) => `<tr><td>${acc(x)}</td><td class="num">${money(x.amount)}</td><td class="num muted">${money(x.was)}</td></tr>`).join('') || '<tr><td class="muted" colspan="3">—</td></tr>';
  };
  const tot2 = (label, v, was, cls = '') => `<tr><th>${label}</th><th class="num ${cls}">${money(v)}</th><th class="num">${money(was)}</th></tr>`;
  const delta = pl.profit - prev.profit;
  const diff = bs.assets_total - bs.liabilities_total - bs.equity_total;
  const m = t.slice(0, 7), y = t.slice(0, 4);
  const presets = [['ეს თვე', m + '-01', t], ['წინა თვე', shiftMonth(m, -1) + '-01', new Date(Date.parse(m + '-01') - 864e5).toISOString().slice(0, 10)], ['ეს წელი', y + '-01-01', t], ['წინა წელი', (y - 1) + '-01-01', (y - 1) + '-12-31']];
  app.innerHTML = `<h1>ფინანსური ანგარიშგება</h1>
    <p class="small noprint"><a href="#/trend">თვეები გვერდიგვერდ →</a> · <a href="#/forecast">შემდეგი 30 დღე →</a></p>
    <form class="card row noprint" id="pf"><div><label>დან</label><input type="date" name="from" value="${esc(from)}" required></div><div><label>მდე</label><input type="date" name="to" value="${esc(to)}" required></div>
      <button class="btn">ჩვენება</button><button type="button" class="btn ghost" id="pr">🖨 ბეჭდვა / PDF</button>
      <div class="row" style="flex-basis:100%">${presets.map(([l, a, b]) => `<a class="btn ghost small" href="#/reports?from=${a}&to=${b}">${l}</a>`).join('')}</div></form>
    <p class="small muted">Toma Trailers LLC · ${esc(from)} — ${esc(to)} · ლარში. ანგარიშგება აგებულია აპის ჩანაწერებზე და ოფიციალურ ანგარიშგებას არ ცვლის. ბუღალტერთან გადაამოწმეთ.</p>
    <div class="grid2">
      <div class="card"><h2 style="margin-top:0">მოგება-ზარალი</h2><table>
        <tr><th>შემოსავალი</th><th class="num">ეს პერიოდი</th><th class="num">წინა</th></tr>${both(pl.income, prev.income)}${tot2('შემოსავალი სულ', pl.income_total, prev.income_total)}
        <tr><th colspan="3">ხარჯი</th></tr>${both(pl.expense, prev.expense)}${tot2('ხარჯი სულ', pl.expense_total, prev.expense_total)}
        ${tot2('წმინდა მოგება (ზარალი)', pl.profit, prev.profit, pl.profit < 0 ? 'neg' : 'pos')}</table>
        <p class="small muted">წინა პერიოდი: ${esc(prev.from)} — ${esc(prev.to)}. ${delta ? `შედეგი ${money(Math.abs(delta))} ₾-ით ${delta > 0 ? 'უკეთესია' : 'უარესია'}.` : 'შედეგი იგივეა.'}</p>
        ${pl.income_total ? `<p class="small muted">მოგების მარჟა: ${Math.round((pl.profit / pl.income_total) * 100)}%</p>` : ''}</div>
      <div class="card"><h2 style="margin-top:0">ბალანსი · ${esc(to)}</h2><table>
        <tr><th colspan="2">აქტივები</th></tr>${rows(bs.assets)}${tot('აქტივები სულ', bs.assets_total)}
        <tr><th colspan="2">ვალდებულებები</th></tr>${rows(bs.liabilities)}${tot('ვალდებულებები სულ', bs.liabilities_total)}
        <tr><th colspan="2">კაპიტალი</th></tr>${rows(bs.equity)}<tr><td>გაუნაწილებელი მოგება</td><td class="num">${money(bs.retained)}</td></tr>${tot('კაპიტალი სულ', bs.equity_total)}
        ${tot('ვალდებულებები + კაპიტალი', bs.liabilities_total + bs.equity_total)}</table>
        ${diff ? `<p class="err">ბალანსი არ ემთხვევა: ${money(diff)} ₾</p>` : '<p class="small pos">✓ ბალანსი ემთხვევა</p>'}</div>
    </div>
    ${models.length ? `<div class="card scroll" style="margin:16px 0"><h2 style="margin-top:0">მოგება მოდელების მიხედვით</h2><table class="cards"><tr><th>მოდელი</th><th class="num">მიწოდებული</th><th class="num">შემოსავალი ₾</th><th class="num">თვითღირებულება ₾</th><th class="num">მოგება ₾</th><th class="num">საშუალოდ ერთზე ₾</th></tr>
      ${models.map((m) => `<tr><td>${m.name ? esc(m.name) : 'მოდელის გარეშე'}${m.no_cost ? `<div class="small neg">${m.no_cost} თვითღირებულების გარეშე</div>` : ''}</td><td class="num">${m.units}</td><td class="num">${money(m.net_gel)}</td><td class="num">${money(m.cost_gel)}</td><td class="num ${m.profit_gel < 0 ? 'neg' : 'pos'}">${money(m.profit_gel)}</td><td class="num">${money(Math.round(m.profit_gel / m.units))}</td></tr>`).join('')}</table>
      <p class="small muted">მხოლოდ ამ პერიოდში მიწოდებული გაყიდვები, დღგ-ის გარეშე. საერთო ხარჯები (ქირა, მარკეტინგი, ხელფასი) აქ არ აკლდება.${models.some((m) => m.no_cost) ? ' <a href="#/sales?status=nocost">თვითღირებულების გარეშე მიწოდებული გაყიდვები</a> მოგებას ზრდის: რეალური მოგება ნაკლებია.' : ''}</p></div>` : ''}
    ${units.length ? `<div class="card scroll" style="margin:16px 0"><h2 style="margin-top:0">ქირა ერთეულების მიხედვით</h2><table class="cards"><tr><th>ერთეული</th><th class="num">ჯავშანი</th><th class="num">გაქირავებული დღე</th><th class="num">მიღებული ქირა ₾</th></tr>
      ${units.map((u) => `<tr><td>${esc(u.name)}</td><td class="num">${u.bookings}</td><td class="num">${u.days}</td><td class="num">${money(u.income_gel)}</td></tr>`).join('')}</table>
      <p class="small muted">ქირა ჩათვლილია გადახდის დღით, დღგ-ის და გირაოს გარეშე. დღეები: ამ პერიოდში მოხვედრილი ჯავშნები, გაუქმებულის გარდა.</p></div>` : ''}
    <div class="card"><h2 style="margin-top:0">დღგ პერიოდში</h2><table>
      <tr><td>გადასახდელი დღგ (გაყიდვები)</td><td class="num">${money(vat.output_vat)}</td></tr>
      <tr><td>ჩასათვლელი დღგ (შესყიდვები)</td><td class="num">${money(vat.input_vat)}</td></tr>
      <tr><th>${vat.payable >= 0 ? 'ბიუჯეტში გადასახდელი' : 'ჩასათვლელი სხვაობა'}</th><th class="num">${money(Math.abs(vat.payable))}</th></tr></table>
      <p class="small muted">გამოითვლება ჩანაწერებიდან (ანგარიშები 3410 და 1810). დეკლარაცია rs.ge-ზე ბუღალტერმა გადაამოწმოს.</p></div>`;
  $('#pf').onsubmit = (e) => { e.preventDefault(); const f = e.target; if (f.from.value > f.to.value) return say('„დან“ თარიღი „მდე“-ზე გვიან არის.'); location.hash = `#/reports?from=${f.from.value}&to=${f.to.value}`; };
  $('#pr').onclick = () => print();
}

/* ---------- printable invoice / rental confirmation ---------- */
// What both sides look at when a camper changes hands; the boxes are filled in by hand.
const ACT_ROWS = ['ძარა და საღებავი (ნაკაწრი, ჩაღუნვა)', 'კარი, ფანჯრები, საკეტები', 'განათება და მოხვევის მაჩვენებლები', 'საბურავები და სათადარიგო თვალი', 'საწევი მოწყობილობა და ჯაჭვი', 'შიდა სივრცე და აღჭურვილობა', 'გასაღებები (რაოდენობა)', 'დოკუმენტები'];
function actHtml(head, d, parties) {
  const s = d.sale, k = d.booking, cols = s ? ['შემოწმდა / შენიშვნა'] : ['გატანისას', 'დაბრუნებისას'];
  const who = s ? parties.find((x) => x.id === s.customer_id) : null;
  const info = s ? [['დასახელება', s.title], ['სერიული / VIN', s.serial || '____________________'], ['გაყიდვის ნომერი', s.number]]
    : [['ობიექტი', k.unit_name], ['აღება', k.start_date], ['დაბრუნება', k.end_date], ['გირაო', money(k.deposit_minor) + ' ₾']];
  const sign = (when) => `<p style="margin-top:28px"><b>${when}</b> თარიღი: ____ / ____ / ________</p><div class="row" style="margin-top:20px;justify-content:space-between"><div>ჩააბარა: ____________________</div><div>მიიღო: ____________________</div></div>`;
  return `${head}<div style="text-align:right"><h1 style="margin:0">მიღება-ჩაბარების ფურცელი</h1></div></div>
    <p><b>${s ? 'მყიდველი' : 'მოქირავნე'}:</b> ${esc(s ? who?.name || '____________________' : k.party_name || k.customer_name)}${who?.tax_id ? ' · ს/კ ' + esc(who.tax_id) : ''}${k?.phone ? ' · ' + esc(k.phone) : ''}</p>
    <table>${info.map(([a, b]) => `<tr><td>${a}</td><td>${esc(b)}</td></tr>`).join('')}</table>
    <table class="act"><tr><th>რა შემოწმდა</th>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>${ACT_ROWS.map((r) => `<tr><td>${r}</td>${cols.map(() => '<td></td>').join('')}</tr>`).join('')}</table>
    ${s ? sign('ჩაბარება.') : sign('გატანა.') + sign('დაბრუნება.')}`;
}
async function viewPrint(what, id) {
  const [kind, act] = what.split('-');
  const live = liveCheck();
  const [{ settings: st }, { parties }, d] = await Promise.all([api('/settings'), api('/parties'), api((kind === 'sale' ? '/sales/' : '/bookings/') + encodeURIComponent(id))]);
  if (!live()) return;
  const co = (k) => esc(st['company_' + k] || '');
  const head = `<div class="doc-head"><div><b style="font-size:1.3em">${co('name') || 'Toma Trailers LLC'}</b><div class="small">${co('code') ? 'ს/კ ' + co('code') + '<br>' : ''}${co('address')}${co('phone') ? '<br>' + co('phone') : ''}</div></div>`;
  const bank = st.company_iban ? `<p class="small">გადახდა: ${co('bank')} · IBAN <b>${co('iban')}</b><br>დანიშნულება: ${kind === 'sale' ? 'ინვოისი ' + esc(d.sale.number) : 'ქირა ' + esc(d.booking.start_date)}</p>` : '<p class="small err noprint">ინვოისზე IBAN რომ დაიბეჭდოს, შეავსეთ რეკვიზიტები: „მეტი“ → „კომპანიის რეკვიზიტები“.</p>';
  let body;
  if (act) body = actHtml(head, d, parties);
  else if (kind === 'sale') {
    const { sale: s, calc: c } = d;
    const p = parties.find((x) => x.id === s.customer_id);
    const vat = c.vat_gel > 0, offer = s.status === 'quote';
    body = `${head}<div style="text-align:right"><h1 style="margin:0">${offer ? 'ფასის შეთავაზება' : 'ინვოისი'}</h1><div>№ ${esc(s.number)}</div><div class="small">თარიღი: ${esc(s.date)}</div></div></div>
      <p><b>მყიდველი:</b> ${esc(p?.name || 'მითითებული არ არის')}${p?.tax_id ? ' · ს/კ ' + esc(p.tax_id) : ''}${p?.contact ? '<br>' + esc(p.contact) : ''}</p>
      <table><tr><th>დასახელება</th><th class="num">რაოდ.</th><th class="num">თანხა ${esc(s.currency)}</th></tr>
        <tr><td>${esc(s.title)}${s.serial ? '<br><span class="small">სერიული / VIN: ' + esc(s.serial) + '</span>' : ''}</td><td class="num">1</td><td class="num">${money(s.price_minor)}</td></tr>
        ${vat && s.currency === 'GEL' ? `<tr><td colspan="2" class="num">მ.შ. დღგ 18%</td><td class="num">${money(c.vat_gel)}</td></tr>` : ''}
        <tr><th colspan="2" class="num">სულ</th><th class="num">${money(s.price_minor)}</th></tr>
        ${c.paid_minor ? `<tr><td colspan="2" class="num">გადახდილია</td><td class="num">${money(c.paid_minor)}</td></tr><tr><th colspan="2" class="num">გადასახდელი</th><th class="num">${money(c.balance_minor)}</th></tr>` : ''}</table>
      ${offer ? '' : bank}${vat ? '' : '<p class="small">კომპანია არ არის დღგ-ის გადამხდელი.</p>'}
      ${offer ? '' : '<p class="small muted">ეს დოკუმენტი გადახდის მოთხოვნაა და არ არის საგადასახადო ანგარიშ-ფაქტურა. ანგარიშ-ფაქტურა, საჭიროების შემთხვევაში, rs.ge-ზე გამოიწერება.</p>'}`;
  } else {
    const { booking: k, calc: c } = d;
    body = `${head}<div style="text-align:right"><h1 style="margin:0">ქირის დადასტურება</h1><div class="small">${esc(today())}</div></div></div>
      <p><b>მოქირავნე:</b> ${esc(k.party_name || k.customer_name)}${k.phone ? ' · ' + esc(k.phone) : ''}</p>
      <table><tr><td>ობიექტი</td><td>${esc(k.unit_name)}</td></tr><tr><td>აღება</td><td>${esc(k.start_date)}</td></tr><tr><td>დაბრუნება</td><td>${esc(k.end_date)}</td></tr><tr><td>დღეები</td><td>${c.days}</td></tr>
        <tr><td>ქირა</td><td>${money(k.price_minor)} ₾</td></tr><tr><td>გადახდილი ქირა</td><td>${money(c.rent_paid)} ₾</td></tr><tr><th>დარჩენილი</th><th>${money(c.rent_due)} ₾</th></tr>
        <tr><td>გირაო (დასაბრუნებელი)</td><td>${money(k.deposit_minor)} ₾ · შენახულია ${money(c.deposit_held)} ₾</td></tr></table>
      ${k.note ? `<p class="small">${esc(k.note)}</p>` : ''}${bank}
      <div class="row" style="margin-top:48px;justify-content:space-between"><div>გამქირავებელი: ____________</div><div>მოქირავნე: ____________</div></div>`;
  }
  app.innerHTML = `<div class="noprint row" style="margin-bottom:12px"><a href="#/${kind === 'sale' ? 'sale' : 'booking'}/${esc(id)}">← უკან</a><button class="btn acc" id="pr">🖨 ბეჭდვა / PDF</button>${act ? '<span class="small muted">ეს შესამოწმებელი ფურცელია და არა ხელშეკრულება. ტექსტი იურისტს არ შეუმოწმებია.</span>' : ''}</div><div class="card printdoc">${body}</div>`;
  $('#pr').onclick = () => print();
}

/* ---------- recurring monthly costs ---------- */
async function viewRecurring() {
  const live = liveCheck();
  const [{ items, period }, accs] = await Promise.all([api('/recurring'), accounts()]);
  if (!live()) return;
  const expOpts = accOpts(accs, '', (a) => a.type === 'expense');
  const payOpts = accOpts(accs, '', (a) => isMoney(a) || a.id === 'acc-3110');
  app.innerHTML = `<h1>ყოველთვიური ხარჯები</h1>
    <p class="small muted">ფიქსირებული ხარჯები (ქირა, ინტერნეტი, გამოწერები, დაზღვევა). ყოველ თვეს „მთავარზე“ შეგახსენებთ და ერთი ღილაკით ჩაიწერება. თანხა შეგიძლიათ კონკრეტული თვისთვის შეცვალოთ.</p>
    <div class="list">${items.map((r) => `<div class="card entry ${r.active ? '' : 'rev'}" style="margin-bottom:8px">
      <div class="row" style="justify-content:space-between"><b>${esc(r.name)}</b><span>${money(r.amount_minor)} ₾</span></div>
      <div class="small muted">ყოველი თვის ${r.day} · ${esc(r.exp_code)} ${esc(r.exp_name)} ← ${esc(r.pay_code)} ${esc(r.pay_name)} · ბოლოს: ${esc(r.last_period || '—')}</div>
      <div class="row" style="margin-top:6px">${r.open.map((p) => `<span class="nw"><button class="btn ${p === period ? 'acc' : ''} small" data-post="${esc(r.id)}" data-period="${esc(p)}" data-amt="${dec(r.amount_minor)}">გატარება (${mLabel(p)})</button> <button class="btn ghost small" data-skip="${esc(r.id)}" data-period="${esc(p)}" aria-label="გამოტოვება: ${mLabel(p)}">გამოტოვება</button></span>`).join('')}${r.active && !r.due ? `<span class="pos small">✓ ${r.skipped.includes(period) ? 'ამ თვეს გამოტოვებულია' : 'ამ თვეს გატარებულია'}</span>` : ''}
        ${r.skipped.map((p) => `<button class="btn ghost small" data-unskip="${esc(r.id)}" data-period="${esc(p)}">↩ ${mLabel(p)}: გამოტოვების გაუქმება</button>`).join('')}
        <button class="btn ghost small" data-edit="${esc(r.id)}">შეცვლა</button></div></div>`).join('') || empty('ყოველთვიური ხარჯი ჯერ არ არის', 'დაამატეთ ქვემოთ, მაგალითად ქირა ან ინტერნეტი. ვადის მოახლოებისას „მთავარზე“ შეგახსენებთ.')}</div>
    <h2>დამატება / შეცვლა</h2><form class="card" id="rf"><input type="hidden" name="id">
      <div class="row"><div style="flex:2"><label>დასახელება</label><input name="name" required maxlength="120" placeholder="მაგ. სახელოსნოს ქირა"></div><div><label>თანხა ₾</label><input name="amount" inputmode="decimal" required></div><div><label>რიცხვი (1–28)</label><input name="day" type="number" min="1" max="28" value="1" required></div></div>
      <div class="row"><div><label>ხარჯის სახე</label><select name="expense_account_id">${expOpts}</select></div><div><label>საიდან</label><select name="pay_account_id">${payOpts}</select></div></div>
      <label><input type="checkbox" name="active" checked> აქტიური</label>
      <p class="err" id="rfe"></p><button class="btn">შენახვა</button> <button type="reset" class="btn ghost">გასუფთავება</button></form>`;
  const f = $('#rf');
  app.onclick = async (e) => {
    const t = e.target;
    if (t.dataset.post) {
      const amt = await ask(`თანხა ₾ · ${mLabel(t.dataset.period)}`, { input: { value: t.dataset.amt, mode: 'decimal', required: true }, ok: 'გატარება' });
      if (amt === null) return;
      t.disabled = true;
      try { await api(`/recurring/${encodeURIComponent(t.dataset.post)}/post`, { method: 'POST', body: { amount: amt, period: t.dataset.period } }); toast('გატარებულია'); viewRecurring(); } catch (er) { say(er.message); t.disabled = false; }
    } else if (t.dataset.skip || t.dataset.unskip) {
      if (t.dataset.skip && !(await ask(`${mLabel(t.dataset.period)}: ხარჯი არ ყოფილა? ეს თვე აღარ შეგახსენებთ და ბუღალტერიაში არაფერი ჩაიწერება.`, { ok: 'გამოტოვება' }))) return;
      try { await api(`/recurring/${encodeURIComponent(t.dataset.skip || t.dataset.unskip)}/skip`, { method: 'POST', body: { period: t.dataset.period, undo: !!t.dataset.unskip } }); viewRecurring(); } catch (er) { say(er.message); }
    } else if (t.dataset.edit) {
      const r = items.find((x) => x.id === t.dataset.edit);
      f.id.value = r.id; f.name.value = r.name; f.amount.value = dec(r.amount_minor); f.day.value = r.day;
      f.expense_account_id.value = r.expense_account_id; f.pay_account_id.value = r.pay_account_id; f.active.checked = !!r.active;
      f.scrollIntoView({ behavior: 'smooth' });
    }
  };
  f.onreset = () => { f.id.value = ''; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: f.name.value, amount: f.amount.value, day: Number(f.day.value), expense_account_id: f.expense_account_id.value, pay_account_id: f.pay_account_id.value, active: f.active.checked };
    try {
      if (f.id.value) await api('/recurring/' + encodeURIComponent(f.id.value), { method: 'PUT', body }); else await api('/recurring', { method: 'POST', body });
      toast('შენახულია'); viewRecurring();
    } catch (er) { $('#rfe').textContent = er.message; }
  };
}

/* ---------- help ---------- */
function viewHelp() {
  const step = (items) => `<ol>${items.map((x) => `<li>${x}</li>`).join('')}</ol>`;
  app.innerHTML = `<h1>დახმარება და დაყენება</h1>
    <details class="card" open><summary><b>ყოველთვიური რუტინა</b></summary>${step([
      'ქვითრები ატვირთეთ „შემოსულებში“ (ფოტო, PDF, Telegram, ელფოსტა). AI ამოიკითხავს, თქვენ დაადასტურებთ.',
      '„მთავარზე“ ნახეთ „მისახედი“: ვალები, ქირის დაბრუნება, ხელფასი, ყოველთვიური ხარჯები.',
      'თვის ბოლოს: „მეტი“ → „ხელფასი“ → ახალი უწყისი → დარიცხვა → გაცემა.',
      'შემდეგი თვის 15 რიცხვამდე: საშემოსავლო და საპენსიო გადაიხადეთ და rs.ge-ზე დეკლარაცია ჩააბარეთ (ბუღალტერთან ერთად). აპში დააჭირეთ „საშემოსავლო + საპენსიო გადახდა“.',
      'ბუღალტერს გაუგზავნეთ CSV („მთავარი“ → „ექსპორტი“) ან ანგარიშგება („მეტი“ → „ფინანსური ანგარიშგება“ → ბეჭდვა/PDF).',
      'თვის დასრულების შემდეგ: „მეტი“ → „თვის დახურვა“. აპი გაჩვენებთ, რა დარჩა, და იქვე დახურავთ, რომ ძველი ჩანაწერები შემთხვევით არ შეიცვალოს.',
    ])}</details>
    <details class="card"><summary><b>Telegram ბოტის მიერთება (ერთხელ)</b></summary>${step([
      'Telegram-ში გახსენით <b>@BotFather</b>, გაუგზავნეთ <code>/newbot</code>, მიეცით სახელი და username, რომელიც <code>bot</code>-ით მთავრდება.',
      'BotFather მოგცემთ ტოკენს (token). <b>არავის გაუგზავნოთ, არც ჩატში.</b>',
      'Cloudflare → Workers & Pages → <b>tomatrailers-com</b> → Settings → Variables and Secrets → Add. ტიპი: <b>Secret</b>. სახელი: <code>TELEGRAM_BOT_TOKEN</code>, მნიშვნელობა: ტოკენი.',
      'კიდევ ერთი Secret: <code>TELEGRAM_WEBHOOK_SECRET</code>. მნიშვნელობა: ნებისმიერი გრძელი შემთხვევითი ტექსტი (ლათინური ასოები და ციფრები, 30+ სიმბოლო).',
      'აქ, „მეტი“ → „ქვითრების მიღება“ → <b>ბოტის გააქტიურება</b>.',
      '„დაკავშირების კოდი“ → კოდი გაუგზავნეთ ბოტს. ამის შემდეგ ბოტისთვის გაგზავნილი ფოტო/PDF „შემოსულებში“ ჩავარდება.',
    ])}</details>
    <details class="card"><summary><b>ქვითრები ელფოსტით (ერთხელ)</b></summary>${step([
      'Cloudflare → tomatrailers.com → <b>Email Routing</b> (ახალ მენიუში: Compute → Email Service → Email Routing). თუ ჩართული არ არის, ჩართეთ.',
      'Routing rules → Create address: მისამართი, მაგ. <code>docs</code> (docs@tomatrailers.com), Action: <b>Send to a Worker</b>, Worker: <b>tomatrailers-com</b> → Save.',
      'აქ, „მეტი“ → „ქვითრების მიღება“ → „დაშვებული გამგზავნები“: ჩაწერეთ თქვენი და მომწოდებლების ელფოსტები. სხვებისგან მოსული წერილი არ მიიღება.',
      'გადაამოწმეთ: თქვენი ფოსტიდან გაგზავნეთ ქვითარი docs@tomatrailers.com-ზე და ნახეთ „შემოსულებში“.',
    ])}</details>
    <details class="card"><summary><b>ბუღალტრის ან თანამშრომლის დამატება</b></summary>${step([
      'გაუგზავნეთ ბმული finance.tomatrailers.com. ის აჭერს „შესვლას“ და შედის თავისი ანგარიშით.',
      'მოთხოვნა გამოჩნდება პანელში: <a href="https://auth.tomatrailers.com/panel#asks">auth.tomatrailers.com/panel</a>. აირჩიეთ დონე (<b>ბუღალტერი</b> ყველაფერს ხედავს, დაყენებას ვერ ცვლის; <b>თანამშრომელი</b> მხოლოდ საკუთარ ქვითრებს ტვირთავს) და დააჭირეთ „დაშვებას“.',
      'წვდომის გაუქმება და დონის შეცვლა იმავე პანელშია და მაშინვე მოქმედებს.',
    ])}</details>
    <details class="card"><summary><b>რა უნდა გადაამოწმოს ბუღალტერმა</b></summary>${step([
      'ანგარიშთა გეგმა („მეტი“ → „ნაშთები“) დროებითია. ბუღალტერს შეუძლია ანგარიშების გადარქმევა ან დამატება.',
      'ხელფასის განაკვეთები (20% საშემოსავლო, 2%+2% საპენსიო) საჯარო წყაროებიდანაა აღებული. „ხელფასი“ → „საგადასახადო წესები“: ბუღალტერმა დაადასტუროს ან ახალი თარიღით შეცვალოს.',
      'დღგ: რეგისტრაციის დღიდან ჩაწერეთ თარიღი „მეტი“ → „დღგ“. ამის შემდეგ გაყიდვაზე და ქირაზე 18% დღგ ავტომატურად გამოიყოფა.',
      'აპის ინვოისი არ არის საგადასახადო ანგარიშ-ფაქტურა. ანგარიშ-ფაქტურა rs.ge-ზე გამოიწერება.',
    ])}</details>
    <details class="card"><summary><b>უსაფრთხოება</b></summary>${step([
      'შესვლა მხოლოდ Google-ით შეიძლება და მხოლოდ მათთვის, ვისაც საიტის „ადამიანები“ გვერდზე „ფინანსები“ აქვს მონიშნული.',
      'მონაცემების სარეზერვო ასლი ყოველ ღამე ავტომატურად იქმნება.',
      'ჩანაწერი არასოდეს იშლება: შეცდომისას „შებრუნება“ კეთდება და ყველა ცვლილება ჟურნალში იწერება.',
      'პაროლს, ტოკენს ან API გასაღებს ჩატში ნუ გაუზიარებთ. მხოლოდ Cloudflare-ის Secrets-ში ჩაწერეთ.',
    ])}</details>`;
}

/* ---------- reminders ---------- */
const EVERY = { 0: 'ერთხელ', 1: 'ყოველ თვე', 3: '3 თვეში ერთხელ', 6: '6 თვეში ერთხელ', 12: 'ყოველ წელს' };
async function viewReminders() {
  const live = liveCheck();
  const { reminders, done } = await api('/reminders');
  if (!live()) return;
  app.innerHTML = `<p><a href="#/more">← მეტი</a></p><h1>შეხსენებები</h1>
    <p class="small muted">ვადამდე 7 დღით ადრე „მთავარზე“, „მისახედში“ გამოჩნდება.</p>
    ${reminders.length ? `<div class="card scroll"><table class="cards" id="rl"><tr><th>რა</th><th>როდის</th><th>გამეორება</th><th></th></tr>
      ${reminders.map((r) => `<tr><td>${esc(r.title)}</td><td class="${r.due_date < today() ? 'neg' : ''}">${esc(r.due_date)}</td><td>${EVERY[r.repeat_months]}</td>
        <td><div class="row"><button class="btn small" data-done="${esc(r.id)}">✓ გაკეთდა</button><button class="btn ghost small" data-edit="${esc(r.id)}">შეცვლა</button>${r.repeat_months ? `<button class="btn danger small" data-stop="${esc(r.id)}">შეწყვეტა</button>` : ''}</div></td></tr>`).join('')}</table></div>` : '<p class="muted">შეხსენება ჯერ არ არის. დაამატეთ ქვემოთ.</p>'}
    <h2 id="rt">ახალი შეხსენება</h2><form class="card" id="rf"><input type="hidden" name="id">
      <label>რა უნდა შეგახსენოთ</label><input name="title" required maxlength="200" placeholder="მაგ. კემპერის დაზღვევის განახლება">
      <div class="row"><div><label>თარიღი</label><input type="date" name="due_date" required value="${today()}"></div>
        <div><label>გამეორება</label><select name="repeat_months">${Object.entries(EVERY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
      <p class="err" id="rfe"></p><button class="btn acc">შენახვა</button> <button type="reset" class="btn ghost">გასუფთავება</button></form>
    ${done.length ? `<details class="card" style="margin-top:16px"><summary><b>ბოლოს შესრულებული</b></summary><ul class="plain">${done.map((r) => `<li>✓ ${esc(r.title)} <span class="small muted">${esc(r.due_date)}</span> <button class="btn ghost small" data-reopen="${esc(r.id)}" aria-label="სიაში დაბრუნება: ${esc(r.title)}">↩ სიაში დაბრუნება</button></li>`).join('')}</ul></details>` : ''}`;
  const f = $('#rf'), by = (id) => reminders.find((r) => r.id === id);
  app.onclick = async (e) => {
    const { done: ok, edit, stop, reopen } = e.target.dataset, r = by(ok || edit || stop);
    if (reopen) {
      e.target.disabled = true;
      try { await api(`/reminders/${encodeURIComponent(reopen)}/reopen`, { method: 'POST' }); toast('სიაში დაბრუნდა'); } catch (er) { toast(er.message); }
      if (live()) viewReminders();
      return;
    }
    if (!r) return;
    if (edit) {
      f.id.value = r.id; f.title.value = r.title; f.due_date.value = r.due_date; f.repeat_months.value = r.repeat_months;
      $('#rt').textContent = 'შეცვლა'; f.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (stop && !(await ask('აღარ შეგახსენოთ?'))) return;
    try {
      const { next } = await api(`/reminders/${encodeURIComponent(r.id)}/done`, { method: 'POST', body: { due_date: r.due_date, stop: !!stop } });
      toast(next ? 'შემდეგი: ' + next : 'შესრულებულია');
    } catch (er) { toast(er.message); }
    if (live()) viewReminders();
  };
  f.onreset = () => { f.id.value = ''; $('#rt').textContent = 'ახალი შეხსენება'; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const id = f.id.value, body = { title: f.title.value, due_date: f.due_date.value, repeat_months: Number(f.repeat_months.value) };
    try { await api('/reminders' + (id ? '/' + encodeURIComponent(id) : ''), { method: id ? 'PUT' : 'POST', body }); toast('შენახულია'); if (live()) viewReminders(); } catch (er) { $('#rfe').textContent = er.message; }
  };
}

/* ---------- search ---------- */
async function viewSearch() {
  const q0 = new URLSearchParams(location.hash.split('?')[1] || '').get('q') || '';
  app.innerHTML = `<h1>ძიება</h1><input id="sq" type="search" placeholder="ნომერი, VIN, კლიენტი, ტელეფონი, ქვითარი, შესყიდვა, ნაწილი…" aria-label="ძიება" value="${esc(q0)}" autofocus><div id="sr" style="margin-top:14px"></div>`;
  const inp = $('#sq'), out = $('#sr');
  const group = (title, rows) => rows.length ? `<h2>${title}</h2><div class="card"><ul class="plain">${rows.join('')}</ul></div>` : '';
  const run = async () => {
    const q = inp.value.trim();
    history.replaceState(null, '', '#/search' + (q ? '?q=' + encodeURIComponent(q) : ''));
    if (q.length < 2) { out.innerHTML = ''; return; }
    const my = (run.seq = (run.seq || 0) + 1);
    let r;
    try { r = await api('/search?q=' + encodeURIComponent(q)); } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    if (my !== run.seq) return;
    const a = (href, t, sub) => `<li><a href="${href}">${t}</a>${sub ? `<div class="small muted">${sub}</div>` : ''}</li>`;
    const html = [
      group('გაყიდვები', r.sales.map((s) => a('#/sale/' + esc(s.id), `${esc(s.number)} · ${esc(s.title)}`, `${esc(s.date)}${s.serial ? ' · ' + esc(s.serial) : ''} · ${SSTATUS[s.status] || ''}`))),
      group('ქირა', r.bookings.map((b) => a('#/booking/' + esc(b.id), `${esc(b.customer_name)} · ${esc(b.unit)}`, `${esc(b.start_date)} → ${esc(b.end_date)}${b.phone ? ' · ' + esc(b.phone) : ''}`))),
      group('შესყიდვები', r.purchases.map((p) => a('#/purchase/' + esc(p.id), esc(p.number), `${esc(p.date)}${p.supplier_name ? ' · ' + esc(p.supplier_name) : ''} · ${PSTATUS[p.status] || ''}`))),
      group('წარმოება', r.work_orders.map((w) => a('#/wo/' + esc(w.id), `${esc(w.number)} · ${esc(w.title)}`, `${esc(w.start_date)}${w.serial ? ' · ' + esc(w.serial) : ''} · ${WSTATUS[w.status] || ''}`))),
      group('კონტრაგენტები', r.parties.map((p) => a('#/party/' + esc(p.id), esc(p.name), `${PKIND[p.kind] || ''}${p.tax_id ? ' · ' + esc(p.tax_id) : ''}`))),
      group('ქვითრები', r.documents.map((d) => a('#/doc/' + esc(d.id), esc(d.filename), `${dt(d.created)} · ${esc(STATUS[d.status] || d.status)}`))),
      group('ჩანაწერები', r.entries.map((e) => `<li class="${e.status === 'reversed' ? 'rev' : ''}"><a href="#/entries?${esc(new URLSearchParams({ from: e.date, to: e.date, q: (e.memo || '').slice(0, 100) }))}"><b>${esc(e.date)}</b> ${esc(e.memo)}</a> <span class="small muted">${money(e.total || 0)} ₾</span></li>`)),
      group('თანამშრომლები', r.employees.map((x) => a('#/payroll', esc(x.name), esc(x.position || '')))),
    ].join('');
    out.innerHTML = html || '<p class="muted">ვერაფერი მოიძებნა.</p>';
  };
  let t;
  inp.oninput = () => { clearTimeout(t); t = setTimeout(run, 300); };
  if (q0) run();
}

async function viewParty(id) {
  const live = liveCheck();
  const d = await api(`/parties/${encodeURIComponent(id)}/statement`);
  if (!live()) return;
  const sums = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${money(v)} ${esc(k)}`).join(' · ') || '0';
  const { party: p } = d;
  app.innerHTML = `<p><a href="#/parties">← კონტრაგენტები</a> · <a href="#" id="pr">🖨 ბეჭდვა</a></p>
    <h1>${esc(p.name)}</h1><p class="small muted">${PKIND[p.kind]}${p.tax_id ? ' · ს/კ ' + esc(p.tax_id) : ''}${p.country ? ' · ' + esc(p.country) : ''}${p.contact ? ' · ' + esc(p.contact) : ''}</p>
    <div class="tiles">
      <div class="card tile"><div class="small muted">მას თქვენი მართებს</div><div class="big ${Object.values(d.receivable).some((v) => v > 0) ? 'neg' : ''}">${sums(d.receivable)}</div></div>
      <div class="card tile"><div class="small muted">თქვენ მისი გმართებთ</div><div class="big">${sums(d.payable)}</div></div>
      ${Object.keys(d.deposits).length ? `<div class="card tile"><div class="small muted">გირაო თქვენთან</div><div class="big">${sums(d.deposits)}</div></div>` : ''}
    </div>
    ${d.purchases.length ? `<h2>შესყიდვები</h2><div class="card scroll"><table class="cards"><tr><th>№</th><th>თარიღი</th><th>სტატუსი</th><th class="num">საქონელი</th><th class="num">გადახდილი</th><th class="num">ნაშთი</th></tr>
      ${d.purchases.map((x) => `<tr><td><a href="#/purchase/${esc(x.id)}">${esc(x.number)}</a></td><td>${esc(x.date)}</td><td>${PSTATUS[x.status]}</td><td class="num">${money(x.goods_minor)} ${esc(x.currency)}</td><td class="num">${money(x.paid_minor)}</td><td class="num">${money(x.balance_minor)}</td></tr>`).join('')}</table></div>` : ''}
    ${d.sales.length ? `<h2>გაყიდვები</h2><div class="card scroll"><table class="cards"><tr><th>№</th><th>თარიღი</th><th>სტატუსი</th><th class="num">ფასი</th><th class="num">გადახდილი</th><th class="num">ნაშთი</th></tr>
      ${d.sales.map((x) => `<tr><td><a href="#/sale/${esc(x.id)}">${esc(x.number)}</a> ${esc(x.title)}</td><td>${esc(x.date)}</td><td>${SSTATUS[x.status]}</td><td class="num">${money(x.price_minor)} ${esc(x.currency)}</td><td class="num">${money(x.paid_minor)}</td><td class="num">${money(x.price_minor - x.paid_minor)}</td></tr>`).join('')}</table></div>` : ''}
    ${d.bookings.length ? `<h2>ქირა</h2><div class="card scroll"><table class="cards"><tr><th>ობიექტი</th><th>თარიღები</th><th>სტატუსი</th><th class="num">ქირა ₾</th><th class="num">გადახდილი</th><th class="num">გირაო</th></tr>
      ${d.bookings.map((x) => `<tr><td><a href="#/booking/${esc(x.id)}">${esc(x.unit)}</a></td><td>${esc(x.start_date)} → ${esc(x.end_date)}</td><td>${BSTATUS[x.status]}</td><td class="num">${money(x.price_minor)}</td><td class="num">${money(x.paid_minor)}</td><td class="num">${money(x.deposit_held)}</td></tr>`).join('')}</table></div>` : ''}
    ${!d.purchases.length && !d.sales.length && !d.bookings.length ? '<p class="muted">ამ კონტრაგენტთან ოპერაცია ჯერ არ არის.</p>' : ''}`;
  $('#pr').onclick = (e) => { e.preventDefault(); print(); };
}

/* ---------- bank statement import ---------- */
function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const head = text.split(/\r?\n/, 6).join('\n');
  const delim = [';', '\t', ','].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
function toIsoDate(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
const BANK_TAB = { new: 'დასამუშავებელი', posted: 'ჩაწერილი', ignored: 'გამოტოვებული' };
async function viewBank(tab) {
  tab = BANK_TAB[tab] ? tab : 'new';
  const live = liveCheck();
  const [{ lines, total }, accs] = await Promise.all([api('/bank?status=' + tab), accounts()]);
  if (!live()) return;
  const moneyOpts = accOpts(accs, 'acc-1210', isMoney);
  const catOpts = (l) => `<option value="">— კატეგორია —</option>` + accs.filter((a) => a.active && a.id !== l.account_id).map((a) => `<option value="${esc(a.id)}" ${a.id === l.suggest ? 'selected' : ''}>${esc(a.code)} ${esc(a.name)}</option>`).join('');
  app.innerHTML = `<h1>საბანკო ამონაწერი</h1>
    <details class="card" ${lines.length || tab !== 'new' ? '' : 'open'}><summary><b>ამონაწერის ატვირთვა (CSV)</b></summary>
      <p class="small muted">ინტერნეტბანკიდან ჩამოტვირთეთ ამონაწერი CSV ფორმატში (Excel-ის ფაილი გახსენით და შეინახეთ როგორც „CSV“). ერთი და იგივე ფაილის ხელახლა ატვირთვისას დუბლიკატები არ ჩაიწერება.</p>
      <div class="row"><div><label>ანგარიში</label><select id="bacc">${moneyOpts}</select></div><div><label>ვალუტა</label><select id="bcur">${CUR.map((c) => `<option>${c}</option>`).join('')}</select></div>
        <div><label>ფაილი</label><input type="file" id="bfile" accept=".csv,text/csv,text/plain"></div></div>
      <div id="bmap"></div></details>
    <div class="row" style="margin:14px 0">${Object.entries(BANK_TAB).map(([k, v]) => `<a class="btn ${k === tab ? '' : 'ghost'} small" href="#/bank/${k}">${v}</a>`).join('')}</div>
    ${total > lines.length ? `<p class="small muted">ნაჩვენებია ${lines.length} სტრიქონი ${total}-დან.${tab === 'new' ? ' ამათი დამუშავების შემდეგ განაახლეთ გვერდი.' : ''}</p>` : ''}
    <div class="list">${lines.map((l) => `<div class="card entry" style="margin-bottom:8px" data-id="${esc(l.id)}">
      <div class="row" style="justify-content:space-between"><b>${esc(l.date)}</b><b class="${l.amount_minor < 0 ? 'neg' : 'pos'}">${l.amount_minor < 0 ? '−' : '+'}${money(Math.abs(l.amount_minor))} ${esc(l.currency)}</b></div>
      <div class="small">${esc(l.description) || '<span class="muted">აღწერის გარეშე</span>'}</div><div class="small muted">${esc(l.acc_code)} ${esc(l.acc_name)}</div>
      ${tab === 'new' ? `<div class="row" style="margin-top:8px"><select data-cat aria-label="კატეგორია" style="flex:1;min-width:200px">${catOpts(l)}</select><button class="btn acc small" data-post>ჩაწერა</button><button class="btn ghost small" data-ign>გამოტოვება</button></div>`
        : tab === 'ignored' ? '<button class="btn ghost small" data-back>დაბრუნება</button>' : ''}</div>`).join('') || `<p class="muted">${tab === 'new' ? 'დასამუშავებელი არაფერია. ახალი ამონაწერი ზემოთ ატვირთეთ.' : 'აქ ჯერ არაფერია.'}</p>`}</div>
    ${tab === 'new' && lines.length ? '<p class="small muted">კატეგორია: ხარჯისთვის ხარჯის ანგარიში (მაგ. 7510 მარკეტინგი), შემოსავლისთვის 6110/6120, კლიენტის გადახდისთვის 1410, მომწოდებლისთვის 3110, საკუთარ ანგარიშებს შორის გადარიცხვისთვის მეორე საბანკო ანგარიში. გაყიდვის ან ქირის გადახდა სჯობს თავად გაყიდვის/ჯავშნის გვერდზე ჩაწეროთ და აქ „გამოტოვება“ დააჭიროთ, რომ ორჯერ არ ჩაიწეროს.</p>' : ''}`;
  const syncCur = () => { const a = accs.find((x) => x.id === $('#bacc').value); if (a?.currency) $('#bcur').value = a.currency; };
  $('#bacc').onchange = syncCur; syncCur();
  $('#bfile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const rows = parseCsv(await f.text());
    if (rows.length < 2) { $('#bmap').innerHTML = '<p class="err">ფაილი ცარიელია ან ვერ წავიკითხე.</p>'; return; }
    // The header is the first row that has at least 3 non-empty cells.
    const hi = Math.max(0, rows.findIndex((r) => r.filter((c) => c.trim()).length >= 3));
    const head = rows[hi], data = rows.slice(hi + 1);
    const guess = (re) => head.findIndex((h) => re.test(h));
    const opt = (sel) => `<option value="-1">—</option>` + head.map((h, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(h || 'სვეტი ' + (i + 1))}</option>`).join('');
    $('#bmap').innerHTML = `<p class="small">ნაპოვნია ${data.length} სტრიქონი. მიუთითეთ სვეტები:</p>
      <div class="row"><div><label>თარიღი</label><select id="cdate">${opt(guess(/თარიღ|date|дата/i))}</select></div>
        <div><label>აღწერა</label><select id="cdesc">${opt(guess(/დანიშნ|აღწერ|desc|назнач|details/i))}</select></div></div>
      <div class="row"><div><label>თანხა (+/−) ან</label><select id="camt">${opt(guess(/^(თანხა|amount|сумма)$/i))}</select></div>
        <div><label>შემოსავალი (კრედიტი)</label><select id="cin">${opt(guess(/შემოს|კრედიტ|credit|кредит|^in$/i))}</select></div>
        <div><label>გასავალი (დებეტი)</label><select id="cout">${opt(guess(/გასავ|დებეტ|debit|дебет|^out$/i))}</select></div></div>
      <div id="bprev" class="small"></div><p class="err" id="berr"></p><button class="btn acc" id="bimp">იმპორტი</button>`;
    const build = () => {
      const g = (id) => Number($(id).value);
      const [cd, cs, ca, ci, co] = ['#cdate', '#cdesc', '#camt', '#cin', '#cout'].map(g);
      return data.map((r) => {
        let amount = '';
        if (ca >= 0 && String(r[ca] || '').trim()) amount = r[ca];
        else {
          const inn = parseLocal(r[ci]), out = parseLocal(r[co]);
          if (inn) amount = (inn / 100).toFixed(2); else if (out) amount = '-' + (out / 100).toFixed(2);
        }
        return { date: toIsoDate(r[cd]), amount: String(amount).trim(), description: cs >= 0 ? r[cs] : '' };
      }).filter((x) => x.date && x.amount);
    };
    const prev = () => { const b = build(); $('#bprev').innerHTML = `წაკითხვადი: ${b.length}. პირველი: ` + b.slice(0, 3).map((x) => `${esc(x.date)} ${esc(x.amount)} ${esc(x.description.slice(0, 40))}`).join(' | '); };
    $$('#bmap select').forEach((s) => (s.onchange = prev)); prev();
    $('#bimp').onclick = async () => {
      const rowsOut = build();
      if (!rowsOut.length) { $('#berr').textContent = 'სტრიქონები ვერ წავიკითხე: შეამოწმეთ სვეტები.'; return; }
      $('#bimp').disabled = true;
      try {
        const r = await api('/bank/import', { method: 'POST', body: { account_id: $('#bacc').value, currency: $('#bcur').value, rows: rowsOut } });
        toast(`დაემატა ${r.added}${r.duplicates ? `, დუბლიკატი ${r.duplicates}` : ''}${r.errors.length ? `, შეცდომა ${r.errors.length}` : ''}`);
        viewBank('new');
      } catch (er) { $('#berr').textContent = er.message; $('#bimp').disabled = false; }
    };
  };
  app.onclick = async (e) => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const id = card.dataset.id;
    try {
      if (e.target.matches('[data-post]')) {
        const cat = card.querySelector('[data-cat]').value;
        if (!cat) return say('აირჩიეთ კატეგორია');
        e.target.disabled = true;
        await api(`/bank/${encodeURIComponent(id)}/post`, { method: 'POST', body: { category_id: cat } });
        card.remove(); toast('ჩაიწერა');
      } else if (e.target.matches('[data-ign]') || e.target.matches('[data-back]')) {
        await api(`/bank/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status: e.target.matches('[data-back]') ? 'new' : 'ignored' } });
        card.remove();
      }
    } catch (er) { say(er.message); e.target.disabled = false; }
  };
}

/* ---------- production & stock ---------- */
const WSTATUS = { open: 'მიმდინარე', done: 'დასრულებული', cancelled: 'გაუქმებული' };
async function viewProduction() {
  const live = liveCheck();
  const [{ number: next }, { products }] = await Promise.all([api('/next-number?kind=wo'), api('/products')]);
  if (!live()) return;
  app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>წარმოება</h1><a class="btn ghost" href="#/stock">📦 საწყობი</a></div>
    <p class="small muted">თითო კემპერზე/მისაბმელზე ერთი შეკვეთა. მასალა აიღეთ მიღებული შესყიდვებიდან: ფასი ავტომატურად ითვლება ტრანსპორტისა და ბაჟის ჩათვლით. დასრულების შემდეგ „გაყიდვა“: თვითღირებულება თავად ჩაჯდება.</p>
    <div class="row lbar" id="lbar"></div><div class="list" id="lrows"><p class="muted">იტვირთება…</p></div>
    <h2>ახალი შეკვეთა</h2><form class="card" id="wf">
      <div class="row"><div><label>ნომერი</label><input name="number" required value="${esc(next)}"></div><div style="flex:2"><label>დასახელება</label><input name="title" required placeholder="მაგ. Teardrop 750 #014"></div></div>
      <div class="row"><div><label>მოდელი</label><select name="product_id"><option value="">—</option>${optList(products.filter((p) => p.active))}</select></div><div><label>სერიული / VIN</label><input name="serial"></div><div><label>დაწყება</label><input type="date" name="start_date" value="${today()}" required></div></div>
      <p class="err" id="wfe"></p><button class="btn acc">შექმნა</button></form>`;
  const card = (w) => `<a class="card entry ${w.status === 'cancelled' ? 'rev' : ''}" href="#/wo/${esc(w.id)}" style="display:block;text-decoration:none;margin-bottom:8px">
      <div class="row" style="justify-content:space-between"><b>${esc(w.number)} · ${esc(w.title)}</b><span class="badge">${WSTATUS[w.status]}</span></div>
      <div class="small muted">${esc(w.start_date)}${w.serial ? ' · ' + esc(w.serial) : ''} · მასალა ${money(w.material_gel)} ₾${w.sale_number ? ' · გაყიდვა ' + esc(w.sale_number) : ''}</div></a>`;
  const f = $('#wf');
  f.product_id.onchange = () => { const p = products.find((x) => x.id === f.product_id.value); if (p && !f.title.value) f.title.value = p.name; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/work-orders', { method: 'POST', body: Object.fromEntries(new FormData(f)) }); location.hash = '#/wo/' + r.work_order.id; } catch (er) { $('#wfe').textContent = er.message; }
  };
  await filteredList({ page: 'production', path: '/work-orders', key: 'work_orders', statuses: { unsold: 'მზა, გასაყიდი', ...WSTATUS }, hint: 'ნომერი, დასახელება, VIN…', card,
    none: empty('წარმოებაში ჯერ არაფერია', 'შეავსეთ ფორმა ქვემოთ: ერთი შეკვეთა ერთ კემპერზე ან მისაბმელზე.') });
}

async function viewWorkOrder(id) {
  const live = liveCheck();
  const [v, st, { products }] = await Promise.all([api('/work-orders/' + encodeURIComponent(id)), api('/materials'), api('/products')]);
  if (!live()) return;
  const { work_order: w, materials: mats } = v;
  const open = w.status === 'open';
  const avail = st.items.filter((i) => i.left > 0);
  app.innerHTML = `<p><a href="#/production">← წარმოება</a></p><h1>${esc(w.number)} · ${esc(w.title)} <span class="badge">${WSTATUS[w.status]}</span></h1>
    ${mats.length ? '<p><button class="btn ghost" id="cpw">⧉ ახალი შეკვეთა იმავე ნაწილებით</button></p>' : ''}
    <p class="small muted">${esc(w.start_date)}${w.done_date ? ' → ' + esc(w.done_date) : ''}${w.serial ? ' · ' + esc(w.serial) : ''}${w.product_name ? ' · ' + esc(w.product_name) : ''}${w.sale_number ? ` · <a href="#/sale/${esc(w.sale_id)}">გაყიდვა ${esc(w.sale_number)}</a>` : ''}</p>
    ${v.same?.length ? `<div class="card notice">ეს სერიული ნომერი / VIN სხვა შეკვეთასაც აქვს: ${sameLinks(v.same, 'wo')}. გადაამოწმეთ, შეცდომით ხომ არ განმეორდა.</div>` : ''}
    <div class="tiles"><div class="card tile"><div class="small muted">მასალა</div><div class="big">${money(v.material_gel)} ₾</div></div>
      <div class="card tile"><div class="small muted">შრომა (${w.labor_hours} სთ)</div><div class="big">${money(v.labor_gel)} ₾</div></div>
      <div class="card tile"><div class="small muted">სრული თვითღირებულება</div><div class="big">${money(v.full_cost_gel)} ₾</div></div></div>
    <p class="small muted">ბუღალტერიაში გაყიდვისას მხოლოდ მასალა ჩამოიწერება საწყობიდან. შრომა უკვე ხარჯია ხელფასის უწყისით, ამიტომ აქ მხოლოდ ანალიზისთვის ჩანს.</p>
    <h2>მასალა</h2><div class="card scroll"><table><tr><th>დასახელება</th><th class="num">რაოდ.</th><th class="num">ერთ. ₾</th><th class="num">სულ ₾</th>${open ? '<th></th>' : ''}</tr>
      ${mats.map((m) => `<tr><td>${esc(m.name)}${m.purchase_item_id ? '' : ' <span class="small muted">(ხელით)</span>'}</td><td class="num">${m.qty}</td><td class="num">${money(m.unit_cost_gel)}</td><td class="num">${money(m.total_gel)}</td>${open ? `<td><button class="btn ghost small" data-rm="${m.id}">✕</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="5" class="muted">ჯერ არაფერია.</td></tr>`}</table></div>
    ${open ? `<form class="card row" id="mf"><div style="flex:3;min-width:220px"><label>საწყობიდან</label><select name="purchase_item_id"><option value="">— ხელით ჩაწერა —</option>${avail.map((i) => `<option value="${i.id}">${esc(i.name)} · დარჩა ${i.left} · ${money(i.unit_cost_gel)} ₾ (${esc(i.purchase_number)})</option>`).join('')}</select></div>
        <div><label>რაოდენობა</label><input name="qty" inputmode="decimal" required value="1"></div>
        <div class="manual"><label>დასახელება</label><input name="name"></div><div class="manual"><label>ერთ. ფასი ₾</label><input name="unit_cost" inputmode="decimal"></div>
        <button class="btn">დამატება</button><p class="err" id="mfe" style="flex-basis:100%"></p></form>
      <h2>მონაცემები და შრომა</h2><form class="card" id="hf">
        <div class="row"><div><label>ნომერი</label><input name="number" required value="${esc(w.number)}"></div><div style="flex:2"><label>დასახელება</label><input name="title" required value="${esc(w.title)}"></div></div>
        <div class="row"><div><label>მოდელი</label><select name="product_id"><option value="">—</option>${optList(products.filter((p) => p.active || p.id === w.product_id), w.product_id)}</select></div><div><label>სერიული / VIN</label><input name="serial" value="${esc(w.serial || '')}"></div><div><label>დაწყება</label><input type="date" name="start_date" required value="${esc(w.start_date)}"></div></div>
        <div class="row"><div><label>საათები</label><input name="labor_hours" inputmode="decimal" value="${w.labor_hours}"></div><div><label>საათის ღირებულება ₾</label><input name="labor_rate" inputmode="decimal" value="${dec(w.labor_rate_minor)}"></div>
        <div style="flex:2"><label>შენიშვნა</label><input name="note" value="${esc(w.note)}" maxlength="1000"></div></div><button class="btn ghost">შენახვა</button></form>
      <p><button class="btn acc" id="done">დასრულება</button> <button class="btn ghost" id="cx">გაუქმება</button></p>`
    : w.status === 'done' ? `${w.sale_id ? '' : `<p><a class="btn acc" href="#/sale/new?wo=${esc(w.id)}">გაყიდვა →</a> <button class="btn ghost" id="reop">↩ წარმოებაში დაბრუნება</button></p>`}
      <h2>შესწორება</h2><form class="card" id="hf">
        <div class="row"><div style="flex:2"><label>დასახელება</label><input name="title" required value="${esc(w.title)}"></div><div><label>მოდელი</label><select name="product_id"><option value="">—</option>${optList(products.filter((p) => p.active || p.id === w.product_id), w.product_id)}</select></div></div>
        <div class="row"><div><label>სერიული / VIN</label><input name="serial" value="${esc(w.serial || '')}"></div><div style="flex:2"><label>შენიშვნა</label><input name="note" value="${esc(w.note)}" maxlength="1000"></div></div>
        ${w.sale_id ? `<p class="small muted">გაყიდვას თავისი VIN და დასახელება აქვს: საჭიროების შემთხვევაში <a href="#/sale/${esc(w.sale_id)}">იქაც შეასწორეთ</a>.</p>` : ''}<button class="btn ghost">შენახვა</button></form>` : ''}`;
  const reload = () => viewWorkOrder(id);
  const cpw = $('#cpw');
  if (cpw) cpw.onclick = async () => {
    if (!(await ask('შეიქმნას ახალი შეკვეთა იმავე ნაწილებით? ნაწილები საწყობიდან ჩამოიწერება ახალ შეკვეთაზე.', { ok: 'შექმნა' }))) return;
    try {
      const r = await api(`/work-orders/${encodeURIComponent(id)}/copy`, { method: 'POST', body: {} });
      location.hash = '#/wo/' + r.work_order.id;
      if (r.missing.length) copyText('საწყობში არ გეყოთ', r.missing.map((x) => `${x.name}: ${x.qty}`).join('\n'), 'დანარჩენი ნაწილები ახალ შეკვეთაში უკვე ჩაიწერა.'); else toast('შეკვეთა შეიქმნა');
    } catch (er) { say(er.message); }
  };
  const reop = $('#reop');
  if (reop) reop.onclick = async () => {
    if (!(await mayLeave()) || !(await ask('დავაბრუნო შეკვეთა წარმოებაში? ნაწილების დამატება და მოკლება ისევ შეგეძლებათ. მასალის ფასები ხელახლა დაფიქსირდება, როცა შეკვეთას დაასრულებთ.', { ok: 'კი, წარმოებაში' }))) return;
    try { await api(`/work-orders/${encodeURIComponent(id)}/reopen`, { method: 'POST' }); toast('შეკვეთა ისევ წარმოებაშია'); reload(); } catch (er) { say(er.message); }
  };
  const hf = $('#hf');
  if (hf) {
    watch(hf);
    hf.onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/work-orders/' + encodeURIComponent(id), { method: 'PUT', body: Object.fromEntries(new FormData(hf)) }); toast('შენახულია'); reload(); } catch (er) { say(er.message); }
    };
  }
  const mf = $('#mf');
  if (mf) {
    const toggle = () => $$('.manual', mf).forEach((x) => (x.style.display = mf.purchase_item_id.value ? 'none' : ''));
    mf.purchase_item_id.onchange = toggle; toggle();
    mf.onsubmit = async (e) => {
      e.preventDefault();
      if (!(await mayLeave())) return;
      const body = mf.purchase_item_id.value ? { purchase_item_id: Number(mf.purchase_item_id.value), qty: mf.qty.value } : { name: mf.name.value, unit_cost: mf.unit_cost.value, qty: mf.qty.value };
      try { await api(`/work-orders/${encodeURIComponent(id)}/materials`, { method: 'POST', body }); reload(); } catch (er) { $('#mfe').textContent = er.message; }
    };
    $('#done').onclick = async () => { if (!(await mayLeave()) || !(await ask('დავასრულო? მასალის ფასები დაფიქსირდება.'))) return; try { await api(`/work-orders/${encodeURIComponent(id)}/done`, { method: 'POST', body: {} }); reload(); } catch (er) { say(er.message); } };
    $('#cx').onclick = async () => { if (!(await mayLeave()) || !(await ask('გავაუქმო შეკვეთა? მასალა საწყობში დაბრუნდება.'))) return; try { await api(`/work-orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' }); reload(); } catch (er) { say(er.message); } };
    app.onclick = async (e) => {
      const rm = e.target.dataset.rm;
      if (!rm || !(await mayLeave())) return;
      try { await api(`/work-orders/${encodeURIComponent(id)}/materials/${rm}`, { method: 'DELETE' }); reload(); } catch (er) { say(er.message); }
    };
  }
}

async function viewStock() {
  const live = liveCheck();
  const { items, groups, stock_value_gel } = await api('/materials');
  if (!live()) return;
  const rows = items.filter((i) => i.left > 0);
  app.innerHTML = `<p><a href="#/production">← წარმოება</a></p><h1>საწყობი</h1>
    <p class="small muted">მიღებული შესყიდვების ნაშთი (შესყიდული − წარმოებაში გამოყენებული), ტრანსპორტისა და ბაჟის ჩათვლით. მარაგის ღირებულება: <b>${money(stock_value_gel)} ₾</b>. ფიზიკური ნაშთი პერიოდულად გადათვალეთ და შეადარეთ.</p>
    <div class="card scroll"><table class="cards"><tr><th>მასალა</th><th>შესყიდვა</th><th class="num">შესყიდული</th><th class="num">დარჩა</th><th class="num">ერთ. ₾</th><th class="num">ღირებულება ₾</th></tr>
    ${rows.map((i) => `<tr><td>${esc(i.name)}${i.sku ? ' <span class="small muted">' + esc(i.sku) + '</span>' : ''}</td><td><a href="#/purchase/${esc(i.purchase_id)}">${esc(i.purchase_number)}</a></td><td class="num">${i.qty}</td><td class="num"><b>${i.left}</b></td><td class="num">${money(i.unit_cost_gel)}</td><td class="num">${money(Math.round(i.left * i.unit_cost_gel))}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">საწყობი ცარიელია. ნაწილები აქ გამოჩნდება, როცა <a href="#/purchases">შესყიდვას</a> სტატუსს „მიღებული“ მიანიჭებთ.</td></tr>'}</table></div>
    ${rows.length ? '<p><a class="btn ghost" href="/api/fin/export/stock.csv" download>⬇ დასათვლელი სია (CSV)</a></p>' : ''}
    ${groups.some((g) => g.low) ? '<p><button class="btn ghost" id="buy">📋 შესაძენი ნაწილების სია</button></p>' : ''}
    ${groups.length ? `<h2>როდის შეგახსენოთ შეკვეთა</h2>
    <p class="small muted">ჩაწერეთ მინიმალური რაოდენობა. როცა ნაშთი ამ რიცხვამდე ან ქვემოთ ჩამოვა, „მთავარზე“ შეგახსენებთ. ცარიელი = არ შემახსენო. ერთი და იმავე ნაწილის შესყიდვები კოდით ჯამდება, კოდის გარეშე კი დასახელებით.</p>
    <div class="card scroll"><table class="cards" id="mins"><tr><th>მასალა</th><th class="num">დარჩა სულ</th><th class="num">მინიმუმი</th></tr>
    ${groups.map((g) => `<tr><td>${esc(g.name)}${g.sku ? ' <span class="small muted">' + esc(g.sku) + '</span>' : ''}${g.low ? ' <span class="small neg">მთავრდება</span>' : ''}</td><td class="num">${g.left}</td><td class="num"><input data-key="${esc(g.key)}" aria-label="მინიმუმი: ${esc(g.name)}" inputmode="decimal" value="${g.min_qty ?? ''}" style="width:110px"></td></tr>`).join('')}</table></div>` : ''}`;
  tableFilter([$('table', app), $('#mins')], 'დასახელება, კოდი ან შესყიდვა…');
  if (!groups.length) return;
  const buy = $('#buy');
  if (buy) buy.onclick = () => copyText('შესაძენი ნაწილები', groups.filter((g) => g.low).map((g) => `${g.name}${g.sku ? ' [' + g.sku + ']' : ''}: დარჩა ${g.left}, მინიმუმი ${g.min_qty}`).join('\n'), 'რამდენი შეუკვეთოთ, თქვენ მიუწერეთ.');
  $('#mins').onchange = async (e) => {
    try { await api('/materials/min', { method: 'PUT', body: { key: e.target.dataset.key, min_qty: e.target.value } }); toast('შენახულია'); if (live()) viewStock(); } catch (er) { toast(er.message); }
  };
}

/* ---------- payroll ---------- */
const RULE = { income_tax: 'საშემოსავლო გადასახადი', pension_employee: 'საპენსიო — დასაქმებული', pension_employer: 'საპენსიო — დამსაქმებელი', pension_deductible: 'საპენსიო აკლდება საშემოსავლოს ბაზას' };
const ruleVal = (r) => (r.key === 'pension_deductible' ? (r.value_bp ? 'კი' : 'არა') : r.value_bp / 100 + '%');
async function viewPayroll() {
  const live = liveCheck();
  const [{ employees }, { runs }, { rules }] = await Promise.all([api('/employees'), api('/payroll'), api('/payroll/rules')]);
  if (!live()) return;
  const owner = S.me.role === 'owner';
  const prev = shiftMonth(today().slice(0, 7), -1);
  app.innerHTML = `<h1>ხელფასი</h1>
    <h2>უწყისები (თვეების მიხედვით)</h2>
    <form class="card row" id="nr"><div><label>თვე</label><input type="month" name="period" value="${prev}" required></div><button class="btn acc">+ ახალი უწყისი</button><p class="err" id="nre"></p></form>
    <div class="list">${runs.map((r) => `<a class="card entry" href="#/run/${esc(r.id)}" style="display:block;text-decoration:none;margin-bottom:8px">
      <div class="row" style="justify-content:space-between"><b>${esc(r.period)}</b><span class="badge">${r.status === 'posted' ? 'დარიცხული' : 'მონახაზი'}</span></div>
      <div class="small muted">${r.people} თანამშრომელი · დარიცხული ${money(r.gross)} ₾ · ხელზე ${money(r.net)} ₾${r.status === 'posted' ? ` · ${r.paid_entry_id ? '<span class="pos">გაცემულია</span>' : '<span class="neg">გასაცემია</span>'} · ${r.tax_entry_id ? '<span class="pos">გადასახადი გადახდილია</span>' : '<span class="neg">გადასახადი გადასახდელია</span>'}` : ''}</div></a>`).join('') || '<p class="muted">უწყისი ჯერ არ არის.</p>'}</div>
    <h2>თანამშრომლები</h2>
    <div class="card scroll"><table class="cards"><tr><th>სახელი</th><th>თანამდებობა</th><th class="num">ხელფასი ₾ (დარიცხული)</th><th>საპენსიო</th><th></th></tr>
    ${employees.map((e) => `<tr class="${e.active ? '' : 'rev'}"><td>${esc(e.name)}</td><td>${esc(e.position)}</td><td class="num">${money(e.base_salary_minor)}</td><td>${e.pension ? 'კი' : 'არა'}</td><td><button class="btn ghost small" data-edit="${esc(e.id)}">შეცვლა</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">ჯერ არავინ არის. დაამატეთ ქვემოთ, მერე შექმენით თვის უწყისი.</td></tr>'}</table></div>
    <form class="card" id="ef"><input type="hidden" name="id">
      <div class="row"><div style="flex:2"><label>სახელი, გვარი</label><input name="name" required maxlength="120"></div><div style="flex:2"><label>თანამდებობა</label><input name="position" maxlength="120"></div></div>
      <div class="row"><div><label>პირადი ნომერი</label><input name="personal_id" inputmode="numeric" maxlength="11" pattern="\\d{11}"></div><div><label>ხელფასი ₾ (დარიცხული, გადასახადამდე)</label><input name="salary" inputmode="decimal" required></div><div><label>დაწყების თარიღი</label><input type="date" name="start_date"></div></div>
      <label><input type="checkbox" name="pension" checked> დაგროვებითი პენსიის მონაწილე</label> <label><input type="checkbox" name="active" checked> აქტიური</label>
      <p class="err" id="ee"></p><button class="btn">შენახვა</button> <button type="reset" class="btn ghost">გასუფთავება</button></form>
    <h2>საგადასახადო წესები</h2>
    <p class="small muted">განაკვეთები თარიღით ინახება: კანონი თუ შეიცვლება, დაამატეთ ახალი ჩანაწერი ახალი თარიღით, ძველი თვეები ძველი განაკვეთით დარჩება. საწყისი მნიშვნელობები აღებულია საჯარო წყაროებიდან. გადაამოწმეთ rs.ge-ზე, pensions.ge-ზე ან ბუღალტერთან.</p>
    <div class="card scroll"><table class="cards"><tr><th>წესი</th><th>მოქმედებს</th><th class="num">მნიშვნელობა</th><th>წყარო</th></tr>
    ${rules.map((r) => `<tr><td>${RULE[r.key] || esc(r.key)}</td><td>${esc(r.effective_from)}</td><td class="num">${ruleVal(r)}</td><td class="small">${esc(r.source)}${r.verified_at ? ' · <span class="pos">დადასტურებული</span>' : ''}</td></tr>`).join('')}</table></div>
    ${owner ? `<form class="card" id="rf"><div class="row"><div><label>წესი</label><select name="key">${Object.entries(RULE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div><label>მოქმედებს თარიღიდან</label><input type="date" name="effective_from" required></div><div><label>მნიშვნელობა (% ან 1/0)</label><input name="value" inputmode="decimal" required></div></div>
      <label>წყარო (კანონის მუხლი / ბმული)</label><input name="source" required maxlength="500"><p class="err" id="rfe"></p><button class="btn">დამატება</button></form>` : ''}`;
  $('#nr').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/payroll', { method: 'POST', body: { period: e.target.period.value } }); location.hash = '#/run/' + r.run.id; } catch (er) { $('#nre').textContent = er.message; }
  };
  const f = $('#ef');
  $('table').onclick = (e) => {
    const x = employees.find((y) => y.id === e.target.dataset.edit);
    if (!x) return;
    f.id.value = x.id; f.name.value = x.name; f.position.value = x.position || ''; f.personal_id.value = x.personal_id || ''; f.salary.value = dec(x.base_salary_minor);
    f.start_date.value = x.start_date || ''; f.pension.checked = !!x.pension; f.active.checked = !!x.active;
    f.scrollIntoView({ behavior: 'smooth' });
  };
  f.onreset = () => { f.id.value = ''; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: f.name.value, position: f.position.value, personal_id: f.personal_id.value, salary: f.salary.value, start_date: f.start_date.value, pension: f.pension.checked, active: f.active.checked };
    try {
      if (f.id.value) await api('/employees/' + encodeURIComponent(f.id.value), { method: 'PUT', body }); else await api('/employees', { method: 'POST', body });
      toast('შენახულია'); viewPayroll();
    } catch (er) { $('#ee').textContent = er.message; }
  };
  const rf = $('#rf');
  if (rf) rf.onsubmit = async (e) => {
    e.preventDefault();
    const v = rf.value.value.replace(',', '.');
    try { await api('/payroll/rules', { method: 'POST', body: { key: rf.key.value, effective_from: rf.effective_from.value, value: Number(v), source: rf.source.value } }); toast('შენახულია'); viewPayroll(); } catch (er) { $('#rfe').textContent = er.message; }
  };
}

async function viewRun(id) {
  const live = liveCheck();
  const [v, opts] = await Promise.all([api('/payroll/' + encodeURIComponent(id)), moneyAccountsOpts()]);
  if (!live()) return;
  const { run, lines, totals: t, rules } = v;
  const draft = run.status === 'draft';
  const payForm = (key, title, sum, done) => done ? `<p class="pos">✓ ${title}: ${money(sum)} ₾</p>` : `<form class="card row" data-pay="${key}"><b style="flex-basis:100%">${title}: ${money(sum)} ₾</b>
    <div><label>თარიღი</label><input type="date" name="date" value="${today()}"></div><div><label>საიდან</label><select name="account_id">${opts}</select></div><button class="btn acc">გადახდა</button></form>`;
  app.innerHTML = `<p><a href="#/payroll">← ხელფასი</a></p><h1>უწყისი ${esc(run.period)}</h1>
    <p class="small muted">${draft ? 'მონახაზი: თანხები შეგიძლიათ შეცვალოთ (პრემია, არასრული თვე).' : 'დარიცხულია ' + esc(run.date) + '.'} საშემოსავლო ${rules.income_tax / 100}%, საპენსიო ${rules.pension_employee / 100}% + ${rules.pension_employer / 100}%.</p>
    <div class="card scroll"><table class="cards"><tr><th>თანამშრომელი</th><th class="num">დარიცხული</th><th class="num">საპენსიო ${rules.pension_employee / 100}%</th><th class="num">საშემოსავლო</th><th class="num">ხელზე</th><th class="num">დამსაქმ. საპენსიო</th>${draft ? '<th></th>' : ''}</tr>
    ${lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${draft ? `<input class="num" style="width:110px" data-emp="${esc(l.employee_id)}" value="${dec(l.gross_minor)}" inputmode="decimal">` : money(l.gross_minor)}</td>
      <td class="num">${money(l.pension_ee)}</td><td class="num">${money(l.income_tax)}</td><td class="num"><b>${money(l.net_minor)}</b></td><td class="num">${money(l.pension_er)}</td>${draft ? `<td><button class="btn ghost small" aria-label="ამოღება: ${esc(l.name)}" data-rm="${esc(l.employee_id)}">✕</button></td>` : ''}</tr>`).join('')}
    <tr><th>ჯამი</th><th class="num">${money(t.gross)}</th><th class="num">${money(t.pension_ee)}</th><th class="num">${money(t.income_tax)}</th><th class="num">${money(t.net)}</th><th class="num">${money(t.pension_er)}</th>${draft ? '<th></th>' : ''}</tr></table></div>
    <div class="tiles"><div class="card tile"><div class="small muted">კომპანიის ხარჯი</div><b>${money(t.cost)} ₾</b></div><div class="card tile"><div class="small muted">თანამშრომლებს ხელზე</div><b>${money(t.net)} ₾</b></div><div class="card tile"><div class="small muted">ბიუჯეტს + საპენსიოს</div><b>${money(t.taxes_due)} ₾</b></div></div>
    ${v.missing.length ? `<form class="card row" id="addp"><div style="flex:1 1 220px"><label>უწყისში არ არის</label><select name="employee_id">${v.missing.map((e) => `<option value="${esc(e.id)}">${esc(e.name)} · ${money(e.base_salary_minor)} ₾</option>`).join('')}</select></div><button class="btn">+ დამატება</button></form>` : ''}
    ${draft ? `<p class="err" id="re"></p><div class="row"><button class="btn acc" id="post">დარიცხვა (ჩანაწერის გატარება)</button>${run.paid_entry_id || run.tax_entry_id ? '' : '<button class="btn ghost" id="del">წაშლა</button>'}</div>`
      : `${payForm('pay', 'ხელფასის გაცემა', t.net, run.paid_entry_id)}${payForm('pay-taxes', 'საშემოსავლო + საპენსიო გადახდა', t.taxes_due, run.tax_entry_id)}
         <p class="small muted">საშემოსავლო და საპენსიო გადაიხდება შემდეგი თვის 15 რიცხვამდე და დეკლარირდება rs.ge-ზე (ყოველთვიური საშემოსავლო დეკლარაცია). ვადები გადაამოწმეთ ბუღალტერთან.</p>
         <p class="small muted">შეცდომის შემთხვევაში შეაბრუნეთ შესაბამისი ჩანაწერი „ჩანაწერებში“: უწყისი ისევ მონახაზი გახდება.</p>`}`;
  const reload = () => viewRun(id);
  const addp = $('#addp');
  if (addp) addp.onsubmit = async (e) => {
    e.preventDefault();
    const x = v.missing.find((m) => m.id === addp.employee_id.value);
    try { await api(`/payroll/${encodeURIComponent(id)}/line`, { method: 'PUT', body: { employee_id: x.id, gross: dec(x.base_salary_minor) } }); toast('დაემატა'); reload(); } catch (er) { say(er.message); }
  };
  $$('[data-emp]').forEach((inp) => { inp.onchange = async () => {
    try { await api(`/payroll/${encodeURIComponent(id)}/line`, { method: 'PUT', body: { employee_id: inp.dataset.emp, gross: inp.value } }); reload(); } catch (er) { say(er.message); }
  }; });
  $$('[data-rm]').forEach((b) => { b.onclick = async () => {
    if (!(await ask('ამოვიღო ეს თანამშრომელი ამ უწყისიდან?'))) return;
    try { await api(`/payroll/${encodeURIComponent(id)}/line`, { method: 'PUT', body: { employee_id: b.dataset.rm, remove: true } }); reload(); } catch (er) { say(er.message); }
  }; });
  const post = $('#post');
  if (post) post.onclick = async () => {
    post.disabled = true;
    try { await api(`/payroll/${encodeURIComponent(id)}/post`, { method: 'POST' }); toast('დარიცხულია'); reload(); } catch (er) { $('#re').textContent = er.message; post.disabled = false; }
  };
  const del = $('#del');
  if (del) del.onclick = async () => {
    if (!(await ask('წავშალო მონახაზი?'))) return;
    try { await api('/payroll/' + encodeURIComponent(id), { method: 'DELETE' }); location.hash = '#/payroll'; } catch (er) { say(er.message); }
  };
  $$('[data-pay]').forEach((f) => { f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true;
    try { await api(`/payroll/${encodeURIComponent(id)}/${f.dataset.pay}`, { method: 'POST', body: { date: f.date.value, account_id: f.account_id.value } }); toast('გატარებულია'); reload(); } catch (er) { say(er.message); btn.disabled = false; }
  }; });
}

async function intakeHtml(owner) {
  const [st, ik] = await Promise.all([api('/telegram/status'), owner ? api('/intake') : null]);
  return `<div class="card">
    <b>Telegram</b>
    <p class="small muted">ბოტს გაუგზავნეთ ქვითრის ფოტო ან PDF და შემოსულებში ჩავარდება.</p>
    ${!st.configured ? '<p class="small">ბოტი ჯერ არ არის დაყენებული (მფლობელმა Cloudflare-ში უნდა დაამატოს TELEGRAM_BOT_TOKEN და TELEGRAM_WEBHOOK_SECRET, მერე აქ „ბოტის გააქტიურება“).</p>' : ''}
    ${st.linked ? '<p>✅ თქვენი Telegram დაკავშირებულია. <button class="btn ghost small" id="tgun">გათიშვა</button></p>' : `<button class="btn ghost" id="tgcode" ${st.configured ? '' : 'disabled'}>დაკავშირების კოდი</button><p id="tgout" class="small"></p>`}
    ${owner ? `<p><button class="btn ghost small" id="tgsetup">ბოტის გააქტიურება (webhook)</button> <span id="tgs" class="small muted"></span></p>` : ''}
  </div>
  ${owner ? `<form class="card" id="ef" style="margin-top:10px"><b>ელფოსტა</b>
    <p class="small muted">Cloudflare-ში Email Routing-ით მისამართი (მაგ. docs@tomatrailers.com) გადაამისამართეთ ამ Worker-ზე. მიიღება მხოლოდ ქვემოთ ჩამოთვლილი გამგზავნებისგან; მიმაგრებული ფოტო/PDF შემოსულებში ჩავარდება.</p>
    <label>დაშვებული გამგზავნები (მძიმით)</label><input name="senders" value="${esc(ik.email_senders)}" placeholder="me@gmail.com, supplier@factory.cn">
    <p class="err" id="ee"></p><button class="btn">შენახვა</button></form>` : ''}`;
}
function bindIntake(owner) {
  const code = $('#tgcode');
  if (code) code.onclick = async () => {
    try { const r = await api('/telegram/code', { method: 'POST' }); $('#tgout').innerHTML = `ბოტს გაუგზავნეთ: <b style="font-size:18px">${esc(r.code)}</b> (მოქმედებს ${r.expires_in_min} წთ)`; } catch (e) { $('#tgout').textContent = e.message; }
  };
  const un = $('#tgun');
  if (un) un.onclick = async () => { await api('/telegram/unlink', { method: 'POST' }); viewMore(); };
  const su = $('#tgsetup');
  if (su) su.onclick = async () => {
    try { const r = await api('/telegram/setup', { method: 'POST' }); $('#tgs').textContent = '✅ ' + (r.bot ? '@' + r.bot : 'მზადაა'); } catch (e) { $('#tgs').textContent = e.message; }
  };
  const ef = $('#ef');
  if (ef) ef.onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/intake/email-senders', { method: 'PUT', body: { email_senders: ef.senders.value } }); ef.senders.value = r.email_senders; toast('შენახულია'); } catch (er) { $('#ee').textContent = er.message; }
  };
}

/* ---------- accounts & balances ---------- */
async function viewAccounts() {
  const live = liveCheck();
  const [{ balances, locked_until }, accs] = await Promise.all([api('/balances'), accounts(true)]);
  if (!live()) return;
  const groups = Object.keys(TYPE).map((t) => {
    const rows = balances.filter((b) => b.type === t);
    const sum = rows.reduce((s, b) => s + b.balance_gel, 0);
    return `<tr><th colspan="2">${TYPE[t]}</th><th class="num">${money(['asset', 'expense'].includes(t) ? sum : -sum)}</th><th></th></tr>` + rows.map((b) => `<tr class="${b.active ? '' : 'rev'}">
      <td>${esc(b.code)}</td><td><a href="#/account/${esc(b.code)}">${esc(b.name)}</a></td><td class="num">${money(['asset', 'expense'].includes(t) ? b.balance_gel : -b.balance_gel)}</td>
      <td class="num"><button class="btn ghost small" data-edit="${esc(b.account_id)}">შეცვლა</button></td></tr>`).join('');
  }).join('');
  app.innerHTML = `<h1>ნაშთები ანგარიშებზე</h1>
    <p class="small muted">ლარში. აქტივი/ხარჯი: დებეტი − კრედიტი; დანარჩენი: კრედიტი − დებეტი. ანგარიშთა გეგმა დროებითია და ბუღალტერთან გადასამოწმებელია.</p>
    <div class="card scroll"><table class="tight">${groups}</table></div>
    <h2>ანგარიშის დამატება / შეცვლა</h2><form class="card" id="af"><input type="hidden" name="id">
      <div class="row"><div style="flex:1"><label>კოდი</label><input name="code" required></div><div style="flex:3"><label>სახელი</label><input name="name" required></div>
      <div style="flex:1"><label>ტიპი</label><select name="type">${Object.entries(TYPE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div style="flex:1"><label>ვალუტა</label><select name="currency"><option value="">ნებისმიერი</option>${CUR.map((c) => `<option>${c}</option>`).join('')}</select></div>
      <div><label>აქტიური</label><input type="checkbox" name="active" checked></div></div>
      <p class="err" id="ae"></p><button class="btn">შენახვა</button> <button type="reset" class="btn ghost">გასუფთავება</button></form>
    ${S.me.role === 'owner' ? `<h2>დახურული პერიოდი</h2><form class="card row" id="lf"><div><label>დახურულია ჩათვლით</label><input type="date" name="date" value="${locked_until === '0000-00-00' ? '' : esc(locked_until)}" required></div>
      <button class="btn">დახურვა</button><span class="small muted">ამ თარიღამდე ჩანაწერს ვეღარ დაამატებთ და ვერ შეცვლით.</span></form>` : ''}`;
  const af = $('#af');
  $('table').onclick = (e) => {
    const a = accs.find((x) => x.id === e.target.dataset.edit);
    if (!a) return;
    af.id.value = a.id; af.code.value = a.code; af.name.value = a.name; af.type.value = a.type; af.currency.value = a.currency || ''; af.active.checked = !!a.active;
    af.scrollIntoView({ behavior: 'smooth' });
  };
  af.onreset = () => { af.id.value = ''; };
  af.onsubmit = async (e) => {
    e.preventDefault();
    const body = { code: af.code.value, name: af.name.value, type: af.type.value, currency: af.currency.value || null, active: af.active.checked };
    try {
      if (af.id.value) await api('/accounts/' + encodeURIComponent(af.id.value), { method: 'PUT', body });
      else await api('/accounts', { method: 'POST', body });
      toast('შენახულია'); viewAccounts();
    } catch (er) { $('#ae').textContent = er.message; }
  };
  const lf = $('#lf');
  if (lf) lf.onsubmit = async (e) => {
    e.preventDefault();
    if (!(await ask('დარწმუნებული ხართ? დახურულ პერიოდს ვეღარ შეცვლით.'))) return;
    try { await api('/settings/locked_until', { method: 'PUT', body: { date: lf.date.value } }); toast('პერიოდი დაიხურა'); } catch (er) { say(er.message); }
  };
}

/* ---------- one account in detail ---------- */
async function viewAccount(code) {
  const live = liveCheck();
  const t = today(), q = new URLSearchParams(location.hash.split('?')[1] || '');
  const from = q.get('from') || t.slice(0, 7) + '-01', to = q.get('to') || t;
  const path = encodeURIComponent(code || ''), qs = new URLSearchParams({ from, to });
  const d = await api(`/reports/account/${path}?${qs}`);
  if (!live()) return;
  const a = d.account, m = t.slice(0, 7), y = t.slice(0, 4), link = (f, u) => `#/account/${path}?from=${f}&to=${u}`;
  app.innerHTML = `<p class="noprint"><a href="#/accounts">← ყველა ანგარიში</a></p><h1>${esc(a.code)} ${esc(a.name)}</h1>
    <form class="card row noprint" id="pf"><div><label>დან</label><input type="date" name="from" value="${esc(from)}" required></div><div><label>მდე</label><input type="date" name="to" value="${esc(to)}" required></div>
      <button class="btn">ჩვენება</button><a class="btn ghost" href="/api/fin/export/account/${path}?${esc(qs)}" download>⬇ Excel (CSV)</a>
      <div class="row" style="flex-basis:100%">${[['ეს თვე', m + '-01', t], ['წინა თვე', shiftMonth(m, -1) + '-01', new Date(Date.parse(m + '-01') - 864e5).toISOString().slice(0, 10)], ['ეს წელი', y + '-01-01', t]].map(([l, f, u]) => `<a class="btn ghost small" href="${link(f, u)}">${l}</a>`).join('')}</div></form>
    <div class="tiles" style="margin-top:16px">
      <div class="card tile"><div class="small muted">ნაშთი ${esc(from)}-მდე</div><div class="big">${money(d.opening)} ₾</div></div>
      <div class="card tile"><div class="small muted">${['asset', 'expense'].includes(a.type) ? 'მოიმატა' : 'მოაკლდა'}</div><div class="big">${money(d.debit)} ₾</div></div>
      <div class="card tile"><div class="small muted">${['asset', 'expense'].includes(a.type) ? 'მოაკლდა' : 'მოიმატა'}</div><div class="big">${money(d.credit)} ₾</div></div>
      <div class="card tile"><div class="small muted">ნაშთი ${esc(to)}</div><div class="big ${d.closing < 0 ? 'neg' : ''}">${money(d.closing)} ₾</div></div>
    </div>
    ${d.moves.length ? `<div class="card scroll" style="margin-top:16px"><table class="cards"><tr><th>თარიღი</th><th>აღწერა</th><th class="num">ცვლილება ₾</th><th class="num">ნაშთი ₾</th></tr>
      ${d.moves.map((x) => { const v = (x.debit_gel - x.credit_gel) * (['asset', 'expense'].includes(a.type) ? 1 : -1); return `<tr class="${x.status === 'reversed' || x.reverses_id ? 'rev' : ''}"><td>${esc(x.date)}</td><td><div>${esc(x.memo || '—')}${x.reverses_id ? ' <span class="badge">შებრუნება</span>' : x.status === 'reversed' ? ' <span class="badge">შებრუნებულია</span>' : ''}${x.document_id ? ` <a class="small" href="#/doc/${esc(x.document_id)}">📎</a>` : ''}<div class="small muted">${esc(x.other || '')}${x.currency !== 'GEL' ? ` · ${money(x.amount_minor)} ${esc(x.currency)}` : ''}</div></div></td><td class="num ${v < 0 ? 'neg' : 'pos'}">${v > 0 ? '+' : ''}${money(v)}</td><td class="num">${money(x.balance)}</td></tr>`; }).join('')}</table>
      ${d.total > d.moves.length ? `<p class="small muted">ნაჩვენებია ბოლო ${d.moves.length}, სულ ${d.total}. ყველა ჩანს Excel-ის ფაილში, ან შეამცირეთ პერიოდი.</p>` : ''}</div>`
      : '<p class="muted">ამ პერიოდში მოძრაობა არ ყოფილა.</p>'}`;
  $('#pf').onsubmit = (e) => { e.preventDefault(); const f = e.target; if (f.from.value > f.to.value) return say('„დან“ თარიღი „მდე“-ზე გვიან არის.'); location.hash = link(f.from.value, f.to.value); };
}

/* ---------- months side by side ---------- */
async function viewTrend() {
  const live = liveCheck();
  const n = new URLSearchParams(location.hash.split('?')[1] || '').get('months') === '12' ? 12 : 6;
  const d = await api('/reports/trend?months=' + n);
  if (!live()) return;
  const cur = d.months.length - 1, full = cur; // the current month is not over: averages use the finished ones
  // Months before the first record would pull the average down.
  const first = d.months.findIndex((_, i) => d.income_total[i] || d.expense_total[i]);
  const avg = (v) => (first >= 0 && full > first ? Math.round(v.slice(first, full).reduce((a, b) => a + b, 0) / (full - first)) : null);
  const cells = (v, cls = () => '') => v.map((x) => `<td class="num ${cls(x)}">${x ? money(x) : '<span class="muted">—</span>'}</td>`).join('') + `<td class="num"><b>${avg(v) === null ? '—' : money(avg(v))}</b></td>`;
  const row = (r) => `<tr><td><a href="#/account/${esc(r.code)}?from=${d.months[0]}-01&to=${today()}">${esc(r.code)} ${esc(r.name)}</a></td>${cells(r.values)}</tr>`;
  const head = (t) => `<tr><th>${t}</th><th colspan="${d.months.length + 1}"></th></tr>`;
  app.innerHTML = `<h1>თვეები გვერდიგვერდ</h1>
    <div class="row noprint" style="margin-bottom:12px"><a class="btn ${n === 6 ? '' : 'ghost'}" href="#/trend">6 თვე</a><a class="btn ${n === 12 ? '' : 'ghost'}" href="#/trend?months=12">12 თვე</a><a class="btn ghost" href="/api/fin/export/trend.csv?months=${n}" download>⬇ Excel (CSV)</a></div>
    ${first < 0 ? empty('ამ თვეებში შემოსავალი და ხარჯი არ არის', 'ჩაწერეთ პირველი ხარჯი და აქ თვეების შედარება გამოჩნდება.', '#/quick/expense', '− ხარჯის ჩაწერა') : `<div class="card scroll trendbox"><table class="trend"><tr><th>ლარში</th>${d.months.map((m, i) => `<th class="num">${mLabel(m)}${i === cur ? '*' : ''}</th>`).join('')}<th class="num">საშუალო</th></tr>
      ${head('შემოსავალი')}${d.income.map(row).join('')}<tr><td><b>სულ</b></td>${cells(d.income_total)}</tr>
      ${head('ხარჯი')}${d.expense.map(row).join('')}<tr><td><b>სულ</b></td>${cells(d.expense_total)}</tr>
      <tr><td><b>მოგება (ზარალი)</b></td>${cells(d.profit, (x) => (x < 0 ? 'neg' : x > 0 ? 'pos' : ''))}</tr></table></div>
    <p class="small muted">* მიმდინარე თვე ჯერ არ დასრულებულა და საშუალოში არ ითვლება. საშუალო ითვლება პირველი ჩანაწერის თვიდან.</p>`}`;
  const box = $('.scroll', app);
  if (box) box.scrollLeft = box.scrollWidth; // the newest months first on a phone
}

/* ---------- what is known about the next 30 days ---------- */
const FKIND = { sale: 'გაყიდვა', rent: 'ქირა', deposit: 'გირაოს დაბრუნება', recurring: 'ყოველთვიური', payroll: 'ხელფასი', purchase: 'შესყიდვა', debt: 'ვალი' };
async function viewForecast() {
  const live = liveCheck();
  const d = await api('/reports/forecast');
  if (!live()) return;
  const sums = (o) => Object.entries(o).sort(([a], [b]) => (b === 'GEL') - (a === 'GEL')).map(([k, v]) => `${money(v)} ${k === 'GEL' ? '₾' : esc(k)}`).join(' · ') || '0,00 ₾';
  const list = (rows, none) => rows.length ? `<table class="cards"><tr><th>რა</th><th>როდის</th><th class="num">თანხა</th></tr>${rows.map((x) => `<tr><td><a href="${esc(x.href)}">${esc(x.text)}</a><div class="small muted">${FKIND[x.kind]}</div></td><td>${x.when ? (x.when < d.today ? `<span class="neg">${esc(x.when)}</span>` : esc(x.when)) : '<span class="muted">თარიღი არ არის</span>'}</td><td class="num">${money(x.amount)} ${esc(x.currency)}</td></tr>`).join('')}</table>` : `<p class="muted">${none}</p>`;
  const other = [...new Set([...Object.keys(d.in_total), ...Object.keys(d.out_total)])].some((k) => k !== 'GEL');
  app.innerHTML = `<h1>შემდეგი 30 დღე</h1>
    <p class="small muted">${esc(d.today)} — ${esc(d.until)}. მხოლოდ ის, რაც აპში უკვე წერია. ახალი გაყიდვები და მოულოდნელი ხარჯები აქ არ ჩანს.</p>
    ${d.worst < 0 ? `<div class="card notice"><b class="neg">ფული შეიძლება არ გეყოთ.</b> თუ კლიენტებისგან არაფერი შემოვა და ყველაფერს გადაიხდით, დაგაკლდებათ ${money(-d.worst)} ₾.</div>` : ''}
    <div class="tiles">
      <div class="card tile"><div class="small muted">ფული ახლა</div><div class="big">${money(d.now)} ₾</div></div>
      <div class="card tile"><div class="small muted">მისაღები</div><div class="big">${sums(d.in_total)}</div></div>
      <div class="card tile"><div class="small muted">გადასახდელი</div><div class="big">${sums(d.out_total)}</div></div>
      <div class="card tile"><div class="small muted">დარჩება, თუ არავინ გადაგიხდით</div><div class="big ${d.worst < 0 ? 'neg' : ''}">${money(d.worst)} ₾</div></div>
      <div class="card tile"><div class="small muted">დარჩება, თუ ყველა გადაგიხდით</div><div class="big ${d.best < 0 ? 'neg' : ''}">${money(d.best)} ₾</div></div>
    </div>
    ${other ? '<p class="small muted">უცხოური ვალუტა ცალკე ჩანს და ლარის ნაშთებში არ ითვლება.</p>' : ''}
    <div class="grid2" style="margin-top:16px"><div class="card"><h2 style="margin-top:0">მისაღები</h2>${list(d.ins, 'მისაღები თანხა არ არის.')}</div>
      <div class="card"><h2 style="margin-top:0">გადასახდელი</h2>${list(d.outs, 'გადასახდელი არაფერია.')}</div></div>
    <p class="small muted">სადაც თარიღი არ წერია, თანხა შეიძლება 30 დღეზე გვიანაც მოვიდეს ან გასაცემი გახდეს. ხელფასის უწყისი, რომელიც ჯერ მონახაზია, არ ითვლება.</p>`;
}

/* ---------- users ---------- */
async function viewUsers() {
  const live = liveCheck();
  const [{ users }, { google, panel }] = await Promise.all([api('/users'), signInWay()]);
  if (!live()) return;
  app.innerHTML = `<h1>მომხმარებლები</h1><div class="card scroll"><table class="cards">
    <tr><th>სახელი</th><th>ელფოსტა</th><th>როლი</th><th>AI თანხმობა</th><th>სტატუსი</th><th></th></tr>
    ${users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email) || '—'}</td><td>${ROLE[u.role]}</td><td>${u.ai_consent_at ? '✓ ' + esc(dt(u.ai_consent_at)) : '—'}</td>
      <td>${u.active ? 'აქტიური' : '<span class="muted">გათიშული</span>'}</td><td><button class="btn ghost" data-edit="${esc(u.id)}">შეცვლა</button></td></tr>`).join('')}</table></div>
    ${panel ? `<p>ადამიანს უშვებთ, როლს უცვლით და წვდომას უუქმებთ <a href="${esc(panel)}">საერთო პანელში</a>.</p>` : ''}
    <div id="ub"${panel ? ' hidden' : ''}><h2 id="ft">ახალი მომხმარებელი</h2><form class="card" id="uf"><input type="hidden" name="id">
      <div class="row"><div style="flex:1"><label>სახელი</label><input name="name" required></div>${panel ? '' : `<div style="flex:1"><label>ელფოსტა</label><input name="email" type="email" required></div>
      <div style="flex:1"><label>როლი</label><select name="role">${Object.entries(ROLE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>`}</div>
      ${panel ? '' : google ? '<p class="small muted">პაროლი არ სჭირდება: შევა Google-ით, ამავე ელფოსტით. ადამიანის დამატება უფრო მარტივია <a href="https://tomatrailers.com/people">საიტის „ადამიანები“ გვერდიდან</a>: იქ წვდომასაც აძლევთ და როლსაც ირჩევთ.</p>'
        : '<label>პაროლი (მინ. 10 სიმბოლო; შეცვლისას ცარიელი = არ იცვლება)</label><input name="password" type="password" autocomplete="new-password">'}
      <label class="row"><input type="checkbox" name="ai_consent"> ეთანხმება დოკუმენტების AI-ით (Google Gemini) დამუშავებას</label>
      <label class="row"><input type="checkbox" name="active" checked> აქტიური</label>
      <p class="err" id="ue"></p><button class="btn">შენახვა</button> <button type="reset" class="btn ghost">${panel ? 'დახურვა' : 'ახალი'}</button></form></div>`;
  const uf = $('#uf');
  $('table').onclick = (e) => {
    const u = users.find((x) => x.id === e.target.dataset.edit);
    if (!u) return;
    uf.id.value = u.id; uf.name.value = u.name; if (!panel) { uf.email.value = u.email; uf.role.value = u.role; } if (uf.password) uf.password.value = '';
    uf.ai_consent.checked = !!u.ai_consent_at; uf.active.checked = !!u.active; $('#ft').textContent = 'შეცვლა: ' + u.name; $('#ub').hidden = false;
    uf.scrollIntoView({ behavior: 'smooth' });
  };
  uf.onreset = () => { uf.id.value = ''; $('#ub').hidden = !!panel; $('#ft').textContent = 'ახალი მომხმარებელი'; };
  uf.onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: uf.name.value, ...(!panel && { email: uf.email.value, role: uf.role.value }), ai_consent: uf.ai_consent.checked, active: uf.active.checked };
    if (uf.password?.value) body.password = uf.password.value;
    try {
      if (uf.id.value) await api('/users/' + encodeURIComponent(uf.id.value), { method: 'PUT', body });
      else await api('/users', { method: 'POST', body });
      toast('შენახულია'); viewUsers();
    } catch (er) { $('#ue').textContent = er.message; }
  };
}

/* ---------- closing a month ---------- */
async function viewClose() {
  const live = liveCheck();
  const last = shiftMonth(today().slice(0, 7), -1);
  const month = new URLSearchParams(location.hash.split('?')[1] || '').get('month') || last;
  const d = await api('/reports/month-check?' + new URLSearchParams({ month }));
  if (!live()) return;
  const p = d.payroll, row = (ok, good, bad, href) => `<li>${ok ? `✅ ${good}` : `<a href="${href}">⚠️ ${bad} →</a>`}</li>`;
  const checks = [
    [!d.documents, 'ყველა ქვითარი დამუშავებულია', `დასამუშავებელი ქვითარი: ${d.documents}`, '#/inbox?status=waiting'],
    [!d.bank, 'საბანკო ამონაწერი დამუშავებულია', `დასამუშავებელი საბანკო სტრიქონი: ${d.bank}`, '#/bank'],
    [!d.recurring.length, 'ყოველთვიური ხარჯები ჩაწერილია', `ჩაუწერელი ყოველთვიური ხარჯი: ${esc(d.recurring.join(', '))}`, '#/recurring'],
    [!d.costs.n, 'შესყიდვის ყველა ხარჯი ჟურნალშია', `შესყიდვის ხარჯი, რომელიც ჟურნალში ჯერ არ ჩაწერილა: ${d.costs.n}`, d.costs.purchase ? '#/purchase/' + esc(d.costs.purchase) : '#/purchases?status=unposted'],
    [!d.no_cost, 'ყველა მიწოდებულ გაყიდვას თვითღირებულება აქვს', `თვითღირებულების გარეშე მიწოდებული გაყიდვა: ${d.no_cost}`, '#/sales?status=nocost'],
    ...(d.employees || p ? [[p?.status === 'posted', 'ხელფასი დარიცხულია', p ? 'ხელფასის უწყისი ჯერ მონახაზია' : 'ხელფასის უწყისი შექმნილი არ არის', p ? '#/run/' + esc(p.id) : '#/payroll']] : []),
    ...(p?.status === 'posted' ? [[p.paid && p.taxes, 'ხელფასი და მისი გადასახადები გადახდილია', [!p.paid && 'ხელფასი გასაცემია', !p.taxes && 'საშემოსავლო და საპენსიო გადასახდელია'].filter(Boolean).join(', '), '#/run/' + esc(p.id)]] : []),
    [!d.negative.length, 'არც ერთ ანგარიშზე ფული მინუსში არ არის', `მინუსშია: ${d.negative.map((a) => `${esc(a.code)} ${esc(a.name)} (${money(a.balance)} ₾)`).join(', ')}`, `#/account/${esc(d.negative[0]?.code || '')}?from=${month}-01&to=${d.end}`],
  ];
  const left = checks.filter(([ok]) => !ok).length;
  app.innerHTML = `<h1>თვის დახურვა · ${mLabel(month)}</h1>
    <div class="row" style="margin-bottom:12px"><a class="btn ghost" href="#/close?month=${shiftMonth(month, -1)}">← ${mLabel(shiftMonth(month, -1))}</a>${month < today().slice(0, 7) ? `<a class="btn ghost" href="#/close?month=${shiftMonth(month, 1)}">${mLabel(shiftMonth(month, 1))} →</a>` : ''}</div>
    ${d.locked ? `<div class="card notice">🔒 ეს თვე დახურულია (${esc(d.locked_until)}-ის ჩათვლით).</div>` : ''}
    <div class="card todo"><h2 style="margin-top:0">${left ? `დარჩა ${left}` : 'ყველაფერი წესრიგშია'}</h2><ul>${checks.map((x) => row(...x)).join('')}</ul></div>
    <p class="small muted">ეს სია მხოლოდ იმას ამოწმებს, რაც აპში წერია. თანხების სისწორე და დეკლარაციები ბუღალტერმა გადაამოწმოს. <a href="#/reports?from=${month}-01&to=${d.end}">ანგარიშგება ამ თვეზე →</a></p>
    ${d.locked ? '' : !d.ended ? '<p class="muted">თვე ჯერ არ დასრულებულა, ამიტომ დახურვა ადრეა.</p>' : S.me.role === 'owner' ? '<button class="btn acc" id="lock">🔒 თვის დახურვა</button>' : '<p class="muted">თვეს მფლობელი ხურავს.</p>'}`;
  const b = $('#lock');
  if (b) b.onclick = async () => {
    if (!(await ask(`${left ? `სიაში ჯერ კიდევ ${left} საკითხია. ` : ''}დავხურო ${mLabel(month)}? ${d.end}-ის ჩათვლით ჩანაწერს ვეღარ დაამატებთ და ვერ შეცვლით.`, { ok: 'დახურვა' }))) return;
    try { await api('/settings/locked_until', { method: 'PUT', body: { date: d.end } }); toast('თვე დაიხურა'); if (live()) viewClose(); } catch (er) { say(er.message); }
  };
}

route();
