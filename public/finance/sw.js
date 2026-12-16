'use strict';
// Only handles Android "Share to Toma Finance": no caching of the app itself.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return;
  e.respondWith((async () => {
    const form = await e.request.formData();
    const cache = await caches.open('toma-share');
    let n = 0;
    for (const f of form.getAll('files')) {
      if (!(f instanceof File)) continue;
      await cache.put(new Request(`./shared/${Date.now()}-${n++}`), new Response(f, {
        headers: { 'content-type': f.type || 'application/octet-stream', 'x-filename': encodeURIComponent(f.name || 'shared') },
      }));
    }
    return Response.redirect(new URL('./#/inbox', self.registration.scope).href, 303);
  })());
});
