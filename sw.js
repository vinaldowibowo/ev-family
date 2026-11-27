/* EV Family service worker: aplikasi tetap terbuka cepat dan bisa dibuka tanpa sinyal.
   Data keuangan TIDAK disimpan di sini (hanya file tampilan). Naikkan VERSION setiap mengunggah file baru.
   v0.6.0: halaman utama diambil dari jaringan dulu (versi baru langsung terpakai); cadangan offline tetap ada. */
const VERSION = 'evf-0.6.0';
const SHELL = ['./', 'index.html', 'styles.css?v=0.6.0', 'app.js?v=0.6.0', 'config.js?v=0.6.0', 'manifest.webmanifest',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  // cache:'reload' melewati cache HTTP/CDN supaya yang tersimpan benar-benar file terbaru.
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) =>
    fetch(new Request(u, { cache: 'reload' })).then((res) => { if (!res.ok) throw new Error(u + ' ' + res.status); return c.put(u, res); })
  ))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // API & Google lewat jaringan biasa
  if (req.mode === 'navigate') {
    // Jaringan dulu: begitu file baru diunggah, aplikasi langsung memakainya. Tanpa sinyal → salinan tersimpan.
    e.respondWith(fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('index.html', copy)); } return res; })
      .catch(() => caches.open(VERSION).then((c) => c.match('index.html'))));
    return;
  }
  // File lain berversi (?v=…): ambil dari simpanan, kalau belum ada ambil dari jaringan lalu simpan.
  e.respondWith(caches.open(VERSION).then((cache) => cache.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  }))));
});
