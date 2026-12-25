'use strict';
const CACHE = 'awantura-v51';
const ASSETS = [
  '/',
  '/index.html',
  '/style.css',
  '/fonts.css',
  '/app.js',
  '/aw-ui.js',
  '/wheel-ui.js',
  '/macao-ui.js',
  '/sound.js',
  '/music.js',
  '/fx.js',
  '/voice.js',
  '/manifest.json',
  '/icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Nie cache'ujemy Socket.io ani API
  if (url.pathname.startsWith('/socket.io') || url.pathname.startsWith('/qr/')) return;
  event.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});