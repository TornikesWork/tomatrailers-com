/* What is missing: the owner's answers, lines without a price, prices to confirm, and a ready text for suppliers. */
import { $, app, S, api, esc, gel, plain, options, toast, saving } from './ui.js';
import { SOURCE, TIER, MISSING, num } from './items.js';

const SIGN = { GEL: '₾', USD: '$', EUR: '€', CNY: '¥', UAH: '₴' };
const TABS = { owner: 'თქვენი პასუხი', price: 'ფასი აკლია', check: 'ფასი შესამოწმებელი', ask: 'წერილი მომწოდებელს' };
const G = { tab: 'owner', tier: '50', source: 'china', grp: '', n: '1' };
const PER = { once: 'ერთჯერადი', monthly: 'თვეში', unit: 'ერთ ცალზე' };
const ASK = {
  cost: (o) => [o.name, `თანხა არ წერია (${PER[o.type]})`, '#/cost/' + o.id],
  qty: (o) => [o.name, o.count ? `${o.count} ხაზს რაოდენობა აკლია: ზომა და მასალა თქვენ უნდა ჩაწეროთ` : 'მასალის სია ცარიელია', '#/bom/' + o.id],
  sale: (o) => [`${o.name}: გასაყიდი ფასი`, 'უამისოდ მოგება არ ითვლება', '#/plan'],
  hours: (o) => [`${o.name}: სამუშაო საათები`, 'რამდენ საათში აეწყობა ერთი', '#/bom/' + o.id],
  import: (o) => ['იმპორტის ხარჯი: ტრანსპორტი, ბაჟი, დღგ', `${o.count} ხაზს აკლია. სამი პროცენტი ერთხელ ჩაწერეთ სცენარებში, საერთო დაშვებებში, და ყველას შეივსებს`, '#/plan'],
  building: () => ['შენობის ზომა', '20 × 10 მ ჩვენი დაშვებაა, გაზომეთ და შეინახეთ', '#/floor'],
  gate: () => ['ჭიშკრის სიგანე', 'მისაბმელი გაეტევა თუ არა, ამაზეა დამოკიდებული', '#/floor'],
  scenario: (o) => [`${TIER[o.id]}: გამოშვება თვეში`, 'რაოდენობა შემოთავაზებაა, დაადასტურეთ ან შეცვალეთ', '#/plan'],
};
const FIRST = ['import', 'cost', 'sale', 'scenario', 'qty', 'gate', 'building', 'hours'];
const href = (l) => (l.table === 'bom' ? '#/line/' : '#/item/') + l.id;
const amount = (l) => `${plain(l.qty)} ${l.unit}`;
const about = (l) => `<span class="grow"><a href="${esc(href(l))}"><b>${esc(l.name)}</b></a><small>${[l.spec, amount(l), SOURCE[l.source]].filter(Boolean).map(esc).join(' · ')}</small>`;
const empty = (t) => `<div class="card"><p class="ok">${t}</p></div>`;
const byGroup = (list, row) => [...new Set(list.map((l) => l.grp))].map((g) => `<h2>${esc(g || 'ხელსაწყოები')}</h2><div class="card list">${list.filter((l) => l.grp === g).map(row).join('')}</div>`).join('');

function ownerTab(list) {
  if (!list.length) return empty('ყველა პასუხი ჩაწერილია.');
  return `<div class="card list">${[...list].sort((a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind)).map((o) => { const [name, why, to] = ASK[o.kind](o); return `<a class="item" href="${esc(to)}"><span class="grow"><b>${esc(name)}</b><small>${esc(why)}</small></span><span aria-hidden="true">→</span></a>`; }).join('')}</div>`;
}

const priceTab = (list) => (list.length ? `<p class="muted">ფასი ერთ ერთეულზე ჩაწერეთ და შეინახეთ. ვალუტა ან წყარო თუ სხვაა, სახელს დააჭირეთ და იქ შეცვალეთ.</p>` + byGroup(list, (l) => `<form class="item wrap" data-k="${esc(l.table)}/${esc(l.id)}">${about(l)}</span>
    ${S.me.owner ? `<span class="quick"><label>${SIGN[l.currency]} / ${esc(l.unit)}<input name="price" ${num}></label><label>ვინ თქვა ან ბმული<input name="price_source" maxlength="2000"></label><button class="btn ghost">შენახვა</button></span>` : ''}<span class="err" role="alert"></span></form>`)
  : empty('ყველა ხაზს ფასი აქვს.'));

const checkTab = (list) => (list.length ? `<p class="muted">ძვირი ხაზები ზემოთაა. წყარო გახსენით და ფასი თუ ემთხვევა, დაადასტურეთ.</p><div class="card list">${list.map((l) => `<form class="item wrap" data-k="${esc(l.table)}/${esc(l.id)}">${about(l)}
    ${l.note ? `<small>${esc(l.note)}</small>` : ''}${l.missing.length ? `<span class="tag bad">აკლია: ${l.missing.map((m) => MISSING[m]).join(', ')}</span>` : ''}</span>
    <span class="right"><b>${plain(l.price_minor, 100)} ${SIGN[l.currency]} / ${esc(l.unit)}</b><small>სულ ${l.missing.length ? 'მინიმუმ ' : ''}${gel(l.total)}</small><small>${[/^https?:\/\//i.test(l.price_source) ? `<a href="${esc(l.price_source)}" target="_blank" rel="noopener noreferrer">წყარო</a>` : esc(l.price_source), esc(l.price_date || '')].filter(Boolean).join(' · ')}</small></span>
    ${S.me.owner ? '<button class="btn ghost" name="confirm">ვადასტურებ</button>' : ''}<span class="err" role="alert"></span></form>`).join('')}</div>` : empty('შესამოწმებელი ფასი არ არის.'));

/** Names in the list are "ქართული · English": suppliers abroad get the English half. */
const english = (l) => { const t = l.spec.split(' · ').pop().trim(); return /[a-z]{3}/i.test(t) && !/[ა-ჰ]/.test(t) ? t : ''; };
const UNIT = { 'ც': 'pcs', 'მ': 'm', 'მ²': 'm²', 'კომპლ.': 'set', 'წყვილი': 'pair', 'ფურც.': 'sheet', 'რულონი': 'roll', 'ლ': 'L', 'კარტრ.': 'cartridge', 'ბალონი': 'can', 'ნაჭ.': 'pc' };
function letter(list, local, n) {
  const count = (l) => plain(Math.round(l.qty * (l.table === 'bom' ? n : 1) * 1000) / 1000);
  if (local) return `გამარჯობა! მისაბმელების საწარმოსთვის გვაინტერესებს ფასი და მარაგი:\n\n${list.map((l, i) => `${i + 1}. ${l.name}${l.spec ? ` (${l.spec.split(' · ')[0]})` : ''}: ${count(l)} ${l.unit}`).join('\n')}\n\nგთხოვთ, მოგვწეროთ თითოეულის ერთეულის ფასი დღგ-ს ჩათვლით, მიტანის ფასი და ვადა.`;
  const known = list.filter(english);
  return known.length ? `Hello,\n\nWe build light trailers (O1, up to 750 kg) and teardrop campers in Georgia. Please quote:\n\n${known.map((l, i) => `${i + 1}. ${english(l)} - ${count(l)} ${UNIT[l.unit] || l.unit}`).join('\n')}\n\nFor each item please send:\n- unit price in USD and minimum order quantity\n- weight and packed size, for the freight\n- production time\n- for axles, couplings and lamps: the E-mark approval number and a copy of the certificate` : '';
}
function askTab(list) {
  const all = list.filter((l) => l.source === G.source), groups = [...new Set(all.map((l) => l.grp))], local = G.source === 'local';
  if (!groups.includes(G.grp)) G.grp = '';
  const here = all.filter((l) => !G.grp || l.grp === G.grp), text = letter(here, local, Number(G.n) || 1), skipped = local ? [] : here.filter((l) => !english(l));
  return `<div class="filters"><label>ვის<select id="to">${options(SOURCE, G.source)}</select></label><label>რომელი ნაწილი<select id="grp">${options({ '': 'ყველა', ...Object.fromEntries(groups.filter(Boolean).map((g) => [g, g])) }, G.grp)}</select></label><label>რამდენი მისაბმელისთვის<input id="n" inputmode="numeric" value="${esc(G.n)}"></label></div>
    ${text ? `<div class="card"><label>მზა ტექსტი: ხაზები, რომლებსაც ფასი აკლია<textarea id="text" rows="16" readonly>${esc(text)}</textarea></label><p><button class="btn" id="copy">კოპირება</button></p><p class="small muted">აპი თვითონ არაფერს გზავნის. ტექსტი ჩასვით მომწოდებლის ჩატში. ${local ? '' : 'ტექსტში მხოლოდ სახელი და რაოდენობაა: ზუსტი ზომა ნახაზიდან დაამატეთ.'}</p></div>` : empty('აქ ფასი ყველა ხაზს აქვს.')}
    ${skipped.length ? `<p class="small muted">ინგლისური სახელი არ აქვს და ტექსტში ვერ მოხვდა: ${skipped.map((l) => `<a href="${esc(href(l))}">${esc(l.name)}</a>`).join(', ')}.</p>` : ''}`;
}

export async function viewGaps(live) {
  const d = await api('/gaps');
  if (!live()) return;
  const now = Object.fromEntries(['owner', 'price', 'check'].map((k) => [k, d[k].filter((x) => x.tiers.includes(Number(G.tier)))]));
  const all = now.price.length + now.check.length;
  const done = { ...now, ask: now.price };
  app.innerHTML = `<div class="head"><h1>რა აკლია</h1><label class="inline">სცენარი<select id="tier">${options(TIER, G.tier)}</select></label></div>
    <p class="muted">${TIER[G.tier]} ლარის სცენარი ზუსტი მაშინ გახდება, როცა აქ სია დაცარიელდება.${all ? ` ახლა ${now.price.length} ხაზს ფასი არ აქვს, ${now.check.length} ფასი კი დაუდასტურებელია.` : ''}</p>
    <div class="row tabs">${Object.entries(TABS).map(([k, t]) => `<button class="btn${k === G.tab ? '' : ' ghost'}" data-t="${k}" aria-pressed="${k === G.tab}">${t}${k === 'ask' ? '' : ` (${done[k].length})`}</button>`).join('')}</div>
    ${{ owner: ownerTab, price: priceTab, check: checkTab, ask: askTab }[G.tab](done[G.tab])}`;
  const again = () => viewGaps(live);
  app.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { G.tab = b.dataset.t; again(); }; });
  $('#tier').onchange = (e) => { G.tier = e.target.value; again(); };
  if ($('#to')) { $('#to').onchange = (e) => { G.source = e.target.value; again(); }; $('#grp').onchange = (e) => { G.grp = e.target.value; again(); }; $('#n').onchange = (e) => { G.n = /^[1-9]\d{0,2}$/.test(e.target.value.trim()) ? e.target.value.trim() : '1'; again(); }; }
  if ($('#copy')) $('#copy').onclick = async () => { const t = $('#text'); t.select(); try { await navigator.clipboard.writeText(t.value); toast('დაკოპირდა'); } catch { toast('მონიშნულია: დააკოპირეთ ხელით'); } };
  const lines = [...d.price, ...d.check];
  app.querySelectorAll('form[data-k]').forEach((f) => { f.onsubmit = (e) => {
    e.preventDefault();
    const [table, id] = f.dataset.k.split('/'), l = lines.find((x) => x.table === table && x.id === id), button = $('button', f);
    saving(button, $('.err', f), async () => {
      await api(`/${table}/${id}/price`, { method: 'PUT', body: { version: l.version, ...(button.name === 'confirm' ? { confirm: true } : { price: f.price.value, price_source: f.price_source.value }) } });
      // Only this line goes away: what is typed in the others stays.
      toast(button.name === 'confirm' ? 'დადასტურებულია' : 'შენახულია'); f.classList.add('done'); f.replaceChildren(Object.assign(document.createElement('span'), { className: 'ok', textContent: `✓ ${l.name}` }));
    });
  }; });
}
