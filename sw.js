/* EV Family service worker: aplikasi tetap terbuka cepat dan bisa dibuka tanpa sinyal.
   Data keuangan TIDAK disimpan di sini (hanya file tampilan). Naikkan VERSION setiap mengunggah file baru.
   v0.6.0: halaman utama diambil dari jaringan dulu (versi baru langsung terpakai); cadangan offline tetap ada. */
const VERSION = 'evf-0.9.0';
const SHELL = ['./', 'index.html', 'styles.css?v=0.9.0', 'app.js?v=0.9.0', 'config.js?v=0.9.0', 'manifest.webmanifest',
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

/* ---------- v0.7: push notification. Push datang tanpa isi; isinya diambil dari server dengan kode perangkat. */
const AUTH_URL = new URL('__evf_auth', self.registration.scope).href;
const SEEN_URL = new URL('__evf_seen', self.registration.scope).href;
async function fetchNotifs() {
  const c = await caches.open('evf-auth');
  const r = await c.match(AUTH_URL);
  if (!r) return null;
  const a = await r.json();
  const res = await fetch(a.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'notif.ambil', data: {}, token: a.token }) });
  const j = await res.json();
  return j && j.ok ? (j.data || []) : null;
}
async function onPush() {
  let list = null;
  try { list = await fetchNotifs(); } catch (err) { list = null; }
  const store = await caches.open('evf-notif');
  const seenRes = await store.match(SEEN_URL);
  let seen = seenRes ? await seenRes.json() : [];
  const fresh = (list || []).filter((n) => seen.indexOf(n.id) < 0).slice(0, 3).reverse();
  // iPhone mewajibkan setiap push menampilkan notifikasi
  const show = fresh.length ? fresh : (list && list.length ? [list[0]] : [{ id: 'evf-umum', judul: 'EV Family', isi: 'Ada pengingat baru. Ketuk untuk membuka.', url: '#/beranda' }]);
  await Promise.all(show.map((n) => self.registration.showNotification(n.judul, {
    body: n.isi || '', tag: n.id, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: n.url || '#/beranda' } })));
  seen = seen.concat(fresh.map((n) => n.id)).slice(-60);
  await store.put(SEEN_URL, new Response(JSON.stringify(seen), { headers: { 'Content-Type': 'application/json' } }));
}
self.addEventListener('push', (e) => { e.waitUntil(onPush()); });
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.url) || '#/beranda';
  const route = hash.replace(/^#\//, '');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.postMessage({ type: 'go', route }); return c.focus(); } }
    return self.clients.openWindow(new URL(hash, self.registration.scope).href);
  }));
});
