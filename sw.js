// Zwiększ numer przy każdej zmianie plików, inaczej telefon zostanie przy starej wersji.
const CACHE = 'warsztat-16';
const FILES = ['./', 'styles.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-180.png',
  ...['app', 'util', 'db', 'google', 'ocr', 'pdf'].map((f) => `js/${f}.js`)];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k.startsWith('warsztat-') && k !== CACHE).map((k) => caches.delete(k)))));
});
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
    return hit || fetch(request);
  })());
});
