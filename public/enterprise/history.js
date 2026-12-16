/* Who changed what and when. */
import { app, api, esc, gel, plain } from './ui.js';
import { SOURCE, STATUS, PRICE, TIER, ZONE } from './items.js';

const FIELD = { name: 'სახელი', spec: 'სპეციფიკაცია', qty: 'რაოდენობა', unit: 'ერთეული', price_minor: 'ფასი', amount_minor: 'თანხა', freight_gel: 'ტრანსპორტი', customs_bp: 'ბაჟი %', vat_bp: 'დღგ %', currency: 'ვალუტა', source: 'წყარო',
  price_status: 'ფასის სტატუსი', price_source: 'ფასის წყარო', status: 'სტატუსი', scenario: 'სცენარი', zone: 'ზონა', note: 'შენიშვნა', archived: 'არქივი', hours: 'საათები', variants: 'ვერსიები', units: 'გამოშვება', budget_minor: 'ბიუჯეტი', rent_months: 'ქირა, თვე',
  stock_months: 'მარაგი, თვე', confirmed: 'დადასტურება', spots: 'ადგილი გეგმაზე', zones: 'ზონები', l_mm: 'სიგრძე, მმ', w_mm: 'სიგანე, მმ', gate_mm: 'ჭიშკარი, მმ', kw: 'kW', phase: 'ფაზა' };
const SETTING = { rent_minor: 'ქირა', deposit_months: 'დეპოზიტი, თვე', reserve_bp: 'რეზერვი, %', waste_bp: 'დანაკარგი, %', load_pct: 'ერთდროულობა, %', imp_freight_bp: 'იმპორტი: ტრანსპორტი, %', imp_customs_bp: 'იმპორტი: ბაჟი, %', imp_vat_bp: 'იმპორტი: დღგ, %', sale_teardrop: 'Teardrop: გასაყიდი ფასი', sale_cargo: 'სატვირთო: გასაყიდი ფასი' };
const WHAT = { item: 'შესყიდვები', bom: 'BOM', cost: 'ხარჯები', product: 'პროდუქტი', scenario: 'სცენარი', setting: 'საერთო დაშვება', rate: 'კურსი', floor: 'შენობის გეგმა' };
const PAGE = { item: 'item', bom: 'line', cost: 'cost' };
const DID = { create: 'დაამატა', archive: 'არქივი', move: 'გადაადგილა', price: 'ფასი' };
const WHO = { daily: 'ავტომატური განახლება', claude: 'Claude (ღამის სამუშაო)' };
const WORDS = { source: SOURCE, status: STATUS, price_status: PRICE, scenario: TIER, zone: ZONE };
const MADE = { teardrop: 'Teardrop', cargo: 'სატვირთო' };
const QUIET = ['price_date', 'sort', 'proposed', 'spots', 'zones']; // said by the action itself, or not for reading

function show(k, v, currency) {
  if (v === null || v === '') return 'ცარიელი';
  if (WORDS[k]) return WORDS[k][v] ?? v;
  if (k === 'price_minor') return plain(v, 100) + ' ' + currency;
  if (['amount_minor', 'freight_gel', 'budget_minor', 'rent_minor'].includes(k) || k.startsWith('sale_')) return gel(Number(v));
  if (k.endsWith('_bp')) return plain(v, 100);
  if (k === 'archived' || k === 'confirmed') return v ? 'კი' : 'არა';
  if (k === 'variants') return JSON.parse(v).join(', ') || 'ცარიელი';
  if (k === 'units') { const u = JSON.parse(v); return Object.keys(u).sort().reverse().map((p) => `${MADE[p] || p} ${plain(u[p])}`).join(', '); }
  if (k === 'phase' || typeof v === 'number') return plain(v);
  return String(v).length > 60 ? String(v).slice(0, 60) + '…' : String(v);
}
const time = (at) => new Date(at + 4 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');

function row(r) {
  const verb = r.action.split('.')[1], changes = r.changes.filter(([k]) => !QUIET.includes(k) && FIELD[k]);
  const title = r.entity === 'setting' ? SETTING[r.entity_id] || r.entity_id : r.entity === 'scenario' ? TIER[r.entity_id] || r.entity_id : r.entity === 'rate' ? r.entity_id : r.name || WHAT[r.entity];
  const value = r.entity === 'setting' ? show(r.entity_id, r.value) : r.entity === 'rate' ? plain(r.value, 1e6) + ' ₾' : '';
  return `<div class="item"><span class="grow"><b>${PAGE[r.entity] ? `<a href="#/${PAGE[r.entity]}/${esc(r.entity_id)}">${esc(title)}</a>` : esc(title)}</b>
    <small>${[WHAT[r.entity], DID[verb]].filter(Boolean).map(esc).join(' · ')}</small>
    ${value ? `<small>${esc(value)}</small>` : ''}${changes.map(([k, was, now]) => `<small>${FIELD[k]}: ${esc(show(k, was, r.currency))} → <b>${esc(show(k, now, r.currency))}</b></small>`).join('')}</span>
    <span class="right"><small>${time(r.at)}</small><small>${esc(WHO[r.person] || r.who || '')}</small></span></div>`;
}

export async function viewHistory(live) {
  const d = await api('/history');
  if (!live()) return;
  app.innerHTML = `<a class="back" href="#/items">← შესყიდვები</a><h1>ცვლილებების ისტორია</h1>${d.rows.length ? `<div class="card list" id="log">${d.rows.map(row).join('')}</div><p><button class="btn ghost" id="more"${d.more ? '' : ' hidden'}>უფრო ძველი</button></p><p class="err" role="alert"></p>` : '<div class="card"><p class="muted">ცვლილება ჯერ არ არის.</p></div>'}`;
  const b = document.querySelector('#more');
  if (b) b.onclick = async () => {
    b.disabled = true;
    try { const next = await api('/history?before=' + d.more); document.querySelector('#log').insertAdjacentHTML('beforeend', next.rows.map(row).join('')); d.more = next.more; b.hidden = !next.more; } catch (e) { document.querySelector('.err', app).textContent = e.message; }
    b.disabled = false;
  };
}
