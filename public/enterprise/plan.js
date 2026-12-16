/* Scenarios side by side, material lists of the products, other costs. All three read the same answer. */
import { $, app, S, api, esc, gel, plain, today, toast, saving } from './ui.js';
import { SOURCE, PRICE, TIER, sum, doubts, costCard, num, input, select, priceFields, importOnly, note, formEnd, bindForm } from './items.js';

const KIND = { once: 'ერთჯერადი', monthly: 'ყოველთვიური', unit: 'ერთეულზე' };
const tick = (name, label, on) => `<label class="tick"><input type="checkbox" name="${name}"${on ? ' checked' : ''}> ${label}</label>`;
const load = () => api('/plan');
const nameOf = (d, id) => d.products.find((p) => p.id === id)?.name || id;

/** What a month brings when everything made is sold. Missing costs make it a maximum. */
function profit(d, p) {
  if (!p.units.length) return '';
  const r = p.profit, most = r?.incomplete ? 'არაუმეტეს ' : '';
  if (!r) return '<h2>მოგება თვეში</h2><p class="muted">გასაყიდი ფასი არ წერია. ჩაწერეთ ქვემოთ, საერთო დაშვებებში.</p>';
  const sign = (v) => (v < 0 ? '−' : '') + gel(Math.abs(v));
  return `<h2>მოგება თვეში</h2><b class="big${r.month < 0 ? ' err' : ''}">${most}${sign(r.month)}</b><small>თუ ყველა გაიყიდა. გადასახადების გარეშე.</small>${r.incomplete ? `<p class="tag bad">ჯერ არ ენდოთ: ${r.incomplete} ხარჯი უცნობია, ნამდვილი მოგება ნაკლები იქნება</p>` : ''}
    ${r.margins.map((m) => `<small>${esc(nameOf(d, m.product))}: ფასი ${gel(m.sale)}, მასალის შემდეგ რჩება ${most}${sign(m.margin)}</small>`).join('')}
    <p class="${r.breakeven === null ? 'err' : ''}">${r.breakeven === null ? 'ამ ფასით მასალის ხარჯიც არ იფარება.' : `თვის ხარჯის დასაფარად ${r.incomplete ? 'მინიმუმ ' : ''}<b>${r.breakeven}</b> ცალი უნდა გაიყიდოს თვეში.`}</p>`;
}

function scenario(d, s) {
  const p = d.plan[s.tier], row = (name, v, t) => `<dt>${name}</dt><dd>${t ? sum(v, t.incomplete) : gel(v)}</dd>`;
  // The known costs are a minimum, so what is left is a maximum.
  const state = p.left < 0 ? ['აკლია', 'მინიმუმ '] : [p.incomplete ? 'ჯერ ცნობილი ხარჯების შემდეგ რჩება' : 'რჩება', 'არაუმეტეს '];
  return `<div class="card"><h2>${TIER[s.tier]} ₾ <span class="tag${s.confirmed ? ' s-received' : ''}">${s.confirmed ? 'დადასტურებული' : 'შემოთავაზება'}</span></h2>
    <small>${state[0]}</small><b class="big${p.left < 0 ? ' err' : ''}">${p.incomplete ? state[1] : ''}${gel(Math.abs(p.left))}</b>
    ${p.incomplete ? `<p class="tag bad">${p.incomplete} ხაზს მონაცემი აკლია, ნამდვილი ხარჯი მეტი იქნება</p>` : ''}
    <dl class="kv">${row('ბიუჯეტი', p.budget)}${row(`ქირა, ${plain(s.rent_months)} თვე`, p.rent)}${row('დეპოზიტი', p.deposit)}${row('ხელსაწყოები', p.tools.total, p.tools)}${row('ერთჯერადი ხარჯები', p.once.total, p.once)}
      ${row(`სხვა თვიური ხარჯი, ${plain(s.rent_months)} თვე`, p.monthly.total, p.monthly)}${row(`მასალის მარაგი, ${plain(s.stock_months)} თვე`, p.stock.total, p.stock)}${row(`რეზერვი ${plain(d.settings.reserve_bp, 100)}%`, p.reserve, p)}
      <dt><b>სულ საჭირო</b></dt><dd><b>${sum(p.need, p.incomplete)}</b></dd></dl>
    <h2>გამოშვება თვეში</h2>${p.units.length ? p.units.map((u) => `<p class="unit"><b>${esc(nameOf(d, u.product))} × ${plain(u.units)}</b><small>ერთის სრული ხარჯი: <b>${sum(u.total, u.incomplete)}</b><br>
      მასალა: ${sum(u.material, u.gaps.material)} · CNC და სხვა: ${sum(u.extra, u.gaps.extra)} · ქირა და თვის ხარჯები: ${sum(u.overhead, u.gaps.overhead)}</small></p>`).join('') : '<p class="muted">გამოშვება ნულია.</p>'}
    ${p.rent_per_unit === null ? '' : `<small>აქედან ქირა ერთეულზე: ${gel(p.rent_per_unit)}</small>`}
    ${profit(d, p)}
    <small>დადგმული სიმძლავრე: ${plain(p.power.kw)} kW${p.power.unknown ? `, ${p.power.unknown} აპარატის kW უცნობია` : ''}${p.power.load === null ? '' : `; ერთდროულად ${plain(p.power.load)} kW`}</small>
    ${S.me.owner ? `<details><summary>შეცვლა და დადასტურება</summary><form data-tier="${s.tier}">${input('budget', 'ბიუჯეტი, ₾', plain(s.budget_minor, 100), num)}<div class="grid">${input('rent_months', 'ქირა, თვე', plain(s.rent_months), num)}${input('stock_months', 'მასალის მარაგი, თვე', plain(s.stock_months), num)}
      ${d.products.map((x) => input('u_' + esc(x.id), esc(x.name) + ', თვეში', plain(s.units[x.id] ?? 0), num)).join('')}</div>${tick('confirmed', 'ამ გამოშვებას ვადასტურებ', s.confirmed)}<p class="err" role="alert"></p><button class="btn">შენახვა</button></form></details>` : ''}</div>`;
}

export async function viewPlan(live) {
  const d = await load();
  if (!live()) return;
  const set = d.settings, byHours = d.scenarios.some((s) => d.plan[s.tier].units.length > 1 && !d.plan[s.tier].by_hours);
  app.innerHTML = `<h1>სცენარები</h1><div class="tiles plan">${d.scenarios.map((s) => scenario(d, s)).join('')}</div>
    ${byHours ? '<p class="muted">თვის ხარჯები პროდუქტებზე თანაბრად იყოფა, რადგან სამუშაო საათები არ წერია. საათები BOM-ის ეკრანზე იწერება.</p>' : ''}
    <p class="muted">kW მხოლოდ ჯამია. კაბელს, ავტომატს და მიერთების სიმძლავრეს ელექტრიკოსი ითვლის.</p>
    <form class="card" id="set"><h2>საერთო დაშვებები</h2><fieldset${S.me.owner ? '' : ' disabled'}><div class="filters">${input('rent', 'ქირა თვეში, ₾', plain(set.rent_minor, 100), num)}${input('deposit_months', 'დეპოზიტი, თვე (გადასამოწმებელი)', plain(set.deposit_months), num)}
      ${input('reserve', 'რეზერვი, %', plain(set.reserve_bp, 100), num)}${input('waste', 'დანაკარგი, %', plain(set.waste_bp, 100), num)}${input('load', 'ერთდროულობა, %', plain(set.load_pct), num)}
      ${d.products.map((p) => input('sale_' + esc(p.id), `${esc(p.name)}: გასაყიდი ფასი დღგ-ს გარეშე, ₾`, plain(set['sale_' + p.id], 100), num)).join('')}</div>
      <h2>იმპორტი, თუ ხაზს თავისი არ უწერია</h2><div class="grid three">${input('imp_freight', 'ტრანსპორტი, საქონლის %', plain(set.imp_freight_bp, 100), num)}${input('imp_customs', 'ბაჟი, %', plain(set.imp_customs_bp, 100), num)}${input('imp_vat', 'დღგ, %', plain(set.imp_vat_bp, 100), num)}</div>
      <p class="small muted">ცარიელი ველი უცნობს ნიშნავს და ხაზები არასრული რჩება. პროცენტები გადამზიდთან და ბროკერთან ან ბუღალტერთან დააზუსტეთ; ნამდვილი თანხა მერე ხაზშივე ჩაწერეთ.</p>
      <p class="err" role="alert"></p>${S.me.owner ? '<button class="btn">შენახვა</button>' : ''}</fieldset></form>`;
  const put = (f, path, body) => { f.onsubmit = (e) => { e.preventDefault(); saving($('button', f), $('.err', f), async () => { await api(path, { method: 'PUT', body: body(Object.fromEntries(new FormData(f))) }); toast('შენახულია'); await viewPlan(live); }); }; };
  put($('#set'), '/settings', (b) => b);
  app.querySelectorAll('form[data-tier]').forEach((f) => {
    const s = d.scenarios.find((x) => x.tier === Number(f.dataset.tier));
    put(f, '/scenarios/' + s.tier, (b) => ({ ...b, version: s.version, units: Object.fromEntries(d.products.map((x) => [x.id, b['u_' + x.id]])) }));
  });
}

const B = { product: '', doubt: false, archived: false };
const isOption = (v) => v.startsWith('ოფც');
export async function viewBom(live, id) {
  const d = await load();
  if (!live()) return;
  const p = d.products.find((x) => x.id === (id || B.product)) || d.products[0];
  B.product = p.id;
  const all = d.bom.filter((l) => l.product === p.id), variants = [...new Set(all.map((l) => l.variant).filter(Boolean))];
  const on = (l) => !l.archived && (!l.variant || p.variants.includes(l.variant));
  const mine = all.filter(on), open = mine.filter((l) => l.cost.missing.length).length;
  const list = all.filter((l) => !!l.archived === B.archived && (!B.doubt || l.cost.missing.length || l.price_status === 'unverified'));
  const base = variants.filter((v) => !isOption(v)), dis = S.me.owner ? '' : ' disabled';
  app.innerHTML = `<div class="head"><h1>BOM: მასალა ერთ ცალზე</h1>${S.me.owner ? '<a class="btn" href="#/line/new">ხაზის დამატება</a>' : ''}</div>
    <div class="row tabs">${d.products.map((x) => `<button class="btn${x.id === p.id ? '' : ' ghost'}" data-p="${esc(x.id)}" aria-pressed="${x.id === p.id}">${esc(x.name)}</button>`).join('')}</div>
    <div class="two"><div class="card"><small>მასალა ერთ ცალზე, დანაკარგით</small><b class="big">${sum(mine.reduce((t, l) => t + l.cost.total, 0), open || !mine.length)}</b>
      <small>${mine.length} ხაზი · ${open} არასრული · ${mine.filter((l) => l.approx).length} დაახლოებითი რაოდენობით</small></div>
    <form class="card" id="prod"><fieldset${dis}>${base.length ? `<small>ძირითადი ვერსია</small><div class="opts">${base.map((v) => `<label class="tick"><input type="radio" name="base" value="${esc(v)}"${p.variants.includes(v) ? ' checked' : ''}> ${esc(v)}</label>`).join('')}</div><small>ოფციები</small>` : ''}
      <div class="opts">${variants.filter(isOption).map((v) => `<label class="tick"><input type="checkbox" name="opt" value="${esc(v)}"${p.variants.includes(v) ? ' checked' : ''}> ${esc(v.replace(/^ოფც:\s*/, ''))}</label>`).join('')}</div>
      ${input('hours', 'სამუშაო საათები ერთ ცალზე', plain(p.hours), num)}<div class="grid">${input('l_mm', 'საერთო სიგრძე, მმ', plain(p.l_mm), num)}${input('w_mm', 'საერთო სიგანე, მმ', plain(p.w_mm), num)}</div><p class="err" role="alert"></p>${S.me.owner ? '<button class="btn ghost">შენახვა</button>' : ''}</fieldset></form></div>
    <form class="row" id="show">${tick('doubt', 'მხოლოდ დასაზუსტებელი', B.doubt)}${tick('archived', 'არქივი', B.archived)}</form>
    ${list.length ? [...new Set(list.map((l) => l.grp))].map((g) => `<h2>${esc(g)}</h2><div class="card list">${list.filter((l) => l.grp === g).map((l) => `<a class="item${on(l) || l.archived ? '' : ' off'}" href="#/line/${esc(l.id)}"><span class="grow"><b>${esc(l.name)}</b>
      <small>${[l.spec, l.qty === null ? '' : `${l.approx ? '≈ ' : ''}${plain(l.qty)} ${l.unit}`, SOURCE[l.source]].filter(Boolean).map(esc).join(' · ')}</small>${doubts(l)}${l.variant ? ` <span class="tag">${esc(l.variant)}${on(l) || l.archived ? '' : ', არ ითვლება'}</span>` : ''}</span>
      <span class="right"><b>${l.cost.total || !l.cost.missing.length ? sum(l.cost.total, l.cost.missing.length) : '—'}</b></span></a>`).join('')}</div>`).join('') : '<div class="card"><p class="muted">ხაზი არ არის.</p></div>'}`;
  app.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { B.product = b.dataset.p; viewBom(live); }; });
  $('#show').onchange = () => { B.doubt = $('#show').doubt.checked; B.archived = $('#show').archived.checked; viewBom(live); };
  const f = $('#prod');
  f.onsubmit = (e) => { e.preventDefault(); saving($('button', f), $('.err', f), async () => {
    const v = new FormData(f);
    await api('/products/' + p.id, { method: 'PUT', body: { version: p.version, hours: v.get('hours'), l_mm: v.get('l_mm'), w_mm: v.get('w_mm'), variants: [...v.getAll('base'), ...v.getAll('opt')] } });
    toast('შენახულია'); await viewBom(live);
  }); };
}

export async function viewLine(live, id) {
  const d = await load();
  if (!live()) return;
  const isNew = id === 'new', product = B.product || d.products[0].id;
  const r = isNew ? { product, grp: '', name: '', spec: '', variant: '', unit: 'ც', whole: 1, waste: 0, approx: 1, source: 'local', currency: 'GEL', price_status: 'unverified', price_source: '', price_date: today(), note: '' } : d.bom.find((x) => x.id === id);
  if (!r) { app.innerHTML = '<p>ხაზი ვერ მოიძებნა.</p><a href="#/bom">BOM-ზე დაბრუნება</a>'; return; }
  const known = (k) => [...new Set(d.bom.filter((l) => l.product === r.product).map((l) => l[k]).filter(Boolean))].map((v) => `<option value="${esc(v)}">`).join('');
  app.innerHTML = `<a class="back" href="#/bom">← BOM</a><h1>${isNew ? 'ახალი ხაზი' : esc(r.name)}</h1><div class="two"><form class="card" id="f"><fieldset${S.me.owner ? '' : ' disabled'}>
      ${input('name', 'დასახელება', r.name, 'required maxlength="160"')}${input('spec', 'სპეციფიკაცია', r.spec, 'maxlength="300"')}
      <div class="grid">${select('product', 'პროდუქტი', Object.fromEntries(d.products.map((p) => [p.id, p.name])), r.product)}${input('grp', 'ჯგუფი', r.grp, 'required maxlength="80" list="grps"')}${input('variant', 'ვერსია (ცარიელი = ყველა)', r.variant, 'maxlength="40" list="vars"')}
      ${input('qty', 'რაოდენობა ერთ ცალზე', plain(r.qty), num)}${input('unit', 'ერთეული', r.unit, 'required maxlength="20"')}</div><datalist id="grps">${known('grp')}</datalist><datalist id="vars">${known('variant')}</datalist>
      ${tick('approx', 'რაოდენობა დაახლოებითია', r.approx)}${tick('whole', 'მხოლოდ მთელ ცალობით იყიდება', r.whole)}${tick('waste', 'ემატება დანაკარგის პროცენტი', r.waste)}
      ${priceFields(r, 'ტრანსპორტი ერთ მისაბმელზე, ₾')}${note(r)}${formEnd(r, isNew)}
    </fieldset></form>${isNew ? '' : costCard(r)}</div>`;
  importOnly($('#f'));
  bindForm($('#f'), r, { path: '/bom', back: '#/bom' });
}

export async function viewCosts(live) {
  const d = await load();
  if (!live()) return;
  const line = (c) => `<a class="item" href="#/cost/${esc(c.id)}"><span class="grow"><b>${esc(c.name)}</b><small>${[`${TIER[c.scenario]}-დან`, c.product && nameOf(d, c.product), c.note].filter(Boolean).map(esc).join(' · ')}</small>
    ${c.amount_minor === null ? '<span class="tag bad">თანხა უცნობია</span>' : c.price_status === 'unverified' ? '<span class="tag warn">გადასამოწმებელი</span>' : ''}</span><span class="right"><b>${c.amount_minor === null ? '—' : gel(c.amount_minor)}</b></span></a>`;
  const part = (title, list) => (list.length ? `<h2>${title}</h2><div class="card list">${list.map(line).join('')}</div>` : '');
  const now = d.costs.filter((c) => !c.archived);
  app.innerHTML = `<div class="head"><h1>ხარჯები</h1>${S.me.owner ? '<a class="btn" href="#/cost/new">ხარჯის დამატება</a>' : ''}</div>
    <p class="muted">ქირა, დეპოზიტი და რეზერვი <a href="#/plan">სცენარებშია</a>. სერტიფიკაციის ხარჯები დადასტურებული არ არის.</p>
    ${Object.entries(KIND).map(([k, t]) => part(t, now.filter((c) => c.kind === k))).join('')}${part('არქივი', d.costs.filter((c) => c.archived))}`;
}

export async function viewCost(live, id) {
  const d = await load();
  if (!live()) return;
  const isNew = id === 'new', r = isNew ? { name: '', kind: 'monthly', product: '', scenario: 50, price_status: 'unverified', note: '' } : d.costs.find((x) => x.id === id);
  if (!r) { app.innerHTML = '<p>ხარჯი ვერ მოიძებნა.</p><a href="#/costs">ხარჯებზე დაბრუნება</a>'; return; }
  app.innerHTML = `<a class="back" href="#/costs">← ხარჯები</a><h1>${isNew ? 'ახალი ხარჯი' : esc(r.name)}</h1><form class="card" id="f"><fieldset${S.me.owner ? '' : ' disabled'}>${input('name', 'დასახელება', r.name, 'required maxlength="160"')}
    <div class="grid">${select('kind', 'ტიპი', KIND, r.kind)}${input('amount', 'თანხა, ₾', plain(r.amount_minor, 100), num)}${select('scenario', 'რომელი სცენარიდან', TIER, r.scenario)}${select('price_status', 'სტატუსი', PRICE, r.price_status)}
    <span id="for">${select('product', 'რომელ პროდუქტზე', { '': 'ყველა', ...Object.fromEntries(d.products.map((p) => [p.id, p.name])) }, r.product)}</span></div>
    <p class="small muted">უცნობი თანხა ცარიელი დატოვეთ.</p>${note(r)}${formEnd(r, isNew)}</fieldset></form>`;
  const f = $('#f'), only = () => { $('#for').hidden = f.kind.value !== 'unit'; };
  f.kind.onchange = only; only();
  bindForm(f, r, { path: '/costs', back: '#/costs' });
}
