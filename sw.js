const CACHE_NAME = 'pokeidle200-v10';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/style.css',
  './js/main.js',
  './js/engine/dataLoader.js',
  './js/engine/saveManager.js',
  './js/engine/mapEngine.js',
  './js/engine/battleEngine.js',
  './js/engine/idleAI.js',
  './js/engine/offlineSim.js',
  './js/ui/hud.js',
  './data/config.json',
  './data/types.json',
  './data/regions.json',
  './data/pokemon_base.json',
  './data/maps/kanto_pallet.json',
  './data/maps/kanto_route1.json',
  './data/maps/kanto_viridian.json',
  './data/maps/kanto_route2.json',
  './assets/tilesets/hoenn_tileset.png',
  './assets/sprites/characters/brendan.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// NETWORK-FIRST: always gets fresh GitHub Pages updates immediately (even in Brave),
// and falls back to offline cache automatically when there is no internet.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res && (res.status === 200 || res.type === 'opaque')) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(e.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
