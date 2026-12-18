// The contact form, still answered by tomatrailers-com (tomatrailers-site hands it /api/contact), and the SiteContent kept here until the panel moves.
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:workers';
import worker, { SiteContent } from '../../src/worker.js';
import { site } from '../../site/src/content.js';

const M = 'https://tomatrailers.com', ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, init = {}) => worker.fetch(new Request(path.startsWith('http') ? path : M + path, init), env, ctx);

describe('tomatrailers.com paths kept here', () => {
  it('keeps a contact form message, comes back to the page, and refuses junk, robots and other sites', async () => {
    const post = (fields, origin = M) => get('/api/contact', { method: 'POST', headers: { origin, 'cf-connecting-ip': '203.0.113.9' }, body: new URLSearchParams(fields) });
    const ok = await post({ lang: 'ru', name: 'Ana', email: 'ana@example.com', phone: '+995 555', msg: 'Hello' });
    expect(ok.status).toBe(303);
    expect(ok.headers.get('location')).toBe(M + '/ru?sent=1#contact');
    const row = await env.DB.prepare("SELECT name, email, msg, lang FROM messages WHERE email = 'ana@example.com'").first();
    expect(row).toEqual({ name: 'Ana', email: 'ana@example.com', msg: 'Hello', lang: 'ru' });
    expect((await post({ lang: 'ka', name: 'x', email: 'not-an-email', msg: 'y' })).headers.get('location')).toBe(M + '/ka?sent=0#contact');
    await post({ name: 'bot', email: 'bot@example.com', msg: 'spam', web: 'http://spam' });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE email = 'bot@example.com'").first('n')).toBe(0);
    expect((await post({ name: 'a', email: 'a@example.com', msg: 'b' }, 'https://evil.example')).status).toBe(403);
    await post({ lang: 'ka', name: 'Nino', email: 'nino@example.com', msg: 'Second' });
    const list = (await site.messages(env, { limit: 1 })).messages;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'Nino', email: 'nino@example.com', msg: 'Second', lang: 'ka' });
    expect(list[0]).not.toHaveProperty('ip');
    expect((await site.messages(env, { limit: 'x' })).messages.length).toBeGreaterThanOrEqual(2);
    await env.DB.exec('ALTER TABLE messages RENAME TO messages_away');
    expect(await site.messages(env)).toEqual({ messages: [] });
    await env.DB.exec('ALTER TABLE messages_away RENAME TO messages');
  });

  it('still offers SiteContent to the panel until it points at tomatrailers-site, and no longer serves the page', async () => {
    for (const m of ['get', 'save', 'history', 'restore', 'upload', 'saveModel', 'deleteModel', 'orderModels', 'messages']) expect(typeof SiteContent.prototype[m]).toBe('function');
    expect(await (await get('/ka')).text()).not.toContain('Toma Trailers');
  });
});
