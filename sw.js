// Offline support: serve from cache immediately, refresh the cache in the background.
// Bump VERSION when the list of app files changes.
const VERSION = 'guihua-v1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/store.js', 'js/pinyin.js', 'js/deckio.js', 'js/srs.js', 'js/tts.js', 'js/legacy.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'decks/index.json',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    // the app asks for decks with cache: 'no-cache'; ignore query/cache mode for the lookup
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then(res => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => cached);
    // deck files: prefer fresh data when online so deck updates arrive promptly
    if (url.pathname.includes('/decks/')) return network.then(r => r || cached);
    return cached || network;
  }));
});
