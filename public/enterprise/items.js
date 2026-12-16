/* Shopping list: filters, scenario sums, one item with its cost and form, exchange rates. */
import { $, app, S, api, esc, gel, plain, today, options, toast, saving } from './ui.js';

const CATEGORY = { weld: 'შედუღება', cut: 'ჭრა', measure: 'ზომვა', hand: 'ხელის ხელსაწყო', ppe: 'დაცვა (PPE)', bench: 'მაგიდა და სადგამი', shelf: 'სტელაჟი', electric: 'ელექტრო', consumable: 'სახარჯი', safety: 'უსაფრთხოება', office: 'ოფისი' };
export const ZONE = { metal: 'რკინა და ჭრა', weld: 'შედუღება', paint: 'საღებავი', plywood: 'ფანერა', shelves: 'სტელაჟები', assembly: 'აწყობა', safety: 'PPE და ჩაქრობა', office: 'ოფისი', gate: 'ჭიშკარი' };
export const SOURCE = { local: 'ადგილობრივი', china: 'ჩინეთი', ukraine: 'უკრაინა', other: 'სხვა' };
export const STATUS = { planned: 'დასაგეგმი', ordered: 'შეკვეთილი', transit: 'გზაში', received: 'მიღებული' };
export const PRICE = { unverified: 'გადასამოწმებელი', verified: 'დადასტურებული' };
export const MISSING = { qty: 'რაოდენობა', price: 'ფასი', rate: 'კურსი', freight: 'ტრანსპორტი', customs: 'ბაჟი', vat: 'დღგ' };
const CUR = { GEL: '₾ ლარი', USD: '$ დოლარი', EUR: '€ ევრო', CNY: '¥ იუანი', UAH: '₴ გრივნა' };
const F = { q: '', zone: '', source: '', status: '', scenario: '100', doubt: '', archived: '' };

export const TIER = { 50: '50 ათასი', 75: '75 ათასი', 100: '100 ათასი' };
export const sum = (total, incomplete) => (incomplete && !total ? 'უცნობია' : (incomplete ? 'მინიმუმ ' : '') + gel(total));
export const doubts = (r) => [r.cost.missing.length && `<span class="tag bad">არასრული: ${r.cost.missing.map((m) => MISSING[m]).join(', ')}</span>`,
  r.price_minor != null && r.price_status === 'unverified' && '<span class="tag warn">ფასი გადასამოწმებელი</span>', r.cost.assumed?.length && r.cost.total > 0 && `<span class="tag warn">საერთო %: ${r.cost.assumed.map((m) => MISSING[m]).join(', ')}</span>`, r.proposed && '<span class="tag">შემოთავაზება</span>'].filter(Boolean).join(' ');
const visible = (r) => !!r.archived === !!F.archived && r.scenario <= Number(F.scenario) && (!F.zone || r.zone === F.zone) && (!F.source || r.source === F.source)
  && (!F.status || r.status === F.status) && (!F.doubt || r.cost.missing.length || r.price_status === 'unverified')
  && (!F.q || `${r.name} ${r.spec} ${r.note}`.toLowerCase().includes(F.q.toLowerCase()));

/** How much of the visible list is bought, on its way, and still to pay. */
function progress(list) {
  const of = (...st) => { const l = list.filter((r) => st.includes(r.status)); return [l.length, sum(l.reduce((s, r) => s + r.cost.total, 0), l.filter((r) => r.cost.missing.length).length)]; };
  const [a, b, c] = [of('received'), of('ordered', 'transit'), of('planned')];
  return `<p class="small muted">მიღებული: ${a[0]} ხაზი${a[0] ? `, ${a[1]}` : ''} · შეკვეთილი და გზაში: ${b[0]}${b[0] ? `, ${b[1]}` : ''} · საყიდელი: ${c[0]}${c[0] ? `, <b>${c[1]}</b>` : ''}</p>`;
}

/** The visible list as a file for Excel: ; and a decimal comma, as Georgian settings expect. */
function download(items) {
  const cell = (v) => { const s = String(v ?? ''), safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s; return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  const head = ['დასახელება', 'სპეციფიკაცია', 'რაოდენობა', 'ერთეული', 'ზონა', 'წყარო', 'ერთეულის ფასი', 'ვალუტა', 'სულ, ₾', 'აკლია', 'ფასის სტატუსი', 'სტატუსი', 'ფასის წყარო'];
  const lines = items.filter(visible).map((r) => [r.name, r.spec, plain(r.qty), r.unit, ZONE[r.zone], SOURCE[r.source], plain(r.price_minor, 100), r.currency, r.cost.missing.length && !r.cost.total ? '' : plain(r.cost.total, 100), r.cost.missing.map((m) => MISSING[m]).join(', '), PRICE[r.price_status], STATUS[r.status], r.price_source]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + [head, ...lines].map((l) => l.map(cell).join(';')).join('\r\n')], { type: 'text/csv' }));
  a.download = `toma-shopping-${today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function rows(items) {
  const list = items.filter(visible), open = list.filter((r) => r.cost.missing.length).length;
  if (!list.length) return '<div class="card"><p class="muted">ამ ფილტრით ნივთი არ არის.</p></div>';
  return `<p><b>${list.length} ხაზი · ${sum(list.reduce((s, r) => s + r.cost.total, 0), open)}</b>${open ? ` <span class="muted">(${open} ხაზს მონაცემი აკლია)</span>` : ''}</p>${progress(list)}
    <div class="card list">${list.map((r) => `<a class="item" href="#/item/${esc(r.id)}">
      <span class="grow"><b>${esc(r.name)}</b><small>${[r.spec, `${plain(r.qty)} ${r.unit}`, ZONE[r.zone], SOURCE[r.source]].filter(Boolean).map(esc).join(' · ')}</small>${doubts(r)}</span>
      <span class="right"><b>${r.cost.total || !r.cost.missing.length ? sum(r.cost.total, r.cost.missing.length) : '—'}</b><span class="tag s-${r.status}">${STATUS[r.status]}</span></span></a>`).join('')}</div>`;
}

export async function viewItems(live) {
  const { items, summary } = await api('/items');
  if (!live()) return;
  const pick = (name, label, map) => `<label>${label}<select name="${name}">${options(map, F[name])}</select></label>`;
  app.innerHTML = `<div class="head"><h1>შესყიდვები</h1><div class="row"><a class="btn ghost" href="#/history">ისტორია</a><button class="btn ghost" id="csv">Excel</button>${S.me.owner ? '<a class="btn" href="#/item/new">ნივთის დამატება</a>' : ''}</div></div>
    <div class="tiles">${[50, 75, 100].map((t) => { const s = summary[t]; return `<div class="card"><small>${t} ათასის სცენარი</small><b class="big">${sum(s.total, s.incomplete)}</b>
      <small>${s.lines} ხაზი · ${s.incomplete} არასრული · ${s.unverified} გადასამოწმებელი</small></div>`; }).join('')}</div>
    <p class="muted">ეს მხოლოდ ნივთებია. ქირა, ხელფასი, მასალა და რეზერვი <a href="#/plan">სცენარებშია</a>.</p>
    <form class="filters" id="filters"><label>ძებნა<input name="q" type="search" value="${esc(F.q)}"></label>
      ${pick('zone', 'ზონა', { '': 'ყველა', ...ZONE })}${pick('source', 'წყარო', { '': 'ყველა', ...SOURCE })}${pick('status', 'სტატუსი', { '': 'ყველა', ...STATUS })}
      ${pick('scenario', 'სცენარი', TIER)}
      <label class="tick"><input type="checkbox" name="doubt"${F.doubt ? ' checked' : ''}> მხოლოდ დასაზუსტებელი</label>
      <label class="tick"><input type="checkbox" name="archived"${F.archived ? ' checked' : ''}> არქივი</label></form>
    <div id="rows">${rows(items)}</div>`;
  $('#csv').onclick = () => download(items);
  const form = $('#filters');
  form.onsubmit = (e) => e.preventDefault();
  form.oninput = () => { for (const k of Object.keys(F)) F[k] = form[k].type === 'checkbox' ? (form[k].checked ? '1' : '') : form[k].value; $('#rows').innerHTML = rows(items); };
}

export function costCard(r) {
  const c = r.cost, line = (k, name, value) => `<dt>${name}</dt><dd>${c.missing.includes(k) ? '<span class="err">უცნობი</span>' : gel(value)}</dd>`;
  const imported = r.source !== 'local';
  const link = /^https?:\/\//i.test(r.price_source) ? `<a href="${esc(r.price_source)}" target="_blank" rel="noopener noreferrer">ფასის წყარო</a>` : esc(r.price_source);
  return `<div class="card"><h2>თვითღირებულება</h2><dl class="kv">${line(c.missing.includes('rate') ? 'rate' : 'price', 'საქონელი', c.goods)}${imported || c.freight ? line('freight', 'ტრანსპორტი', c.freight) : ''}
    ${imported ? line('customs', 'ბაჟი', c.customs) + line('vat', 'დღგ', c.vat) : ''}<dt><b>სულ</b></dt><dd><b>${sum(c.total, c.missing.length)}</b></dd><dt>ერთეულზე</dt><dd>${sum(c.unit, c.missing.length)}</dd></dl>
    ${doubts(r)}<p class="small">${[link, esc(r.price_date || '')].filter(Boolean).join(' · ')}</p>${imported ? '<p class="small muted">ბაჟის და დღგ-ს წესი გადაამოწმეთ ბუღალტერთან ან ბროკერთან.</p>' : ''}</div>`;
}

export const num = 'inputmode="decimal" autocomplete="off"';
export const input = (name, label, value, extra = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
export const select = (name, label, map, value) => `<label>${label}<select name="${name}">${options(map, value)}</select></label>`;
/** The price part, the same for the shopping list and the material lists. */
export const priceFields = (r, freight) => `<h2>ფასი</h2><div class="grid">${select('source', 'წყარო', SOURCE, r.source)}${select('currency', 'ვალუტა', CUR, r.currency)}${input('price', 'ერთეულის ფასი', plain(r.price_minor, 100), num)}
      ${select('price_status', 'ფასის სტატუსი', PRICE, r.price_status)}${input('freight', freight, plain(r.freight_gel, 100), num)}
      <span class="imp">${input('customs', 'ბაჟი, %', plain(r.customs_bp, 100), num)}</span><span class="imp">${input('vat', 'დღგ, %', plain(r.vat_bp, 100), num)}</span>${input('price_date', 'ფასის თარიღი', r.price_date || '', 'type="date"')}</div>
      <p class="small muted">უცნობი ველი ცარიელი დატოვეთ. თუ ნამდვილად ნულია, ჩაწერეთ 0.</p>
      ${input('price_source', 'ფასის წყარო (ბმული ან ვინ თქვა)', r.price_source, 'maxlength="2000"')}`;
/** Customs and VAT mean nothing for a local price. */
export function importOnly(f) {
  f.source.onchange = () => f.querySelectorAll('.imp').forEach((x) => { x.hidden = f.source.value === 'local'; });
  f.source.onchange();
}
export const note = (r) => `<label>შენიშვნა<textarea name="note" rows="3" maxlength="1000">${esc(r.note)}</textarea></label>`;
export const formEnd = (r, isNew) => `<p class="err" role="alert"></p>${S.me.owner ? `<div class="row"><button class="btn">შენახვა</button>${isNew ? '' : `<button type="button" class="btn ghost" id="arch">${r.archived ? 'არქივიდან დაბრუნება' : 'არქივში გადატანა'}</button>`}</div>` : ''}`;
/** Save and archive of one row, the same on every form. */
export function bindForm(f, r, { path, back }) {
  const out = $('.err[role=alert]', f), isNew = !r.id;
  f.onsubmit = (e) => {
    e.preventDefault();
    saving($('button.btn:not([type=button])', f), out, async () => {
      await api(isNew ? path : `${path}/${r.id}`, { method: isNew ? 'POST' : 'PUT', body: { ...Object.fromEntries(new FormData(f)), version: r.version } });
      toast('შენახულია'); location.hash = back;
    });
  };
  if ($('#arch', f)) $('#arch', f).onclick = (e) => saving(e.target, out, async () => {
    await api(`${path}/${r.id}/archive`, { method: 'PUT', body: { version: r.version, archived: !r.archived } });
    toast(r.archived ? 'დაბრუნდა სიაში' : 'არქივშია'); location.hash = back;
  });
}

const EMPTY = { name: '', spec: '', category: 'hand', zone: 'assembly', qty: 1, unit: 'ც', source: 'local', currency: 'GEL', price_status: 'unverified', price_source: '', status: 'planned', scenario: 50, note: '' };
export async function viewItem(live, id) {
  const isNew = id === 'new';
  const r = isNew ? { ...EMPTY, price_date: today() } : (await api('/items')).items.find((x) => x.id === id);
  if (!live()) return;
  if (!r) { app.innerHTML = '<p>ნივთი ვერ მოიძებნა.</p><a href="#/items">შესყიდვებზე დაბრუნება</a>'; return; }
  app.innerHTML = `<a class="back" href="#/items">← შესყიდვები</a><h1>${isNew ? 'ახალი ნივთი' : esc(r.name)}</h1><div class="two">
    <form class="card" id="f"><fieldset${S.me.owner ? '' : ' disabled'}>
      ${input('name', 'დასახელება', r.name, 'required maxlength="160"')}${input('spec', 'სპეციფიკაცია', r.spec, 'maxlength="300"')}
      <div class="grid">${select('category', 'კატეგორია', CATEGORY, r.category)}${select('zone', 'ზონა', ZONE, r.zone)}${input('qty', 'რაოდენობა', plain(r.qty), num + ' required')}${input('unit', 'ერთეული', r.unit, 'required maxlength="20"')}
      ${select('status', 'სტატუსი', STATUS, r.status)}${select('scenario', 'რომელი სცენარიდან', TIER, r.scenario)}</div>
      ${priceFields(r, 'ტრანსპორტი მთელ ხაზზე, ₾')}
      <h2>დამატებით</h2><div class="grid">${input('kw', 'სიმძლავრე, kW', plain(r.kw), num)}${select('phase', 'ფაზა', { '': 'არ ვიცი', 1: '1 ფაზა', 3: '3 ფაზა' }, r.phase)}</div>
      <label class="tick"><input type="checkbox" name="floor"${r.floor ? ' checked' : ''}> იატაკზე დგას (გეგმაზე ჩანს)</label><div class="grid">${input('l_mm', 'სიგრძე, მმ', plain(r.l_mm), num)}${input('w_mm', 'სიგანე, მმ', plain(r.w_mm), num)}</div>
      ${note(r)}${formEnd(r, isNew)}
    </fieldset></form>${isNew ? '' : costCard(r)}</div>`;
  importOnly($('#f'));
  bindForm($('#f'), r, { path: '/items', back: '#/items' });
}

export async function viewRates(live, _, given) {
  const rates = given || (await api('/rates')).rates;
  if (!live()) return;
  const of = (c) => rates.find((r) => r.currency === c);
  app.innerHTML = `<div class="head"><h1>კურსი</h1>${S.me.owner ? '<button class="btn" id="nbg">ეროვნული ბანკიდან განახლება</button>' : ''}</div><p class="err" role="alert"></p>
    <div class="card list">${Object.entries(CUR).filter(([c]) => c !== 'GEL').map(([c, name]) => { const r = of(c); return `<form class="item" data-c="${c}"><span class="grow"><b>${name}</b>
      <small>${r ? `${r.source === 'nbg' ? 'ეროვნული ბანკი' : 'ხელით ჩაწერილი'} · ${esc(r.date)}` : 'კურსი ჯერ არ არის'}</small></span>
      <label>1 ერთეული, ₾<input name="rate" value="${r ? plain(r.rate_micro, 1e6) : ''}" inputmode="decimal" autocomplete="off"${S.me.owner ? '' : ' disabled'}></label>${S.me.owner ? '<button class="btn ghost">შენახვა</button>' : ''}</form>`; }).join('')}</div>
    <p class="muted">კურსი ყოველ დილით თვითონ ახლდება. ხელით ჩაწერილს ავტომატური განახლება არ ცვლის, მხოლოდ ღილაკი. ამ კურსით ითვლება ყველა უცხოური ფასი. ფინანსების აპის კურსს ეს არ ცვლის.</p>`;
  const out = $('.err', app);
  if ($('#nbg')) $('#nbg').onclick = (e) => saving(e.target, out, async () => { const d = await api('/rates/refresh', { method: 'POST', body: {} }); toast('კურსი განახლდა'); await viewRates(live, '', d.rates); });
  app.querySelectorAll('form[data-c]').forEach((f) => { f.onsubmit = (e) => {
    e.preventDefault();
    saving($('button', f), out, async () => { const d = await api('/rates/' + f.dataset.c, { method: 'PUT', body: { rate: f.rate.value } }); toast('შენახულია'); await viewRates(live, '', d.rates); });
  }; });
}
