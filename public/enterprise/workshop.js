/* The workshop from above, to scale: zones, what stands where, what does not fit. */
import { $, app, S, api, esc, gel, plain, toast, saving } from './ui.js';
import { ZONE, STATUS, SOURCE, TIER, sum, doubts, num, input } from './items.js';
import { exit, layout, problems, rect, distance, TUBE } from './floor.js';

const W = { tier: '50', sel: '', product: '' };
const m = (v) => plain(Math.round(v / 10), 100) + ' მ';
const SAY = {
  room: (p) => `${p.item.name}: თავის ზონაში ადგილი აღარ არის`, outside: (p) => `${p.item.name}: შენობას სცდება`, way: (p) => `${p.item.name}: მისაბმელს ან მის გასასვლელს უშლის`,
  overlap: (p, q) => `${p.item.name} და ${q.item.name}: ერთმანეთს ფარავს`, trailer: () => 'მისაბმელი აწყობის ზონაში არ ეტევა', line: () => 'ჭიშკარი აწყობის ზონის გასწვრივ არ არის: პირდაპირი გასასვლელი არ გამოდის',
  gate: () => 'მისაბმელი ჭიშკარზე განიერია', tube: () => '6-მეტრიანი მილი ლითონის ზონაში არ ეტევა',
};

function drawing(f, pieces, out, numbers) {
  const t = f.l_mm / 78, pad = t * 2.4, tube = rect(f.zones.metal), flat = tube.w >= tube.h;
  const text = (x, y, s, cls = '') => `<text x="${x}" y="${y}" font-size="${t}" class="${cls}">${s}</text>`;
  const box = (r, cls) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" class="${cls}"/>`;
  return `<svg id="map" viewBox="${-pad} ${-pad} ${f.l_mm + 2 * pad} ${f.w_mm + 2 * pad}" role="group" aria-label="საწარმოს გეგმა ზემოდან">
    ${Object.entries(f.zones).map(([z, r]) => box(rect(r), 'zone z-' + z)).join('')}
    ${box({ x: 0, y: 0, w: f.l_mm, h: f.w_mm }, 'wall')}${text(0, -t * 0.7, m(f.l_mm), 'dim')}<text transform="translate(${-t * 0.7} ${f.w_mm}) rotate(-90)" font-size="${t}" class="dim">${m(f.w_mm)}</text>
    ${out ? `${out.way ? box(out.way, 'way') : ''}${box(out.trailer, 'trailer')}${text(out.trailer.x + t / 2, out.trailer.y + t * 1.4, esc(out.name), 'dim')}${text(out.trailer.x + t / 2, out.trailer.y + t * 2.7, `${m(Math.max(out.trailer.w, out.trailer.h))} × ${m(Math.min(out.trailer.w, out.trailer.h))}`, 'dim')}` : ''}
    <line class="tube" x1="${tube.x}" y1="${flat ? tube.y + tube.h - t / 3 : tube.y}" x2="${flat ? tube.x + TUBE : tube.x}" y2="${flat ? tube.y + tube.h - t / 3 : tube.y + TUBE}"/>${text(tube.x + t / 3, tube.y + tube.h - t * 0.8, 'მილი 6 მ', 'dim')}
    ${Object.entries(f.zones).map(([z, r]) => text(r[0] + t / 3, r[1] + r[3] - t * (z === 'metal' ? 2.2 : 0.5), ZONE[z], 'zname')).join('')}
    ${pieces.filter((p) => p.r).map((p) => `<g class="piece st-${p.item.status}${p.key === W.sel ? ' sel' : ''}${p.bad ? ' clash' : ''}" data-k="${esc(p.key)}" tabindex="0" role="button" aria-pressed="${p.key === W.sel}" aria-label="${esc(`${p.item.name}, ${STATUS[p.item.status]}`)}">
      ${box(p.r, '')}<text x="${p.r.x + p.r.w / 2}" y="${p.r.y + p.r.h / 2 + t * 0.35}" font-size="${t}" text-anchor="middle">${p.item.status === 'transit' ? '→ ' : ''}${numbers.get(p.item.id)}</text></g>`).join('')}</svg>`;
}

function card(p) {
  if (!p) return '<div class="card"><p class="muted">დააჭირეთ ნივთს გეგმაზე: გამოჩნდება ფასი, წყარო და სტატუსი.</p></div>';
  const i = p.item, btn = (k, label, sign) => `<button type="button" class="btn ghost" data-go="${k}" aria-label="${label}">${sign}</button>`;
  return `<div class="card"><h2>${esc(i.name)}</h2><small>${[i.spec, SOURCE[i.source], STATUS[i.status]].filter(Boolean).map(esc).join(' · ')}</small>
    <p><b class="big">${sum(i.cost.total, i.cost.missing.length)}</b><small>${plain(i.qty)} ${esc(i.unit)} · ${i.l_mm} × ${i.w_mm} მმ</small>${doubts(i)}</p>
    ${S.me.owner ? `<div class="row">${btn('-100,0', 'მარცხნივ', '←')}${btn('0,-100', 'ზევით', '↑')}${btn('0,100', 'ქვევით', '↓')}${btn('100,0', 'მარჯვნივ', '→')}${btn('turn', 'შებრუნება', 'შებრუნება')}${p.spot ? btn('auto', 'ავტომატურად', 'ავტომატურად') : ''}</div>
      <p class="small muted">ნივთი თაგვითაც გადაიტანება. ერთი ნაბიჯი 10 სმ.</p>` : ''}
    <a class="back" href="#/item/${esc(i.id)}">ნივთის გახსნა →</a></div>`;
}

export async function viewFloor(live) {
  const d = await api('/floor');
  if (!live()) return;
  const f = d.floor, changed = new Set(), sizes = d.products.filter((p) => p.l_mm && p.w_mm);

  function paint(focus) {
    const items = d.items.filter((i) => i.scenario <= Number(W.tier)), numbers = new Map(d.items.filter((i) => i.floor).map((i, n) => [i.id, n + 1]));
    const product = sizes.find((p) => p.id === W.product) || sizes[0], out = exit(f, f.zones, product);
    if (out) out.name = product.name;
    const pieces = layout(f.zones, items, out), bad = problems(f, f.zones, pieces, out);
    bad.forEach(([, p, q]) => { if (p) p.bad = true; if (q) q.bad = true; });
    const sel = pieces.find((p) => p.key === W.sel && p.r), unknown = items.filter((i) => i.floor && !(i.l_mm && i.w_mm));
    const s = d.plan[W.tier], far = (z) => m(distance(rect(f.zones.weld), rect(f.zones[z]))), slid = $('.scroll')?.scrollLeft || 0;
    app.innerHTML = `<div class="head"><h1>საწარმო</h1><div class="row tabs">${Object.entries(TIER).map(([k, t]) => `<button class="btn${k === W.tier ? '' : ' ghost'}" data-t="${k}" aria-pressed="${k === W.tier}">${t}</button>`).join('')}</div></div>
      <div class="tiles"><div class="card"><small>საჭირო თანხა</small><b class="big">${sum(s.need, s.incomplete)}</b></div><div class="card"><small>${s.left < 0 ? 'აკლია' : s.incomplete ? 'ჯერ ცნობილი ხარჯების შემდეგ რჩება' : 'რჩება'}</small><b class="big${s.left < 0 ? ' err' : ''}">${s.incomplete ? (s.left < 0 ? 'მინიმუმ ' : 'არაუმეტეს ') : ''}${gel(Math.abs(s.left))}</b></div>
        <div class="card"><small>მონაცემი აკლია</small><b class="big">${s.incomplete} ხაზს</b><a class="small" href="#/plan">სცენარები</a></div></div>
      <div class="scroll">${drawing(f, pieces, out, numbers)}</div>
      <p class="small key"><span class="st-planned">დასაგეგმი</span><span class="st-ordered">შეკვეთილი</span><span class="st-transit">→ გზაში</span><span class="st-received">მიღებული</span><span class="kway">მისაბმელის გასასვლელი</span></p>
      ${changed.size ? '<div class="card row"><b>ადგილები შეცვლილია.</b><button class="btn" id="keep">შენახვა</button><button class="btn ghost" id="drop">გაუქმება</button><span class="err" role="alert"></span></div>' : ''}
      <div class="two"><div class="card"><h2>ეტევა თუ არა</h2>${bad.length ? `<ul>${bad.map(([k, p, q]) => `<li class="err">${esc(SAY[k](p, q))}</li>`).join('')}</ul>` : `<p class="${unknown.length ? '' : 'ok'}">${unknown.length ? 'ჯერ მხოლოდ ნაწილი შემოწმდა: ' : ''}დახატული ნივთები ეტევა${out ? ' და მისაბმელის პირდაპირი გასასვლელი თავისუფალია' : ''}.</p>`}
        ${unknown.length ? `<p class="tag bad">${unknown.length} ნივთს ზომა აკლია და გეგმაზე არ ჩანს</p><p class="small">${unknown.map((i) => `<a href="#/item/${esc(i.id)}">${esc(i.name)}</a>`).join(', ')}</p>` : ''}
        <ul class="small">${f.gate_mm ? (out ? `<li>ჭიშკარი ${m(f.gate_mm)}, მისაბმელი ${m(Math.min(out.trailer.w, out.trailer.h))}</li>` : '') : '<li class="err">ჭიშკრის სიგანე არ წერია: ჭიშკარში გასვლა შემოწმებული არ არის</li>'}
        ${d.products.filter((p) => !sizes.includes(p)).map((p) => `<li>${esc(p.name)}: ზომა არ წერია (<a href="#/bom">BOM</a>)</li>`).join('')}
        <li>შედუღებიდან საღებავამდე ${far('paint')}, ფანერამდე ${far('plywood')}. საკმარისია თუ არა და სად სჭირდება ცეცხლგამძლე კედელი, სახანძრო სპეციალისტმა უნდა თქვას.</li></ul>
        ${sizes.length > 1 ? `<label>რომელი მისაბმელი ჩანს<select id="prod">${sizes.map((p) => `<option value="${esc(p.id)}"${p === product ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}</div>${card(sel)}</div>
      <h2>ზონები</h2>${Object.entries(ZONE).map(([z, name]) => { const mine = items.filter((i) => i.zone === z); return mine.length ? `<details class="card"><summary>${name}: ${mine.length} ნივთი</summary>${mine.map((i) => `<a class="item" href="#/item/${esc(i.id)}"><span class="grow"><b>${numbers.has(i.id) ? numbers.get(i.id) + '. ' : ''}${esc(i.name)}</b><small>${plain(i.qty)} ${esc(i.unit)} · ${STATUS[i.status]}${i.floor && !(i.l_mm && i.w_mm) ? ' · ზომა უცნობია' : ''}</small></span><span class="right"><b>${sum(i.cost.total, i.cost.missing.length)}</b></span></a>`).join('')}</details>` : ''; }).join('')}
      ${S.me.owner ? `<details class="card"><summary>შენობისა და ზონების ზომები</summary><form id="fl"><p class="small muted">ყველაფერი მილიმეტრებში. ათვლა გეგმის მარცხენა ზედა კუთხიდანაა.</p><div class="filters">${input('l_mm', 'შენობის სიგრძე', f.l_mm, num)}${input('w_mm', 'შენობის სიგანე', f.w_mm, num)}${input('gate_mm', 'ჭიშკრის სიგანე', plain(f.gate_mm), num)}</div>
        ${Object.entries(f.zones).map(([z, r]) => `<h2>${ZONE[z]}</h2><div class="four">${['მარცხნიდან', 'ზემოდან', 'სიგრძე', 'სიგანე'].map((t, n) => input(`${z}_${n}`, t, r[n], num)).join('')}</div>`).join('')}
        <p class="err" role="alert"></p><button class="btn">შენახვა</button></form></details>` : ''}`;
    $('.scroll').scrollLeft = slid;
    bind(pieces, sel);
    if (focus) app.querySelector(`[data-${focus}]`)?.focus({ preventScroll: true });
  }

  const place = (p, spot) => {
    const { spots } = p.item;
    while (spots.length <= p.n) spots.push(null); // the pieces before this one stay "by itself"
    spots[p.n] = spot; changed.add(p.item);
  };
  /** Keeps a piece inside the walls, on the 10 cm grid. */
  const clamp = (x, y, w, h) => [[x, f.l_mm - w], [y, f.w_mm - h]].map(([v, max]) => Math.round(Math.max(0, Math.min(max, Math.round(v / 100) * 100))));
  function act(p, go) {
    const turned = (p.spot || p.auto)[2], { x, y, w, h } = p.r;
    if (go === 'auto') return place(p, null);
    if (go === 'turn') return place(p, [...clamp(x, y, h, w), turned ? 0 : 1]);
    const [dx, dy] = go.split(',').map(Number);
    return place(p, [...clamp(x + dx, y + dy, w, h), turned]);
  }
  const KEYS = { ArrowLeft: '-100,0', ArrowRight: '100,0', ArrowUp: '0,-100', ArrowDown: '0,100' };

  function bind(pieces, sel) {
    app.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { W.tier = b.dataset.t; paint(`t="${W.tier}"`); }; });
    app.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { act(sel, b.dataset.go); paint(`go="${b.dataset.go}"`); }; });
    if ($('#prod')) $('#prod').onchange = (e) => { W.product = e.target.value; paint(); };
    const svg = $('#map'), at = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    svg.querySelectorAll('.piece').forEach((g) => {
      const p = pieces.find((x) => x.key === g.dataset.k), pick = () => { W.sel = p.key; paint(`k="${p.key}"`); };
      g.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } else if (KEYS[e.key] && S.me.owner && p === sel) { e.preventDefault(); act(p, KEYS[e.key]); paint(`k="${p.key}"`); }
      };
      g.onclick = () => { if (p !== sel) pick(); };
      g.onpointerdown = (e) => {
        if (!S.me.owner || e.button || (e.pointerType === 'touch' && p !== sel)) return; // a finger first selects, so the plan can still be scrolled
        const from = at(e); let to = from;
        g.setPointerCapture(e.pointerId);
        g.onpointermove = (ev) => { to = at(ev); g.setAttribute('transform', `translate(${to.x - from.x} ${to.y - from.y})`); };
        g.onpointercancel = () => { g.onpointermove = null; g.onpointerup = null; g.removeAttribute('transform'); };
        g.onpointerup = () => {
          g.onpointermove = null;
          if (Math.hypot(to.x - from.x, to.y - from.y) < 50) { g.removeAttribute('transform'); return; } // a click, not a drag
          place(p, [...clamp(p.r.x + to.x - from.x, p.r.y + to.y - from.y, p.r.w, p.r.h), (p.spot || p.auto)[2]]);
          pick();
        };
      };
    });
    if ($('#keep')) {
      const out = $('#keep').parentElement.querySelector('.err');
      $('#keep').onclick = (e) => saving(e.target, out, async () => {
        for (const i of [...changed]) { await api(`/items/${i.id}/spots`, { method: 'PUT', body: { version: i.version, spots: i.spots } }); i.version += 1; changed.delete(i); }
        toast('შენახულია'); paint();
      });
      $('#drop').onclick = () => viewFloor(live);
    }
    const fl = $('#fl');
    if (fl) fl.onsubmit = (e) => { e.preventDefault(); saving($('button', fl), $('.err', fl), async () => {
      if (changed.size) throw new Error('ჯერ ნივთების ადგილები შეინახეთ ან გააუქმეთ.');
      const v = Object.fromEntries(new FormData(fl));
      await api('/floor', { method: 'PUT', body: { version: f.version, l_mm: v.l_mm, w_mm: v.w_mm, gate_mm: v.gate_mm, zones: Object.fromEntries(Object.keys(f.zones).map((z) => [z, [0, 1, 2, 3].map((n) => v[`${z}_${n}`])])) } });
      toast('შენახულია'); await viewFloor(live);
    }); };
  }
  paint();
}
