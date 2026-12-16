'use strict';
/* Toma Enterprise — Georgian UI, hash routing, no build step. */
const $ = (s) => document.querySelector(s);
const app = $('#app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { me: null };
const WHY = {
  pending: 'თქვენი მოთხოვნა მფლობელს გადაეცა. შესვლა მისი დადასტურების შემდეგ შეგეძლებათ.',
  blocked: 'ამ აპზე წვდომა არ გაქვთ.',
  failed: 'შესვლა ვერ მოხერხდა. სცადეთ თავიდან.',
  off: 'Google-ით შესვლა ჯერ არ არის ჩართული.',
};

async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch('/api/ent' + path, { method, credentials: 'same-origin', ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) });
  } catch { throw Object.assign(new Error('საიტს ვერ ვუკავშირდები. შეამოწმეთ ინტერნეტი და განაახლეთ გვერდი.'), { status: 0 }); }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error('შეცდომა ' + r.status), { status: r.status, data });
  return data;
}

function nav() {
  $('#nav').innerHTML = S.me ? `<button id="logout" title="${esc(S.me.email)}">გასვლა</button>` : '';
  if (S.me) $('#logout').onclick = async () => {
    try { await api('/logout', { method: 'POST' }); } catch (e) { if (e.status !== 401) return viewError(e); }
    S.me = null; location.hash = '#/login';
  };
}
function viewLogin(why) {
  app.innerHTML = `<div class="card auth"><h1>შესვლა</h1>${WHY[why] ? `<p class="err" role="alert">${WHY[why]}</p>` : ''}
    <p class="muted">საწარმოს დაგეგმვის აპი. შედით იმ Google ანგარიშით, რომელსაც წვდომა აქვს.</p>
    <a class="btn" href="/auth/start">Google-ით შესვლა</a></div>`;
}
function viewError(e) { app.innerHTML = `<div class="card"><p class="err" role="alert">${esc(e.message)}</p></div>`; }
function viewHome() {
  app.innerHTML = `<h1>საწარმო</h1><div class="card"><p>გამარჯობა, ${esc(S.me.name)}.</p>
    <p class="muted">აქ გამოჩნდება შესყიდვები, სცენარები და საწარმოს ხედი.${S.me.owner ? '' : ' თქვენ შეგიძლიათ ნახვა; ცვლილება მხოლოდ მფლობელს შეუძლია.'}</p></div>`;
}

async function route() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (!S.me) {
    try { S.me = (await api('/me')).user; } catch (e) { if (e.status !== 401) { nav(); return viewError(e); } }
  }
  nav();
  if (!S.me) return viewLogin(name === 'login' ? arg : '');
  viewHome();
}
window.addEventListener('hashchange', route);
route();
