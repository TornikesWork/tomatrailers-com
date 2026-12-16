/* Shared helpers: escaping, numbers, the API, messages. */
export const $ = (s, r = document) => r.querySelector(s);
export const app = $('#app');
export const S = { me: null };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (m) => Math.floor(m / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + ',' + String(m % 100).padStart(2, '0');
export const gel = (m) => money(m) + '\u00a0₾';
/** A stored number as the form shows it: 19990 → "199,9"; null → "". */
export const plain = (v, div = 1) => (v == null ? '' : String(v / div).replace('.', ','));
export const today = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); // Tbilisi
export const options = (map, value) => Object.entries(map).map(([k, t]) => `<option value="${esc(k)}"${String(value ?? '') === k ? ' selected' : ''}>${esc(t)}</option>`).join('');

const CODE = { 401: 'შესვლის ვადა გავიდა. განაახლეთ გვერდი და თავიდან შედით.', 403: 'ამის უფლება მხოლოდ მფლობელს აქვს.', 404: 'ვერ მოიძებნა.', 500: 'სერვერზე შეცდომაა. სცადეთ ცოტა ხანში.' };
export async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch('/api/ent' + path, { method, credentials: 'same-origin', ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) });
  } catch { throw Object.assign(new Error('საიტს ვერ ვუკავშირდები. შეამოწმეთ ინტერნეტი და სცადეთ თავიდან.'), { status: 0 }); }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(CODE[r.status] || data?.error || 'შეცდომა ' + r.status), { status: r.status });
  return data;
}

export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3000);
}
export const showError = (e) => { app.innerHTML = `<div class="card"><p class="err" role="alert">${esc(e.message)}</p></div>`; };

/** Runs a save once: the button is off until it ends, and the reason of a failure stays on the page. */
export async function saving(button, out, job) {
  if (button.disabled) return;
  button.disabled = true; out.textContent = '';
  try { await job(); } catch (e) { out.textContent = e.message; } finally { button.disabled = false; }
}
