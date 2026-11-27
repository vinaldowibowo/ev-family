/* EV Family service worker: aplikasi tetap terbuka cepat dan bisa dibuka tanpa sinyal.
   Data keuangan TIDAK disimpan di sini (hanya file tampilan). Naikkan VERSION setiap mengunggah file baru. */
const VERSION = 'evf-0.5.0';
const SHELL = ['./', 'index.html', 'styles.css?v=0.5.0', 'app.js?v=0.5.0', 'config.js?v=0.5.0', 'manifest.webmanifest',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // API & Google lewat jaringan biasa
  e.respondWith(
    caches.open(VERSION).then((cache) => cache.match(req, { ignoreSearch: req.mode === 'navigate' }).then((hit) => {
      const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit || cache.match('index.html'));
      return hit || net;
    }))
  );
});
