/* Toma Enterprise — Georgian UI, hash routing, no build step. */
import { $, app, S, api, esc, showError } from './ui.js';
import { viewItems, viewItem, viewRates } from './items.js';

const WHY = {
  pending: 'თქვენი მოთხოვნა მფლობელს გადაეცა. შესვლა მისი დადასტურების შემდეგ შეგეძლებათ.',
  blocked: 'ამ აპზე წვდომა არ გაქვთ.',
  failed: 'შესვლა ვერ მოხერხდა. სცადეთ თავიდან.',
  off: 'Google-ით შესვლა ჯერ არ არის ჩართული.',
};
const PAGES = { items: 'შესყიდვები', rates: 'კურსი' };

function nav(page) {
  $('#nav').innerHTML = S.me ? Object.entries(PAGES).map(([k, t]) => `<a href="#/${k}"${k === page ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('') + `<button id="logout" title="${esc(S.me.email)}">გასვლა</button>` : '';
  if (S.me) $('#logout').onclick = async () => {
    try { await api('/logout', { method: 'POST' }); } catch (e) { if (e.status !== 401) return showError(e); }
    S.me = null; location.hash = '#/login';
  };
}
function viewLogin(why) {
  app.innerHTML = `<div class="card auth"><h1>შესვლა</h1>${WHY[why] ? `<p class="err" role="alert">${WHY[why]}</p>` : ''}
    <p class="muted">საწარმოს დაგეგმვის აპი. შედით იმ Google ანგარიშით, რომელსაც წვდომა აქვს.</p>
    <a class="btn" href="/auth/start">Google-ით შესვლა</a></div>`;
}

let turn = 0;
async function route() {
  const mine = ++turn, live = () => mine === turn; // a slow answer must not paint over a newer page
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  try {
    if (!S.me) {
      try { S.me = (await api('/me')).user; } catch (e) { if (e.status !== 401) throw e; }
      if (!live()) return;
    }
    nav(name === 'rates' ? 'rates' : 'items');
    if (!S.me) return viewLogin(name === 'login' ? arg : '');
    if (name === 'item' && arg) await viewItem(live, arg);
    else if (name === 'rates') await viewRates(live);
    else await viewItems(live);
    if (live()) scrollTo(0, 0);
  } catch (e) { if (live()) showError(e); }
}
window.addEventListener('hashchange', route);
route();
