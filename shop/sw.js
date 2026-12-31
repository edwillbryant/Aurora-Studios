/* Aurora shop app: lets the app be installed and opens its screen without a connection.
   Data always comes live from the Google Sheet; only the app's own files are kept. */
const CACHE = 'aurora-shop-v7';
const FILES = ['/shop/', '/shop/app.js', '/shop/school.js', '/shop/school.css', '/shop/costing.js', '/shop/costing.css', '/shop/orderbook.js', '/shop/orderbook.css', '/shop/quote-engine.js', '/back-to-school/core.js', '/shop/manifest.webmanifest', '/shop/icon-192.png', '/uv-dtf-printing/gang-sheet/config.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first (so a website update shows at once), the saved copy when offline.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && FILES.includes(u.pathname)) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(u.pathname, copy)); }
    return r;
  }).catch(() => caches.match(u.pathname).then(r => r || caches.match('/shop/'))));
});
