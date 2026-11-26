/* EV Family — aplikasi web (Fase 3: login + modul keuangan) */
(function () {
  'use strict';

  var CFG = window.EVF_CONFIG || {};
  var APP_VERSION = '0.3.0';
  var TZ = 'Asia/Jakarta';
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var KELOMPOK = ['Investasi', 'Dana Darurat', 'Dana Pensiun', 'Emas', 'Kendaraan'];
  var STALE_MS = 2 * 60 * 1000;
  var root = document.getElementById('app');

  /* ============================================================ storage */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('evf_' + k); return v === null ? (d === undefined ? null : d) : JSON.parse(v); } catch (e) { return d === undefined ? null : d; } },
    set: function (k, v) { try { localStorage.setItem('evf_' + k, JSON.stringify(v)); } catch (e) { /* penuh/privat */ } },
    del: function (k) { try { localStorage.removeItem('evf_' + k); } catch (e) { /* abaikan */ } },
    clearAll: function () { try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('evf_') === 0) localStorage.removeItem(k); }); } catch (e) { /* abaikan */ } }
  };

  /* ============================================================ state */
  var S = {
    route: 'beranda',
    me: store.get('me'),
    boot: store.get('boot'),
    tx: store.get('tx', {}),          // { 'yyyy-mm': [transaksi] }
    txAt: store.get('txAt', {}),      // waktu muat per bulan
    aset: store.get('aset'),
    budget: store.get('budget', {}),  // { 'yyyy-mm': [{kategori, nominal}] }
    pos: store.get('pos', {}),        // { tahun: [pos] }
    tx12: store.get('tx12'),
    weather: store.get('weather'),
    outbox: store.get('outbox', []),
    month: null,
    year: null,
    filter: { kat: '', akun: '', pem: '' },
    form: null,
    sheet: null,
    loading: {},
    lastLoad: {}
  };
  function persist(k) { store.set(k, S[k]); }

  /* ============================================================ utils */
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function todayStr() {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    var o = {}; p.forEach(function (x) { o[x.type] = x.value; });
    return o.year + '-' + o.month + '-' + o.day;
  }
  function hourNow() { return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date())) % 24; }
  function monthOf(d) { return String(d).slice(0, 7); }
  function addMonth(m, n) { var y = Number(m.slice(0, 4)), mm = Number(m.slice(5, 7)) + n; while (mm > 12) { mm -= 12; y++; } while (mm < 1) { mm += 12; y--; } return y + '-' + (mm < 10 ? '0' : '') + mm; }
  function monthLabel(m) { return BULAN[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4); }
  function dayLabel(d) { var y = +d.slice(0, 4), m = +d.slice(5, 7), dd = +d.slice(8, 10); var w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); return HARI[w] + ', ' + dd + ' ' + BLN[m - 1]; }
  function dateLong(d) { var y = +d.slice(0, 4), m = +d.slice(5, 7), dd = +d.slice(8, 10); var w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); return HARI[w] + ', ' + dd + ' ' + BULAN[m - 1] + ' ' + y; }
  function dShort(d) { return d ? (+d.slice(8, 10)) + ' ' + BLN[+d.slice(5, 7) - 1] : ''; }
  function rp(n) { n = Math.round(Number(n) || 0); return (n < 0 ? '−' : '') + 'Rp' + Math.abs(n).toLocaleString('id-ID'); }
  function dec(x, d) { return x.toFixed(d).replace(/\.?0+$/, '').replace('.', ','); }
  function rpS(n) {
    n = Number(n) || 0; var a = Math.abs(n), s = n < 0 ? '−' : '';
    if (a >= 1e9) return s + 'Rp' + dec(a / 1e9, 2) + ' M';
    if (a >= 1e6) return s + 'Rp' + dec(a / 1e6, 1) + ' jt';
    if (a >= 1e3) return s + 'Rp' + Math.round(a / 1e3) + 'rb';
    return s + 'Rp' + a;
  }
  function digits(s) { return Number(String(s || '').replace(/[^\d]/g, '')) || 0; }
  function err(code, msg) { var e = new Error(msg); e.code = code; return e; }
  function byId(list, key) { var o = {}; (list || []).forEach(function (x) { o[x[key || 'id']] = x; }); return o; }
  function memberName(id) { var a = byId(S.boot && S.boot.anggota)[id]; return a ? a.nama : (id || ''); }
  function abbr(s) { var w = String(s || '').replace(/[^A-Za-z ]/g, ' ').trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : String(s || '?').slice(0, 2)).toUpperCase(); }

  var ICON = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14h2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    next: '<path d="M9 6l6 6-6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    cloudsun: '<circle cx="8" cy="8" r="3"/><path d="M8 2.5v1M2.5 8h1M4.1 4.1l.7.7M11.9 4.1l-.7.7"/><path d="M9 19a4 4 0 0 1 .4-7.9 5 5 0 0 1 9.4 1.4A3.3 3.3 0 0 1 18.5 19z"/>',
    cloud: '<path d="M7 18a4.5 4.5 0 0 1 .5-9 6 6 0 0 1 11.3 1.8A3.8 3.8 0 0 1 18 18z"/>',
    rain: '<path d="M7 15a4 4 0 0 1 .5-8 5 5 0 0 1 9.6 1.5A3.5 3.5 0 0 1 17 15z"/><path d="M8 18l-1 2M12 18l-1 2M16 18l-1 2"/>',
    storm: '<path d="M7 15a4 4 0 0 1 .5-8 5 5 0 0 1 9.6 1.5A3.5 3.5 0 0 1 17 15z"/><path d="M12 15l-2 4h4l-2 4"/>',
    fog: '<path d="M4 10h16M4 14h16M6 18h12M7 6h10"/>'
  };
  function svg(name, size, sw) { return '<svg width="' + (size || 22) + '" height="' + (size || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.8) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[name] + '</svg>'; }

  /* ============================================================ toast */
  var toastTimer = null;
  function toast(msg) {
    var t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2800);
  }

  /* ============================================================ API */
  function configured() { return CFG.API_URL && CFG.API_URL.indexOf('http') === 0; }
  function api(action, data, tokenOverride) {
    if (!configured()) return Promise.reject(err('config', 'URL API belum diisi di config.js'));
    var token = tokenOverride || store.get('token');
    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, data: data || {}, token: token })
    }).catch(function () { throw err('offline', 'Tidak ada koneksi internet'); })
      .then(function (res) { return res.json().catch(function () { throw err('server', 'Respons server tidak valid'); }); })
      .then(function (j) {
        if (!j.ok) {
          if ((j.error === 'auth' || j.error === 'forbidden') && !tokenOverride) authLost(j.message);
          throw err(j.error, j.message);
        }
        return j.data;
      });
  }
  function authLost(msg) {
    store.del('token'); S.me = null; store.del('me');
    toast(msg || 'Silakan login ulang');
    render();
  }

  /* ============================================================ data loading */
  var failAt = {};
  function once(key, fn) {
    if (S.loading[key]) return S.loading[key];
    if (failAt[key] && Date.now() - failAt[key] < 20000) return Promise.reject(err('skip', ''));
    var p = fn().then(function (v) { delete S.loading[key]; delete failAt[key]; S.lastLoad[key] = Date.now(); return v; },
      function (e) { delete S.loading[key]; failAt[key] = Date.now(); throw e; });
    S.loading[key] = p;
    return p;
  }
  function fresh(key) { return S.lastLoad[key] && Date.now() - S.lastLoad[key] < STALE_MS; }
  function quietFail(e) { if (e && e.code !== 'auth' && e.code !== 'forbidden' && e.code !== 'skip') { if (e.code === 'offline') toast('Offline — menampilkan data terakhir'); else toast(e.message || 'Gagal memuat'); } }

  function loadBoot(force) {
    if (!force && S.boot && fresh('boot')) return Promise.resolve(S.boot);
    return once('boot', function () {
      return api('bootstrap').then(function (b) { S.boot = b; persist('boot'); if (b.saya) { S.me = b.saya; store.set('me', S.me); } render(); return b; });
    });
  }
  function loadMonth(m, force) {
    if (!force && S.tx[m] && fresh('tx' + m)) return Promise.resolve(S.tx[m]);
    return once('tx' + m, function () {
      return api('transaksi.list', { bulan: m }).then(function (list) {
        var pend = (S.tx[m] || []).filter(function (t) { return t._pending; });
        S.tx[m] = pend.concat(list); S.txAt[m] = Date.now(); persist('tx'); persist('txAt'); render(); return S.tx[m];
      });
    });
  }
  function loadAset(force) {
    if (!force && S.aset && fresh('aset')) return Promise.resolve(S.aset);
    return once('aset', function () { return api('aset.list').then(function (a) { S.aset = a; persist('aset'); render(); return a; }); });
  }
  function loadBudget(m, force) {
    if (!force && S.budget[m] && fresh('bg' + m)) return Promise.resolve(S.budget[m]);
    return once('bg' + m, function () { return api('anggaran.list', { bulan: m }).then(function (l) { S.budget[m] = l; persist('budget'); render(); return l; }); });
  }
  function loadPos(y, force) {
    if (!force && S.pos[y] && fresh('pos' + y)) return Promise.resolve(S.pos[y]);
    return once('pos' + y, function () { return api('pos.list', { tahun: y }).then(function (l) { S.pos[y] = l; persist('pos'); render(); return l; }); });
  }
  function loadTx12(force) {
    var today = todayStr();
    if (!force && S.tx12 && S.tx12.sampai === today && fresh('tx12')) return Promise.resolve(S.tx12);
    var dari = addMonth(monthOf(today), -11) + '-01';
    return once('tx12', function () { return api('transaksi.list', { dari: dari, sampai: today }).then(function (l) { S.tx12 = { dari: dari, sampai: today, list: l }; persist('tx12'); render(); return S.tx12; }); });
  }

  /* ============================================================ domain */
  function katMap() { return byId(S.boot ? S.boot.kategori : [], 'kode'); }
  function akunMap() { return byId(S.boot ? S.boot.akun : []); }
  function asetMap() { return byId(S.boot ? S.boot.aset : []); }
  function summarize(list) {
    var kat = katMap(), akun = akunMap();
    var o = { masuk: 0, keluar: 0, inti: 0, nonInti: 0, ditabung: 0, antar: 0, perKat: {}, n: 0 };
    (list || []).forEach(function (t) {
      var n = Number(t.nominal) || 0; o.n++;
      if (t.jenis === 'pemasukan') o.masuk += n;
      else if (t.jenis === 'transfer') { if (t.akun_tujuan_id && akun[t.akun_tujuan_id]) o.antar += n; else o.ditabung += n; }
      else {
        o.keluar += n;
        var k = kat[t.kategori]; if (!k || k.inti) o.inti += n; else o.nonInti += n;
        o.perKat[t.kategori] = (o.perKat[t.kategori] || 0) + n;
      }
    });
    o.sisa = o.masuk - o.keluar - o.ditabung;
    return o;
  }
  function judul(t) { return (t.catatan || '').trim() || (t.keterangan || '').trim() || '(tanpa judul)'; }
  function akunLabel(id) {
    var a = akunMap()[id]; if (a) return a.penyedia + ' · ' + memberName(a.pemilik);
    var s = asetMap()[id]; if (s) return s.nama + (s.keterangan ? ' ' + s.keterangan : '');
    return id || '-';
  }
  function logoHtml(a, size) {
    var cls = 'logo' + (size ? ' ' + size : '');
    var colors = { BNI: '#3D6B8C', Mandiri: '#2F4E7A', ShopeePay: '#9C4A2A', LinkAja: '#8E2F3A', Tunai: '#4F6B3A' };
    var txt = a.penyedia === 'Tunai' ? 'Rp' : a.penyedia === 'ShopeePay' ? 'SPay' : a.penyedia === 'LinkAja' ? 'LA' : a.penyedia === 'Mandiri' ? 'MDR' : a.penyedia === 'BNI' ? 'BNI' : abbr(a.penyedia);
    return '<span class="' + cls + '" style="background:' + (colors[a.penyedia] || '#55617A') + '">' + esc(txt) +
      (a.logo_url ? '<img src="' + esc(a.logo_url) + '" alt="" loading="lazy" onerror="this.remove()">' : '') + '</span>';
  }
  function txIcon(t) {
    if (t.jenis === 'pemasukan') return '<span class="ic in">IN</span>';
    if (t.jenis === 'transfer') return '<span class="ic tf">TF</span>';
    return '<span class="ic">' + esc(abbr((katMap()[t.kategori] || {}).nama || t.kategori)) + '</span>';
  }
  function txRow(t) {
    var k = katMap()[t.kategori];
    var amtCls = t.jenis === 'pemasukan' ? ' in' : t.jenis === 'transfer' ? ' tf' : '';
    var sign = t.jenis === 'pemasukan' ? '+' : t.jenis === 'pengeluaran' ? '−' : '';
    var sub2 = akunLabel(t.akun_id) + (t.jenis === 'transfer' && t.akun_tujuan_id ? ' → ' + akunLabel(t.akun_tujuan_id) : '');
    var tags = '';
    if (t.pos_tahunan_id) tags += '<span class="tag">Pos tahunan</span>';
    if (t.tak_terduga) tags += '<span class="tag bad">Tak terduga</span>';
    return '<button class="item' + (t._pending ? ' pending' : '') + '" data-act="edit-tx" data-id="' + esc(t.id) + '">' + txIcon(t) +
      '<span class="grow"><span class="t">' + esc(judul(t)) + '</span><span class="s">' + esc((t.keterangan || '-') + ' · ' + (k ? k.nama : t.kategori)) +
      '</span><span class="s">' + esc(sub2) + (t._pending ? ' · menyimpan…' : '') + '</span>' + tags + '</span>' +
      '<span class="amt' + amtCls + '">' + sign + rp(t.nominal).replace('Rp', 'Rp') + '</span></button>';
  }

  /* ============================================================ outbox (offline) */
  function flushOutbox() {
    if (!S.outbox.length || !navigator.onLine || !store.get('token')) return;
    var item = S.outbox[0];
    api(item.action, item.data).then(function (saved) {
      S.outbox.shift(); persist('outbox');
      if (item.tempId && saved && saved.id) replaceTx(item.tempId, saved);
      flushOutbox();
    }).catch(function (e) {
      if (e.code !== 'offline') { S.outbox.shift(); persist('outbox'); if (item.tempId) removeTx(item.tempId); toast('Gagal mengirim: ' + e.message); flushOutbox(); }
    });
  }
  function upsertTx(t) {
    var m = monthOf(t.tanggal);
    Object.keys(S.tx).forEach(function (k) { S.tx[k] = S.tx[k].filter(function (x) { return x.id !== t.id; }); });
    S.tx[m] = [t].concat(S.tx[m] || []);
    persist('tx');
  }
  function replaceTx(oldId, t) { removeTx(oldId, true); upsertTx(t); render(); }
  function removeTx(id, quiet) { Object.keys(S.tx).forEach(function (k) { S.tx[k] = S.tx[k].filter(function (x) { return x.id !== id; }); }); persist('tx'); if (!quiet) render(); }
  function findTx(id) { var hit = null; Object.keys(S.tx).forEach(function (k) { S.tx[k].forEach(function (x) { if (x.id === id) hit = x; }); }); return hit; }

  /* ============================================================ navigation */
  var ROUTES = {};
  function go(route, opts) {
    S.route = route; S.sheet = null;
    if (opts && opts.form) S.form = opts.form;
    if (location.hash !== '#/' + route) history.pushState(null, '', '#/' + route);
    window.scrollTo(0, 0);
    render();
  }
  window.addEventListener('popstate', function () { S.route = (location.hash.replace('#/', '') || 'beranda'); S.sheet = null; render(); });

  function nav(active) {
    function b(route, icon, label, soon) {
      return '<button class="' + (active === route ? 'on' : '') + (soon ? ' soon' : '') + '" data-act="' + (soon ? 'soon' : 'go') + '" data-to="' + route + '" aria-label="' + label + '">' + svg(icon) + label + '</button>';
    }
    return '<nav class="nav">' + b('beranda', 'home', 'Beranda') + b('uang', 'wallet', 'Uang') +
      '<button data-act="new-tx" aria-label="Catat transaksi"><span class="plus">' + svg('plus', 22, 2.4) + '</span></button>' +
      b('kalender', 'cal', 'Kalender', true) + b('tugas', 'task', 'Tugas', true) + '</nav>';
  }
  function topBar(title, back, right) {
    return '<div class="top">' + (back ? '<button class="icon-btn" data-act="go" data-to="' + back + '" aria-label="Kembali">' + svg('back', 20, 2) + '</button>' : '') +
      '<h1>' + esc(title) + '</h1>' + (right || '') + '</div>';
  }
  function monthSwitch(m, act) {
    return '<div class="row" style="gap:4px;background:var(--card);border:1px solid var(--border);border-radius:22px;padding:2px">' +
      '<button class="icon-btn" style="border:0;width:40px;height:40px" data-act="' + act + '" data-d="-1" aria-label="Sebelumnya">' + svg('back', 18, 2) + '</button>' +
      '<b style="font-size:14px;min-width:74px;text-align:center">' + esc(BLN[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4)) + '</b>' +
      '<button class="icon-btn" style="border:0;width:40px;height:40px" data-act="' + act + '" data-d="1" aria-label="Berikutnya">' + svg('next', 18, 2) + '</button></div>';
  }
  function loadingNote(key) { return S.loading[key] ? ' <span class="spin" aria-label="memuat"></span>' : ''; }

  /* ============================================================ screens */
  ROUTES.beranda = function () {
    var m = monthOf(todayStr());
    loadMonth(m).catch(quietFail); loadBoot().catch(quietFail);
    if (S.weather && Date.now() - S.weather.at > 30 * 60 * 1000 && store.get('geoOk')) loadWeather();
    var sum = summarize(S.tx[m]);
    var h = hourNow(), salam = h < 11 ? 'Pagi' : h < 15 ? 'Siang' : h < 18 ? 'Sore' : 'Malam';
    var w = S.weather;
    var weather = w
      ? '<button class="tile accent" data-act="weather">' + svg(weatherIcon(w.code), 44, 1.5) + '<span class="num">' + Math.round(w.temp) + '°</span><span class="row" style="gap:4px;font-size:13px;font-weight:600">' + svg('pin', 14, 2) + esc(w.place || 'Lokasi Anda') + '</span></button>'
      : '<button class="tile accent" data-act="weather">' + svg('cloudsun', 44, 1.5) + '<span style="font-size:15px;font-weight:700">Tampilkan cuaca</span><span class="small">Ketuk untuk izinkan lokasi</span></button>';
    var recent = (S.tx[m] || []).slice().sort(sortTx).slice(0, 5);
    return '<div class="app">' +
      '<div class="top hello"><div style="flex:1"><small>' + esc(dateLong(todayStr())) + '</small><h1>' + salam + ', ' + esc(S.me ? S.me.nama : '') + '</h1></div>' +
      '<button class="avatar" data-act="go" data-to="pengaturan" aria-label="Pengaturan">' + esc(S.me ? S.me.id : '?') + '</button></div>' +
      '<div class="grid2">' + weather +
      '<button class="tile" data-act="soon"><span class="lbl">Tugas hari ini</span><span class="num" style="font-size:28px">Segera</span><span class="small muted">Hadir di Fase 4</span></button></div>' +
      '<div class="chips"><button class="chip dark" data-act="new-tx">' + svg('plus', 16, 2.2) + 'Transaksi</button><button class="chip" style="min-height:44px" data-act="go" data-to="anggaran">Anggaran</button><button class="chip" style="min-height:44px" data-act="go" data-to="akun">Akun &amp; aset</button></div>' +
      '<button class="card deep" style="border:0;text-align:left;display:flex;flex-direction:column;gap:10px" data-act="go" data-to="uang">' +
      '<span class="lbl">Sisa uang ' + esc(BULAN[+m.slice(5, 7) - 1]) + loadingNote('tx' + m) + '</span><span class="big">' + rpS(sum.sisa) + '</span>' +
      '<span class="grid2" style="gap:10px"><span class="mini"><span>Masuk</span><b>' + rpS(sum.masuk) + '</b></span><span class="mini"><span>Keluar</span><b>' + rpS(sum.keluar) + '</b></span></span></button>' +
      '<div class="sec-title">Transaksi terakhir <button class="chip" data-act="go" data-to="transaksi">Semua</button></div>' +
      (recent.length ? '<div class="list">' + recent.map(txRow).join('') + '</div>' : '<div class="empty">' + (S.tx[m] ? 'Belum ada transaksi bulan ini.' : 'Memuat…') + '</div>') +
      '</div>' + nav('beranda');
  };

  ROUTES.uang = function () {
    var m = S.month || (S.month = monthOf(todayStr()));
    loadMonth(m).catch(quietFail);
    var sum = summarize(S.tx[m]), kat = katMap();
    var top = Object.keys(sum.perKat).map(function (k) { return { k: k, v: sum.perKat[k] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 5);
    var pInti = sum.keluar ? Math.round(sum.inti / sum.keluar * 100) : 0;
    var aset = S.aset;
    return '<div class="app">' + topBar('Uang', null, monthSwitch(m, 'month')) +
      '<div class="card deep stack"><div class="spread"><span class="lbl">Sisa uang ' + esc(monthLabel(m)) + loadingNote('tx' + m) + '</span></div>' +
      '<span class="big">' + rpS(sum.sisa) + '</span><div class="grid3"><span class="mini"><span>Masuk</span><b>' + rpS(sum.masuk) + '</b></span><span class="mini"><span>Keluar</span><b>' + rpS(sum.keluar) + '</b></span><span class="mini"><span>Ditabung</span><b>' + rpS(sum.ditabung) + '</b></span></div></div>' +
      '<div class="grid2">' +
      linkCard('transaksi', 'Transaksi', sum.n + ' catatan bulan ini') +
      linkCard('akun', 'Akun & aset', aset ? 'Kekayaan ' + rpS(aset.kekayaanBersih) : 'Saldo & snapshot') +
      linkCard('anggaran', 'Anggaran', budgetNote(m)) +
      linkCard('pos', 'Pos tahunan', 'Pengeluaran terencana') +
      linkCard('tujuan', 'Tujuan', 'Pendidikan, pensiun, pasif') +
      linkCard('pengaturan', 'Pengaturan', 'Akun & perangkat') + '</div>' +
      '<div class="card lg stack"><b style="font-size:16px">Ke mana uang keluar</b>' +
      '<div class="bar" style="height:12px"><i style="width:' + pInti + '%;background:var(--deep)"></i><i style="width:' + (sum.keluar ? 100 - pInti : 0) + '%;background:#E0A458"></i></div>' +
      '<div class="spread small muted"><span>Inti ' + rpS(sum.inti) + '</span><span>Non-inti ' + rpS(sum.nonInti) + '</span></div>' +
      (top.length ? top.map(function (x) { return '<div class="spread"><span>' + esc(kat[x.k] ? kat[x.k].nama : x.k) + '</span><b>' + rpS(x.v) + '</b></div>'; }).join('') : '<span class="muted small">Belum ada pengeluaran.</span>') +
      '</div></div>' + nav('uang');
  };
  function linkCard(to, t, s) { return '<button class="link-card" data-act="go" data-to="' + to + '"><b>' + esc(t) + '</b><span>' + esc(s) + '</span></button>'; }
  function budgetNote(m) { var b = S.budget[m]; if (!b) return 'Batas per kategori'; return b.length ? b.length + ' kategori diatur' : 'Belum diatur'; }
  function sortTx(a, b) { return a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : (String(a.id) < String(b.id) ? 1 : -1); }

  ROUTES.transaksi = function () {
    var m = S.month || (S.month = monthOf(todayStr()));
    loadMonth(m).catch(quietFail);
    var f = S.filter, kat = katMap();
    var list = (S.tx[m] || []).filter(function (t) {
      return (!f.kat || t.kategori === f.kat) && (!f.akun || t.akun_id === f.akun) && (!f.pem || t.pemilik === f.pem);
    }).sort(sortTx);
    var groups = [], cur = null;
    list.forEach(function (t) {
      if (!cur || cur.d !== t.tanggal) { cur = { d: t.tanggal, items: [], net: 0 }; groups.push(cur); }
      cur.items.push(t); cur.net += t.jenis === 'pemasukan' ? t.nominal : t.jenis === 'pengeluaran' ? -t.nominal : 0;
    });
    var katOpts = '<option value="">Semua kategori</option>' + (S.boot ? S.boot.kategori : []).map(function (k) { return '<option value="' + esc(k.kode) + '"' + (f.kat === k.kode ? ' selected' : '') + '>' + esc(k.nama) + '</option>'; }).join('');
    var akunOpts = '<option value="">Semua akun</option>' + (S.boot ? S.boot.akun : []).map(function (a) { return '<option value="' + esc(a.id) + '"' + (f.akun === a.id ? ' selected' : '') + '>' + esc(a.penyedia + ' · ' + memberName(a.pemilik)) + '</option>'; }).join('');
    var pem = ['', 'V', 'E'].map(function (p) { return '<button class="chip' + (f.pem === p ? ' on' : '') + '" data-act="f-pem" data-v="' + p + '">' + (p ? esc(memberName(p)) : 'Berdua') + '</button>'; }).join('');
    return '<div class="app">' + topBar('Transaksi', 'uang', '<button class="icon-btn" data-act="reload-month" aria-label="Muat ulang">' + svg('refresh', 20, 2) + '</button>') +
      '<div class="row" style="justify-content:center">' + monthSwitch(m, 'month') + '</div>' +
      '<div class="grid2"><select class="input" data-f="filter.kat" aria-label="Filter kategori">' + katOpts + '</select><select class="input" data-f="filter.akun" aria-label="Filter akun">' + akunOpts + '</select></div>' +
      '<div class="chips">' + pem + '</div>' +
      (groups.length ? groups.map(function (g) {
        return '<div class="day-head"><span>' + esc(dayLabel(g.d)) + '</span><span>' + (g.net > 0 ? '+' : '') + rp(g.net) + '</span></div><div class="list">' + g.items.map(txRow).join('') + '</div>';
      }).join('') : '<div class="empty">' + (S.tx[m] ? 'Tidak ada transaksi.' : 'Memuat…' + loadingNote('tx' + m)) + '</div>') +
      '<p class="small muted center">Judul = Catatan; jika kosong memakai Keterangan.</p></div>' + nav('uang');
  };

  /* ---------- form transaksi */
  function newForm(src) {
    var lastAkun = store.get('lastAkun');
    var myAkun = (S.boot ? S.boot.akun : []).filter(function (a) { return S.me && a.pemilik === S.me.id; })[0];
    var f = { id: null, jenis: 'pengeluaran', kategori: 'DAILY_LIVING', keterangan: '', catatan: '', nominal: 0,
      akun_id: lastAkun || (myAkun ? myAkun.id : ''), akun_tujuan_id: '', pos_tahunan_id: '', pakaiPos: false, tak_terduga: false, tanggal: todayStr() };
    if (src) Object.keys(f).forEach(function (k) { if (src[k] !== undefined) f[k] = src[k]; });
    f.pakaiPos = !!f.pos_tahunan_id;
    if (!f.keterangan) { var first = ketFor(f.kategori)[0]; f.keterangan = first || ''; }
    return f;
  }
  function ketFor(kode) { return (S.boot ? S.boot.keterangan : []).filter(function (k) { return k.kategori === kode; }).map(function (k) { return k.nama; }); }
  function katForJenis(j) { return (S.boot ? S.boot.kategori : []).filter(function (k) { return k.jenis === j; }); }

  ROUTES.catat = function () {
    if (!S.form) S.form = newForm();
    var f = S.form, akun = S.boot ? S.boot.akun : [];
    var year = Number(f.tanggal.slice(0, 4));
    loadPos(year).catch(quietFail);
    var jenisBtns = [['pengeluaran', 'Pengeluaran'], ['pemasukan', 'Pemasukan'], ['transfer', 'Transfer']].map(function (j) {
      return '<button class="' + (f.jenis === j[0] ? 'on' : '') + '" data-act="f-jenis" data-v="' + j[0] + '">' + j[1] + '</button>';
    }).join('');
    var kats = katForJenis(f.jenis);
    var katHtml = f.jenis === 'pengeluaran' ? '<div class="field"><span class="flabel">Kategori</span><div class="chips">' + kats.map(function (k) {
      return '<button class="chip' + (f.kategori === k.kode ? ' on' : '') + '" data-act="f-kat" data-v="' + esc(k.kode) + '">' + esc(k.nama) + '</button>';
    }).join('') + '</div></div>' : '';
    var kets = ketFor(f.kategori);
    if (f.keterangan && kets.indexOf(f.keterangan) < 0) kets = kets.concat([f.keterangan]);
    var ketHtml = '<div class="field"><span class="flabel">Keterangan <span class="muted" style="font-weight:500">· ' + esc((katMap()[f.kategori] || {}).nama || '') + '</span></span><div class="chips">' +
      kets.map(function (k) { return '<button class="chip' + (f.keterangan === k ? ' on' : '') + '" data-act="f-ket" data-v="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') +
      '<button class="chip" data-act="f-ket-new">+ lainnya</button></div></div>';
    var akunHtml = '<div class="field"><span class="flabel">' + (f.jenis === 'pemasukan' ? 'Masuk ke akun' : 'Dari akun') + '</span><div class="akun-grid">' + akun.map(function (a) {
      return '<button class="akun-opt' + (f.akun_id === a.id ? ' on' : '') + '" data-act="f-akun" data-v="' + esc(a.id) + '">' + logoHtml(a) + '<span><b>' + esc(a.penyedia) + '</b><span>' + esc(memberName(a.pemilik)) + '</span></span></button>';
    }).join('') + '</div><span class="small muted">Pemilik otomatis dari akun: <b style="color:var(--ink)">' + esc(memberName((akunMap()[f.akun_id] || {}).pemilik)) + '</b></span></div>';
    var tujuanHtml = '';
    if (f.jenis === 'transfer') {
      var opts = '<option value="">Tabungan/investasi (tanpa akun tujuan)</option><optgroup label="Rekening & e-wallet">' + akun.filter(function (a) { return a.id !== f.akun_id; }).map(function (a) {
        return '<option value="' + esc(a.id) + '"' + (f.akun_tujuan_id === a.id ? ' selected' : '') + '>' + esc(a.penyedia + ' · ' + memberName(a.pemilik)) + '</option>';
      }).join('') + '</optgroup><optgroup label="Aset">' + (S.boot ? S.boot.aset : []).map(function (s) {
        return '<option value="' + esc(s.id) + '"' + (f.akun_tujuan_id === s.id ? ' selected' : '') + '>' + esc(s.nama + (s.keterangan ? ' · ' + s.keterangan : '') + (s.pemilik ? ' · ' + memberName(s.pemilik) : '')) + '</option>';
      }).join('') + '</optgroup>';
      tujuanHtml = '<div class="field"><label for="f-tujuan">Ke tujuan</label><select id="f-tujuan" class="input" data-f="form.akun_tujuan_id">' + opts + '</select></div>';
    }
    var posList = (S.pos[year] || S.boot && S.boot.posTahunan || []).filter(function (p) { return Number(p.tahun) === year; });
    var posHtml = f.jenis === 'pengeluaran' ? '<div class="toggle-row"><span><b style="font-size:14px">Tandai pos tahunan</b><br><span class="small muted">Sewa, servis, pajak, THR</span></span>' +
      '<button class="switch" aria-label="Tandai pos tahunan" aria-pressed="' + (f.pakaiPos ? 'true' : 'false') + '" data-act="f-pos"></button></div>' +
      (f.pakaiPos ? (posList.length ? '<div class="chips">' + posList.map(function (p) { return '<button class="chip' + (f.pos_tahunan_id === p.id ? ' on' : '') + '" data-act="f-pos-id" data-v="' + esc(p.id) + '">' + esc(p.nama) + '</button>'; }).join('') + '</div>' : '<div class="banner">Belum ada pos tahunan ' + year + '. Buat di menu Uang → Pos tahunan.</div>') : '') +
      '<div class="toggle-row"><span><b style="font-size:14px">Tak terduga</b><br><span class="small muted">Tidak dianggarkan, dari dana darurat</span></span><button class="switch" aria-label="Tak terduga" aria-pressed="' + (f.tak_terduga ? 'true' : 'false') + '" data-act="f-tt"></button></div>' : '';
    return '<div class="app no-nav">' +
      '<div class="top"><h1>' + (f.id ? 'Ubah transaksi' : 'Catat transaksi') + '</h1><button class="icon-btn" data-act="close-form" aria-label="Tutup">' + svg('close', 18, 2.2) + '</button></div>' +
      '<div class="seg">' + jenisBtns + '</div>' +
      '<div class="field center"><label for="f-nominal" class="muted" style="font-weight:500">Nominal</label><input id="f-nominal" class="amount" inputmode="numeric" autocomplete="off" placeholder="Rp 0" value="' + (f.nominal ? 'Rp ' + Number(f.nominal).toLocaleString('id-ID') : '') + '" data-f="form.nominal"></div>' +
      '<div class="field"><label for="f-catatan">Catatan <span class="muted" style="font-weight:500">(jadi judul transaksi)</span></label><input id="f-catatan" class="input" maxlength="200" value="' + esc(f.catatan) + '" data-f="form.catatan" placeholder="mis. gaji mbak"></div>' +
      katHtml + ketHtml + akunHtml + tujuanHtml + posHtml +
      '<div class="field"><label for="f-tanggal">Tanggal</label><input id="f-tanggal" type="date" class="input" value="' + esc(f.tanggal) + '" data-f="form.tanggal"></div>' +
      '<button class="btn block" data-act="save-tx">Simpan</button>' +
      (f.id ? '<button class="btn block danger" data-act="del-tx">Hapus transaksi</button>' : '') +
      '</div>';
  };

  function saveTx() {
    var f = S.form;
    if (!f.nominal || f.nominal <= 0) return toast('Isi nominal dulu');
    if (!f.akun_id) return toast('Pilih akun');
    if (f.jenis === 'pengeluaran' && f.pakaiPos && !f.pos_tahunan_id) return toast('Pilih pos tahunan atau matikan tandanya');
    var payload = { tanggal: f.tanggal, jenis: f.jenis, kategori: f.kategori, keterangan: f.keterangan, catatan: f.catatan.trim(),
      nominal: f.nominal, akun_id: f.akun_id, akun_tujuan_id: f.jenis === 'transfer' ? f.akun_tujuan_id : '',
      pos_tahunan_id: f.jenis === 'pengeluaran' && f.pakaiPos ? f.pos_tahunan_id : '', tak_terduga: f.jenis === 'pengeluaran' && f.tak_terduga };
    var a = akunMap()[f.akun_id];
    var isEdit = !!f.id;
    var before = isEdit ? findTx(f.id) : null;
    var temp = Object.assign({}, payload, { id: f.id || ('tmp' + Date.now()), pemilik: a ? a.pemilik : '', _pending: true });
    upsertTx(temp);
    store.set('lastAkun', f.akun_id);
    S.form = null; S.month = monthOf(f.tanggal);
    go('transaksi');
    var action = isEdit ? 'transaksi.ubah' : 'transaksi.tambah';
    var data = isEdit ? Object.assign({ id: f.id }, payload) : payload;
    api(action, data).then(function (saved) { replaceTx(temp.id, saved); toast('Tersimpan'); })
      .catch(function (e) {
        if (e.code === 'offline' && !isEdit) { S.outbox.push({ action: action, data: data, tempId: temp.id }); persist('outbox'); toast('Offline — akan dikirim otomatis'); return; }
        if (before) upsertTx(before); else removeTx(temp.id, true);
        render(); toast('Gagal menyimpan: ' + e.message);
      });
  }
  function deleteTx() {
    var f = S.form; if (!f || !f.id) return;
    if (!confirm('Hapus transaksi ini?')) return;
    var before = findTx(f.id);
    removeTx(f.id, true); S.form = null; go('transaksi');
    api('transaksi.hapus', { id: f.id }).then(function () { toast('Dihapus'); })
      .catch(function (e) { if (before) { upsertTx(before); render(); } toast('Gagal menghapus: ' + e.message); });
  }

  /* ---------- akun & aset */
  ROUTES.akun = function () {
    loadAset().catch(quietFail);
    var a = S.aset;
    if (!a) return '<div class="app">' + topBar('Akun & aset', 'uang') + '<div class="empty">Memuat…' + loadingNote('aset') + '</div></div>' + nav('uang');
    var noSaldo = a.akun.filter(function (x) { return x.saldo === null; }).length;
    var groups = '';
    groups += '<div class="sec-title">Rekening &amp; e-wallet <span>' + rpS(a.totalRekening) + '</span></div><div class="list">' + a.akun.map(function (x) {
      return '<button class="item" data-act="saldo-awal" data-id="' + esc(x.id) + '">' + logoHtml(x) + '<span class="grow"><span class="t">' + esc(x.penyedia) + '</span><span class="s">' + esc(memberName(x.pemilik)) + (x.sejak ? ' · sejak ' + dShort(x.sejak) : '') + '</span></span>' +
        '<span class="amt">' + (x.saldo === null ? '<span class="muted small">Atur saldo</span>' : rpS(x.saldo)) + '</span></button>';
    }).join('') + '</div>';
    KELOMPOK.forEach(function (kel) {
      var items = a.aset.filter(function (s) { return s.kelompok === kel; });
      if (!items.length) return;
      var tot = items.reduce(function (s, x) { return s + (x.nilai || 0); }, 0);
      groups += '<div class="sec-title">' + esc(kel) + ' <span>' + rpS(tot) + '</span></div><div class="list">' + items.map(function (s) {
        var sub = [s.keterangan, s.pemilik ? memberName(s.pemilik) : '', s.jumlah_satuan ? s.jumlah_satuan + ' ' + (s.satuan || '') : ''].filter(Boolean).join(' · ');
        return '<div class="item"><span class="ic">' + esc(abbr(s.nama)) + '</span><span class="grow"><span class="t">' + esc(s.nama) + '</span><span class="s">' + esc(sub || '-') + (s.bulan_nilai ? ' · ' + esc(s.bulan_nilai) : '') + '</span></span><span class="amt">' + (s.nilai === null ? '<span class="muted small">Belum diisi</span>' : rpS(s.nilai)) + '</span></div>';
      }).join('') + '</div>';
    });
    return '<div class="app">' + topBar('Akun & aset', 'uang', '<button class="icon-btn" data-act="reload-aset" aria-label="Muat ulang">' + svg('refresh', 20, 2) + '</button>') +
      '<div class="card deep stack"><span class="lbl">Kekayaan bersih · aset + rekening' + loadingNote('aset') + '</span><span class="big" style="font-size:34px">' + rpS(a.kekayaanBersih) + '</span>' +
      '<span class="small" style="color:var(--on-deep)">Aset ' + rpS(a.totalAset) + ' · rekening ' + rpS(a.totalRekening) + (noSaldo ? ' (' + noSaldo + ' rekening belum diatur)' : '') + '</span>' +
      '<button class="btn block light" style="background:var(--bg);border:0" data-act="snapshot">Isi snapshot ' + esc(BULAN[+monthOf(todayStr()).slice(5, 7) - 1]) + '</button></div>' +
      groups + '<p class="small muted center">Saldo rekening = saldo awal + transaksi sejak tanggal saldo awal.</p></div>' + nav('uang');
  };

  /* ---------- anggaran */
  ROUTES.anggaran = function () {
    var m = S.month || (S.month = monthOf(todayStr()));
    loadMonth(m).catch(quietFail); loadBudget(m).catch(quietFail);
    var sum = summarize(S.tx[m]);
    var bmap = {}; (S.budget[m] || []).forEach(function (b) { bmap[b.kategori] = b.nominal; });
    var kats = katForJenis('pengeluaran');
    var set = kats.filter(function (k) { return bmap[k.kode]; }), unset = kats.filter(function (k) { return !bmap[k.kode]; });
    function row(k) {
      var used = sum.perKat[k.kode] || 0, lim = bmap[k.kode];
      var pct = lim ? used / lim : 0;
      var color = pct >= 1 ? 'var(--bad-bar)' : pct >= 0.8 ? 'var(--warn-bar)' : 'var(--deep)';
      var state = pct >= 1 ? '<b style="color:var(--bad);font-size:12px">Lewat ' + Math.round((pct - 1) * 100) + '%</b>' : pct >= 0.8 ? '<b style="color:var(--warn);font-size:12px">Hampir habis · ' + Math.round(pct * 100) + '%</b>' : '<b style="color:var(--good);font-size:12px">Aman · ' + Math.round(pct * 100) + '%</b>';
      return '<button class="card stack" style="border:0;text-align:left;gap:8px" data-act="edit-budget" data-v="' + esc(k.kode) + '"><span class="spread"><b>' + esc(k.nama) + '</b>' + state + '</span>' +
        '<span class="bar"><i style="width:' + Math.min(100, Math.round(pct * 100)) + '%;background:' + color + '"></i></span><span class="spread small muted"><span>' + rpS(used) + ' terpakai</span><span>dari ' + rpS(lim) + '</span></span></button>';
    }
    return '<div class="app">' + topBar('Anggaran', 'uang', monthSwitch(m, 'month')) +
      (S.budget[m] && !S.budget[m].length ? '<div class="banner stack" style="gap:8px"><b>Anggaran ' + esc(monthLabel(m)) + ' masih kosong</b><span>Kategori tanpa anggaran tetap tercatat, hanya tanpa peringatan.</span><button class="chip dark" style="align-self:flex-start" data-act="budget-avg">Isi dari rata-rata 3 bulan</button></div>' : '') +
      (set.length ? '<div class="sec-title">Sudah diatur</div><div class="stack">' + set.map(row).join('') + '</div>' : '') +
      '<div class="sec-title">Belum diatur' + loadingNote('bg' + m) + (S.budget[m] && S.budget[m].length ? ' <button class="chip" data-act="budget-avg">Rata-rata 3 bln</button>' : '') + '</div><div class="list">' + unset.map(function (k) {
        return '<div class="item"><span class="grow"><span class="t">' + esc(k.nama) + '</span><span class="s">' + rpS(sum.perKat[k.kode] || 0) + ' bulan ini</span></span><button class="chip" data-act="edit-budget" data-v="' + esc(k.kode) + '">+ Atur</button></div>';
      }).join('') + '</div></div>' + nav('uang');
  };

  function budgetAverage() {
    var m = S.month, months = [addMonth(m, -1), addMonth(m, -2), addMonth(m, -3)];
    toast('Menghitung rata-rata 3 bulan…');
    Promise.all(months.map(function (x) { return loadMonth(x); })).then(function () {
      var tot = {};
      months.forEach(function (x) { var s = summarize(S.tx[x]); Object.keys(s.perKat).forEach(function (k) { tot[k] = (tot[k] || 0) + s.perKat[k]; }); });
      var items = katForJenis('pengeluaran').map(function (k) { return { kategori: k.kode, nama: k.nama, nominal: Math.round((tot[k.kode] || 0) / 3 / 50000) * 50000 }; }).filter(function (x) { return x.nominal > 0; });
      S.sheet = { type: 'budget-avg', items: items }; render();
    }).catch(quietFail);
  }

  /* ---------- pos tahunan */
  ROUTES.pos = function () {
    var y = S.year || (S.year = Number(todayStr().slice(0, 4)));
    loadPos(y).catch(quietFail);
    var list = S.pos[y];
    var nowM = monthOf(todayStr());
    var total = 0, used = 0, sisih = 0, next = null;
    (list || []).forEach(function (p) {
      total += p.nominal; used += p.terpakai;
      var endM = p.jatuh_tempo ? monthOf(p.jatuh_tempo) : y + '-12';
      var months = monthsBetween(nowM, endM);
      var rest = Math.max(0, p.nominal - p.terpakai);
      if (months > 0 && rest > 0) sisih += rest / months;
      if (p.tipe === 'terjadwal' && p.jatuh_tempo >= todayStr() && rest > 0 && (!next || p.jatuh_tempo < next.jatuh_tempo)) next = p;
    });
    var pct = total ? Math.round(used / total * 100) : 0;
    return '<div class="app">' + topBar('Pos tahunan', 'uang', '<button class="icon-btn dark" data-act="pos-new" aria-label="Tambah pos">' + svg('plus', 20, 2.2) + '</button>') +
      '<div class="row" style="justify-content:center">' + monthSwitch(y + '-01', 'year').replace(/Jan /, '') + '</div>' +
      '<div class="card extra stack"><span class="spread"><span class="small" style="color:#F6E7C8;font-weight:600">' + (list ? list.length : 0) + ' pos · ' + y + loadingNote('pos' + y) + '</span><span class="small" style="color:#F6E7C8">' + rpS(used) + ' / ' + rpS(total) + '</span></span>' +
      '<span class="bar" style="background:#A9762A"><i style="width:' + pct + '%;background:#fff"></i></span>' +
      '<span class="grid2" style="gap:8px"><span class="mini" style="background:#9C6719"><span style="color:#F6E7C8">Sisihkan per bulan</span><b>' + rpS(sisih) + '</b></span><span class="mini" style="background:#9C6719"><span style="color:#F6E7C8">Jatuh tempo terdekat</span><b>' + (next ? esc(next.nama) + ' · ' + dShort(next.jatuh_tempo) : '—') + '</b></span></span></div>' +
      (list ? (list.length ? '<div class="stack">' + list.map(function (p) {
        var r = p.nominal ? p.terpakai / p.nominal : 0;
        return '<button class="card stack" style="border:0;text-align:left;gap:8px" data-act="pos-edit" data-id="' + esc(p.id) + '"><span class="spread"><span><b>' + esc(p.nama) + '</b><br><span class="small muted">' + (p.jatuh_tempo ? dShort(p.jatuh_tempo) + ' · ' : '') + rpS(p.nominal) + (p.pemilik ? ' · ' + esc(memberName(p.pemilik)) : '') + '</span></span><span class="tag" style="' + (p.tipe === 'terjadwal' ? '' : 'background:var(--seg);color:var(--ink)') + '">' + (p.tipe === 'terjadwal' ? 'Terjadwal' : 'Fleksibel') + '</span></span>' +
          '<span class="bar thin"><i style="width:' + Math.min(100, Math.round(r * 100)) + '%;background:' + (r >= 1 ? 'var(--good)' : 'var(--warn-bar)') + '"></i></span><span class="spread small muted"><span>Terpakai ' + rpS(p.terpakai) + ' (' + p.jumlah_transaksi + ' transaksi)</span><b style="color:' + (r >= 1 ? 'var(--good)' : 'var(--warn)') + '">' + (r >= 1 ? 'Selesai' : 'Sisa ' + rpS(p.nominal - p.terpakai)) + '</b></span></button>';
      }).join('') + '</div>' : '<div class="empty">Belum ada pos tahunan untuk ' + y + '. Ketuk + untuk menambah, misalnya sewa rumah atau servis mobil.</div>') : '<div class="empty">Memuat…</div>') +
      '</div>' + nav('uang');
  };
  function monthsBetween(a, b) { return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1; }

  /* ---------- tujuan */
  ROUTES.tujuan = function () {
    loadTx12().catch(quietFail); loadAset().catch(quietFail);
    var T = {}; (S.boot ? S.boot.target : []).forEach(function (t) { if (t.tahun === null) T[t.kunci] = t.nilai; else { T[t.kunci + '_' + t.tahun] = t.nilai; if (!T[t.kunci]) T[t.kunci] = t.nilai; } });
    var intiThn = Number(T.pengeluaran_inti_tahunan) || 0, intiBln = intiThn / 12;
    var a = S.aset, list = S.tx12 ? S.tx12.list : null;
    var dd = a ? a.aset.filter(function (s) { return s.kelompok === 'Dana Darurat'; }).reduce(function (s, x) { return s + (x.nilai || 0); }, 0) : null;
    var ddBln = dd !== null && intiBln ? dd / intiBln : null;
    var ddTarget = Number(T.dana_darurat_target_bulan) || 6;
    var passive = list ? list.filter(function (t) { return t.jenis === 'pemasukan' && t.keterangan === 'Passive Income'; }).reduce(function (s, t) { return s + t.nominal; }, 0) : null;
    var passPct = passive !== null && intiThn ? passive / intiThn * 100 : null;
    var yearNow = todayStr().slice(0, 4), mNow = Number(todayStr().slice(5, 7));
    var edu = list ? list.filter(function (t) { return t.jenis === 'transfer' && t.keterangan === 'Education Fund' && t.tanggal.slice(0, 4) === yearNow; }).reduce(function (s, t) { return s + t.nominal; }, 0) : null;
    var eduPlan = (Number(T.setoran_pendidikan_bulanan) || 0) * mNow;
    var pensiun = a ? a.aset.filter(function (s) { return s.kelompok === 'Dana Pensiun' || s.id === 'kopkar'; }).reduce(function (s, x) { return s + (x.nilai || 0); }, 0) : null;
    function card(title, pct, line1, note, color) {
      return '<div class="card lg stack" style="gap:8px"><span class="spread"><b style="font-size:16px">' + title + '</b><b>' + (pct === null ? '…' : Math.round(pct) + '%') + '</b></span>' +
        '<span class="bar"><i style="width:' + Math.max(0, Math.min(100, pct || 0)) + '%;background:' + (color || 'var(--accent)') + '"></i></span><span class="small">' + line1 + '</span>' +
        (note ? '<span class="small muted" style="background:var(--bg);border-radius:12px;padding:8px 10px">' + note + '</span>' : '') + '</div>';
    }
    return '<div class="app">' + topBar('Tujuan', 'uang') + '<span class="small muted">Target dari planner Excel. Angka berjalan dari transaksi 12 bulan terakhir dan aset terbaru.' + loadingNote('tx12') + '</span>' +
      card('Dana pendidikan', eduPlan ? (edu === null ? null : edu / eduPlan * 100) : null, edu === null ? 'Memuat…' : 'Setoran ' + yearNow + ': ' + rpS(edu) + ' dari rencana ' + rpS(eduPlan),
        'Setoran ' + rpS(Number(T.setoran_pendidikan_bulanan) || 0) + '/bulan cukup sampai ' + (Number(T.tahun_setoran_pendidikan_naik) - 1 || '-') + '. Mulai ' + (T.tahun_setoran_pendidikan_naik || '-') + ' naik menjadi ±' + rpS(Number(T.setoran_pendidikan_setelah_naik) || 0) + '/bulan.') +
      card('Passive income', passPct, passive === null ? 'Memuat…' : rpS(passive) + ' dalam 12 bulan menutup pengeluaran inti ' + rpS(intiThn) + '/thn',
        'Rencana: target tercapai tahun ' + (T.tahun_target_passive_payout || '-') + ' (versi tahan inflasi ' + (T.tahun_target_passive_tahan_inflasi || '-') + ').', 'var(--deep)') +
      '<div class="grid2"><div class="card lg stack" style="gap:6px"><b>Dana darurat</b><span class="mid">' + (ddBln === null ? '…' : dec(ddBln, 1) + ' bln') + '</span><span class="small" style="color:' + (ddBln !== null && ddBln >= ddTarget ? 'var(--good)' : 'var(--warn)') + ';font-weight:700">Target ' + ddTarget + ' bulan' + (ddBln !== null ? (ddBln >= ddTarget ? ' tercapai' : ' belum') : '') + '</span></div>' +
      '<div class="card lg stack" style="gap:6px"><b>Pensiun</b><span class="mid">' + esc(T.tahun_pensiun || '-') + '</span><span class="small muted">Dana pensiun + kopkar kini ' + (pensiun === null ? '…' : rpS(pensiun)) + '</span></div></div>' +
      '<p class="small muted center">Untuk mengubah target, perbarui planner Excel lalu tab Target di Google Sheet.</p></div>' + nav('uang');
  };

  /* ---------- pengaturan */
  ROUTES.pengaturan = function () {
    return '<div class="app">' + topBar('Pengaturan', 'beranda') +
      '<div class="card lg row"><span class="avatar">' + esc(S.me ? S.me.id : '?') + '</span><span class="grow" style="flex:1"><b>' + esc(S.me ? S.me.nama : '') + '</b><br><span class="small muted">Masuk di perangkat ini</span></span></div>' +
      '<div class="list">' +
      '<button class="item" data-act="reload-all"><span class="grow"><span class="t">Muat ulang semua data</span><span class="s">Ambil data terbaru dari Google Sheet</span></span>' + svg('refresh', 18, 2) + '</button>' +
      '<button class="item" data-act="weather"><span class="grow"><span class="t">Perbarui cuaca &amp; lokasi</span><span class="s">' + (S.weather ? esc(S.weather.place || '') + ' · ' + Math.round(S.weather.temp) + '°' : 'Belum diizinkan') + '</span></span></button>' +
      '<div class="item"><span class="grow"><span class="t">Antrean offline</span><span class="s">' + S.outbox.length + ' transaksi menunggu dikirim</span></span></div>' +
      '</div>' +
      '<div class="banner">Kalender, tugas keluarga, ringkasan 06.00, notifikasi hujan, dan data tidur hadir di Fase 4–5.</div>' +
      '<button class="btn block danger" data-act="logout">Keluar dari perangkat ini</button>' +
      '<p class="small muted center">EV Family v' + APP_VERSION + '</p></div>' + nav('beranda');
  };

  function soonScreen(title) {
    return '<div class="app">' + topBar(title, 'beranda') + '<div class="empty">' + esc(title) + ' hadir di Fase 4.</div></div>' + nav(title.toLowerCase());
  }
  ROUTES.kalender = function () { return soonScreen('Kalender'); };
  ROUTES.tugas = function () { return soonScreen('Tugas'); };

  /* ---------- login */
  function loginScreen() {
    var cfgMissing = !configured() || !CFG.GOOGLE_CLIENT_ID || CFG.GOOGLE_CLIENT_ID.indexOf('TEMPEL') === 0;
    return '<div class="login"><span class="brand">EV</span><div><h1 style="margin:0;font-size:30px;letter-spacing:-0.03em">EV Family</h1><p class="muted" style="margin:6px 0 0">Keuangan, kalender, dan tugas keluarga Vinaldo &amp; Emma.</p></div>' +
      (cfgMissing ? '<div class="banner">config.js belum diisi (URL API dan Google Client ID).</div>' : '') +
      '<div class="stack"><div id="gbtn"></div><span id="gstatus" class="small muted"></span></div>' +
      '<details><summary class="small" style="cursor:pointer;color:var(--accent);font-weight:700">Masuk dengan kode perangkat</summary>' +
      '<div class="stack" style="margin-top:10px"><input id="devcode" class="input" placeholder="dev_…" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Kode perangkat">' +
      '<button class="btn block light" data-act="login-code">Masuk</button><span class="small muted">Buat kode lewat Google Sheet → menu EV Family → 4. Buat kode perangkat.</span></div></details></div>';
  }
  function mountGoogle() {
    var el = document.getElementById('gbtn'); if (!el) return;
    var status = document.getElementById('gstatus');
    if (!CFG.GOOGLE_CLIENT_ID || CFG.GOOGLE_CLIENT_ID.indexOf('TEMPEL') === 0) return;
    var tries = 0;
    (function wait() {
      if (window.google && google.accounts && google.accounts.id) {
        google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, callback: onGoogle, auto_select: false, ux_mode: 'popup', itp_support: true });
        google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'id', width: Math.min(360, el.clientWidth || 320) });
      } else if (tries++ < 50) setTimeout(wait, 200);
      else if (status) status.textContent = 'Tombol Google tidak termuat. Periksa koneksi, atau gunakan kode perangkat.';
    })();
  }
  function deviceName() { var ua = navigator.userAgent; return (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'Browser') + ' ' + todayStr(); }
  function onGoogle(resp) {
    var status = document.getElementById('gstatus');
    if (status) status.innerHTML = '<span class="spin"></span> Memverifikasi…';
    api('auth.pair', { nama_perangkat: deviceName() }, resp.credential).then(function (r) {
      store.set('token', r.token); S.me = { id: r.anggota, nama: r.nama }; store.set('me', S.me);
      afterLogin();
    }).catch(function (e) { if (status) status.textContent = e.message; });
  }
  function loginWithCode() {
    var v = (document.getElementById('devcode') || {}).value || '';
    v = v.trim(); if (v.indexOf('dev_') !== 0) return toast('Kode perangkat diawali dev_');
    api('ping', {}, v).then(function (r) {
      store.set('token', v); S.me = { id: r.anggota, nama: '' }; store.set('me', S.me);
      afterLogin();
    }).catch(function (e) { toast(e.message); });
  }
  function afterLogin() {
    S.route = 'beranda'; history.replaceState(null, '', '#/beranda');
    loadBoot(true).then(function () { render(); flushOutbox(); }).catch(quietFail);
    render();
  }

  /* ---------- weather */
  function weatherIcon(c) { c = Number(c); if (c === 0) return 'sun'; if (c <= 2) return 'cloudsun'; if (c === 3) return 'cloud'; if (c === 45 || c === 48) return 'fog'; if (c >= 95) return 'storm'; if (c >= 51) return 'rain'; return 'cloud'; }
  function loadWeather() {
    if (!navigator.geolocation) return toast('Perangkat tidak mendukung lokasi');
    navigator.geolocation.getCurrentPosition(function (pos) {
      store.set('geoOk', true);
      var lat = pos.coords.latitude, lon = pos.coords.longitude;
      var wUrl = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4) + '&current=temperature_2m,weather_code&timezone=Asia%2FJakarta';
      var gUrl = 'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4) + '&localityLanguage=id';
      Promise.all([fetch(wUrl).then(function (r) { return r.json(); }), fetch(gUrl).then(function (r) { return r.json(); }).catch(function () { return {}; })]).then(function (res) {
        var w = res[0].current || {}, g = res[1] || {};
        var place = g.city || g.locality || g.principalSubdivision || '';
        S.weather = { temp: w.temperature_2m, code: w.weather_code, place: place, at: Date.now() }; persist('weather'); render();
        var lastLoc = store.get('locSent');
        if (lastLoc !== todayStr()) api('lokasi.simpan', { lat: lat, lon: lon, nama: place }).then(function () { store.set('locSent', todayStr()); }).catch(function () { /* tidak kritis */ });
      }).catch(function () { toast('Cuaca belum bisa dimuat'); });
    }, function () { toast('Izin lokasi ditolak. Aktifkan di Pengaturan iPhone → Safari/EV Family → Lokasi.'); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 });
  }

  /* ---------- sheets (modal) */
  function sheetHtml() {
    var sh = S.sheet; if (!sh) return '';
    var body = '';
    if (sh.type === 'saldo') {
      var a = (S.aset ? S.aset.akun : []).filter(function (x) { return x.id === sh.id; })[0] || {};
      body = '<b style="font-size:20px">Saldo awal ' + esc(a.penyedia + ' · ' + memberName(a.pemilik)) + '</b>' +
        '<div class="field"><label for="s-saldo">Saldo pada tanggal di bawah</label><input id="s-saldo" class="input" inputmode="numeric" data-money value="' + (sh.saldo ? 'Rp ' + Number(sh.saldo).toLocaleString('id-ID') : '') + '" placeholder="Rp 0"></div>' +
        '<div class="field"><label for="s-tgl">Tanggal saldo</label><input id="s-tgl" type="date" class="input" value="' + esc(sh.tanggal || todayStr()) + '"></div>' +
        '<span class="small muted">Saldo setelah tanggal ini dihitung otomatis dari transaksi.</span><button class="btn block" data-act="save-saldo">Simpan</button>';
    } else if (sh.type === 'snapshot') {
      var items = (S.aset ? S.aset.aset : []);
      body = '<b style="font-size:20px">Snapshot ' + esc(monthLabel(monthOf(todayStr()))) + '</b><span class="small muted">Isi nilai pasar terbaru tiap aset. Kosongkan bila tidak berubah dari nilai terakhir.</span>' +
        items.map(function (s) { return '<div class="field"><label for="snap-' + esc(s.id) + '">' + esc(s.nama + (s.keterangan ? ' · ' + s.keterangan : '') + (s.pemilik ? ' · ' + memberName(s.pemilik) : '')) + '</label><input id="snap-' + esc(s.id) + '" class="input" inputmode="numeric" data-money data-snap="' + esc(s.id) + '" placeholder="' + (s.nilai !== null ? 'Terakhir ' + rp(s.nilai) : 'Rp 0') + '"></div>'; }).join('') +
        '<button class="btn block" data-act="save-snapshot">Simpan snapshot</button>';
    } else if (sh.type === 'budget') {
      var k = katMap()[sh.kategori] || {};
      body = '<b style="font-size:20px">Anggaran ' + esc(k.nama) + '</b><span class="small muted">' + esc(monthLabel(S.month)) + '</span>' +
        '<div class="field"><label for="s-budget">Batas bulan ini</label><input id="s-budget" class="input" inputmode="numeric" data-money value="' + (sh.nominal ? 'Rp ' + Number(sh.nominal).toLocaleString('id-ID') : '') + '" placeholder="Rp 0"></div>' +
        '<span class="small muted">Kosongkan atau isi 0 untuk menghapus anggaran kategori ini.</span><button class="btn block" data-act="save-budget">Simpan</button>';
    } else if (sh.type === 'budget-avg') {
      body = '<b style="font-size:20px">Usulan dari rata-rata 3 bulan</b><span class="small muted">Dibulatkan ke Rp50.000. Bisa diubah lagi per kategori setelah disimpan.</span>' +
        (sh.items.length ? '<div class="list">' + sh.items.map(function (x) { return '<div class="item"><span class="grow"><span class="t">' + esc(x.nama) + '</span></span><span class="amt">' + rpS(x.nominal) + '</span></div>'; }).join('') + '</div>' : '<div class="empty">Tidak ada data 3 bulan terakhir.</div>') +
        (sh.items.length ? '<button class="btn block" data-act="save-budget-avg">Pakai semua</button>' : '');
    } else if (sh.type === 'pos') {
      var p = sh.pos;
      body = '<b style="font-size:20px">' + (p.id ? 'Ubah pos' : 'Pos tahunan baru') + '</b>' +
        '<div class="field"><label for="p-nama">Nama</label><input id="p-nama" class="input" value="' + esc(p.nama || '') + '" placeholder="mis. Sewa rumah"></div>' +
        '<div class="field"><label for="p-nom">Nominal setahun</label><input id="p-nom" class="input" inputmode="numeric" data-money value="' + (p.nominal ? 'Rp ' + Number(p.nominal).toLocaleString('id-ID') : '') + '" placeholder="Rp 0"></div>' +
        '<div class="seg"><button class="' + (p.tipe !== 'fleksibel' ? 'on' : '') + '" data-act="pos-tipe" data-v="terjadwal">Terjadwal</button><button class="' + (p.tipe === 'fleksibel' ? 'on' : '') + '" data-act="pos-tipe" data-v="fleksibel">Fleksibel</button></div>' +
        '<div class="field"><label for="p-tgl">Jatuh tempo ' + (p.tipe === 'fleksibel' ? '(opsional)' : '') + '</label><input id="p-tgl" type="date" class="input" value="' + esc(p.jatuh_tempo || '') + '"></div>' +
        '<div class="field"><label for="p-pem">Penanggung jawab</label><select id="p-pem" class="input"><option value="">Berdua</option>' + ['V', 'E'].map(function (x) { return '<option value="' + x + '"' + (p.pemilik === x ? ' selected' : '') + '>' + esc(memberName(x)) + '</option>'; }).join('') + '</select></div>' +
        '<button class="btn block" data-act="save-pos">Simpan</button>' + (p.id ? '<button class="btn block danger" data-act="del-pos">Hapus pos</button>' : '');
    }
    return '<div class="overlay" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true" data-stop="1"><span class="handle"></span>' + body + '</div></div>';
  }
  function moneyVal(id) { var el = document.getElementById(id); return el ? digits(el.value) : 0; }

  function saveSaldo() {
    var sh = S.sheet, n = moneyVal('s-saldo'), tgl = document.getElementById('s-tgl').value;
    if (!tgl) return toast('Isi tanggal');
    S.sheet = null; render(); toast('Menyimpan…');
    api('akun.saldoAwal', { akun_id: sh.id, saldo_awal: n, tanggal: tgl }).then(function () { return loadAset(true); }).then(function () { toast('Saldo awal tersimpan'); }).catch(quietFail);
  }
  function saveSnapshot() {
    var items = [];
    document.querySelectorAll('[data-snap]').forEach(function (el) { var v = digits(el.value); if (el.value.trim() !== '') items.push({ objek_id: el.getAttribute('data-snap'), nilai: v }); });
    if (!items.length) return toast('Belum ada nilai yang diisi');
    S.sheet = null; render(); toast('Menyimpan snapshot…');
    api('snapshot.simpan', { bulan: monthOf(todayStr()), items: items }).then(function () { return loadAset(true); }).then(function () { toast('Snapshot tersimpan'); }).catch(quietFail);
  }
  function saveBudget(items) {
    var m = S.month;
    S.sheet = null; render(); toast('Menyimpan anggaran…');
    api('anggaran.simpan', { bulan: m, items: items }).then(function (l) { S.budget[m] = l; persist('budget'); render(); toast('Anggaran tersimpan'); }).catch(quietFail);
  }
  function savePos() {
    var p = S.sheet.pos;
    var data = { id: p.id || null, tahun: S.year, nama: document.getElementById('p-nama').value.trim(), nominal: moneyVal('p-nom'),
      tipe: p.tipe || 'terjadwal', jatuh_tempo: document.getElementById('p-tgl').value || '', pemilik: document.getElementById('p-pem').value };
    if (!data.nama) return toast('Isi nama pos');
    if (!data.nominal) return toast('Isi nominal');
    if (data.tipe === 'terjadwal' && !data.jatuh_tempo) return toast('Pos terjadwal perlu tanggal jatuh tempo');
    S.sheet = null; render(); toast('Menyimpan…');
    api('pos.simpan', data).then(function () { return loadPos(S.year, true); }).then(function () { toast('Pos tersimpan'); }).catch(quietFail);
  }

  /* ============================================================ events */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'close-sheet' && e.target.closest('[data-stop]')) return;
    var v = el.getAttribute('data-v');
    var f = S.form;
    switch (act) {
      case 'go': go(el.getAttribute('data-to')); break;
      case 'soon': toast('Hadir di Fase 4'); break;
      case 'new-tx': S.form = newForm(); go('catat'); break;
      case 'edit-tx': {
        var t = findTx(el.getAttribute('data-id'));
        if (!t) return;
        if (t._pending) return toast('Masih menyimpan, tunggu sebentar');
        S.form = newForm(t); go('catat'); break;
      }
      case 'close-form': S.form = null; history.length > 1 ? history.back() : go('beranda'); break;
      case 'month': S.month = addMonth(S.month, Number(el.getAttribute('data-d'))); render(); break;
      case 'year': S.year += Number(el.getAttribute('data-d')); render(); break;
      case 'reload-month': loadMonth(S.month, true).then(function () { toast('Diperbarui'); }).catch(quietFail); render(); break;
      case 'reload-aset': loadAset(true).then(function () { toast('Diperbarui'); }).catch(quietFail); render(); break;
      case 'reload-all':
        S.lastLoad = {}; S.tx = {}; S.budget = {}; S.pos = {}; S.tx12 = null;
        ['tx', 'budget', 'pos', 'tx12'].forEach(persist);
        loadBoot(true).then(function () { toast('Data diperbarui'); }).catch(quietFail); render(); break;
      case 'f-pem': S.filter.pem = v; render(); break;
      case 'f-jenis':
        f.jenis = v;
        f.kategori = v === 'pengeluaran' ? 'DAILY_LIVING' : v === 'pemasukan' ? 'PEMASUKAN' : 'SAVINGS_EXPENSE';
        f.keterangan = ketFor(f.kategori)[0] || ''; render(); break;
      case 'f-kat': f.kategori = v; f.keterangan = ketFor(v)[0] || ''; render(); break;
      case 'f-ket': f.keterangan = v; render(); break;
      case 'f-ket-new': { var nk = prompt('Keterangan baru untuk ' + ((katMap()[f.kategori] || {}).nama || '') + ':'); if (nk && nk.trim()) { f.keterangan = nk.trim().slice(0, 60); render(); } break; }
      case 'f-akun': f.akun_id = v; if (f.akun_tujuan_id === v) f.akun_tujuan_id = ''; render(); break;
      case 'f-pos': f.pakaiPos = !f.pakaiPos; if (!f.pakaiPos) f.pos_tahunan_id = ''; render(); break;
      case 'f-pos-id': f.pos_tahunan_id = v; render(); break;
      case 'f-tt': f.tak_terduga = !f.tak_terduga; render(); break;
      case 'save-tx': saveTx(); break;
      case 'del-tx': deleteTx(); break;
      case 'saldo-awal': {
        var ak = (S.aset ? S.aset.akun : []).filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
        S.sheet = { type: 'saldo', id: el.getAttribute('data-id'), saldo: ak && ak.saldo !== null ? ak.saldo : '', tanggal: todayStr() }; render(); break;
      }
      case 'save-saldo': saveSaldo(); break;
      case 'snapshot': S.sheet = { type: 'snapshot' }; render(); break;
      case 'save-snapshot': saveSnapshot(); break;
      case 'edit-budget': { var bm = {}; (S.budget[S.month] || []).forEach(function (b) { bm[b.kategori] = b.nominal; }); S.sheet = { type: 'budget', kategori: v, nominal: bm[v] || '' }; render(); break; }
      case 'save-budget': saveBudget([{ kategori: S.sheet.kategori, nominal: moneyVal('s-budget') }]); break;
      case 'budget-avg': budgetAverage(); break;
      case 'save-budget-avg': saveBudget(S.sheet.items.map(function (x) { return { kategori: x.kategori, nominal: x.nominal }; })); break;
      case 'pos-new': S.sheet = { type: 'pos', pos: { tipe: 'terjadwal', pemilik: '' } }; render(); break;
      case 'pos-edit': { var p = (S.pos[S.year] || []).filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]; if (p) { S.sheet = { type: 'pos', pos: Object.assign({}, p) }; render(); } break; }
      case 'pos-tipe': {
        var keep = { nama: (document.getElementById('p-nama') || {}).value, nominal: moneyVal('p-nom'), jatuh_tempo: (document.getElementById('p-tgl') || {}).value, pemilik: (document.getElementById('p-pem') || {}).value };
        Object.assign(S.sheet.pos, keep, { tipe: v }); render(); break;
      }
      case 'save-pos': savePos(); break;
      case 'del-pos': {
        var pid = S.sheet.pos.id; if (!confirm('Hapus pos ini? Transaksi yang sudah ditandai tetap tersimpan.')) return;
        S.sheet = null; render();
        api('pos.hapus', { id: pid }).then(function () { return loadPos(S.year, true); }).then(function () { toast('Pos dihapus'); }).catch(quietFail); break;
      }
      case 'close-sheet': S.sheet = null; render(); break;
      case 'weather': loadWeather(); break;
      case 'login-code': loginWithCode(); break;
      case 'logout':
        if (!confirm('Keluar dari EV Family di perangkat ini?')) return;
        api('auth.keluar').catch(function () { /* tetap keluar */ }).then(function () { store.clearAll(); location.hash = ''; location.reload(); });
        break;
    }
  });

  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el.hasAttribute('data-money')) { var n = digits(el.value); el.value = n ? 'Rp ' + n.toLocaleString('id-ID') : ''; return; }
    var path = el.getAttribute('data-f'); if (!path) return;
    var parts = path.split('.'), obj = S[parts[0]], key = parts[1];
    if (!obj) return;
    if (path === 'form.nominal') { var nn = digits(el.value); obj.nominal = nn; el.value = nn ? 'Rp ' + nn.toLocaleString('id-ID') : ''; return; }
    obj[key] = el.value;
    if (parts[0] === 'filter') render();
  });
  document.addEventListener('change', function (e) {
    var el = e.target, path = el.getAttribute('data-f'); if (!path) return;
    var parts = path.split('.'), obj = S[parts[0]]; if (!obj) return;
    if (path === 'form.nominal') return;
    obj[parts[1]] = el.value;
    if (path === 'form.tanggal' || parts[0] === 'filter') render();
  });

  /* ============================================================ render */
  function render() {
    var active = document.activeElement;
    var keepId = active && active.id && (active.tagName === 'INPUT' || active.tagName === 'SELECT') ? active.id : null;
    var caret = keepId && active.selectionStart !== undefined ? [active.selectionStart, active.selectionEnd] : null;
    if (!store.get('token')) { root.innerHTML = loginScreen(); mountGoogle(); return; }
    var fn = ROUTES[S.route] || ROUTES.beranda;
    root.innerHTML = fn() + sheetHtml();
    if (keepId) {
      var el = document.getElementById(keepId);
      if (el) { el.focus({ preventScroll: true }); try { if (caret && el.setSelectionRange && el.type !== 'date') el.setSelectionRange(el.value.length, el.value.length); } catch (x) { /* abaikan */ } }
    }
  }

  /* ============================================================ start */
  function start() {
    var h = location.hash.replace('#/', '');
    if (h && ROUTES[h] && h !== 'catat') S.route = h; else if (h === 'catat') S.route = 'beranda';
    render();
    if (store.get('token')) { loadBoot().catch(quietFail); flushOutbox(); }
    window.addEventListener('online', flushOutbox);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && store.get('token')) { render(); flushOutbox(); } });
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () { /* abaikan */ });
  }
  window.EVF = { S: S, render: render, go: go }; // untuk uji
  start();
})();
