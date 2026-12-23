'use strict';
/* =========================================================
   TrimSlot – salon booking (customers, salon owners & barbers)
   Data comes from the Node API in /server
   ========================================================= */

const UI_KEY = 'trimslot.ui.v1';
const SLOT_STEP = 30;          // minutes between slot start times
const BOOK_DAYS = 14;          // how far ahead customers can book
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Ykyoo support contact, shown where shops are told to contact Ykyoo (same as the Privacy and Terms pages)
const SUPPORT_EMAIL = 'support@ykyoo.in';
const SUPPORT_PHONE = '+91 96337 99653';
const SUPPORT_LINKS = `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> · <a href="tel:${SUPPORT_PHONE.replace(/\s/g, '')}">${SUPPORT_PHONE}</a>`;

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
// All times are India time (IST), matching the server, whatever the device's timezone.
const IST_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const istAt = ms => { const p = IST_FMT.formatToParts(new Date(ms)); const g = t => p.find(x => x.type === t).value; return { date: `${g('year')}-${g('month')}-${g('day')}`, min: (+g('hour') % 24) * 60 + +g('minute') }; };
const istNow = () => { const p = IST_FMT.formatToParts(new Date()); const g = t => p.find(x => x.type === t).value; return { date: `${g('year')}-${g('month')}-${g('day')}`, min: (+g('hour') % 24) * 60 + +g('minute') }; };
const todayKey = () => istNow().date;
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); };
const nowMin = () => istNow().min;
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const timeLabel = m => { let h = Math.floor(m / 60); const mm = m % 60; const ap = h >= 12 && h < 24 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${pad(mm)} ${ap}`; };
const shortTime = m => { let h = Math.floor(m / 60); const mm = m % 60; const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return mm ? `${h}:${pad(mm)} ${ap}` : `${h} ${ap}`; };
const durLabel = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}` : `${m} min`;
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const hashHue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const validPhone = p => /^[6-9]\d{9}$/.test(p);
const cleanPhone = p => String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
function dateLabel(k) {
  if (k === todayKey()) return 'Today';
  if (k === addDays(todayKey(), 1)) return 'Tomorrow';
  const d = parseKey(k);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
function haversine(a, b) {
  const R = 6371, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const kmLabel = d => d < 1 ? `${Math.round(d * 1000)} m` : d < 100 ? `${d.toFixed(1)} km` : `${Math.round(d)} km`;

/* ---------------- icons ---------------- */
const ICONS = {
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  back: '<polyline points="15 18 9 12 15 6"/>',
  right: '<polyline points="9 18 15 12 9 6"/>',
  down: '<polyline points="6 9 12 15 18 9"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  nav: '<polygon points="3 11 22 2 13 21 11 13 3 11"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  target: '<circle cx="12" cy="12" r="10"/><line x1="22" y1="12" x2="18" y2="12"/><line x1="6" y1="12" x2="2" y2="12"/><line x1="12" y1="6" x2="12" y2="2"/><line x1="12" y1="22" x2="12" y2="18"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  swap: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  store: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/><path d="M5 13v8h14v-8"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  rupee: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/>',
  sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
};
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24">${ICONS[n]}</svg>`;
const starIc = (cls = 'xs') => `<svg class="i fill ${cls}" viewBox="0 0 24 24">${ICONS.star}</svg>`;
const starsRow = n => `<span class="stars">${[1, 2, 3, 4, 5].map(i => `<svg class="i ${i <= n ? 'fill' : ''} xs" viewBox="0 0 24 24">${ICONS.star}</svg>`).join('')}</span>`;
const avatar = (name, cls = '') => `<span class="avatar ${cls}" style="--h:${hashHue(name)}">${esc(initials(name))}</span>`;

Object.assign(ICONS, {
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  play: '<polygon points="5 3 19 12 5 21 5 3"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  walk: '<circle cx="12" cy="4" r="2"/><path d="M10 22l2-7 3 3v6"/><path d="M9 11l3-3 3 2 2 3"/><path d="M12 8l-2 6"/>',
});
const barberAvatar = (b, cls = '') => b?.photo
  ? `<span class="avatar photo ${cls}" style="background-image:url('${esc(b.photo)}')" role="img" aria-label="${esc(b.name)}"></span>`
  : avatar(b?.name || '?', cls);

/* ---------------- API & data cache ---------------- */
const TOKEN_KEY = 'trimslot.token';
let token = localStorage.getItem(TOKEN_KEY);
const setToken = t => { token = t; if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); };
let cfg = { devOtp: false, demoPhone: null, vapidKey: null, customersOpen: true, inviteBooking: false, holdMinutes: 30 };

/* ---------- phone alerts (Web Push: work even when the app is closed) ---------- */
const PUSH_OK = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let swReg = null, pushOn = false;
async function initSW() {
  if (!('serviceWorker' in navigator)) return;
  try { swReg = await navigator.serviceWorker.register('sw.js'); } catch (e) { console.warn('Service worker not registered', e); }
}
function keyBytes(b64) { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); }
function sameKey(buf, b64) { if (!buf) return false; const a = new Uint8Array(buf), b = keyBytes(b64); return a.length === b.length && a.every((x, i) => x === b[i]); }
/** 'on' | 'off' | 'blocked' | 'ios-install' | 'unsupported' */
function alertsStatus() {
  if (IS_IOS && !STANDALONE && !PUSH_OK) return 'ios-install';
  if (!PUSH_OK || !swReg || !cfg.vapidKey) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return pushOn ? 'on' : 'off';
}
async function subscribePush() {
  let sub = await swReg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, cfg.vapidKey)) { await sub.unsubscribe(); sub = null; }   // server keys changed
  if (!sub) sub = await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.vapidKey) });
  await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
  pushOn = true;
}
/** Ask permission + subscribe. Returns true when alerts are on. */
async function enablePush() {
  if (alertsStatus() === 'ios-install') { openSheet(iosInstallSheet()); return false; }
  if (alertsStatus() === 'unsupported') { toast('This browser can’t show alerts – we’ll keep them under the bell icon'); return false; }
  const p = await Notification.requestPermission();
  if (p !== 'granted') { toast('Alerts stay in the app (bell icon)'); return false; }
  await subscribePush();
  return true;
}
/** After sign-in / on start: keep this device linked to the signed-in account if alerts were allowed before. */
async function syncPush() {
  pushOn = false;
  if (!token || !PUSH_OK || !swReg || !cfg.vapidKey || Notification.permission !== 'granted') return;
  try { await subscribePush(); } catch (e) { console.warn('Push sync failed', e); }
}
/** On sign-out: stop alerts for this account on this device. */
async function dropPush() {
  pushOn = false;
  if (!swReg) return;
  try {
    const sub = await swReg.pushManager.getSubscription();
    if (sub) { if (token) await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
  } catch (e) { /* ignore */ }
}
function alertsPrompt(label) {
  const s = alertsStatus();
  if (s === 'off') return `<button class="btn ghost block mt16" data-act="enableAlerts">${ic('bell', 'sm')} ${label}</button>`;
  if (s === 'ios-install') return `<button class="btn ghost block mt16" data-act="iosHelp">${ic('bell', 'sm')} ${label}</button>`;
  if (s === 'blocked') return '<p class="xs muted mt12" style="text-align:center">Alerts are blocked for Ykyoo in your browser settings.</p>';
  return '';
}
function legalMenuItems() {
  return `<a class="menu-item" href="/privacy" target="_blank" rel="noopener"><span class="mi">🔒</span><span class="grow">Privacy Policy</span>${ic('right', 'sm')}</a>
      <a class="menu-item" href="/terms" target="_blank" rel="noopener"><span class="mi">📄</span><span class="grow">Terms of Use</span>${ic('right', 'sm')}</a>`;
}
const deleteAccountLink = () => `<button class="link mt16" style="display:block;margin:16px auto 0;color:var(--danger)" data-act="deleteAccount">Delete my account</button>`;
function alertsMenuItem() {
  const st = alertsStatus();
  if (st === 'unsupported') return '';
  const act = st === 'on' ? 'testAlerts' : st === 'ios-install' ? 'iosHelp' : 'enableAlerts';
  const label = st === 'on' ? '<b class="ok-text">On</b> <span class="xs muted">· send a test</span>' : st === 'blocked' ? '<span class="xs muted">Blocked in browser</span>' : '<b>Off</b> <span class="xs muted">· turn on</span>';
  return `<button class="menu-item" data-act="${act}"><span class="mi">${ic('phone', 'sm')}</span><span class="grow">Phone alerts: ${label}</span>${ic('right', 'sm')}</button>`;
}
function iosInstallSheet() {
  return `<h2>Get alerts on iPhone</h2><p class="sub">iPhone only sends website alerts to apps on your Home Screen.</p>
    <ol class="steps-list">
      <li>Tap the <b>Share</b> button in Safari (square with an arrow).</li>
      <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
      <li>Open <b>Ykyoo</b> from your Home Screen and turn on alerts.</li>
    </ol>
    <button class="btn block mt16" data-act="closeSheet">Got it</button>`;
}
// busy = occupied times of all salons (no customer details); mine = my bookings as a customer;
// staffBookings/team = my salon's bookings and barbers (owner: all, barber: own bookings)
let db = { salons: [], barbers: [], services: [], ratings: [], busy: [], mine: [], staffBookings: [], team: [], notifications: [] };

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) { throw new Error('No internet connection. Please try again.'); }
  let data = {};
  try { data = await res.json(); } catch (e) { /* empty */ }
  if (res.status === 401 && token) { setToken(null); clearUser(); }
  if (!res.ok) { const err = new Error(data.error || 'Something went wrong. Please try again.'); err.status = res.status; throw err; }
  return data;
}
async function loadPublic() {
  const d = await api('/bootstrap');
  Object.assign(db, { salons: d.salons, barbers: d.barbers, services: d.services, ratings: d.ratings, busy: d.busy });
  my.salons.forEach(mergeSalonPayload);
}

/* ---- Customer app, Phase 1.5 (#/k): sign in with email first, add salons with their code ("My salons"),
   book there (a request the salon accepts). Customers see only the salons they added. ---- */
const my = { salons: [], loaded: false, pendingCode: null };
const inviteMode = () => /^#\/(k|s)(\/|$)/.test(location.hash);
const invHref = (sub = '') => '#/k' + (sub ? '/' + sub : '');
function mergeSalonPayload(d) {
  const sid = d.salon.id;
  const upsert = (list, items) => items.forEach(x => { const i = list.findIndex(y => y.id === x.id); if (i >= 0) list[i] = x; else list.push(x); });
  upsert(db.salons, [d.salon]); upsert(db.barbers, d.barbers); upsert(db.services, d.services);
  db.ratings = db.ratings.filter(r => r.salonId !== sid).concat(d.ratings);
  db.busy = db.busy.filter(b => b.salonId !== sid).concat(d.busy);
}
/* Guests can add salons by code and look around before signing in; the codes stay on this phone and move
   to the account at sign-in (sign-in is asked only when they send a booking request). */
const GUEST_KEY = 'ykyoo.guestSalons';
const guestCodes = () => { try { return JSON.parse(localStorage.getItem(GUEST_KEY)) || []; } catch (e) { return []; } };
const saveGuestCodes = l => { try { localStorage.setItem(GUEST_KEY, JSON.stringify(l)); } catch (e) { /* private mode */ } };
async function loadMySalons() {
  if (!cfg.inviteBooking) { my.salons = []; my.loaded = false; return; }
  if (!token || !ui.user) {          // guest: the salons whose codes were entered on this phone
    const got = await Promise.all(guestCodes().map(g => api('/invite/' + encodeURIComponent(g.code)).catch(() => null)));
    my.salons = got.filter(d => d && !d.notOpen && d.salon);
    my.salons.forEach(mergeSalonPayload); my.loaded = true; return;
  }
  const guests = guestCodes();
  if (guests.length) {               // just signed in: keep the salons they added as a guest
    for (const g of guests) await api('/my/salons', { method: 'POST', body: { code: g.code } }).catch(() => {});
    saveGuestCodes([]);
  }
  const r = await api('/my/salons');
  my.salons = r.salons; my.loaded = true; r.salons.forEach(mergeSalonPayload);
}
/** Add a salon by its code; returns the salon. */
async function addSalonCode(code) {
  let d;
  if (token && ui.user) d = await api('/my/salons', { method: 'POST', body: { code } });
  else {
    d = await api('/invite/' + encodeURIComponent(code));
    if (d.notOpen) throw new Error(`${d.salon.name} isn’t open for bookings on Ykyoo yet. Please try again in a few days.`);
    const l = guestCodes().filter(g => g.id !== d.salon.id); l.push({ code, id: d.salon.id }); saveGuestCodes(l);
  }
  mergeSalonPayload(d);
  if (!my.salons.some(x => x.salon.id === d.salon.id)) my.salons.push(d);
  return d.salon;
}
async function loadMine() {
  db.mine = token ? (await api('/my/bookings')).bookings : [];
  art.mine = token ? (await api('/my/artist-bookings').catch(() => ({ bookings: [] }))).bookings : [];
}
/* ---- Wedding artists (bride & groom stylists, mehendi): full-day bookings requested in advance ---- */
const art = { list: null, detail: {}, mine: [], me: null, pick: {}, filter: 'all', gender: 'all', kind: null, loading: false };
const ART_SERVICE = { bride: 'Bride stylist', groom: 'Groom stylist', mehendi: 'Mehendi artist' };
async function loadArtists() { if (art.loading) return; art.loading = true; try { art.list = (await api('/artists')).artists; } finally { art.loading = false; } }
async function loadArtistMe() { art.me = token && ui.user && ui.user.phone ? await api('/artist/me').catch(() => null) : null; }
async function loadStaff() {
  if (!token || !ui.role) { db.staffBookings = []; db.team = []; return; }
  const [b, t] = await Promise.all([api('/staff/bookings'), api('/staff/team')]);
  db.staffBookings = b.bookings; db.team = t.barbers; db.timing = t.timing || []; db.timeOff = t.timeOff || [];
  // a salon waiting for approval isn't in the public list – keep the owner's / barber's own copy in the cache
  const upsert = (list, items) => items.forEach(x => { const i = list.findIndex(y => y.id === x.id); if (i >= 0) list[i] = x; else list.push(x); });
  if (t.salon) upsert(db.salons, [t.salon]);
  if (t.services) upsert(db.services, t.services);
  upsert(db.barbers, t.barbers.map(({ phone, ...b }) => b));
}
const seenNotes = new Set();
async function loadNotifications(alert) {
  if (!token) { db.notifications = []; return; }
  db.notifications = (await api('/notifications')).notifications;
  const fresh = db.notifications.filter(n => !n.read && !seenNotes.has(n.id));
  db.notifications.forEach(n => seenNotes.add(n.id));
  if (alert && fresh.length) {
    const n = fresh[0];
    toast(`🔔 ${n.title}`);
    if (!pushOn && 'Notification' in window && Notification.permission === 'granted') {   // with push on, the service worker shows it
      try { new Notification(n.title, { body: n.body, tag: n.id }); } catch (e) { /* some mobiles need a service worker */ }
    }
  }
}
async function refreshAll(alert) { await loadPublic(); await Promise.all([loadMine(), loadStaff(), loadNotifications(alert), loadMySalons(), loadArtistMe()]); }
function setSession(r) {
  if (r.token) setToken(r.token);
  ui.user = r.user; ui.role = r.role || null; ui.roleSalonId = r.salonId || null; ui.barberId = r.barberId || null; ui.artistId = r.artistId || null; ui.isAdmin = !!r.isAdmin; saveUI();
}
function clearUser() { art.mine = []; art.me = null; ui.artistId = null; my.salons = []; ui.user = null; ui.role = null; ui.isAdmin = false; ui.roleSalonId = null; ui.barberId = null; saveUI(); db.mine = []; db.staffBookings = []; db.team = []; db.notifications = []; }

let ui = Object.assign({ mode: null, loc: null, user: null, role: null, roleSalonId: null, barberId: null, isAdmin: false, askedLoc: false }, (() => { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch (e) { return {}; } })());
const saveUI = () => localStorage.setItem(UI_KEY, JSON.stringify(ui));

/* ephemeral state */
const st = {
  search: '', filter: 'all',
  cart: {},                                   // salonId -> [serviceIds]
  book: { salonId: null, barberId: 'any', date: null, start: null },
  bkTab: 'upcoming',
  oDate: todayKey(), oView: 'day', oTab: 'barbers', oBarber: 'all', salesDays: 1,
  star: 0,
  pendingPhoto: undefined,                    // barber form: dataURL, null (remove) or undefined (unchanged)
};

/* ---------------- domain ---------------- */
const salonById = id => db.salons.find(s => s.id === id);
const barbersOf = (sid, all = false) => db.barbers.filter(b => b.salonId === sid && (all || b.active));
const svcById = id => db.services.find(s => s.id === id);
const barberById = id => db.barbers.find(b => b.id === id) || db.team.find(b => b.id === id);
const offersAll = (b, ids) => ids.every(id => b.serviceIds.includes(id));
const eligibleBarbers = (sid, ids) => barbersOf(sid).filter(b => offersAll(b, ids));
/** Services customers can book: at least one active barber does it. */
const servicesOf = sid => db.services.filter(s => s.salonId === sid && barbersOf(sid).some(b => b.serviceIds.includes(s.id)));
function ratingOf(filterFn) {
  const r = db.ratings.filter(filterFn); const n = r.length;
  return { avg: n ? r.reduce((a, b) => a + b.stars, 0) / n : 0, n };
}
const barberRating = id => ratingOf(r => r.barberId === id);
const salonRating = id => ratingOf(r => r.salonId === id);
const ratingHTML = (r, big) => r.n ? `<span class="rating">${starIc(big ? 'sm' : 'xs')} ${r.avg.toFixed(1)} <small>(${r.n})</small></span>` : `<span class="rating"><small>New</small></span>`;
function isOpenNow(s) {
  if (s.closedDays.includes(parseKey(todayKey()).getDay())) return false;
  const m = nowMin(); return m >= toMin(s.open) && m < toMin(s.close);
}
const distanceTo = s => ui.loc ? haversine(ui.loc, s) : null;
const minPrice = sid => { const p = servicesOf(sid).map(s => s.price); return p.length ? Math.min(...p) : 0; };
const typeLabel = t => ({ men: 'Men', women: 'Women', unisex: 'Unisex' }[t] || t);
const typeEmoji = t => ({ men: '💈', women: '💅', unisex: '✂️' }[t] || '💈');
const isPast = b => b.date < todayKey() || (b.date === todayKey() && b.start + b.duration <= nowMin());
const isRunning = b => b.status === 'confirmed' && !!b.startedAt;
const elapsedMin = b => Math.floor((Date.now() - b.startedAt) / 60000);

/** All slots for a salon/date for the given duration, barber ('any' = any free barber) and services. */
function getSlots(salon, date, duration, barberId, serviceIds = []) {
  if (salon.closedDays.includes(parseKey(date).getDay())) return { closed: true, slots: [] };
  const open = toMin(salon.open), close = toMin(salon.close);
  const barbers = eligibleBarbers(salon.id, serviceIds).filter(b => barberId === 'any' || b.id === barberId);
  const busy = db.busy.filter(b => b.salonId === salon.id && b.date === date);   // real busy windows from the server
  const gap = salon.gap || 0;
  const cutoff = date === todayKey() ? nowMin() + 10 : -1;
  const slots = [];
  const step = gap ? 15 : SLOT_STEP;   // with a break, start times every 15 min so the break doesn't cost a whole half hour
  for (let t = open; t + duration <= close; t += step) {
    if (t < cutoff) continue;
    const free = barbers.filter(br => !busy.some(b => b.barberId === br.id && t < b.end && b.start < t + duration + gap));
    slots.push({ t, free });
  }
  return { closed: false, slots };
}
function nextSlot(salon, duration = 30, barberId = 'any', serviceIds = []) {
  if (!salon.accepting || !barbersOf(salon.id).length) return null;
  for (let i = 0; i < BOOK_DAYS; i++) {
    const date = addDays(todayKey(), i);
    const s = getSlots(salon, date, duration, barberId, serviceIds).slots.find(x => x.free.length);
    if (s) return { date, t: s.t };
  }
  return null;
}
const cartOf = sid => (st.cart[sid] ||= []);
function cartTotals(sid) {
  const items = cartOf(sid).map(svcById).filter(Boolean);
  return { items, ids: items.map(v => v.id), total: items.reduce((a, s) => a + s.price, 0), duration: items.reduce((a, s) => a + s.duration, 0) };
}
const myBookings = () => db.mine;
/** Customer app (salon codes): requests still waiting, and confirmed visits not over yet, soonest first. */
const inviteUpcoming = () => db.mine.filter(b => (b.status === 'requested' && b.holdUntil > Date.now()) || (b.status === 'confirmed' && (!isPast(b) || isRunning(b))))
  .sort((a, b) => (a.date + pad(a.start)).localeCompare(b.date + pad(b.start)));
/** What a booking is now, for the customer: a request past its hold has expired, a confirmed visit in the past is completed. */
const inviteState = b => (b.status === 'requested' && !(b.holdUntil > Date.now()) ? 'expired' : b.status === 'confirmed' && isPast(b) && !isRunning(b) ? 'completed' : isRunning(b) ? 'running' : b.status);
const myUpcoming = () => db.mine.filter(b => b.status === 'confirmed' && (!isPast(b) || isRunning(b))).sort((a, b) => (a.date + pad(a.start)).localeCompare(b.date + pad(b.start)));
const staffSalon = () => ui.role ? salonById(ui.roleSalonId) : null;
const isOwner = () => ui.role === 'owner';
const isBarber = () => ui.role === 'barber';
const myBarber = () => isBarber() ? db.team.find(b => b.id === ui.barberId) || barberById(ui.barberId) : null;
const svcNames = b => b.services.map(v => esc(v.name)).join(', ');
const findBooking = id => db.mine.find(x => x.id === id) || db.staffBookings.find(x => x.id === id);
const unreadCount = () => db.notifications.filter(n => !n.read).length;

/* ---------------- UI primitives ---------------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
function openSheet(html) {
  $('#sheetRoot').innerHTML = `<div class="overlay" data-act="closeSheet"></div><div class="sheet" role="dialog"><div class="grab"></div>${html}</div>`;
  document.body.style.overflow = 'hidden';
}
function closeSheet() { $('#sheetRoot').innerHTML = ''; document.body.style.overflow = ''; }
const go = h => { if (location.hash === h) render(); else location.hash = h; };

function tabbar(mode, active) {
  if (mode === 'k') {           // customer app, Phase 1.5 (salon codes)
    const n = ui.user ? inviteUpcoming().length : 0;
    const t = [['home', 'home', 'Home', '#/k'], ['bookings', 'cal', 'Bookings', '#/k/bookings'], ['profile', 'user', 'Profile', '#/k/profile']];
    return `<nav class="tabbar">${t.map(([k, i, l, h]) => `<a class="tab ${k === active ? 'on' : ''}" href="${h}">${ic(i)}${l}${k === 'bookings' && n ? `<span class="badge">${n}</span>` : ''}</a>`).join('')}</nav>`;
  }
  const tabs = mode === 'customer'
    ? [['explore', 'home', 'Explore', '#/c/explore'], ['bookings', 'cal', 'Bookings', '#/c/bookings'], ['profile', 'user', 'Profile', '#/c/profile']]
    : isOwner()
      ? [['dashboard', 'grid', 'Bookings', '#/o/dashboard'], ['sales', 'chart', 'Sales', '#/o/sales'], ['manage', 'store', 'My Salon', '#/o/manage'], ['profile', 'user', 'Profile', '#/o/profile']]
      : [['dashboard', 'grid', 'My Queue', '#/o/dashboard'], ['sales', 'chart', 'My Sales', '#/o/sales'], ['profile', 'user', 'Profile', '#/o/profile']];
  const up = mode === 'customer' ? myUpcoming().length : 0;
  return `<nav class="tabbar">${tabs.map(([k, i, l, h]) => `<a class="tab ${k === active ? 'on' : ''}" href="${h}">${ic(i)}${l}${k === 'bookings' && up ? `<span class="badge">${up}</span>` : ''}</a>`).join('')}</nav>`;
}

/* ---- Ykyoo logo: copied from the final logo files (ykyoo-logo/final, 20 Dec 2026).
   White Y with a short leg on an indigo tile (#5A49F2 → #3D2BD6), a small orange dot (#FF8A1E) with a white tick,
   and the lowercase "ykyoo" name in Inter SemiBold (drawn as outlines so it looks the same on every phone).
   The app icons are drawn from the same shapes by scripts/make-icons.js: change both together. ---- */
const Y_SYMBOL = '<g transform="translate(0 4.5)"><path d="M29 17L50 43L71 17M50 43L50 52" fill="none" stroke="#FFFFFF" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/>'
  + '<circle cx="50" cy="69.25" r="10.5" fill="#FF8A1E"/><path d="M45.1 69.6L48.6 73.1L55.25 65.75" fill="none" stroke="#FFFFFF" stroke-width="2.94" stroke-linecap="round" stroke-linejoin="round"/></g>';
// "ykyoo" name: 392 × 131 units, top-left at (509.2, 103.1) in the master file
const Y_WORD = 'M515.2109375 232.275390625C517.603515625 233.232421875 522.046875 234.12109375 527.10546875 234.12109375C540.9140625 234.12109375 548.775390625 227.080078125 553.423828125 214.84375L586.236328125 128.57421875H567.4375L553.013671875 170.13671875C550.7578125 176.69921875 549.048828125 183.330078125 547.33984375 190.029296875C545.8359375 183.330078125 544.33203125 176.767578125 542.14453125 170.13671875L528.19921875 128.57421875H509.1953125L538.04296875 205.2734375L536.94921875 210.126953125C535.103515625 218.876953125 529.498046875 221.064453125 521.5 218.9453125L519.380859375 218.3984375ZM594.8359375 205.0H612.609375V179.296875L619.171875 172.255859375L642.755859375 205.0H664.083984375L632.70703125 161.591796875L662.306640625 128.57421875H641.45703125L613.908203125 159.404296875H612.609375V103.14453125H594.8359375ZM670.291015625 232.275390625C672.68359375 233.232421875 677.126953125 234.12109375 682.185546875 234.12109375C695.994140625 234.12109375 703.85546875 227.080078125 708.50390625 214.84375L741.31640625 128.57421875H722.517578125L708.09375 170.13671875C705.837890625 176.69921875 704.12890625 183.330078125 702.419921875 190.029296875C700.916015625 183.330078125 699.412109375 176.767578125 697.224609375 170.13671875L683.279296875 128.57421875H664.275390625L693.123046875 205.2734375L692.029296875 210.126953125C690.18359375 218.876953125 684.578125 221.064453125 676.580078125 218.9453125L674.4609375 218.3984375ZM783.0703125 206.572265625C805.35546875 206.572265625 819.642578125 190.712890625 819.642578125 167.197265625C819.642578125 143.408203125 805.35546875 127.6171875 783.0703125 127.6171875C760.78515625 127.6171875 746.56640625 143.408203125 746.56640625 167.197265625C746.56640625 190.712890625 760.78515625 206.572265625 783.0703125 206.572265625ZM783.0703125 192.1484375C770.697265625 192.1484375 764.681640625 181.07421875 764.681640625 167.12890625C764.681640625 153.046875 770.697265625 142.041015625 783.0703125 142.041015625C795.51171875 142.041015625 801.595703125 153.046875 801.595703125 167.12890625C801.595703125 181.07421875 795.51171875 192.1484375 783.0703125 192.1484375ZM864.814453125 206.572265625C887.099609375 206.572265625 901.38671875 190.712890625 901.38671875 167.197265625C901.38671875 143.408203125 887.099609375 127.6171875 864.814453125 127.6171875C842.529296875 127.6171875 828.310546875 143.408203125 828.310546875 167.197265625C828.310546875 190.712890625 842.529296875 206.572265625 864.814453125 206.572265625ZM864.814453125 192.1484375C852.44140625 192.1484375 846.42578125 181.07421875 846.42578125 167.12890625C846.42578125 153.046875 852.44140625 142.041015625 864.814453125 142.041015625C877.255859375 142.041015625 883.33984375 153.046875 883.33984375 167.12890625C883.33984375 181.07421875 877.255859375 192.1484375 864.814453125 192.1484375Z';
let logoN = 0;
/** The app-icon tile (100 × 100 units) with its own gradient id, so several logos can share a page. */
const yTile = () => { const n = ++logoN; return '<defs><linearGradient id="yg' + n + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5A49F2"/><stop offset="1" stop-color="#3D2BD6"/></linearGradient></defs>'
  + '<rect width="100" height="100" rx="23" fill="url(#yg' + n + ')"/>' + Y_SYMBOL; };
const yWord = fill => '<path transform="translate(-509.2 -103.1)" fill="' + fill + '" d="' + Y_WORD + '"/>';
/** Small logo: the tile beside the ykyoo name (headers). dark = on a dark background (white name).
    nameOnly = the name without the tile (ticket). */
const ykyooLogo = (h = 34, dark = false, nameOnly = false) => {
  const word = yWord(dark ? '#FFFFFF' : '#14142B');
  if (nameOnly) return '<svg class="logo" viewBox="0 0 393 132" height="' + h + '" role="img" aria-label="Ykyoo">' + word + '</svg>';
  return '<svg class="logo" viewBox="0 0 560 132" height="' + h + '" role="img" aria-label="Ykyoo"><g transform="scale(1.31)">' + yTile() + '</g><g transform="translate(167 0)">' + word + '</g></svg>';
};
/** App-icon style mark: the Y on its indigo tile. */
const ykyooMark = () => '<svg class="logo" viewBox="0 0 100 100" role="img" aria-label="Ykyoo">' + yTile() + '</svg>';
/** Welcome screen (on the dark background): tile above the white ykyoo name, tagline under it. */
/** Brand bar on top of every screen: the logo on the logo's own dark indigo, and which part of Ykyoo this is. */
function brandBar(side) {
  const home = side === 'admin' ? '#/admin' : side === 'o' ? '#/o/dashboard' : side === 'k' || side === 's' ? '#/k' : side === 'c' ? '#/c/explore' : '#/';
  const tag = side === 'admin' ? 'Team' : side === 'o' ? 'for Business' : '';
  return `<header class="brandbar"><a href="${home}" aria-label="Ykyoo home">${ykyooLogo(26, true)}</a>${tag ? `<span class="biz">${tag}</span>` : ''}</header>`;
}
const YKYOO_TAGLINE = 'Book salons, drivers, cars &amp; carriers';
const ykyooLockup = () => '<svg class="lockup" viewBox="0 0 393 350" role="img" aria-label="Ykyoo"><g transform="translate(106.5 0) scale(1.8)">' + yTile() + '</g>'
  + '<g transform="translate(0 216)">' + yWord('#FFFFFF') + '</g></svg><p class="lockup-tag">' + YKYOO_TAGLINE + '</p>';

/* =========================================================
   VIEWS – common
   ========================================================= */
/** "Book with your salon's code": the code the salon tells its customers (6 digits). */
function codeBoxHTML(msg = '', title = "Book with your salon's code") {
  return `<form class="code-box" data-form="salonCode">
    <h3>${esc(title)}</h3>
    <p>Ask your salon for their 6-digit Ykyoo code, then type it here.</p>
    ${msg ? `<p class="code-err">${esc(msg)}</p>` : ''}
    <div class="code-row"><input class="input code-input" name="code" maxlength="9" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="e.g. 482913" required/>
    <button class="btn" type="submit">Go ${ic('right', 'sm')}</button></div>
  </form>`;
}
function viewLanding() {
  return `<div class="landing">
    ${ykyooLockup()}
    <div class="hero">
      <h1>Your chair is <span>ready</span> when you are.</h1>
      <p>${cfg.customersOpen ? 'Find the nearest salon, pick your favourite barber and lock a slot in 3 taps.' : 'Add your salon with its Ykyoo code, pick your favourite barber and book a time.'} No more waiting in queues.</p>
      <div class="hero-art"><span>💈</span><span>✂️</span><span>💇‍♂️</span><span>💅</span><span>🧔</span></div>
    </div>
    ${cfg.customersOpen ? `<button class="role-card primary" data-act="setMode" data-mode="customer">
      <span class="ic">💇</span><span class="grow"><h3>Book an appointment</h3><p>Find salons near you, choose services & book a slot</p></span>${ic('right')}
    </button>` : cfg.inviteBooking ? '' : `<div class="role-card soon"><span class="ic">💇</span><span class="grow"><h3>Booking opens soon</h3><p>Salons in Kondotty are joining Ykyoo now. Customer booking starts shortly.</p></span></div>`}
    ${cfg.inviteBooking && !cfg.customersOpen ? `<button class="role-card primary" data-act="setMode" data-mode="k">
      <span class="ic">💇</span><span class="grow"><h3>Book at my salon</h3><p>Sign in with your email, add your salon with its code and book a time</p></span>${ic('right')}
    </button>` : ''}
    <button class="role-card" data-act="setMode" data-mode="owner">
      <span class="ic alt">💈</span><span class="grow"><h3>I own or work at a salon</h3><p>Owners manage the salon · barbers see their queue & sales</p></span>${ic('right')}
    </button>
    <p class="fine">🇮🇳 Made for India · Pay at the salon · Free cancellation</p>
  </div>`;
}

/* =========================================================
   VIEWS – customer
   ========================================================= */
function viewExplore() {
  const name = ui.user?.name?.split(' ')[0];
  const up = myUpcoming()[0];
  const unread = unreadCount();
  return `<div class="screen">
    <div class="topbar home-top">
      <a class="home-logo" href="#/c/explore" aria-label="Ykyoo home">${ykyooLogo(28)}</a>
      <div class="row">
        ${ui.user ? `<button class="icon-btn bell" data-act="openNotes" aria-label="Notifications">${ic('bell')}${unread ? `<span class="dot-badge">${unread}</span>` : ''}</button>` : ''}
        <a href="#/c/profile">${avatar(ui.user?.name || 'Guest', 'sm')}</a>
      </div>
    </div>
    <button class="loc-pill home-loc" data-act="openLocation">
      <span class="pin">${ic('pin')}</span>
      <span class="grow" style="min-width:0"><small>${name ? `Hi ${esc(name)} 👋` : 'Your location'}</small><b class="ellipsis">${esc(ui.loc?.label || 'Choose location')} ${ic('down', 'sm')}</b></span>
    </button>
    <h1 class="greet">Look sharp.<br/>Book your <span>perfect cut</span></h1>
    <label class="search">${ic('search')}<input data-input="search" type="search" placeholder="Search salon, area or service" value="${esc(st.search)}" /></label>
    <div class="chips scroll-x">
      ${[['all', 'All'], ['near', '📍 Within 5 km'], ['open', '🟢 Open now'], ['men', 'Men'], ['women', 'Women'], ['unisex', 'Unisex'], ['top', '⭐ Top rated']].map(([k, l]) => `<button class="chip ${st.filter === k ? 'on' : ''}" data-act="filter" data-f="${k}">${l}</button>`).join('')}
    </div>
    ${up ? upcomingCard(up) : ''}
    ${!ui.loc || ui.loc.approx ? `<div class="banner">${ic('target')}<span class="grow">Turn on location to see salons nearest to you</span><button class="btn sm" data-act="locate">Use</button></div>` : ''}
    <div id="salonList">${salonListHTML()}</div>
  </div>${tabbar('customer', 'explore')}`;
}
function delayLine(b) {
  if (isRunning(b)) return `<div class="live-note ok">✂️ Your service is in progress</div>`;
  if (b.status === 'confirmed' && b.date === todayKey() && b.delayMin >= 5) return `<div class="live-note">⏱ Running about ${Math.ceil(b.delayMin / 5) * 5} min late · expected ~${timeLabel(b.start + b.delayMin)}</div>`;
  return '';
}
function upcomingCard(b) {
  const late = b.date === todayKey() && b.delayMin >= 5 && !isRunning(b);
  return `<div class="up-card" data-act="go" data-href="#/c/bookings">
    <div class="when"><small>${esc(dateLabel(b.date).split(',')[0])}</small><b>${shortTime(b.start).replace(/ (AM|PM)/, '')}</b><small>${b.start >= 720 ? 'PM' : 'AM'}</small></div>
    <div class="grow" style="min-width:0"><small class="k">${isRunning(b) ? 'In progress now' : late ? `⏱ ~${Math.ceil(b.delayMin / 5) * 5} min delay` : 'Upcoming appointment'}</small><h3 class="ellipsis" style="font-size:16px;margin-top:2px">${esc(b.salonName)}</h3><p style="font-size:13px;opacity:.85;margin-top:2px">with ${esc(b.barberName)} · ${durLabel(b.duration)}</p></div>
    ${ic('right')}
  </div>`;
}
function filteredSalons() {
  const q = st.search.trim().toLowerCase();
  let list = db.salons.filter(s => s.accepting !== false && barbersOf(s.id).length && servicesOf(s.id).length);
  if (q) list = list.filter(s => [s.name, s.area, s.city, s.address, ...servicesOf(s.id).map(v => v.name)].join(' ').toLowerCase().includes(q));
  const f = st.filter;
  if (f === 'open') list = list.filter(isOpenNow);
  if (f === 'men') list = list.filter(s => s.type === 'men' || s.type === 'unisex');
  if (f === 'women') list = list.filter(s => s.type === 'women' || s.type === 'unisex');
  if (f === 'unisex') list = list.filter(s => s.type === 'unisex');
  if (f === 'near' && ui.loc) list = list.filter(s => distanceTo(s) <= 5);
  const withD = list.map(s => ({ s, d: distanceTo(s), r: salonRating(s.id) }));
  if (f === 'top') withD.sort((a, b) => b.r.avg - a.r.avg || (a.d ?? 0) - (b.d ?? 0));
  else withD.sort((a, b) => (a.d ?? 0) - (b.d ?? 0) || b.r.avg - a.r.avg);
  return withD;
}
function salonListHTML() {
  const list = filteredSalons();
  const head = `<div class="section-head"><h2>${ui.loc ? 'Salons near you' : 'Popular salons'}</h2><span>${list.length} found</span></div>`;
  if (!list.length) return head + `<div class="empty"><div class="e">🔍</div><h3>No salons found</h3><p>Try a different search, filter or location.</p></div>`;
  const far = list[0].d != null && list[0].d > 50 && !st.search;
  return head + (far ? `<div class="banner" style="margin:0 0 14px">${ic('pin')}<span>No salons on Ykyoo within 50 km yet. Showing the nearest ones.</span></div>` : '') + list.map(({ s, d, r }) => salonCard(s, d, r)).join('');
}
const coverImg = s => s.photo ? `;--img:url('${s.photo}')` : '';
function salonCard(s, d, r) {
  const open = isOpenNow(s); const ns = nextSlot(s);
  const team = barbersOf(s.id);
  return `<article class="salon-card" data-act="go" data-href="#/c/salon/${s.id}">
    <div class="cover${s.photo ? ' has-photo' : ''}" style="--h:${s.hue}${coverImg(s)}">
      <span class="tag l ${open ? '' : 'closed'}"><span class="dot"></span>${open ? `Open · till ${shortTime(toMin(s.close))}` : 'Closed now'}</span>
      ${d != null ? `<span class="tag r">${ic('nav', 'xs')} ${kmLabel(d)}</span>` : ''}
      <span class="cover-mono">${esc(initials(s.name))}</span><span class="cover-emoji">${typeEmoji(s.type)}</span>
      <span class="team-stack">${team.slice(0, 4).map(b => barberAvatar(b, 'xs')).join('')}</span>
    </div>
    <div class="sc-body">
      <div class="row between"><h3 class="ellipsis">${esc(s.name)}</h3>${ratingHTML(r)}</div>
      <p class="muted small mt8 ellipsis">${esc(s.area)}, ${esc(s.city)} · ${typeLabel(s.type)} · from ${inr(minPrice(s.id))}</p>
      <div class="row between mt12">
        ${ns ? `<span class="next-slot">${ic('zap', 'xs')} Next: ${dateLabel(ns.date).split(',')[0]} ${timeLabel(ns.t)}</span>` : `<span class="next-slot none">No slots this week</span>`}
        <button class="btn sm" data-act="quickBook" data-id="${s.id}">Book</button>
      </div>
    </div>
  </article>`;
}

const bookHref = id => (inviteMode() ? '#/k/book/' + id : '#/c/book/' + id);
function viewSalon(id) {
  const s = salonById(id); if (!s) return viewNotFound();
  const r = salonRating(s.id); const d = inviteMode() ? null : distanceTo(s); const open = isOpenNow(s);
  const barbers = barbersOf(s.id); const svcs = servicesOf(s.id);
  const cats = [...new Set(svcs.map(v => v.category))];
  const reviews = db.ratings.filter(x => x.salonId === s.id && x.comment).slice(0, 5);
  const cart = cartTotals(s.id);
  return `<div class="screen flush no-tab">
    <div class="cover detail-cover${s.photo ? ' has-photo' : ''}" style="--h:${s.hue};margin:0 -18px${coverImg(s)}">
      <div class="topctl">${inviteMode() ? `<button class="icon-btn glass wide" data-act="go" data-href="#/k">${ic('back', 'sm')} Home</button><span></span>` : `<button class="icon-btn glass" data-act="back">${ic('back')}</button><button class="icon-btn glass" data-act="share" data-id="${s.id}">${ic('share')}</button>`}</div>
      <span class="cover-mono" style="bottom:56px;left:24px;font-size:64px">${esc(initials(s.name))}</span><span class="cover-emoji">${typeEmoji(s.type)}</span>
    </div>
    <div class="detail-card" style="margin:-46px 0 0">
      <div class="row between" style="align-items:flex-start"><h1>${esc(s.name)}</h1>${ratingHTML(r, true)}</div>
      <p class="muted small mt8">${typeLabel(s.type)} salon${d != null ? ` · ${kmLabel(d)} away` : ''}</p>
      <div class="meta">
        <div>${ic('pin', 'sm')}<span>${esc(s.address)}, ${esc(s.city)}</span></div>
        <div>${ic('clock', 'sm')}<span><b style="color:${open ? 'var(--ok)' : 'var(--danger)'}">${open ? 'Open now' : 'Closed'}</b> · ${timeLabel(toMin(s.open))} – ${timeLabel(toMin(s.close))}${s.closedDays.length ? ` · Closed ${s.closedDays.map(x => DAYS[x]).join(', ')}` : ''}</span></div>
      </div>
      ${s.about ? `<p class="small mt12" style="color:var(--ink-2);line-height:1.5">${esc(s.about)}</p>` : ''}
      <div class="quick-actions">
        <a class="qa" href="tel:+91${esc(s.phone)}">${ic('phone')}Call</a>
        <a class="qa" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}">${ic('nav')}Directions</a>
        <button class="qa" data-act="go" data-href="${bookHref(s.id)}">${ic('cal')}Book slot</button>
      </div>
    </div>

    <div class="section-head"><h2>Our stylists</h2><span>${barbers.length} available</span></div>
    <div class="scroll-x" style="padding-bottom:10px">
      ${barbers.map(b => { const br = barberRating(b.id); return `<button class="barber-card" data-act="barberSheet" data-id="${b.id}">${barberAvatar(b)}<h4 class="ellipsis">${esc(b.name)}</h4><p class="ellipsis">${esc(b.specialty || 'Stylist')}</p><div>${ratingHTML(br)}</div></button>`; }).join('') || '<p class="muted small">No stylists listed yet.</p>'}
    </div>
    ${inviteMode() ? salonArtistsHTML(s.id) : ''}

    <div class="section-head" style="margin-bottom:0"><h2>Services</h2><span>Tap to add</span></div>
    ${cats.map(c => `<div class="svc-group"><h3>${esc(c)}</h3>${svcs.filter(v => v.category === c).map(v => svcRow(v, cartOf(s.id).includes(v.id))).join('')}</div>`).join('')}

    ${reviews.length ? `<div class="section-head"><h2>Reviews</h2><span>${r.n} ratings</span></div>${reviews.map(reviewHTML).join('')}` : ''}
  </div>
  <div class="cta-bar">
    ${cart.items.length
      ? `<div class="sum grow"><b>${inr(cart.total)}</b><small>${cart.items.length} service${cart.items.length > 1 ? 's' : ''} · ${durLabel(cart.duration)}</small></div><button class="btn" data-act="go" data-href="${bookHref(s.id)}">Choose time ${ic('right', 'sm')}</button>`
      : `<button class="btn block" data-act="go" data-href="${bookHref(s.id)}">${ic('cal', 'sm')} Book appointment</button>`}
  </div>`;
}
function svcRow(v, on) {
  const by = barbersOf(v.salonId).filter(b => b.serviceIds.includes(v.id));
  return `<div class="svc ${on ? 'on' : ''}" data-act="toggleSvc" data-id="${v.id}">
    <div class="grow"><h4>${esc(v.name)}</h4><p>${ic('clock', 'xs')} ${durLabel(v.duration)}${by.length && by.length < barbersOf(v.salonId).length ? ` · by ${by.map(b => esc(b.name.split(' ')[0])).join(', ')}` : ''}</p></div>
    <span class="price">${inr(v.price)}</span>
    <span class="add-btn">${ic(on ? 'check' : 'plus', 'sm')}</span>
  </div>`;
}
function reviewHTML(x) {
  const b = barberById(x.barberId);
  return `<div class="review"><div class="row">${avatar(x.customerName, 'xs')}<div class="grow"><b style="font-size:14px">${esc(x.customerName)}</b><div class="xs muted">${b ? 'for ' + esc(b.name) + ' · ' : ''}${new Date(x.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div></div>${starsRow(x.stars)}</div>${x.comment ? `<p>${esc(x.comment)}</p>` : ''}</div>`;
}

function viewBook(id) {
  const s = salonById(id); if (!s) return viewNotFound();
  if (st.book.salonId !== id) st.book = { salonId: id, barberId: 'any', date: null, start: null };
  const b = st.book;
  const svcs = servicesOf(s.id); const cart = cartTotals(s.id); const barbers = barbersOf(s.id);
  if (b.barberId !== 'any' && !barbers.some(x => x.id === b.barberId && offersAll(x, cart.ids))) b.barberId = 'any';
  const anyEligible = eligibleBarbers(s.id, cart.ids).length > 0;
  if (!b.date) { const ns = nextSlot(s, cart.duration || 30, b.barberId, cart.ids); b.date = ns ? ns.date : todayKey(); }
  const slotsRes = cart.duration && anyEligible ? getSlots(s, b.date, cart.duration, b.barberId, cart.ids) : null;
  if (b.start != null && !(slotsRes && slotsRes.slots.some(x => x.t === b.start && x.free.length))) b.start = null;
  const ready = cart.items.length && b.start != null;
  const dates = Array.from({ length: BOOK_DAYS }, (_, i) => addDays(todayKey(), i));

  let slotsHTML;
  if (!cart.items.length) slotsHTML = `<div class="empty-slots"><div class="e">👆</div>Pick at least one service to see open times</div>`;
  else if (!anyEligible) slotsHTML = `<div class="empty-slots"><div class="e">🙅</div>No single stylist offers all of these services together.<br/>Please remove one and book it separately.</div>`;
  else if (slotsRes.closed) slotsHTML = `<div class="empty-slots"><div class="e">😴</div>Salon is closed on this day</div>`;
  else if (!slotsRes.slots.some(x => x.free.length)) slotsHTML = `<div class="empty-slots"><div class="e">⏳</div>No free slots on ${dateLabel(b.date)}.<br/><button class="link mt8" data-act="nextFree">Jump to next available →</button></div>`;
  else {
    const groups = [['Morning', 'sun', 0, 720], ['Afternoon', 'sun', 720, 1020], ['Evening', 'moon', 1020, 1440]];
    slotsHTML = groups.map(([l, i, a, z]) => {
      const g = slotsRes.slots.filter(x => x.t >= a && x.t < z); if (!g.length) return '';
      return `<div class="slot-group"><h4>${ic(i, 'xs')} ${l}</h4><div class="slots">${g.map(x => `<button class="slot ${b.start === x.t ? 'on' : ''}" ${x.free.length ? '' : 'disabled'} data-act="pickSlot" data-t="${x.t}">${shortTime(x.t)}</button>`).join('')}</div></div>`;
    }).join('');
  }

  return `<div class="screen no-tab">
    <div class="pagebar"><button class="icon-btn" data-act="back">${ic('back')}</button><div class="grow" style="min-width:0"><h1 class="ellipsis">Book a slot</h1><p class="muted small ellipsis">${esc(s.name)} · ${esc(s.area)}</p></div></div>

    <div class="step">
      <div class="step-h"><span class="n ${cart.items.length ? 'done' : ''}">${cart.items.length ? ic('check', 'xs') : 1}</span><h3>Services</h3>${cart.items.length ? `<span class="small muted bold">${durLabel(cart.duration)}</span>` : ''}</div>
      <div class="scroll-x">${svcs.map(v => `<button class="pill-svc ${cartOf(s.id).includes(v.id) ? 'on' : ''}" data-act="toggleSvc" data-id="${v.id}"><b>${esc(v.name)}</b><small>${inr(v.price)} · ${durLabel(v.duration)}</small></button>`).join('')}</div>
    </div>

    <div class="step">
      <div class="step-h"><span class="n done">${ic('check', 'xs')}</span><h3>Stylist</h3>${cart.items.length ? `<span class="small muted bold">${eligibleBarbers(s.id, cart.ids).length} can do this</span>` : ''}</div>
      <div class="scroll-x">
        <button class="b-opt ${b.barberId === 'any' ? 'on' : ''}" data-act="pickBarber" data-id="any"><span class="avatar sm any">⚡</span><b>Any stylist</b><small>Fastest slot</small></button>
        ${barbers.map(x => { const r = barberRating(x.id); const ok = offersAll(x, cart.ids); return `<button class="b-opt ${b.barberId === x.id ? 'on' : ''} ${ok ? '' : 'na'}" data-act="pickBarber" data-id="${x.id}" ${ok ? '' : 'disabled'}>${barberAvatar(x, 'sm')}<b class="ellipsis">${esc(x.name.split(' ')[0])}</b><small>${ok ? (r.n ? `${starIc('xs')} ${r.avg.toFixed(1)}` : 'New') : 'Not for this'}</small></button>`; }).join('')}
      </div>
    </div>

    <div class="step">
      <div class="step-h"><span class="n done">${ic('check', 'xs')}</span><h3>Date</h3><span class="small muted bold">${MONTHS[parseKey(b.date).getMonth()]} ${parseKey(b.date).getFullYear()}</span></div>
      <div class="scroll-x">${dates.map(k => { const d = parseKey(k); const closed = s.closedDays.includes(d.getDay()); return `<button class="date-chip ${b.date === k ? 'on' : ''} ${closed ? 'off' : ''}" data-act="pickDate" data-d="${k}"><small>${k === todayKey() ? 'Today' : DAYS[d.getDay()]}</small><b>${d.getDate()}</b></button>`; }).join('')}</div>
    </div>

    <div class="step">
      <div class="step-h"><span class="n ${b.start != null ? 'done' : ''}">${b.start != null ? ic('check', 'xs') : 4}</span><h3>Time</h3><span class="small muted bold">${dateLabel(b.date)}</span></div>
      ${slotsHTML}
    </div>
  </div>
  <div class="cta-bar">
    <div class="sum grow"><b>${inr(cart.total)}</b><small>${ready ? `${dateLabel(b.date).split(',')[0]}, ${timeLabel(b.start)}` : cart.items.length ? 'Select a time' : 'Select services'}</small></div>
    <button class="btn" ${ready ? '' : 'disabled'} data-act="openConfirm">Continue ${ic('right', 'sm')}</button>
  </div>`;
}

/* ---------------- OTP sign-in (shared by booking, profile & business login) ---------------- */
const auth = { mode: null, step: 'phone', phone: '', name: '', devCode: null, cta: 'Get OTP', askName: true, after: null };
function startAuth(opts) {
  Object.assign(auth, { mode: null, step: 'phone', devCode: null, phone: auth.phone || '', name: ui.user?.name || auth.name || '', cta: 'Get OTP', askName: true, after: null }, opts);
}
function authHTML() {
  if (auth.step === 'phone') return `<form data-form="otpRequest">
    ${auth.askName ? `<div class="field"><label>Your name</label><input class="input" name="name" required maxlength="40" placeholder="e.g. Rahul Sharma" value="${esc(auth.name)}" autocomplete="name" /></div>` : ''}
    <div class="field"><label>Mobile number</label><div class="phone-wrap"><span>+91</span><input name="phone" required inputmode="numeric" maxlength="10" placeholder="10-digit mobile" value="${esc(auth.phone)}" autocomplete="tel-national" /></div><div class="hint">We'll send a one-time code (OTP) to verify your number.</div></div>
    <button class="btn block mt8" type="submit">${auth.cta}</button>
    <p class="hint center mt12">By continuing you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>
  </form>`;
  return `<form data-form="otpVerify">
    <p class="small" style="color:var(--ink-2);margin-bottom:10px">Enter the 6-digit code sent to <b>+91 ${esc(auth.phone)}</b> · <button type="button" class="link" data-act="authEdit">Change</button></p>
    <input class="input otp-input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" />
    ${auth.devCode ? `<div class="banner" style="margin:12px 0 0">🧪 Test mode – your OTP is <b style="letter-spacing:2px">${auth.devCode}</b></div>` : ''}
    <button class="btn block mt16" type="submit">Verify & continue</button>
    <button type="button" class="link mt12" style="display:block;margin:12px auto 0" data-act="authResend">Resend OTP</button>
  </form>`;
}
function rerenderAuth() {
  const box = $('#authBox'); if (!box) return;
  box.innerHTML = authHTML();
  box.querySelector('[name=code]')?.focus();
}
async function logout() {
  await dropPush();
  try { if (token) await api('/auth/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
  setToken(null); clearUser(); auth.mode = null; seenNotes.clear();
}

function confirmSheet() {
  const s = salonById(st.book.salonId); const cart = cartTotals(s.id);
  const br = st.book.barberId === 'any' ? null : barberById(st.book.barberId);
  const req = inviteMode();
  const summary = `<h2>${req ? 'Send booking request' : 'Confirm booking'}</h2><p class="sub">${req ? `${esc(s.name)} answers within ${Math.round(cfg.holdMinutes)} minutes (if they're closed now, soon after they open). We hold the time for you until then. Pay at the salon.` : 'Pay at the salon after your service. Free cancellation.'}</p>
  <div class="summary">
    <div class="ln"><span>Salon</span><b>${esc(s.name)}</b></div>
    <div class="ln"><span>When</span><b>${dateLabel(st.book.date)}, ${timeLabel(st.book.start)}</b></div>
    <div class="ln"><span>Stylist</span><b>${br ? esc(br.name) : 'Any available'}</b></div>
    ${cart.items.map(v => `<div class="ln"><span>${esc(v.name)}</span><b>${inr(v.price)}</b></div>`).join('')}
    <div class="ln tot"><span style="color:var(--ink)"><b>Total</b> · ${durLabel(cart.duration)}</span><b>${inr(cart.total)}</b></div>
  </div>`;
  if (ui.user && token) return summary + `<form data-form="confirm">
    <div class="field"><label>Name for the booking</label><input class="input" name="name" required maxlength="40" value="${esc(ui.user.name || '')}" placeholder="Your name" autocomplete="name" /></div>
    <p class="hint" style="margin:-6px 0 14px">Booking as ${ui.user.phone ? '+91 ' + esc(ui.user.phone) : esc(ui.user.email || '')} · <button type="button" class="link" style="font-size:12px" data-act="switchAccount">Not you?</button></p>
    <button class="btn block" type="submit">${ic('check', 'sm')} ${req ? 'Send request' : 'Confirm'} · ${inr(cart.total)}</button>
  </form>`;
  if (req) { startEmailAuth({ cta: 'Verify & send request', after: () => createBooking(ui.user?.name || eauth.name) }); return summary + `<div id="eauthBox">${eauthHTML()}</div>`; }
  startAuth({ cta: `Get OTP & book · ${inr(cart.total)}`, after: () => createBooking(auth.name) });
  return summary + `<div id="authBox">${authHTML()}</div>`;
}

async function createBooking(name) {
  const s = salonById(st.book.salonId); const cart = cartTotals(s.id);
  try {
    const req = inviteMode();
    const { booking } = await api('/bookings', { method: 'POST', body: { salonId: s.id, barberId: st.book.barberId, serviceIds: cart.ids, date: st.book.date, start: st.book.start, name, ...(req ? { request: true } : {}) } });
    db.mine.unshift(booking);
    st.cart[s.id] = []; st.book = { salonId: null, barberId: 'any', date: null, start: null };
    closeSheet(); go(req ? invHref('req/' + booking.id) : '#/c/success/' + booking.id);
    (req ? loadMySalons() : loadPublic()).catch(() => {});
  } catch (err) {
    if (err.status === 409 && !/request|that day|upcoming/.test(err.message)) { closeSheet(); st.book.start = null; await (inviteMode() ? loadMySalons() : loadPublic()).catch(() => {}); render(); }
    throw err;
  }
}

/* ---------------- email sign-in (invite booking: no SMS) ---------------- */
const CONTACT_KEY = 'kyoo.contact';
const eauth = { step: 'email', email: '', name: '', phone: '', devCode: null, after: null, cta: '' };
function startEmailAuth(opts) {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(CONTACT_KEY)) || {}; } catch (e) { /* none */ }
  Object.assign(eauth, { step: 'email', devCode: null, after: null, cta: 'Verify & sign in', email: eauth.email || saved.email || '', name: eauth.name || saved.name || '', phone: eauth.phone || saved.phone || '' }, opts);
}
function eauthHTML() {
  if (eauth.step === 'email') return `<form data-form="emailStart">
    <div class="field"><label>Your email</label><input class="input" name="email" type="email" required maxlength="120" placeholder="you@example.com" value="${esc(eauth.email)}" autocomplete="email" inputmode="email"/>
      <div class="hint">We'll email you a 6-digit code to sign in. New here? Your account is made automatically. No password, no SMS.</div></div>
    <button class="btn block mt8" type="submit">Email me a code</button>
    <p class="hint center mt12">By continuing you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>
  </form>`;
  return `<form data-form="emailVerify">
    <p class="small" style="color:var(--ink-2);margin-bottom:10px">Enter the code we emailed to <b>${esc(eauth.email)}</b> · <button type="button" class="link" data-act="eauthEdit">Change</button></p>
    <input class="input otp-input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" />
    ${eauth.devCode ? `<div class="banner" style="margin:12px 0 0">🧪 Test mode – your code is <b style="letter-spacing:2px">${eauth.devCode}</b></div>` : ''}
    <div class="field mt16"><label>Your name</label><input class="input" name="name" required maxlength="40" placeholder="e.g. Rahul Sharma" value="${esc(eauth.name)}" autocomplete="name"/></div>
    <div class="field"><label>Mobile number</label><div class="phone-wrap"><span>+91</span><input name="phone" required inputmode="numeric" maxlength="10" placeholder="10-digit mobile" value="${esc(eauth.phone)}" autocomplete="tel-national"/></div>
      <div class="hint">Only so your salon can call or WhatsApp you about your bookings. We don't send SMS.</div></div>
    <button class="btn block mt8" type="submit">${esc(eauth.cta || 'Verify & sign in')}</button>
    <button type="button" class="link" style="display:block;margin:12px auto 0" data-act="eauthResend">Send a new code</button>
  </form>`;
}
const rerenderEauth = () => { const b = $('#eauthBox'); if (b) { b.innerHTML = eauthHTML(); b.querySelector('[name=code]')?.focus(); } };

/** Customer app sign-in: email first; stays signed in on this phone. */
function viewCustomerSignIn() {
  if (eauth.after || !document.querySelector('#eauthBox')) startEmailAuth({});
  return `<div class="screen no-tab"><div class="pagebar"><button class="icon-btn" data-act="setMode" data-mode="">${ic('back')}</button></div>
    <div class="k-hero"><div class="k-mark">${ykyooMark()}</div><h1>Book at your salon</h1><p>Sign in with your email. You stay signed in on this phone.</p></div>
    ${my.pendingCode ? `<div class="banner">Salon code <b>${esc(my.pendingCode)}</b> – sign in and we'll add the salon for you.</div>` : ''}
    <div class="card" id="eauthBox">${eauthHTML()}</div></div>`;
}
/** Customer home (what ykyoo.in opens on): hero, services, "Book at my salon" by code, coming up, your salons.
    No sign-in needed to look around; sign-in is asked when a booking request is sent. */
const TILE_ICONS = {
  cut: '<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8.2 15.8 18 4M15.8 15.8 6 4"/>',
  beard: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M6 10c2 1.5 4 2 6 2s4-.5 6-2"/><path d="M9 17c1 1.5 2 2.5 3 4 1-1.5 2-2.5 3-4"/>',
  ring: '<circle cx="12" cy="15" r="6"/><path d="M9 4h6l-1.5 3h-3z"/><path d="M10.5 7l-.8 2.2M13.5 7l.8 2.2"/>',
  mehendi: '<path d="M8 21v-6l-2-3V6.5a1.5 1.5 0 0 1 3 0V11M9 11V4.5a1.5 1.5 0 0 1 3 0V11M12 11V5.5a1.5 1.5 0 0 1 3 0V12M15 12V8a1.5 1.5 0 0 1 3 0v6c0 3-2 5-4 7"/><circle cx="12.5" cy="15.5" r="1.3"/>',
  colour: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/><path d="M9.5 15a2.5 2.5 0 0 0 2.5 2.5"/>',
  facial: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="2.5"/>',
  car: '<path d="M3 16v-3l2.2-5.2A2 2 0 0 1 7 6.6h10a2 2 0 0 1 1.8 1.2L21 13v3"/><path d="M3 16h18v2H3z"/><circle cx="7.5" cy="13" r="1.2"/><circle cx="16.5" cy="13" r="1.2"/>',
  men: '<circle cx="12" cy="7.5" r="3.5"/><path d="M8.6 6.2c1-1.9 5.8-1.9 6.8 0"/><path d="M5 21v-1.5A5.5 5.5 0 0 1 10.5 14h3a5.5 5.5 0 0 1 5.5 5.5V21"/>',
  women: '<circle cx="12" cy="7.5" r="3.5"/><path d="M8.5 8c0 4-1.5 5.5-2.5 6.5M15.5 8c0 4 1.5 5.5 2.5 6.5"/><path d="M5 21v-1A6 6 0 0 1 11 14h2a6 6 0 0 1 6 6v1"/>',
  groom: '<path d="M4 7.5l6.5 3.5L4 14.5z"/><path d="M20 7.5L13.5 11l6.5 3.5z"/><rect x="10.5" y="9.5" width="3" height="3" rx="1"/><path d="M12 15v5"/>',
  book: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/><path d="M8 14h2M14 14h2M8 17h2"/>',
};
const tileIc = n => `<svg class="ti" viewBox="0 0 24 24" aria-hidden="true">${TILE_ICONS[n]}</svg>`;
const HOME_TILES = [['men', "Men's", 'openCode'], ['women', "Women's", 'openCode'], ['ring', 'Bride', 'go:#/k/wedding/bride'], ['groom', 'Grooming', 'go:#/k/wedding/groom']];
/** A salon chair on a soft indigo shape, with the logo's orange tick (drawn, so it loads instantly). */
const CHAIR_ART = `<svg class="kh-chair" viewBox="0 0 200 210" aria-hidden="true">
  <path d="M38 22C88-4 176 8 194 64s-6 122-58 138S14 196 8 132 -10 48 38 22z" fill="#EEECFE"/>
  <path d="M52 40C92 20 162 30 176 74s-4 98-46 110S30 176 26 126 14 60 52 40z" fill="#DCD7FD"/>
  <rect x="86" y="30" width="46" height="22" rx="10" fill="#14142B"/><rect x="104" y="52" width="10" height="10" fill="#9C99BC"/>
  <rect x="78" y="60" width="62" height="64" rx="14" fill="#14142B"/><path d="M90 70v46M109 70v46M128 70v46" stroke="#2E2D4D" stroke-width="3"/>
  <rect x="60" y="104" width="98" height="24" rx="12" fill="#26254A"/>
  <rect x="52" y="96" width="22" height="12" rx="6" fill="#9C99BC"/><rect x="144" y="96" width="22" height="12" rx="6" fill="#9C99BC"/>
  <path d="M150 112l12 22" stroke="#14142B" stroke-width="8" stroke-linecap="round"/><rect x="146" y="98" width="20" height="40" rx="6" fill="#3D3C63" transform="rotate(8 156 118)"/>
  <rect x="103" y="128" width="12" height="38" fill="#9C99BC"/><ellipse cx="109" cy="172" rx="40" ry="9" fill="#9C99BC"/><ellipse cx="109" cy="169" rx="40" ry="8" fill="#C8C6DE"/>
  <circle cx="160" cy="40" r="13" fill="#FF8A1E"/><path d="M154 40.5l4 4 7.5-8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M60 50l-10-8M66 40l-4-12M74 36l4-12" stroke="#4636E4" stroke-width="3.5" stroke-linecap="round"/>
</svg>`;
function viewMySalons() {
  const u = ui.user;
  const upcoming = u ? inviteUpcoming() : [];
  const salons = my.salons.map(d => salonById(d.salon.id) || d.salon);
  return `<div class="screen k-home">
    <section class="kh-hero">
      <div class="kh-top"><span class="loc-chip">${ic('pin', 'sm')} Kondotty, Kerala</span>${u ? `<span class="muted small bold">Hi ${esc((u.name || 'there').split(' ')[0])}</span>` : ''}</div>
      <div class="kh-row">
        <div class="kh-text"><h1>Your chair is <span>ready</span> when you are.</h1>
          <p>Add your salon with its Ykyoo code, pick your favourite stylist and book a time. No more waiting in queues.</p>
          <button class="btn kh-cta" data-act="openCode">Enter salon code ${ic('right', 'sm')}</button></div>
        <div class="kh-art">${CHAIR_ART}</div>
      </div>
    </section>
    <div class="kh-tiles">${HOME_TILES.map(([k, l, a]) => `<button class="kh-tile" ${a.startsWith('go:') ? `data-act="go" data-href="${a.slice(3)}"` : `data-act="${a}"`}>${tileIc(k)}<span>${l}</span></button>`).join('')}</div>
    <button class="kh-book" data-act="openCode"><span class="kb-ic">${tileIc('book')}</span><span class="grow"><b>Book at my salon</b><small>Enter your salon's 6-digit Ykyoo code to book</small></span><span class="kb-go">${ic('right', 'sm')}</span></button>
    ${upcoming.length ? `<div class="section-head"><h2>Coming up</h2><a class="small" href="#/k/bookings">All bookings</a></div>${upcoming.slice(0, 2).map(myBookingRow).join('')}` : ''}
    ${salons.length ? `<div class="section-head"><h2>Your salons</h2><span>${salons.length}</span></div>${salons.map(s => `<article class="salon-card" data-act="go" data-href="#/k/salon/${s.id}">
      <div class="cover${s.photo ? ' has-photo' : ''}" style="--h:${s.hue}${coverImg(s)}"><span class="tag l ${isOpenNow(s) ? '' : 'closed'}"><span class="dot"></span>${isOpenNow(s) ? `Open · till ${shortTime(toMin(s.close))}` : 'Closed now'}</span>
        <span class="cover-mono">${esc(initials(s.name))}</span><span class="cover-emoji">${typeEmoji(s.type)}</span></div>
      <div class="sc-body"><div class="row between"><h3 class="ellipsis">${esc(s.name)}</h3><button class="mini-btn" data-act="removeSalon" data-id="${s.id}" aria-label="Remove">${ic('x', 'sm')}</button></div>
        <p class="muted small mt8 ellipsis">${esc(s.area)}, ${esc(s.city)}</p>
        <div class="row between mt12"><span class="muted small">Tap to book</span><span class="btn sm">Book</span></div></div>
    </article>`).join('')}` : `<p class="hint center mt16">Ask your salon for their 6-digit Ykyoo code. You can look around and pick a time before you sign in.</p>`}
  </div>${tabbar('k', 'home')}`;
}
const artistAvatar = (a, cls = '') => a.barberId && a.photoV ? `<span class="avatar photo ${cls}" style="background-image:url('/api/photos/${esc(a.barberId)}?v=${Number(a.photoV)}')" role="img" aria-label="${esc(a.name)}"></span>` : avatar(a.name, cls);
const artistCard = a => `<article class="list-item tap artist-card" data-act="go" data-href="#/k/artist/${a.id}">${artistAvatar(a)}
  <div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(a.name)}</h4><p class="ellipsis">${ART_SERVICE[a.service]} · ${a.gender === 'gents' ? 'Gents' : 'Ladies'}${a.salon ? ` · ${esc(a.salon.name)}` : ''}</p>
  <p class="ellipsis small muted">${esc(a.area || a.city)}${a.priceFrom ? ` · from ${inr(a.priceFrom)}` : ''}</p></div>${ic('right', 'sm')}</article>`;
/** Bride & groom stylists or mehendi artists, with filters. */
const ART_SERVICES = [['all', 'All'], ['bride', 'Bride'], ['groom', 'Groom'], ['mehendi', 'Mehendi']];
const ART_GENDERS = [['all', 'Ladies & gents'], ['ladies', 'Ladies'], ['gents', 'Gents']];
const ART_TITLE = { all: 'Wedding artists', bride: 'Bride', groom: 'Grooming', mehendi: 'Mehendi' };
/** Wedding artists: the Bride and Grooming tiles open this list on their kind; Mehendi is a chip here. */
function viewArtistList(kind) {
  if (!art.list) { loadArtists().then(render).catch(e => toast(e.message)); return viewInviteLoading(); }
  if (art.kind !== kind) { art.kind = kind; art.filter = ART_SERVICES.some(x => x[0] === kind) ? kind : 'all'; art.gender = 'all'; }
  if (!ART_SERVICES.some(x => x[0] === art.filter)) art.filter = 'all';
  if (!ART_GENDERS.some(x => x[0] === art.gender)) art.gender = 'all';
  const f = art.filter, g = art.gender;
  const list = art.list.filter(a => (f === 'all' || a.service === f) && (g === 'all' || a.gender === g));
  const chip = (k, l, attr, on) => `<button class="chip ${on ? 'on' : ''}" data-act="artistFilter" ${attr}="${k}">${l}</button>`;
  return `<div class="screen">
    <div class="pagebar"><button class="icon-btn" data-act="go" data-href="#/k">${ic('back')}</button><div class="grow" style="min-width:0"><h1>${ART_TITLE[f]}</h1><p class="muted small">Book a full day in advance. The artist confirms.</p></div></div>
    <div class="chips scroll-x">${ART_SERVICES.map(([k, l]) => chip(k, l, 'data-k', f === k)).join('')}</div>
    <div class="chips scroll-x mt8">${ART_GENDERS.map(([k, l]) => chip(k, l, 'data-g', g === k)).join('')}</div>
    ${list.length ? list.map(artistCard).join('') : `<div class="empty"><div class="e">${f === 'mehendi' ? '🌿' : '💍'}</div><h3>No ${f === 'mehendi' ? 'mehendi artists' : 'artists'} here yet</h3><p>Artists in Kondotty are joining Ykyoo. Please check again soon.</p></div>`}
  </div>${tabbar('k', 'home')}`;
}
/** One artist: details and the days they are free; pick a day and send a request. */
function viewArtistProfile(id) {
  const d = art.detail[id];
  if (!d) { api('/artists/' + id).then(r => { art.detail[id] = r; render(); }).catch(e => { toast(e.message); go('#/k'); }); return viewInviteLoading(); }
  const a = d.artist, booked = new Set(d.booked), pick = art.pick[id] || null;
  const first = addDays(d.today, 1);
  const days = Array.from({ length: 120 }, (_, i) => addDays(first, i));
  const months = [];
  days.forEach(k => { const m = k.slice(0, 7); let g = months.find(x => x.m === m); if (!g) months.push(g = { m, days: [] }); g.days.push(k); });
  const mine = art.mine.find(b => b.artistId === id && b.date === pick && ['requested', 'accepted'].includes(b.status));
  return `<div class="screen no-tab">
    <div class="pagebar"><button class="icon-btn" data-act="back">${ic('back')}</button><div class="grow" style="min-width:0"><h1 class="ellipsis">${esc(a.name)}</h1></div></div>
    <div class="card"><div class="profile-head">${artistAvatar(a, 'lg')}<div style="min-width:0"><h2 class="ellipsis">${esc(a.name)}</h2>
      <p class="muted small">${ART_SERVICE[a.service]} · ${a.gender === 'gents' ? 'Gents' : 'Ladies'}</p>
      <p class="muted small">${a.salon ? `${esc(a.salon.name)}, ` : ''}${esc(a.area || a.city)}</p>${a.priceFrom ? `<p class="small bold mt8">From ${inr(a.priceFrom)} a day</p>` : ''}</div></div>
      ${a.about ? `<p class="small mt12">${esc(a.about)}</p>` : ''}</div>
    <div class="section-head"><h2>Pick a day</h2><span>Full day</span></div>
    ${months.map(g => { const d0 = parseKey(g.days[0]); return `<div class="cal-month"><h4>${MONTHS[d0.getMonth()]} ${d0.getFullYear()}</h4><div class="cal-grid">
      ${DAYS.map(x => `<span class="cal-h">${x.slice(0, 2)}</span>`).join('')}${'<span></span>'.repeat(d0.getDay())}
      ${g.days.map(k => { const b = booked.has(k); return `<button class="cal-day ${b ? 'booked' : ''} ${pick === k ? 'on' : ''}" ${b ? 'disabled aria-label="Booked"' : ''} data-act="artistDay" data-id="${id}" data-d="${k}">${parseKey(k).getDate()}</button>`; }).join('')}</div></div>`; }).join('')}
    <p class="hint">Grey days are already booked.</p>
    ${pick ? `<div class="card mt16"><h3 style="font-size:16px">${dateLabel(pick)}</h3>
      ${mine ? `<p class="small mt8">You already sent a request for this day (${mine.status === 'accepted' ? 'accepted' : 'waiting for the artist'}).</p>` : `<form data-form="artistRequest" data-id="${id}" class="mt8">
      <div class="field"><label>Note for ${esc(a.name.split(' ')[0])} <span class="muted">(optional)</span></label><textarea class="input" name="note" rows="3" maxlength="300" placeholder="e.g. Wedding at 11 AM in Kondotty, 2 people">${esc(art.note || '')}</textarea></div>
      <button class="btn block" type="submit">Send request</button><p class="hint center mt8">${a.name.split(' ')[0]} confirms or declines. You pay the artist directly.</p></form>`}</div>` : ''}
  </div>`;
}
function salonArtistsHTML(sid) {
  if (!art.list) { loadArtists().then(render).catch(() => {}); return ''; }
  const l = art.list.filter(a => a.salon && a.salon.id === sid);
  return l.length ? `<div class="section-head"><h2>Wedding artists</h2><span>Full day</span></div>${l.map(artistCard).join('')}` : '';
}
const ART_STATUS = { requested: 'Waiting', accepted: 'Confirmed', rejected: 'Not available', cancelled: 'Cancelled' };
const artistBookingRow = b => `<div class="list-item tap" data-act="artistBookingSheet" data-id="${b.id}"><div class="bk-date"><small>${MONTHS[parseKey(b.date).getMonth()]}</small><b>${parseKey(b.date).getDate()}</b></div>
  <div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(b.artistName)}</h4><p class="ellipsis">${ART_SERVICE[b.service] || 'Wedding artist'} · full day</p></div>
  <span class="status ${b.status === 'accepted' ? 'confirmed' : b.status}">${ART_STATUS[b.status] || b.status}</span></div>`;
/** Requests for the wedding artists this person answers for (independent artist, salon owner or that barber). */
function artistRequestsCard() {
  const m = art.me; if (!m || !m.artists.length) return '';
  const open = m.bookings.filter(b => b.status === 'requested'), up = m.bookings.filter(b => b.status === 'accepted');
  const who = b => m.artists.length > 1 ? `${esc(b.artistName)} · ` : '';
  return `<div class="card mt16"><h3 style="font-size:16px;margin-bottom:8px">💍 Wedding bookings</h3>
    ${open.length ? open.map(b => `<div class="list-item"><div class="bk-date"><small>${MONTHS[parseKey(b.date).getMonth()]}</small><b>${parseKey(b.date).getDate()}</b></div>
      <div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(b.customerName)}</h4><p class="ellipsis">${who(b)}${dateLabel(b.date)}${b.customerPhone ? ` · <a href="tel:+91${esc(b.customerPhone)}">+91 ${esc(b.customerPhone)}</a>` : ''}</p>${b.note ? `<p class="small">${esc(b.note)}</p>` : ''}
      <div class="row mt8" style="gap:8px"><button class="btn sm" data-act="artistAnswer" data-id="${b.id}" data-a="accept">Accept</button><button class="btn sm ghost" data-act="artistAnswer" data-id="${b.id}" data-a="decline">Decline</button></div></div></div>`).join('') : '<p class="muted small">No new requests.</p>'}
    ${up.length ? `<h4 class="mt16" style="font-size:14px">Confirmed</h4>${up.map(b => `<div class="list-item"><div class="bk-date"><small>${MONTHS[parseKey(b.date).getMonth()]}</small><b>${parseKey(b.date).getDate()}</b></div><div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(b.customerName)}</h4><p class="ellipsis">${who(b)}${b.customerPhone ? `<a href="tel:+91${esc(b.customerPhone)}">+91 ${esc(b.customerPhone)}</a>` : ''}</p></div><button class="btn sm danger" data-act="artistDayCancel" data-id="${b.id}">Cancel</button></div>`).join('')}` : ''}
  </div>`;
}
/** Home of an independent artist (no salon): requests, confirmed days, profile. */
function viewArtistHome() {
  const m = art.me;
  if (!m) { loadArtistMe().then(render); return viewInviteLoading(); }
  const a = m.artists[0];
  return `<div class="screen no-tab">
    <div class="topbar"><div style="min-width:0"><small class="muted xs bold">${ART_SERVICE[a.service]}</small><h1 class="ellipsis" style="font-size:19px;font-weight:800">${esc(a.name)}</h1></div>
      <button class="row small bold" data-act="artistActive" data-id="${a.id}" title="Taking bookings"><span class="switch ${a.active ? 'on' : ''}"></span></button></div>
    ${a.active ? '' : `<div class="banner">You're not taking bookings. Customers can't see you.</div>`}
    ${artistRequestsCard()}
    <div class="card mt16"><h3 style="font-size:16px;margin-bottom:10px">Your profile</h3>${artistFormHTML(a, 'artistProfile')}</div>
    <div class="card" style="padding:4px 16px">${legalMenuItems()}<button class="menu-item red" data-act="shopSignOut"><span class="mi">${ic('logout', 'sm')}</span><span class="grow">Sign out</span></button></div>
    ${deleteAccountLink()}
  </div>`;
}
function artistFormHTML(a, form, extra = '') {
  return `<form data-form="${form}" data-id="${a?.id || ''}">${extra}
    <div class="grid2"><div class="field"><label>Works as</label><select name="service">${Object.entries(ART_SERVICE).map(([k, l]) => `<option value="${k}" ${a?.service === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>For</label><select name="gender"><option value="ladies" ${a?.gender !== 'gents' ? 'selected' : ''}>Ladies</option><option value="gents" ${a?.gender === 'gents' ? 'selected' : ''}>Gents</option></select></div></div>
    <div class="field"><label>Price from (₹ a day)</label><input class="input" name="priceFrom" type="number" min="0" max="1000000" value="${a?.priceFrom || ''}" placeholder="e.g. 15000"/></div>
    <div class="field"><label>About</label><textarea class="input" name="about" rows="3" maxlength="400" placeholder="e.g. Bridal makeup and hair, 8 years">${esc(a?.about || '')}</textarea></div>
    <button class="btn block" type="submit">Save</button></form>`;
}
function myBookingRow(b) {
  const waiting = b.status === 'requested';
  return `<div class="list-item tap" data-act="go" data-href="#/k/req/${b.id}"><div class="bk-date"><small>${MONTHS[parseKey(b.date).getMonth()]}</small><b>${parseKey(b.date).getDate()}</b></div>
    <div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(b.salonName)} · ${timeLabel(b.start)}</h4><p class="ellipsis">${svcNames(b)} · ${esc(b.barberName)}</p></div>
    <span class="status ${waiting ? 'requested' : 'confirmed'}">${waiting ? 'Waiting' : 'Confirmed'}</span></div>`;
}
function viewInviteLoading() { return `<div class="splash">${ykyooMark()}<div class="spinner"></div></div>`; }
function viewInviteGone(msg) {
  return `<div class="screen no-tab"><div class="pagebar"><button class="icon-btn" data-act="go" data-href="#/">${ic('back')}</button></div>
    <div class="empty" style="margin-top:4vh"><div class="e">🔎</div><h3>That code didn't work</h3>
    <p>${msg && msg !== 'gone' ? esc(msg) : 'Please check the code with your salon – they may have changed it.'}</p></div>
    ${codeBoxHTML()}</div>`;
}
const LONG_HOLD = 60 * 60e3;          // longer than this: the salon is closed now – show the time, not a countdown
const holdBy = b => { const t = istAt(b.holdUntil); return `${shortTime(t.min)}${t.date === todayKey() ? '' : t.date === addDays(todayKey(), 1) ? ' tomorrow' : ', ' + dateLabel(t.date)}`; };
const holdLeft = b => { const ms = Math.max(0, (b.holdUntil || 0) - Date.now()); if (ms > LONG_HOLD) return holdBy(b); const m = Math.floor(ms / 60e3), s = Math.floor(ms / 1000) % 60; return m >= 1 ? `${m} min` : `${s} s`; };
const holdLong = b => (b.holdUntil || 0) - Date.now() > LONG_HOLD;
/** Request status page (polls while waiting). */
function viewInviteRequest(id) {
  const b = db.mine.find(x => x.id === id);
  if (!b) { if (token) loadMine().then(() => { if (db.mine.some(x => x.id === id)) render(); }); return viewInviteLoading(); }
  const s = salonById(b.salonId) || { name: b.salonName, lat: 0, lng: 0, address: '', city: '' };
  const waiting = b.status === 'requested' && b.holdUntil > Date.now();
  const head = {
    requested: ['⏳', `Waiting for ${esc(s.name)}`, holdLong(b)
      ? `The salon is closed now. They answer by <b>${holdBy(b)}</b>, after they open. We hold the time for you until then and email you their answer.`
      : `The salon answers within <b id="holdLeft" data-until="${b.holdUntil}">${holdLeft(b)}</b>. We hold the time for you until then and email you their answer.`],
    confirmed: ['✅', 'Booking confirmed!', `See you soon, ${esc(b.customerName.split(' ')[0])}. We emailed you the details.`],
    rejected: ['🙏', 'Not available', `Sorry, ${esc(s.name)} can't take this time${b.rejectReason ? ` (${esc(b.rejectReason)})` : ''}. Please pick another time.`],
    expired: ['⌛', 'No answer in time', `${esc(s.name)} didn't answer in time, so the time was released. You can send a new request, or call the salon.`],
    cancelled: ['🗑️', b.cancelledBy === 'request' || b.cancelledBy === 'customer' ? 'You cancelled this' : 'Cancelled by the salon', 'This time is free again.'],
  }[waiting ? 'requested' : b.status === 'requested' ? 'expired' : b.status] || ['📋', statusLabel(b.status), ''];
  return `<div class="screen no-tab"><div class="success req-${b.status}">
    <div class="req-ring">${head[0]}</div>
    <h1>${head[1]}</h1><p>${head[2]}</p>
    <div class="ticket">
      <div class="t-top"><div class="row between"><small>${dateLabel(b.date)}</small><span class="status ${waiting ? 'requested' : b.status}">${statusLabel(waiting ? 'requested' : b.status === 'requested' ? 'expired' : b.status)}</span></div><h3>${timeLabel(b.start)} – ${timeLabel(b.start + b.duration)}</h3></div>
      <div class="t-body">
        <div class="row"><div class="grow"><b>${esc(s.name)}</b><div class="small muted">with ${esc(b.barberName)}</div></div></div>
        <div class="summary mt16" style="margin-bottom:0">
          ${b.services.map(v => `<div class="ln"><span>${esc(v.name)}</span><b>${inr(v.price)}</b></div>`).join('')}
          <div class="ln tot"><span style="color:var(--ink)"><b>Pay at salon</b></span><b>${inr(b.total)}</b></div>
        </div>
        ${b.status === 'confirmed' ? `<div class="row between mt12"><span class="small muted">Booking code</span><span class="code">${b.code}</span></div>` : ''}
      </div>
    </div>
    ${waiting ? alertsPrompt('Alert me on my phone when the salon answers') : b.status === 'confirmed' ? alertsPrompt('Alert me if my barber is running late') : ''}
    <div class="grid2 mt16">
      ${waiting || (b.status === 'confirmed' && !isPast(b)) ? `<button class="btn danger" data-act="cancelReq" data-id="${b.id}">${waiting ? 'Cancel request' : 'Cancel booking'}</button>`
        : `<button class="btn" data-act="go" data-href="#/k/salon/${b.salonId}">${ic('cal', 'sm')} Book a time</button>`}
      ${b.status === 'confirmed' ? `<a class="btn white" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}">${ic('nav', 'sm')} Directions</a>`
        : `<a class="btn white" href="tel:+91${esc(s.phone || '')}">${ic('phone', 'sm')} Call salon</a>`}
    </div>
    <button class="link mt24" data-act="go" data-href="#/k">Back to home</button>
  </div></div>`;
}
/** Bookings tab (customer app): today, upcoming and past, each opens its booking page. */
function viewInviteBookings() {
  if (!ui.user || !token) {
    if (eauth.after || !document.querySelector('#eauthBox')) startEmailAuth({});
    return `<div class="screen"><h1 class="page-title">Bookings</h1>
      <div class="card"><h3 style="font-size:16px;margin-bottom:6px">Sign in to see your bookings</h3><p class="muted small" style="margin-bottom:12px">Use the email you booked with.</p><div id="eauthBox">${eauthHTML()}</div></div>
    </div>${tabbar('k', 'bookings')}`;
  }
  const today = todayKey();
  const up = inviteUpcoming();
  const groups = [
    ['Today', up.filter(b => b.date === today)],
    ['Upcoming', up.filter(b => b.date > today)],
    ['Past', db.mine.filter(b => !up.includes(b)).sort((a, b) => (b.date + pad(b.start)).localeCompare(a.date + pad(a.start)))],
  ];
  const row = b => { const st = inviteState(b); return `<div class="list-item tap" data-act="go" data-href="#/k/req/${b.id}"><div class="bk-date"><small>${MONTHS[parseKey(b.date).getMonth()]}</small><b>${parseKey(b.date).getDate()}</b></div>
      <div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(b.salonName)} · ${timeLabel(b.start)}</h4><p class="ellipsis">${svcNames(b)} · ${esc(b.barberName)} · ${inr(b.total)}</p></div><span class="status ${st}">${statusLabel(st)}</span></div>`; };
  const wed = art.mine.filter(b => b.date >= today || ['requested', 'accepted'].includes(b.status));
  return `<div class="screen">
    <h1 class="page-title">Bookings</h1>
    ${wed.length ? `<div class="section-head"><h2>Wedding</h2><span>${wed.length}</span></div>${wed.map(artistBookingRow).join('')}` : ''}
    ${db.mine.length || wed.length ? groups.filter(g => g[1].length).map(([t, l]) => `<div class="section-head"><h2>${t}</h2><span>${l.length}</span></div>${l.map(row).join('')}`).join('')
      : `<div class="empty"><div class="e">🗓️</div><h3>No bookings yet</h3><p>Your requests and appointments will show up here.</p><button class="btn mt16" data-act="go" data-href="#/k">Book at my salon</button></div>`}
  </div>${tabbar('k', 'bookings')}`;
}
/** Ykyoo's own contact, for customers. */
function supportCard() {
  return `<div class="card"><h3 style="font-size:16px;margin-bottom:6px">Ykyoo support</h3>
    <p class="muted small">Questions about the app or a booking? Call or email us.</p>
    <div class="grid2 mt12"><a class="btn white" href="tel:${SUPPORT_PHONE.replace(/\s/g, '')}">${ic('phone', 'sm')} Call</a><a class="btn white" href="mailto:${SUPPORT_EMAIL}">Email</a></div>
    <p class="hint center mt8">${SUPPORT_LINKS}</p></div>`;
}
/** Profile tab (customer app): my details, Ykyoo's contact, phone alerts, legal, sign out. */
const bizMenuItem = () => `<button class="menu-item" data-act="setMode" data-mode="owner"><span class="mi">${ic('swap', 'sm')}</span><span class="grow">I own or work at a salon</span>${ic('right', 'sm')}</button>`;
function viewInviteProfile() {
  const u = ui.user;
  if (!u || !token) {
    if (eauth.after || !document.querySelector('#eauthBox')) startEmailAuth({});
    return `<div class="screen">
    <h1 class="page-title">Profile</h1>
    <div class="card"><h3 style="font-size:16px;margin-bottom:6px">Sign in</h3><p class="muted small" style="margin-bottom:12px">You only need to sign in to send a booking request. We email you a 6-digit code.</p><div id="eauthBox">${eauthHTML()}</div></div>
    ${supportCard()}
    <div class="card" style="padding:4px 16px">${bizMenuItem()}${legalMenuItems()}</div>
  </div>${tabbar('k', 'profile')}`;
  }
  return `<div class="screen">
    <h1 class="page-title">Profile</h1>
    <div class="card"><div class="profile-head">${avatar(u.name || 'You', 'lg')}<div style="min-width:0"><h2 class="ellipsis">${esc(u.name || 'Your name')}</h2><p class="muted small ellipsis">${esc(u.email || '')}</p>${u.contactPhone ? `<p class="muted small">+91 ${esc(u.contactPhone)}</p>` : ''}</div></div></div>
    <div class="card"><h3 style="font-size:16px;margin-bottom:10px">Your details</h3>${detailsFormHTML()}</div>
    ${supportCard()}
    <div class="card" style="padding:4px 16px">${alertsMenuItem()}${bizMenuItem()}${legalMenuItems()}<button class="menu-item red" data-act="inviteLogout"><span class="mi">${ic('logout', 'sm')}</span><span class="grow">Sign out</span></button></div>
    ${deleteAccountLink()}
  </div>${tabbar('k', 'profile')}`;
}
/** Name + contact mobile (email customers). */
function detailsFormHTML() {
  const u = ui.user;
  return `<form data-form="customerProfile">
    <div class="field"><label>Name</label><input class="input" name="name" required maxlength="40" value="${esc(u.name || '')}" placeholder="Your name"/></div>
    ${u.email ? `<div class="field"><label>Mobile number <span class="muted">(for the salon to reach you)</span></label><div class="phone-wrap"><span>+91</span><input name="contactPhone" required inputmode="numeric" maxlength="10" value="${esc(u.contactPhone || '')}"/></div></div>
    <p class="hint" style="margin:-4px 0 12px">Signed in with ${esc(u.email)}</p>` : ''}
    <button class="btn block" type="submit">Save</button>
  </form>`;
}

function viewSuccess(id) {
  const b = db.mine.find(x => x.id === id); if (!b) return viewNotFound();
  const s = salonById(b.salonId) || { name: b.salonName, lat: 0, lng: 0 }; const br = barberById(b.barberId) || { name: b.barberName };
  return `<div class="screen no-tab"><div class="success">
    <div class="check-ring">${ic('check')}</div>
    <h1>Booking confirmed!</h1><p>See you soon, ${esc(b.customerName.split(' ')[0])} ✨</p>
    <div class="ticket">
      <div class="t-top"><div class="row between"><small>${dateLabel(b.date)}</small><span class="t-logo">${ykyooLogo(15, true, true)}</span></div><h3>${timeLabel(b.start)} – ${timeLabel(b.start + b.duration)}</h3></div>
      <div class="t-body">
        <div class="row">${barberAvatar(br, 'sm')}<div class="grow"><b>${esc(s.name)}</b><div class="small muted">with ${esc(b.barberName)}</div></div></div>
        <div class="summary mt16" style="margin-bottom:0">
          ${b.services.map(v => `<div class="ln"><span>${esc(v.name)}</span><b>${inr(v.price)}</b></div>`).join('')}
          <div class="ln tot"><span style="color:var(--ink)"><b>Pay at salon</b></span><b>${inr(b.total)}</b></div>
        </div>
        <div class="row between mt12"><span class="small muted">Booking code</span><span class="code">${b.code}</span></div>
      </div>
    </div>
    ${alertsPrompt('Alert me on my phone if my barber is running late')}
    <div class="grid2 mt16">
      <a class="btn white" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}">${ic('nav', 'sm')} Directions</a>
      <button class="btn" data-act="go" data-href="#/c/bookings">My bookings</button>
    </div>
    <button class="link mt24" data-act="go" data-href="#/c/explore">Back to explore</button>
  </div></div>`;
}

function viewBookings() {
  const up = myUpcoming();
  const past = db.mine.filter(b => !up.includes(b)).sort((a, b) => (b.date + pad(b.start)).localeCompare(a.date + pad(a.start)));
  const list = st.bkTab === 'upcoming' ? up : past;
  return `<div class="screen">
    <h1 class="page-title">My bookings</h1>
    <div class="seg"><button class="${st.bkTab === 'upcoming' ? 'on' : ''}" data-act="bkTab" data-t="upcoming">Upcoming (${up.length})</button><button class="${st.bkTab === 'past' ? 'on' : ''}" data-act="bkTab" data-t="past">Past (${past.length})</button></div>
    ${list.length ? list.map(bookingCard).join('') : `<div class="empty"><div class="e">${st.bkTab === 'upcoming' ? '🗓️' : '🧾'}</div><h3>${st.bkTab === 'upcoming' ? 'No upcoming bookings' : 'No past bookings'}</h3><p>${ui.user ? 'Your appointments will show up here.' : 'Book your first appointment – it takes less than a minute. Already booked? Sign in to see it.'}</p><button class="btn mt16" data-act="go" data-href="#/c/explore">Find a salon</button>${ui.user ? '' : '<button class="btn ghost mt16" style="margin-left:8px" data-act="signIn">Sign in</button>'}</div>`}
  </div>${tabbar('customer', 'bookings')}`;
}
function bookingCard(b) {
  const s = salonById(b.salonId); const d = parseKey(b.date);
  const running = isRunning(b);
  const past = (isPast(b) && !running) || b.status !== 'confirmed';
  const status = running ? 'running' : b.status === 'confirmed' && isPast(b) ? 'completed' : b.status;
  const endedAgo = b.date < todayKey() ? Infinity : b.date === todayKey() ? nowMin() - (b.start + b.duration) : -Infinity;
  const canRate = !b.rated && (b.status === 'completed' || (b.status === 'confirmed' && !b.startedAt && endedAgo >= 30));   // same rule as the server
  return `<div class="bk">
    <div class="bk-top">
      <div class="bk-date"><small>${MONTHS[d.getMonth()]}</small><b>${d.getDate()}</b></div>
      <div class="grow" style="min-width:0"><h3 class="ellipsis">${esc(b.salonName)}</h3><p class="small muted">${dateLabel(b.date)} · ${timeLabel(b.start)}</p></div>
      <span class="status ${status}">${statusLabel(status)}</span>
    </div>
    ${delayLine(b)}
    ${b.status === 'cancelled' && b.cancelledBy && b.cancelledBy !== 'customer' ? `<div class="live-note bad">The salon cancelled this appointment. Sorry for the trouble!</div>` : ''}
    <div class="bk-lines">
      <div>${ic('user', 'sm')} ${esc(b.barberName)}</div>
      <div>${ic('scissors', 'sm')} <span class="ellipsis">${svcNames(b)}</span></div>
      <div>${ic('clock', 'sm')} ${durLabel(b.duration)} · <b>${inr(b.total)}</b> <span class="muted">· code ${b.code}</span></div>
    </div>
    <div class="bk-actions">
      ${!past && !running ? `<button class="btn danger" data-act="cancelBk" data-id="${b.id}">Cancel</button><a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${s?.lat},${s?.lng}">${ic('nav', 'sm')} Directions</a>` : ''}
      ${canRate ? `<button class="btn" data-act="rateSheet" data-id="${b.id}">${starIc('sm')} Rate ${esc(b.barberName.split(' ')[0])}</button>` : ''}
      ${b.rated ? `<span class="btn ok" style="pointer-events:none">${ic('check', 'sm')} Rated</span>` : ''}
      ${past && s ? `<button class="btn ghost" data-act="rebook" data-id="${b.id}">${ic('refresh', 'sm')} Book again</button>` : ''}
    </div>
  </div>`;
}
const statusLabel = s => ({ noshow: 'No-show', running: 'In chair', requested: 'Waiting for salon', rejected: 'Not available', expired: 'No answer' }[s] || s);

function rateSheet(b) {
  const br = barberById(b.barberId) || { name: b.barberName };
  st.star = 0;
  return `<div class="center">${barberAvatar(br, 'lg')}<h2 class="mt12">How was ${esc(b.barberName.split(' ')[0])}?</h2><p class="sub">${esc(b.salonName)} · ${dateLabel(b.date)}</p></div>
  <form data-form="rate" data-id="${b.id}">
    <div class="star-pick">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-act="star" data-n="${i}">${starIc()}</button>`).join('')}</div>
    <div class="star-label" id="starLabel">Tap to rate</div>
    <div class="quick-tags">${['Great cut', 'On time', 'Hygienic', 'Friendly', 'Value for money', 'Good advice'].map(t => `<button type="button" class="chip" data-act="tag" data-t="${t}">${t}</button>`).join('')}</div>
    <div class="field"><textarea name="comment" maxlength="300" placeholder="Share more about your experience (optional)"></textarea></div>
    <button class="btn block" type="submit">Submit rating</button>
  </form>`;
}

function barberSheet(b) {
  const r = barberRating(b.id); const s = salonById(b.salonId);
  const reviews = db.ratings.filter(x => x.barberId === b.id).slice(0, 6);
  const ns = nextSlot(s, 30, b.id, []);
  const svcs = servicesOf(s.id).filter(v => b.serviceIds.includes(v.id));
  return `<div class="center">${barberAvatar(b, 'lg')}<h2 class="mt12">${esc(b.name)}</h2><p class="sub" style="margin-bottom:8px">${esc(b.specialty || 'Stylist')}${b.exp ? ` · ${b.exp} yrs experience` : ''}</p>${ratingHTML(r, true)}</div>
  ${ns ? `<div class="center mt12"><span class="next-slot">${ic('zap', 'xs')} Next free: ${dateLabel(ns.date)} ${timeLabel(ns.t)}</span></div>` : ''}
  <div class="tag-row mt16">${svcs.map(v => `<span class="mini-tag">${esc(v.name)}</span>`).join('')}</div>
  <button class="btn block mt16" data-act="bookWith" data-id="${b.id}">${ic('cal', 'sm')} Book with ${esc(b.name.split(' ')[0])}</button>
  <h3 class="mt24" style="font-size:16px;font-weight:800;margin-bottom:10px">Reviews</h3>
  ${reviews.length ? reviews.map(reviewHTML).join('') : '<p class="muted small">No reviews yet.</p>'}`;
}

function notesSheet() {
  const list = db.notifications;
  return `<h2>Notifications</h2><p class="sub">${isBarber() && ui.mode === 'owner' ? 'New bookings and updates' : 'Updates about your appointments'}</p>
    ${list.length ? list.map(n => `<div class="note ${n.read ? '' : 'unread'} ${n.kind}"><b>${esc(n.title)}</b><p>${esc(n.body)}</p>${n.kind === 'rebook' && findBooking(n.bookingId) ? `<button class="btn sm mt8" data-act="rebook" data-id="${n.bookingId}">${ic('refresh', 'sm')} Book again</button><br/>` : ''}<small>${new Date(n.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small></div>`).join('') : '<div class="empty" style="padding:24px"><div class="e">🔕</div><p>No notifications yet.</p></div>'}
    ${alertsPrompt('Turn on phone alerts')}`;
}

function viewCustomerProfile() {
  const u = ui.user;
  const n = myBookings().length;
  return `<div class="screen">
    <h1 class="page-title">Profile</h1>
    <div class="card"><div class="profile-head">${avatar(u?.name || 'Guest', 'lg')}<div><h2>${esc(u?.name || 'Guest')}</h2><p class="muted small">${u ? (u.phone ? '+91 ' + esc(u.phone) : esc(u.email || '')) : 'Not signed in'}</p>${u ? `<p class="muted xs mt8">${n} booking${n === 1 ? '' : 's'}</p>` : ''}</div></div>
      ${u ? '' : `<button class="btn block mt16" data-act="signIn">${ic('phone', 'sm')} Sign in with mobile number</button>`}
    </div>
    ${u ? `<div class="card">${detailsFormHTML()}</div>` : ''}
    ${u ? remindersCard(u) : ''}
    ${supportCard()}
    <div class="card" style="padding:4px 16px">
      ${u ? `<button class="menu-item" data-act="openNotes"><span class="mi">${ic('bell', 'sm')}</span><span class="grow">Notifications${unreadCount() ? ` (${unreadCount()} new)` : ''}</span>${ic('right', 'sm')}</button>` : ''}
      ${u ? alertsMenuItem() : ''}
      ${ui.isAdmin ? `<button class="menu-item" data-act="go" data-href="#/admin"><span class="mi">🛡️</span><span class="grow">Ykyoo admin</span>${ic('right', 'sm')}</button>` : ''}
      <button class="menu-item" data-act="openLocation"><span class="mi">${ic('pin', 'sm')}</span><span class="grow">Location: ${esc(ui.loc?.label || 'Not set')}</span>${ic('right', 'sm')}</button>
      ${u ? '' : `<button class="menu-item" data-act="setMode" data-mode="owner"><span class="mi">${ic('swap', 'sm')}</span><span class="grow">Salon owner / barber login</span>${ic('right', 'sm')}</button>`}
      ${legalMenuItems()}
      ${u ? `<button class="menu-item red" data-act="customerLogout"><span class="mi">${ic('logout', 'sm')}</span><span class="grow">Sign out</span></button>` : ''}
    </div>
    ${u ? deleteAccountLink() : ''}
  </div>${tabbar('customer', 'profile')}`;
}

/* Profile → Reminders: evening-before reminder on/off, and "time to book again" after 2/3/4/6 weeks or off. */
function remindersCard(u) {
  const r = u.reminders || { dayBefore: true, rebookWeeks: 2 };
  const weeks = [[0, 'Off'], [2, '2 weeks'], [3, '3 weeks'], [4, '4 weeks'], [6, '6 weeks']];
  return `<div class="card">
    <h3 style="font-size:16px;margin-bottom:4px">Reminders</h3>
    <p class="muted xs">Sent as phone alerts and in Notifications.</p>
    <div class="row mt16" style="align-items:flex-start;gap:12px">
      <div class="grow"><b class="small">Evening before my appointment</b><p class="muted xs mt8" style="margin-top:2px">At 7 PM the day before, if you booked on an earlier day. You still get a reminder 2 hours before.</p></div>
      <button class="switch ${r.dayBefore ? 'on' : ''}" data-act="setDayBefore" aria-label="Evening-before reminder" aria-pressed="${r.dayBefore}"></button>
    </div>
    <div class="mt16"><b class="small">Remind me to book again</b><p class="muted xs" style="margin-top:2px">After a visit, if you haven't booked your next one.</p>
      <div class="check-chips mt8">${weeks.map(([w, l]) => `<button class="chip ${r.rebookWeeks === w ? 'on' : ''}" data-act="setRebook" data-w="${w}">${l}</button>`).join('')}</div>
    </div>
  </div>`;
}

function locationSheet() {
  return `<h2>Choose location</h2><p class="sub">We'll show salons closest to you.</p>
  <button class="btn block" data-act="locate">${ic('target', 'sm')} Use my current location</button>
  <h3 class="mt24 xs muted" style="text-transform:uppercase;letter-spacing:.8px;font-weight:800">Or pick a city</h3>
  ${Object.keys(CITIES).map(c => `<button class="city-opt" data-act="pickCity" data-c="${c}"><span class="mi" style="width:36px;height:36px;border-radius:11px;background:var(--bg);display:grid;place-items:center">🏙️</span><span class="grow">${c}</span>${ui.loc?.label === c ? ic('check', 'sm') : ''}</button>`).join('')}`;
}

/* =========================================================
   VIEWS – salon owner & barbers
   ========================================================= */
/* ---- shop login: password the first time on a phone, then a PIN for that phone ---- */
const DEVICE_KEY = 'kyoo.device';
const getDevice = () => { try { return JSON.parse(localStorage.getItem(DEVICE_KEY)) || null; } catch { return null; } };
const setDevice = d => d ? localStorage.setItem(DEVICE_KEY, JSON.stringify(d)) : localStorage.removeItem(DEVICE_KEY);
const PIN_INPUT = (name, label, extra = '') => `<div class="field"><label>${label}</label><input class="input pin-input" name="${name}" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="6" autocomplete="off" required placeholder="4–6 digits" ${extra}/></div>`;
const PW_INPUT = (name, label, isNew = false) => `<div class="field"><label>${label}</label><div class="pw-wrap"><input class="input" name="${name}" type="password" minlength="6" maxlength="64" autocomplete="${isNew ? 'new-password' : 'current-password'}" required placeholder="${isNew ? 'At least 6 characters' : 'Your password'}"/><button type="button" class="pw-eye" data-act="togglePw" aria-label="Show password">👁</button></div></div>`;
/** An email (customer) account opened the salon app: salons use mobile + password, so sign out first. */
function viewEmailOnShop() {
  return `<div class="screen no-tab"><div class="pagebar"><button class="icon-btn" data-act="setMode" data-mode="">${ic('back')}</button></div>
    <div class="empty" style="margin-top:8vh"><div class="e">💈</div><h3>This is the salon app</h3>
    <p>You're signed in as a customer (${esc(ui.user.email || '')}). Salon owners and barbers sign in with their mobile number and password.</p>
    <button class="btn mt16" data-act="shopSignOut">Sign out and continue</button></div></div>`;
}
function viewOwnerLogin() {
  const dev = getDevice();
  const head = `<div class="pagebar"><button class="icon-btn" data-act="setMode" data-mode="">${ic('back')}</button></div>`;
  const demo = cfg.demoPhone ? `<div class="grid2"><button class="btn outline" data-act="demoLogin" data-phone="${cfg.demoPhone}">💈 Demo owner</button><button class="btn outline" data-act="demoLogin" data-barber="1">✂️ Demo barber</button></div><p class="hint center">Demo logins work in test mode only</p>` : '';
  if (dev && !st.usePassword) return `<div class="screen no-tab">${head}
    <h1 class="greet mt24">Welcome back${dev.name ? `, <span>${esc(dev.name.split(' ')[0])}</span>` : ''}</h1>
    <p class="muted mt12">+91 ${esc(dev.phone)} · enter your PIN</p>
    <div class="card mt24"><form data-form="pinLogin">${PIN_INPUT('pin', 'PIN', 'autofocus')}
      <button class="btn block mt8" type="submit">Sign in ${ic('right', 'sm')}</button></form>
      <button class="link block center mt16" data-act="usePassword">Forgot PIN or not you? Sign in with password</button></div>
    ${demo}</div>`;
  const reg = false;   // salons are added by Ykyoo – no sign-up here
  return `<div class="screen no-tab">${head}
    <h1 class="greet mt24">Sign in to <span>your salon</span></h1>
    <p class="muted mt12" style="line-height:1.5">Owners: use the mobile number and password Ykyoo gave you. Barbers: use the password your salon owner gave you. After the first time, you only need your PIN.</p>
    <div class="card mt24">
      ${reg ? `<form data-form="pwRegister" class="mt16">
        <div class="field"><label>Your name</label><input class="input" name="name" required maxlength="40" autocomplete="name" placeholder="e.g. Rahul Sharma"/></div>
        <div class="field"><label>Mobile number</label><div class="phone-wrap"><span>+91</span><input name="phone" inputmode="numeric" maxlength="10" autocomplete="username" required placeholder="10-digit mobile"/></div></div>
        ${PW_INPUT('newPw', 'Choose a password', true)}${PW_INPUT('newPw2', 'Type the password again', true)}
        <p class="hint">Use it the first time on each phone. Then you'll set a short PIN for quick sign-in.</p>
        <button class="btn block mt8" type="submit">Create account ${ic('right', 'sm')}</button>
        <p class="hint center mt8">By continuing you agree to the <a href="/terms" target="_blank">Terms</a> and <a href="/privacy" target="_blank">Privacy Policy</a>.</p>
      </form>` : `<form data-form="pwLogin" class="mt16">
        <div class="field"><label>Mobile number</label><div class="phone-wrap"><span>+91</span><input name="phone" inputmode="numeric" maxlength="10" autocomplete="username" required placeholder="10-digit mobile"/></div></div>
        ${PW_INPUT('password', 'Password')}
        <button class="btn block mt8" type="submit">Sign in ${ic('right', 'sm')}</button>
        <p class="hint center mt8">Forgot your password? Barbers: ask your salon owner. Owners: contact Ykyoo support.</p>
        <p class="hint center mt8">Want your salon on Ykyoo? Contact the Ykyoo team – we set it up for you.</p>
        <p class="hint center mt8">Ykyoo support: ${SUPPORT_LINKS}</p>
      </form>`}
    </div>
    ${dev ? `<button class="link block center mt16" data-act="usePin">Back to PIN sign-in</button>` : ''}
    ${demo}</div>`;
}
/** Signed in, but this number isn't linked to a salon (salons are added by Ykyoo). */
function viewNoSalon() {
  return `<div class="screen no-tab"><div class="pagebar"><button class="icon-btn" data-act="setMode" data-mode="">${ic('back')}</button></div>
    <div class="empty" style="margin-top:8vh"><div class="e">💈</div><h3>No salon on this number</h3>
    <p>+91 ${esc(ui.user.phone || '')} isn't linked to a salon on Ykyoo.</p>
    <p class="mt8"><b>Barbers:</b> ask your salon owner to add this number to your barber profile and give you a password.<br/><b>Salon owners:</b> contact the Ykyoo team – we add your salon for you.<br/>Ykyoo support: ${SUPPORT_LINKS}</p>
    <button class="btn mt16" data-act="shopSignOut">Sign out</button></div></div>`;
}
/** First sign-in with a password Ykyoo set: the owner chooses their own. */
function viewNewPassword() {
  return `<div class="screen no-tab">
    <h1 class="greet mt24">Choose your <span>own password</span></h1>
    <p class="muted mt12" style="line-height:1.5">Ykyoo gave you a first password. Choose your own now – only you will know it.</p>
    <div class="card mt24"><form data-form="firstPassword">
      ${st.tempPw ? '' : PW_INPUT('current', 'Password Ykyoo gave you')}
      ${PW_INPUT('newPw', 'New password', true)}${PW_INPUT('newPw2', 'Type it again', true)}
      <button class="btn block mt8" type="submit">Save and continue ${ic('right', 'sm')}</button></form></div></div>`;
}
/** After a password sign-in: choose the PIN for this phone. */
function viewSetPin() {
  return `<div class="screen no-tab">
    <h1 class="greet mt24">Set your <span>PIN</span></h1>
    <p class="muted mt12" style="line-height:1.5">Next time on this phone, just enter this PIN. No password needed. On another phone you'll use your password once.</p>
    <div class="card mt24"><form data-form="setPin">${PIN_INPUT('newPin', 'PIN (4–6 digits)', 'autofocus')}${PIN_INPUT('newPin2', 'Type the PIN again')}
      <button class="btn block mt8" type="submit">Save PIN ${ic('right', 'sm')}</button></form></div>
    <button class="link block center mt16" data-act="skipPin">Not now</button>
  </div>`;
}
function changePasswordSheet() {
  return `<h2>Change password</h2><p class="sub">Used the first time on a new phone. Other phones are signed out; your PIN on them still works.</p>
  <form data-form="myPassword">${PW_INPUT('currentPw', 'Current password')}${PW_INPUT('newPw', 'New password', true)}${PW_INPUT('newPw2', 'Type the new password again', true)}
    <button class="btn block" type="submit">Save new password</button></form>`;
}
function changePinSheet() {
  return `<h2>Change PIN</h2><p class="sub">The PIN for signing in on this phone.</p>
  <form data-form="setPin" data-sheet="1">${PIN_INPUT('newPin', 'New PIN')}${PIN_INPUT('newPin2', 'Type the new PIN again')}
    <button class="btn block" type="submit">Save PIN</button></form>`;
}
function barberPwSheet(b) {
  return `<h2>${b.hasPin ? 'Reset' : 'Set'} ${esc(b.name.split(' ')[0])}'s password</h2><p class="sub">${esc(b.name)} signs in the first time with +91 ${esc(b.phone)} and this password, then sets their own PIN. Tell them the password in person. ${b.hasPin ? 'Their old password and PIN stop working and they are signed out.' : ''}</p>
  <form data-form="barberPw" data-id="${b.id}">${PW_INPUT('newPw', 'New password', true)}${PW_INPUT('newPw2', 'Type it again', true)}
    <button class="btn block" type="submit">Save password</button></form>`;
}
function ownerPwSheet(s) {
  return `<h2>Reset owner's password</h2><p class="sub">${esc(s.ownerName || 'The owner')} of ${esc(s.name)} (+91 ${esc(s.ownerPhone)}) will sign in with this password and set a new PIN. Check it's really them first (call the salon). They are signed out everywhere.</p>
  <form data-form="adminOwnerPw" data-id="${s.id}">${PW_INPUT('newPw', 'New password', true)}${PW_INPUT('newPw2', 'Type it again', true)}
    <button class="btn block" type="submit">Reset password</button></form>`;
}
const pinPair = fd => {
  const pin = String(fd.get('newPin') || '').trim();
  if (!/^\d{4,6}$/.test(pin)) { toast('The PIN must be 4 to 6 digits'); return null; }
  if (pin !== String(fd.get('newPin2') || '').trim()) { toast('The two PINs don’t match'); return null; }
  return pin;
};
const pwPair = fd => {
  const pw = String(fd.get('newPw') || '');
  if (pw.length < 6) { toast('The password must be at least 6 characters'); return null; }
  if (pw !== String(fd.get('newPw2') || '')) { toast('The two passwords don’t match'); return null; }
  return pw;
};
async function afterShopLogin(r) {
  await loadPublic(); await afterLogin(r);   // own salon last: one waiting for approval isn't in the public list
  if (r.user.mustChangePassword) { go('#/o/newpw'); render(); return; }   // password from Ykyoo: choose your own first
  const dev = getDevice();
  if (dev && dev.userId === r.user.id) return goStaffHome(r);
  go('#/o/setpin'); render();                // first time on this phone (or another person): choose a PIN
}
function goStaffHome(r) {
  st.usePassword = false; st.bizTab = 'login';
  go(r.role ? '#/o/dashboard' : r.isAdmin ? '#/admin' : cfg.selfSignup ? '#/o/setup' : '#/o/nosalon'); render();
}

const mapsUrl = (lat, lng) => `https://www.google.com/maps?q=${(+lat).toFixed(6)},${(+lng).toFixed(6)}`;
function locStateHTML(lat, lng) {
  return lat ? `<div class="loc-ok">📍 <span class="grow">Pinned at ${(+lat).toFixed(5)}, ${(+lng).toFixed(5)}</span><a href="${mapsUrl(lat, lng)}" target="_blank" rel="noopener">Check on map</a></div>`
    : '<div class="loc-none">No location pinned yet. If you skip this, customers see your city centre.</div>';
}
/** Reads coordinates from a Maps link or "lat, lng" in the app (short links go to the server). */
function coordsFromText(text) {
  let t = String(text || ''); try { t = decodeURIComponent(t); } catch { /* keep as is */ }
  t = t.replace(/\+/g, ' ');
  for (const p of [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /^\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{2,3}\.\d+)\s*$/]) {
    const m = t.match(p); if (m) { const lat = +m[1], lng = +m[2]; if (lat > 6 && lat < 37 && lng > 68 && lng < 98) return { lat, lng }; }
  }
  return null;
}
function pinSalon(form, lat, lng) {
  form.lat.value = lat; form.lng.value = lng;
  $('#locState').innerHTML = locStateHTML(lat, lng);
}
function salonPhotoPicker(s) {
  const src = st.pendingSalonPhoto !== undefined ? st.pendingSalonPhoto : s?.photo;
  return `<label class="salon-photo${src ? ' has' : ''}">
      ${src ? `<img src="${esc(src)}" alt="Salon photo"/>` : `<span class="sp-empty">${ic('camera')}<b>Add a photo of your salon</b><small>The shop front or inside. Customers see it first.</small></span>`}
      <span class="sp-btn">${ic('camera', 'sm')} ${src ? 'Change photo' : 'Choose photo'}</span>
      <input type="file" accept="image/*" data-change="pickSalonPhoto" hidden/></label>
    ${src ? '<button type="button" class="link sp-remove" data-act="removeSalonPhoto">Remove photo</button>' : ''}`;
}
function salonForm(s) {
  const v = s || { type: 'men', city: ui.loc?.label && CITIES[ui.loc.label] ? ui.loc.label : DEFAULT_CITY, open: '09:00', close: '21:00', closedDays: [] };
  return `<form data-form="salon">
    <div class="field"><label>Salon photo <span class="muted">(optional)</span></label><div id="salonPhotoBox">${salonPhotoPicker(s)}</div></div>
    <div class="field"><label>Salon name</label><input class="input" name="name" required maxlength="50" value="${esc(v.name || '')}" placeholder="e.g. Royal Cuts"/></div>
    <div class="grid2">
      <div class="field"><label>Salon for</label><select name="type">${['men', 'women', 'unisex'].map(t => `<option value="${t}" ${v.type === t ? 'selected' : ''}>${typeLabel(t)}</option>`).join('')}</select></div>
      <div class="field"><label>City</label><select name="city">${Object.keys(CITIES).map(c => `<option ${v.city === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>Area / locality</label><input class="input" name="area" required maxlength="40" value="${esc(v.area || '')}" placeholder="e.g. Koramangala"/></div>
    <div class="field"><label>Full address</label><input class="input" name="address" required maxlength="120" value="${esc(v.address || '')}" placeholder="Shop no, street, landmark"/></div>
    <div class="field"><label>Salon location on map</label>
      <input type="hidden" name="lat" value="${v.lat ?? ''}"/><input type="hidden" name="lng" value="${v.lng ?? ''}"/>
      <div id="locState">${locStateHTML(v.lat, v.lng)}</div>
      <button type="button" class="btn ghost block" data-act="salonLocate">${ic('target', 'sm')} Use current location (be at your salon)</button>
      <div class="or-line"><span>or</span></div>
      <div class="map-paste"><input class="input" name="mapLink" inputmode="url" autocomplete="off" placeholder="Paste Google Maps link"/><button type="button" class="btn sm" data-act="mapLinkUse">Use</button></div>
      <div class="hint">Not at the salon? In Google Maps, find your salon (or press and hold on it to drop a pin), tap <b>Share → Copy link</b>, and paste it here. You can also type coordinates like 11.1465, 75.9620. <a href="#" data-act="openMapsSearch">Open Google Maps ↗</a></div></div>
    <div class="field"><label>Break between bookings</label>
      <select name="gap">${[[0, 'No break'], [5, '5 minutes'], [10, '10 minutes']].map(([m, l]) => `<option value="${m}" ${(v.gap || 0) === m ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="hint">Time kept free after each customer for cleaning up, so a small overrun doesn't make the next one wait. A booking is only offered where the whole service, plus this break, fits.</div></div>
    <div class="field"><label>Salon phone</label><div class="phone-wrap"><span>+91</span><input name="phone" required inputmode="numeric" maxlength="10" value="${esc(v.phone || ui.user?.phone || '')}"/></div></div>
    <div class="grid2">
      <div class="field"><label>Opening time</label><input class="input" type="time" name="open" required value="${v.open}"/></div>
      <div class="field"><label>Closing time</label><input class="input" type="time" name="close" required value="${v.close}"/></div>
    </div>
    <div class="field"><label>Weekly holiday (tap to mark closed)</label><div class="day-chips">${DAYS.map((d, i) => `<label><input type="checkbox" name="closed" value="${i}" ${v.closedDays.includes(i) ? 'checked' : ''}/><span>${d}</span></label>`).join('')}</div></div>
    <div class="field"><label>About (optional)</label><textarea name="about" maxlength="200" placeholder="What makes your salon special?">${esc(v.about || '')}</textarea></div>
    <button class="btn block" type="submit">${s ? 'Save changes' : 'Create salon & continue'}</button>
  </form>`;
}
function viewOwnerSetup() {
  return `<div class="screen no-tab">
    <div class="pagebar"><button class="icon-btn" data-act="setMode" data-mode="">${ic('back')}</button><div><h1>Set up your salon</h1><p class="muted small">Step 1 of 2 · then add barbers & services</p></div></div>
    <div class="banner" style="margin:0 0 14px">Are you a barber? Ask your salon owner to add your mobile number (+91 ${esc(ui.user.phone)}) to your barber profile and give you a password, then sign in again.</div>
    ${ui.isAdmin ? `<button class="btn ghost block" style="margin-bottom:14px" data-act="go" data-href="#/admin">🛡️ Open Ykyoo admin</button>` : ''}
    <div class="card">${salonForm(null)}</div>
  </div>`;
}

/* ---- staff dashboard: queue, start/finish, walk-ins ---- */
/* ---- barber time off ---- */
const TO_KINDS = [['leave', '🌴', 'Leave'], ['block', '⛔', 'Block time'], ['early', '🏃', 'Leave early'], ['late', '🌅', 'Come late'], ['shift', '🕐', 'Part shift']];
const offParts = (barberId, date) => (db.timeOff || []).filter(g => g.barberId === barberId).flatMap(g => g.parts.filter(p => p.date === date));
const offGroupsOn = date => (db.timeOff || []).filter(g => g.dates.includes(date) && (isBarber() || st.oBarber === 'all' || g.barberId === st.oBarber));
function offText(g, date) {
  const p = g.parts.filter(x => !date || x.date === date);
  const t = m => shortTime(Math.min(m, 1439));
  const days = g.dates.length > 1 ? `${dateLabel(g.dates[0]).split(',')[0]} – ${dateLabel(g.dates[g.dates.length - 1]).split(',')[0]}` : '';
  return g.kind === 'leave' ? (date || !days ? 'On leave all day' : `On leave · ${days}`)
    : g.kind === 'block' ? `Blocked ${t(p[0].start)} – ${t(p[0].end)}`
    : g.kind === 'early' ? `Leaving at ${t(p[0].start)}`
    : g.kind === 'late' ? `Starts at ${t(p[0].end)}`
    : `Works ${t(p[0].end)} – ${t(p[1]?.start ?? 1440)} only`;
}
function offRow(g, date) {
  const k = TO_KINDS.find(x => x[0] === g.kind) || TO_KINDS[1];
  const b = db.team.find(x => x.id === g.barberId);
  return `<div class="off-row"><span class="off-ic">${k[1]}</span><div class="grow" style="min-width:0"><b class="ellipsis">${isOwner() && b ? esc(b.name) + ' · ' : ''}${offText(g, date)}</b>${!date ? `<small>${g.dates.length > 1 ? '' : dateLabel(g.dates[0]) + ' · '}${k[2]}${g.note ? ' · ' + esc(g.note) : ''}</small>` : g.note ? `<small>${esc(g.note)}</small>` : ''}</div><button class="mini-btn" data-act="delTimeOff" data-id="${g.id}" aria-label="Remove">${ic('x', 'sm')}</button></div>`;
}
const to = { kind: 'leave' };
function timeOffHTML() {
  const s = staffSalon();
  const maxDay = addDays(todayKey(), 60);
  const from = calField('toFrom', { name: 'date', value: calState.toFrom?.value || (st.oDate < todayKey() ? todayKey() : st.oDate), min: todayKey(), max: maxDay });
  const fromVal = calState.toFrom.value;
  const time = (name, label, val) => `<div class="field"><label>${label}</label><input class="input" type="time" step="900" name="${name}" value="${val}" required/></div>`;
  const team = isOwner() ? db.team.filter(b => b.active) : [];
  const mine = (db.timeOff || []).filter(g => isBarber() || st.oBarber === 'all' || g.barberId === st.oBarber);
  return `<form data-form="timeOff">
    ${isOwner() ? `<div class="field"><label>Barber</label><select name="barberId">${team.map(b => `<option value="${b.id}" ${b.id === (to.barberId || (st.oBarber !== 'all' ? st.oBarber : '')) ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>` : ''}
    <div class="field"><label>What</label><div class="check-chips">${TO_KINDS.map(([k, e, l]) => `<button type="button" class="chip ${to.kind === k ? 'on' : ''}" data-act="toKind" data-k="${k}">${e} ${l}</button>`).join('')}</div></div>
    ${to.kind === 'leave' ? `<div class="field"><label>From</label>${from}</div><div class="field"><label>Until</label>${calField('toUntil', { name: 'toDate', value: calState.toUntil?.value >= fromVal && calState.toUntil.value <= addDays(fromVal, 30) ? calState.toUntil.value : fromVal, min: fromVal, max: addDays(fromVal, 30) })}</div>`
      : `<div class="field"><label>Date</label>${from}</div>`}
    ${to.kind === 'block' ? `<div class="grid2">${time('from', 'From', '14:00')}${time('to', 'To', '15:00')}</div>`
      : to.kind === 'shift' ? `<div class="grid2">${time('from', 'Works from', s.open)}${time('to', 'Until', '14:00')}</div>`
      : to.kind === 'early' ? time('from', 'Leaving at', '18:00')
      : to.kind === 'late' ? time('to', 'Starting at', '11:00') : ''}
    <div class="field"><label>Note <span class="muted">(optional, only the salon sees it)</span></label><input class="input" name="note" maxlength="60" placeholder="e.g. Family function"/></div>
    <p class="hint">Customers can't book ${isOwner() ? 'this barber' : 'you'} in this time. Other barbers stay bookable.</p>
    <button class="btn block mt8" type="submit">${ic('check', 'sm')} Save time off</button>
  </form>
  ${mine.length ? `<div class="section-head" style="margin-top:22px"><h2 style="font-size:16px">Coming up</h2></div>${mine.map(g => offRow(g)).join('')}` : ''}`;
}
const rerenderTimeOff = () => { const b = $('#toBox'); if (b) b.innerHTML = timeOffHTML(); };

/** Upcoming bookings (from now on), grouped by day, with each day's time off. */
function upcomingHTML(list) {
  const today = todayKey();
  const up = list.filter(b => b.status === 'confirmed' && (b.date > today || (b.date === today && (isRunning(b) || b.start + b.duration > nowMin()))))
    .sort((a, b) => (a.date + pad(a.start)).localeCompare(b.date + pad(b.start)));
  const days = [...new Set([...up.map(b => b.date), ...(db.timeOff || []).flatMap(g => g.dates)])].filter(d => d >= today).sort();
  const blocks = days.map(d => {
    const bks = up.filter(b => b.date === d), offs = offGroupsOn(d);
    if (!bks.length && !offs.length) return '';
    return `<div class="day-head"><b>${d === today ? 'Today' : dateLabel(d)}</b><span>${bks.length} booking${bks.length === 1 ? '' : 's'}</span></div>${offs.map(g => offRow(g, d)).join('')}${bks.map(staffBookingRow).join('')}`;
  }).join('');
  return blocks || `<div class="empty"><div class="e">🗓️</div><h3>No upcoming bookings</h3><p>New bookings will show here.</p></div>`;
}

/* ---- calendar date picker (tap the date → a month calendar opens under it) ----
   calField(key, { name, value, min, max, closedDays, onPick }) – onPick: name of a CAL_PICK handler, called with the new date */
const calState = {};
const CAL_PICK = {
  wkDate: v => { wk.date = v; wk.start = null; rerenderWalkin(); },
  toFrom: v => { const u = calState.toUntil; if (!u) return; u.min = v; u.max = addDays(v, 30); if (u.value < v || u.value > u.max) u.value = v; u.month = u.value.slice(0, 7); rerenderCal('toUntil'); },
  toUntil: () => {},
};
const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
function calField(key, o) {
  const prev = calState[key];
  calState[key] = { month: o.value.slice(0, 7), open: false, ...prev, ...o };   // the caller passes the current value
  return `<div class="cal" id="cal-${key}">${calHTML(key)}</div>`;
}
function calHTML(key) {
  const c = calState[key]; const today = todayKey();
  const label = c.value === today ? `Today · ${shortDate(c.value)}` : c.value === addDays(today, 1) ? `Tomorrow · ${shortDate(c.value)}` : dateLabel(c.value);
  const head = `<input type="hidden" name="${c.name}" value="${c.value}"/>
    <button type="button" class="cal-btn ${c.open ? 'open' : ''}" data-act="calToggle" data-k="${key}">${ic('cal', 'sm')}<span class="grow">${label}</span>${ic('down', 'sm')}</button>`;
  if (!c.open) return head;
  const [y, m] = c.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7;                          // weeks start on Monday
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span></span>');
  for (let d = 1; d <= days; d++) {
    const k = `${y}-${pad(m)}-${pad(d)}`;
    const closed = (c.closedDays || []).includes(new Date(y, m - 1, d).getDay());
    const off = k < c.min || k > c.max || closed;
    cells.push(`<button type="button" class="cal-day${k === c.value ? ' on' : ''}${k === today ? ' today' : ''}${closed ? ' closed' : ''}" ${off ? 'disabled' : ''} data-act="calPick" data-k="${key}" data-v="${k}">${d}</button>`);
  }
  const canPrev = c.month > c.min.slice(0, 7), canNext = c.month < c.max.slice(0, 7);
  return head + `<div class="cal-pop">
    <div class="cal-nav"><button type="button" class="icon-btn" data-act="calMonth" data-k="${key}" data-d="-1" ${canPrev ? '' : 'disabled'} aria-label="Previous month">${ic('back', 'sm')}</button>
      <b>${MONTHS_LONG[m - 1]} ${y}</b>
      <button type="button" class="icon-btn" data-act="calMonth" data-k="${key}" data-d="1" ${canNext ? '' : 'disabled'} aria-label="Next month">${ic('right', 'sm')}</button></div>
    <div class="cal-grid">${WEEK.map(w => `<small>${w}</small>`).join('')}${cells.join('')}</div>
    ${(c.closedDays || []).length ? '<p class="hint" style="margin-top:6px">Crossed-out days: salon closed.</p>' : ''}
  </div>`;
}
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const shortDate = k => { const d = parseKey(k); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const rerenderCal = key => { const el = $('#cal-' + key); if (el && calState[key]) el.innerHTML = calHTML(key); };

/* ---- booking requests (invite link): the salon accepts or rejects ---- */
const isOpenRequest = b => b.status === 'requested' && b.holdUntil > Date.now();
const notInQueue = b => b.status === 'requested' || b.status === 'rejected' || b.status === 'expired';
function requestCard(b) {
  return `<div class="req-card">
    <div class="row between"><small class="k">⏳ Booking request${isOwner() ? ` · ${esc(b.barberName)}` : ''}</small><span class="timer">${holdLong(b) ? `Answer by <b>${holdBy(b)}</b>` : `Expires in <b data-until="${b.holdUntil}">${holdLeft(b)}</b>`}</span></div>
    <h3>${esc(b.customerName)}</h3>
    <p>${svcNames(b)} · ${inr(b.total)}</p>
    <p class="when">${ic('cal', 'xs')} ${dateLabel(b.date)}, ${timeLabel(b.start)} – ${timeLabel(b.start + b.duration)}</p>
    ${b.risky ? `<div class="risk-box">⚠️ In the last 90 days this customer ${riskText(b)}.</div>` : ''}
    ${b.customerPhone ? `<a class="call-line" href="tel:+91${esc(b.customerPhone)}">${ic('phone', 'xs')} +91 ${esc(b.customerPhone)}</a>` : ''}
    <div class="grid2 mt12"><button class="btn danger big" data-act="rejectReq" data-id="${b.id}">Reject</button><button class="btn big" data-act="acceptReq" data-id="${b.id}">${ic('check', 'sm')} Accept</button></div>
  </div>`;
}
/** wa.me link with a ready message (the salon's own WhatsApp – free). */
function waLink(b, kind) {
  const s = staffSalon();
  const first = b.customerName.split(' ')[0];
  const when = `${dateLabel(b.date)}, ${timeLabel(b.start)}`;
  const msg = kind === 'confirmed'
    ? `Hi ${first}, your booking at ${s.name} is confirmed ✅\n${when} with ${b.barberName}\n${b.services.map(v => v.name).join(', ')} · ${inr(b.total)} (pay at the salon)\nBooking code: ${b.code}\nSee you!`
    : `Hi ${first}, sorry – ${s.name} can't take your booking for ${when}${b.rejectReason ? ` (${b.rejectReason})` : ''}. Please pick another time${s.inviteToken ? `: ${location.origin}/#/s/${s.inviteToken}` : ''}. Booking ref: ${b.code}`;
  return `https://wa.me/91${b.customerPhone}?text=${encodeURIComponent(msg)}`;
}
function answeredSheet(b, kind) {
  return `<h2>${kind === 'confirmed' ? 'Booking confirmed ✅' : 'Request rejected'}</h2>
    <p class="sub">${esc(b.customerName)} gets an email and an app alert. You can also send them a WhatsApp message from your own WhatsApp.</p>
    ${b.customerPhone ? `<a class="btn block wa" target="_blank" rel="noopener" href="${waLink(b, kind)}">${ic('send', 'sm')} Send on WhatsApp</a>` : ''}
    <button class="btn ghost block mt8" data-act="closeSheet">Done</button>`;
}

function staffList() {
  return db.staffBookings.filter(b => st.oBarber === 'all' || isBarber() || b.barberId === st.oBarber);
}
function viewStaffDashboard() {
  const s = staffSalon(); const me = myBarber();
  const today = todayKey();
  const list = staffList();
  const dayBks = list.filter(b => b.date === st.oDate && !notInQueue(b)).sort((a, b) => a.start - b.start);
  const requests = list.filter(isOpenRequest).sort((a, b) => a.holdUntil - b.holdUntil);
  const active = dayBks.filter(b => b.status !== 'cancelled' && b.status !== 'noshow');
  const done = dayBks.filter(b => b.status === 'completed');
  const waiting = dayBks.filter(b => b.status === 'confirmed' && !b.startedAt);
  const running = list.filter(b => b.date === today && isRunning(b));
  const dates = Array.from({ length: 10 }, (_, i) => addDays(today, i - 2));
  const noSetup = isOwner() && (!db.team.length || !db.services.some(v => v.salonId === s.id));
  return `<div class="screen">
    <div class="topbar">
      <div class="row" style="min-width:0">${me ? barberAvatar(me, 'sm') : `<span class="pin" style="width:44px;height:44px;border-radius:14px;display:grid;place-items:center;font-size:22px;background:hsl(${s.hue} 80% 92%)">${typeEmoji(s.type)}</span>`}
        <div style="min-width:0"><small class="muted xs bold">${me ? esc(s.name) : `Welcome back, ${esc((ui.user.name || 'there').split(' ')[0])}`}</small><h1 class="ellipsis" style="font-size:19px;font-weight:800">${me ? esc(me.name) : esc(s.name)}</h1></div></div>
      ${me ? `<button class="icon-btn bell" data-act="openNotes" aria-label="Notifications">${ic('bell')}${unreadCount() ? `<span class="dot-badge">${unreadCount()}</span>` : ''}</button>` : ''}
      ${isOwner() ? `<button class="row small bold" data-act="toggleAccepting" title="Accept online bookings"><span class="switch ${s.accepting !== false ? 'on' : ''}"></span></button>` : ''}
    </div>
    ${s.approved === false ? `<div class="banner">${ic('clock')}<span class="grow"><b>Waiting for approval.</b> Ykyoo checks every new salon before customers can see it. Add your barbers and services meanwhile.</span></div>` : ''}
    ${isOwner() && s.accepting === false ? `<div class="banner" style="background:var(--danger-soft);color:var(--danger)">Online bookings are paused. Customers can't see your salon.</div>` : ''}
    ${me && ['off', 'ios-install'].includes(alertsStatus()) ? `<div class="banner">${ic('bell')}<span class="grow">Get a phone alert for every new booking, even when the app is closed.</span><button class="btn sm" data-act="${alertsStatus() === 'off' ? 'enableAlerts' : 'iosHelp'}">Turn on</button></div>` : ''}
    ${noSetup ? `<div class="banner">${ic('zap')}<span class="grow">Add at least one barber and one service so customers can book.</span><button class="btn sm" data-act="go" data-href="#/o/manage">Add</button></div>` : ''}
    ${artistRequestsCard()}

    ${isOwner() && db.team.length > 1 ? `<div class="chips scroll-x" style="margin-top:4px">
      <button class="chip ${st.oBarber === 'all' ? 'on' : ''}" data-act="oBarber" data-id="all">${ic('users', 'sm')} All</button>
      ${db.team.filter(b => b.active).map(b => `<button class="chip ${st.oBarber === b.id ? 'on' : ''}" data-act="oBarber" data-id="${b.id}">${barberAvatar(b, 'xxs')} ${esc(b.name.split(' ')[0])}</button>`).join('')}
    </div>` : ''}

    ${requests.length ? `<div class="section-head" style="margin-top:8px"><h2>Requests</h2><span>${requests.length} waiting for you</span></div>${requests.map(requestCard).join('')}` : ''}
    ${running.map(b => `<div class="chair-card">
      <div class="row between"><small class="k">✂️ In the chair${isOwner() ? ` · ${esc(b.barberName)}` : ''}</small><span class="timer ${elapsedMin(b) > b.duration ? 'over' : ''}">${elapsedMin(b)} / ${b.duration} min</span></div>
      <h3>${esc(b.customerName)}</h3><p>${svcNames(b)}</p>
      ${elapsedMin(b) > b.duration + 15 ? `<p class="over-note">Did you forget to tap Finish? We now count it as ended on time, so next customers aren't told about a delay.</p>`
        : elapsedMin(b) > b.duration ? `<p class="over-note">Over time by ${elapsedMin(b) - b.duration} min – next customers are told about the delay.</p>` : ''}
      <button class="btn white block mt12" data-act="finishBk" data-id="${b.id}">${ic('check', 'sm')} Mark as finished</button>
    </div>`).join('')}

    <div class="stats">
      <div class="stat hl"><small>${st.oDate === today ? 'Today' : dateLabel(st.oDate)}</small><b>${active.length} <span style="font-size:13px;font-weight:600;opacity:.8">booking${active.length === 1 ? '' : 's'}</span></b></div>
      <div class="stat"><small>Done · earned</small><b>${done.length} · ${inr(done.reduce((a, b) => a + b.total, 0))}</b></div>
    </div>
    <div class="section-head"><h2>${isBarber() ? 'My queue' : 'Schedule'}</h2><button class="link-btn" data-act="timeOffSheet">${ic('clock', 'sm')} Time off</button></div>
    <div class="seg" style="margin-bottom:14px"><button class="${st.oView !== 'upcoming' ? 'on' : ''}" data-act="oView" data-v="day">By day</button><button class="${st.oView === 'upcoming' ? 'on' : ''}" data-act="oView" data-v="upcoming">Upcoming (${list.filter(b => b.status === 'confirmed' && (b.date > today || (b.date === today && (isRunning(b) || b.start + b.duration > nowMin())))).length})</button></div>
    ${st.oView === 'upcoming' ? upcomingHTML(list) : `
    <div class="scroll-x" style="margin-bottom:14px">${dates.map(k => { const d = parseKey(k); const n = list.filter(b => b.date === k && b.status !== 'cancelled' && !notInQueue(b)).length; const off = offGroupsOn(k).some(g => g.kind === 'leave'); return `<button class="date-chip ${st.oDate === k ? 'on' : ''}" data-act="oDate" data-d="${k}"><small>${k === today ? 'Today' : DAYS[d.getDay()]}</small><b>${d.getDate()}</b><small style="font-size:10px">${n ? n + ' bk' : off ? '🌴' : '·'}</small></button>`; }).join('')}</div>
    <p class="muted small" style="margin:-4px 0 10px">${waiting.length} waiting</p>
    ${offGroupsOn(st.oDate).map(g => offRow(g, st.oDate)).join('')}
    ${dayBks.length ? dayBks.map(staffBookingRow).join('') : `<div class="empty"><div class="e">☕</div><h3>No bookings</h3><p>${s.closedDays.includes(parseKey(st.oDate).getDay()) ? 'Salon is closed on this day.' : 'Nothing scheduled for this day yet.'}</p></div>`}`}
  </div>
  <button class="fab wide" data-act="walkinSheet" aria-label="Add walk-in">${ic('plus')} Walk-in</button>
  ${tabbar('owner', 'dashboard')}`;
}
const riskText = b => [b.customerNoShows && `missed ${b.customerNoShows} appointment${b.customerNoShows > 1 ? 's' : ''}`, b.customerCancels && `cancelled ${b.customerCancels} booking${b.customerCancels > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
function staffBookingRow(b) {
  const running = isRunning(b);
  const status = running ? 'running' : b.status;
  const today = b.date === todayKey();
  const firstWaiting = today && b.status === 'confirmed' && !running;
  return `<div class="o-bk ${b.status === 'cancelled' || b.status === 'noshow' ? 'dim' : ''} ${running ? 'live' : ''}">
    <div class="t"><b>${shortTime(b.start)}</b><small>${durLabel(b.duration)}</small></div>
    <div class="grow" style="min-width:0">
      <div class="row between"><h4 class="ellipsis">${esc(b.customerName)}${b.customerNoShows ? ` <span class="noshow-tag" title="Missed appointments in the last 90 days">${b.customerNoShows} no-show${b.customerNoShows > 1 ? 's' : ''}</span>` : ''}${b.customerCancels ? ` <span class="noshow-tag soft" title="Bookings this customer cancelled in the last 90 days">${b.customerCancels} cancelled</span>` : ''}</h4><span class="status ${status}">${statusLabel(status)}</span></div>
      <p>${svcNames(b)}</p>
      <p>${isOwner() ? `✂️ ${esc(b.barberName)} · ` : ''}<b style="color:var(--ink)">${inr(b.total)}</b>${b.source === 'walkin' ? ' · <span class="src">Walk-in</span>' : ''}</p>
      ${b.risky && b.status === 'confirmed' && !running ? `<div class="risk-box">⚠️ <b>Risky booking.</b> In the last 90 days this customer ${riskText(b)}. You can keep it or reject it.</div>` : ''}
      ${b.status === 'confirmed' && b.remindedAt ? `<p class="xs ok-text">${ic('check', 'xs')} Reminder sent</p>` : ''}
      ${b.status === 'confirmed' && !running && today && b.delayMin >= 5 ? `<p class="late">⏱ ~${b.delayMin} min behind · customer ${b.delayMin >= 10 ? 'notified' : 'not yet notified'}</p>` : ''}
      ${b.status === 'confirmed' ? `<div class="acts">
        ${running ? `<button class="btn" data-act="finishBk" data-id="${b.id}">${ic('check', 'xs')} Finish</button>`
          : firstWaiting ? `<button class="btn" data-act="startBk" data-id="${b.id}">${ic('play', 'xs')} Start</button>` : ''}
        ${b.customerPhone ? `<a class="btn ghost" href="tel:+91${esc(b.customerPhone)}">${ic('phone', 'xs')} Call</a>` : ''}
        ${!running && b.date <= todayKey() ? `<button class="btn outline" data-act="oStatus" data-id="${b.id}" data-s="noshow">No-show</button>` : ''}
        ${!running ? (b.risky && !b.startedAt && !isPast(b) ? `<button class="btn danger" data-act="cancelStaff" data-id="${b.id}" data-reject="1">Reject</button>` : `<button class="btn danger" data-act="cancelStaff" data-id="${b.id}">Cancel</button>`) : ''}
      </div>` : ''}
    </div>
  </div>`;
}

/* ---- walk-in / phone booking ---- */
const wk = { name: '', phone: '', serviceIds: [], barberId: null, date: null, start: null };
/** Same rule as the server: the time a booking really keeps its barber busy today (Start / Finish taps, delays) plus the break. */
function busyWindowOf(b, gap) {
  if (b.status === 'cancelled' || b.status === 'noshow') return null;
  const today = b.date === todayKey(), n = nowMin();
  if (today && b.status === 'completed' && b.startedAt && b.finishedAt) { const s = istAt(b.startedAt).min; return { start: s, end: Math.max(s, istAt(b.finishedAt).min) + gap }; }
  if (today && b.status === 'confirmed' && b.startedAt) { const s = istAt(b.startedAt).min; return { start: s, end: Math.max(s + b.duration, n + 5) + gap }; }
  const s = b.start + (today && b.status === 'confirmed' ? b.delayMin || 0 : 0);
  return { start: s, end: s + b.duration + gap };
}
function walkinTimes(s, barberId, date, duration) {
  if (!barberId || !duration) return [];
  const isToday = date === todayKey(), gap = s.gap || 0;
  const mine = db.staffBookings.filter(b => b.barberId === barberId && b.date === date);
  const windows = g => mine.map(b => busyWindowOf(b, g)).filter(Boolean);
  const offs = offParts(barberId, date);
  const withGap = windows(gap).concat(offs), noGap = windows(0).concat(offs);
  const freeAt = (t, g, ws) => !ws.some(w => t < w.end && w.start < t + duration + g);
  const out = [];
  const nowRounded = Math.ceil(nowMin() / 5) * 5;
  // "Now": right after the last customer really finished (no break forced on someone already waiting)
  if (isToday && freeAt(nowRounded, 0, noGap)) out.push({ v: 'now', l: `Now (${timeLabel(nowRounded)})` });
  let t = isToday ? Math.max(toMin(s.open), Math.ceil(nowMin() / 15) * 15) : toMin(s.open);
  for (; t + duration <= toMin(s.close) + 30; t += 15) if (freeAt(t, gap, withGap) && !(out[0]?.v === 'now' && t === nowRounded)) out.push({ v: String(t), l: timeLabel(t) });
  return out;
}
function walkinHTML() {
  const s = staffSalon();
  const svcs = db.services.filter(v => v.salonId === s.id);
  const chosen = wk.serviceIds.map(svcById).filter(Boolean);
  const duration = chosen.reduce((a, v) => a + v.duration, 0), total = chosen.reduce((a, v) => a + v.price, 0);
  const team = isBarber() ? [myBarber()].filter(Boolean) : db.team.filter(b => b.active);
  const eligible = team.filter(b => offersAll(b, wk.serviceIds));
  if (!eligible.some(b => b.id === wk.barberId)) wk.barberId = eligible[0]?.id || null;
  const times = walkinTimes(s, wk.barberId, wk.date, duration);
  if (!times.some(t => t.v === wk.start)) wk.start = times[0]?.v || null;
  return `<form data-form="walkin">
    <div class="grid2">
      <div class="field"><label>Customer name</label><input class="input" name="name" data-wk="name" required maxlength="40" value="${esc(wk.name)}" placeholder="Name"/></div>
      <div class="field"><label>Mobile (optional)</label><input class="input" name="phone" data-wk="phone" inputmode="numeric" maxlength="10" value="${esc(wk.phone)}" placeholder="For updates"/></div>
    </div>
    <div class="field"><label>Services</label><div class="check-chips">${svcs.map(v => `<button type="button" class="chip ${wk.serviceIds.includes(v.id) ? 'on' : ''}" data-act="wkSvc" data-id="${v.id}">${esc(v.name)} · ${inr(v.price)}</button>`).join('')}</div></div>
    ${isOwner() ? `<div class="field"><label>Barber</label>${eligible.length ? `<select name="barberId" data-change="wkBarber">${eligible.map(b => `<option value="${b.id}" ${b.id === wk.barberId ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>` : `<p class="hint">${wk.serviceIds.length ? 'No barber does all of these services.' : 'Pick services first.'}</p>`}</div>` : ''}
    <div class="field"><label>Date</label>${calField('wkDate', { name: 'date', value: wk.date, min: todayKey(), max: addDays(todayKey(), BOOK_DAYS - 1), closedDays: s.closedDays })}</div>
    <div class="field"><label>Time</label>${times.length ? `<select name="start" data-change="wkStart">${times.map(t => `<option value="${t.v}" ${t.v === wk.start ? 'selected' : ''}>${t.l}</option>`).join('')}</select>` : `<p class="hint" style="margin-top:14px">${duration ? 'No free time' : '—'}</p>`}</div>
    <button class="btn block mt8" type="submit" ${chosen.length && wk.barberId && wk.start ? '' : 'disabled'}>${ic('plus', 'sm')} Add walk-in${chosen.length ? ` · ${inr(total)} · ${durLabel(duration)}` : ''}</button>
  </form>`;
}
const rerenderWalkin = () => { const b = $('#walkinBox'); if (b) b.innerHTML = walkinHTML(); };

/* ---- sales ---- */
/* ---- TrimSlot admin: approve salons, weekly numbers ---- */
const adminData = { salons: [], stats: [], totals: {}, live: 0, at: 0, loading: false };
const adminCust = { list: [], q: '', at: 0, loading: false };
async function loadAdminCustomers() {
  adminCust.loading = true;
  try { adminCust.list = (await api('/admin/customers?q=' + encodeURIComponent(adminCust.q))).customers; adminCust.at = Date.now(); }
  catch (e) { toast(e.message); }
  finally { adminCust.loading = false; }
  if (location.hash.startsWith('#/admin')) render();
}
async function loadAdmin() {
  adminData.loading = true;
  try { Object.assign(adminData, await api('/admin/overview'), { at: Date.now() }); }
  catch (e) { toast(e.message); }
  finally { adminData.loading = false; }
  if (location.hash.startsWith('#/admin')) render();
}
/* =========================================================
   Ykyoo dashboard (#/admin) – for the Ykyoo team: numbers, salons, customers, add a salon
   ========================================================= */
const ago = ms => { if (!ms) return '–'; const d = Math.floor((Date.now() - ms) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
function viewAdmin() {
  const tab = st.aTab || 'overview';
  const tabs = [['overview', 'Overview'], ['salons', 'Salons'], ['customers', 'Customers'], ['add', '+ Add salon'], ['artist', '+ Add artist']];
  let body;
  if (!adminData.at) body = '<div class="splash" style="min-height:160px"><div class="spinner"></div></div>';
  else if (tab === 'salons') body = adminSalonsHTML();
  else if (tab === 'customers') body = adminCustomersHTML();
  else if (tab === 'add') body = adminAddHTML();
  else if (tab === 'artist') body = adminAddArtistHTML();
  else body = adminOverviewHTML();
  return `<div class="screen no-tab admin">
    <div class="row between"><div><h1 class="page-title" style="margin:0">Dashboard</h1></div>
      <div class="row" style="gap:8px"><button class="icon-btn" data-act="adminRefresh" aria-label="Refresh">↻</button><button class="icon-btn" data-act="adminSignOut" aria-label="Sign out">${ic('logout', 'sm')}</button></div></div>
    <div class="chips scroll-x mt16">${tabs.map(([k, l]) => `<button class="chip ${tab === k ? 'on' : ''}" data-act="aTab" data-t="${k}">${l}</button>`).join('')}</div>
    ${body}
  </div>`;
}
function adminOverviewHTML() {
  const t = adminData.totals || {}, [d, w, m] = adminData.stats;
  const tile = (label, v, hl) => `<div class="stat${hl ? ' hl' : ''}"><small>${label}</small><b>${v}</b></div>`;
  const row = (label, k, fmt = v => v ?? '–') => `<tr><td>${label}</td><td>${d ? fmt(d[k]) : '–'}</td><td>${w ? fmt(w[k]) : '–'}</td><td>${m ? fmt(m[k]) : '–'}</td></tr>`;
  const top = [...adminData.salons].filter(s => s.approved).sort((a, b) => b.bookings30 - a.bookings30).slice(0, 5);
  return `<div class="stats mt16">${tile('Salons live', t.salonsLive ?? 0, true)}${tile('Customers', t.customers ?? 0)}</div>
    <div class="stats">${tile('Bookings (all time)', t.bookings ?? 0)}${tile('Visit value', inr(t.visitValue || 0))}</div>
    <div class="stats">${tile('Barbers working', t.barbers ?? 0)}${tile('Requests waiting now', t.openRequests ?? 0)}</div>
    <div class="card"><table class="admin-stats"><thead><tr><th></th><th>Today</th><th>7 days</th><th>30 days</th></tr></thead><tbody>
      ${row('Booking requests', 'requests')}${row('Accepted', 'acceptRate', v => v + '%')}${row('Avg time to answer', 'avgAnswerMin', v => v == null ? '–' : v + ' min')}
      ${row('Expired (no answer)', 'expired')}${row('Rejected', 'rejected')}
      ${row('Online bookings', 'onlineBookings')}${row('Walk-ins', 'walkins')}${row('Visits done', 'visits')}${row('Visit value', 'visitValue', v => inr(v || 0))}
      ${row('No-shows', 'noshows')}${row('No-show rate', 'noshowRate', v => v + '%')}${row('Cancellations', 'cancellations')}
      ${row('New customers', 'newEmailCustomers')}${row('New salons', 'newSalons')}
    </tbody></table><p class="hint mt8">Visit value = price of finished visits (customers pay at the salon). Requests count by when they were sent; bookings by their date.</p></div>
    <div class="section-head"><h2>Top salons (30 days)</h2></div>
    ${top.length ? top.map(s => `<div class="list-item tap" data-act="adminSalon" data-id="${s.id}"><div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(s.name)}</h4><p>${esc(s.area)} · ${s.customers} customers</p></div><b>${s.bookings30}</b></div>`).join('') : '<p class="muted small">No bookings yet.</p>'}`;
}
function adminSalonsHTML() {
  const q = (st.aQ || '').toLowerCase();
  const list = adminData.salons.filter(s => !q || [s.name, s.area, s.city, s.ownerName, s.ownerPhone, s.code].join(' ').toLowerCase().includes(q));
  return `<input class="input mt16" data-input="aQ" value="${esc(st.aQ || '')}" placeholder="Search name, area, owner, mobile or code"/>
    <p class="muted small mt8">${list.length} salon${list.length === 1 ? '' : 's'} · ${adminData.totals?.salonsHidden || 0} hidden</p>
    ${list.map(s => `<div class="card admin-salon">
      <div class="row between" style="align-items:flex-start"><div style="min-width:0"><h3 class="ellipsis">${esc(s.name)}</h3><p class="small muted">${esc(s.area)}, ${esc(s.city)} · code <b>${esc(s.code || '–')}</b></p></div>
        <span class="status ${s.approved ? 'confirmed' : 'cancelled'}">${s.approved ? 'Live' : 'Hidden'}</span></div>
      <p class="small mt8">👤 ${esc(s.ownerName || '–')} · +91 ${esc(s.ownerPhone)} · ${s.ownerSignedIn ? '<span class="ok-text">signed in</span>' : '<span class="warn-text">hasn’t signed in yet</span>'}</p>
      <div class="mini-stats"><span><b>${s.barbers}</b> barbers</span><span><b>${s.services}</b> services</span><span><b>${s.customers}</b> customers</span><span><b>${s.bookings30}</b> bookings 30d</span>
        <span><b>${s.accepted30}/${s.requests30}</b> accepted</span><span><b>${inr(s.value30)}</b> 30d</span><span>last booking <b>${ago(s.lastBookingAt)}</b></span></div>
      <div class="acts mt12"><button class="btn" data-act="adminSalon" data-id="${s.id}">Details</button>
        ${s.approved ? `<button class="btn outline" data-act="adminApprove" data-id="${s.id}" data-v="0">Hide</button>` : `<button class="btn outline" data-act="adminApprove" data-id="${s.id}" data-v="1">Show</button>`}
        <a class="btn ghost" href="tel:+91${esc(s.ownerPhone)}">${ic('phone', 'xs')} Call</a>
        <button class="btn ghost" data-act="adminOwnerPw" data-id="${s.id}">🔑 Password</button></div>
    </div>`).join('') || '<p class="muted small mt16">No salons match.</p>'}`;
}
function adminCustomersHTML() {
  if (!adminCust.at && !adminCust.loading) loadAdminCustomers();
  return `<form class="row mt16" data-form="aCustSearch" style="gap:8px"><input class="input grow" name="q" value="${esc(adminCust.q)}" placeholder="Search name, email or mobile"/><button class="btn" type="submit">Search</button></form>
    <p class="muted small mt8">${adminCust.list.length}${adminCust.list.length === 300 ? '+' : ''} customer${adminCust.list.length === 1 ? '' : 's'}${adminCust.q ? ` for “${esc(adminCust.q)}”` : ''}</p>
    ${adminCust.loading && !adminCust.at ? '<div class="splash" style="min-height:120px"><div class="spinner"></div></div>' : adminCust.list.map(u => `<div class="card admin-cust">
      <div class="row between"><h3 class="ellipsis">${esc(u.name || '–')}</h3><small class="muted">joined ${ago(u.joined)}</small></div>
      <p class="small">${u.email ? `✉️ ${esc(u.email)}` : ''}${u.phone ? ` 📱 +91 ${esc(u.phone)}` : ''}${u.contactPhone ? ` · 📞 <a href="tel:+91${esc(u.contactPhone)}">+91 ${esc(u.contactPhone)}</a>` : ''}</p>
      <div class="mini-stats"><span><b>${u.bookings}</b> bookings</span><span><b>${u.visits}</b> visits</span><span><b>${u.noShows}</b> no-shows</span><span>last <b>${ago(u.lastBookingAt)}</b></span></div>
      ${u.salons ? `<p class="xs muted mt8">Salons: ${esc(u.salons)}</p>` : ''}
    </div>`).join('')}`;
}
function adminAddHTML() {
  return `<div class="card mt16"><h3 style="font-size:17px;font-weight:800">Add a salon</h3>
    <p class="hint" style="margin:4px 0 14px">Salons can't sign up themselves. Add the owner here; they sign in with their mobile number and this first password, choose their own password, then add the photo, address, hours, barbers and services. The salon is live straight away – it shows to customers once it has barbers and services.</p>
    <form data-form="adminAddSalon">
      <div class="field"><label>Salon name</label><input class="input" name="salonName" required maxlength="50" placeholder="e.g. Royal Cuts"/></div>
      <div class="grid2"><div class="field"><label>Salon for</label><select name="type"><option value="men">Men</option><option value="women">Women</option><option value="unisex">Unisex</option></select></div>
        <div class="field"><label>City</label><select name="city">${Object.keys(CITIES).map(k => `<option ${k === DEFAULT_CITY ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div></div>
      <div class="field"><label>Area / locality</label><input class="input" name="area" required maxlength="40" placeholder="e.g. Market Road"/></div>
      <div class="field"><label>Owner's name</label><input class="input" name="ownerName" required maxlength="40"/></div>
      <div class="field"><label>Owner's mobile (they sign in with it)</label><div class="phone-wrap"><span>+91</span><input name="ownerPhone" required inputmode="numeric" maxlength="10"/></div></div>
      ${PW_INPUT('password', 'First password (tell the owner)', true)}
      <button class="btn block mt8" type="submit">${ic('plus', 'sm')} Add salon</button>
    </form></div>`;
}
function adminAddArtistHTML() {
  return `<div class="card mt16"><h3 style="font-size:17px;font-weight:800">Add an independent artist</h3>
    <p class="hint" style="margin:4px 0 14px">For a bride or groom stylist or a mehendi artist who works on their own. A salon's own stylists are marked as artists by the salon owner (My Salon → the barber → Wedding artist). The artist signs in under "I own or work at a salon" with this mobile and first password.</p>
    ${artistFormHTML(null, 'adminAddArtist', `<div class="field"><label>Name</label><input class="input" name="name" required maxlength="40"/></div>
      <div class="field"><label>Mobile (they sign in with it)</label><div class="phone-wrap"><span>+91</span><input name="phone" required inputmode="numeric" maxlength="10"/></div></div>
      ${PW_INPUT('password', 'First password (tell the artist)', true)}
      <div class="grid2"><div class="field"><label>City</label><select name="city">${Object.keys(CITIES).map(k => `<option ${k === DEFAULT_CITY ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
        <div class="field"><label>Area</label><input class="input" name="area" maxlength="40" placeholder="e.g. Market Road"/></div></div>`)}</div>`;
}
/** Delete a salon: shows what goes, blocks while customers have upcoming bookings, asks for the name. */
function adminDeleteSheet(d) {
  const s = d.salon, k = d.counts;
  if (!k.upcoming && k.upcomingWeddings) return `<h2>Can't delete ${esc(s.name)} yet</h2>
    <p class="sub">There ${k.upcomingWeddings > 1 ? `are <b>${k.upcomingWeddings}</b> upcoming wedding bookings or requests` : 'is <b>1</b> upcoming wedding booking or request'} for this salon's artists.</p>
    <p class="small">Ask the salon to decline or cancel them first (customers are told). Then delete.</p>
    ${s.approved ? `<button class="btn block mt16" data-act="adminApprove" data-id="${s.id}" data-v="0">Hide ${esc(s.name)} now</button>` : ''}
    <button class="btn ghost block mt8" data-act="closeSheet">Close</button>`;
  if (k.upcoming) return `<h2>Can't delete ${esc(s.name)} yet</h2>
    <p class="sub">Customers have <b>${k.upcoming}</b> upcoming booking${k.upcoming > 1 ? 's' : ''} or waiting request${k.upcoming > 1 ? 's' : ''} here.</p>
    <p class="small">${s.approved ? 'Hide the salon first so no new bookings come in. Then a' : 'A'}sk the owner to cancel those bookings (customers are told), or wait until they are done. Then delete.</p>
    ${s.approved ? `<button class="btn block mt16" data-act="adminApprove" data-id="${s.id}" data-v="0">Hide ${esc(s.name)} now</button>` : ''}
    <button class="btn ghost block mt8" data-act="closeSheet">Close</button>`;
  return `<h2>Delete ${esc(s.name)}?</h2>
    <p class="sub">This removes the salon for good. It can't be undone.</p>
    <div class="summary">
      <div class="ln"><span>Bookings (all, incl. history)</span><b>${k.bookings}</b></div>
      ${k.weddings ? `<div class="ln"><span>Wedding bookings</span><b>${k.weddings}</b></div>` : ''}
      <div class="ln"><span>Barbers · services</span><b>${k.barbers} · ${k.services}</b></div>
      <div class="ln"><span>Reviews</span><b>${k.ratings}</b></div>
      <div class="ln"><span>Customers who added it</span><b>${d.customers}</b></div>
    </div>
    <p class="small">Also deleted: time off, photo and the salon code ${esc(s.code)}. The owner's account (+91 ${esc(d.owner.phone)}) and the barbers' accounts stay, without a salon. If you only want it off Ykyoo for now, use <b>Hide</b> instead.</p>
    <form data-form="adminDeleteSalon" data-id="${s.id}" class="mt16">
      <div class="field"><label>Type the salon's name to confirm: <b>${esc(s.name)}</b></label><input class="input" name="confirmName" autocomplete="off" required/></div>
      <button class="btn danger block" type="submit">Delete ${esc(s.name)} for good</button></form>`;
}
function adminSalonSheet(d) {
  const s = d.salon, o = d.owner;
  return `<h2>${esc(s.name)}</h2><p class="sub">${esc(s.address)}, ${esc(s.city)} · code <b>${esc(s.code)}</b> · ${s.approved ? 'Live' : 'Hidden'}</p>
    <div class="summary">
      <div class="ln"><span>Owner</span><b>${esc(o.name)} · +91 ${esc(o.phone)}</b></div>
      <div class="ln"><span>Owner signed in</span><b>${o.signedIn ? 'Yes' : 'Not yet'}</b></div>
      <div class="ln"><span>Salon phone</span><b>+91 ${esc(s.phone)}</b></div>
      <div class="ln"><span>Hours</span><b>${timeLabel(toMin(s.open))} – ${timeLabel(toMin(s.close))}${s.closedDays.length ? ` · closed ${s.closedDays.map(x => DAYS[x]).join(', ')}` : ''}</b></div>
      <div class="ln"><span>Customers added it</span><b>${d.customers}</b></div>
      <div class="ln"><span>Location</span><b><a href="https://www.google.com/maps?q=${s.lat},${s.lng}" target="_blank" rel="noopener">Open map</a></b></div>
    </div>
    <h3 class="sheet-h">Barbers (${d.barbers.length})</h3>
    ${d.barbers.map(b => `<div class="ln-row"><span>${esc(b.name)}${b.active ? '' : ' (off)'}</span><small>${b.phone ? '+91 ' + esc(b.phone) + (b.hasPin ? ' · login ✓' : ' · no password') : 'no login'}</small></div>`).join('') || '<p class="muted small">None yet</p>'}
    <h3 class="sheet-h">Services (${d.services.length})</h3>
    ${d.services.map(v => `<div class="ln-row"><span>${esc(v.name)}</span><small>${durLabel(v.duration)} · ${inr(v.price)}</small></div>`).join('') || '<p class="muted small">None yet</p>'}
    <h3 class="sheet-h">Latest bookings</h3>
    ${d.bookings.map(b => `<div class="ln-row"><span>${dateLabel(b.date).split(',')[0]} ${timeLabel(b.start)} · ${esc(b.customerName)}</span><small>${esc(b.services.map(v => v.name).join(', '))} · ${inr(b.total)} · ${statusLabel(b.status)}</small></div>`).join('') || '<p class="muted small">No bookings yet</p>'}
    <button class="btn danger block mt24" data-act="adminDeleteSalon" data-id="${s.id}">${ic('x', 'sm')} Delete salon</button>`;
}

function viewSales() {
  const days = st.salesDays; const today = todayKey(); const from = addDays(today, -(days - 1));
  const done = db.staffBookings.filter(b => b.status === 'completed' && b.date >= from && b.date <= today);
  const revenue = done.reduce((a, b) => a + b.total, 0);
  const walkins = done.filter(b => b.source === 'walkin').length;
  const byBarber = {}; const bySvc = {};
  done.forEach(b => {
    (byBarber[b.barberId] ||= { name: b.barberName, n: 0, total: 0 }); byBarber[b.barberId].n++; byBarber[b.barberId].total += b.total;
    b.services.forEach(v => { (bySvc[v.name] ||= { n: 0, total: 0 }); bySvc[v.name].n++; bySvc[v.name].total += v.price; });
  });
  const top = Object.entries(bySvc).sort((a, b) => b[1].total - a[1].total).slice(0, 6);
  const maxB = Math.max(1, ...Object.values(byBarber).map(x => x.total));
  const cancelled = db.staffBookings.filter(b => b.date >= from && b.date <= today && (b.status === 'cancelled' || b.status === 'noshow')).length;
  return `<div class="screen">
    <h1 class="page-title">${isBarber() ? 'My sales' : 'Sales'}</h1>
    <div class="seg">${[[1, 'Today'], [7, '7 days'], [30, '30 days']].map(([d, l]) => `<button class="${days === d ? 'on' : ''}" data-act="salesDays" data-d="${d}">${l}</button>`).join('')}</div>
    <div class="stats" style="margin-top:0">
      <div class="stat hl"><small>Revenue</small><b>${inr(revenue)}</b></div>
      <div class="stat"><small>Services done</small><b>${done.length}</b></div>
      <div class="stat"><small>Walk-ins</small><b>${walkins}</b></div>
      <div class="stat"><small>Cancelled / no-show</small><b>${cancelled}</b></div>
    </div>
    ${isOwner() ? `<div class="section-head"><h2>By barber</h2></div>
      ${Object.keys(byBarber).length ? Object.entries(byBarber).sort((a, b) => b[1].total - a[1].total).map(([id, x]) => `<div class="list-item">${barberAvatar(barberById(id) || { name: x.name }, 'sm')}<div class="grow" style="min-width:0"><h4>${esc(x.name)}</h4><div class="bar"><span style="width:${Math.round(x.total / maxB * 100)}%"></span></div><p>${x.n} service${x.n === 1 ? '' : 's'}</p></div><b>${inr(x.total)}</b></div>`).join('') : '<p class="muted small">No completed services in this period.</p>'}` : ''}
    <div class="section-head"><h2>Top services</h2></div>
    ${top.length ? top.map(([n, x]) => `<div class="list-item"><div class="grow"><h4>${esc(n)}</h4><p>${x.n}×</p></div><b>${inr(x.total)}</b></div>`).join('') : '<p class="muted small">Mark services as finished to see sales here.</p>'}
    <p class="hint center mt16">Sales count services marked as finished. Customers pay at the salon.</p>
  </div>${tabbar('owner', 'sales')}`;
}

/* ---- owner: team, services, details ---- */
/** "Really takes about N min" under a service, from the barbers' Start / Finish taps, with a one-tap fix. */
function timingHint(v) {
  const t = (db.timing || []).find(x => x.serviceId === v.id); if (!t) return '';
  const r = Math.max(5, Math.round(t.median / 5) * 5);
  const by = t.byBarber.map(x => { const b = db.team.find(y => y.id === x.barberId); return b ? `${esc(b.name.split(' ')[0])} ${x.median}` : ''; }).filter(Boolean).join(' · ');
  return `<p class="timing${r !== v.duration ? ' off' : ''}">⏱ Really takes about ${t.median} min (${t.n} done)${by ? ` · ${by} min` : ''}</p>${r !== v.duration ? `<button class="link timing-fix" data-act="useRealTime" data-id="${v.id}" data-min="${r}">Set to ${r} min</button>` : ''}`;
}
/** "Your booking link" – the salon's private link to share with its own customers. */
const inviteUrl = s => `${location.origin}/#/s/${s.inviteToken}`;
function inviteLinkCard(s) {
  if (!cfg.inviteBooking || !s.inviteToken) return '';
  const msg = `Book your next visit at ${s.name} on Ykyoo: open ${location.host} and enter our code ${s.inviteToken} (or tap ${inviteUrl(s)}). Pick a time and we'll confirm it.`;
  return `<div class="card invite-card">
    <h3>Your salon code</h3>
    <div class="salon-code" data-act="copyInvite">${s.inviteToken.split('').map(ch => `<span>${ch}</span>`).join('')}</div>
    <p class="hint" style="margin:10px 0 0">Tell customers: <b>open ${esc(location.host)} → "Book with your salon's code"</b> and type this code. Write it on your counter or mirror. They pick a time and send a request; you accept or reject it here.${s.approved === false ? ' <b>It starts working once Ykyoo approves your salon.</b>' : ''}</p>
    <div class="grid2 mt12"><button class="btn white" data-act="copyInvite">${ic('copy', 'sm')} Copy code</button><a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">${ic('send', 'sm')} Share</a></div>
    <button class="link block mt12" data-act="newInvite">Change the code</button>
  </div>`;
}
function viewOwnerManage() {
  const s = staffSalon();
  const tab = st.oTab;
  const svcAll = db.services.filter(v => v.salonId === s.id);
  let body = '';
  if (tab === 'barbers') {
    const list = db.team;
    body = list.length ? list.map(b => { const r = barberRating(b.id); return `<div class="list-item ${b.active ? '' : 'inactive'}">${barberAvatar(b, 'sm')}<div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(b.name)}</h4><p class="ellipsis">${b.serviceIds.length}/${svcAll.length} services${b.exp ? ` · ${b.exp} yrs` : ''}</p><p>${r.n ? `⭐ ${r.avg.toFixed(1)} (${r.n})` : 'No ratings yet'} · ${b.phone ? (b.hasPin ? '<span class="ok-text">App login ✓</span>' : '<span class="warn-text">No password yet</span>') : '<span class="muted">No login</span>'}</p></div><button class="switch ${b.active ? 'on' : ''}" data-act="toggleBarber" data-id="${b.id}" title="Available for booking"></button><button class="mini-btn" data-act="barberForm" data-id="${b.id}">${ic('edit', 'sm')}</button></div>`; }).join('')
      : `<div class="empty"><div class="e">💇‍♂️</div><h3>No barbers yet</h3><p>Add your team so customers can pick their favourite.</p><button class="btn mt16" data-act="barberForm">${ic('plus', 'sm')} Add barber</button></div>`;
  } else if (tab === 'services') {
    const cats = [...new Set(svcAll.map(v => v.category))];
    body = svcAll.length ? cats.map(c => `<div class="svc-group"><h3>${esc(c)}</h3>${svcAll.filter(v => v.category === c).map(v => { const by = db.team.filter(b => b.serviceIds.includes(v.id)); return `<div class="list-item"><div class="grow" style="min-width:0"><h4 class="ellipsis">${esc(v.name)}</h4><p>${durLabel(v.duration)} · ${by.length ? `by ${by.map(b => esc(b.name.split(' ')[0])).join(', ')}` : '<span style="color:var(--danger)">No barber assigned</span>'}</p>${timingHint(v)}</div><b>${inr(v.price)}</b><button class="mini-btn" data-act="serviceForm" data-id="${v.id}">${ic('edit', 'sm')}</button></div>`; }).join('')}</div>`).join('')
 + `<p class="hint mt16">⏱ Ask your barbers to tap <b>Start</b> and <b>Finish</b> for every customer. After 5 finished jobs of a service, you'll see here how long it really takes, and customers get times that match.</p>`
      : `<div class="empty"><div class="e">🧴</div><h3>No services yet</h3><p>Add services with price and duration.</p><button class="btn mt16" data-act="serviceForm">${ic('plus', 'sm')} Add service</button></div>`;
  } else {
    body = `${inviteLinkCard(s)}<div class="card">${salonForm(s)}</div>`;
  }
  return `<div class="screen">
    <h1 class="page-title">My salon</h1>
    <div class="seg">${[['barbers', 'Barbers'], ['services', 'Services'], ['details', 'Details']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="oTab" data-t="${k}">${l}</button>`).join('')}</div>
    ${body}
  </div>
  ${tab !== 'details' ? `<button class="fab" data-act="${tab === 'barbers' ? 'barberForm' : 'serviceForm'}" aria-label="Add">${ic('plus')}</button>` : ''}
  ${tabbar('owner', 'manage')}`;
}
function photoPicker(b, act = 'pickPhoto') {
  const preview = st.pendingPhoto !== undefined ? (st.pendingPhoto ? { name: b?.name, photo: st.pendingPhoto } : { name: b?.name || '?' }) : b;
  return `<div class="photo-pick">
    <label>${barberAvatar(preview || { name: '?' }, 'lg')}<span class="cam">${ic('camera', 'sm')}</span><input type="file" accept="image/*" data-change="${act}" hidden /></label>
    <div><b>Profile photo</b><p class="hint" style="margin-top:2px">Customers see this when choosing a barber.</p>
    ${(preview && preview.photo) ? `<button type="button" class="link" style="font-size:13px;color:var(--danger)" data-act="${act === 'selfPhoto' ? 'removeSelfPhoto' : 'removePhoto'}">Remove photo</button>` : ''}</div>
  </div>`;
}
function barberFormSheet(b) {
  const s = staffSalon();
  const svcs = db.services.filter(v => v.salonId === s.id);
  const on = id => b ? b.serviceIds.includes(id) : true;
  return `<h2>${b ? 'Edit barber' : 'Add barber'}</h2><p class="sub">Customers will see this profile while booking.</p>
  <form data-form="barber" data-id="${b?.id || ''}">
    <div id="photoBox">${photoPicker(b)}</div>
    <div class="field mt16"><label>Full name</label><input class="input" name="name" required maxlength="40" value="${esc(b?.name || '')}" placeholder="e.g. Ravi Kumar"/></div>
    <div class="grid2">
      <div class="field"><label>Speciality</label><input class="input" name="specialty" maxlength="40" value="${esc(b?.specialty || '')}" placeholder="e.g. Fades"/></div>
      <div class="field"><label>Experience (yrs)</label><input class="input" name="exp" type="number" min="0" max="60" value="${b?.exp ?? ''}" placeholder="5"/></div>
    </div>
    <div class="field"><label>Barber's mobile (for their app login)</label><div class="phone-wrap"><span>+91</span><input name="phone" inputmode="numeric" maxlength="10" value="${esc(b?.phone || '')}" placeholder="Optional"/></div><div class="hint">They sign in under “I own or work at a salon” with this number and a password you set (then their own PIN), and see only their own bookings & sales.</div>
      ${b?.phone ? `<button type="button" class="btn ghost block mt8" data-act="barberPw" data-id="${b.id}">🔑 ${b.hasPin ? 'Reset password' : 'Set password for app login'}</button>` : ''}</div>
    <div class="field"><label class="row between">Services this barber does <button type="button" class="link" style="font-size:12px" data-act="toggleAllChecks">Select all</button></label>
      <div class="check-list">${svcs.map(v => `<label class="check"><input type="checkbox" name="serviceIds" value="${v.id}" ${on(v.id) ? 'checked' : ''}/><span>${esc(v.name)}</span><small>${inr(v.price)}</small></label>`).join('') || '<p class="hint">Add services first – you can assign them here later.</p>'}</div></div>
    ${b ? barberArtistHTML(b) : ''}
    <button class="btn block" type="submit">${b ? 'Save' : 'Add barber'}</button>
    ${b ? `<button type="button" class="btn danger block mt8" data-act="deleteBarber" data-id="${b.id}">${ic('trash', 'sm')} Remove barber</button>` : ''}
  </form>`;
}
/** Owner: mark a barber/stylist as a wedding artist (bride, groom or mehendi; ladies or gents). */
function barberArtistHTML(b) {
  const a = art.me?.artists.find(x => x.barberId === b.id);
  const on = !!(a && a.active);
  return `<div class="card" style="background:var(--primary-soft);box-shadow:none">
    <label class="check" style="background:none;padding:0"><input type="checkbox" name="artistOn" ${on ? 'checked' : ''}/><span><b>Wedding artist</b> – customers can book ${esc(b.name.split(' ')[0])} for a full day</span></label>
    <div class="grid2 mt12"><div class="field"><label>Works as</label><select name="artistService">${Object.entries(ART_SERVICE).map(([k, l]) => `<option value="${k}" ${a?.service === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>For</label><select name="artistGender"><option value="ladies" ${a?.gender !== 'gents' ? 'selected' : ''}>Ladies</option><option value="gents" ${a?.gender === 'gents' ? 'selected' : ''}>Gents</option></select></div></div>
    <div class="field"><label>Price from (₹ a day)</label><input class="input" name="artistPrice" type="number" min="0" max="1000000" value="${a?.priceFrom || ''}" placeholder="e.g. 15000"/></div>
    <div class="field" style="margin-bottom:0"><label>About</label><textarea class="input" name="artistAbout" rows="2" maxlength="400">${esc(a?.about || '')}</textarea></div>
  </div>`;
}
function serviceFormSheet(v) {
  const s = staffSalon();
  const svcAll = db.services.filter(x => x.salonId === s.id);
  const cats = [...new Set([...svcAll.map(x => x.category), 'Hair', 'Beard', 'Skin', 'Spa', 'Nails', 'Colour', 'Combo'])];
  const on = b => v ? b.serviceIds.includes(v.id) : b.active;
  return `<h2>${v ? 'Edit service' : 'Add service'}</h2><p class="sub">Duration is used to calculate free time slots.</p>
  <form data-form="service" data-id="${v?.id || ''}">
    <div class="field"><label>Service name</label><input class="input" name="name" required maxlength="40" value="${esc(v?.name || '')}" placeholder="e.g. Haircut"/></div>
    <div class="field"><label>Category</label><input class="input" name="category" list="cats" required maxlength="20" value="${esc(v?.category || 'Hair')}"/><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
    <div class="grid2">
      <div class="field"><label>Price (₹)</label><input class="input" name="price" type="number" min="0" max="100000" required value="${v?.price ?? ''}" placeholder="300"/></div>
      <div class="field"><label>Duration</label><select name="duration">${[10, 15, 20, 30, 40, 45, 50, 60, 75, 90, 120, 150, 180].map(m => `<option value="${m}" ${(v?.duration ?? 30) === m ? 'selected' : ''}>${durLabel(m)}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label class="row between">Who does this service? <button type="button" class="link" style="font-size:12px" data-act="toggleAllChecks">Select all</button></label>
      <div class="check-list">${db.team.map(b => `<label class="check"><input type="checkbox" name="barberIds" value="${b.id}" ${on(b) ? 'checked' : ''}/>${barberAvatar(b, 'xxs')}<span>${esc(b.name)}</span>${b.active ? '' : '<small>hidden</small>'}</label>`).join('') || '<p class="hint">Add barbers first.</p>'}</div></div>
    <button class="btn block" type="submit">${v ? 'Save' : 'Add service'}</button>
    ${v ? `<button type="button" class="btn danger block mt8" data-act="deleteService" data-id="${v.id}">${ic('trash', 'sm')} Delete service</button>` : ''}
  </form>`;
}

function viewStaffProfile() {
  const s = staffSalon(); const u = ui.user; const me = myBarber();
  const reviews = db.ratings.filter(r => r.salonId === s.id && r.comment && (!me || r.barberId === me.id)).slice(0, 5);
  return `<div class="screen">
    <h1 class="page-title">Profile</h1>
    <div class="card">
      ${me ? `<div id="photoBox">${photoPicker(me, 'selfPhoto')}</div><div class="mt16"><h2 style="font-size:20px;font-weight:800">${esc(me.name)}</h2><p class="muted small">+91 ${esc(u.phone)} · Barber at ${esc(s.name)}</p>${ratingHTML(barberRating(me.id), true)}</div>`
        : `<div class="profile-head no-avatar"><div><h2>${esc(u.name || 'Salon owner')}</h2><p class="muted small">+91 ${esc(u.phone)}</p><p class="muted xs mt8">Owner · ${esc(s.name)}</p></div></div>`}
    </div>
    <div class="card" style="padding:4px 16px">
      ${me ? `<button class="menu-item" data-act="openNotes"><span class="mi">${ic('bell', 'sm')}</span><span class="grow">Notifications${unreadCount() ? ` (${unreadCount()} new)` : ''}</span>${ic('right', 'sm')}</button>${alertsMenuItem()}` : ''}
      <button class="menu-item" data-act="changePin"><span class="mi">🔢</span><span class="grow">Change PIN</span>${ic('right', 'sm')}</button>
      <button class="menu-item" data-act="changePassword"><span class="mi">🔑</span><span class="grow">Change password</span>${ic('right', 'sm')}</button>
      ${ui.isAdmin ? `<button class="menu-item" data-act="go" data-href="#/admin"><span class="mi">🛡️</span><span class="grow">Ykyoo admin</span>${ic('right', 'sm')}</button>` : ''}
      ${cfg.customersOpen ? `<button class="menu-item" data-act="go" data-href="#/c/salon/${s.id}" data-mode-switch="customer"><span class="mi">👀</span><span class="grow">See salon as a customer</span>${ic('right', 'sm')}</button>` : ''}
      ${legalMenuItems()}
      <button class="menu-item red" data-act="ownerLogout"><span class="mi">${ic('logout', 'sm')}</span><span class="grow">Sign out</span></button>
    </div>
    ${reviews.length ? `<div class="section-head"><h2>Latest reviews</h2></div>${reviews.map(reviewHTML).join('')}` : ''}
    ${deleteAccountLink()}
  </div>${tabbar('owner', 'profile')}`;
}

function viewNotFound() {
  return `<div class="screen"><div class="empty"><div class="e">🤷</div><h3>Page not found</h3><button class="btn mt16" data-act="go" data-href="#/">Go home</button></div></div>`;
}

/* ---------------- image helper: square-crop & shrink before upload ---------------- */
function resizeImage(file, size = 360, height = size) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) return reject(new Error('Please choose an image'));
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const ratio = size / height;                                   // crop the middle to the wanted shape
      const sw = Math.min(img.width, img.height * ratio), sh = sw / ratio;
      const c = document.createElement('canvas'); c.width = size; c.height = height;
      c.getContext('2d').drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, size, height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this image')); };
    img.src = url;
  });
}

/* =========================================================
   Router
   ========================================================= */
let lastPath = null;
function render() {
  const path = location.hash.replace(/^#/, '') || '/';
  const [, side, page, id] = path.split('/');
  let html;

  if (!side) {
    if (ui.mode === 'customer' && !cfg.customersOpen) { ui.mode = null; saveUI(); }
    if (ui.mode === 'customer') return go('#/c/explore');
    if (ui.mode === 'owner') return go('#/o/dashboard');
    if (cfg.inviteBooking && !cfg.customersOpen) return go('#/k');   // ykyoo.in opens on the customer home
    if (ui.mode === 'k' && cfg.inviteBooking) return go('#/k');
    html = viewLanding();
  } else if (side === 'c') {
    if (!cfg.customersOpen) { if (ui.mode === 'customer') { ui.mode = null; saveUI(); } return go('#/'); }   // Phase 1: shops only
    if (ui.mode !== 'customer') { ui.mode = 'customer'; saveUI(); }
    if (!ui.loc) { ui.loc = { ...CITIES[DEFAULT_CITY], label: DEFAULT_CITY, approx: true }; saveUI(); }
    html = ({
      explore: () => viewExplore(), salon: () => viewSalon(id), book: () => viewBook(id),
      success: () => viewSuccess(id), bookings: () => viewBookings(), profile: () => viewCustomerProfile(),
    }[page] || viewNotFound)();
  } else if (side === 'o') {
    if (ui.mode !== 'owner') { ui.mode = 'owner'; saveUI(); }
    if (!ui.user) { if (page !== 'login') return go('#/o/login'); html = viewOwnerLogin(); }
    else if (!ui.user.phone) html = viewEmailOnShop();     // signed in as an email customer (invite link)
    else if (ui.user.mustChangePassword || page === 'newpw') { if (!ui.user.mustChangePassword) return go('#/o/dashboard'); if (page !== 'newpw') return go('#/o/newpw'); html = viewNewPassword(); }
    else if (page === 'setpin') html = viewSetPin();
    else if (!ui.role || !staffSalon()) {
      if (ui.artistId) html = viewArtistHome();                 // independent wedding artist (no salon)
      else if (ui.isAdmin) return go('#/admin');                     // Ykyoo team without a salon of their own
      else if (!cfg.selfSignup) { if (page !== 'nosalon') return go('#/o/nosalon'); html = viewNoSalon(); }   // salons are added by Ykyoo
      else { if (page !== 'setup') return go('#/o/setup'); html = viewOwnerSetup(); }
    }
    else {
      const v = { dashboard: viewStaffDashboard, sales: viewSales, profile: viewStaffProfile, ...(isOwner() ? { manage: viewOwnerManage } : {}) }[page];
      if (!v) return go('#/o/dashboard');
      html = v();
    }
  } else if (side === 's' || side === 'k') {   // customer app (Phase 1.5): only the salons the customer added by code
    if (!cfg.inviteBooking) html = viewInviteGone();
    else if (side === 's') {                     // #/s/<code>: add that salon (after signing in)
      my.pendingCode = String(page || '').replace(/[\s-]/g, '') || null;
      ui.mode = 'k'; saveUI();
      return go('#/k');
    } else {
      if (ui.mode !== 'k') { ui.mode = 'k'; saveUI(); }
      if (!ui.loc) { ui.loc = { ...CITIES[DEFAULT_CITY], label: DEFAULT_CITY, approx: true }; saveUI(); }
      if (my.pendingCode) {
        const code = my.pendingCode; my.pendingCode = null;
        addSalonCode(code).then(s => { toast(`${s.name} added`); go('#/k/salon/' + s.id); }).catch(e => { toast(e.message); render(); });
        html = viewInviteLoading();
      } else if (!my.loaded) { loadMySalons().then(render).catch(e => toast(e.message)); html = viewInviteLoading(); }
      else if (!page) html = viewMySalons();
      else if (page === 'bookings') html = viewInviteBookings();
      else if (page === 'profile') html = viewInviteProfile();
      else if (page === 'mine') return go('#/k/bookings');   // old address
      else if (page === 'wedding') html = viewArtistList(id);
      else if (page === 'artist') html = viewArtistProfile(id);
      else if (page === 'signin') html = (ui.user && token) ? (go('#/k'), viewInviteLoading()) : viewCustomerSignIn();
      else if (page === 'req') { if (!ui.user || !token) return go('#/k/bookings'); html = viewInviteRequest(id); }
      else if ((page === 'salon' || page === 'book') && my.salons.some(d => d.salon.id === id)) html = page === 'book' ? viewBook(id) : viewSalon(id);
      else return go('#/k');
    }
  } else if (side === 'admin') {
    if (!ui.user || !ui.isAdmin) return go('#/');
    html = viewAdmin();
    if (!adminData.loading && !adminData.at) loadAdmin();
  } else html = viewNotFound();

  $('#app').innerHTML = (/class="(landing|splash)"/.test(html) ? '' : brandBar(side)) + html;
  if (path !== lastPath) { window.scrollTo(0, 0); closeSheet(); lastPath = path; }
  if (side === 'c' && page === 'explore' && !ui.askedLoc) { ui.askedLoc = true; saveUI(); A.locate(null, null, true); }
}
window.addEventListener('hashchange', () => { st.pendingSalonPhoto = undefined; render(); });
async function reload() { await refreshAll(); render(); }
async function afterLogin(r) {
  setSession(r); auth.mode = null;
  await Promise.all([loadMine(), loadStaff(), loadNotifications(false), syncPush(), loadMySalons(), loadArtistMe()]);
}

/* =========================================================
   Actions (may be async – errors are shown as toasts)
   ========================================================= */
const A = {
  deleteAccount: async () => {
    if (isOwner()) return alert('You own a salon on Ykyoo. Please contact Ykyoo support to close it or hand it over first, then you can delete your account.');
    const n = db.mine.filter(b => (b.status === 'requested' && b.holdUntil > Date.now()) || (b.status === 'confirmed' && !isPast(b) && !isRunning(b))).length
      + [...art.mine, ...(ui.artistId && art.me ? art.me.bookings : [])].filter(b => ['requested', 'accepted'].includes(b.status) && b.date >= todayKey()).length;
    if (!confirm(`Delete your Ykyoo account?

${n ? `Your ${n} upcoming booking${n > 1 ? 's' : ''} and request${n > 1 ? 's' : ''} will be cancelled. ` : ''}Your name, ${ui.user?.email ? 'email, ' : ''}mobile number and saved salons will be removed and you'll be signed out. This can't be undone.`)) return;
    await dropPush();
    await api('/me', { method: 'DELETE' });
    setToken(null); clearUser(); auth.mode = null; seenNotes.clear();
    ui.mode = null; saveUI(); localStorage.removeItem(CONTACT_KEY);
    await refreshAll(); go('#/'); render(); toast('Your account has been deleted');
  },
  adminRefresh: () => { adminData.at = 0; adminCust.at = 0; render(); },
  aTab: el => { st.aTab = el.dataset.t; render(); },
  adminSalon: async el => { const d = await api('/admin/salons/' + el.dataset.id); openSheet(adminSalonSheet(d)); },
  adminDeleteSalon: async el => { const d = await api('/admin/salons/' + el.dataset.id); openSheet(adminDeleteSheet(d)); },
  adminSignOut: async () => { if (!confirm('Sign out?')) return; await logout(); go('#/o/login'); render(); },
  adminApprove: async el => {
    const on = el.dataset.v === '1';
    const s = adminData.salons.find(x => x.id === el.dataset.id);
    if (!on && !confirm(`Hide ${s.name}? Customers won't see it until you approve it again.`)) return;
    closeSheet();
    await api(`/admin/salons/${el.dataset.id}/approve`, { method: 'POST', body: { approved: on } });
    toast(on ? `${s.name} is live` : `${s.name} hidden`);
    await loadPublic(); await loadAdmin();
  },
  go: el => go(el.dataset.href),
  back: () => { if (history.length > 1) history.back(); else go('#/'); },
  closeSheet,
  setMode: el => {
    const m = el.dataset.mode || null; ui.mode = m; saveUI();
    go(m === 'customer' ? '#/c/explore' : m === 'owner' ? '#/o/dashboard' : m === 'k' ? '#/k' : '#/');
  },
  filter: el => { st.filter = el.dataset.f; if (st.filter === 'near' && (!ui.loc || ui.loc.approx)) toast('Showing within 5 km of ' + (ui.loc?.label || 'you')); render(); },
  openLocation: () => openSheet(locationSheet()),
  pickCity: el => { const c = el.dataset.c; ui.loc = { ...CITIES[c], label: c, approx: true }; saveUI(); closeSheet(); render(); toast(`Showing salons in ${c}`); },
  locate: (el, e, silent) => {
    if (!navigator.geolocation) { if (!silent) toast('Location not supported on this device'); return; }
    if (!silent) toast('Finding your location…');
    navigator.geolocation.getCurrentPosition(p => {
      const loc = { lat: p.coords.latitude, lng: p.coords.longitude };
      const city = Object.entries(CITIES).map(([n, c]) => [n, haversine(loc, c)]).sort((a, b) => a[1] - b[1])[0];
      ui.loc = { ...loc, label: city[1] < 40 ? `Near ${city[0]}` : 'Current location' }; saveUI();
      closeSheet(); render(); toast('📍 Showing salons nearest to you');
    }, () => { if (!silent) { toast('Couldn’t get location – please pick your city'); openSheet(locationSheet()); } }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
  },
  quickBook: (el, e) => { e.stopPropagation(); go('#/c/book/' + el.dataset.id); },
  share: async el => {
    const s = salonById(el.dataset.id); const url = location.href;
    try { if (navigator.share) await navigator.share({ title: s.name, text: `Book a slot at ${s.name} on Ykyoo`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (err) { /* cancelled */ }
  },
  toggleSvc: el => {
    const v = svcById(el.dataset.id); const c = cartOf(v.salonId);
    const i = c.indexOf(v.id); if (i >= 0) c.splice(i, 1); else c.push(v.id);
    const b = st.book;
    if (b.salonId === v.salonId && b.barberId !== 'any') {
      const br = barberById(b.barberId);
      if (br && !offersAll(br, c)) { b.barberId = 'any'; toast(`${br.name.split(' ')[0]} doesn't do ${v.name} – showing any stylist`); }
    }
    render();
  },
  barberSheet: el => openSheet(barberSheet(barberById(el.dataset.id))),
  bookWith: el => {
    const b = barberById(el.dataset.id);
    const c = cartOf(b.salonId); for (let i = c.length - 1; i >= 0; i--) if (!b.serviceIds.includes(c[i])) c.splice(i, 1);
    st.book = { salonId: b.salonId, barberId: b.id, date: null, start: null };
    closeSheet(); go('#/c/book/' + b.salonId);
  },
  pickBarber: el => { st.book.barberId = el.dataset.id; st.book.start = null; render(); },
  pickDate: el => { st.book.date = el.dataset.d; st.book.start = null; render(); },
  pickSlot: el => { st.book.start = +el.dataset.t; render(); },
  nextFree: () => {
    const s = salonById(st.book.salonId); const c = cartTotals(s.id);
    const ns = nextSlot(s, c.duration, st.book.barberId, c.ids);
    if (ns) { st.book.date = ns.date; st.book.start = null; render(); } else toast('No free slots in the next 2 weeks');
  },
  openConfirm: () => openSheet(confirmSheet()),
  switchAccount: async () => { await logout(); openSheet(confirmSheet()); },
  signIn: () => {
    startAuth({ after: async () => { closeSheet(); render(); toast(`Welcome${ui.user.name ? ', ' + ui.user.name.split(' ')[0] : ''}!`); } });
    openSheet(`<h2>Sign in</h2><p class="sub">Use your mobile number to see and manage your bookings.</p><div id="authBox">${authHTML()}</div>`);
  },
  authEdit: () => { auth.step = 'phone'; auth.devCode = null; rerenderAuth(); },
  authResend: async () => {
    const r = await api('/auth/otp', { method: 'POST', body: { phone: auth.phone } });
    auth.devCode = r.devCode || null; rerenderAuth(); toast('New OTP sent');
  },
  openNotes: async () => {
    openSheet(notesSheet());
    if (unreadCount()) { await api('/notifications/read', { method: 'POST' }); db.notifications.forEach(n => { n.read = true; }); render(); }
  },
  enableAlerts: async () => {
    if (await enablePush()) { toast('🔔 Phone alerts are on'); api('/push/test', { method: 'POST' }).catch(() => {}); }
    if ($('#sheetRoot').innerHTML && !$('.steps-list')) openSheet(notesSheet());
    render();
  },
  testAlerts: async () => { const r = await api('/push/test', { method: 'POST' }); toast(r.sent ? 'Test alert sent – check your notifications' : 'Alerts are off on this phone'); },
  iosHelp: () => openSheet(iosInstallSheet()),
  bkTab: el => { st.bkTab = el.dataset.t; render(); },
  cancelBk: async el => {
    const b = findBooking(el.dataset.id);
    if (!confirm(`Cancel your booking at ${b.salonName} on ${dateLabel(b.date)}, ${timeLabel(b.start)}?`)) return;
    await api(`/bookings/${b.id}/cancel`, { method: 'POST' });
    await reload(); toast('Booking cancelled');
  },
  rebook: el => {
    const b = findBooking(el.dataset.id);
    st.cart[b.salonId] = b.serviceIds.filter(svcById);
    const br = barberById(b.barberId);
    st.book = { salonId: b.salonId, barberId: br?.active && offersAll(br, st.cart[b.salonId]) ? b.barberId : 'any', date: null, start: null };
    go('#/c/book/' + b.salonId);
  },
  rateSheet: el => openSheet(rateSheet(findBooking(el.dataset.id))),
  star: el => {
    st.star = +el.dataset.n;
    document.querySelectorAll('.star-pick button').forEach((b, i) => b.classList.toggle('on', i < st.star));
    $('#starLabel').textContent = ['', 'Poor 😞', 'Okay 😐', 'Good 🙂', 'Great 😄', 'Excellent 🤩'][st.star];
  },
  tag: el => {
    el.classList.toggle('on');
    const ta = el.closest('form').comment;
    const tags = [...el.parentElement.querySelectorAll('.chip.on')].map(x => x.dataset.t);
    const free = ta.value.split('\n').filter(l => !l.startsWith('👍 ')).join('\n').trim();
    ta.value = (tags.length ? '👍 ' + tags.join(', ') + (free ? '\n' : '') : '') + free;
  },
  customerLogout: async () => { if (!confirm('Sign out of Ykyoo?')) return; await logout(); render(); toast('Signed out'); },

  /* business */
  demoLogin: async el => {
    // test mode only: signs straight in as the demo owner or the demo barber (no OTP, so no OTP limits)
    const v = await api('/auth/demo', { method: 'POST', body: { role: el.dataset.barber ? 'barber' : 'owner' } });
    await afterLogin(v); await loadPublic();
    go('#/o/dashboard'); render();
    toast(isBarber() ? `Signed in as ${ui.user.name} (barber)` : `Signed in as owner of ${staffSalon()?.name}`);
  },
  ownerLogout: async () => { await logout(); go('#/o/login'); },
  bizTab: el => { st.bizTab = el.dataset.t; render(); },
  changePin: () => openSheet(changePinSheet()),
  changePassword: () => openSheet(changePasswordSheet()),
  barberPw: el => openSheet(barberPwSheet(db.team.find(b => b.id === el.dataset.id))),
  adminOwnerPw: el => openSheet(ownerPwSheet(adminData.salons.find(s => s.id === el.dataset.id))),
  usePassword: async () => {
    // "forgot PIN / not you": turn PIN sign-in off on this phone and show the password form
    const d = getDevice(); setDevice(null);
    if (d) api('/auth/device/forget', { method: 'POST', body: { deviceId: d.id, deviceKey: d.key } }).catch(() => {});
    st.usePassword = true; st.bizTab = 'login'; render();
  },
  usePin: () => { st.usePassword = false; render(); },
  skipPin: () => goStaffHome({ role: ui.role, isAdmin: ui.isAdmin }),
  togglePw: el => { const i = el.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; },
  salonLocate: el => {
    if (!navigator.geolocation) return toast('Location not supported');
    toast('Getting location…');
    navigator.geolocation.getCurrentPosition(p => {
      pinSalon(el.closest('form'), p.coords.latitude, p.coords.longitude); toast('📍 Location pinned');
    }, () => toast('Couldn’t get location. We’ll use your city.'), { enableHighAccuracy: true, timeout: 10000 });
  },
  mapLinkUse: async el => {
    const f = el.closest('form'); const text = f.mapLink.value.trim();
    if (!text) return toast('Paste a Google Maps link or coordinates first');
    let c = coordsFromText(text);
    if (!c) {
      if (!/^https?:\/\//i.test(text)) return toast('That doesn’t look like a Maps link or coordinates (e.g. 11.1465, 75.9620)');
      toast('Reading the link…');
      c = await api('/owner/map-link', { method: 'POST', body: { url: text } });
    }
    pinSalon(f, c.lat, c.lng); f.mapLink.value = '';
    toast('📍 Location pinned. Tap “Check on map” to make sure it’s right.');
  },
  openMapsSearch: (el, e) => {
    e?.preventDefault();
    const f = el.closest('form'); const q = [f.name.value, f.address.value, f.area.value, f.city.value].filter(Boolean).join(', ');
    window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q || 'salon'), '_blank', 'noopener');
  },
  removeSalonPhoto: () => { st.pendingSalonPhoto = null; $('#salonPhotoBox').innerHTML = salonPhotoPicker(isOwner() ? staffSalon() : null); },
  useRealTime: async el => {
    const v = svcById(el.dataset.id); const m = Number(el.dataset.min); if (!v || !m) return;
    await api(`/owner/services/${v.id}`, { method: 'PUT', body: { name: v.name, category: v.category, price: v.price, duration: m } });
    await reload(); toast(`${v.name} set to ${m} min. New bookings use this time.`);
  },
  toggleAccepting: async () => {
    const s = staffSalon();
    await api('/owner/salon/accepting', { method: 'POST', body: { accepting: s.accepting === false } });
    await reload(); toast(staffSalon().accepting ? 'Online bookings ON' : 'Online bookings paused');
  },
  oDate: el => { st.oDate = el.dataset.d; render(); },
  oBarber: el => { st.oBarber = el.dataset.id; render(); },
  oView: el => { st.oView = el.dataset.v; render(); },
  acceptReq: async el => {
    await api(`/staff/bookings/${el.dataset.id}/accept`, { method: 'POST' });
    await reload(); const b = db.staffBookings.find(x => x.id === el.dataset.id);
    if (b) openSheet(answeredSheet(b, 'confirmed')); else toast('Booking confirmed');
  },
  rejectReq: el => {
    const b = db.staffBookings.find(x => x.id === el.dataset.id); if (!b) return;
    openSheet(`<h2>Reject this request?</h2><p class="sub">${esc(b.customerName)} · ${dateLabel(b.date)}, ${timeLabel(b.start)}</p>
      <form data-form="rejectReq" data-id="${b.id}"><div class="field"><label>Reason <span class="muted">(optional, the customer sees it)</span></label>
      <input class="input" name="reason" maxlength="120" placeholder="e.g. Fully booked at that time"/></div>
      <button class="btn danger block" type="submit">Reject request</button></form>`);
  },
  copyInvite: async () => {
    const s = staffSalon();
    try { await navigator.clipboard.writeText(s.inviteToken); toast(`Code ${s.inviteToken} copied`); } catch (e) { toast(s.inviteToken); }
  },
  newInvite: async () => {
    if (!confirm('Change your salon code? The old code will stop working – customers who know it will need the new one.')) return;
    const r = await api('/owner/salon/invite', { method: 'POST' });
    const s = staffSalon(); s.inviteToken = r.inviteToken; render(); toast(`New code: ${r.inviteToken}`);
  },
  cancelReq: async el => {
    const b = db.mine.find(x => x.id === el.dataset.id); if (!b) return;
    if (!confirm(b.status === 'requested' ? 'Cancel this request? The time is released.' : `Cancel your booking on ${dateLabel(b.date)}, ${timeLabel(b.start)}?`)) return;
    await api(`/bookings/${b.id}/cancel`, { method: 'POST' });
    await Promise.all([loadMine(), loadMySalons()]); render(); toast(b.status === 'requested' ? 'Request cancelled' : 'Booking cancelled');
  },
  shopSignOut: async () => { await logout(); go('#/o/login'); render(); },
  inviteLogout: async () => { if (!confirm('Sign out?')) return; await logout(); my.salons = []; my.loaded = false; go('#/k'); render(); toast('Signed out'); },
  openCode: () => {
    openSheet(`<h2>Book at my salon</h2><p class="sub">Ask your salon for their 6-digit Ykyoo code. You can look around and pick a time first; we ask you to sign in only when you send the request.</p>${codeBoxHTML('', 'Your salon\'s code')}`);
    setTimeout(() => document.querySelector('#sheetRoot [name=code]')?.focus(), 50);
  },
  artistFilter: el => { if (el.dataset.g) art.gender = el.dataset.g; else art.filter = el.dataset.k; render(); },
  artistDay: el => { art.pick[el.dataset.id] = el.dataset.d; render(); setTimeout(() => document.querySelector('[data-form="artistRequest"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); },
  artistAnswer: async el => {
    if (el.dataset.a === 'decline' && !confirm('Decline this request? The customer is told the day is not available.')) return;
    await api(`/artist/bookings/${el.dataset.id}/${el.dataset.a}`, { method: 'POST' });
    await loadArtistMe(); render(); toast(el.dataset.a === 'accept' ? 'Accepted. The customer is told.' : 'Declined');
  },
  artistDayCancel: el => {
    const b = art.me.bookings.find(x => x.id === el.dataset.id); if (!b) return;
    openSheet(`<h2>Cancel this day?</h2><p class="sub">${esc(b.customerName)} · ${dateLabel(b.date)} · full day</p>
      <p class="small">The customer counts on you for this day. Please call them first${b.customerPhone ? ` on <a href="tel:+91${esc(b.customerPhone)}">+91 ${esc(b.customerPhone)}</a>` : ''}. They're also told in Ykyoo and by email, and the day opens for other bookings.</p>
      <form data-form="artistDayCancel" data-id="${b.id}" class="mt16"><div class="field"><label>Reason <span class="muted">(optional, the customer sees it)</span></label>
      <input class="input" name="reason" maxlength="120" placeholder="e.g. I'm ill"/></div>
      <button class="btn danger block" type="submit">Cancel booking</button></form>
      <button class="btn ghost block mt8" data-act="closeSheet">Keep it</button>`);
  },
  artistActive: async el => { const a = art.me.artists.find(x => x.id === el.dataset.id); await api('/artist/' + a.id, { method: 'PATCH', body: { active: !a.active } }); await loadArtistMe(); render(); },
  artistBookingSheet: el => {
    const b = art.mine.find(x => x.id === el.dataset.id); if (!b) return;
    const canCancel = ['requested', 'accepted'].includes(b.status) && b.date > todayKey();
    openSheet(`<h2>${esc(b.artistName)}</h2><p class="sub">${ART_SERVICE[b.service] || 'Wedding artist'} · ${dateLabel(b.date)} · full day</p>
      <div class="summary"><div class="ln"><span>Status</span><b>${ART_STATUS[b.status] || b.status}</b></div><div class="ln"><span>Booking code</span><b>${b.code}</b></div>${b.note ? `<div class="ln"><span>Your note</span><b>${esc(b.note)}</b></div>` : ''}</div>
      <p class="hint">${b.status === 'requested' ? 'The artist confirms or declines. We tell you either way.' : b.status === 'accepted' ? 'The artist will contact you to plan the day. Pay the artist directly.' : b.status === 'cancelled' && b.cancelledBy === 'artist' ? `Sorry, the artist had to cancel${b.cancelReason ? ` (${esc(b.cancelReason)})` : ''}. Please book another artist or pick another day.` : ''}</p>
      ${canCancel ? `<button class="btn danger block mt16" data-act="artistCancel" data-id="${b.id}">${b.status === 'requested' ? 'Cancel request' : 'Cancel booking'}</button>` : ''}
      <button class="btn ghost block mt8" data-act="go" data-href="#/k/artist/${b.artistId}">See artist</button>`);
  },
  artistCancel: async el => {
    if (!confirm('Cancel this booking? The artist is told.')) return;
    await api(`/artist-bookings/${el.dataset.id}/cancel`, { method: 'POST' });
    closeSheet(); await loadMine(); render(); toast('Cancelled');
  },
  removeSalon: async (el, e) => {
    e?.stopPropagation();
    const s = salonById(el.dataset.id); if (!s || !confirm(`Remove ${s.name} from your salons? You can add it again with its code.`)) return;
    if (!token || !ui.user) { saveGuestCodes(guestCodes().filter(g => g.id !== s.id)); my.salons = my.salons.filter(d => d.salon.id !== s.id); return render(); }
    await api(`/my/salons/${s.id}`, { method: 'DELETE' });
    my.salons = my.salons.filter(d => d.salon.id !== s.id); render();
  },
  eauthEdit: () => { eauth.step = 'email'; rerenderEauth(); },
  eauthResend: async () => { const r = await api('/auth/email/start', { method: 'POST', body: { email: eauth.email } }); eauth.devCode = r.devCode || null; rerenderEauth(); toast('New code sent'); },
  calToggle: el => { const c = calState[el.dataset.k]; c.open = !c.open; if (c.open) c.month = c.value.slice(0, 7); rerenderCal(el.dataset.k); },
  calMonth: el => {
    const c = calState[el.dataset.k]; const [y, m] = c.month.split('-').map(Number);
    const d = new Date(y, m - 1 + Number(el.dataset.d), 1); c.month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; rerenderCal(el.dataset.k);
  },
  calPick: el => {
    const k = el.dataset.k, c = calState[k]; c.value = el.dataset.v; c.open = false; rerenderCal(k);
    CAL_PICK[c.onPick || k]?.(c.value);
  },
  timeOffSheet: () => {
    delete calState.toFrom; delete calState.toUntil;
    to.kind = 'leave'; to.barberId = isOwner() && st.oBarber !== 'all' ? st.oBarber : null;
    if (isOwner() && !db.team.some(b => b.active)) return toast('Add a barber first');
    openSheet(`<h2>Time off</h2><p class="sub">Leave, a blocked time, leaving early, coming late or a part shift. Only ${isOwner() ? 'that barber' : 'you'} will be blocked.</p><div id="toBox">${timeOffHTML()}</div>`);
  },
  toKind: el => { const f = el.closest('form'); if (f?.barberId) to.barberId = f.barberId.value; to.kind = el.dataset.k; rerenderTimeOff(); },
  delTimeOff: async el => {
    if (!confirm('Remove this time off? Customers will be able to book that time again.')) return;
    const r = await api(`/staff/time-off/${el.dataset.id}`, { method: 'DELETE' });
    db.timeOff = r.timeOff; await reload(); rerenderTimeOff(); toast('Time off removed');
  },
  salesDays: el => { st.salesDays = +el.dataset.d; render(); },
  startBk: async el => {
    const r = await api(`/staff/bookings/${el.dataset.id}/start`, { method: 'POST' });
    await reload(); toast(r.autoFinished ? `✂️ Started · ${r.autoFinished}'s service marked finished` : '✂️ Service started');
  },
  finishBk: async el => {
    const b = findBooking(el.dataset.id);
    await api(`/staff/bookings/${b.id}/finish`, { method: 'POST' });
    await reload(); toast(`✅ Done · ${inr(b.total)} added to sales`);
  },
  oStatus: async el => {
    const b = findBooking(el.dataset.id);
    if (!confirm(`Mark ${b.customerName} as no-show?`)) return;
    await api(`/staff/bookings/${b.id}/status`, { method: 'POST', body: { status: 'noshow' } });
    await reload(); toast('Marked as no-show');
  },
  cancelStaff: el => {
    const b = findBooking(el.dataset.id);
    const reject = el.dataset.reject === '1';
    const tags = reject ? ['Please call the salon to book', 'Fully booked', 'Barber unavailable'] : ['Barber unavailable', 'Salon closing early', 'Emergency', 'Customer asked'];
    openSheet(`<h2>${reject ? 'Reject this booking?' : 'Cancel appointment?'}</h2><p class="sub">${esc(b.customerName)} · ${dateLabel(b.date)}, ${timeLabel(b.start)}</p>
      ${reject ? `<div class="risk-box" style="margin-bottom:14px">In the last 90 days this customer ${riskText(b)}. The slot becomes free for others.</div>` : ''}
      <form data-form="cancelStaff" data-id="${b.id}" data-reject="${reject ? 1 : ''}">
        <div class="quick-tags">${tags.map(t => `<button type="button" class="chip" data-act="reasonTag" data-t="${t}">${t}</button>`).join('')}</div>
        <div class="field"><input class="input" name="reason" maxlength="120" placeholder="Reason (shown to the customer)" value="${reject ? 'Please call the salon to book' : ''}"/></div>
        <p class="hint" style="margin:-6px 0 14px">${b.source === 'online' ? 'The customer gets a notification in the app.' : b.customerPhone ? 'The customer will get an SMS once SMS is set up.' : ''}</p>
        <button class="btn danger block" type="submit">${reject ? 'Reject booking' : 'Cancel appointment'}</button>
      </form>`);
  },
  reasonTag: el => { el.closest('form').reason.value = el.dataset.t; },
  walkinSheet: () => {
    Object.assign(wk, { name: '', phone: '', serviceIds: [], barberId: isBarber() ? ui.barberId : (st.oBarber !== 'all' ? st.oBarber : null), date: todayKey(), start: null });
    openSheet(`<h2>Walk-in / phone booking</h2><p class="sub">Add a customer who came in or called. It blocks the barber's time so online customers can't book it.</p><div id="walkinBox">${walkinHTML()}</div>`);
  },
  wkSvc: el => {
    const i = wk.serviceIds.indexOf(el.dataset.id); if (i >= 0) wk.serviceIds.splice(i, 1); else wk.serviceIds.push(el.dataset.id);
    rerenderWalkin();
  },
  oTab: el => { st.oTab = el.dataset.t; render(); },
  barberForm: el => { st.pendingPhoto = undefined; openSheet(barberFormSheet(el?.dataset?.id ? db.team.find(b => b.id === el.dataset.id) : null)); },
  serviceForm: el => openSheet(serviceFormSheet(el?.dataset?.id ? svcById(el.dataset.id) : null)),
  toggleAllChecks: el => {
    const boxes = [...el.closest('.field').querySelectorAll('input[type=checkbox]')];
    const all = boxes.every(b => b.checked); boxes.forEach(b => { b.checked = !all; });
  },
  removePhoto: el => { st.pendingPhoto = null; const f = el.closest('form'); $('#photoBox').innerHTML = photoPicker(db.team.find(b => b.id === f.dataset.id)); },
  removeSelfPhoto: async () => { await api(`/staff/barbers/${ui.barberId}/photo`, { method: 'PUT', body: { image: null } }); await reload(); toast('Photo removed'); },
  toggleBarber: async el => {
    const b = db.team.find(x => x.id === el.dataset.id);
    await api(`/owner/barbers/${b.id}`, { method: 'PUT', body: { active: !b.active } });
    await reload(); toast(!b.active ? `${b.name} is available for booking` : `${b.name} hidden from booking`);
  },
  deleteBarber: async el => {
    const b = db.team.find(x => x.id === el.dataset.id);
    if (!confirm(`Remove ${b.name}? If they have upcoming bookings they will be hidden instead.`)) return;
    const r = await api(`/owner/barbers/${b.id}`, { method: 'DELETE' });
    closeSheet(); await reload();
    toast(r.deactivated ? `${b.name} has ${r.upcoming} upcoming booking(s) – hidden instead of removed` : 'Barber removed');
  },
  deleteService: async el => {
    const v = svcById(el.dataset.id);
    if (!confirm(`Delete "${v.name}"?`)) return;
    await api(`/owner/services/${v.id}`, { method: 'DELETE' });
    Object.values(st.cart).forEach(c => { const i = c.indexOf(v.id); if (i >= 0) c.splice(i, 1); });
    closeSheet(); await reload(); toast('Service deleted');
  },
  setDayBefore: async () => {
    const on = !(ui.user.reminders?.dayBefore ?? true);
    const r = await api('/me', { method: 'PATCH', body: { dayBefore: on } });
    ui.user = r.user; saveUI(); render(); toast(on ? 'Evening-before reminder on' : 'Evening-before reminder off');
  },
  setRebook: async el => {
    const w = Number(el.dataset.w);
    const r = await api('/me', { method: 'PATCH', body: { rebookWeeks: w } });
    ui.user = r.user; saveUI(); render(); toast(w ? `We'll remind you ${w} weeks after a visit` : 'Book-again reminder off');
  },
};

/* change handlers (selects, file inputs) */
const C = {
  pickPhoto: async el => {
    st.pendingPhoto = await resizeImage(el.files[0]);
    const f = el.closest('form'); $('#photoBox').innerHTML = photoPicker(db.team.find(b => b.id === f.dataset.id) || { name: f.name.value || '?' });
  },
  pickSalonPhoto: async el => {
    const img = await resizeImage(el.files[0], 1200, 675);
    if (img.length * 0.75 > 450 * 1024) return toast('That photo is too detailed to upload. Please try another one.');
    st.pendingSalonPhoto = img;
    $('#salonPhotoBox').innerHTML = salonPhotoPicker(isOwner() ? staffSalon() : null);
  },
  selfPhoto: async el => {
    const img = await resizeImage(el.files[0]);
    await api(`/staff/barbers/${ui.barberId}/photo`, { method: 'PUT', body: { image: img } });
    await reload(); toast('📸 Photo updated');
  },
  wkBarber: el => { wk.barberId = el.value; wk.start = null; rerenderWalkin(); },
  wkDate: el => { wk.date = el.value; wk.start = null; rerenderWalkin(); },
  wkStart: el => { wk.start = el.value; },
};

/* =========================================================
   Forms
   ========================================================= */
const F = {
  pwLogin: async (f, fd) => {
    const phone = cleanPhone(fd.get('phone'));
    if (!validPhone(phone)) return toast('Enter a valid 10-digit mobile number');
    const r = await api('/auth/password', { method: 'POST', body: { phone, password: String(fd.get('password') || '') } });
    st.tempPw = String(fd.get('password') || '');     // to choose their own if Ykyoo set this one
    await afterShopLogin(r);
  },
  pwRegister: async (f, fd) => {
    const name = String(fd.get('name') || '').trim(), phone = cleanPhone(fd.get('phone'));
    if (name.length < 2) return toast('Please enter your name');
    if (!validPhone(phone)) return toast('Enter a valid 10-digit mobile number');
    const password = pwPair(fd); if (!password) return;
    const r = await api('/auth/register', { method: 'POST', body: { name, phone, password } });
    await afterShopLogin(r); toast('Account created');
  },
  pinLogin: async (f, fd) => {
    const d = getDevice(); if (!d) { st.usePassword = true; return render(); }
    try {
      const r = await api('/auth/pin', { method: 'POST', body: { deviceId: d.id, deviceKey: d.key, pin: String(fd.get('pin') || '').trim() } });
      await loadPublic(); await afterLogin(r); goStaffHome(r);
      toast(isBarber() ? `Signed in as ${ui.user.name || 'barber'}` : 'Signed in');
    } catch (e) {
      if (e.status === 401) { setDevice(null); st.usePassword = true; render(); }   // PIN turned off on the server: password needed
      f.pin.value = ''; throw e;
    }
  },
  setPin: async (f, fd) => {
    const pin = pinPair(fd); if (!pin) return;
    const old = getDevice();
    const r = await api('/auth/device', { method: 'POST', body: { pin, deviceId: old && old.userId === ui.user.id ? old.id : undefined } });
    setDevice({ id: r.deviceId, key: r.deviceKey, userId: ui.user.id, phone: ui.user.phone, name: ui.user.name || '' });
    if (f.dataset.sheet) { closeSheet(); toast('PIN changed'); return; }
    toast('PIN saved. Next time just enter your PIN.');
    goStaffHome({ role: ui.role, isAdmin: ui.isAdmin });
  },
  myPassword: async (f, fd) => {
    const password = pwPair(fd); if (!password) return;
    await api('/me/password', { method: 'POST', body: { currentPassword: String(fd.get('currentPw') || ''), password } });
    closeSheet(); toast('Password changed');
  },
  barberPw: async (f, fd) => {
    const password = pwPair(fd); if (!password) return;
    await api(`/owner/barbers/${f.dataset.id}/password`, { method: 'POST', body: { password } });
    closeSheet(); await reload(); toast('Password saved. Tell the barber in person.');
  },
  adminOwnerPw: async (f, fd) => {
    const password = pwPair(fd); if (!password) return;
    await api(`/admin/salons/${f.dataset.id}/owner-password`, { method: 'POST', body: { password } });
    closeSheet(); toast('Owner password reset');
  },

  otpRequest: async (f, fd) => {
    const phone = cleanPhone(fd.get('phone')); const name = String(fd.get('name') ?? '').trim();
    if (auth.askName && name.length < 2) return toast('Please enter your name');
    if (!validPhone(phone)) return toast('Enter a valid 10-digit mobile number');
    auth.phone = phone; auth.name = name;
    const r = await api('/auth/otp', { method: 'POST', body: { phone } });
    auth.devCode = r.devCode || null; auth.step = 'code'; rerenderAuth(); toast('OTP sent to +91 ' + phone);
  },
  otpVerify: async (f, fd) => {
    const code = String(fd.get('code') || '').replace(/\D/g, '');
    if (code.length !== 6) return toast('Enter the 6-digit OTP');
    const r = await api('/auth/verify', { method: 'POST', body: { phone: auth.phone, code, name: auth.name } });
    const after = auth.after;
    await afterLogin(r);
    auth.step = 'phone'; auth.devCode = null;
    if (after) await after(); else { closeSheet(); render(); }
  },
  artistRequest: async (f, fd) => {
    const id = f.dataset.id, date = art.pick[id]; if (!date) return toast('Please pick a day');
    art.note = String(fd.get('note') || '');
    const send = async () => {
      const { booking } = await api('/artist-bookings', { method: 'POST', body: { artistId: id, date, note: art.note, name: ui.user?.name } });
      art.mine.unshift(booking); art.note = ''; delete art.pick[id]; delete art.detail[id];
      closeSheet(); go('#/k/bookings'); toast('Request sent. The artist confirms or declines.');
    };
    if (ui.user && token) return send();
    startEmailAuth({ cta: 'Verify & send request', after: send });
    openSheet(`<h2>Sign in to send your request</h2><p class="sub">We email you a 6-digit code. You only do this once on this phone.</p><div id="eauthBox">${eauthHTML()}</div>`);
  },
  artistProfile: async (f, fd) => {
    await api('/artist/' + f.dataset.id, { method: 'PATCH', body: { service: fd.get('service'), gender: fd.get('gender'), priceFrom: fd.get('priceFrom'), about: fd.get('about') } });
    await loadArtistMe(); render(); toast('Saved');
  },
  adminAddArtist: async (f, fd) => {
    const r = await api('/admin/artists', { method: 'POST', body: { name: fd.get('name'), phone: cleanPhone(fd.get('phone')), password: fd.get('password'), service: fd.get('service'), gender: fd.get('gender'), city: fd.get('city'), area: fd.get('area'), priceFrom: fd.get('priceFrom'), about: fd.get('about') } });
    f.reset(); art.list = null; toast(`${r.artist.name} added. They sign in under "I own or work at a salon".`);
  },
  salonCode: async (f, fd) => {
    const code = String(fd.get('code') || '').replace(/[\s-]/g, '');
    if (!/^\d{6}$/.test(code)) return toast('The salon code has 6 digits, e.g. 482913');
    return addSalonCode(code).then(s => { f.reset(); closeSheet(); toast(`${s.name} added`); if (ui.mode !== 'k') { ui.mode = 'k'; saveUI(); } go('#/k/salon/' + s.id); });
  },
  adminDeleteSalon: async (f, fd) => {
    const r = await api(`/admin/salons/${f.dataset.id}/delete`, { method: 'POST', body: { confirmName: String(fd.get('confirmName') || '').trim() } });
    closeSheet(); adminData.at = 0; adminCust.at = 0; render();
    toast(`${r.deleted.name} deleted`);
  },
  aCustSearch: (f, fd) => { adminCust.q = String(fd.get('q') || '').trim(); adminCust.at = 0; adminCust.list = []; render(); },
  adminAddSalon: async (f, fd) => {
    const body = Object.fromEntries(['salonName', 'type', 'city', 'area', 'ownerName', 'password'].map(k => [k, String(fd.get(k) || '').trim()]));
    body.ownerPhone = cleanPhone(fd.get('ownerPhone'));
    if (!validPhone(body.ownerPhone)) return toast("Enter the owner's 10-digit mobile number");
    const r = await api('/admin/salons', { method: 'POST', body });
    f.reset(); adminData.at = 0; st.aTab = 'salons'; render();
    openSheet(`<h2>${esc(r.salon.name)} added ✅</h2><p class="sub">Send the owner these details (by phone or WhatsApp):</p>
      <div class="summary"><div class="ln"><span>Open</span><b>${esc(location.host)} → I own or work at a salon</b></div>
      <div class="ln"><span>Mobile</span><b>+91 ${esc(body.ownerPhone)}</b></div><div class="ln"><span>First password</span><b>${esc(body.password)}</b></div>
      <div class="ln"><span>Salon code for customers</span><b>${esc(r.salon.code)}</b></div></div>
      <p class="hint">They choose their own password at first sign-in, then add the photo, address, hours, barbers and services.</p>
      <button class="btn block" data-act="closeSheet">Done</button>`);
  },
  firstPassword: async (f, fd) => {
    const pw = pwPair(fd); if (!pw) return;
    const current = st.tempPw || String(fd.get('current') || '');
    if (pw === current) return toast('Please choose a different password from the one Ykyoo gave you');
    await api('/me/password', { method: 'POST', body: { currentPassword: current, password: pw } });
    st.tempPw = null; ui.user.mustChangePassword = false; saveUI();
    toast('Password saved');
    const dev = getDevice();
    if (dev && dev.userId === ui.user.id) goStaffHome({ role: ui.role, isAdmin: ui.isAdmin }); else { go('#/o/setpin'); render(); }
  },
  emailStart: async (f, fd) => {
    eauth.email = String(fd.get('email') || '').trim();
    const r = await api('/auth/email/start', { method: 'POST', body: { email: eauth.email } });
    eauth.step = 'code'; eauth.devCode = r.devCode || null; rerenderEauth();
  },
  emailVerify: async (f, fd) => {
    const code = String(fd.get('code') || '').replace(/\D/g, '');
    if (code.length !== 6) return toast('Enter the 6-digit code from the email');
    eauth.name = String(fd.get('name') || '').trim(); eauth.phone = cleanPhone(fd.get('phone'));
    if (eauth.name.length < 2) return toast('Please enter your name');
    if (!validPhone(eauth.phone)) return toast('Please enter your 10-digit mobile number');
    const r = await api('/auth/email/verify', { method: 'POST', body: { email: eauth.email, code, name: eauth.name, phone: eauth.phone } });
    localStorage.setItem(CONTACT_KEY, JSON.stringify({ email: eauth.email, name: eauth.name, phone: eauth.phone }));
    const after = eauth.after;
    await afterLogin(r);
    eauth.step = 'email'; eauth.devCode = null;
    if (after) await after(); else { closeSheet(); render(); toast(`Welcome, ${eauth.name.split(' ')[0]}`); }
  },
  artistDayCancel: async (f, fd) => {
    await api(`/artist/bookings/${f.dataset.id}/cancel`, { method: 'POST', body: { reason: String(fd.get('reason') || '').trim() } });
    await loadArtistMe(); closeSheet(); render(); toast('Cancelled. The customer is told.');
  },
  rejectReq: async (f, fd) => {
    const id = f.dataset.id;
    await api(`/staff/bookings/${id}/reject`, { method: 'POST', body: { reason: String(fd.get('reason') || '').trim() } });
    await reload(); const b = db.staffBookings.find(x => x.id === id);
    if (b) openSheet(answeredSheet(b, 'rejected')); else { closeSheet(); toast('Request rejected'); }
  },
  confirm: async (f, fd) => {
    const name = String(fd.get('name')).trim();
    if (name.length < 2) return toast('Please enter your name');
    await createBooking(name);
  },
  rate: async f => {
    if (!st.star) return toast('Please tap a star rating');
    await api(`/bookings/${f.dataset.id}/rate`, { method: 'POST', body: { stars: st.star, comment: f.comment.value.trim() } });
    closeSheet(); await reload(); toast('Thanks for your rating! ⭐');
  },
  customerProfile: async (f, fd) => {
    const r = await api('/me', { method: 'PATCH', body: { name: String(fd.get('name')).trim(), ...(fd.has('contactPhone') ? { contactPhone: cleanPhone(fd.get('contactPhone')) } : {}) } });
    ui.user = r.user; saveUI(); render(); toast('Details saved');
  },
  salon: async (f, fd) => {
    if (String(fd.get('mapLink') || '').trim()) return A.mapLinkUse(f.querySelector('[data-act=mapLinkUse]'));   // Enter in the link box: pin it first, don't save yet
    const body = {
      name: fd.get('name'), type: fd.get('type'), city: fd.get('city'), area: fd.get('area'), address: fd.get('address'),
      lat: fd.get('lat'), lng: fd.get('lng'), phone: cleanPhone(fd.get('phone')), open: fd.get('open'), close: fd.get('close'),
      closedDays: fd.getAll('closed').map(Number), about: fd.get('about'), gap: Number(fd.get('gap') || 0),
    };
    const savePhoto = async () => {
      if (st.pendingSalonPhoto === undefined) return;
      await api('/owner/salon/photo', { method: 'PUT', body: { image: st.pendingSalonPhoto } });
      st.pendingSalonPhoto = undefined;
    };
    if (isOwner()) { await api('/owner/salon', { method: 'PUT', body }); await savePhoto(); await reload(); toast('Salon details saved'); }
    else {
      await api('/owner/salon', { method: 'POST', body });
      try { await savePhoto(); } catch (e) { st.pendingSalonPhoto = undefined; toast('Salon created, but the photo didn’t upload: ' + e.message); }
      setSession({ user: ui.user, ...(await api('/me')) });
      await refreshAll(); st.oTab = 'barbers'; toast('🎉 Salon created! Now add your barbers'); go('#/o/manage');
    }
  },
  barber: async (f, fd) => {
    const id = f.dataset.id;
    const phone = cleanPhone(fd.get('phone'));
    if (phone && !validPhone(phone)) return toast('Enter a valid 10-digit mobile number for the barber');
    const body = { name: fd.get('name'), specialty: fd.get('specialty'), exp: fd.get('exp') === '' ? null : Number(fd.get('exp')), phone, serviceIds: fd.getAll('serviceIds') };
    const r = await api(id ? `/owner/barbers/${id}` : '/owner/barbers', { method: id ? 'PUT' : 'POST', body });
    if (st.pendingPhoto !== undefined) await api(`/staff/barbers/${r.barber.id}/photo`, { method: 'PUT', body: { image: st.pendingPhoto } });
    st.pendingPhoto = undefined;
    const wasArtist = !!art.me?.artists.find(x => x.barberId === r.barber.id && x.active);
    if (id && (fd.get('artistOn') || wasArtist)) await api(`/owner/barbers/${r.barber.id}/artist`, { method: 'PUT', body: { on: !!fd.get('artistOn'), service: fd.get('artistService'), gender: fd.get('artistGender'), priceFrom: fd.get('artistPrice'), about: fd.get('artistAbout') } });
    art.list = null;
    closeSheet(); await reload(); toast(id ? 'Barber updated' : `${String(body.name).trim()} added`);
  },
  service: async (f, fd) => {
    const id = f.dataset.id;
    const body = { name: fd.get('name'), category: fd.get('category'), price: Math.round(Number(fd.get('price'))), duration: Number(fd.get('duration')), barberIds: fd.getAll('barberIds') };
    if (!body.barberIds.length && !confirm('No barber is selected, so customers can’t book this service. Save anyway?')) return;
    await api(id ? `/owner/services/${id}` : '/owner/services', { method: id ? 'PUT' : 'POST', body });
    closeSheet(); await reload(); toast(id ? 'Service updated' : 'Service added');
  },
  cancelStaff: async (f, fd) => {
    await api(`/staff/bookings/${f.dataset.id}/status`, { method: 'POST', body: { status: 'cancelled', reason: String(fd.get('reason') || '').trim(), rejected: !!f.dataset.reject } });
    closeSheet(); await reload(); toast(f.dataset.reject ? 'Booking rejected – the customer has been told' : 'Appointment cancelled');
  },
  timeOff: async (f, fd) => {
    const body = { barberId: fd.get('barberId'), kind: to.kind, date: fd.get('date'), toDate: fd.get('toDate'), from: fd.get('from'), to: fd.get('to'), note: fd.get('note') };
    let r = await api('/staff/time-off', { method: 'POST', body });
    if (r.ok === false) {
      const list = r.clashes.map(k => `• ${dateLabel(k.date).split(',')[0]} ${shortTime(k.start)} – ${k.customerName}`).join('\n');
      if (!confirm(`${r.clashes.length} booking${r.clashes.length > 1 ? 's are' : ' is'} already in this time:\n${list}\n\nSave the time off anyway? These bookings stay – please call the customers to move or cancel them.`)) return;
      r = await api('/staff/time-off', { method: 'POST', body: { ...body, force: true } });
    }
    db.timeOff = r.timeOff; await reload(); rerenderTimeOff(); toast(r.kept ? '✅ Saved · remember to call the customers' : '✅ Time off saved');
  },
  walkin: async () => {
    const name = wk.name.trim(); const phone = cleanPhone(wk.phone);
    if (name.length < 2) return toast('Please enter the customer’s name');
    if (phone && !validPhone(phone)) return toast('Mobile number looks wrong (or leave it empty)');
    const now = wk.start === 'now';
    const start = now ? Math.ceil(nowMin() / 5) * 5 : Number(wk.start);
    await api('/staff/bookings', { method: 'POST', body: { customerName: name, customerPhone: phone, serviceIds: wk.serviceIds, barberId: wk.barberId, date: wk.date, start, startNow: now } });
    closeSheet(); st.oDate = wk.date; await reload(); toast(now ? '✂️ Walk-in added and started' : 'Walk-in booked');
  },
};

/* =========================================================
   Event delegation
   ========================================================= */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = A[el.dataset.act]; if (!fn) return;
  e.preventDefault();
  if (el.dataset.modeSwitch) { ui.mode = el.dataset.modeSwitch; saveUI(); }
  if (el.dataset.busy) return;
  const r = fn(el, e);
  if (r && r.then) { el.dataset.busy = '1'; r.catch(err => toast(err.message)).finally(() => { delete el.dataset.busy; }); }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  if (f.dataset.busy) return;
  f.dataset.busy = '1';
  const btn = f.querySelector('[type=submit]'); if (btn) btn.disabled = true;
  try { await F[f.dataset.form](f, new FormData(f)); }
  catch (err) { toast(err.message); }
  finally { delete f.dataset.busy; if (btn && btn.isConnected) btn.disabled = false; }
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]'); if (!el || !C[el.dataset.change]) return;
  Promise.resolve(C[el.dataset.change](el, e)).catch(err => toast(err.message));
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.input === 'aQ') { st.aQ = t.value; const pos = t.selectionStart; render(); const n = document.querySelector('[data-input=aQ]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
  if (t.dataset.input === 'search') { st.search = t.value; const l = $('#salonList'); if (l) l.innerHTML = salonListHTML(); }
  if (t.name === 'phone') t.value = t.value.replace(/\D/g, '').slice(0, 10);
  if (t.dataset.wk) wk[t.dataset.wk] = t.value;
  if (t.name === 'code') { t.value = t.value.replace(/\D/g, '').slice(0, 6); if (t.value.length === 6) t.form.requestSubmit(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

// keep slots, delays, the queue and notifications live
setInterval(() => {                  // live countdowns ("answers within 24 min", "expires in 3 min")
  document.querySelectorAll('[data-until]').forEach(el => {
    const left = +el.dataset.until - Date.now();
    if (left > 60 * 60e3) return;
    if (left <= 0) { if (!el.dataset.done) { el.dataset.done = 1; setTimeout(() => { if (!$('#sheetRoot').innerHTML) (inviteMode() ? loadMine() : refreshAll()).then(render).catch(() => {}); }, 2500); } el.textContent = '0 s'; return; }
    el.textContent = left >= 60e3 ? `${Math.floor(left / 60e3)} min` : `${Math.floor(left / 1000)} s`;
  });
}, 1000);
setInterval(async () => {
  if (document.hidden) return;
  try {
    const busyUI = $('#sheetRoot').innerHTML || document.activeElement?.tagName === 'INPUT';
    const live = /^#\/(c\/(explore|bookings|book\/)|o\/(dashboard|sales))/.test(location.hash);
    if (live && !busyUI) { await refreshAll(true); if (!$('#sheetRoot').innerHTML) render(); }
    else if (inviteMode() && token && !busyUI) {     // waiting for the salon's answer, or fresh free times
      await Promise.all([loadMine(), loadMySalons(), loadNotifications(true)]); if (!$('#sheetRoot').innerHTML) render();
    }
    else if (token) await loadNotifications(true);
  } catch (e) { /* offline – try again later */ }
}, 30000);

async function boot() {
  $('#app').innerHTML = `<div class="splash">${ykyooMark()}<div class="spinner"></div></div>`;
  try {
    const [c] = await Promise.all([api('/config'), loadPublic(), initSW()]);
    cfg = c;
    if (token) {
      try { setSession(await api('/me')); } catch (e) { if (e.status !== 401) throw e; }
    } else clearUser();
    await Promise.all([loadMine(), loadStaff(), loadNotifications(false), syncPush(), loadMySalons().catch(() => {}), loadArtistMe()]);
    render();
  } catch (e) {
    $('#app').innerHTML = `<div class="screen"><div class="empty"><div class="e">📡</div><h3>Can't reach Ykyoo</h3><p>${esc(e.message)}</p><button class="btn mt16" onclick="boot()">Try again</button></div></div>`;
  }
}
boot();
