/* EV Family — aplikasi web (v0.8: pindah dana, emas per gram × harga Pegadaian, lokasi tanpa izin berulang) */
(function () {
  'use strict';

  var CFG = window.EVF_CONFIG || {};
  var APP_VERSION = '0.9.0';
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
    tasks: store.get('tasks', { tugas: [], kejadian: [], dari: null, sampai: null }),
    taskFilter: 'ALL',
    calMonth: null,
    calSel: null,
    tform: null,
    taskBack: 'tugas',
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
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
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
    fog: '<path d="M4 10h16M4 14h16M6 18h12M7 6h10"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2A5 5 0 0 1 21 19"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.9 0 3.6-.6 5-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    cart: '<path d="M3 4h2.2l2.2 11h10.4l2-8H6.3"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/>',
    house: '<path d="M4 11.5L12 5l8 6.5"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/>',
    car: '<path d="M5 16V12l2-5h10l2 5v4"/><path d="M3.5 12h17"/><rect x="3.5" y="12" width="17" height="5" rx="1.5"/><circle cx="7.5" cy="17.5" r="1.6"/><circle cx="16.5" cy="17.5" r="1.6"/>',
    people: '<circle cx="8" cy="7.5" r="2.6"/><circle cx="16" cy="7.5" r="2.6"/><path d="M3.5 19a4.5 4.5 0 0 1 9 0M11.5 19a4.5 4.5 0 0 1 9 0"/>',
    plane: '<path d="M10.5 13.5L3 11l1.5-1.5 8 .5 4.5-5a1.8 1.8 0 0 1 2.5 2.5l-5 4.5.5 8L13.5 21l-2.5-7.5"/>',
    repeat: '<path d="M17 3l3 3-3 3"/><path d="M4 11V9a3 3 0 0 1 3-3h13"/><path d="M7 21l-3-3 3-3"/><path d="M20 13v2a3 3 0 0 1-3 3H4"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
    pulse: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    ticket: '<path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M14 7v10" stroke-dasharray="2 2"/>',
    book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H19v14H5.5A1.5 1.5 0 0 0 4 19.5z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H19"/>',
    paw: '<circle cx="7" cy="10" r="1.7"/><circle cx="10.5" cy="6.5" r="1.7"/><circle cx="14.5" cy="6.5" r="1.7"/><circle cx="17.5" cy="10" r="1.7"/><path d="M12 12c-3 0-5 3.5-5 5.5S9 20 12 19s5 1 5-1.5S15 12 12 12z"/>',
    calcheck: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4"/>',
    piggy: '<path d="M5 11a6.5 5.5 0 0 1 12.2-2.7L20 7.5v4l-1.6.8A6.5 5.5 0 0 1 15 16v3h-2.5v-2h-3v2H7v-3.2A5.5 5.5 0 0 1 5 11z"/><path d="M3 10.5c0 1 .8 1.5 2 1.5"/><circle cx="15" cy="10.3" r=".6" fill="currentColor"/>',
    swap: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
    arrowin: '<path d="M12 4v12M6 10l6 6 6-6"/><path d="M5 20h14"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12.5h18"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    sprout: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-6.5 7.5-6.5 0 4.5-3 6.5-7.5 6.5z"/><path d="M12 14.5C12 11.5 9.5 9.5 5 9.5c0 3.5 2.5 5 7 5z"/>',
    gift: '<rect x="3.5" y="9" width="17" height="11.5" rx="1"/><path d="M3 9h18v-2.5H3zM12 6.5v14"/><path d="M12 6.5C10 3 7 3.5 7 5.2S9.5 6.5 12 6.5zM12 6.5c2-3.5 5-3 5-1.3s-2.5 1.3-5 1.3z"/>',
    undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -6)"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8" r="1.4"/>'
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
      else if (t.jenis === 'transfer') { if (t.kategori === 'PINDAH_DANA' || (t.akun_tujuan_id && akun[t.akun_tujuan_id])) o.antar += n; else o.ditabung += n; }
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
    if (t.kategori === 'PINDAH_DANA' && !t.akun_tujuan_id) tags += '<span class="tag bad">Rekening tujuan belum diisi</span>';
    return '<button class="item' + (t._pending ? ' pending' : '') + '" data-act="edit-tx" data-id="' + esc(t.id) + '">' + txIcon(t) +
      '<span class="grow"><span class="t">' + esc(t.kategori === 'PINDAH_DANA' && !t.catatan ? 'Pindah dana' : judul(t)) + '</span><span class="s">' + esc(t.kategori === 'PINDAH_DANA' ? 'Pindah dana · bukan tabungan' : (t.keterangan || '-') + ' · ' + (k ? k.nama : t.kategori)) +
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
    return '<nav class="nav">' + b('beranda', 'home', 'Beranda') + b('uang', 'chart', 'Uang') +
      '<button data-act="new-tx" aria-label="Catat transaksi"><span class="plus">' + svg('plus', 22, 2.4) + '</span></button>' +
      b('dompet', 'wallet', 'Dompet') +
      '<button class="' + (active === 'tugas' || active === 'kalender' ? 'on' : '') + '" data-act="go" data-to="' + (store.get('famTab') === 'kalender' ? 'kalender' : 'tugas') + '" aria-label="Keluarga">' + svg('users') + 'Keluarga</button></nav>';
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
  function linkCard(to, t, s) { return '<button class="link-card" data-act="go" data-to="' + to + '"><b>' + esc(t) + '</b><span>' + esc(s) + '</span></button>'; }
  function budgetNote(m) { var b = S.budget[m]; if (!b) return 'Batas per kategori'; return b.length ? b.length + ' kategori diatur' : 'Belum diatur'; }
  function sortTx(a, b) { return a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : (String(a.id) < String(b.id) ? 1 : -1); }

  ROUTES.transaksi = function () {
    var m = S.month || (S.month = monthOf(todayStr()));
    loadMonth(m).catch(quietFail);
    var searching = S.q.trim().length >= 2;
    return '<div class="app">' + uangHead('transaksi', '<button class="icon-btn" data-act="reload-month" aria-label="Muat ulang">' + svg('refresh', 20, 2) + '</button>') +
      '<div class="search">' + svg('search', 18, 2) + '<input id="tx-q" class="input" type="text" enterkeyhint="search" autocomplete="off" placeholder="Cari: gaji mbak, groceries, 300.000…" value="' + esc(S.q) + '">' + '<button class="icon-btn" id="q-clear" style="border:0;width:36px;height:36px' + (S.q ? '' : ';display:none') + '" data-act="q-clear" aria-label="Hapus pencarian">' + svg('close', 14, 2.2) + '</button>' + '</div>' +
      '<div id="tx-body" class="stack" style="gap:14px">' + (searching ? searchHtml() : txMonthHtml()) + '</div></div>' + nav('uang');
  };
  function txMonthHtml() {
    var m = S.month || (S.month = monthOf(todayStr()));
    var f = S.filter;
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
    return '<div class="row" style="justify-content:center">' + monthSwitch(m, 'month') + '</div>' +
      '<div class="grid2"><select class="input" data-f="filter.kat" aria-label="Filter kategori">' + katOpts + '</select><select class="input" data-f="filter.akun" aria-label="Filter akun">' + akunOpts + '</select></div>' +
      '<div class="chips">' + pem + '</div>' +
      (groups.length ? groups.map(function (g) {
        return '<div class="day-head"><span>' + esc(dayLabel(g.d)) + '</span><span>' + (g.net > 0 ? '+' : '') + rp(g.net) + '</span></div><div class="list">' + g.items.map(txRow).join('') + '</div>';
      }).join('') : '<div class="empty">' + (S.tx[m] ? 'Tidak ada transaksi.' : 'Memuat…' + loadingNote('tx' + m)) + '</div>') +
      '<p class="small muted center">Judul = Catatan; jika kosong memakai Keterangan.</p>';
  }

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
    if (!S.form.id) loadTx12().catch(quietFail);
    var f = S.form, akun = S.boot ? S.boot.akun : [];
    var year = Number(f.tanggal.slice(0, 4));
    loadPos(year).catch(quietFail);
    var jenisBtns = [['pengeluaran', 'Pengeluaran'], ['pemasukan', 'Pemasukan'], ['transfer', 'Transfer']].map(function (j) {
      return '<button class="' + (f.jenis === j[0] ? 'on' : '') + '" data-act="f-jenis" data-v="' + j[0] + '">' + j[1] + '</button>';
    }).join('');
    var kats = katForJenis(f.jenis);
    var katHtml = f.jenis === 'pengeluaran' ? '<div class="field"><span class="flabel">Kategori</span><div class="cat-grid">' + kats.map(function (k) {
      return '<button class="cat-opt' + (f.kategori === k.kode ? ' on' : '') + '" data-act="f-kat" data-v="' + esc(k.kode) + '">' + catIcon(k.kode, '', 22) + '<span>' + esc(k.nama.replace('Expenses', '').replace('Scheduled Expense', 'Terjadwal').replace('Charity/Gifts', 'Charity')) + '</span></button>';
    }).join('') + '</div></div>' : '';
    var rep = !f.id ? repeatList() : [];
    var repHtml = rep.length ? '<div class="field"><span class="flabel">Ulangi yang sering</span><div class="chips nowrap">' + rep.map(function (t, i) {
      return '<button class="chip rep" data-act="f-repeat" data-i="' + i + '">' + catIcon(t.kategori, t.keterangan, 14) + esc(t.catatan) + ' <span class="muted">' + rpSRaw(t.nominal) + '</span></button>';
    }).join('') + '</div></div>' : '';
    var isPindah = f.jenis === 'transfer' && f.kategori === 'PINDAH_DANA';
    var tfSeg = f.jenis === 'transfer' ? '<div class="seg"><button class="' + (isPindah ? 'on' : '') + '" data-act="f-tf" data-v="PINDAH_DANA">Pindah antar rekening</button><button class="' + (!isPindah ? 'on' : '') + '" data-act="f-tf" data-v="SAVINGS_EXPENSE">Tabung / investasi</button></div>' +
      '<span class="small muted" style="margin-top:-8px">' + (isPindah ? 'Hanya memindah uang antar rekening/e-wallet sendiri — tidak dihitung sebagai tabungan atau pengeluaran.' : 'Dihitung sebagai uang yang ditabung/diinvestasikan bulan ini.') + '</span>' : '';
    var kets = ketFor(f.kategori).filter(function (k) { return !(f.kategori === 'SAVINGS_EXPENSE' && k === 'Antar rekening'); });
    if (f.keterangan && kets.indexOf(f.keterangan) < 0) kets = kets.concat([f.keterangan]);
    var ketHtml = isPindah ? '' : '<div class="field"><span class="flabel">Keterangan <span class="muted" style="font-weight:500">· ' + esc((katMap()[f.kategori] || {}).nama || '') + '</span></span><div class="chips">' +
      kets.map(function (k) { return '<button class="chip' + (f.keterangan === k ? ' on' : '') + '" data-act="f-ket" data-v="' + esc(k) + '">' + (f.jenis === 'pemasukan' ? catIcon('PEMASUKAN', k, 14) : '') + esc(k) + '</button>'; }).join('') +
      '<button class="chip" data-act="f-ket-new">+ lainnya</button></div></div>';
    var akunHtml = '<div class="field"><span class="flabel">' + (f.jenis === 'pemasukan' ? 'Masuk ke akun' : 'Dari akun') + '</span><div class="akun-grid">' + akun.map(function (a) {
      return '<button class="akun-opt' + (f.akun_id === a.id ? ' on' : '') + '" data-act="f-akun" data-v="' + esc(a.id) + '">' + logoHtml(a) + '<span><b>' + esc(a.penyedia) + '</b><span>' + esc(memberName(a.pemilik)) + '</span></span></button>';
    }).join('') + '</div><span class="small muted">Pemilik otomatis dari akun: <b style="color:var(--ink)">' + esc(memberName((akunMap()[f.akun_id] || {}).pemilik)) + '</b></span></div>';
    var tujuanHtml = '';
    if (isPindah) {
      var optsA = '<option value="">Pilih rekening tujuan…</option>' + akun.filter(function (a) { return a.id !== f.akun_id; }).map(function (a) {
        return '<option value="' + esc(a.id) + '"' + (f.akun_tujuan_id === a.id ? ' selected' : '') + '>' + esc(a.penyedia + ' · ' + memberName(a.pemilik)) + '</option>';
      }).join('');
      tujuanHtml = '<div class="field"><label for="f-tujuan">Ke rekening</label><select id="f-tujuan" class="input" data-f="form.akun_tujuan_id">' + optsA + '</select></div>';
    } else if (f.jenis === 'transfer') {
      var opts = '<option value="">Tanpa tujuan (tabungan/investasi)</option>' + (S.boot ? S.boot.aset : []).map(function (s) {
        return '<option value="' + esc(s.id) + '"' + (f.akun_tujuan_id === s.id ? ' selected' : '') + '>' + esc(s.nama + (s.keterangan ? ' · ' + s.keterangan : '') + (s.pemilik ? ' · ' + memberName(s.pemilik) : '')) + '</option>';
      }).join('');
      tujuanHtml = '<div class="field"><label for="f-tujuan">Ke aset <span class="muted" style="font-weight:500">(opsional)</span></label><select id="f-tujuan" class="input" data-f="form.akun_tujuan_id">' + opts + '</select></div>';
    }
    var posList = (S.pos[year] || S.boot && S.boot.posTahunan || []).filter(function (p) { return Number(p.tahun) === year; });
    var lainOpen = f.pakaiPos || f.tak_terduga || f.lainnya;
    var posHtml = f.jenis === 'pengeluaran' && !lainOpen ? '<button class="chip" style="align-self:flex-start" data-act="f-lainnya">+ Pos tahunan / tak terduga</button>' : f.jenis === 'pengeluaran' ? '<div class="toggle-row"><span><b style="font-size:14px">Tandai pos tahunan</b><br><span class="small muted">Sewa, servis, pajak, THR</span></span>' +
      '<button class="switch" aria-label="Tandai pos tahunan" aria-pressed="' + (f.pakaiPos ? 'true' : 'false') + '" data-act="f-pos"></button></div>' +
      (f.pakaiPos ? (posList.length ? '<div class="chips">' + posList.map(function (p) { return '<button class="chip' + (f.pos_tahunan_id === p.id ? ' on' : '') + '" data-act="f-pos-id" data-v="' + esc(p.id) + '">' + esc(p.nama) + '</button>'; }).join('') + '</div>' : '<div class="banner">Belum ada pos tahunan ' + year + '. Buat di menu Uang → Pos tahunan.</div>') : '') +
      '<div class="toggle-row"><span><b style="font-size:14px">Tak terduga</b><br><span class="small muted">Tidak dianggarkan, dari dana darurat</span></span><button class="switch" aria-label="Tak terduga" aria-pressed="' + (f.tak_terduga ? 'true' : 'false') + '" data-act="f-tt"></button></div>' : '';
    return '<div class="app no-nav">' +
      '<div class="top"><h1>' + (f.id ? 'Ubah transaksi' : 'Catat transaksi') + '</h1><button class="icon-btn" data-act="close-form" aria-label="Tutup">' + svg('close', 18, 2.2) + '</button></div>' +
      '<div class="seg">' + jenisBtns + '</div>' + tfSeg + repHtml +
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
    if (f.jenis === 'transfer' && f.kategori === 'PINDAH_DANA' && !f.akun_tujuan_id) return toast('Pilih rekening tujuan');
    if (f.jenis === 'transfer' && f.kategori === 'PINDAH_DANA') f.keterangan = 'Antar rekening';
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
        if (s.emas) {
          var hg = a.emas && a.emas.harga_per_gram;
          return '<button class="item" data-act="emas-edit" data-id="' + esc(s.id) + '"><span class="ic" style="background:#F6E7C8;color:var(--extra)">Au</span><span class="grow"><span class="t">' + esc(s.nama) + '</span><span class="s">' + esc((s.jumlah_satuan || 0).toLocaleString('id-ID') + ' gram' + (hg ? ' × ' + rpS(hg) + '/g' : ' · harga belum ada')) + '</span>' +
            '<span class="s">' + esc(hg ? 'Harga beli ' + (a.emas.sumber || 'Pegadaian') + ' · ' + dShort(a.emas.tanggal) : 'Ketuk untuk mengatur') + '</span></span><span class="amt">' + (s.nilai === null ? '<span class="muted small">Atur gram</span>' : rpS(s.nilai)) + '</span></button>';
        }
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
    var bmap = {}, since = {}; (S.budget[m] || []).forEach(function (b) { bmap[b.kategori] = b.nominal; since[b.kategori] = b.sejak; });
    var kats = katForJenis('pengeluaran');
    var set = kats.filter(function (k) { return bmap[k.kode]; }), unset = kats.filter(function (k) { return !bmap[k.kode]; });
    function row(k) {
      var used = sum.perKat[k.kode] || 0, lim = bmap[k.kode];
      var pct = lim ? used / lim : 0;
      var color = pct >= 1 ? 'var(--bad-bar)' : pct >= 0.8 ? 'var(--warn-bar)' : 'var(--deep)';
      var state = pct >= 1 ? '<b style="color:var(--bad);font-size:12px">Lewat ' + Math.round((pct - 1) * 100) + '%</b>' : pct >= 0.8 ? '<b style="color:var(--warn);font-size:12px">Hampir habis · ' + Math.round(pct * 100) + '%</b>' : '<b style="color:var(--good);font-size:12px">Aman · ' + Math.round(pct * 100) + '%</b>';
      var foot = '<span>' + rpS(used) + ' terpakai</span><span>dari ' + rpS(lim) + '</span>';
      if (isMin(k.kode)) {
        color = pct >= 1 ? 'var(--good)' : 'var(--warn-bar)';
        state = pct >= 1 ? '<b style="color:var(--good);font-size:12px">Tercapai · ' + Math.round(pct * 100) + '%</b>' : '<b style="color:var(--warn);font-size:12px">Kurang ' + rpS(lim - used) + '</b>';
        foot = '<span>' + rpS(used) + ' tersalurkan</span><span>target min. ' + rpS(lim) + '</span>';
      }
      var sejak = since[k.kode] && since[k.kode] !== m ? '<span class="small muted">Berlaku sejak ' + esc(monthLabel(since[k.kode])) + '</span>' : '';
      return '<button class="card stack" style="border:0;text-align:left;gap:8px" data-act="edit-budget" data-v="' + esc(k.kode) + '"><span class="spread"><b>' + esc(k.nama) + '</b>' + state + '</span>' +
        '<span class="bar"><i style="width:' + Math.min(100, Math.round(pct * 100)) + '%;background:' + color + '"></i></span><span class="spread small muted">' + foot + '</span>' + sejak + '</button>';
    }
    return '<div class="app">' + uangHead('anggaran') + '<div class="row" style="justify-content:center">' + monthSwitch(m, 'month') + '</div>' +
      '<p class="small muted" style="margin:0 4px">Enam kategori dipantau bulanan: Daily Living, Home, Transportation, Charity, Family, Subscriptions. Isi rencana tahunan, aplikasi membaginya rata per bulan.</p>' +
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
  ROUTES.tujuanLama = function () {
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
    loadBoot().catch(quietFail); loadExt().catch(quietFail);
    return '<div class="app">' + topBar('Pengaturan', 'beranda') +
      '<div class="card lg row"><span class="avatar">' + esc(S.me ? S.me.id : '?') + '</span><span class="grow" style="flex:1"><b>' + esc(S.me ? S.me.nama : '') + '</b><br><span class="small muted">Masuk di perangkat ini</span></span></div>' +
      '<div class="list">' +
      '<button class="item" data-act="reload-all"><span class="grow"><span class="t">Muat ulang semua data</span><span class="s">Ambil data terbaru dari Google Sheet</span></span>' + svg('refresh', 18, 2) + '</button>' +
      '<button class="item" data-act="weather"><span class="grow"><span class="t">Perbarui cuaca &amp; lokasi</span><span class="s">' + (S.weather ? esc(S.weather.place || '') + ' · ' + Math.round(S.weather.temp) + '°' : 'Belum diizinkan') + '</span></span></button>' +
      '<div class="item"><span class="grow"><span class="t">Antrean offline</span><span class="s">' + S.outbox.length + ' transaksi menunggu dikirim</span></span></div>' +
      '</div>' +
      '<div class="sec-title">Anggota keluarga <button class="chip" data-act="add-member">+ Tambah</button></div><div class="list">' + members().filter(function (x) { return x.id !== 'VE'; }).map(function (x) {
        return '<div class="item">' + av(x.id, 38) + '<span class="grow"><span class="t">' + esc(x.nama) + '</span><span class="s">' + (x.punya_akses ? 'Akses penuh' : 'Tanpa akses · tugasnya perlu dicek') + '</span></span></div>';
      }).join('') + '</div>' +
      notifSection() +
      '<button class="btn block danger" data-act="logout">Keluar dari perangkat ini</button>' +
      '<p class="small muted center">EV Family v' + APP_VERSION + '</p></div>' + nav('beranda');
  };


  /* ============================================================ TUGAS & KALENDER (Fase 4) */
  var WARNA_TUGAS = 'var(--accent)', WARNA_AGENDA = '#0F6B74', WARNA_POS = 'var(--extra)';
  function ymd(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
  function daysBetween(a, b) { return Math.round((ymd(b) - ymd(a)) / 86400000); }
  function addDays(s, n) { return new Date(ymd(s) + n * 86400000).toISOString().slice(0, 10); }
  function daysInMonth(s) { return new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0)).getUTCDate(); }
  function weekday(s) { return new Date(ymd(s)).getUTCDay(); }
  /* Logika yang sama dengan occursOn_ di Apps Script */
  function occurs(t, d) {
    if (!t.mulai || d < t.mulai) return false;
    if (t.selesai_ulang && d > t.selesai_ulang) return false;
    var p = t.pengulangan || 'sekali';
    if (p === 'sekali') return d === t.mulai;
    var dd = daysBetween(t.mulai, d);
    if (p === 'harian') return true;
    if (p === 'mingguan') return dd % 7 === 0;
    function monthly(n) {
      var md = (+d.slice(0, 4) - +t.mulai.slice(0, 4)) * 12 + (+d.slice(5, 7) - +t.mulai.slice(5, 7));
      if (md % n) return false;
      return +d.slice(8, 10) === Math.min(+t.mulai.slice(8, 10), daysInMonth(d));
    }
    if (p === 'bulanan') return monthly(1);
    var n = Math.max(1, +t.interval_n || 1), u = t.interval_satuan || 'hari';
    if (u === 'hari') return dd % n === 0;
    if (u === 'minggu') return dd % (7 * n) === 0;
    return monthly(n);
  }
  function kejMap() { var o = {}; (S.tasks.kejadian || []).forEach(function (k) { o[k.tugas_id + '|' + k.tanggal] = k; }); return o; }
  function statusOf(km, id, d) { var k = km[id + '|' + d]; return k ? k.status : 'belum'; }
  function isDone(st) { return st === 'selesai' || st === 'terverifikasi'; }
  function members() {
    var list = (S.boot ? S.boot.anggota : []).slice().sort(function (a, b) { return (a.urutan || 0) - (b.urutan || 0); });
    var ve = { id: 'VE', nama: 'Berdua', inisial: 'VE', warna: '#F6E7C8', punya_akses: true };
    var idx = list.findIndex(function (m) { return !m.punya_akses; });
    if (idx < 0) list.push(ve); else list.splice(idx, 0, ve);
    return list;
  }
  function memberOf(id) { return members().filter(function (m) { return m.id === id; })[0] || { id: id, nama: id, inisial: id, warna: '#E2E8F2' }; }
  function av(id, size) {
    var m = memberOf(id), s = size || 32;
    return '<span class="av" style="width:' + s + 'px;height:' + s + 'px;border-radius:' + (s / 2) + 'px;background:' + esc(m.warna || '#E2E8F2') + ';font-size:' + (String(m.inisial).length > 2 ? 10 : 12) + 'px">' + esc(m.inisial || '?') + '</span>';
  }
  function repeatText(t) {
    var p = t.pengulangan;
    if (p === 'harian') return 'Harian';
    if (p === 'mingguan') return 'Setiap ' + HARI[weekday(t.mulai)];
    if (p === 'bulanan') return 'Tiap tanggal ' + (+t.mulai.slice(8, 10));
    if (p === 'custom') return 'Tiap ' + t.interval_n + ' ' + t.interval_satuan;
    return dShort(t.mulai);
  }
  function taskMeta(t) {
    var bits = [];
    if (t.jam) bits.push(t.jam);
    bits.push(repeatText(t));
    bits.push(memberOf(t.pemilik).nama);
    return bits.join(' · ');
  }
  function sortByJam(a, b) { return (a.jam || '99') < (b.jam || '99') ? -1 : (a.jam || '99') > (b.jam || '99') ? 1 : String(a.judul).localeCompare(String(b.judul)); }
  function taskWindow() { var t = todayStr(); return { dari: addDays(t, -31), sampai: addDays(t, 31) }; }
  function loadTasks(force) {
    var w = taskWindow();
    if (!force && S.tasks.dari === w.dari && fresh('tasks')) return Promise.resolve(S.tasks);
    return once('tasks', function () {
      return api('tugas.data', w).then(function (r) {
        S.tasks = { tugas: r.tugas, kejadian: r.kejadian, dari: w.dari, sampai: w.sampai }; persist('tasks'); render(); return S.tasks;
      });
    });
  }
  function filterOwner(t) { var f = S.taskFilter; return f === 'ALL' || t.pemilik === f || (t.pemilik === 'VE' && (f === 'V' || f === 'E')); }
  function todayTasks() {
    var d = todayStr();
    return (S.tasks.tugas || []).filter(function (t) { return t.jenis !== 'agenda' && occurs(t, d); }).sort(sortByJam);
  }
  function waitingList() {
    var tmap = byId(S.tasks.tugas), d = todayStr();
    return (S.tasks.kejadian || []).filter(function (k) { return k.status === 'dikerjakan' && k.tanggal <= d && tmap[k.tugas_id]; })
      .map(function (k) { return { t: tmap[k.tugas_id], k: k }; });
  }
  function setStatus(t, d, aksi) {
    var key = t.id + '|' + d, list = S.tasks.kejadian || [];
    var before = list.filter(function (k) { return k.tugas_id + '|' + k.tanggal === key; })[0];
    var next = list.filter(function (k) { return k.tugas_id + '|' + k.tanggal !== key; });
    if (aksi === 'selesai') next.push({ tugas_id: t.id, tanggal: d, status: t.perlu_verifikasi ? 'dikerjakan' : 'selesai', dilaporkan_oleh: S.me ? S.me.id : '' });
    if (aksi === 'verifikasi') next.push({ tugas_id: t.id, tanggal: d, status: 'terverifikasi', dilaporkan_oleh: before ? before.dilaporkan_oleh : '', diverifikasi_oleh: S.me ? S.me.id : '' });
    S.tasks.kejadian = next; persist('tasks'); render();
    if (aksi === 'selesai' && t.perlu_verifikasi) toast('Dilaporkan selesai — tinggal dicek');
    api('tugas.status', { tugas_id: t.id, tanggal: d, aksi: aksi }).catch(function (e) {
      S.tasks.kejadian = (S.tasks.kejadian || []).filter(function (k) { return k.tugas_id + '|' + k.tanggal !== key; }).concat(before ? [before] : []);
      persist('tasks'); render(); toast('Gagal: ' + e.message);
    });
  }
  function taskRow(t, d, km) {
    var st = statusOf(km, t.id, d), done = isDone(st);
    return '<div class="card row" style="padding:12px 14px">' +
      '<button class="check' + (done ? ' on' : st === 'dikerjakan' ? ' half' : '') + '" data-act="task-toggle" data-id="' + esc(t.id) + '" data-d="' + d + '" aria-label="' + (done ? 'Tandai belum selesai' : 'Tandai selesai') + '">' + (done || st === 'dikerjakan' ? svg('check', 14, 3.2) : '') + '</button>' +
      '<button class="grow plain" data-act="task-edit" data-id="' + esc(t.id) + '"><span class="t' + (done ? ' struck' : '') + '">' + esc(t.judul) + '</span><span class="s">' + esc(st === 'dikerjakan' ? 'Menunggu dicek · ' + memberOf(t.pemilik).nama : taskMeta(t)) + '</span></button>' + av(t.pemilik) + '</div>';
  }

  ROUTES.tugas = function () {
    loadTasks().catch(quietFail); loadBoot().catch(quietFail);
    var d = todayStr(), km = kejMap();
    var all = S.tasks.tugas || [];
    var today = todayTasks().filter(filterOwner);
    var wait = waitingList().filter(function (x) { return filterOwner(x.t); });
    var hari = today.filter(function (t) { return statusOf(km, t.id, d) !== 'dikerjakan'; });
    var lewat = all.filter(function (t) { return t.jenis !== 'agenda' && t.pengulangan === 'sekali' && t.mulai < d && t.mulai >= addDays(d, -14) && statusOf(km, t.id, t.mulai) === 'belum' && filterOwner(t); });
    var upcoming = [];
    all.filter(function (t) { return t.jenis !== 'agenda' && filterOwner(t); }).forEach(function (t) {
      for (var i = 1; i <= 14; i++) { var x = addDays(d, i); if (occurs(t, x)) { upcoming.push({ t: t, d: x }); break; } }
    });
    upcoming.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : sortByJam(a.t, b.t); });
    var doneN = today.filter(function (t) { return isDone(statusOf(km, t.id, d)); }).length;
    var filters = [{ id: 'ALL', inisial: 'All', nama: 'Semua', warna: '#15213A' }].concat(members().filter(function (m) { return m.id !== 'VE'; })).map(function (m) {
      var on = S.taskFilter === m.id;
      return '<button class="who' + (on ? ' on' : '') + '" data-act="task-filter" data-v="' + esc(m.id) + '"><span class="av" style="width:48px;height:48px;border-radius:24px;background:' + esc(m.warna) + ';' + (m.id === 'ALL' ? 'color:#F3F6FB;' : '') + 'font-size:' + (String(m.inisial).length > 2 ? 11 : 14) + 'px">' + esc(m.inisial) + '</span>' + esc(m.nama) + '</button>';
    }).join('');
    return '<div class="app">' + famSeg('tugas') +
      '<div class="top"><div style="flex:1"><h1 style="font-size:28px">Tugas keluarga</h1><span class="small muted">' + doneN + '/' + today.length + ' selesai hari ini · ' + waitingList().length + ' menunggu dicek' + loadingNote('tasks') + '</span></div>' +
      '<button class="icon-btn dark" data-act="task-new" aria-label="Tugas baru">' + svg('plus', 20, 2.2) + '</button></div>' +
      '<div class="who-row">' + filters + '</div>' +
      (wait.length ? '<div class="card warn lg stack"><b style="color:#8A4B0F;font-size:13px">Sudah dikerjakan — cek dulu ya</b>' + wait.map(function (x) {
        return '<div class="card stack" style="gap:10px"><div class="row">' + av(x.t.pemilik, 40) + '<span class="grow" style="flex:1"><b>' + esc(x.t.judul) + '</b><br><span class="small muted">' + esc(dShort(x.k.tanggal) + (x.k.dilaporkan_oleh ? ' · dilaporkan ' + memberOf(x.k.dilaporkan_oleh).nama : '')) + '</span></span></div>' +
          '<div class="grid2" style="gap:8px"><button class="btn" data-act="task-verify" data-id="' + esc(x.t.id) + '" data-d="' + x.k.tanggal + '">Sudah beres</button><button class="btn light" data-act="task-redo" data-id="' + esc(x.t.id) + '" data-d="' + x.k.tanggal + '">Ulangi</button></div></div>';
      }).join('') + '</div>' : '') +
      '<div class="sec-title">Hari ini</div>' +
      (hari.length ? '<div class="stack" style="gap:8px">' + hari.map(function (t) { return taskRow(t, d, km); }).join('') + '</div>' : '<div class="empty">' + (S.tasks.dari ? 'Tidak ada tugas hari ini.' : 'Memuat…') + '</div>') +
      (lewat.length ? '<div class="sec-title">Terlewat</div><div class="stack" style="gap:8px">' + lewat.map(function (t) { return taskRow(t, t.mulai, km); }).join('') + '</div>' : '') +
      '<div class="sec-title">14 hari ke depan</div>' +
      (upcoming.length ? '<div class="list">' + upcoming.map(function (x) {
        return '<button class="item" data-act="task-edit" data-id="' + esc(x.t.id) + '"><span class="ic" style="width:48px;border-radius:12px;font-size:11px">' + esc(dShort(x.d)) + '</span><span class="grow"><span class="t">' + esc(x.t.judul) + '</span><span class="s">' + esc(taskMeta(x.t)) + '</span></span>' + av(x.t.pemilik, 30) + '</button>';
      }).join('') + '</div>' : '<div class="empty">Tidak ada tugas terjadwal.</div>') +
      '<p class="small muted center">Tugas Vinaldo &amp; Emma langsung selesai saat dicentang. Tugas anggota lain perlu dicek.</p></div>' + nav('tugas');
  };

  ROUTES.kalender = function () {
    loadTasks().catch(quietFail); loadExt().catch(quietFail);
    var m = S.calMonth || (S.calMonth = monthOf(todayStr()));
    var y = Number(m.slice(0, 4));
    loadPos(y).catch(quietFail);
    var sel = S.calSel && monthOf(S.calSel) === m ? S.calSel : (monthOf(todayStr()) === m ? todayStr() : m + '-01');
    var first = m + '-01', lead = (weekday(first) + 6) % 7, nDays = daysInMonth(first);
    var cells = [];
    for (var i = 0; i < lead; i++) cells.push(null);
    for (var dd = 1; dd <= nDays; dd++) cells.push(m + '-' + (dd < 10 ? '0' : '') + dd);
    while (cells.length % 7) cells.push(null);
    var tugas = S.tasks.tugas || [];
    var pos = (S.pos[y] || []).filter(function (p) { return p.tipe === 'terjadwal' && p.jatuh_tempo; });
    function itemsOn(d) {
      var out = [];
      tugas.forEach(function (t) { if (occurs(t, d)) out.push({ kind: t.jenis, t: t, jam: t.jam || '' }); });
      pos.forEach(function (p) { if (p.jatuh_tempo === d) out.push({ kind: 'pos', p: p, jam: '' }); });
      out = out.concat(extOn(d));
      return out.sort(function (a, b) { return (a.jam || '00') < (b.jam || '00') ? -1 : 1; });
    }
    var today = todayStr();
    var grid = cells.map(function (d, idx) {
      if (!d) return '<span></span>';
      var its = itemsOn(d), isSel = d === sel, sunday = idx % 7 === 6;
      var dots = its.slice(0, 3).map(function (x) { return '<i style="background:' + (x.kind === 'agenda' ? WARNA_AGENDA : x.kind === 'pos' ? WARNA_POS : x.kind === 'libur' ? WARNA_LIBUR : x.kind === 'luar' ? WARNA_LUAR : WARNA_TUGAS) + '"></i>'; }).join('');
      return '<button class="day' + (isSel ? ' sel' : '') + (d === today ? ' today' : '') + (sunday || its.some(function (x) { return x.kind === 'libur'; }) ? ' sun' : '') + '" data-act="cal-day" data-v="' + d + '" aria-label="' + esc(dateLong(d)) + '"><span>' + (+d.slice(8, 10)) + '</span><span class="dots">' + dots + '</span></button>';
    }).join('');
    var km = kejMap();
    var list = itemsOn(sel);
    var listHtml = list.length ? '<div class="stack" style="gap:8px">' + list.map(function (x) {
      if (x.kind === 'luar' || x.kind === 'libur') return extCard(x);
      if (x.kind === 'pos') return '<button class="card row" style="border:0;text-align:left" data-act="go" data-to="pos"><span class="bar-v" style="background:' + WARNA_POS + '"></span><span class="grow" style="flex:1"><b>' + esc(x.p.nama) + '</b><br><span class="small muted">Pos tahunan · ' + rpS(x.p.nominal) + '</span></span><span class="small muted">Seharian</span></button>';
      var t = x.t, st = statusOf(km, t.id, sel);
      return '<button class="card row" style="border:0;text-align:left" data-act="task-edit" data-id="' + esc(t.id) + '"><span class="bar-v" style="background:' + (t.jenis === 'agenda' ? WARNA_AGENDA : WARNA_TUGAS) + '"></span><span class="grow" style="flex:1"><b class="' + (isDone(st) ? 'struck' : '') + '">' + esc(t.judul) + '</b><br><span class="small muted">' + (t.jenis === 'agenda' ? 'Agenda' : 'Tugas') + ' · ' + esc(memberOf(t.pemilik).nama) + (st === 'dikerjakan' ? ' · menunggu dicek' : '') + '</span></span><span class="small muted" style="font-weight:700">' + esc(t.jam || (t.jenis === 'agenda' ? 'Seharian' : 'Tanpa jam')) + '</span></button>';
    }).join('') + '</div>' : '<div class="empty">Tidak ada agenda. Ketuk + untuk menambah.</div>';
    return '<div class="app">' + famSeg('kalender') +
      '<div class="top"><h1 style="font-size:28px">' + esc(BULAN[+m.slice(5, 7) - 1]) + ' <span class="muted" style="font-weight:600">' + y + '</span></h1>' +
      '<button class="icon-btn" data-act="cal-month" data-d="-1" aria-label="Bulan sebelumnya">' + svg('back', 18, 2) + '</button><button class="icon-btn" data-act="cal-month" data-d="1" aria-label="Bulan berikutnya">' + svg('next', 18, 2) + '</button>' +
      '<button class="icon-btn dark" data-act="agenda-new" data-v="' + sel + '" aria-label="Tambah agenda">' + svg('plus', 20, 2.2) + '</button></div>' +
      '<div class="card lg" style="padding:14px 10px"><div class="cal-head"><span>Sen</span><span>Sel</span><span>Rab</span><span>Kam</span><span>Jum</span><span>Sab</span><span class="sun">Min</span></div><div class="cal-grid">' + grid + '</div></div>' +
      '<div class="chips small muted" style="gap:6px 14px"><span class="row" style="gap:6px"><i class="dot" style="background:' + WARNA_TUGAS + '"></i>Tugas</span><span class="row" style="gap:6px"><i class="dot" style="background:' + WARNA_AGENDA + '"></i>Agenda</span><span class="row" style="gap:6px"><i class="dot" style="background:' + WARNA_POS + '"></i>Pos tahunan</span><span class="row" style="gap:6px"><i class="dot" style="background:' + WARNA_LUAR + '"></i>Kalender HP</span><span class="row" style="gap:6px"><i class="dot" style="background:' + WARNA_LIBUR + '"></i>Libur</span></div>' +
      '<div class="sec-title">' + esc(dateLong(sel)) + loadingNote('tasks') + '</div>' + listHtml + '</div>' + nav('kalender');
  };

  function newTaskForm(src, jenis, mulai) {
    var f = { id: null, jenis: jenis || 'tugas', judul: '', pemilik: S.me ? S.me.id : 'VE', mulai: mulai || todayStr(), pakaiJam: false, jam: '09:00', durasi_menit: 60,
      pengulangan: 'sekali', interval_n: 2, interval_satuan: 'hari', pakaiSelesai: false, selesai_ulang: '', catatan: '' };
    if (jenis === 'agenda') { f.pakaiJam = true; f.pemilik = 'VE'; }
    if (src) {
      Object.keys(f).forEach(function (k) { if (src[k] !== undefined && src[k] !== null && src[k] !== '') f[k] = src[k]; });
      f.id = src.id; f.pakaiJam = !!src.jam; f.pakaiSelesai = !!src.selesai_ulang;
      if (!src.durasi_menit) f.durasi_menit = src.jenis === 'agenda' ? 60 : 30;
      if (src.pengulangan !== 'custom') { f.interval_n = 2; f.interval_satuan = 'hari'; }
    }
    return f;
  }

  ROUTES.tugasform = function () {
    if (!S.tform) S.tform = newTaskForm();
    var f = S.tform, m = memberOf(f.pemilik);
    var needVerify = f.jenis === 'tugas' && f.pemilik !== 'VE' && !m.punya_akses;
    var owners = members().map(function (x) {
      var on = f.pemilik === x.id;
      return '<button class="who' + (on ? ' on' : '') + '" data-act="tf-pem" data-v="' + esc(x.id) + '"><span class="av" style="width:46px;height:46px;border-radius:23px;background:' + esc(x.warna) + ';font-size:' + (String(x.inisial).length > 2 ? 11 : 13) + 'px">' + esc(x.inisial) + '</span>' + esc(x.nama) + '</button>';
    }).join('') + '<button class="who" data-act="add-member"><span class="av" style="width:46px;height:46px;border-radius:23px;background:transparent;border:2px dashed #A9B6CB;font-size:20px">+</span>Anggota</button>';
    var reps = [['sekali', 'Sekali'], ['harian', 'Harian'], ['mingguan', 'Mingguan'], ['bulanan', 'Bulanan'], ['custom', 'Custom']].map(function (r) {
      return '<button class="chip' + (f.pengulangan === r[0] ? ' on' : '') + '" data-act="tf-rep" data-v="' + r[0] + '">' + r[1] + '</button>';
    }).join('');
    var custom = f.pengulangan === 'custom' ? '<div class="card stack" style="gap:10px"><div class="row" style="gap:10px"><span style="font-weight:600">Setiap</span>' +
      '<button class="icon-btn" style="width:40px;height:40px" data-act="tf-n" data-d="-1" aria-label="Kurangi">−</button><b style="font-size:20px;min-width:30px;text-align:center">' + f.interval_n + '</b>' +
      '<button class="icon-btn" style="width:40px;height:40px" data-act="tf-n" data-d="1" aria-label="Tambah">+</button>' +
      '<span class="seg" style="margin-left:auto;padding:3px">' + ['hari', 'minggu', 'bulan'].map(function (u) { return '<button style="min-height:34px;padding:0 10px" class="' + (f.interval_satuan === u ? 'on' : '') + '" data-act="tf-unit" data-v="' + u + '">' + u + '</button>'; }).join('') + '</span></div>' +
      '<span class="small muted">Berulang setiap ' + f.interval_n + ' ' + f.interval_satuan + ', mulai ' + esc(dateLong(f.mulai)) + '.</span></div>' : '';
    var timed = f.pakaiJam;
    var reminder = timed ? 'Alert 1 jam sebelum mulai (dari kalender iPhone)' + (f.jenis === 'tugas' ? ' · juga tercantum di ringkasan 06.00' : '')
      : (f.jenis === 'tugas' ? 'Tanpa jam: tercantum di ringkasan tugas pukul 06.00' : 'Agenda seharian di kalender, tanpa alert');
    return '<div class="app no-nav">' +
      '<div class="top"><h1>' + (f.id ? 'Ubah ' : '') + (f.jenis === 'agenda' ? (f.id ? 'agenda' : 'Agenda baru') : (f.id ? 'tugas' : 'Tugas baru')) + '</h1><button class="icon-btn" data-act="tf-close" aria-label="Tutup">' + svg('close', 18, 2.2) + '</button></div>' +
      '<div class="seg"><button class="' + (f.jenis === 'tugas' ? 'on' : '') + '" data-act="tf-jenis" data-v="tugas">Tugas</button><button class="' + (f.jenis === 'agenda' ? 'on' : '') + '" data-act="tf-jenis" data-v="agenda">Agenda</button></div>' +
      '<div class="field"><label for="t-judul">Nama</label><input id="t-judul" class="input" maxlength="120" value="' + esc(f.judul) + '" data-f="tform.judul" placeholder="' + (f.jenis === 'agenda' ? 'mis. Arisan keluarga' : 'mis. Siram tanaman') + '"></div>' +
      '<div class="field"><span class="flabel">' + (f.jenis === 'agenda' ? 'Untuk siapa' : 'Pemilik tugas') + '</span><div class="who-row">' + owners + '</div>' +
      (needVerify ? '<span class="banner small">' + esc(m.nama) + ' tidak punya akses. Setelah dilaporkan selesai, tugas perlu dicek Vinaldo atau Emma.</span>' : '') + '</div>' +
      '<div class="field"><span class="flabel">Pengulangan</span><div class="chips">' + reps + '</div>' + custom + '</div>' +
      '<div class="grid2"><div class="field"><label for="t-mulai">' + (f.pengulangan === 'sekali' ? 'Tanggal' : 'Mulai') + '</label><input id="t-mulai" type="date" class="input" value="' + esc(f.mulai) + '" data-f="tform.mulai"></div>' +
      '<div class="field"><label for="t-jam">Jam</label>' + (timed ? '<input id="t-jam" type="time" class="input" value="' + esc(f.jam) + '" data-f="tform.jam">' : '<button class="input" style="text-align:left;color:var(--muted)" data-act="tf-jam">Tanpa jam</button>') + '</div></div>' +
      '<div class="toggle-row"><span><b style="font-size:14px">Pakai jam</b><br><span class="small muted">Dapat alert 1 jam sebelumnya</span></span><button class="switch" aria-label="Pakai jam" aria-pressed="' + (timed ? 'true' : 'false') + '" data-act="tf-jam"></button></div>' +
      (timed ? '<div class="field"><label for="t-dur">Durasi</label><select id="t-dur" class="input" data-f="tform.durasi_menit">' + [15, 30, 45, 60, 90, 120, 180].map(function (x) { return '<option value="' + x + '"' + (+f.durasi_menit === x ? ' selected' : '') + '>' + (x < 60 ? x + ' menit' : (x / 60) + ' jam') + '</option>'; }).join('') + '</select></div>' : '') +
      (f.pengulangan !== 'sekali' ? '<div class="toggle-row"><span><b style="font-size:14px">Berhenti pada tanggal</b><br><span class="small muted">Kosongkan bila terus berulang</span></span><button class="switch" aria-label="Berhenti pada tanggal" aria-pressed="' + (f.pakaiSelesai ? 'true' : 'false') + '" data-act="tf-end"></button></div>' +
        (f.pakaiSelesai ? '<div class="field"><label for="t-end">Tanggal terakhir</label><input id="t-end" type="date" class="input" value="' + esc(f.selesai_ulang || '') + '" data-f="tform.selesai_ulang"></div>' : '') : '') +
      '<div class="field"><label for="t-cat">Catatan (opsional)</label><input id="t-cat" class="input" maxlength="300" value="' + esc(f.catatan) + '" data-f="tform.catatan"></div>' +
      '<div class="card row" style="gap:10px">' + svg('bell', 20, 1.8) + '<span class="small">' + esc(reminder) + '</span></div>' +
      '<button class="btn block" data-act="save-task"' + (f._saving ? ' disabled' : '') + '>' + (f._saving ? '<span class="spin"></span> Menyimpan…' : 'Simpan') + '</button>' +
      (f.id ? '<button class="btn block danger" data-act="del-task">Hapus</button>' : '') + '</div>';
  };

  function saveTask() {
    var f = S.tform;
    if (!f.judul.trim()) return toast('Isi nama dulu');
    if (f.pakaiJam && !/^\d{2}:\d{2}$/.test(f.jam)) return toast('Isi jam');
    if (f.pakaiSelesai && f.selesai_ulang && f.selesai_ulang < f.mulai) return toast('Tanggal terakhir sebelum tanggal mulai');
    var payload = { id: f.id || undefined, judul: f.judul.trim(), jenis: f.jenis, pemilik: f.pemilik, mulai: f.mulai, jam: f.pakaiJam ? f.jam : '',
      durasi_menit: f.pakaiJam ? Number(f.durasi_menit) : '', pengulangan: f.pengulangan, interval_n: Number(f.interval_n), interval_satuan: f.interval_satuan,
      selesai_ulang: f.pengulangan !== 'sekali' && f.pakaiSelesai ? f.selesai_ulang : '', catatan: f.catatan };
    f._saving = true; render();
    api('tugas.simpan', payload).then(function (t) {
      S.tasks.tugas = (S.tasks.tugas || []).filter(function (x) { return x.id !== t.id; }).concat([t]); persist('tasks');
      S.tform = null; toast(t.jenis === 'agenda' ? 'Agenda tersimpan' : 'Tugas tersimpan');
      go(S.taskBack || 'tugas');
    }).catch(function (e) { f._saving = false; render(); toast('Gagal menyimpan: ' + e.message); });
  }
  function deleteTask() {
    var f = S.tform; if (!f || !f.id) return;
    if (!confirm('Hapus ' + (f.jenis === 'agenda' ? 'agenda' : 'tugas') + ' ini beserta semua pengulangannya?')) return;
    var id = f.id, backup = S.tasks.tugas.slice();
    S.tasks.tugas = S.tasks.tugas.filter(function (x) { return x.id !== id; }); persist('tasks');
    S.tform = null; go(S.taskBack || 'tugas');
    api('tugas.hapus', { id: id }).then(function () { toast('Dihapus'); }).catch(function (e) { S.tasks.tugas = backup; persist('tasks'); render(); toast('Gagal menghapus: ' + e.message); });
  }
  function addMember() {
    var nama = prompt('Nama anggota baru (tanpa akses aplikasi), mis. Anak:');
    if (!nama || !nama.trim()) return;
    toast('Menambah anggota…');
    api('anggota.tambah', { nama: nama.trim() }).then(function (m) {
      return loadBoot(true).then(function () { if (S.tform) S.tform.pemilik = m.id; render(); toast(m.nama + ' ditambahkan'); });
    }).catch(quietFail);
  }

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
    syncAuthToSW();
    loadBoot(true).then(function () { render(); flushOutbox(); }).catch(quietFail);
    render();
  }


  /* ============================================================ FASE 5: AGENDA HP, TIDUR, PENGATURAN NOTIFIKASI */
  var WARNA_LUAR = '#8C97AB', WARNA_LIBUR = '#B42318';
  var TARGET_TIDUR = 450;
  S.ext = store.get('ext', { agenda: [], sumber: {}, sinkron_google: '', dari: null });
  S.sleep = store.get('sleep', { list: [], sampai: null });
  S.sleepWho = null;

  function loadExt(force) {
    var w = taskWindow();
    if (!force && S.ext.dari === w.dari && fresh('ext')) return Promise.resolve(S.ext);
    return once('ext', function () {
      return api('agendaLuar.list', w).then(function (r) {
        S.ext = { agenda: r.agenda || [], sumber: r.sumber || {}, sinkron_google: r.sinkron_google || '', dari: w.dari }; persist('ext'); render(); return S.ext;
      });
    });
  }
  function loadSleep(force) {
    var t = todayStr();
    if (!force && S.sleep.sampai === t && fresh('sleep')) return Promise.resolve(S.sleep);
    return once('sleep', function () {
      return api('tidur.list', { dari: addDays(t, -30), sampai: t }).then(function (l) { S.sleep = { list: l || [], sampai: t }; persist('sleep'); render(); return S.sleep; });
    });
  }

  /** Agenda dari kalender HP yang jatuh pada tanggal d (seharian: tanggal selesai eksklusif). */
  function extOn(d) {
    return (S.ext.agenda || []).filter(function (e) {
      var a = String(e.mulai).slice(0, 10), b = String(e.selesai || e.mulai).slice(0, 10);
      if (e.seharian) return a <= d && (d < b || (b <= a && d === a));
      return a <= d && b >= d;
    }).map(function (e) {
      var startDay = String(e.mulai).slice(0, 10) === d;
      return { kind: e.sumber === 'libur' ? 'libur' : 'luar', e: e, jam: e.seharian ? '' : (startDay ? String(e.mulai).slice(11, 16) : '') };
    });
  }
  function isHoliday(d) { return extOn(d).some(function (x) { return x.kind === 'libur'; }); }
  function extCard(x) {
    var e = x.e, lib = x.kind === 'libur';
    var who = e.anggota === 'VE' ? '' : ' · ' + memberOf(e.anggota).nama;
    return '<div class="card row ext"><span class="bar-v" style="background:' + (lib ? WARNA_LIBUR : WARNA_LUAR) + '"></span><span class="grow" style="flex:1;min-width:0"><b>' + esc(e.judul) + '</b><br><span class="small muted">' +
      (lib ? 'Libur nasional' : 'Dari kalender HP · ' + esc(e.kalender || 'Kalender') + esc(who) + ' · hanya-baca') + '</span></span><span class="small muted" style="font-weight:700">' + esc(x.jam || 'Seharian') + '</span></div>';
  }

  /* ---------- tidur */
  function durText(m) { m = Math.round(Number(m) || 0); return Math.floor(m / 60) + 'j ' + ('0' + (m % 60)).slice(-2) + 'm'; }
  function sleepLabel(s) { return s >= 85 ? 'Baik' : s >= 70 ? 'Cukup' : s >= 50 ? 'Kurang' : 'Buruk'; }
  function sleepOf(id) { return (S.sleep.list || []).filter(function (n) { return n.anggota === id; }).sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : -1; }); }
  function lastNight(id) { var n = sleepOf(id)[0]; return n && n.tanggal >= addDays(todayStr(), -1) ? n : null; }
  function hm(s) { return String(s || '').slice(11, 16).replace(':', '.'); }

  function sleepTile() {
    var rows = ['V', 'E'].map(function (id) {
      var n = lastNight(id);
      return '<span style="font-size:14px">' + esc(memberOf(id).nama) + ' ' + (n ? '<b>' + n.skor + '</b> · ' + durText(n.durasi_menit) : '<span style="opacity:.75">belum ada data</span>') + '</span>';
    }).join('');
    return '<button class="tile extra" style="min-height:0" data-act="go" data-to="tidur"><span class="row lbl" style="gap:6px;color:var(--extra-soft)">' + svg('moon', 15, 1.8) + 'Tidur semalam</span>' + rows + '</button>';
  }
  function agendaTile(d) {
    var app = (S.tasks.tugas || []).filter(function (t) { return t.jenis === 'agenda' && occurs(t, d); }).map(function (t) { return { jam: t.jam || '', judul: t.judul }; });
    var luar = extOn(d).map(function (x) { return { jam: x.jam, judul: (x.kind === 'libur' ? 'Libur: ' : '') + x.e.judul }; });
    var all = app.concat(luar).sort(function (a, b) { return (a.jam || '00') < (b.jam || '00') ? -1 : 1; });
    var lines = all.slice(0, 3).map(function (x) { return '<span class="ag-line"><b>' + esc(x.jam ? x.jam + ' ' : '') + '</b>' + esc(x.judul) + '</span>'; }).join('');
    return '<button class="tile" style="min-height:0" data-act="go" data-to="kalender"><span class="lbl">Agenda hari ini</span>' +
      (lines || '<span class="small muted">Tidak ada agenda</span>') + (all.length > 3 ? '<span class="small muted">+' + (all.length - 3) + ' lainnya</span>' : '') + '</button>';
  }

  ROUTES.tidurLama = function () {
    loadSleep().catch(quietFail); loadBoot().catch(quietFail);
    var who = S.sleepWho || (S.me && (S.me.id === 'E' || S.me.id === 'V') ? S.me.id : 'V');
    var list = sleepOf(who), n = list[0], today = todayStr();
    var seg = '<div class="seg">' + ['V', 'E'].map(function (id) { return '<button class="' + (who === id ? 'on' : '') + '" data-act="sleep-who" data-v="' + id + '">' + esc(memberOf(id).nama) + '</button>'; }).join('') + '</div>';
    var hero;
    if (!n) {
      hero = '<div class="empty">' + (S.sleep.sampai ? 'Belum ada data tidur untuk ' + esc(memberOf(who).nama) + '.<br>Pasang Shortcut “EV Family – Tidur” di iPhone-nya (Pengaturan → Kode untuk Shortcuts).' : 'Memuat…') + '</div>';
    } else {
      var dur = Math.max(n.durasi_menit, 1), staged = n.nyenyak_menit + n.rem_menit > 0;
      var pct = function (m) { return Math.round(m / dur * 100); };
      var when = n.tanggal === today ? 'Semalam' : n.tanggal === addDays(today, -1) ? 'Kemarin malam' : dShort(n.tanggal);
      hero = '<div class="card extra lg stack sleep-hero" style="gap:14px">' +
        '<div class="spread" style="align-items:flex-end"><span class="stack" style="gap:2px"><span class="small" style="color:var(--extra-soft);font-weight:600;font-size:13px">' + esc(when) + ' · ' + hm(n.mulai) + '–' + hm(n.selesai) + '</span>' +
        '<span style="font-size:44px;font-weight:800;line-height:1">' + n.skor + '</span><span style="font-weight:600">' + sleepLabel(n.skor) + ' · ' + durText(n.durasi_menit) + '</span></span>' +
        '<span class="small" style="color:var(--extra-soft)">Target ' + durText(TARGET_TIDUR) + '</span></div>' +
        (staged ? '<div class="stage-bar"><i style="width:' + pct(n.nyenyak_menit) + '%;background:#F2C46B"></i><i style="width:' + pct(n.rem_menit) + '%;background:#FFF1D6"></i><i style="width:' + pct(n.ringan_menit) + '%;background:#B98336"></i></div>' +
          '<div class="grid2 stage-legend" style="gap:8px 12px"><span><i style="background:#F2C46B"></i>Nyenyak ' + durText(n.nyenyak_menit) + '</span><span><i style="background:#FFF1D6"></i>REM ' + durText(n.rem_menit) + '</span>' +
          '<span><i style="background:#B98336;border:1px solid #F6E7C8"></i>Ringan ' + durText(n.ringan_menit) + '</span><span><i style="background:#F5B78B"></i>Terjaga ' + n.terjaga_kali + ' kali</span></div>'
          : '<span class="small" style="color:var(--extra-soft)">Jam tangan hanya mengirim total tidur (tanpa tahap nyenyak/REM). Terjaga ' + n.terjaga_kali + ' kali.</span>') +
        '</div>';
    }
    var days = [], sum = 0, cnt = 0;
    for (var i = 6; i >= 0; i--) {
      var d = addDays(today, -i), x = list.filter(function (r) { return r.tanggal === d; })[0];
      if (x) { sum += x.durasi_menit; cnt++; }
      days.push({ d: d, n: x });
    }
    var bars = days.map(function (o) {
      var h = o.n ? Math.max(8, Math.min(1, o.n.durasi_menit / 600) * 110) : 4;
      var isT = o.d === (n ? n.tanggal : today);
      return '<span class="b7"><i style="height:' + Math.round(h) + 'px;background:' + (o.n ? (isT ? 'var(--extra)' : '#D9E2F0') : 'var(--divider)') + '" title="' + (o.n ? durText(o.n.durasi_menit) : 'tidak ada data') + '"></i><span' + (isT ? ' style="font-weight:700;color:var(--ink)"' : '') + '>' + HARI[weekday(o.d)].slice(0, 3) + '</span></span>';
    }).join('');
    return '<div class="app">' + topBar('Kualitas tidur', 'beranda', loadingNote('sleep')) + seg + hero +
      '<div class="card lg stack" style="gap:14px"><div class="spread"><b style="font-size:16px">7 hari terakhir</b><span class="small muted">' + (cnt ? 'Rata-rata ' + durText(sum / cnt) : 'Belum ada data') + '</span></div><div class="bars7">' + bars + '</div></div>' +
      '<div class="card stack" style="gap:4px"><b style="font-size:13px">Sumber data</b><span class="small muted" style="line-height:1.5">Huawei Health → Apple Health → Shortcuts, terkirim otomatis tiap pagi. Skor dihitung EV Family dari durasi (target 7j 30m), porsi tidur nyenyak/REM, dan berapa kali terbangun.' +
      (n ? ' Data terakhir: ' + esc(dateLong(n.tanggal)) + '.' : '') + '</span></div></div>' + nav('beranda');
  };

  /* ---------- pengaturan: notifikasi & Shortcuts */
  function prefs() { return (S.boot && S.boot.pengaturan) || {}; }
  function syncStatusHtml() {
    var src = S.ext.sumber || {};
    var g = S.ext.sinkron_google ? String(S.ext.sinkron_google).split(' · ')[0] : '';
    return '<div class="item"><span class="grow"><span class="t">Agenda Google</span><span class="s">' + (g ? 'Sinkron ' + esc(g) + ' · otomatis tiap 30 menit' : 'Belum sinkron — jalankan menu 5 di Sheet') + '</span></span></div>' +
'';
  }
  function notifSection() {
    var p = prefs(), on = p.notifikasi_hujan !== false, amb = Number(p.ambang_hujan_persen) || 50;
    var opts = [30, 40, 50, 60, 70, 80].map(function (n) { return '<option value="' + n + '"' + (n === amb ? ' selected' : '') + '>' + n + '%</option>'; }).join('');
    refreshPush();
    return '<div class="sec-title">Notifikasi</div>' + pushCard() +
      '<div class="toggle-row"><span><b>Notifikasi hujan pukul 06.00</b><br><span class="small muted">Muncul bila peluang hujan hari ini ≥ ambang</span></span><button class="switch" data-act="set-hujan" aria-pressed="' + on + '" aria-label="Notifikasi hujan"></button></div>' +
      (on ? '<div class="field"><label for="set-ambang">Ambang peluang hujan</label><select id="set-ambang" class="input">' + opts + '</select></div>' : '') +
      '<div class="sec-title">Sinkron ' + loadingNote('ext') + '</div><div class="list">' + syncStatusHtml() + '</div>';
  }
  function shortcutSheet(sh) {
    return '<b style="font-size:20px">Kode untuk Shortcuts</b><span class="small muted">Tempel dua nilai ini ke Shortcut “EV Family – Tidur” di iPhone ' + esc(S.me ? S.me.nama : '') + '. Kode hanya ditampilkan sekali — jangan dibagikan.</span>' +
      '<div class="field"><label for="sc-url">Alamat (URL)</label><div class="row" style="gap:8px"><input id="sc-url" class="input" style="flex:1;min-width:0" readonly value="' + esc(CFG.API_URL || '') + '"><button class="chip" data-act="copy" data-v="sc-url">Salin</button></div></div>' +
      '<div class="field"><label for="sc-token">Kode (token)</label><div class="row" style="gap:8px"><input id="sc-token" class="input" style="flex:1;min-width:0;font-family:ui-monospace,monospace;font-size:13px" readonly value="' + esc(sh.token) + '"><button class="chip" data-act="copy" data-v="sc-token">Salin</button></div></div>' +
      '<span class="small muted">Kode lama tetap berlaku. Untuk mencabut, ubah kolom <b>aktif</b> menjadi FALSE di tab Perangkat.</span><button class="btn block" data-act="close-sheet">Selesai</button>';
  }
  function savePrefs(patch) {
    if (!S.boot) return;
    var before = Object.assign({}, prefs());
    S.boot.pengaturan = Object.assign({}, before, patch); persist('boot'); render();
    api('pengaturan.simpan', patch).then(function (r) { S.boot.pengaturan = r; persist('boot'); render(); toast('Pengaturan tersimpan'); })
      .catch(function (e) { S.boot.pengaturan = before; persist('boot'); render(); quietFail(e); });
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var act = el.getAttribute('data-act'), v = el.getAttribute('data-v');
    if (act === 'sleep-who') { S.sleepWho = v; render(); }
    else if (act === 'set-hujan') savePrefs({ notifikasi_hujan: !(prefs().notifikasi_hujan !== false) });
    else if (act === 'shortcut-code') {
      toast('Membuat kode…');
      api('auth.kodeShortcut').then(function (r) { S.sheet = { type: 'shortcut', token: r.token }; render(); }).catch(quietFail);
    } else if (act === 'copy') {
      var inp = document.getElementById(v); if (!inp) return;
      var done = function () { toast('Tersalin'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, function () { inp.select(); document.execCommand('copy'); done(); });
      else { inp.select(); document.execCommand('copy'); done(); }
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'set-ambang') savePrefs({ ambang_hujan_persen: Number(e.target.value) });
  });


  /* ============================================================ v0.6: REVIEW BULANAN + UNDUH */
  S.review = store.get('review', {});   // { tahun: data }
  S.revYear = null;
  S.revOpen = null;
  S.revFile = null;                     // { blob, name, type } siap dibagikan

  function loadReview(y, force) {
    if (!force && S.review[y] && fresh('rv' + y)) return Promise.resolve(S.review[y]);
    return once('rv' + y, function () { return api('review.tahun', { tahun: y }).then(function (r) { S.review[y] = r; persist('review'); render(); return r; }); });
  }
  function isMin(kode) { var k = katMap()[kode]; return !!(k && k.jenis_anggaran === 'minimal'); }
  var STATUS_TXT = { aman: 'Aman', lewat: 'Lewat', tercapai: 'Tercapai', kurang: 'Kurang', tanpa: 'Tanpa anggaran' };
  function monthVerdict(b) {
    if (!b.totalAnggaran && !b.kategori.some(function (k) { return k.anggaran > 0; })) return { txt: 'Belum ada anggaran', cls: 'none' };
    var bits = [];
    if (b.kategoriLewat) bits.push(b.kategoriLewat + ' kategori lewat');
    if (b.minimalKurang) bits.push('charity belum tercapai');
    return bits.length ? { txt: bits.join(' · '), cls: 'bad' } : { txt: 'Sesuai anggaran', cls: 'good' };
  }
  function revBar(k) {
    if (!k.anggaran) return '';
    var pct = k.aktual / k.anggaran, w = Math.min(100, Math.round(pct * 100));
    var color = k.jenis === 'minimal' ? (pct >= 1 ? 'var(--good)' : 'var(--warn-bar)') : (pct > 1 ? 'var(--bad-bar)' : pct >= 0.8 ? 'var(--warn-bar)' : 'var(--deep)');
    return '<span class="bar thin"><i style="width:' + w + '%;background:' + color + '"></i></span>';
  }
  function revDetail(b) {
    var withB = b.kategori.filter(function (k) { return k.anggaran > 0; }), noB = b.kategori.filter(function (k) { return !k.anggaran; });
    var note = b.catatan || '';
    return '<div class="stack rev-detail" style="gap:12px">' +
      '<div class="grid2" style="gap:8px"><span class="mini light"><span>Masuk</span><b>' + rpS(b.masuk) + '</b></span><span class="mini light"><span>Keluar</span><b>' + rpS(b.keluar) + '</b></span>' +
      '<span class="mini light"><span>Ditabung</span><b>' + rpS(b.ditabung) + '</b></span><span class="mini light"><span>Sisa</span><b>' + rpS(b.sisa) + '</b></span></div>' +
      (withB.length ? '<b style="font-size:14px">Anggaran vs aktual</b>' + withB.map(function (k) {
        var sel = k.jenis === 'minimal' ? k.aktual - k.anggaran : k.anggaran - k.aktual;
        var cls = k.status === 'lewat' ? 'bad' : k.status === 'kurang' ? 'warn' : 'good';
        return '<div class="stack" style="gap:4px"><span class="spread"><span style="font-weight:600">' + esc(k.nama) + (k.jenis === 'minimal' ? ' <span class="small muted">(target minimal)</span>' : '') + '</span><span class="tag ' + cls + '">' + STATUS_TXT[k.status] + '</span></span>' + revBar(k) +
          '<span class="spread small muted"><span>' + rpS(k.aktual) + ' dari ' + rpS(k.anggaran) + '</span><span>' + (sel >= 0 ? (k.jenis === 'minimal' ? 'lebih ' : 'sisa ') + rpS(sel) : (k.jenis === 'minimal' ? 'kurang ' : 'lewat ') + rpS(-sel)) + '</span></span></div>';
      }).join('') : '<span class="small muted">Belum ada anggaran di bulan ini.</span>') +
      (noB.length ? '<span class="small muted">Tanpa anggaran: ' + noB.map(function (k) { return esc(k.nama) + ' ' + rpS(k.aktual); }).join(' · ') + '</span>' : '') +
      (b.terbesar.length ? '<b style="font-size:14px">Pengeluaran terbesar</b>' + b.terbesar.map(function (t) { return '<span class="spread small"><span>' + esc(dShort(t.tanggal) + ' · ' + t.judul) + '</span><b>' + rpS(t.nominal) + '</b></span>'; }).join('') : '') +
      '<div class="field"><label for="rev-note">Catatan penting ' + esc(monthLabel(b.bulan)) + '</label><textarea id="rev-note" class="input" rows="3" style="padding:10px 14px;min-height:84px;resize:vertical" placeholder="mis. bayar sewa rumah, servis mobil, ulang tahun">' + esc(note) + '</textarea></div>' +
      '<div class="row" style="justify-content:space-between"><span class="small muted">' + (b.catatan_oleh ? 'Terakhir diisi ' + esc(memberName(b.catatan_oleh)) : '') + '</span><button class="chip dark" data-act="rev-note-save" data-v="' + b.bulan + '">Simpan catatan</button></div>' +
      '</div>';
  }

  ROUTES.review = function () {
    var y = S.revYear || (S.revYear = Number(todayStr().slice(0, 4)));
    loadReview(y).catch(quietFail); loadBoot().catch(quietFail);
    var data = S.review[y], months = data ? data.bulan.slice().reverse() : [];
    var tot = { masuk: 0, keluar: 0, ditabung: 0, sisa: 0, ok: 0, nb: 0 };
    months.forEach(function (b) { tot.masuk += b.masuk; tot.keluar += b.keluar; tot.ditabung += b.ditabung; tot.sisa += b.sisa; var v = monthVerdict(b); if (v.cls === 'good') tot.ok++; if (v.cls !== 'none') tot.nb++; });
    var yearSw = '<div class="row" style="gap:4px;background:var(--card);border:1px solid var(--border);border-radius:22px;padding:2px">' +
      '<button class="icon-btn" style="border:0;width:40px;height:40px" data-act="rev-year" data-d="-1" aria-label="Tahun sebelumnya">' + svg('back', 18, 2) + '</button><b style="font-size:14px;min-width:44px;text-align:center">' + y + '</b>' +
      '<button class="icon-btn" style="border:0;width:40px;height:40px" data-act="rev-year" data-d="1" aria-label="Tahun berikutnya">' + svg('next', 18, 2) + '</button></div>';
    return '<div class="app">' + uangHead('review') + '<div class="row" style="justify-content:center">' + yearSw + '</div>' +
      '<div class="card deep stack"><span class="lbl">Tahun ' + y + loadingNote('rv' + y) + '</span><span class="big">' + rpS(tot.sisa) + '</span><span class="small" style="color:var(--on-deep)">Sisa uang ' + months.length + ' bulan' + (tot.nb ? ' · ' + tot.ok + ' dari ' + tot.nb + ' bulan sesuai anggaran' : '') + '</span>' +
      '<div class="grid3"><span class="mini"><span>Masuk</span><b>' + rpS(tot.masuk) + '</b></span><span class="mini"><span>Keluar</span><b>' + rpS(tot.keluar) + '</b></span><span class="mini"><span>Ditabung</span><b>' + rpS(tot.ditabung) + '</b></span></div></div>' +
      '<div class="grid2"><button class="btn light" data-act="rev-dl" data-v="pdf"' + (data ? '' : ' disabled') + '>Unduh PDF</button><button class="btn light" data-act="rev-dl" data-v="xlsx"' + (data ? '' : ' disabled') + '>Unduh Excel</button></div>' +
      (months.length ? '<div class="stack">' + months.map(function (b) {
        var v = monthVerdict(b), open = S.revOpen === b.bulan;
        return '<div class="card stack rev-card' + (open ? ' open' : '') + '" style="gap:10px"><button class="plain rev-head" data-act="rev-open" data-v="' + b.bulan + '" aria-expanded="' + open + '">' +
          '<span class="spread"><b style="font-size:16px">' + esc(monthLabel(b.bulan)) + '</b><b>' + rpS(b.keluar) + '</b></span>' +
          '<span class="spread"><span class="tag ' + v.cls + '">' + esc(v.txt) + '</span><span class="small muted" style="white-space:nowrap">keluar · sisa ' + rpS(b.sisa) + '</span></span>' +
          (b.catatan && !open ? '<span class="small muted rev-note-preview">' + esc(b.catatan) + '</span>' : '') + '</button>' +
          (open ? revDetail(b) : '') + '</div>';
      }).join('') + '</div>' : '<div class="empty">' + (data ? 'Belum ada bulan di tahun ' + y + '.' : 'Memuat…') + '</div>') +
      '<p class="small muted center">Anggaran yang diatur berlaku terus ke bulan-bulan berikutnya sampai diubah. Charity &amp; Gifts memakai target minimal.</p></div>' + nav('uang');
  };

  /* ---------- unduh */
  var libLoads = {};
  function loadScript(src) {
    if (libLoads[src]) return libLoads[src];
    libLoads[src] = new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = function () { delete libLoads[src]; no(err('offline', 'Gagal memuat pembuat file — periksa koneksi')); };
      document.head.appendChild(s);
    });
    return libLoads[src];
  }
  function plainRp(n) { n = Math.round(Number(n) || 0); return (n < 0 ? '-' : '') + 'Rp' + Math.abs(n).toLocaleString('id-ID'); }
  function selisihTxt(k) {
    if (!k.anggaran) return '';
    var sel = k.jenis === 'minimal' ? k.aktual - k.anggaran : k.anggaran - k.aktual;
    return plainRp(sel);
  }
  function buildPdf(data) {
    var JsPDF = window.jspdf.jsPDF, doc = new JsPDF({ unit: 'pt', format: 'a4' });
    var M = 40, Wd = doc.internal.pageSize.getWidth(), deep = [20, 40, 75], accent = [35, 86, 168];
    var head = { fillColor: deep, textColor: 255, fontStyle: 'bold' };
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(21, 33, 58);
    doc.text('Review Keuangan EV Family ' + data.tahun, M, 56);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(85, 97, 122);
    doc.text('Dibuat ' + dateLong(todayStr()) + ' · ' + data.bulan.length + ' bulan', M, 74);
    doc.autoTable({ startY: 90, margin: { left: M, right: M }, headStyles: head, styles: { fontSize: 9 },
      head: [['Bulan', 'Masuk', 'Keluar', 'Ditabung', 'Sisa', 'Status anggaran']],
      body: data.bulan.map(function (b) { return [monthLabel(b.bulan), plainRp(b.masuk), plainRp(b.keluar), plainRp(b.ditabung), plainRp(b.sisa), monthVerdict(b).txt]; }),
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
      didParseCell: function (c) { if (c.section === 'head' && c.column.index >= 1 && c.column.index <= 4) c.cell.styles.halign = 'right'; } });
    data.bulan.forEach(function (b) {
      doc.addPage();
      doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(21, 33, 58); doc.text(monthLabel(b.bulan), M, 56);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(85, 97, 122);
      doc.text('Masuk ' + plainRp(b.masuk) + '   Keluar ' + plainRp(b.keluar) + '   Ditabung ' + plainRp(b.ditabung) + '   Sisa ' + plainRp(b.sisa), M, 74);
      doc.setTextColor.apply(doc, monthVerdict(b).cls === 'bad' ? [163, 54, 31] : monthVerdict(b).cls === 'none' ? [125, 136, 156] : accent); doc.text(monthVerdict(b).txt, M, 90);
      doc.autoTable({ startY: 102, margin: { left: M, right: M }, headStyles: head, styles: { fontSize: 9 },
        head: [['Kategori', 'Anggaran', 'Aktual', 'Selisih', 'Status']],
        body: b.kategori.map(function (k) { return [k.nama + (k.jenis === 'minimal' ? ' (target minimal)' : ''), k.anggaran ? plainRp(k.anggaran) : '-', plainRp(k.aktual), selisihTxt(k) || '-', STATUS_TXT[k.status]]; }),
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
        didParseCell: function (c) { if (c.section === 'head' && c.column.index >= 1 && c.column.index <= 3) c.cell.styles.halign = 'right'; if (c.section === 'body' && c.column.index === 4) { var t = c.cell.raw; if (t === 'Lewat') c.cell.styles.textColor = [163, 54, 31]; else if (t === 'Kurang') c.cell.styles.textColor = [138, 90, 11]; else if (t === 'Aman' || t === 'Tercapai') c.cell.styles.textColor = [31, 107, 71]; } } });
      var y = doc.lastAutoTable.finalY + 22;
      if (b.terbesar.length) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(21, 33, 58); doc.text('Pengeluaran terbesar', M, y); y += 14;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        b.terbesar.forEach(function (t) { doc.text(dShort(t.tanggal) + ' · ' + t.judul, M, y); doc.text(plainRp(t.nominal), Wd - M, y, { align: 'right' }); y += 14; });
        y += 8;
      }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Catatan penting', M, y); y += 14;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(b.catatan ? 21 : 125, b.catatan ? 33 : 136, b.catatan ? 58 : 156);
      doc.text(doc.splitTextToSize(b.catatan || 'Tidak ada catatan.', Wd - 2 * M), M, y);
    });
    return doc.output('blob');
  }
  function buildXlsx(data) {
    var X = window.XLSX, wb = X.utils.book_new();
    var ring = [['Bulan', 'Masuk', 'Keluar', 'Ditabung', 'Sisa', 'Anggaran (batas)', 'Aktual kategori beranggaran', 'Kategori lewat', 'Charity kurang', 'Status', 'Catatan']];
    data.bulan.forEach(function (b) { ring.push([monthLabel(b.bulan), b.masuk, b.keluar, b.ditabung, b.sisa, b.totalAnggaran, b.aktualBeranggaran, b.kategoriLewat, b.minimalKurang ? 'Ya' : '', monthVerdict(b).txt, b.catatan || '']); });
    var det = [['Bulan', 'Kategori', 'Jenis anggaran', 'Anggaran', 'Aktual', 'Selisih', 'Status']];
    data.bulan.forEach(function (b) { b.kategori.forEach(function (k) { det.push([monthLabel(b.bulan), k.nama, k.jenis === 'minimal' ? 'Target minimal' : 'Batas maksimal', k.anggaran || '', k.aktual, k.anggaran ? (k.jenis === 'minimal' ? k.aktual - k.anggaran : k.anggaran - k.aktual) : '', STATUS_TXT[k.status]]); }); });
    var big = [['Bulan', 'Tanggal', 'Transaksi', 'Nominal']];
    data.bulan.forEach(function (b) { b.terbesar.forEach(function (t) { big.push([monthLabel(b.bulan), t.tanggal, t.judul, t.nominal]); }); });
    [['Ringkasan', ring, [14, 14, 14, 14, 14, 16, 16, 12, 12, 26, 50]], ['Anggaran vs aktual', det, [14, 24, 16, 14, 14, 14, 16]], ['Terbesar', big, [14, 12, 40, 14]]].forEach(function (s) {
      var ws = X.utils.aoa_to_sheet(s[1]); ws['!cols'] = s[2].map(function (w) { return { wch: w }; });
      var rng = X.utils.decode_range(ws['!ref']);
      for (var R = 1; R <= rng.e.r; R++) for (var C = 0; C <= rng.e.c; C++) { var c = ws[X.utils.encode_cell({ r: R, c: C })]; if (c && c.t === 'n') c.z = '#,##0'; }
      X.utils.book_append_sheet(wb, ws, s[0]);
    });
    var out = X.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function prepareDownload(kind) {
    var y = S.revYear, data = S.review[y];
    if (!data) return;
    toast('Menyiapkan file…');
    var p = kind === 'pdf' ? loadScript('lib/jspdf.umd.min.js').then(function () { return loadScript('lib/jspdf.plugin.autotable.min.js'); }) : loadScript('lib/xlsx.full.min.js');
    p.then(function () {
      var blob = kind === 'pdf' ? buildPdf(data) : buildXlsx(data);
      S.revFile = { blob: blob, name: 'Review-EV-Family-' + y + (kind === 'pdf' ? '.pdf' : '.xlsx'), kind: kind };
      S.sheet = { type: 'rev-file' }; render();
    }).catch(quietFail);
  }
  function deliverFile() {
    var f = S.revFile; if (!f) return;
    var file = null;
    try { file = new File([f.blob], f.name, { type: f.blob.type }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: f.name }).then(function () { S.sheet = null; render(); }).catch(function (e) { if (e && e.name !== 'AbortError') saveViaLink(f); });
      return;
    }
    saveViaLink(f);
  }
  function saveViaLink(f) {
    var url = URL.createObjectURL(f.blob), a = document.createElement('a');
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    S.sheet = null; render(); toast('File diunduh: ' + f.name);
  }
  function revFileSheet() {
    var f = S.revFile;
    return '<b style="font-size:20px">File siap</b><span class="small muted">' + esc(f.name) + ' · ' + Math.max(1, Math.round(f.blob.size / 1024)) + ' KB</span>' +
      '<span class="small muted">Di iPhone pilih <b>Simpan ke File</b> (Save to Files), kirim lewat WhatsApp, atau buka di aplikasi lain.</span>' +
      '<button class="btn block" data-act="rev-share">Simpan / bagikan file</button>';
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var act = el.getAttribute('data-act'), v = el.getAttribute('data-v');
    if (act === 'rev-year') { S.revYear += Number(el.getAttribute('data-d')); S.revOpen = null; render(); }
    else if (act === 'rev-open') { S.revOpen = S.revOpen === v ? null : v; render(); }
    else if (act === 'rev-dl') prepareDownload(v);
    else if (act === 'rev-share') deliverFile();
    else if (act === 'rev-note-save') {
      var ta = document.getElementById('rev-note'); if (!ta) return;
      var teks = ta.value.trim(), y = Number(v.slice(0, 4)), data = S.review[y];
      var b = data && data.bulan.filter(function (x) { return x.bulan === v; })[0];
      if (b) { b.catatan = teks; b.catatan_oleh = teks ? (S.me && S.me.id) : ''; persist('review'); }
      toast('Menyimpan catatan…');
      api('catatanBulan.simpan', { bulan: v, catatan: teks }).then(function () { toast('Catatan tersimpan'); render(); }).catch(quietFail);
    }
  });


  /* ============================================================ v0.7: PUSH NOTIFICATION */
  var PUSH = { reg: null, sub: null, key: store.get('pushKey'), state: 'cek', busy: false };
  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function isStandalone() { return window.navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches); }
  function b64ToU8(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  /** Service worker butuh kode perangkat untuk mengambil isi notifikasi; disimpan di Cache Storage (tidak dibagikan ke situs lain). */
  function syncAuthToSW() {
    if (!('caches' in window)) return;
    var tok = store.get('token'), url = new URL('__evf_auth', location.href).href;
    caches.open('evf-auth').then(function (c) {
      return tok ? c.put(url, new Response(JSON.stringify({ token: tok, api: CFG.API_URL }), { headers: { 'Content-Type': 'application/json' } })) : c.delete(url);
    }).catch(function () { /* abaikan */ });
  }
  function refreshPush() {
    if (!pushSupported()) { PUSH.state = 'unsupported'; return; }
    if (!PUSH.key) api('push.kunci').then(function (r) { PUSH.key = r.publicKey; store.set('pushKey', r.publicKey); }).catch(function () { /* coba lagi nanti */ });
    navigator.serviceWorker.ready.then(function (reg) { PUSH.reg = reg; return reg.pushManager.getSubscription(); }).then(function (sub) {
      PUSH.sub = sub;
      var st = sub ? 'on' : (Notification.permission === 'denied' ? 'denied' : 'off');
      if (st !== PUSH.state) { PUSH.state = st; if (S.route === 'pengaturan') render(); }
    }).catch(function () { /* abaikan */ });
  }
  function enablePush() {
    if (PUSH.busy) return;
    if (!PUSH.reg || !PUSH.key) { refreshPush(); return toast('Menyiapkan… ketuk sekali lagi'); }
    var subscribe = function () { return PUSH.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(PUSH.key) }); };
    var p = Notification.permission === 'granted' ? subscribe() : Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') throw err('denied', 'Izin notifikasi tidak diberikan');
      return subscribe();
    });
    PUSH.busy = true; render();
    p.then(function (sub) {
      PUSH.sub = sub;
      return api('push.daftar', { langganan: sub.toJSON ? sub.toJSON() : { endpoint: sub.endpoint }, perangkat: (S.me ? S.me.nama + ' · ' : '') + deviceName() });
    }).then(function () {
      PUSH.state = 'on'; PUSH.busy = false; render(); syncAuthToSW();
      toast('Notifikasi aktif — mengirim notifikasi uji…');
      return api('push.uji');
    }).catch(function (e) {
      PUSH.busy = false;
      if (e && e.code === 'denied') PUSH.state = 'denied';
      render(); toast(e && e.message ? e.message : 'Gagal mengaktifkan notifikasi');
    });
  }
  function disablePush() {
    var sub = PUSH.sub; if (!sub) return;
    var ep = sub.endpoint;
    sub.unsubscribe().catch(function () { /* abaikan */ }).then(function () {
      PUSH.sub = null; PUSH.state = 'off'; render(); toast('Notifikasi dimatikan di HP ini');
      return api('push.hapus', { endpoint: ep });
    }).catch(quietFail);
  }
  function pushCard() {
    var st = PUSH.state, body = '', btns = '';
    if (st === 'unsupported') body = isStandalone() ? 'HP ini belum mendukung notifikasi aplikasi web. Perbarui iPhone ke iOS 16.4 atau lebih baru.' : 'Buka EV Family dari ikon di layar utama (bukan dari Safari) untuk mengaktifkan notifikasi.';
    else if (st === 'denied') body = 'Izin notifikasi ditolak. Buka Pengaturan iPhone → Notifikasi → EV Family → nyalakan Izinkan Notifikasi, lalu buka ulang aplikasi.';
    else if (st === 'off') { body = 'Belum aktif. Pengingat 1 jam sebelum tugas/agenda, ringkasan 06.00, dan peringatan hujan dikirim langsung ke HP ini, tanpa lewat kalender.'; btns = '<button class="btn block" data-act="push-on"' + (PUSH.busy ? ' disabled' : '') + '>' + (PUSH.busy ? 'Mengaktifkan…' : 'Aktifkan notifikasi') + '</button>'; }
    else if (st === 'on') { body = 'Aktif di HP ini. Pengingat tugas, ringkasan 06.00, dan peringatan hujan datang sebagai notifikasi EV Family.'; btns = '<div class="grid2"><button class="btn light" data-act="push-test">Kirim uji</button><button class="btn light" data-act="push-off">Matikan</button></div>'; }
    else body = 'Memeriksa…';
    return '<div class="card stack push-card" style="gap:10px"><span class="spread"><b>Notifikasi di HP ini</b><span class="tag ' + (st === 'on' ? 'good' : st === 'off' ? 'warn' : 'none') + '">' + (st === 'on' ? 'Aktif' : st === 'off' ? 'Belum aktif' : st === 'denied' ? 'Ditolak' : st === 'unsupported' ? 'Tidak tersedia' : '…') + '</span></span>' +
      '<span class="small muted" style="line-height:1.5">' + body + '</span>' + btns + '</div>';
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'push-on') enablePush();
    else if (act === 'push-off') disablePush();
    else if (act === 'push-test') { toast('Mengirim notifikasi uji…'); api('push.uji').then(function (r) { toast(r.terkirim ? 'Terkirim — tunggu beberapa detik' : 'Belum ada HP aktif untuk akun ini'); }).catch(quietFail); }
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'go' && d.route && ROUTES[d.route]) go(d.route);
  });

  /* ---------- weather */
  function weatherIcon(c) { c = Number(c); if (c === 0) return 'sun'; if (c <= 2) return 'cloudsun'; if (c === 3) return 'cloud'; if (c === 45 || c === 48) return 'fog'; if (c >= 95) return 'storm'; if (c >= 51) return 'rain'; return 'cloud'; }
  /**
   * Lokasi disimpan di HP. Cuaca diperbarui dari lokasi tersimpan tanpa meminta izin lagi.
   * GPS hanya dipakai saat kartu cuaca diketuk, atau otomatis bila izinnya sudah "selalu diizinkan".
   */
  function distKm(a, b) { var dy = (a.lat - b.lat) * 111, dx = (a.lon - b.lon) * 111 * Math.cos(a.lat * Math.PI / 180); return Math.sqrt(dx * dx + dy * dy); }
  function fetchWeather(loc, quiet) {
    var lat = loc.lat, lon = loc.lon;
    var wUrl = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4) + '&current=temperature_2m,weather_code&timezone=Asia%2FJakarta';
    var gUrl = 'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4) + '&localityLanguage=id';
    var needPlace = !loc.place;
    return Promise.all([fetch(wUrl).then(function (r) { return r.json(); }), needPlace ? fetch(gUrl).then(function (r) { return r.json(); }).catch(function () { return {}; }) : Promise.resolve(null)]).then(function (res) {
      var w = res[0].current || {}, g = res[1];
      if (g) { loc.place = g.city || g.locality || g.principalSubdivision || ''; store.set('loc', loc); }
      S.weather = { temp: w.temperature_2m, code: w.weather_code, place: loc.place, at: Date.now() }; persist('weather'); render();
      var sent = store.get('locSentAt');
      if (!sent || sent.day !== todayStr() || distKm(sent, loc) > 3) {
        api('lokasi.simpan', { lat: lat, lon: lon, nama: loc.place }).then(function () { store.set('locSentAt', { day: todayStr(), lat: lat, lon: lon }); }).catch(function () { /* tidak kritis */ });
      }
    }).catch(function () { if (!quiet) toast('Cuaca belum bisa dimuat'); });
  }
  function geolocate(manual) {
    if (!navigator.geolocation) { if (manual) toast('Perangkat tidak mendukung lokasi'); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      var old = store.get('loc');
      var loc = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: Date.now() };
      if (old && distKm(old, loc) < 2 && old.place) loc.place = old.place;
      store.set('loc', loc); store.set('geoOk', true);
      fetchWeather(loc, !manual);
      if (manual) toast('Lokasi diperbarui');
    }, function () {
      var old = store.get('loc');
      if (manual) toast(old ? 'Lokasi tidak diizinkan — memakai lokasi terakhir (' + (old.place || 'tersimpan') + ')' : 'Izin lokasi ditolak. Aktifkan di Pengaturan iPhone → Privasi → Layanan Lokasi → Safari Websites → Saat Digunakan.');
      if (old) fetchWeather(old, true);
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 60 * 60 * 1000 });
  }
  function loadWeather(manual) {
    if (manual) return geolocate(true);
    var loc = store.get('loc');
    var check = navigator.permissions && navigator.permissions.query ? navigator.permissions.query({ name: 'geolocation' }).then(function (p) { return p.state; }, function () { return 'unknown'; }) : Promise.resolve('unknown');
    check.then(function (state) {
      if (state === 'granted' && (!loc || Date.now() - (loc.at || 0) > 2 * 3600 * 1000)) geolocate(false); // tanpa pop-up
      else if (loc) fetchWeather(loc, true);
    });
  }


  /* ---------- sheets (modal) */
  function sheetHtml() {
    var sh = S.sheet; if (!sh) return '';
    var body = '';
    if (sh.type === 'saldo-massal') {
      var accs = S.aset ? S.aset.akun : [];
      body = '<b style="font-size:20px">Mulai rapi: saldo semua rekening</b><span class="small muted">Buka m-banking/e-wallet, salin saldo saat ini. Rekening yang dikosongkan tidak diubah.</span>' +
        '<div class="field"><label for="sm-tgl">Saldo per tanggal</label><input id="sm-tgl" type="date" class="input" value="' + esc(todayStr()) + '"></div>' +
        accs.map(function (x) { return '<div class="field"><label for="sm-' + esc(x.id) + '">' + esc(x.penyedia + ' · ' + memberName(x.pemilik)) + '</label><input id="sm-' + esc(x.id) + '" class="input" inputmode="numeric" data-money data-sm="' + esc(x.id) + '" placeholder="' + (x.saldo !== null ? 'Sekarang tercatat ' + rp(x.saldo) : 'Rp 0') + '"></div>'; }).join('') +
        '<span class="small muted">Transaksi sesudah tanggal ini otomatis menambah/mengurangi saldo.</span><button class="btn block" data-act="save-saldo-massal">Simpan semua</button>';
    } else if (sh.type === 'cocok') {
      var ac = (S.aset ? S.aset.akun : []).filter(function (x) { return x.id === sh.id; })[0] || {};
      body = '<b style="font-size:20px">Cocokkan saldo ' + esc(ac.penyedia + ' · ' + memberName(ac.pemilik)) + '</b>' +
        '<span class="small muted">Menurut catatan: <b style="color:var(--ink)">' + (ac.saldo === null ? 'belum ada' : rp(ac.saldo)) + '</b>. Isi saldo yang tertera di aplikasi bank sekarang.</span>' +
        '<div class="field"><label for="ck-saldo">Saldo nyata sekarang</label><input id="ck-saldo" class="input" inputmode="numeric" data-money placeholder="Rp 0"></div>' +
        '<span class="small muted">Selisihnya tidak dibuat transaksi, jadi laporan pengeluaran tetap bersih. Saldo rekening mulai dihitung lagi dari angka ini.</span><button class="btn block" data-act="save-cocok">Cocokkan</button>';
    } else if (sh.type === 'saldo') {
      var a = (S.aset ? S.aset.akun : []).filter(function (x) { return x.id === sh.id; })[0] || {};
      body = '<b style="font-size:20px">Saldo awal ' + esc(a.penyedia + ' · ' + memberName(a.pemilik)) + '</b>' +
        '<div class="field"><label for="s-saldo">Saldo pada tanggal di bawah</label><input id="s-saldo" class="input" inputmode="numeric" data-money value="' + (sh.saldo ? 'Rp ' + Number(sh.saldo).toLocaleString('id-ID') : '') + '" placeholder="Rp 0"></div>' +
        '<div class="field"><label for="s-tgl">Tanggal saldo</label><input id="s-tgl" type="date" class="input" value="' + esc(sh.tanggal || todayStr()) + '"></div>' +
        '<span class="small muted">Saldo setelah tanggal ini dihitung otomatis dari transaksi.</span><button class="btn block" data-act="save-saldo">Simpan</button>';
    } else if (sh.type === 'snapshot') {
      var items = (S.aset ? S.aset.aset : []).filter(function (x) { return !x.emas; });
      body = '<b style="font-size:20px">Snapshot ' + esc(monthLabel(monthOf(todayStr()))) + '</b><span class="small muted">Isi nilai pasar terbaru tiap aset. Kosongkan bila tidak berubah dari nilai terakhir. Emas dihitung otomatis dari gram × harga Pegadaian.</span>' +
        items.map(function (s) { return '<div class="field"><label for="snap-' + esc(s.id) + '">' + esc(s.nama + (s.keterangan ? ' · ' + s.keterangan : '') + (s.pemilik ? ' · ' + memberName(s.pemilik) : '')) + '</label><input id="snap-' + esc(s.id) + '" class="input" inputmode="numeric" data-money data-snap="' + esc(s.id) + '" placeholder="' + (s.nilai !== null ? 'Terakhir ' + rp(s.nilai) : 'Rp 0') + '"></div>'; }).join('') +
        '<button class="btn block" data-act="save-snapshot">Simpan snapshot</button>';
    } else if (sh.type === 'budget') {
      var k = katMap()[sh.kategori] || {};
      body = '<b style="font-size:20px">Anggaran ' + esc(k.nama) + '</b><span class="small muted">' + esc(monthLabel(S.month)) + '</span>' +
        '<div class="field"><label for="s-budget-y">Rencana per tahun <span class="muted" style="font-weight:500">(dibagi 12)</span></label><input id="s-budget-y" class="input" inputmode="numeric" data-money value="' + (sh.nominal ? 'Rp ' + (Number(sh.nominal) * 12).toLocaleString('id-ID') : '') + '" placeholder="Rp 0"></div>' +
        '<div class="field"><label for="s-budget">' + (isMin(sh.kategori) ? 'Target minimal per bulan' : 'Batas per bulan') + '</label><input id="s-budget" class="input" inputmode="numeric" data-money value="' + (sh.nominal ? 'Rp ' + Number(sh.nominal).toLocaleString('id-ID') : '') + '" placeholder="Rp 0"></div>' +
        '<span class="small muted">Berlaku mulai ' + esc(monthLabel(S.month)) + ' dan bulan-bulan berikutnya sampai diubah lagi. Kosongkan atau isi 0 untuk menghentikannya mulai bulan ini.</span><button class="btn block" data-act="save-budget">Simpan</button>';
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
    } else if (sh.type === 'emas') {
      var ea = (S.aset ? S.aset.aset : []).filter(function (x) { return x.id === sh.id; })[0] || {}, ei = (S.aset && S.aset.emas) || {};
      body = '<b style="font-size:20px">' + esc(ea.nama || 'Emas') + '</b>' +
        '<div class="field"><label for="e-gram">Jumlah emas (gram)</label><input id="e-gram" class="input" inputmode="decimal" value="' + esc(ea.jumlah_satuan !== null && ea.jumlah_satuan !== undefined ? String(ea.jumlah_satuan).replace('.', ',') : '') + '" placeholder="mis. 61,5"></div>' +
        '<button class="btn block" data-act="emas-save">Simpan gram</button>' +
        '<div class="card stack" style="gap:6px;background:var(--bg)"><span class="spread"><b>Harga beli ' + esc(ei.sumber || 'Pegadaian') + '</b><b>' + (ei.harga_per_gram ? rp(ei.harga_per_gram) + '/g' : '-') + '</b></span>' +
        (ei.harga_jual ? '<span class="spread small muted"><span>Harga jual (beli emas di Pegadaian)</span><span>' + rp(ei.harga_jual) + '/g</span></span>' : '') +
        '<span class="small muted">' + (ei.tanggal ? 'Harga tanggal ' + esc(dateLong(ei.tanggal)) + '. ' : '') + 'Diperbarui otomatis setiap 3 jam' + (ei.status && ei.status.indexOf('gagal') === 0 ? ' · <b style="color:var(--bad)">percobaan terakhir gagal (' + esc(ei.status.slice(6)) + ')</b>' : '') + '. Nilai emas = gram × harga beli (harga yang dibayar Pegadaian bila emas dijual kembali).</span>' +
        '<button class="btn light block" data-act="emas-refresh">Perbarui harga sekarang</button></div>' +
        '<details><summary class="small muted">Isi harga manual (bila Pegadaian tidak bisa diambil)</summary><div class="stack" style="gap:8px;margin-top:8px"><input id="e-harga" class="input" inputmode="numeric" data-money placeholder="Rp per gram"><button class="btn light block" data-act="emas-manual">Pakai harga ini</button></div></details>';
    } else if (sh.type === 'shortcut') body = shortcutSheet(sh);
    else if (sh.type === 'rev-file') body = revFileSheet();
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
    api('anggaran.simpan', { bulan: m, items: items }).then(function (l) { S.budget = {}; S.budget[m] = l; persist('budget'); Object.keys(S.lastLoad).forEach(function (k) { if (/^(bg|rv)/.test(k)) delete S.lastLoad[k]; }); render(); toast('Anggaran tersimpan · berlaku seterusnya'); }).catch(quietFail);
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
        S.lastLoad = {}; S.tx = {}; S.budget = {}; S.pos = {}; S.tx12 = null; S.tasks = { tugas: [], kejadian: [], dari: null, sampai: null };
        S.ext = { agenda: [], sumber: {}, sinkron_google: '', dari: null }; S.sleep = { list: [], sampai: null }; S.review = {};
        ['tx', 'budget', 'pos', 'tx12', 'tasks', 'ext', 'sleep', 'review'].forEach(persist);
        loadBoot(true).then(function () { toast('Data diperbarui'); }).catch(quietFail); render(); break;
      case 'f-pem': S.filter.pem = v; render(); break;
      case 'f-jenis':
        f.jenis = v;
        f.kategori = v === 'pengeluaran' ? 'DAILY_LIVING' : v === 'pemasukan' ? 'PEMASUKAN' : 'PINDAH_DANA';
        f.keterangan = v === 'transfer' ? 'Antar rekening' : (ketFor(f.kategori)[0] || ''); f.akun_tujuan_id = ''; render(); break;
      case 'f-tf':
        f.kategori = v; f.akun_tujuan_id = '';
        f.keterangan = v === 'PINDAH_DANA' ? 'Antar rekening' : (ketFor('SAVINGS_EXPENSE').filter(function (k) { return k !== 'Antar rekening'; })[0] || 'Investments'); render(); break;
      case 'f-kat': f.kategori = v; f.keterangan = lastKet(v) || ketFor(v)[0] || ''; render(); break;
      case 'f-lainnya': f.lainnya = true; render(); break;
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
      case 'emas-edit': S.sheet = { type: 'emas', id: el.getAttribute('data-id') }; render(); break;
      case 'emas-save': {
        var gv = (document.getElementById('e-gram') || {}).value || '', gid = S.sheet.id;
        var gnum = Number(String(gv).trim().replace(',', '.'));
        if (!gv.trim() || !isFinite(gnum) || gnum < 0) return toast('Isi jumlah gram, mis. 61,5');
        S.sheet = null; render(); toast('Menyimpan…');
        api('emas.gram', { id: gid, gram: gnum }).then(function (r) { S.aset = r; persist('aset'); render(); toast('Gram emas tersimpan'); }).catch(quietFail); break;
      }
      case 'emas-refresh':
        toast('Mengambil harga Pegadaian…');
        api('emas.perbarui').then(function (r) { S.aset = r; persist('aset'); render(); toast('Harga emas diperbarui'); }).catch(function (e) { toast(e.message || 'Gagal'); }); break;
      case 'emas-manual': {
        var hv = moneyVal('e-harga'); if (!hv) return toast('Isi harga per gram');
        S.sheet = null; render();
        api('emas.hargaManual', { harga: hv }).then(function (r) { S.aset = r; persist('aset'); render(); toast('Harga manual dipakai'); }).catch(quietFail); break;
      }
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
      case 'task-filter': S.taskFilter = v; render(); break;
      case 'task-new': S.tform = newTaskForm(null, 'tugas'); S.taskBack = S.route === 'kalender' ? 'kalender' : 'tugas'; go('tugasform'); break;
      case 'agenda-new': S.tform = newTaskForm(null, 'agenda', v || todayStr()); S.taskBack = S.route === 'kalender' ? 'kalender' : (S.route === 'beranda' ? 'beranda' : 'tugas'); go('tugasform'); break;
      case 'task-edit': {
        var tk = (S.tasks.tugas || []).filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
        if (!tk) return;
        S.tform = newTaskForm(tk); S.taskBack = S.route === 'tugasform' ? 'tugas' : S.route; go('tugasform'); break;
      }
      case 'task-toggle': case 'task-verify': case 'task-redo': {
        var tt2 = (S.tasks.tugas || []).filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
        if (!tt2) return;
        var dd2 = el.getAttribute('data-d'), st2 = statusOf(kejMap(), tt2.id, dd2);
        if (act === 'task-verify') setStatus(tt2, dd2, 'verifikasi');
        else if (act === 'task-redo') setStatus(tt2, dd2, 'ulangi');
        else setStatus(tt2, dd2, st2 === 'belum' ? 'selesai' : 'batal');
        break;
      }
      case 'cal-month': S.calMonth = addMonth(S.calMonth, Number(el.getAttribute('data-d'))); S.calSel = null; render(); break;
      case 'cal-day': S.calSel = v; render(); break;
      case 'tf-close': S.tform = null; go(S.taskBack || 'tugas'); break;
      case 'tf-jenis': S.tform.jenis = v; if (v === 'agenda' && !S.tform.id) S.tform.pakaiJam = true; render(); break;
      case 'tf-pem': S.tform.pemilik = v; render(); break;
      case 'tf-rep': S.tform.pengulangan = v; render(); break;
      case 'tf-n': S.tform.interval_n = Math.max(1, Math.min(365, Number(S.tform.interval_n) + Number(el.getAttribute('data-d')))); render(); break;
      case 'tf-unit': S.tform.interval_satuan = v; render(); break;
      case 'tf-jam': S.tform.pakaiJam = !S.tform.pakaiJam; render(); break;
      case 'tf-end': S.tform.pakaiSelesai = !S.tform.pakaiSelesai; if (S.tform.pakaiSelesai && !S.tform.selesai_ulang) S.tform.selesai_ulang = addDays(S.tform.mulai, 30); render(); break;
      case 'save-task': saveTask(); break;
      case 'del-task': deleteTask(); break;
      case 'add-member': addMember(); break;
      case 'weather': loadWeather(true); break;
      case 'login-code': loginWithCode(); break;
      case 'logout':
        if (!confirm('Keluar dari EV Family di perangkat ini?')) return;
        api('auth.keluar').catch(function () { /* tetap keluar */ }).then(function () { store.clearAll(); syncAuthToSW(); var done = function () { location.hash = ''; location.reload(); }; if (PUSH.sub) PUSH.sub.unsubscribe().then(done, done); else setTimeout(done, 300); });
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
    if (path === 'form.tanggal' || path === 'tform.mulai' || parts[0] === 'filter') render();
  });


  /* ============================================================ v0.9: IKON, SEMBUNYIKAN NOMINAL, DOMPET, ASET, RINGKASAN, CARI, AYAT */
  var MONITOR = ['DAILY_LIVING', 'HOME_EXPENSES', 'TRANSPORTATION', 'CHARITY_GIFTS', 'FAMILY', 'SUBSCRIPTIONS'];
  var KAT_STYLE = {
    DAILY_LIVING: ['cart', '#2E7D5B'], HOME_EXPENSES: ['house', '#2356A8'], TRANSPORTATION: ['car', '#5B6B85'], FAMILY: ['people', '#B4572E'],
    VACATION: ['plane', '#0F7C8C'], SUBSCRIPTIONS: ['repeat', '#6B4FA0'], CHARITY_GIFTS: ['heart', '#B23A5B'], HEALTH: ['pulse', '#C0392B'],
    ENTERTAINMENT: ['ticket', '#A0661B'], EDUCATION: ['book', '#3B5BA9'], PETS: ['paw', '#7A5A3A'], SCHEDULED_EXPENSE: ['calcheck', '#8A5712'],
    SAVINGS_EXPENSE: ['piggy', '#1F6B47'], PINDAH_DANA: ['swap', '#55617A'], PEMASUKAN: ['arrowin', '#1F6B47']
  };
  var INCOME_ICON = { 'gaji': 'briefcase', 'bonus': 'star', 'sppd': 'plane', 'passive income': 'sprout', 'gifts received': 'gift', 'refunds/reimbursements': 'undo', 'transfer from savings': 'piggy' };
  function catIcon(kode, ket, size) {
    var st = KAT_STYLE[kode] || ['tag', '#55617A'];
    var name = st[0];
    if (kode === 'PEMASUKAN' && ket && INCOME_ICON[String(ket).toLowerCase()]) name = INCOME_ICON[String(ket).toLowerCase()];
    return '<span class="ic cat" style="color:' + st[1] + ';background:' + st[1] + '1F">' + svg(name, size || 20, 1.9) + '</span>';
  }
  txIcon = function (t) { return catIcon(t.kategori, t.keterangan); };

  /* ---------- sembunyikan nominal */
  S.hide = !!store.get('hide');
  var MASK = 'Rp ••••';
  var rpRaw = rp, rpSRaw = rpS;
  function masked() { return S.hide && S.route !== 'catat' && !S.inSheet; }
  rp = function (n) { return masked() ? MASK : rpRaw(n); };
  rpS = function (n) { return masked() ? MASK : rpSRaw(n); };
  function eyeBtn() { return '<button class="icon-btn" data-act="toggle-hide" aria-label="' + (S.hide ? 'Tampilkan nominal' : 'Sembunyikan nominal') + '" aria-pressed="' + S.hide + '">' + svg(S.hide ? 'eyeoff' : 'eye', 20, 2) + '</button>'; }

  /* ---------- kepala Uang bertab */
  function uangHead(active, extra) {
    var tabs = [['uang', 'Ringkasan'], ['transaksi', 'Transaksi'], ['anggaran', 'Anggaran'], ['review', 'Review']];
    return '<div class="top"><h1>Uang</h1>' + (extra || '') + eyeBtn() + '</div>' +
      '<div class="seg tabs">' + tabs.map(function (t) { return '<button class="' + (active === t[0] ? 'on' : '') + '" data-act="go" data-to="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>';
  }
  function famSeg(active) {
    try { store.set('famTab', active); } catch (e) { /* abaikan */ }
    return '<div class="seg">' + [['tugas', 'Tugas'], ['kalender', 'Kalender']].map(function (t) { return '<button class="' + (active === t[0] ? 'on' : '') + '" data-act="go" data-to="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>';
  }

  /* ---------- Ringkasan */
  function isRutin(t) { return t.jenis === 'pemasukan' && /gaji|sppd|passive/i.test(t.keterangan || ''); }
  function monitorRows(m) {
    var sum = summarize(S.tx[m]), bmap = {};
    (S.budget[m] || []).forEach(function (b) { bmap[b.kategori] = b.nominal; });
    return MONITOR.map(function (k) { return { k: k, used: sum.perKat[k] || 0, lim: bmap[k] || 0 }; });
  }
  function monBar(r) {
    var kat = katMap()[r.k] || {}, min = isMin(r.k);
    var pct = r.lim ? r.used / r.lim : 0, w = Math.min(100, Math.round(pct * 100));
    var color = !r.lim ? 'var(--border)' : min ? (pct >= 1 ? 'var(--good)' : 'var(--warn-bar)') : pct > 1 ? 'var(--bad-bar)' : pct >= 0.9 ? 'var(--warn-bar)' : 'var(--deep)';
    var right = r.lim ? (min ? (pct >= 1 ? 'tercapai' : 'kurang ' + rpS(r.lim - r.used)) : (pct > 1 ? 'lewat ' + rpS(r.used - r.lim) : 'sisa ' + rpS(r.lim - r.used))) : 'belum ada rencana';
    return '<button class="mon-row" data-act="go" data-to="anggaran">' + catIcon(r.k, '', 18) + '<span class="grow"><span class="spread"><b>' + esc(kat.nama || r.k) + '</b><span class="small' + (r.lim && !min && pct > 1 ? ' bad-t' : '') + '">' + rpS(r.used) + (r.lim ? ' / ' + rpS(r.lim) : '') + '</span></span>' +
      '<span class="bar thin"><i style="width:' + w + '%;background:' + color + '"></i></span><span class="small muted">' + right + '</span></span></button>';
  }
  ROUTES.uang = function () {
    var m = S.month || (S.month = monthOf(todayStr()));
    loadMonth(m).catch(quietFail); loadBudget(m).catch(quietFail); loadAset().catch(quietFail);
    var list = S.tx[m] || [], sum = summarize(list), kat = katMap();
    var rutin = list.filter(isRutin).reduce(function (s, t) { return s + t.nominal; }, 0);
    var rasio = sum.masuk ? Math.round(sum.ditabung / sum.masuk * 100) : 0;
    var vsRutin = rutin ? Math.round(sum.keluar / rutin * 100) : null;
    var others = Object.keys(sum.perKat).filter(function (k) { return MONITOR.indexOf(k) < 0; }).map(function (k) { return { k: k, v: sum.perKat[k] }; }).sort(function (a, b) { return b.v - a.v; });
    var a = S.aset;
    return '<div class="app">' + uangHead('uang') +
      '<div class="row" style="justify-content:center">' + monthSwitch(m, 'month') + '</div>' +
      '<div class="card deep stack"><span class="lbl">Sisa uang ' + esc(monthLabel(m)) + loadingNote('tx' + m) + '</span><span class="big">' + rpS(sum.sisa) + '</span>' +
      '<div class="grid3"><span class="mini"><span>Masuk</span><b>' + rpS(sum.masuk) + '</b></span><span class="mini"><span>Keluar</span><b>' + rpS(sum.keluar) + '</b></span><span class="mini"><span>Ditabung</span><b>' + rpS(sum.ditabung) + '</b></span></div></div>' +
      '<div class="grid2"><div class="tile kpi"><span class="lbl">Rasio tabungan</span><span class="num">' + rasio + '<small>%</small></span><span class="small muted">dari uang masuk</span></div>' +
      '<div class="tile kpi"><span class="lbl">Keluar vs gaji rutin</span><span class="num' + (vsRutin !== null && vsRutin > 100 ? ' bad-t' : '') + '">' + (vsRutin === null ? '–' : vsRutin + '<small>%</small>') + '</span><span class="small muted">' + (rutin ? 'gaji + SPPD + pasif ' + rpS(rutin) : 'belum ada gaji bulan ini') + '</span></div></div>' +
      '<div class="sec-title">Dipantau bulanan <button class="chip" data-act="go" data-to="anggaran">Atur</button></div><div class="card stack mon">' + monitorRows(m).map(monBar).join('') + '</div>' +
      (others.length ? '<div class="sec-title">Kategori lainnya</div><div class="list">' + others.map(function (x) { return '<div class="item">' + catIcon(x.k, '', 18) + '<span class="grow"><span class="t">' + esc(kat[x.k] ? kat[x.k].nama : x.k) + '</span></span><span class="amt">' + rpS(x.v) + '</span></div>'; }).join('') + '</div>' : '') +
      '<div class="grid2"><button class="link-card" data-act="go" data-to="aset"><b>Aset</b><span>' + (a ? 'Kekayaan ' + rpS(a.kekayaanBersih) : 'Investasi, emas, dana darurat') + '</span></button>' +
      '<button class="link-card" data-act="go" data-to="pos"><b>Pos tahunan</b><span>Pengeluaran terencana</span></button></div>' +
      '</div>' + nav('uang');
  };

  /* ---------- Dompet */
  var BANK_STYLE = {
    BNI: ['linear-gradient(135deg,#0E6E73 0%,#0A4D57 60%,#E86A1F 140%)', '#FFFFFF'],
    Mandiri: ['linear-gradient(135deg,#123E7A 0%,#0B2A55 70%,#F2B230 150%)', '#FFFFFF'],
    ShopeePay: ['linear-gradient(135deg,#E5572F 0%,#B8401F 100%)', '#FFFFFF'],
    LinkAja: ['linear-gradient(135deg,#D8323A 0%,#9E1E27 100%)', '#FFFFFF'],
    Tunai: ['linear-gradient(135deg,#3E7A4A 0%,#25502F 100%)', '#FFFFFF']
  };
  S.walletOpen = null; S.walletTx = {};
  function walletCard(x, open) {
    var st = BANK_STYLE[x.penyedia] || ['linear-gradient(135deg,#55617A,#2C3446)', '#FFFFFF'];
    return '<button class="wcard' + (open ? ' open' : '') + '" style="background:' + st[0] + ';color:' + st[1] + '" data-act="wallet-open" data-id="' + esc(x.id) + '">' +
      '<span class="w-top"><span class="w-chip">' + logoHtml(x, 'sm') + '<span><b>' + esc(x.penyedia) + '</b><small>' + esc(memberName(x.pemilik)) + '</small></span></span>' +
      (open ? '' : '<span class="w-amt">' + (x.saldo === null ? '<span class="w-empty">belum diatur</span>' : rp(x.saldo)) + '</span>') + '</span>' +
      (open ? '<span class="w-bal">' + (x.saldo === null ? '<span class="w-empty">Saldo belum diatur</span>' : rp(x.saldo)) + '</span>' : '') +
      '<span class="w-foot">' + (x.sejak ? 'Saldo dicocokkan ' + esc(dShort(x.sejak)) : x.saldo === null ? 'Isi lewat Mulai rapi' : 'Ketuk untuk detail') + '</span></button>';
  }
  ROUTES.dompet = function () {
    loadAset().catch(quietFail); loadBoot().catch(quietFail);
    var a = S.aset;
    if (!a) return '<div class="app"><div class="top"><h1>Dompet</h1>' + eyeBtn() + '</div><div class="empty">Memuat…' + loadingNote('aset') + '</div></div>' + nav('dompet');
    var accs = a.akun.slice(), open = S.walletOpen && accs.filter(function (x) { return x.id === S.walletOpen; })[0];
    var noSaldo = accs.filter(function (x) { return x.saldo === null; }).length;
    var stack = open ? walletCard(open, true) + walletDetail(open) : '<div class="wstack">' + accs.map(function (x) { return walletCard(x, false); }).join('') + '</div>';
    return '<div class="app">' +
      '<div class="top"><div style="flex:1"><h1>Dompet</h1><span class="small muted">' + accs.length + ' rekening · total ' + rp(a.totalRekening) + loadingNote('aset') + '</span></div>' + eyeBtn() +
      '<button class="icon-btn" data-act="reload-aset" aria-label="Muat ulang">' + svg('refresh', 20, 2) + '</button></div>' +
      (noSaldo ? '<div class="banner stack" style="gap:8px"><b>' + noSaldo + ' rekening belum punya saldo</b><span>Isi saldo semua rekening sekali, per tanggal yang sama. Setelah itu saldo dihitung otomatis dari transaksi.</span><button class="chip dark" style="align-self:flex-start" data-act="saldo-massal">Mulai rapi</button></div>' : '') +
      (open ? '<button class="chip" data-act="wallet-close" style="align-self:flex-start">' + svg('back', 16, 2.2) + 'Semua rekening</button>' : '') +
      stack + '</div>' + nav('dompet');
  };
  function walletDetail(x) {
    var tx = S.walletTx[x.id];
    if (!tx) api('akun.transaksi', { akun_id: x.id, limit: 20 }).then(function (l) { S.walletTx[x.id] = l; render(); }).catch(quietFail);
    return '<div class="grid3 wbtns"><button class="btn light" data-act="cocok" data-id="' + esc(x.id) + '">Cocokkan</button><button class="btn light" data-act="pindah" data-id="' + esc(x.id) + '">Pindah dana</button><button class="btn light" data-act="saldo-awal" data-id="' + esc(x.id) + '">Saldo awal</button></div>' +
      '<div class="sec-title">Transaksi terakhir</div>' + (tx ? (tx.length ? '<div class="list">' + tx.map(txRow).join('') + '</div>' : '<div class="empty">Belum ada transaksi.</div>') : '<div class="empty">Memuat…</div>');
  }

  /* ---------- Aset */
  ROUTES.aset = function () {
    loadAset().catch(quietFail); loadTx12().catch(quietFail);
    var a = S.aset;
    if (!a) return '<div class="app">' + topBar('Aset', 'uang') + '<div class="empty">Memuat…</div></div>' + nav('uang');
    var dd = a.aset.filter(function (s) { return s.kelompok === 'Dana Darurat'; }).reduce(function (s, x) { return s + (x.nilai || 0); }, 0);
    var avgOut = null;
    if (S.tx12 && S.tx12.list) {
      var cur = monthOf(todayStr()), months = [addMonth(cur, -3), addMonth(cur, -2), addMonth(cur, -1)];
      var tot = months.map(function (mm) { return summarize(S.tx12.list.filter(function (t) { return monthOf(t.tanggal) === mm; })).keluar; });
      avgOut = tot.reduce(function (s, v) { return s + v; }, 0) / 3;
    }
    var cover = avgOut ? dd / avgOut : null;
    var groups = '';
    KELOMPOK.forEach(function (kel) {
      var items = a.aset.filter(function (s) { return s.kelompok === kel; });
      if (!items.length) return;
      var tot2 = items.reduce(function (s, x) { return s + (x.nilai || 0); }, 0);
      groups += '<div class="sec-title">' + esc(kel) + ' <span>' + rpS(tot2) + '</span></div><div class="list">' + items.map(asetRow).join('') + '</div>';
    });
    return '<div class="app">' + topBar('Aset', 'uang', eyeBtn() + '<button class="icon-btn" data-act="reload-aset" aria-label="Muat ulang">' + svg('refresh', 20, 2) + '</button>') +
      '<div class="card deep stack"><span class="lbl">Kekayaan bersih · aset + rekening' + loadingNote('aset') + '</span><span class="big" style="font-size:34px">' + rpS(a.kekayaanBersih) + '</span>' +
      '<span class="small" style="color:var(--on-deep)">Aset ' + rpS(a.totalAset) + ' · rekening ' + rpS(a.totalRekening) + '</span>' +
      '<button class="btn block light" style="background:var(--bg);border:0" data-act="snapshot">Isi snapshot ' + esc(BULAN[+monthOf(todayStr()).slice(5, 7) - 1]) + '</button></div>' +
      (cover !== null ? '<div class="card row" style="gap:12px">' + catIcon('SAVINGS_EXPENSE', '', 20) + '<span class="grow" style="flex:1"><b>Dana darurat cukup ' + dec(cover, 1) + ' bulan</b><br><span class="small muted">' + rpS(dd) + ' ÷ rata-rata keluar 3 bulan terakhir ' + rpS(avgOut) + ' · patokan 6 bulan</span></span></div>' : '') +
      groups + '</div>' + nav('uang');
  };
  ROUTES.akun = function () { S.route = 'aset'; return ROUTES.aset(); };
  function asetRow(s) {
    var a = S.aset;
    if (s.emas) {
      var hg = a.emas && a.emas.harga_per_gram;
      return '<button class="item" data-act="emas-edit" data-id="' + esc(s.id) + '"><span class="ic" style="background:#F6E7C8;color:var(--extra)">Au</span><span class="grow"><span class="t">' + esc(s.nama) + '</span><span class="s">' + esc((s.jumlah_satuan || 0).toLocaleString('id-ID') + ' gram' + (hg ? ' × ' + rpS(hg) + '/g' : '')) + '</span>' +
        '<span class="s">' + esc(hg ? 'Harga beli ' + (a.emas.sumber || 'Pegadaian') + ' · ' + dShort(a.emas.tanggal) : 'Ketuk untuk mengatur') + '</span></span><span class="amt">' + (s.nilai === null ? '<span class="muted small">Atur gram</span>' : rpS(s.nilai)) + '</span></button>';
    }
    var sub = [s.keterangan, s.pemilik ? memberName(s.pemilik) : ''].filter(Boolean).join(' · ');
    return '<div class="item"><span class="ic">' + esc(abbr(s.nama)) + '</span><span class="grow"><span class="t">' + esc(s.nama) + '</span><span class="s">' + esc(sub || '-') + (s.bulan_nilai ? ' · ' + esc(s.bulan_nilai) : '') + '</span></span><span class="amt">' + (s.nilai === null ? '<span class="muted small">Belum diisi</span>' : rpS(s.nilai)) + '</span></div>';
  }

  /* ---------- cari transaksi */
  S.q = ''; S.qres = null;
  var qTimer = null;
  function localSearch(q) {
    var words = q.toLowerCase().split(/\s+/).filter(Boolean), kat = katMap(), out = [];
    Object.keys(S.tx).forEach(function (m) {
      (S.tx[m] || []).forEach(function (t) {
        var hay = [t.catatan, t.keterangan, kat[t.kategori] ? kat[t.kategori].nama : '', akunLabel(t.akun_id)].join(' ').toLowerCase();
        if (words.every(function (w) { return hay.indexOf(w) >= 0; })) out.push(t);
      });
    });
    return out.sort(sortTx);
  }
  function searchHtml() {
    var q = S.q.trim();
    var res = S.qres && S.qres.q === q ? S.qres : null;
    var list = res ? res.transaksi : localSearch(q);
    var head = res ? res.jumlah + ' transaksi ditemukan' + (res.jumlah > res.transaksi.length ? ' · menampilkan ' + res.transaksi.length + ' terbaru' : '') : 'Mencari di semua bulan…';
    var tot = list.reduce(function (s, t) { return s + (t.jenis === 'pengeluaran' ? t.nominal : 0); }, 0);
    return '<div class="spread small muted" style="padding:0 4px"><span>' + esc(head) + '</span><span>' + (tot ? 'keluar ' + rpS(tot) : '') + '</span></div>' +
      (list.length ? '<div class="list">' + list.map(function (t) { return txRow(t).replace('<span class="s">', '<span class="s">' + esc(dShort(t.tanggal) + ' ' + t.tanggal.slice(0, 4)) + ' · '); }).join('') + '</div>' : (res ? '<div class="empty">Tidak ada yang cocok dengan “' + esc(q) + '”.</div>' : ''));
  }
  function runSearch() {
    var q = S.q.trim();
    var body = document.getElementById('tx-body');
    if (q.length < 2) { S.qres = null; if (body) body.innerHTML = txMonthHtml(); return; }
    if (body) body.innerHTML = searchHtml();
    clearTimeout(qTimer);
    qTimer = setTimeout(function () {
      api('transaksi.cari', { q: q, limit: 100 }).then(function (r) {
        if (S.q.trim() !== q) return;
        S.qres = { q: q, jumlah: r.jumlah, transaksi: r.transaksi };
        var b = document.getElementById('tx-body'); if (b) b.innerHTML = searchHtml();
      }).catch(quietFail);
    }, 350);
  }
  document.addEventListener('input', function (e) {
    if (e.target.id === 'tx-q') { S.q = e.target.value; var qc = document.getElementById('q-clear'); if (qc) qc.style.display = S.q ? '' : 'none'; runSearch(); }
    if (e.target.id === 's-budget-y' || e.target.id === 's-budget') {
      var other = document.getElementById(e.target.id === 's-budget' ? 's-budget-y' : 's-budget');
      var n = digits(e.target.value); if (!other) return;
      var val = e.target.id === 's-budget' ? n * 12 : Math.round(n / 12);
      other.value = val ? 'Rp ' + val.toLocaleString('id-ID') : '';
    }
  });

  /* ---------- ayat harian */
  function ayatToday() {
    var list = S.boot && S.boot.ayat; if (!list || !list.length) return null;
    var d = todayStr(), n = Math.floor(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5);
    return list[n % list.length];
  }
  function ayatCard() {
    var a = ayatToday(); if (!a) return '';
    return '<div class="card ayat"><span class="lbl">Ayat hari ini</span><p>“' + esc(a.teks) + '”</p><span class="small">' + esc(a.rujukan) + '</span></div>';
  }

  /* ---------- Beranda baru */
  ROUTES.beranda = function () {
    var m = monthOf(todayStr());
    loadMonth(m).catch(quietFail); loadBoot().catch(quietFail); loadTasks().catch(quietFail); loadExt().catch(quietFail); loadBudget(m).catch(quietFail);
    if ((!S.weather || Date.now() - S.weather.at > 30 * 60 * 1000) && store.get('loc') && !S.wxAuto) { S.wxAuto = true; setTimeout(function () { S.wxAuto = false; }, 60000); loadWeather(false); }
    var h = hourNow(), salam = h < 11 ? 'Pagi' : h < 15 ? 'Siang' : h < 18 ? 'Sore' : 'Malam';
    var w = S.weather;
    var weather = w
      ? '<button class="tile accent" data-act="weather">' + svg(weatherIcon(w.code), 40, 1.5) + '<span class="num">' + Math.round(w.temp) + '°</span><span class="row" style="gap:4px;font-size:13px;font-weight:600">' + svg('pin', 14, 2) + esc(w.place || 'Lokasi Anda') + '</span></button>'
      : '<button class="tile accent" data-act="weather">' + svg('cloudsun', 40, 1.5) + '<span style="font-size:15px;font-weight:700">Tampilkan cuaca</span><span class="small">Ketuk untuk memakai lokasi</span></button>';
    var d0 = todayStr(), km = kejMap(), tt = todayTasks();
    var doneN = tt.filter(function (t) { return isDone(statusOf(km, t.id, d0)); }).length;
    var wait = waitingList();
    var belum = tt.filter(function (t) { return statusOf(km, t.id, d0) === 'belum'; });
    var pctT = tt.length ? Math.round(doneN / tt.length * 100) : 0;
    var alerts = monitorRows(m).filter(function (r) { return r.lim && !isMin(r.k) && r.used / r.lim >= 0.9; });
    var y = Number(d0.slice(0, 4));
    var posDue = ((S.pos[y] || (S.boot && S.boot.posTahunan) || [])).filter(function (p) { return p.tipe === 'terjadwal' && p.jatuh_tempo && p.jatuh_tempo >= d0 && p.jatuh_tempo <= addDays(d0, 7); });
    var att = '';
    if (wait.length || belum.length || alerts.length || posDue.length) {
      att = '<div class="sec-title">Perlu perhatian</div><div class="stack" style="gap:8px">' +
        alerts.map(function (r) { var kk = katMap()[r.k] || {}; var over = r.used > r.lim; return '<button class="card row warn" style="border:0;text-align:left;padding:10px 12px" data-act="go" data-to="uang">' + catIcon(r.k, '', 18) + '<span class="grow" style="flex:1;min-width:0"><b>' + esc(kk.nama) + (over ? ' lewat rencana' : ' hampir habis') + '</b><br><span class="small" style="color:#8A4B0F">' + rpS(r.used) + ' dari ' + rpS(r.lim) + ' bulan ini</span></span></button>'; }).join('') +
        posDue.map(function (p) { return '<button class="card row" style="border:0;text-align:left;padding:10px 12px" data-act="go" data-to="pos">' + catIcon('SCHEDULED_EXPENSE', '', 18) + '<span class="grow" style="flex:1"><b>' + esc(p.nama) + '</b><br><span class="small muted">Pos tahunan · jatuh tempo ' + esc(dShort(p.jatuh_tempo)) + ' · ' + rpS(p.nominal) + '</span></span></button>'; }).join('') +
        wait.slice(0, 2).map(function (x) { return '<div class="card warn row" style="padding:10px 12px">' + av(x.t.pemilik, 36) + '<span class="grow" style="flex:1;min-width:0"><b>' + esc(x.t.judul) + '</b><br><span class="small" style="color:#8A4B0F">Sudah dikerjakan · perlu dicek</span></span><button class="chip dark" style="min-height:36px" data-act="task-verify" data-id="' + esc(x.t.id) + '" data-d="' + x.k.tanggal + '">Beres</button></div>'; }).join('') +
        belum.slice(0, 3).map(function (t) { return taskRow(t, d0, km); }).join('') + '</div>';
    }
    var recent = (S.tx[m] || []).slice().sort(sortTx).slice(0, 3);
    return '<div class="app">' +
      '<div class="top hello"><div style="flex:1"><small>' + esc(dateLong(d0)) + '</small><h1>' + salam + ', ' + esc(S.me ? S.me.nama : '') + '</h1></div>' + eyeBtn() +
      '<button class="avatar" data-act="go" data-to="pengaturan" aria-label="Pengaturan">' + esc(S.me ? S.me.id : '?') + '</button></div>' +
      ayatCard() +
      '<div class="grid2">' + weather +
      '<button class="tile" data-act="go" data-to="tugas"><span class="lbl">Tugas hari ini</span><span class="num">' + doneN + '<span style="font-size:20px;color:var(--muted)">/' + tt.length + '</span></span><span class="bar thin"><i style="width:' + pctT + '%;background:var(--deep)"></i></span><span class="small muted">' + belum.length + ' belum · ' + wait.length + ' perlu dicek</span></button></div>' +
      agendaTile(d0).replace('class="tile"', 'class="tile wide"') +
      att +
      '<div class="sec-title">Transaksi terakhir <button class="chip" data-act="go" data-to="transaksi">Semua</button></div>' +
      (recent.length ? '<div class="list">' + recent.map(txRow).join('') + '</div>' : '<div class="empty">' + (S.tx[m] ? 'Belum ada transaksi bulan ini.' : 'Memuat…') + '</div>') +
      '</div>' + nav('beranda');
  };

  /* ---------- catat cepat: ulangi & keterangan terakhir */
  function recentTx() {
    var all = [], seen = {};
    Object.keys(S.tx).forEach(function (m) { all = all.concat(S.tx[m] || []); });
    if (S.tx12 && S.tx12.list) all = all.concat(S.tx12.list);
    return all.filter(function (t) { if (t._pending || seen[t.id]) return false; seen[t.id] = 1; return true; }).sort(sortTx);
  }
  function lastKet(kode) { var hit = recentTx().filter(function (t) { return t.kategori === kode && t.keterangan; })[0]; return hit ? hit.keterangan : ''; }
  function repeatList() {
    var from = addDays(todayStr(), -75), cnt = {}, last = {};
    recentTx().forEach(function (t) {
      if (t.tanggal < from || !t.catatan || t.jenis === 'transfer') return;
      var key = [t.jenis, t.kategori, t.keterangan, t.catatan.trim().toLowerCase(), t.akun_id].join('|');
      cnt[key] = (cnt[key] || 0) + 1; if (!last[key]) last[key] = t;
    });
    return Object.keys(cnt).filter(function (k) { return cnt[k] >= 2; }).sort(function (a, b) { return cnt[b] - cnt[a]; }).slice(0, 6).map(function (k) { return last[k]; });
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var act = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    if (act === 'toggle-hide') { S.hide = !S.hide; store.set('hide', S.hide); render(); }
    else if (act === 'wallet-open') { S.walletOpen = S.walletOpen === id ? null : id; window.scrollTo(0, 0); render(); }
    else if (act === 'wallet-close') { S.walletOpen = null; render(); }
    else if (act === 'saldo-massal') { S.sheet = { type: 'saldo-massal' }; render(); }
    else if (act === 'save-saldo-massal') {
      var tgl = (document.getElementById('sm-tgl') || {}).value || todayStr();
      var items = [];
      document.querySelectorAll('[data-sm]').forEach(function (inp) { if (String(inp.value).trim() !== '') items.push({ akun_id: inp.getAttribute('data-sm'), saldo_awal: digits(inp.value) * (/^\s*[−-]/.test(inp.value) ? -1 : 1) }); });
      if (!items.length) return toast('Isi minimal satu saldo');
      S.sheet = null; render(); toast('Menyimpan saldo…');
      api('akun.saldoAwalMassal', { tanggal: tgl, items: items }).then(function () { S.walletTx = {}; return loadAset(true); }).then(function () { toast('Saldo tersimpan'); render(); }).catch(quietFail);
    } else if (act === 'cocok') { S.sheet = { type: 'cocok', id: id }; render(); }
    else if (act === 'save-cocok') {
      var v = (document.getElementById('ck-saldo') || {}).value || '';
      if (!String(v).trim()) return toast('Isi saldo nyata');
      var sid = S.sheet.id; S.sheet = null; render();
      api('akun.cocokkan', { akun_id: sid, saldo: digits(v) }).then(function (r) {
        S.walletTx[sid] = null;
        toast(r.selisih === null ? 'Saldo tersimpan' : r.selisih === 0 ? 'Cocok, tidak ada selisih' : 'Disesuaikan · selisih ' + rpRaw(r.selisih) + (r.selisih < 0 ? ' (ada pengeluaran yang belum dicatat?)' : ''));
        return loadAset(true);
      }).then(function () { render(); }).catch(quietFail);
    } else if (act === 'pindah') {
      var f = newForm(); f.jenis = 'transfer'; f.kategori = 'PINDAH_DANA'; f.keterangan = 'Antar rekening'; f.akun_id = id;
      S.form = f; go('catat');
    } else if (act === 'f-repeat') {
      var r = repeatList()[Number(el.getAttribute('data-i'))]; if (!r || !S.form) return;
      var fm = S.form;
      ['jenis', 'kategori', 'keterangan', 'catatan', 'nominal', 'akun_id', 'akun_tujuan_id'].forEach(function (k) { fm[k] = r[k] || (k === 'nominal' ? 0 : ''); });
      render(); toast('Diisi dari “' + r.catatan + '” — ubah nominal bila perlu');
    } else if (act === 'q-clear') { S.q = ''; S.qres = null; render(); }
  });

  /* ============================================================ render */
  function render() {
    var active = document.activeElement;
    var keepId = active && active.id && (active.tagName === 'INPUT' || active.tagName === 'SELECT') ? active.id : null;
    var caret = keepId && active.selectionStart !== undefined ? [active.selectionStart, active.selectionEnd] : null;
    if (!store.get('token')) { root.innerHTML = loginScreen(); mountGoogle(); return; }
    var fn = ROUTES[S.route] || ROUTES.beranda;
    var page = fn(); S.inSheet = true;
    var sheet = ''; try { sheet = sheetHtml(); } finally { S.inSheet = false; }
    root.innerHTML = page + sheet;
    if (keepId) {
      var el = document.getElementById(keepId);
      if (el) { el.focus({ preventScroll: true }); try { if (caret && el.setSelectionRange && el.type !== 'date') el.setSelectionRange(el.value.length, el.value.length); } catch (x) { /* abaikan */ } }
    }
  }

  /* ============================================================ start */
  var swReg = null;
  function start() {
    var h = location.hash.replace('#/', '');
    if (h && ROUTES[h] && h !== 'catat' && h !== 'tugasform') S.route = h; else if (h === 'catat' || h === 'tugasform') S.route = 'beranda';
    render();
    if (store.get('token')) { loadBoot().catch(quietFail); loadTasks().catch(quietFail); flushOutbox(); syncAuthToSW(); }
    window.addEventListener('online', flushOutbox);
    // Kunci zoom: cubit (pinch) dan ketuk dua kali tidak memperbesar tampilan.
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (ev) { document.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false }); });
    document.addEventListener('dblclick', function (e) { e.preventDefault(); }, { passive: false });
    document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (swReg && swReg.update) swReg.update().catch(function () { /* abaikan */ });
      if (store.get('token')) { render(); flushOutbox(); }
    });
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      // Versi baru terpasang → muat ulang sekali (ditunda bila sedang mengisi formulir).
      var hadCtrl = !!navigator.serviceWorker.controller, reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadCtrl || reloading) return;
        if (S.form || S.tform || S.sheet) { toast('Versi baru siap — buka ulang aplikasi setelah selesai'); return; }
        reloading = true; location.reload();
      });
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) { swReg = reg; reg.update().catch(function () { /* abaikan */ }); }).catch(function () { /* abaikan */ });
    }
  }
  window.EVF = { S: S, render: render, go: go }; // untuk uji
  start();
})();
