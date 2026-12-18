// The one-page tomatrailers.com and the SiteContent entrypoint the panel at auth.tomatrailers.com calls.
import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:workers';
import worker, { SiteContent } from '../../src/worker.js';
import { site, DEFAULTS, cleanContent, forgetContent, LANGS } from '../../src/site/content.js';

const M = 'https://tomatrailers.com', ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, init = {}) => worker.fetch(new Request(path.startsWith('http') ? path : M + path, init), env, ctx);
const text = async (path) => (await get(path)).text();

beforeEach(() => forgetContent());

describe('the page', () => {
  it('is complete HTML in every language, with its own address and the others linked', async () => {
    for (const l of LANGS) {
      const res = await get(l === 'en' ? '/' : '/' + l);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toMatch(/^text\/html/);
      const h = await res.text();
      expect(h).toContain(`<html lang="${l}"`);
      expect(h).toContain(DEFAULTS.cargo.title[l]);
      expect(h).toContain('href="tel:+995599361580"');
      expect(h.match(/hreflang="/g).length).toBeGreaterThanOrEqual(LANGS.length * 2);
    }
  });

  it('has no menu, no sign-in, no form and no placeholders', async () => {
    const h = await text('/');
    for (const gone of ['<nav id="nav"', 'Sign in', '<form', 'will be added', '/app.js']) expect(h).not.toContain(gone);
  });

  it('sends old pages to their section and makes unknown ones a real 404', async () => {
    const r = await get('/teardrop-campers');
    expect(r.status).toBe(301);
    expect(r.headers.get('location')).toBe(M + '/#campers');
    expect((await get('/admin')).headers.get('location')).toBe(M + '/');
    expect((await get('/ka/')).headers.get('location')).toBe(M + '/ka');
    const miss = await get('/no-such-page', { headers: { 'accept-language': 'ka-GE,ka;q=0.9' } });
    expect(miss.status).toBe(404);
    expect(await miss.text()).toContain('ასეთი გვერდი არ არსებობს');
    expect((await get('/xx')).status).toBe(404);
  });

  it('sends http and www to https://tomatrailers.com', async () => {
    expect((await get('http://tomatrailers.com/ka')).headers.get('location')).toBe(M + '/ka');
    expect((await get('https://www.tomatrailers.com/')).headers.get('location')).toBe(M + '/');
  });

  it('serves a sitemap and the files it needs', async () => {
    const s = await text('/sitemap.xml');
    for (const l of LANGS) expect(s).toContain(`<loc>${M}${l === 'en' ? '/' : '/' + l}</loc>`);
    expect((await get('/privacy')).status).toBe(200);
    expect(await text('/robots.txt')).toContain('Sitemap: https://tomatrailers.com/sitemap.xml');
    const css = await get('/site.css?v=1');
    expect(css.status).toBe(200);
    expect(css.headers.get('cache-control')).toContain('immutable');
  });

  it('no longer has the password admin or the contact form', async () => {
    expect((await get('/api/admin/login', { method: 'POST', headers: { origin: M }, body: '{"password":"admin-test"}' })).status).toBe(404);
    expect((await get('/api/contact', { method: 'POST', headers: { origin: M }, body: '{}' })).status).toBe(404);
  });
});

describe('editing from the panel', () => {
  it('the Worker exports the entrypoint with every method', () => {
    for (const m of ['get', 'save', 'history', 'restore', 'upload', 'saveModel', 'deleteModel', 'orderModels']) expect(typeof SiteContent.prototype[m]).toBe('function');
  });

  it('starts from the defaults, saves, and the page shows the saved words', async () => {
    const first = await site.get(env);
    expect(first.version).toBe(0);
    expect(first.content.hero.text.ka).toBe(DEFAULTS.hero.text.ka);
    const c = structuredClone(first.content);
    c.hero.text.en = 'Built for Georgian roads.';
    c.store.show = true;
    const saved = await site.save(env, { content: c, base: 0, by: 'owner@example.test' });
    expect(saved).toEqual({ ok: true, version: 1 });
    const h = await text('/');
    expect(h).toContain('Built for Georgian roads.');
    expect(h).toContain('href="https://tomatrailers.ge/"');
    expect(await text('/ka')).toContain(DEFAULTS.hero.text.ka); // other languages keep their own text
  });

  it('refuses a save made from an older version, and undoes a change', async () => {
    const c = structuredClone(DEFAULTS);
    c.about.text.en = 'One';
    expect((await site.save(env, { content: c, base: 0 })).version).toBe(1);
    c.about.text.en = 'Two';
    expect(await site.save(env, { content: c, base: 0 })).toEqual({ ok: false, error: 'stale', version: 1 });
    expect((await site.save(env, { content: c, base: 1 })).version).toBe(2);
    expect((await site.history(env)).versions.map((v) => v.version)).toEqual([2, 1]);
    expect((await site.restore(env, { version: 1 })).version).toBe(3);
    expect((await site.get(env)).content.about.text.en).toBe('One');
  });

  it('checks links, phone and photos, and escapes what it shows', async () => {
    expect(cleanContent({ contact: { facebook: 'javascript:alert(1)' } }).error).toMatch(/https/);
    expect(cleanContent({ contact: { phone: '599' } }).error).toMatch(/country code/);
    const ok = cleanContent({ hero: { image: 'https://evil.example/x.jpg', text: { en: '<script>x</script>' } }, contact: { phone: '+995 599 36-15-80' } });
    expect(ok.content.hero.image).toBe('');
    expect(ok.content.contact.phone).toBe('+995599361580');
    await site.save(env, { content: ok.content, base: 0 });
    const h = await text('/');
    expect(h).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(h).not.toContain('<script>x</script>');
  });

  it('stores a photo and serves it with its type', async () => {
    expect((await site.upload(env, { bytes: new Uint8Array([1]), type: 'image/gif' })).ok).toBe(false);
    const up = await site.upload(env, { bytes: new Uint8Array([137, 80, 78, 71]).buffer, type: 'image/png' });
    expect(up.url).toMatch(/^\/img\/u\/[\w-]+\.png$/);
    const r = await get(up.url);
    expect(r.headers.get('content-type')).toBe('image/png');
    const c = structuredClone(DEFAULTS);
    c.cargo.image = up.url;
    await site.save(env, { content: c, base: 0 });
    expect(await text('/')).toContain(`src="${up.url}"`);
  });

  it('adds, orders and removes models, and only visible ones are shown', async () => {
    let r = await site.saveModel(env, { model: { cat: 'camper', vis: true, t: { en: { n: 'Toma One', d: 'Two sleep inside', f: 'Bed\nKitchen' } } } });
    expect(r.ok).toBe(true);
    await site.saveModel(env, { model: { cat: 'cargo', vis: false, t: { en: { n: 'Hidden box' } } } });
    expect((await site.saveModel(env, { model: { t: { en: { n: '' } } } })).ok).toBe(false);
    const h = await text('/');
    expect(h).toContain('Toma One');
    expect(h).not.toContain('Hidden box');
    expect((await (await get('/api/models')).json()).models.map((m) => m.t.en.n)).toEqual(['Toma One']);
    const ids = (await site.get(env)).models.map((m) => m.id);
    r = await site.orderModels(env, { ids: [...ids].reverse() });
    expect(r.models.map((m) => m.id)).toEqual([...ids].reverse());
    r = await site.deleteModel(env, { id: ids[0] });
    expect(r.models.length).toBe(1);
  });
});
