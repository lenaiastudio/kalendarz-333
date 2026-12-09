// Offline: wszystkie pliki aplikacji w pamięci podręcznej.
// Przy każdej zmianie plików podbij VERSION, żeby telefony pobrały nową wersję.
const VERSION = 'v11';
const CACHE = 'kalendarz-333-' + VERSION;

const FILES = [
  './',
  'index.html',
  'karty.md',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/cards.js',
  'js/store.js',
  'js/dates.js',
  'js/ics.js',
  'js/plan.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('kalendarz-333-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Najpierw pamięć podręczna, w tle odświeżenie z sieci.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? './' : req;
    const cached = await cache.match(key, { ignoreSearch: true });
    const network = fetch(req).then(res => {
      if (res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    }).catch(() => null);

    if (cached) {
      e.waitUntil(network);
      return cached;
    }
    const res = await network;
    return res || new Response('Brak połączenia.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});
