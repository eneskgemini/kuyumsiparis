// İnternet varsa her açılışta en yeni sürüm gelir, yoksa son inen sürüm açılır.
const D = 'sahracad';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(D).then(c => c.addAll(['/cad/index.html', '/cad/manifest.webmanifest', '/cad/ikon-192.png', '/cad/ikon-512.png']))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => { const c = await caches.open(D); try { const r = await fetch(e.request, { cache: 'no-cache' }); if (r.ok) c.put(e.request, r.clone()); return r; } catch { return (await c.match(e.request)) || (e.request.mode === 'navigate' && await c.match('/cad/index.html')) || Response.error(); } })());
});
