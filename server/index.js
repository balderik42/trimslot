'use strict';
/*
 * TrimSlot API + static file server. Zero dependencies (Node 22.13+ for node:sqlite without flags).
 *   node server/index.js         → http://localhost:5173
 * Env: PORT, NODE_ENV, DATA_DIR, APP_SECRET, SEED_DEMO, TRUST_PROXY, SMS_PROVIDER, MSG91_* (see sms.js), VAPID_* (see push.js),
 *      CUSTOMERS_OPEN, INVITE_BOOKING, HOLD_MINUTES, APP_URL, MAIL_PROVIDER, BREVO_API_KEY, MAIL_FROM, MAIL_FROM_NAME (see mail.js)
 */
{ // fail early with a clear message instead of a confusing crash inside node:sqlite
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < 22 || (maj === 22 && min < 13)) {
    console.error(`TrimSlot needs Node.js 22.13 or newer (you have ${process.versions.node}). Install the current LTS from https://nodejs.org`);
    process.exit(1);
  }
}
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db, tx, getSecret, seedDemoIfEmpty } = require('./db');
const { sendOtp, sendNotice, PROVIDER } = require('./sms');
const U = require('./util');
const push = require('./push');
const mail = require('./mail');
const { HttpError } = U;

const PORT = Number(process.env.PORT) || 5173;
const PROD = process.env.NODE_ENV === 'production';
const DEV_OTP = PROVIDER === 'console' && !PROD;   // show OTP in the app while developing
const SECRET = getSecret();
const ROOT = path.join(__dirname, '..');
const SESSION_DAYS = 60;
/* Phase 1 (shops only): CUSTOMERS_OPEN=0 closes customer sign-in (OTP SMS) and online booking until Phase 2.
   Default: closed in production, open while developing. */
const CUSTOMERS_OPEN = process.env.CUSTOMERS_OPEN != null ? process.env.CUSTOMERS_OPEN === '1' : !PROD;
const CUSTOMERS_CLOSED_MSG = 'Ykyoo opens for customers soon. Salons are joining now.';
/* Phase 1.5 – invite booking: each salon shares a private link (#/s/<token>) with its own customers. They sign in with
   EMAIL (no SMS), give a mobile number for contact only, and send a booking REQUEST. The slot is held HOLD_MINUTES for
   the salon to accept or reject; only accepted bookings are confirmed. Works while CUSTOMERS_OPEN is off. */
const INVITE_BOOKING = process.env.INVITE_BOOKING !== '0' && process.env.INVITE_BOOKING !== 'false';
const HOLD_MINUTES = Math.max(0.05, parseFloat(process.env.HOLD_MINUTES) || 30);   // decimals allowed for tests
const MAX_REQUESTS = 2;                                   // open requests a customer may have at once
const APP_URL = (process.env.APP_URL || `http://localhost:${Number(process.env.PORT) || 5173}`).replace(/\/+$/, '');
const DEV_MAIL = mail.PROVIDER === 'console' && process.env.NODE_ENV !== 'production';   // show the email code in the app
const EMAIL_TTL = 10 * 60e3, EMAIL_RESEND = 30e3, EMAIL_MAX_PER_HOUR = 5, EMAIL_MAX_ATTEMPTS = 5, EMAIL_IP_PER_HOUR = 30;
const ALLOW_SELF_SIGNUP = process.env.ALLOW_SELF_SIGNUP === '1';   // off: only Ykyoo admins add salons
const LINK_GONE_MSG = 'That salon code isn’t right, or the salon changed it. Please check the code with your salon.';
const MIN_ANSWER_MIN = 15;                                // a request needs this many minutes of opening time for the salon to answer
const CODE_MISSES_PER_HOUR = 30;                         // wrong salon codes per IP (stops guessing codes)
const OTP_TTL = 5 * 60 * 1000, OTP_RESEND = 30 * 1000, OTP_MAX_PER_HOUR = 5, OTP_MAX_ATTEMPTS = 5;
/* Behind Nginx/Caddy/Render/Railway every request comes from the proxy. TRUST_PROXY = how many proxies sit in front
   of the app (usually 1); the visitor's address is then read from X-Forwarded-For, counting from the right so a
   visitor can't fake it by sending their own header. Leave unset when the app is reached directly. */
const TRUST_PROXY = Math.max(0, parseInt(process.env.TRUST_PROXY, 10) || 0);
function clientIp(req) {
  const direct = req.socket.remoteAddress || '';
  if (!TRUST_PROXY) return direct;
  const hops = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
  return hops[hops.length - TRUST_PROXY] || hops[0] || direct;
}
const DELAY_NOTIFY_MIN = 10;
const FINISH_REMIND_AT = [0, 10];  // reminders to barber & owner: when the service time ends, and 10 min after, if no Finish
const RUN_CUTOFF_MIN = 15;        // this long past its time → assume it ended on time (stop delays, free the barber)
/** Earliest Finish after Start: 10 min, or a third of the service if that's shorter. */
const minFinishMin = duration => Math.min(10, Math.ceil(duration / 3));
/** A running service whose Finish was clearly forgotten. */
const pastCutoff = (startedMin, duration, nowMin) => nowMin > startedMin + duration + RUN_CUTOFF_MIN;
/* No-show protection (online bookings only; walk-ins added by staff are not limited) */
const MAX_UPCOMING = 2;          // confirmed bookings a customer may hold at once
/* Booking risk: customers are never blocked. Instead the barber is warned when a customer has missed or cancelled
   bookings recently (any salon, numbers only – no salon names) and can reject the booking. */
const RISK_DAYS = 90;
const RISK_NOSHOWS = 1, RISK_CANCELS = 3;    // at or above either → "risky" alert to the barber
const RATE_AFTER_MIN = 30;
/* TrimSlot admins (e.g. the founder): ADMIN_PHONES=9xxxxxxxxx,9yyyyyyyyy. New salons wait for their approval. */
const ADMIN_PHONES = new Set(String(process.env.ADMIN_PHONES || '').split(',').map(p => U.cleanPhone(p)).filter(Boolean));
const isAdmin = user => !!user && ADMIN_PHONES.has(user.phone);       // a still-"confirmed" visit can be rated this long after it should have ended     // tell the customer once the expected delay reaches this many minutes
const CITIES = require('../js/data.js').CITIES;

seedDemoIfEmpty();

/* ---------------- row mappers ---------------- */
const salonOut = r => r && ({
  id: r.id, ownerId: r.owner_id, name: r.name, type: r.type, city: r.city, area: r.area, address: r.address,
  lat: r.lat, lng: r.lng, phone: r.phone, open: r.open, close: r.close, closedDays: JSON.parse(r.closed_days),
  hue: r.hue, gap: r.gap_min || 0, photo: r.photo_v ? `/api/salon-photos/${r.id}?v=${r.photo_v}` : null, about: r.about, accepting: !!r.accepting, approved: !!r.approved, createdAt: r.created_at,
});
const BARBER_COLS = 'id, salon_id, name, specialty, exp, active, phone, photo_v, (password_hash IS NOT NULL) AS has_pin';
const barberServiceMap = () => {
  const m = {};
  for (const r of db.prepare('SELECT barber_id, service_id FROM barber_services').all()) (m[r.barber_id] ||= []).push(r.service_id);
  return m;
};
const barberOut = (r, svcMap, withPhone = false) => ({
  id: r.id, salonId: r.salon_id, name: r.name, specialty: r.specialty, exp: r.exp, active: !!r.active,
  photo: r.photo_v ? `/api/photos/${r.id}?v=${r.photo_v}` : null,
  serviceIds: (svcMap || barberServiceMap())[r.id] || [],
  ...(withPhone ? { phone: r.phone || '', hasPin: !!r.has_pin } : {}),
});
const serviceOut = r => ({ id: r.id, salonId: r.salon_id, name: r.name, category: r.category, duration: r.duration, price: r.price });
const bookingOut = r => {
  const services = JSON.parse(r.services);
  return {
    id: r.id, code: r.code, salonId: r.salon_id, salonName: r.salon_name, barberId: r.barber_id, barberName: r.barber_name,
    customerName: r.customer_name, customerPhone: r.customer_phone, services, serviceIds: services.map(s => s.id),
    duration: r.duration, total: r.total, date: r.date, start: r.start, status: r.status, cancelledBy: r.cancelled_by,
    source: r.source, startedAt: r.started_at, finishedAt: r.finished_at, delayMin: r.delay_min,
    createdAt: r.created_at, rated: !!r.rated, remindedAt: r.reminded_at || null,
    holdUntil: r.hold_until || null, rejectReason: r.reject_reason || null,
  };
};
const userOut = u => ({ id: u.id, phone: u.phone || null, name: u.name, email: u.email || null, contactPhone: u.contact_phone || null, mustChangePassword: !!u.must_change_pw,
  reminders: { dayBefore: u.remind_daybefore !== 0, rebookWeeks: u.rebook_weeks ?? 2 } });
const REBOOK_CHOICES = [0, 2, 3, 4, 6];   // weeks; 0 = off
const DELETED_NAME = 'Deleted user';
const publicName = n => { if (n === DELETED_NAME) return n; const p = String(n).trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0]; };

const BOOKING_SELECT = `SELECT b.*, s.name AS salon_name, EXISTS(SELECT 1 FROM ratings r WHERE r.booking_id = b.id) AS rated
                        FROM bookings b JOIN salons s ON s.id = b.salon_id`;
const getSalon = id => db.prepare('SELECT * FROM salons WHERE id = ?').get(id);
const getBooking = id => db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(id);
/** A mobile number's recent record: no-shows and bookings they cancelled themselves, last RISK_DAYS, all salons. */
function customerRecord(phone, exceptBookingId = '', emailUserId = null) {
  if (!phone && !emailUserId) return { noShows: 0, cancels: 0, risky: false };
  const r = db.prepare(`SELECT SUM(status = 'noshow') AS noShows, SUM(status = 'cancelled' AND cancelled_by = 'customer') AS cancels
    FROM bookings WHERE ${emailUserId ? 'user_id = ?' : 'customer_phone = ?'} AND date >= ? AND id != ?`).get(emailUserId || phone, U.addDays(U.istNow().date, -RISK_DAYS), exceptBookingId);
  const noShows = r.noShows || 0, cancels = r.cancels || 0;
  return { noShows, cancels, risky: noShows >= RISK_NOSHOWS || cancels >= RISK_CANCELS };
}
/** Email customers (invite booking) give a contact number nobody verified: their record follows the account only. */
const emailUserOf = b => (b.user_id && db.prepare('SELECT id FROM users WHERE id = ? AND email IS NOT NULL AND phone IS NULL').get(b.user_id)?.id) || null;
const recordText = r => [r.noShows && `missed ${r.noShows} appointment${r.noShows > 1 ? 's' : ''}`, r.cancels && `cancelled ${r.cancels} booking${r.cancels > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
const isPast = b => { const n = U.istNow(); return b.date < n.date || (b.date === n.date && b.start + b.duration <= n.min); };

/** Who is this user in the business app? Owner of a salon, or a barber (matched by mobile number). */
function rolesOf(user) {
  const owned = db.prepare('SELECT id FROM salons WHERE owner_id = ?').get(user.id);
  if (owned) return { role: 'owner', salonId: owned.id, barberId: null };
  const b = user.phone && db.prepare('SELECT id, salon_id FROM barbers WHERE phone = ? AND deleted = 0 ORDER BY active DESC LIMIT 1').get(user.phone);
  if (b) return { role: 'barber', salonId: b.salon_id, barberId: b.id };
  const a = db.prepare('SELECT id FROM artists WHERE user_id = ?').get(user.id);
  return { role: null, salonId: null, barberId: null, artistId: a ? a.id : null };
}

/* ---------------- notifications & live queue ---------------- */
function notify(b, kind, title, body, smsVars, url = '#/c/bookings') {
  if (b.user_id) {
    db.prepare('INSERT INTO notifications (id, user_id, booking_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(U.newId('n'), b.user_id, b.id, kind, title, body, Date.now());
    push.pushToUser(b.user_id, { title, body, tag: `${kind}-${b.id}`, url });
  }
  const emailOnly = b.user_id && db.prepare('SELECT email FROM users WHERE id = ? AND email IS NOT NULL AND phone IS NULL').get(b.user_id);
  if (emailOnly) { if (MAIL_KINDS.includes(kind)) mail.sendMailLater(emailOnly.email, title.replace(/\s*\p{Extended_Pictographic}/gu, ''), { title, lines: [body] }); return; }
  sendNotice(b.customer_phone, kind, body, smsVars);
}
const MAIL_KINDS = ['cancel', 'reminder', 'daybefore'];   // booking updates also emailed to email customers (no delay spam)

/** Tell the barber (if they have a login) that a booking was added to / removed from their queue. */
function notifyBarber(bookingId, exceptUserId, event = 'new') {
  const b = getBooking(bookingId);
  const u = db.prepare(`SELECT u.id FROM barbers br JOIN users u ON u.phone = br.phone WHERE br.id = ? AND br.phone IS NOT NULL AND br.phone != ''`).get(b.barber_id);
  if (!u || u.id === exceptUserId) return;
  const today = U.istNow().date;
  const day = b.date === today ? 'Today' : b.date === U.addDays(today, 1) ? 'Tomorrow'
    : new Date(b.date + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const services = JSON.parse(b.services).map(v => v.name).join(', ');
  const when = `${day}, ${U.timeLabel(b.start)}`;
  let [kind, title, body] = event === 'cancel'
    ? ['cancel', 'Booking cancelled ❌', `${b.customer_name} cancelled ${services} · ${when}. That time is free again.`]
    : ['newbooking', b.source === 'walkin' ? 'Walk-in added to your queue 💈' : 'New booking 💈', `${b.customer_name} · ${services} · ${when} (${b.duration} min)`];
  if (event === 'new' && b.source === 'online') {
    const rec = customerRecord(b.customer_phone, b.id, emailUserOf(b));
    if (rec.risky) { kind = 'risk'; title = '⚠️ New booking – check this customer'; body += `. In the last ${RISK_DAYS} days this customer ${recordText(rec)}. Open your queue to keep or reject it.`; }
  }
  db.prepare('INSERT INTO notifications (id, user_id, booking_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(U.newId('n'), u.id, b.id, kind, title, body, Date.now());
  push.pushToUser(u.id, { title, body, tag: `${event}-${b.id}`, url: '#/o/dashboard' });
}

/**
 * Work out how late each waiting customer of one barber will start today, from what is actually happening:
 * a service still running past its time (or started late) pushes everyone after it back.
 * Customers are notified once the delay reaches DELAY_NOTIFY_MIN, and again if it grows by 5+ minutes.
 */
function recomputeDelays(salonId, barberId, date) {
  const n = U.istNow();
  if (date !== n.date) return;
  const rows = db.prepare(`SELECT * FROM bookings WHERE salon_id = ? AND barber_id = ? AND date = ? AND status IN ('confirmed', 'completed') ORDER BY start`).all(salonId, barberId, date);
  const salon = getSalon(salonId);
  const current = rows.find(b => b.status === 'confirmed' && b.started_at && !pastCutoff(U.istAt(b.started_at).min, b.duration, n.min));
  const lastDone = rows.filter(b => b.status === 'completed' && b.finished_at).sort((a, c) => c.finished_at - a.finished_at)[0];
  // running service: expected end = start + duration; if it's already over time, assume ~5 more minutes
  const runEnd = current ? U.istAt(current.started_at).min + current.duration : 0;
  let cursor = current ? (runEnd > n.min ? runEnd : n.min + 5)
    : lastDone && U.istAt(lastDone.finished_at).date === date ? U.istAt(lastDone.finished_at).min : 0;
  const upd = db.prepare('UPDATE bookings SET delay_min = ?, notified_delay = ? WHERE id = ?');
  for (const b of rows) {
    if (b.status !== 'confirmed' || b.started_at) continue;
    if (current && b.start < current.start) continue;          // earlier customer who never turned up
    const expected = Math.max(b.start, cursor);
    const delay = expected - b.start;
    cursor = expected + b.duration;
    let notified = b.notified_delay;
    if (delay >= DELAY_NOTIFY_MIN && delay >= notified + 5) {
      const mins = Math.ceil(delay / 5) * 5;
      notify(b, 'delay', 'Running a little late ⏱',
        `Your ${U.timeLabel(b.start)} appointment with ${b.barber_name} at ${salon.name} may be delayed by about ${mins} minutes. Expected start around ${U.timeLabel(expected)}. Sorry for the wait!`,
        { time: U.timeLabel(b.start), barber: b.barber_name, salon: salon.name, minutes: String(mins) });
      notified = mins;
    }
    if (delay !== b.delay_min || notified !== b.notified_delay) upd.run(delay, notified, b.id);
  }
}

/**
 * The time a booking really keeps its barber busy (minutes of the day, end not included), or null if it doesn't.
 * Today it follows what is actually happening, from the barber's Start / Finish taps:
 *  - finished: only the time really used (finished early → the rest is free again)
 *  - running: from the real start until its planned end, or ~5 min from now if it's already over time
 *  - waiting: pushed back by the current delay
 * Every window is followed by the salon's break between bookings (gap).
 */
function busyWindow(b, gap, n = U.istNow()) {
  if (b.status === 'cancelled' || b.status === 'noshow' || b.status === 'rejected' || b.status === 'expired') return null;
  if (b.status === 'requested' && !(b.hold_until > Date.now())) return null;     // an unanswered request holds its slot only until hold_until
  const today = b.date === n.date;
  if (today && b.status === 'completed' && b.started_at && b.finished_at) {
    const s = U.istAt(b.started_at).min, e = Math.max(s, U.istAt(b.finished_at).min);
    return { start: s, end: e + gap };
  }
  if (today && b.status === 'confirmed' && b.started_at) {
    const s = U.istAt(b.started_at).min;
    if (pastCutoff(s, b.duration, n.min)) return { start: s, end: s + b.duration + gap };   // Finish forgotten
    return { start: s, end: Math.max(s + b.duration, n.min + 5) + gap };
  }
  const s = b.start + (today && b.status === 'confirmed' ? b.delay_min || 0 : 0);
  return { start: s, end: s + b.duration + gap };
}
/** Busy windows of a salon's barbers on a date: [{ barberId, start, end }]. */
function busyWindows(salonId, date, n = U.istNow(), gap = getSalon(salonId)?.gap_min || 0) {
  return db.prepare('SELECT barber_id, date, start, duration, status, started_at, finished_at, delay_min, hold_until FROM bookings WHERE salon_id = ? AND date = ?').all(salonId, date)
    .map(b => { const w = busyWindow(b, gap, n); return w && { barberId: b.barber_id, ...w }; }).filter(Boolean)
    .concat(db.prepare('SELECT barber_id, start, end FROM time_off WHERE salon_id = ? AND date = ?').all(salonId, date).map(t => ({ barberId: t.barber_id, start: t.start, end: t.end, off: true })));
}
/** Does a new booking [start, start + duration) plus the break clash with a busy window? */
const clashesWith = (start, duration, gap) => w => start < w.end && w.start < start + duration + gap;

/* ---------------- validation ---------------- */
function str(v, { field, max = 100, min = 0, required = true } = {}) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (required && s.length < Math.max(min, 1)) throw new HttpError(400, `Please enter ${field}`);
  if (s.length && s.length < min) throw new HttpError(400, `${field[0].toUpperCase() + field.slice(1)} is too short`);
  if (s.length > max) throw new HttpError(400, `${field[0].toUpperCase() + field.slice(1)} is too long`);
  return s;
}
function int(v, { field, min = 0, max = 1e9 }) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Invalid ${field}`);
  return n;
}
function phoneOf(v, field = 'a valid 10-digit mobile number') {
  const p = U.cleanPhone(v);
  if (!U.isValidPhone(p)) throw new HttpError(400, `Please enter ${field}`);
  return p;
}
function salonInput(b) {
  const open = b.open, close = b.close;
  if (!U.isValidTime(open) || !U.isValidTime(close)) throw new HttpError(400, 'Invalid opening/closing time');
  if (U.toMin(close) <= U.toMin(open)) throw new HttpError(400, 'Closing time must be after opening time');
  const type = ['men', 'women', 'unisex'].includes(b.type) ? b.type : null;
  if (!type) throw new HttpError(400, 'Invalid salon type');
  const city = str(b.city, { field: 'city', max: 40 });
  const closedDays = [...new Set((Array.isArray(b.closedDays) ? b.closedDays : []).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  if (closedDays.length === 7) throw new HttpError(400, 'Salon can’t be closed all week');
  let lat = Number(b.lat), lng = Number(b.lng);
  const valid = Number.isFinite(lat) && Number.isFinite(lng) && lat > 6 && lat < 37 && lng > 68 && lng < 98; // India bounds
  if (!valid) { const c = CITIES[city]; if (!c) throw new HttpError(400, 'Please pin your salon location'); lat = c.lat; lng = c.lng; }
  return {
    name: str(b.name, { field: 'salon name', min: 2, max: 50 }), type, city,
    area: str(b.area, { field: 'area', max: 40 }), address: str(b.address, { field: 'address', max: 120 }),
    lat, lng, phone: phoneOf(b.phone, 'a valid salon phone number'), open, close, closedDays,
    about: str(b.about, { field: 'about', max: 200, required: false }),
    gap: [0, 5, 10].includes(Number(b.gap)) ? Number(b.gap) : 0,
  };
}
/** Services (of this salon) by id, all must exist. */
function salonServices(salonId, ids) {
  ids = [...new Set(Array.isArray(ids) ? ids.map(String) : [])];
  if (!ids.length || ids.length > 10) throw new HttpError(400, 'Please select at least one service');
  const svcs = ids.map(id => db.prepare('SELECT * FROM services WHERE id = ? AND salon_id = ? AND deleted = 0').get(id, salonId));
  if (svcs.some(s => !s)) throw new HttpError(400, 'One of the selected services is no longer available. Please refresh.');
  return svcs;
}
/** Active barbers of a salon who do every one of the given services. */
function eligibleBarbers(salonId, serviceIds) {
  const map = barberServiceMap();
  return db.prepare('SELECT * FROM barbers WHERE salon_id = ? AND active = 1 AND deleted = 0').all(salonId)
    .filter(b => serviceIds.every(id => (map[b.id] || []).includes(id)));
}
const overlaps = (start, duration) => x => start < x.start + x.duration && x.start < start + duration;

/* ---------------- router ---------------- */
const routes = [];
function route(method, pattern, opts, handler) {
  if (typeof opts === 'function') { handler = opts; opts = {}; }
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, opts, handler });
}

/* ---- config & auth ---- */
route('GET', '/api/config', () => ({ devOtp: DEV_OTP, demoPhone: DEV_OTP ? '9000000001' : null, vapidKey: push.publicKey, customersOpen: CUSTOMERS_OPEN, inviteBooking: INVITE_BOOKING, holdMinutes: HOLD_MINUTES, selfSignup: ALLOW_SELF_SIGNUP }));

const ipHits = new Map();
route('POST', '/api/auth/otp', async ctx => {
  if (!CUSTOMERS_OPEN) throw new HttpError(403, CUSTOMERS_CLOSED_MSG);   // no SMS spend in Phase 1; shops use PIN login
  const phone = phoneOf(ctx.body.phone);
  const now = Date.now();
  const ip = ipHits.get(ctx.ip) || { start: now, n: 0 };
  if (now - ip.start > 3600e3) { ip.start = now; ip.n = 0; }
  if (++ip.n > 30) throw new HttpError(429, 'Too many requests. Please try again later.');
  ipHits.set(ctx.ip, ip);
  const row = db.prepare('SELECT * FROM otps WHERE phone = ?').get(phone);
  if (row && now - row.sent_at < OTP_RESEND) throw new HttpError(429, `Please wait ${Math.ceil((OTP_RESEND - (now - row.sent_at)) / 1000)}s before requesting another OTP`);
  let windowStart = now, windowCount = 1;
  if (row && now - row.window_start < 3600e3) {
    if (row.window_count >= OTP_MAX_PER_HOUR) throw new HttpError(429, 'Too many OTP requests. Please try again in an hour.');
    windowStart = row.window_start; windowCount = row.window_count + 1;
  }
  const code = String(crypto.randomInt(100000, 1000000));
  try { await sendOtp(phone, code); } catch (e) { console.error('OTP send failed:', e.message); throw new HttpError(502, 'Could not send OTP SMS. Please try again.'); }
  db.prepare(`INSERT INTO otps (phone, code_hash, expires_at, attempts, sent_at, window_start, window_count) VALUES (?, ?, ?, 0, ?, ?, ?)
              ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0,
              sent_at = excluded.sent_at, window_start = excluded.window_start, window_count = excluded.window_count`)
    .run(phone, U.sha256(`${phone}:${code}:${SECRET}`), now + OTP_TTL, now, windowStart, windowCount);
  return { ok: true, resendIn: OTP_RESEND / 1000, ...(DEV_OTP ? { devCode: code } : {}) };
});

route('POST', '/api/auth/verify', ctx => {
  const phone = phoneOf(ctx.body.phone);
  const code = String(ctx.body.code || '').trim();
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the 6-digit OTP');
  const row = db.prepare('SELECT * FROM otps WHERE phone = ?').get(phone);
  if (!row) throw new HttpError(400, 'Please request an OTP first');
  if (Date.now() > row.expires_at) throw new HttpError(400, 'OTP expired. Please request a new one.');
  if (row.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(429, 'Too many wrong attempts. Please request a new OTP.');
  const ok = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(U.sha256(`${phone}:${code}:${SECRET}`)));
  if (!ok) {
    db.prepare('UPDATE otps SET attempts = attempts + 1 WHERE phone = ?').run(phone);
    const left = OTP_MAX_ATTEMPTS - row.attempts - 1;
    throw new HttpError(400, left > 0 ? `Incorrect OTP. ${left} attempt${left > 1 ? 's' : ''} left.` : 'Too many wrong attempts. Please request a new OTP.');
  }
  const name = str(ctx.body.name, { field: 'name', max: 40, required: false });
  return signIn(phone, name);
});

/** Creates the account if new and starts a session. Used after a correct OTP, and by the test-mode demo logins. */
function signIn(phone, name) {
  return tx(() => {
    db.prepare('DELETE FROM otps WHERE phone = ?').run(phone);
    let user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    if (!name) name = db.prepare('SELECT name FROM barbers WHERE phone = ? AND deleted = 0').get(phone)?.name || '';
    if (!user) {
      user = { id: U.newId('u'), phone, name };
      db.prepare('INSERT INTO users (id, phone, name, created_at) VALUES (?, ?, ?, ?)').run(user.id, phone, name, Date.now());
    } else if (!user.name && name) {
      db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, user.id); user.name = name;
    }
    return startSession(user);
  });
}
/** New session for a user (call inside a transaction). */
function startSession(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(U.sha256(token), user.id, Date.now(), Date.now() + SESSION_DAYS * 864e5);
  return { token, user: userOut(user), ...rolesOf(user), isAdmin: isAdmin(user) };
}

/* ---------------- Email sign-in (invite booking customers, no SMS) ----------------
   A 6-digit code by email, hashed like the SMS OTPs. 10 min, 5 tries, a new code after 30 s, 5 an hour per email,
   30 an hour per IP. The name and a mobile number are required; the number is contact information only. */
const emailIpHits = new Map();
function emailOf(v) {
  const e = String(v ?? '').trim().toLowerCase();
  if (e.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new HttpError(400, 'Please enter a valid email address');
  return e;
}
const emailAuthOpen = () => INVITE_BOOKING || CUSTOMERS_OPEN;
route('POST', '/api/auth/email/start', async ctx => {
  if (!emailAuthOpen()) throw new HttpError(403, CUSTOMERS_CLOSED_MSG);
  const email = emailOf(ctx.body.email);
  const now = Date.now();
  const ip = emailIpHits.get(ctx.ip) || { start: now, n: 0 };
  if (now - ip.start > 3600e3) { ip.start = now; ip.n = 0; }
  if (++ip.n > EMAIL_IP_PER_HOUR) throw new HttpError(429, 'Too many requests. Please try again later.');
  emailIpHits.set(ctx.ip, ip);
  const row = db.prepare('SELECT * FROM email_codes WHERE email = ?').get(email);
  if (row && now - row.sent_at < EMAIL_RESEND) throw new HttpError(429, `Please wait ${Math.ceil((EMAIL_RESEND - (now - row.sent_at)) / 1000)}s before asking for another code`);
  let windowStart = now, windowCount = 1;
  if (row && now - row.window_start < 3600e3) {
    if (row.window_count >= EMAIL_MAX_PER_HOUR) throw new HttpError(429, 'Too many codes asked for this email. Please try again in an hour.');
    windowStart = row.window_start; windowCount = row.window_count + 1;
  }
  const code = String(crypto.randomInt(100000, 1000000));
  try {
    await mail.sendMail(email, `Your Ykyoo code: ${code}`, { title: 'Your sign-in code', lines: [
      { html: `<span style="font-size:28px;font-weight:800;letter-spacing:6px">${code}</span>`, text: code },
      'Enter this code in Ykyoo to sign in. It works for 10 minutes.',
      'Didn’t ask for it? You can ignore this email.'] }, { secret: code });
  } catch (e) { console.error('Email code send failed:', e.message); throw new HttpError(502, 'Could not send the email. Please check the address and try again.'); }
  db.prepare(`INSERT INTO email_codes (email, code_hash, expires_at, attempts, sent_at, window_start, window_count) VALUES (?, ?, ?, 0, ?, ?, ?)
              ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0,
              sent_at = excluded.sent_at, window_start = excluded.window_start, window_count = excluded.window_count`)
    .run(email, U.sha256(`email:${email}:${code}:${SECRET}`), now + EMAIL_TTL, now, windowStart, windowCount);
  return { ok: true, resendIn: EMAIL_RESEND / 1000, ...(DEV_MAIL ? { devCode: code } : {}) };
});
route('POST', '/api/auth/email/verify', ctx => {
  if (!emailAuthOpen()) throw new HttpError(403, CUSTOMERS_CLOSED_MSG);
  const email = emailOf(ctx.body.email);
  const code = String(ctx.body.code || '').trim();
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the 6-digit code from the email');
  const name = str(ctx.body.name, { field: 'your name', min: 2, max: 40 });
  const contact = phoneOf(ctx.body.phone, 'your 10-digit mobile number');
  const row = db.prepare('SELECT * FROM email_codes WHERE email = ?').get(email);
  if (!row) throw new HttpError(400, 'Please ask for a code first');
  if (Date.now() > row.expires_at) throw new HttpError(400, 'This code has expired. Please ask for a new one.');
  if (row.attempts >= EMAIL_MAX_ATTEMPTS) throw new HttpError(429, 'Too many wrong codes. Please ask for a new one.');
  const ok = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(U.sha256(`email:${email}:${code}:${SECRET}`)));
  if (!ok) {
    db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?').run(email);
    const left = EMAIL_MAX_ATTEMPTS - row.attempts - 1;
    throw new HttpError(400, left > 0 ? `Wrong code. ${left} tr${left === 1 ? 'y' : 'ies'} left.` : 'Too many wrong codes. Please ask for a new one.');
  }
  return tx(() => {
    db.prepare('DELETE FROM email_codes WHERE email = ?').run(email);
    // found by EMAIL only – the mobile number never finds, joins or signs in to another account
    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) {
      const id = U.newId('u');
      db.prepare('INSERT INTO users (id, phone, email, contact_phone, name, created_at) VALUES (?, NULL, ?, ?, ?, ?)').run(id, email, contact, name, Date.now());
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    } else {
      db.prepare('UPDATE users SET name = ?, contact_phone = ? WHERE id = ?').run(name, contact, user.id);
      Object.assign(user, { name, contact_phone: contact });
    }
    return startSession(user);
  });
});

/* Test mode only (dev OTP on, never in production): one-tap demo logins that skip the OTP and its limits
   (30 s between codes, 5 an hour), which the demo buttons kept hitting. */
const DEMO_OWNER = '9000000001', DEMO_BARBER = '9811111111';
route('POST', '/api/auth/demo', ctx => {
  if (!DEV_OTP) throw new HttpError(404, 'Not found');
  if (ctx.body.role !== 'barber') return signIn(DEMO_OWNER, '');
  const owner = db.prepare('SELECT id FROM users WHERE phone = ?').get(DEMO_OWNER);
  const salon = owner && db.prepare('SELECT id FROM salons WHERE owner_id = ?').get(owner.id);
  if (!salon) throw new HttpError(404, 'Demo salon not found');
  if (!db.prepare('SELECT 1 FROM barbers WHERE salon_id = ? AND phone = ? AND deleted = 0').get(salon.id, DEMO_BARBER)) {
    const b = db.prepare('SELECT id FROM barbers WHERE salon_id = ? AND deleted = 0 ORDER BY rowid LIMIT 1').get(salon.id);
    if (!b) throw new HttpError(404, 'Demo salon has no barbers');
    db.prepare('UPDATE barbers SET phone = ? WHERE id = ?').run(DEMO_BARBER, b.id);
  }
  return signIn(DEMO_BARBER, '');
});

/* ---------------- Shop login for salon owners and barbers (Phase 1: no SMS) ----------------
   First sign-in on a phone: mobile number + password. Then the person sets a PIN for that phone; from then on that
   phone signs in with the PIN only (like a banking app). The PIN works only on that phone: it is tied to a random key
   stored there. 5 wrong PINs turn the PIN off (password needed again). 5 wrong passwords lock the number 15 minutes.
   - Owners register themselves with a password; their salon still waits for admin approval before it is listed.
   - Owners set and reset barbers' passwords. The admin resets owners' passwords. Anyone signed in can change theirs.
   - Resetting a password signs that person out everywhere and turns off all their PINs. */
const LOGIN_MAX_FAILS = 5, LOGIN_LOCK_MS = 15 * 60e3, LOGIN_IP_PER_HOUR = 40, PIN_MAX_FAILS = 5;
const { hashSecret, secretMatches } = U;
const WEAK_PINS = new Set(['1234', '12345', '123456', '4321', '54321', '654321', '1212', '121212', '2580', '0123', '012345', '1122', '112233']);
const WEAK_PASSWORDS = new Set(['123456', '1234567', '12345678', '123456789', '1234567890', 'password', 'password1', 'qwerty', 'qwerty123', 'abc123', 'abcdef', 'kyoo123', 'salon123', '111111', '000000', 'iloveyou']);
function pinOf(v, field = 'PIN') {
  const pin = String(v ?? '').trim();
  if (!/^\d{4,6}$/.test(pin)) throw new HttpError(400, `Your ${field} must be 4 to 6 digits`);
  if (/^(\d)\1+$/.test(pin) || WEAK_PINS.has(pin)) throw new HttpError(400, `That ${field} is too easy to guess. Please choose another.`);
  return pin;
}
function passwordOf(v, field = 'password') {
  const p = String(v ?? '');
  if (p.length < 6 || p.length > 64) throw new HttpError(400, `Your ${field} must be 6 to 64 characters`);
  if (/^(.)\1+$/.test(p) || WEAK_PASSWORDS.has(p.toLowerCase())) throw new HttpError(400, `That ${field} is too easy to guess. Please choose another.`);
  return p;
}
/** Signs a number out on every device (except keepTokenHash). */
function endSessionsOf(phone, keepTokenHash = '') {
  const u = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
  if (u) db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(u.id, keepTokenHash);
}
/** After a password reset or removal: signed out everywhere, every phone's PIN off, login lock cleared. */
function forgetPhone(phone) {
  const u = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
  if (u) { db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); db.prepare('DELETE FROM devices WHERE user_id = ?').run(u.id); }
  db.prepare('DELETE FROM pin_tries WHERE phone = ?').run(phone);
}
const loginIpHits = new Map();
function loginIpCheck(ip) {
  const now = Date.now(), h = loginIpHits.get(ip) || { start: now, n: 0 };
  if (now - h.start > 3600e3) { h.start = now; h.n = 0; }
  if (++h.n > LOGIN_IP_PER_HOUR) throw new HttpError(429, 'Too many attempts. Please try again later.');
  loginIpHits.set(ip, h);
}

route('POST', '/api/auth/password', ctx => {
  loginIpCheck(ctx.ip);
  const phone = phoneOf(ctx.body.phone);
  const password = String(ctx.body.password ?? '');
  const now = Date.now();
  const t = db.prepare('SELECT * FROM pin_tries WHERE phone = ?').get(phone);
  if (t && t.locked_until > now) throw new HttpError(429, `Too many wrong passwords. Try again in ${Math.ceil((t.locked_until - now) / 60e3)} min. Forgot it? Barbers: ask your salon owner. Owners: contact Ykyoo support at support@ykyoo.in or +91 96337 99653.`);
  const user = db.prepare('SELECT password_hash FROM users WHERE phone = ?').get(phone);
  const barbers = db.prepare('SELECT password_hash FROM barbers WHERE phone = ? AND deleted = 0 AND password_hash IS NOT NULL').all(phone);
  // always at least one hash check, so an unknown number takes as long as a wrong password
  const ok = !!password && (secretMatches(password, user?.password_hash) || barbers.some(b => secretMatches(password, b.password_hash)));
  if (!ok) {
    const fails = (t?.fails || 0) + 1;      // a lock that has run out was stored with fails = 0
    const lock = fails >= LOGIN_MAX_FAILS ? now + LOGIN_LOCK_MS : 0;
    db.prepare(`INSERT INTO pin_tries (phone, fails, locked_until) VALUES (?, ?, ?)
                ON CONFLICT(phone) DO UPDATE SET fails = excluded.fails, locked_until = excluded.locked_until`).run(phone, lock ? 0 : fails, lock);
    throw new HttpError(lock ? 429 : 400, lock ? 'Too many wrong passwords. Locked for 15 minutes.' : 'Wrong mobile number or password');
  }
  db.prepare('DELETE FROM pin_tries WHERE phone = ?').run(phone);
  return signIn(phone, '');
});

route('POST', '/api/auth/register', ctx => {
  // salons join through Ykyoo: the admin creates the owner's account and salon (POST /api/admin/salons)
  if (!ALLOW_SELF_SIGNUP) throw new HttpError(403, 'Salon accounts are created by Ykyoo. Please contact Ykyoo to join.');
  loginIpCheck(ctx.ip);
  const name = str(ctx.body.name, { field: 'your name', min: 2, max: 40 });
  const phone = phoneOf(ctx.body.phone);
  const password = passwordOf(ctx.body.password);
  // admin numbers never self-register (someone could claim the admin's number first): use scripts/set-password.js on the server
  if (ADMIN_PHONES.has(phone) || db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw new HttpError(400, 'This number already has a Ykyoo account. Sign in with your password, or ask Ykyoo support to reset it.');
  if (db.prepare('SELECT 1 FROM barbers WHERE phone = ? AND deleted = 0').get(phone)) throw new HttpError(400, 'This number is a barber at a salon on Ykyoo. Ask your salon owner for your password.');
  db.prepare('INSERT INTO users (id, phone, name, created_at, password_hash) VALUES (?, ?, ?, ?, ?)').run(U.newId('u'), phone, name, Date.now(), hashSecret(password));
  return signIn(phone, name);
});

/** Set (or change) the PIN for this phone. Returns the phone's id and secret key, which the app keeps on the phone.
    Passing the phone's current deviceId replaces that PIN. */
route('POST', '/api/auth/device', { auth: true }, ctx => {
  const pin = pinOf(ctx.body.pin);
  if (ctx.body.deviceId) db.prepare('DELETE FROM devices WHERE id = ? AND user_id = ?').run(String(ctx.body.deviceId), ctx.user.id);
  const id = U.newId('d'), key = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO devices (id, user_id, key_hash, pin_hash, fails, created_at) VALUES (?, ?, ?, ?, 0, ?)').run(id, ctx.user.id, U.sha256(key), hashSecret(pin), Date.now());
  return { deviceId: id, deviceKey: key };
});

/** Sign in on a phone that has a PIN: the phone sends its id + key, the person types the PIN. */
route('POST', '/api/auth/pin', ctx => {
  loginIpCheck(ctx.ip);
  const dv = db.prepare('SELECT * FROM devices WHERE id = ?').get(String(ctx.body.deviceId || ''));
  const keyOk = dv && crypto.timingSafeEqual(Buffer.from(dv.key_hash), Buffer.from(U.sha256(String(ctx.body.deviceKey || ''))));
  if (!keyOk) throw new HttpError(401, 'PIN sign-in is off on this phone. Please sign in with your password.');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(dv.user_id);
  if (!user) { db.prepare('DELETE FROM devices WHERE id = ?').run(dv.id); throw new HttpError(401, 'PIN sign-in is off on this phone. Please sign in with your password.'); }
  if (!secretMatches(String(ctx.body.pin ?? '').trim(), dv.pin_hash)) {
    if (dv.fails + 1 >= PIN_MAX_FAILS) { db.prepare('DELETE FROM devices WHERE id = ?').run(dv.id); throw new HttpError(401, 'Too many wrong PINs. PIN sign-in is now off on this phone: please sign in with your password.'); }
    db.prepare('UPDATE devices SET fails = fails + 1 WHERE id = ?').run(dv.id);
    const left = PIN_MAX_FAILS - dv.fails - 1;
    throw new HttpError(400, `Wrong PIN. ${left} tr${left === 1 ? 'y' : 'ies'} left.`);
  }
  db.prepare('UPDATE devices SET fails = 0, used_at = ? WHERE id = ?').run(Date.now(), dv.id);
  return signIn(user.phone, '');
});

/** Turn off PIN sign-in on this phone ("Use password instead"). */
route('POST', '/api/auth/device/forget', ctx => {
  const dv = db.prepare('SELECT * FROM devices WHERE id = ?').get(String(ctx.body.deviceId || ''));
  if (dv && crypto.timingSafeEqual(Buffer.from(dv.key_hash), Buffer.from(U.sha256(String(ctx.body.deviceKey || ''))))) db.prepare('DELETE FROM devices WHERE id = ?').run(dv.id);
  return { ok: true };
});

/** Change my own password (owner or admin; a barber changes the password their owner gave them). */
route('POST', '/api/me/password', { auth: true }, ctx => {
  const u = ctx.user, password = passwordOf(ctx.body.password, 'new password');
  const r = rolesOf(u);
  const mine = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(u.id).password_hash;
  const barber = r.role === 'barber' ? db.prepare('SELECT password_hash FROM barbers WHERE id = ?').get(r.barberId) : null;
  const current = mine || barber?.password_hash;
  if (current && !secretMatches(String(ctx.body.currentPassword ?? ''), current)) throw new HttpError(400, 'Your current password is wrong');
  if (r.role === 'barber' && !mine) db.prepare('UPDATE barbers SET password_hash = ? WHERE id = ?').run(hashSecret(password), r.barberId);
  else db.prepare('UPDATE users SET password_hash = ?, must_change_pw = 0 WHERE id = ?').run(hashSecret(password), u.id);
  endSessionsOf(u.phone, ctx.tokenHash);   // other phones sign in again (their PINs keep working)
  return { ok: true };
});

/** Owner sets or resets a barber's password (the barber must have a mobile number on their profile). */
route('POST', '/api/owner/barbers/:id/password', { owner: true }, ctx => {
  const b = ownedBarber(ctx);
  if (!b.phone) throw new HttpError(400, 'Add the barber’s mobile number first');
  db.prepare('UPDATE barbers SET password_hash = ? WHERE id = ?').run(hashSecret(passwordOf(ctx.body.password)), b.id);
  forgetPhone(b.phone);
  return { barber: teamMember(b.id) };
});

/** Admin resets a salon owner's password (owner forgot it). */
route('POST', '/api/admin/salons/:id/owner-password', { auth: true }, ctx => {
  requireAdmin(ctx);
  const s = getSalon(ctx.params.id);
  const owner = s?.owner_id && db.prepare('SELECT id, phone FROM users WHERE id = ?').get(s.owner_id);
  if (!owner) throw new HttpError(404, 'Salon owner not found');
  db.prepare('UPDATE users SET password_hash = ?, must_change_pw = 1 WHERE id = ?').run(hashSecret(passwordOf(ctx.body.password)), owner.id);   // they choose their own at next sign-in
  forgetPhone(owner.phone);
  return { ok: true };
});

route('POST', '/api/auth/logout', { auth: true }, ctx => { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(ctx.tokenHash); return { ok: true }; });
route('GET', '/api/me', { auth: true }, ctx => ({ user: userOut(ctx.user), ...rolesOf(ctx.user), isAdmin: isAdmin(ctx.user) }));
/** Delete my account (Google Play / DPDP Act): cancels upcoming visits, removes name + number everywhere, keeps
 *  anonymous booking rows so salons' sales history stays correct. Salon owners must close or hand over the salon first. */
route('DELETE', '/api/me', { auth: true }, ctx => {
  const u = ctx.user;
  if (db.prepare('SELECT 1 FROM salons WHERE owner_id = ?').get(u.id)) {
    throw new HttpError(400, 'You own a salon on Ykyoo. Please contact Ykyoo support to close it or hand it over first, then delete your account.');
  }
  const n = U.istNow();
  let weddingCancelled = 0;
  const upcoming = db.prepare(`SELECT id, salon_id, barber_id, date FROM bookings WHERE (user_id = ? OR customer_phone = ?) AND status IN ('confirmed', 'requested') AND started_at IS NULL
    AND (date > ? OR (date = ? AND start + duration > ?))`).all(u.id, u.phone, n.date, n.date, n.min);
  tx(() => {
    for (const b of upcoming) {
      db.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_by = 'customer' WHERE id = ?`).run(b.id);
      notifyBarber(b.id, u.id, 'cancel');          // the barber hears about the freed slot (before the name is removed)
    }
    db.prepare('UPDATE bookings SET customer_name = ?, customer_phone = ?, user_id = NULL WHERE user_id = ? OR customer_phone = ?').run(DELETED_NAME, '', u.id, u.phone);
    db.prepare('UPDATE ratings SET customer_name = ?, user_id = NULL WHERE user_id = ?').run(DELETED_NAME, u.id);
    weddingCancelled = forgetWeddingData(u, n.date);
    db.prepare('DELETE FROM notifications WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM push_subs WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    if (u.phone) db.prepare('DELETE FROM otps WHERE phone = ?').run(u.phone);
    if (u.email) db.prepare('DELETE FROM email_codes WHERE email = ?').run(u.email);
    db.prepare('DELETE FROM devices WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM customer_salons WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  });
  for (const b of upcoming) recomputeDelays(b.salon_id, b.barber_id, b.date);
  return { ok: true, cancelled: upcoming.length + weddingCancelled };
});
/** Deleting an account: wedding bookings still to come are cancelled and the other side is told; names, numbers and
    notes are removed. An independent artist's profile is emptied and hidden (old bookings keep their row). Inside a tx. */
function forgetWeddingData(u, today) {
  const open = "ab.status IN ('requested', 'accepted') AND ab.date >= ?";
  const mine = db.prepare(`${ARTIST_SELECT} WHERE ab.user_id = ? AND ${open}`).all(u.id, today);
  for (const r of mine) {
    db.prepare("UPDATE artist_bookings SET status = 'cancelled', cancelled_by = 'customer' WHERE id = ?").run(r.id);
    artistUsers(db.prepare('SELECT * FROM artists WHERE id = ?').get(r.artist_id)).filter(id => id !== u.id)
      .forEach(id => tellUser(id, 'Booking cancelled', `The booking for ${r.artist_name} on ${niceDate(r.date)} was cancelled. The day is free again.`, '#/o/artist'));
  }
  db.prepare("UPDATE artist_bookings SET customer_name = ?, customer_phone = '', note = '', user_id = NULL WHERE user_id = ?").run(DELETED_NAME, u.id);
  const theirs = db.prepare(`${ARTIST_SELECT} WHERE a.user_id = ? AND ${open}`).all(u.id, today);
  for (const r of theirs) {
    db.prepare("UPDATE artist_bookings SET status = 'cancelled', cancelled_by = 'artist' WHERE id = ?").run(r.id);
    const text = `${r.artist_name} is no longer on Ykyoo, so your booking for ${niceDate(r.date)} is cancelled.`;
    tellUser(r.user_id, 'Booking cancelled', text, '#/k/bookings', [text, 'Please book another artist.']);
  }
  db.prepare("UPDATE artists SET name = ?, about = '', area = '', active = 0, user_id = NULL WHERE user_id = ?").run(DELETED_NAME, u.id);
  return mine.length + theirs.length;
}
route('PATCH', '/api/me', { auth: true }, ctx => {
  const b = ctx.body, u = ctx.user;
  if (b.name !== undefined) u.name = str(b.name, { field: 'your name', min: 2, max: 40 });
  if (b.contactPhone !== undefined && u.email) {
    u.contact_phone = phoneOf(b.contactPhone, 'your 10-digit mobile number');
    db.prepare('UPDATE users SET contact_phone = ? WHERE id = ?').run(u.contact_phone, u.id);
  }
  if (b.dayBefore !== undefined) u.remind_daybefore = b.dayBefore ? 1 : 0;
  if (b.rebookWeeks !== undefined) {
    const w = Number(b.rebookWeeks);
    if (!REBOOK_CHOICES.includes(w)) throw new HttpError(400, 'Please choose 2, 3, 4 or 6 weeks, or off');
    u.rebook_weeks = w;
  }
  db.prepare('UPDATE users SET name = ?, remind_daybefore = ?, rebook_weeks = ? WHERE id = ?').run(u.name, u.remind_daybefore ?? 1, u.rebook_weeks ?? 2, u.id);
  return { user: userOut(u) };
});

/* ---- TrimSlot admin ---- */
function requireAdmin(ctx) { if (!isAdmin(ctx.user)) throw new HttpError(403, 'Admins only'); }
function windowStats(days) {
  const n = U.istNow(); const from = U.addDays(n.date, -(days - 1));
  const q = (sql, ...a) => db.prepare(sql).get(...a).n;
  const inWin = 'date >= ? AND date <= ?';
  const online = q(`SELECT COUNT(*) n FROM bookings WHERE source = 'online' AND status NOT IN ('requested', 'rejected', 'expired') AND ${inWin}`, from, n.date);
  const walkins = q(`SELECT COUNT(*) n FROM bookings WHERE source = 'walkin' AND ${inWin}`, from, n.date);
  const cancelled = q(`SELECT COUNT(*) n FROM bookings WHERE status = 'cancelled' AND ${inWin}`, from, n.date);
  const noshows = q(`SELECT COUNT(*) n FROM bookings WHERE status = 'noshow' AND ${inWin}`, from, n.date);
  // no-show rate = no-shows ÷ online bookings that were due (not cancelled, start already passed)
  const due = q(`SELECT COUNT(*) n FROM bookings WHERE source = 'online' AND status NOT IN ('cancelled', 'requested', 'rejected', 'expired') AND ${inWin} AND (date < ? OR start <= ?)`, from, n.date, n.date, n.min);
  const onlineNoshows = q(`SELECT COUNT(*) n FROM bookings WHERE source = 'online' AND status = 'noshow' AND ${inWin}`, from, n.date);
  const since = Date.now() - days * 864e5;
  const req = db.prepare(`SELECT COUNT(*) n, SUM(answered_at IS NOT NULL AND status != 'rejected') accepted, SUM(status = 'rejected') rejected,
    SUM(status = 'expired') expired, AVG(CASE WHEN answered_at IS NOT NULL THEN answered_at - created_at END) answer_ms
    FROM bookings WHERE via_request = 1 AND created_at >= ?`).get(since);
  const done = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total), 0) value FROM bookings WHERE status = 'completed' AND ${inWin}`).get(from, n.date);
  return {
    days, onlineBookings: online, walkins, cancellations: cancelled, noshows,
    requests: req.n || 0, accepted: req.accepted || 0, rejected: req.rejected || 0, expired: req.expired || 0,
    acceptRate: req.n ? Math.round((req.accepted || 0) / req.n * 100) : 0, avgAnswerMin: req.answer_ms ? Math.round(req.answer_ms / 60e3) : null,
    visits: done.n, visitValue: done.value,
    newEmailCustomers: q('SELECT COUNT(*) n FROM users WHERE email IS NOT NULL AND created_at >= ?', since),
    noshowRate: due ? Math.round(onlineNoshows / due * 1000) / 10 : 0,
    newCustomers: q('SELECT COUNT(DISTINCT user_id) n FROM bookings WHERE user_id IS NOT NULL AND user_id IN (SELECT id FROM users WHERE created_at >= ?)', since),
    newSalons: q('SELECT COUNT(*) n FROM salons WHERE created_at >= ?', since),
  };
}
route('GET', '/api/admin/overview', { auth: true }, ctx => {
  requireAdmin(ctx);
  const from30 = U.addDays(U.istNow().date, -29);
  const salons = db.prepare(`SELECT s.*, u.phone AS owner_phone, u.name AS owner_name,
      (SELECT COUNT(*) FROM barbers b WHERE b.salon_id = s.id AND b.deleted = 0 AND b.active = 1) AS barbers,
      (SELECT COUNT(*) FROM services v WHERE v.salon_id = s.id AND v.deleted = 0) AS services,
      (SELECT COUNT(*) FROM bookings k WHERE k.salon_id = s.id AND k.date >= ? AND k.status NOT IN ('requested', 'rejected', 'expired')) AS bookings30,
      (SELECT COALESCE(SUM(total), 0) FROM bookings k WHERE k.salon_id = s.id AND k.date >= ? AND k.status = 'completed') AS value30,
      (SELECT COUNT(*) FROM bookings k WHERE k.salon_id = s.id AND k.via_request = 1 AND k.created_at >= ?) AS requests30,
      (SELECT COUNT(*) FROM bookings k WHERE k.salon_id = s.id AND k.via_request = 1 AND k.created_at >= ? AND k.answered_at IS NOT NULL AND k.status != 'rejected') AS accepted30,
      (SELECT COUNT(*) FROM customer_salons c WHERE c.salon_id = s.id) AS customers,
      (SELECT MAX(created_at) FROM bookings k WHERE k.salon_id = s.id) AS last_booking,
      (u.password_hash IS NOT NULL AND u.must_change_pw = 0) AS owner_active
    FROM salons s LEFT JOIN users u ON u.id = s.owner_id ORDER BY s.approved, s.created_at DESC`).all(from30, from30, Date.now() - 30 * 864e5, Date.now() - 30 * 864e5)
    .map(r => ({ ...salonOut(r), code: r.invite_token, ownerPhone: r.owner_phone || '', ownerName: r.owner_name || '', barbers: r.barbers, services: r.services, bookings30: r.bookings30,
      value30: r.value30, requests30: r.requests30, accepted30: r.accepted30, customers: r.customers, lastBookingAt: r.last_booking || null, ownerSignedIn: !!r.owner_active }));
  const q1 = sql => db.prepare(sql).get().n;
  const totals = {
    salonsLive: salons.filter(s => s.approved).length, salonsHidden: salons.filter(s => !s.approved).length,
    barbers: q1('SELECT COUNT(*) n FROM barbers WHERE deleted = 0 AND active = 1'),
    customers: q1(`SELECT COUNT(*) n FROM users u WHERE u.email IS NOT NULL OR (u.phone IS NOT NULL AND EXISTS (SELECT 1 FROM bookings b WHERE b.user_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM salons s WHERE s.owner_id = u.id))`),
    bookings: q1("SELECT COUNT(*) n FROM bookings WHERE status NOT IN ('requested', 'rejected', 'expired')"),
    visitValue: q1("SELECT COALESCE(SUM(total), 0) n FROM bookings WHERE status = 'completed'"),
    openRequests: db.prepare("SELECT COUNT(*) n FROM bookings WHERE status = 'requested' AND hold_until > ?").get(Date.now()).n,
  };
  return { salons, live: totals.salonsLive, totals, stats: [windowStats(1), windowStats(7), windowStats(30)] };
});
/** Ykyoo adds a salon: the owner's account (mobile + a first password they change at first sign-in) and the salon.
    The owner then signs in and completes the details (photo, address, hours, barbers, services). */
route('POST', '/api/admin/salons', { auth: true }, ctx => {
  requireAdmin(ctx);
  const b = ctx.body;
  const ownerName = str(b.ownerName, { field: 'the owner\'s name', min: 2, max: 40 });
  const phone = phoneOf(b.ownerPhone, 'the owner\'s 10-digit mobile number');
  const password = passwordOf(b.password, 'first password');
  const name = str(b.salonName, { field: 'the salon name', min: 2, max: 50 });
  const type = ['men', 'women', 'unisex'].includes(b.type) ? b.type : 'men';
  const city = CITIES[b.city] ? b.city : 'Kondotty';
  const area = str(b.area, { field: 'the area', max: 40 });
  if (ADMIN_PHONES.has(phone)) throw new HttpError(400, 'That is a Ykyoo admin number. Use the owner\'s own number.');
  if (db.prepare('SELECT 1 FROM barbers WHERE phone = ? AND deleted = 0').get(phone)) throw new HttpError(400, 'That number is a barber at a salon on Ykyoo.');
  const existing = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  if (existing && db.prepare('SELECT 1 FROM salons WHERE owner_id = ?').get(existing.id)) throw new HttpError(400, 'That number already owns a salon on Ykyoo.');
  const id = U.newId('s'), code = newInviteToken();
  tx(() => {
    let ownerId = existing?.id;
    if (existing) db.prepare('UPDATE users SET name = ?, password_hash = ?, must_change_pw = 1 WHERE id = ?').run(ownerName, hashSecret(password), existing.id);
    else { ownerId = U.newId('u'); db.prepare('INSERT INTO users (id, phone, name, created_at, password_hash, must_change_pw) VALUES (?, ?, ?, ?, ?, 1)').run(ownerId, phone, ownerName, Date.now(), hashSecret(password)); }
    db.prepare(`INSERT INTO salons (id, owner_id, name, type, city, area, address, lat, lng, phone, open, close, closed_days, hue, about, gap_min, accepting, approved, created_at, invite_token)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '09:00', '21:00', '[]', ?, '', 0, 1, 1, ?, ?)`)
      .run(id, ownerId, name, type, city, area, area, CITIES[city].lat, CITIES[city].lng, phone, U.hashHue(name), Date.now(), code);
  });
  forgetPhone(phone);
  return { salon: { ...salonOut(getSalon(id)), code } };
});
/** Everything about one salon, for the Ykyoo team. */
route('GET', '/api/admin/salons/:id', { auth: true }, ctx => {
  requireAdmin(ctx);
  const s = getSalon(ctx.params.id); if (!s) throw new HttpError(404, 'Salon not found');
  const owner = db.prepare('SELECT name, phone, created_at, must_change_pw, password_hash IS NOT NULL AS has_pw FROM users WHERE id = ?').get(s.owner_id) || {};
  const svcMap = barberServiceMap();
  return {
    salon: { ...salonOut(s), code: s.invite_token },
    owner: { name: owner.name || '', phone: owner.phone || '', since: owner.created_at || null, signedIn: !!owner.has_pw && !owner.must_change_pw },
    barbers: db.prepare(`SELECT ${BARBER_COLS} FROM barbers WHERE salon_id = ? AND deleted = 0`).all(s.id).map(r => barberOut(r, svcMap, true)),
    services: db.prepare('SELECT * FROM services WHERE salon_id = ? AND deleted = 0 ORDER BY rowid').all(s.id).map(serviceOut),
    customers: db.prepare('SELECT COUNT(*) n FROM customer_salons WHERE salon_id = ?').get(s.id).n,
    counts: salonCounts(s.id),
    bookings: db.prepare(`${BOOKING_SELECT} WHERE b.salon_id = ? ORDER BY b.created_at DESC LIMIT 40`).all(s.id).map(bookingOut),
  };
});
/** Customers (email accounts, and mobile accounts that booked), newest first; q searches name / email / mobile. */
route('GET', '/api/admin/customers', { auth: true }, ctx => {
  requireAdmin(ctx);
  const q = String(ctx.query?.q || '').trim().toLowerCase().slice(0, 60);
  const like = '%' + q.replace(/[%_]/g, '') + '%';
  const rows = db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.contact_phone, u.created_at,
      (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id AND b.status NOT IN ('requested', 'rejected', 'expired')) AS bookings,
      (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id AND b.status = 'completed') AS visits,
      (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id AND b.status = 'noshow') AS noshows,
      (SELECT MAX(b.created_at) FROM bookings b WHERE b.user_id = u.id) AS last_booking,
      (SELECT GROUP_CONCAT(s.name, ', ') FROM customer_salons c JOIN salons s ON s.id = c.salon_id WHERE c.user_id = u.id) AS salons
    FROM users u
    WHERE (u.email IS NOT NULL OR (u.phone IS NOT NULL AND EXISTS (SELECT 1 FROM bookings b WHERE b.user_id = u.id) AND NOT EXISTS (SELECT 1 FROM salons s WHERE s.owner_id = u.id)))
      AND (? = '' OR LOWER(u.name) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ? OR COALESCE(u.phone, '') LIKE ? OR COALESCE(u.contact_phone, '') LIKE ?)
    ORDER BY u.created_at DESC LIMIT 300`).all(q, like, like, like, like);
  return { customers: rows.map(r => ({ id: r.id, name: r.name, email: r.email, phone: r.phone, contactPhone: r.contact_phone, joined: r.created_at,
    bookings: r.bookings, visits: r.visits, noShows: r.noshows, lastBookingAt: r.last_booking, salons: r.salons || '' })) };
});

/** What deleting a salon would remove, and what blocks it (upcoming bookings / open requests). */
function salonCounts(salonId) {
  const n = U.istNow();
  const q = (sql, ...a) => db.prepare(sql).get(salonId, ...a).n;
  return {
    bookings: q('SELECT COUNT(*) n FROM bookings WHERE salon_id = ?'),
    upcoming: q(`SELECT COUNT(*) n FROM bookings WHERE salon_id = ? AND started_at IS NULL AND (status = 'confirmed' OR (status = 'requested' AND hold_until > ?))
      AND (date > ? OR (date = ? AND start + duration > ?))`, Date.now(), n.date, n.date, n.min),
    weddings: q('SELECT COUNT(*) n FROM artist_bookings ab JOIN artists a ON a.id = ab.artist_id WHERE a.salon_id = ?'),
    upcomingWeddings: q("SELECT COUNT(*) n FROM artist_bookings ab JOIN artists a ON a.id = ab.artist_id WHERE a.salon_id = ? AND ab.status IN ('requested', 'accepted') AND ab.date >= ?", n.date),
    ratings: q('SELECT COUNT(*) n FROM ratings WHERE salon_id = ?'),
    barbers: q('SELECT COUNT(*) n FROM barbers WHERE salon_id = ? AND deleted = 0'),
    services: q('SELECT COUNT(*) n FROM services WHERE salon_id = ? AND deleted = 0'),
  };
}
/** Ykyoo deletes a salon for good: the salon, its barbers, services, bookings, ratings, time off, photo and code.
    Refused while customers have upcoming bookings or waiting requests there (hide it, and cancel those first).
    The owner's account stays (it then shows "No salon on this number"); barbers' accounts stay too.
    The salon's name must be typed to confirm. */
route('POST', '/api/admin/salons/:id/delete', { auth: true }, ctx => {
  requireAdmin(ctx);
  const s = getSalon(ctx.params.id); if (!s) throw new HttpError(404, 'Salon not found');
  if (String(ctx.body.confirmName || '').trim().toLowerCase() !== s.name.trim().toLowerCase()) throw new HttpError(400, 'Type the salon’s name exactly to confirm');
  const k = salonCounts(s.id);
  if (k.upcoming) throw new HttpError(409, `${s.name} has ${k.upcoming} upcoming booking${k.upcoming > 1 ? 's' : ''} or waiting request${k.upcoming > 1 ? 's' : ''}. Hide the salon first, and let the owner cancel them (customers are told), then delete.`);
  if (k.upcomingWeddings) throw new HttpError(409, `${s.name} has ${k.upcomingWeddings} upcoming wedding booking${k.upcomingWeddings > 1 ? 's' : ''} or request${k.upcomingWeddings > 1 ? 's' : ''}. Ask the salon to decline or cancel them first (customers are told), then delete.`);
  const barberPhones = db.prepare("SELECT phone FROM barbers WHERE salon_id = ? AND phone IS NOT NULL AND phone != ''").all(s.id).map(b => b.phone);
  tx(() => {
    const ids = sql => `(SELECT id FROM ${sql} WHERE salon_id = ?)`;
    db.prepare(`DELETE FROM notifications WHERE booking_id IN ${ids('bookings')}`).run(s.id);
    db.prepare(`DELETE FROM barber_services WHERE barber_id IN ${ids('barbers')} OR service_id IN ${ids('services')}`).run(s.id, s.id);
    db.prepare(`DELETE FROM artist_bookings WHERE artist_id IN ${ids('artists')}`).run(s.id);
    for (const t of ['artists', 'ratings', 'bookings', 'time_off', 'customer_salons', 'salon_photos', 'barbers', 'services']) db.prepare(`DELETE FROM ${t} WHERE salon_id = ?`).run(s.id);
    db.prepare('DELETE FROM salons WHERE id = ?').run(s.id);
  });
  for (const p of barberPhones) forgetPhone(p);    // barbers are signed out (their accounts stay, with no salon)
  console.log(`[admin] salon deleted: ${s.name} (${s.id}) by ${ctx.user.phone} – ${k.bookings} bookings, ${k.barbers} barbers, ${k.services} services`);
  return { ok: true, deleted: { name: s.name, ...k } };
});

route('POST', '/api/admin/salons/:id/approve', { auth: true }, ctx => {
  requireAdmin(ctx);
  const s = getSalon(ctx.params.id);
  if (!s) throw new HttpError(404, 'Salon not found');
  const approved = ctx.body.approved ? 1 : 0;
  db.prepare('UPDATE salons SET approved = ? WHERE id = ?').run(approved, s.id);
  if (approved && !s.approved && s.owner_id) {
    const title = 'Your salon is live 🎉', body = `${s.name} is approved. Customers can now find you and book on Ykyoo.`;
    db.prepare('INSERT INTO notifications (id, user_id, booking_id, kind, title, body, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?)')
      .run(U.newId('n'), s.owner_id, 'approved', title, body, Date.now());
    push.pushToUser(s.owner_id, { title, body, tag: `approved-${s.id}`, url: '#/o/dashboard' });
  }
  return { salon: salonOut(getSalon(s.id)) };
});

/* ---- notifications ---- */
// phone alerts when the app is closed (Web Push)
route('POST', '/api/push/subscribe', { auth: true }, ctx => {
  if (!push.saveSubscription(ctx.user.id, ctx.body.subscription)) throw new HttpError(400, 'This browser’s push service is not supported');
  return { ok: true };
});
route('POST', '/api/push/unsubscribe', { auth: true }, ctx => { push.removeSubscription(ctx.user.id, ctx.body.endpoint); return { ok: true }; });
route('POST', '/api/push/test', { auth: true }, ctx => {
  const staff = rolesOf(ctx.user).role === 'barber';
  const n = push.pushToUser(ctx.user.id, staff
    ? { title: 'Phone alerts are on ✅', body: 'You’ll get an alert here for every new booking in your queue.', tag: 'test', url: '#/o/dashboard' }
    : { title: 'Phone alerts are on ✅', body: 'We’ll let you know here if your barber is running late or your booking changes.', tag: 'test', url: '#/c/bookings' });
  return { sent: n };
});
route('GET', '/api/notifications', { auth: true }, ctx => ({
  notifications: db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(ctx.user.id)
    .map(r => ({ id: r.id, bookingId: r.booking_id, kind: r.kind, title: r.title, body: r.body, createdAt: r.created_at, read: !!r.read })),
}));
route('POST', '/api/notifications/read', { auth: true }, ctx => { db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(ctx.user.id); return { ok: true }; });

/* ---- public data ---- */
route('GET', '/api/bootstrap', () => {
  const n = U.istNow();
  const svcMap = barberServiceMap();
  // Phase 1 / 1.5: no public salon list – invite-link customers load their one salon through /api/invite/:token
  if (!CUSTOMERS_OPEN) return { now: n, salons: [], barbers: [], services: [], busy: [],
    ratings: db.prepare('SELECT id, salon_id, barber_id, customer_name, stars, comment, at FROM ratings ORDER BY at DESC LIMIT 2000').all()
      .map(r => ({ id: r.id, salonId: r.salon_id, barberId: r.barber_id, customerName: publicName(r.customer_name), stars: r.stars, comment: r.comment, at: r.at })) };
  return {
    now: n,
    // only salons TrimSlot has approved are public (the owner loads their own through /api/staff/team)
    salons: db.prepare('SELECT * FROM salons WHERE approved = 1').all().map(salonOut),
    barbers: db.prepare(`SELECT ${BARBER_COLS} FROM barbers WHERE deleted = 0 AND salon_id IN (SELECT id FROM salons WHERE approved = 1)`).all().map(r => barberOut(r, svcMap)),
    services: db.prepare('SELECT * FROM services WHERE deleted = 0 AND salon_id IN (SELECT id FROM salons WHERE approved = 1) ORDER BY rowid').all().map(serviceOut),
    ratings: db.prepare('SELECT id, salon_id, barber_id, customer_name, stars, comment, at FROM ratings ORDER BY at DESC').all()
      .map(r => ({ id: r.id, salonId: r.salon_id, barberId: r.barber_id, customerName: publicName(r.customer_name), stars: r.stars, comment: r.comment, at: r.at })),
    // occupied time only – no customer details
    // real busy windows (follow delays and early finishes, include each salon's break)
    busy: (() => { const gaps = Object.fromEntries(db.prepare('SELECT id, gap_min FROM salons').all().map(s => [s.id, s.gap_min || 0]));
      return db.prepare(`SELECT salon_id, barber_id, date, start, duration, status, started_at, finished_at, delay_min, hold_until FROM bookings WHERE status NOT IN ('cancelled', 'noshow', 'rejected', 'expired') AND date >= ? AND date <= ?`)
        .all(n.date, U.addDays(n.date, U.BOOK_DAYS)).map(b => { const w = busyWindow(b, gaps[b.salon_id] || 0, n); return w && { salonId: b.salon_id, barberId: b.barber_id, date: b.date, start: w.start, end: w.end }; }).filter(Boolean)
        .concat(db.prepare('SELECT salon_id, barber_id, date, start, end FROM time_off WHERE date >= ? AND date <= ?').all(n.date, U.addDays(n.date, U.BOOK_DAYS))
          .map(t => ({ salonId: t.salon_id, barberId: t.barber_id, date: t.date, start: t.start, end: t.end }))); })(),
  };
});

/* ---- invite link: one salon's booking page, nothing else ---- */
function newInviteToken() { let code; do { code = U.salonCode(); } while (db.prepare('SELECT 1 FROM salons WHERE invite_token = ?').get(code)); return code; }
const codeMisses = new Map();
function inviteSalon(token, ip = '') {
  if (!INVITE_BOOKING) throw new HttpError(404, LINK_GONE_MSG);
  const now = Date.now(), h = codeMisses.get(ip) || { start: now, n: 0 };
  if (now - h.start > 3600e3) { h.start = now; h.n = 0; }
  if (h.n >= CODE_MISSES_PER_HOUR) throw new HttpError(429, 'Too many wrong codes. Please try again in an hour.');
  const t = U.normSalonCode(token);
  const s = U.SALON_CODE_RE.test(t) && db.prepare('SELECT * FROM salons WHERE invite_token = ?').get(t);
  if (!s) { h.n++; codeMisses.set(ip, h); throw new HttpError(404, LINK_GONE_MSG); }
  return s;
}
/** Everything a customer needs to book at one salon: details, barbers, services, ratings, busy times. */
function salonPayload(s, n = U.istNow()) {
  const svcMap = barberServiceMap();
  return {
    salon: salonOut(s),
    barbers: db.prepare(`SELECT ${BARBER_COLS} FROM barbers WHERE deleted = 0 AND salon_id = ?`).all(s.id).map(r => barberOut(r, svcMap)),
    services: db.prepare('SELECT * FROM services WHERE deleted = 0 AND salon_id = ? ORDER BY rowid').all(s.id).map(serviceOut),
    ratings: db.prepare('SELECT id, salon_id, barber_id, customer_name, stars, comment, at FROM ratings WHERE salon_id = ? ORDER BY at DESC LIMIT 200').all(s.id)
      .map(r => ({ id: r.id, salonId: r.salon_id, barberId: r.barber_id, customerName: publicName(r.customer_name), stars: r.stars, comment: r.comment, at: r.at })),
    busy: Array.from({ length: U.BOOK_DAYS }, (_, i) => U.addDays(n.date, i))
      .flatMap(date => busyWindows(s.id, date, n).map(w => ({ salonId: s.id, barberId: w.barberId, date, start: w.start, end: w.end }))),
  };
}
route('GET', '/api/invite/:token', ctx => {
  const s = inviteSalon(ctx.params.token, ctx.ip);
  const n = U.istNow();
  if (!s.approved) return { now: n, notOpen: true, salon: { id: s.id, name: s.name, city: s.city, area: s.area } };
  return { now: n, ...salonPayload(s, n) };
});

/* ---- My salons: a signed-in customer adds salons by code and books there ---- */
const mySalonIds = userId => db.prepare('SELECT salon_id FROM customer_salons WHERE user_id = ? ORDER BY created_at').all(userId).map(r => r.salon_id);
route('GET', '/api/my/salons', { auth: true }, ctx => {
  if (!INVITE_BOOKING) return { salons: [] };
  const n = U.istNow();
  return { now: n, salons: mySalonIds(ctx.user.id).map(getSalon).filter(s => s && s.approved).map(s => salonPayload(s, n)) };
});
route('POST', '/api/my/salons', { auth: true }, ctx => {
  const s = inviteSalon(ctx.body.code, ctx.ip);
  if (!s.approved) throw new HttpError(400, `${s.name} isn’t open for bookings on Ykyoo yet. Please try again in a few days.`);
  db.prepare('INSERT OR IGNORE INTO customer_salons (user_id, salon_id, created_at) VALUES (?, ?, ?)').run(ctx.user.id, s.id, Date.now());
  return { now: U.istNow(), ...salonPayload(s) };
});
route('DELETE', '/api/my/salons/:id', { auth: true }, ctx => {
  db.prepare('DELETE FROM customer_salons WHERE user_id = ? AND salon_id = ?').run(ctx.user.id, ctx.params.id);
  return { ok: true };
});
/* ---------------- Wedding artists: bride & groom stylists and mehendi artists ----------------
   Full-day work: a customer picks an artist and a free day (from tomorrow, up to a year ahead) and sends a request;
   the artist (or, for a salon's artist, the salon owner) accepts or declines. One accepted booking per artist per day;
   accepting one declines the other requests for that day. Artists are listed publicly (no salon code needed). */
const ARTIST_SERVICES = ['bride', 'groom', 'mehendi'];
const ARTIST_GENDERS = ['ladies', 'gents'];
const ARTIST_DAYS = 365;
const niceDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function artistOut(a) {
  const salon = a.salon_id ? db.prepare('SELECT id, name, area, city FROM salons WHERE id = ?').get(a.salon_id) : null;
  return { id: a.id, name: a.name, service: a.service, gender: a.gender, city: a.city, area: a.area, about: a.about, priceFrom: a.price_from,
    hue: a.hue, active: !!a.active, barberId: a.barber_id || null, photoV: a.barber_id ? (db.prepare('SELECT photo_v FROM barbers WHERE id = ?').get(a.barber_id)?.photo_v || 0) : 0,
    salon: salon ? { id: salon.id, name: salon.name, area: salon.area, city: salon.city } : null };
}
const bookedDays = (aid, from) => db.prepare("SELECT DISTINCT date FROM artist_bookings WHERE artist_id = ? AND status = 'accepted' AND date >= ? ORDER BY date").all(aid, from).map(r => r.date);
const ARTIST_SELECT = `SELECT ab.*, a.name AS artist_name, a.service AS artist_service FROM artist_bookings ab JOIN artists a ON a.id = ab.artist_id`;
const artistBookingOut = r => ({ id: r.id, code: r.code, artistId: r.artist_id, artistName: r.artist_name, service: r.artist_service, date: r.date, note: r.note,
  status: r.status, customerName: r.customer_name, customerPhone: r.customer_phone, cancelledBy: r.cancelled_by, cancelReason: r.cancel_reason || null, createdAt: r.created_at, answeredAt: r.answered_at });
function artistDate(v) {
  const d = String(v || ''), today = U.istNow().date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d <= today || d > U.addDays(today, ARTIST_DAYS)) throw new HttpError(400, 'Please pick a day from tomorrow onwards');
  return d;
}
/** Who answers an artist's requests: their own account, or the salon owner and the barber's own sign-in. */
function artistUsers(a) {
  const ids = new Set();
  if (a.user_id) ids.add(a.user_id);
  if (a.salon_id) { const o = db.prepare('SELECT owner_id FROM salons WHERE id = ?').get(a.salon_id); if (o) ids.add(o.owner_id); }
  if (a.barber_id) { const b = db.prepare('SELECT phone FROM barbers WHERE id = ?').get(a.barber_id); const u = b?.phone && db.prepare('SELECT id FROM users WHERE phone = ?').get(b.phone); if (u) ids.add(u.id); }
  return [...ids];
}
/** The artists the signed-in person answers for. */
function myArtists(user) {
  return db.prepare(`SELECT a.* FROM artists a LEFT JOIN salons s ON s.id = a.salon_id LEFT JOIN barbers b ON b.id = a.barber_id
    WHERE a.user_id = ? OR s.owner_id = ? OR (b.phone IS NOT NULL AND b.phone = ? AND b.deleted = 0)`).all(user.id, user.id, user.phone || '#');
}
function tellUser(userId, title, body, url, emailLines) {
  if (!userId) return;
  db.prepare('INSERT INTO notifications (id, user_id, booking_id, kind, title, body, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?)')
    .run(U.newId('n'), userId, 'artist', title, body, Date.now());
  push.pushToUser(userId, { title, body, tag: 'artist-' + Date.now(), url });
  const u = db.prepare('SELECT email, phone FROM users WHERE id = ?').get(userId);
  if (u && u.email && !u.phone && emailLines) mail.sendMailLater(u.email, title, { title, lines: emailLines, button: { label: 'Open Ykyoo', url: `${APP_URL}/${url}` } });
}
const activeArtist = id => db.prepare('SELECT a.* FROM artists a LEFT JOIN salons s ON s.id = a.salon_id LEFT JOIN barbers b ON b.id = a.barber_id WHERE a.id = ? AND a.active = 1 AND (a.salon_id IS NULL OR s.approved = 1) AND (a.barber_id IS NULL OR (b.deleted = 0 AND b.active = 1))').get(id);

route('GET', '/api/artists', () => ({ artists: db.prepare(`SELECT a.* FROM artists a LEFT JOIN salons s ON s.id = a.salon_id LEFT JOIN barbers b ON b.id = a.barber_id
  WHERE a.active = 1 AND (a.salon_id IS NULL OR s.approved = 1) AND (a.barber_id IS NULL OR (b.deleted = 0 AND b.active = 1)) ORDER BY a.created_at`).all().map(artistOut) }));
route('GET', '/api/artists/:id', ctx => {
  const a = activeArtist(ctx.params.id); if (!a) throw new HttpError(404, 'This artist is not taking bookings on Ykyoo right now');
  const today = U.istNow().date;
  return { today, artist: artistOut(a), booked: bookedDays(a.id, today) };
});
route('POST', '/api/artist-bookings', { auth: true }, ctx => {
  const b = ctx.body;
  const a = activeArtist(String(b.artistId || '')); if (!a) throw new HttpError(404, 'This artist is not taking bookings on Ykyoo right now');
  if (artistUsers(a).includes(ctx.user.id)) throw new HttpError(400, 'You can\'t book yourself');
  const date = artistDate(b.date);
  const name = str(b.name || ctx.user.name, { field: 'your name', min: 2, max: 40 });
  const note = str(b.note, { field: 'a note', max: 300, required: false });
  const id = U.newId('w'), code = String(crypto.randomInt(100000, 1000000));
  tx(() => {
    if (bookedDays(a.id, date).includes(date)) throw new HttpError(409, `${a.name} is booked on that day. Please pick another day.`);
    if (db.prepare("SELECT 1 FROM artist_bookings WHERE artist_id = ? AND user_id = ? AND date = ? AND status IN ('requested', 'accepted')").get(a.id, ctx.user.id, date))
      throw new HttpError(409, 'You already sent a request for this day');
    db.prepare('INSERT INTO artist_bookings (id, code, artist_id, user_id, customer_name, customer_phone, date, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, code, a.id, ctx.user.id, name, ctx.user.contact_phone || ctx.user.phone || '', date, note, 'requested', Date.now());
  });
  artistUsers(a).forEach(uid => tellUser(uid, '💍 New booking request', `${name} asks ${a.name} for ${niceDate(date)}. Open Ykyoo to accept or decline.`, '#/o/artist'));
  return { booking: artistBookingOut(db.prepare(`${ARTIST_SELECT} WHERE ab.id = ?`).get(id)) };
});
route('GET', '/api/my/artist-bookings', { auth: true }, ctx => ({
  bookings: db.prepare(`${ARTIST_SELECT} WHERE ab.user_id = ? ORDER BY ab.date DESC LIMIT 100`).all(ctx.user.id).map(artistBookingOut),
}));
route('POST', '/api/artist-bookings/:id/cancel', { auth: true }, ctx => {
  const r = db.prepare(`${ARTIST_SELECT} WHERE ab.id = ? AND ab.user_id = ?`).get(ctx.params.id, ctx.user.id);
  if (!r) throw new HttpError(404, 'Booking not found');
  if (!['requested', 'accepted'].includes(r.status) || r.date <= U.istNow().date) throw new HttpError(400, 'This booking can no longer be cancelled here. Please call the artist.');
  db.prepare("UPDATE artist_bookings SET status = 'cancelled', cancelled_by = 'customer' WHERE id = ?").run(r.id);
  const a = db.prepare('SELECT * FROM artists WHERE id = ?').get(r.artist_id);
  artistUsers(a).forEach(uid => tellUser(uid, 'Booking cancelled', `${r.customer_name} cancelled ${a.name}'s booking for ${niceDate(r.date)}. The day is free again.`, '#/o/artist'));
  return { ok: true };
});
/* the artist's side (an independent artist, a salon owner or a barber who is an artist) */
route('GET', '/api/artist/me', { auth: true }, ctx => {
  const list = myArtists(ctx.user), today = U.istNow().date;
  const ids = list.map(a => a.id);
  return { today, artists: list.map(artistOut),
    bookings: ids.length ? db.prepare(`${ARTIST_SELECT} WHERE ab.artist_id IN (${ids.map(() => '?').join(',')}) AND ab.date >= ? ORDER BY ab.date, ab.created_at`).all(...ids, today).map(artistBookingOut) : [] };
});
route('POST', '/api/artist/bookings/:id/:act', { auth: true }, ctx => {
  const act = ctx.params.act;
  if (!['accept', 'decline', 'cancel'].includes(act)) throw new HttpError(404, 'Not found');
  const r = db.prepare(`${ARTIST_SELECT} WHERE ab.id = ?`).get(ctx.params.id);
  const a = r && myArtists(ctx.user).find(x => x.id === r.artist_id);
  if (!a) throw new HttpError(404, 'Booking not found');
  if (act === 'cancel') {        // the artist can't make a day they accepted (for example, they are ill)
    if (r.status !== 'accepted' || r.date < U.istNow().date) throw new HttpError(400, 'Only a confirmed day that is still to come can be cancelled');
    const reason = str(ctx.body.reason, { field: 'reason', max: 120, required: false });
    db.prepare("UPDATE artist_bookings SET status = 'cancelled', cancelled_by = 'artist', cancel_reason = ? WHERE id = ?").run(reason || null, r.id);
    const text = `Sorry, ${a.name} had to cancel your booking for ${niceDate(r.date)}${reason ? ` (${reason})` : ''}.`;
    tellUser(r.user_id, 'Booking cancelled by the artist', text, '#/k/bookings', [text, 'Please book another artist or pick another day in Ykyoo.']);
    return { ok: true };
  }
  if (r.status !== 'requested') throw new HttpError(400, 'This request was already answered or cancelled');
  if (act === 'accept') {
    let others = [];
    tx(() => {
      if (bookedDays(a.id, r.date).includes(r.date)) throw new HttpError(409, `${a.name} already has a booking on this day`);
      db.prepare("UPDATE artist_bookings SET status = 'accepted', answered_at = ? WHERE id = ?").run(Date.now(), r.id);
      others = db.prepare("SELECT user_id FROM artist_bookings WHERE artist_id = ? AND date = ? AND status = 'requested'").all(a.id, r.date);
      db.prepare("UPDATE artist_bookings SET status = 'rejected', answered_at = ? WHERE artist_id = ? AND date = ? AND status = 'requested'").run(Date.now(), a.id, r.date);
    });
    tellUser(r.user_id, '💍 Booking accepted', `${a.name} accepted your booking for ${niceDate(r.date)}.`, '#/k/bookings', [`${a.name} accepted your booking for ${niceDate(r.date)}.`, 'Call them to plan the day.']);
    others.forEach(o => tellUser(o.user_id, 'Day not available', `${a.name} is booked on ${niceDate(r.date)}. Please pick another day.`, '#/k/bookings', [`${a.name} is booked on ${niceDate(r.date)}.`, 'Please pick another day.']));
  } else {
    db.prepare("UPDATE artist_bookings SET status = 'rejected', answered_at = ? WHERE id = ?").run(Date.now(), r.id);
    tellUser(r.user_id, 'Day not available', `${a.name} can't take ${niceDate(r.date)}. Please pick another day.`, '#/k/bookings', [`${a.name} can't take ${niceDate(r.date)}.`, 'Please pick another day.']);
  }
  return { ok: true };
});
function artistInput(b, prev = {}) {
  return {
    service: ARTIST_SERVICES.includes(b.service) ? b.service : prev.service || 'bride',
    gender: ARTIST_GENDERS.includes(b.gender) ? b.gender : prev.gender || 'ladies',
    about: b.about != null ? str(b.about, { field: 'about', max: 400, required: false }) : prev.about || '',
    priceFrom: b.priceFrom != null ? Math.max(0, Math.min(1000000, parseInt(b.priceFrom, 10) || 0)) : prev.price_from || 0,
  };
}
route('PATCH', '/api/artist/:id', { auth: true }, ctx => {
  const a = myArtists(ctx.user).find(x => x.id === ctx.params.id); if (!a) throw new HttpError(404, 'Not found');
  const d = artistInput(ctx.body, a);
  const active = ctx.body.active != null ? (ctx.body.active ? 1 : 0) : a.active;
  db.prepare('UPDATE artists SET service = ?, gender = ?, about = ?, price_from = ?, active = ? WHERE id = ?').run(d.service, d.gender, d.about, d.priceFrom, active, a.id);
  return { artist: artistOut(db.prepare('SELECT * FROM artists WHERE id = ?').get(a.id)) };
});
/* Salon owner: mark a barber/stylist as a wedding artist (or not). A salon can have several. */
route('PUT', '/api/owner/barbers/:id/artist', { owner: true }, ctx => {
  const b = ownedBarber(ctx);
  const prev = db.prepare('SELECT * FROM artists WHERE barber_id = ?').get(b.id);
  if (!ctx.body.on) { if (prev) db.prepare('UPDATE artists SET active = 0 WHERE id = ?').run(prev.id); return { artist: prev ? artistOut({ ...prev, active: 0 }) : null }; }
  const d = artistInput(ctx.body, prev || {});
  if (prev) db.prepare('UPDATE artists SET name = ?, service = ?, gender = ?, about = ?, price_from = ?, city = ?, area = ?, active = 1 WHERE id = ?')
    .run(b.name, d.service, d.gender, d.about, d.priceFrom, ctx.salon.city, ctx.salon.area, prev.id);
  else db.prepare('INSERT INTO artists (id, salon_id, barber_id, name, service, gender, city, area, about, price_from, hue, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(U.newId('a'), ctx.salon.id, b.id, b.name, d.service, d.gender, ctx.salon.city, ctx.salon.area, d.about, d.priceFrom, U.hashHue(b.name), Date.now());
  return { artist: artistOut(db.prepare('SELECT * FROM artists WHERE barber_id = ?').get(b.id)) };
});
route('GET', '/api/owner/artists', { owner: true }, ctx => ({ artists: db.prepare('SELECT * FROM artists WHERE salon_id = ?').all(ctx.salon.id).map(artistOut) }));
/* Ykyoo team adds an independent artist (no salon): their mobile and a first password, like a salon owner */
route('POST', '/api/admin/artists', { auth: true }, ctx => {
  requireAdmin(ctx);
  const b = ctx.body;
  const name = str(b.name, { field: 'the artist\'s name', min: 2, max: 40 });
  const phone = phoneOf(b.phone, 'the artist\'s 10-digit mobile number');
  const password = passwordOf(b.password, 'first password');
  const d = artistInput(b);
  const city = CITIES[b.city] ? b.city : 'Kondotty';
  const area = str(b.area, { field: 'the area', max: 40, required: false });
  if (ADMIN_PHONES.has(phone)) throw new HttpError(400, 'That is a Ykyoo admin number. Use the artist\'s own number.');
  const existing = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  if (existing && (db.prepare('SELECT 1 FROM salons WHERE owner_id = ?').get(existing.id) || db.prepare('SELECT 1 FROM artists WHERE user_id = ?').get(existing.id)))
    throw new HttpError(400, 'That number already has a salon or artist account on Ykyoo.');
  if (db.prepare('SELECT 1 FROM barbers WHERE phone = ? AND deleted = 0').get(phone)) throw new HttpError(400, 'That number is a barber at a salon on Ykyoo. Ask the salon owner to mark them as an artist instead.');
  const id = U.newId('a');
  tx(() => {
    let uid = existing?.id;
    if (existing) db.prepare('UPDATE users SET name = ?, password_hash = ?, must_change_pw = 1 WHERE id = ?').run(name, hashSecret(password), existing.id);
    else { uid = U.newId('u'); db.prepare('INSERT INTO users (id, phone, name, created_at, password_hash, must_change_pw) VALUES (?, ?, ?, ?, ?, 1)').run(uid, phone, name, Date.now(), hashSecret(password)); }
    db.prepare('INSERT INTO artists (id, user_id, name, service, gender, city, area, about, price_from, hue, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, uid, name, d.service, d.gender, city, area, d.about, d.priceFrom, U.hashHue(name), Date.now());
  });
  forgetPhone(phone);
  return { artist: artistOut(db.prepare('SELECT * FROM artists WHERE id = ?').get(id)) };
});
/** Owner: make a new link (the old one stops working). */
route('POST', '/api/owner/salon/invite', { owner: true }, ctx => {
  const token = newInviteToken();
  db.prepare('UPDATE salons SET invite_token = ? WHERE id = ?').run(token, ctx.salon.id);
  return { inviteToken: token };
});

route('GET', '/api/photos/:id', ctx => {
  const r = db.prepare('SELECT photo, photo_mime FROM barbers WHERE id = ? AND photo IS NOT NULL').get(ctx.params.id);
  if (!r) throw new HttpError(404, 'No photo');
  return { $raw: Buffer.from(r.photo, 'base64'), type: r.photo_mime || 'image/jpeg', cache: 'public, max-age=31536000, immutable' };
});

/* ---- customer bookings ---- */
route('GET', '/api/my/bookings', { auth: true }, ctx => ({
  bookings: db.prepare(`${BOOKING_SELECT} WHERE b.user_id = ? ORDER BY b.date DESC, b.start DESC LIMIT 300`).all(ctx.user.id).map(bookingOut),
}));

route('POST', '/api/bookings', { auth: true }, ctx => {
  const b = ctx.body;
  // through a salon's invite link → a request the salon accepts or rejects; otherwise the public flow (Phase 2)
  const hasCode = b.inviteToken != null && b.inviteToken !== '';
  const viaInvite = hasCode || b.request === true;           // a request at one of My salons (added with its code)
  let salon;
  if (viaInvite) {
    if (!INVITE_BOOKING) throw new HttpError(403, CUSTOMERS_CLOSED_MSG);
    if (hasCode) {
      salon = inviteSalon(b.inviteToken, ctx.ip);
      if (salon.id !== String(b.salonId || salon.id)) throw new HttpError(403, LINK_GONE_MSG);
    } else {
      salon = getSalon(String(b.salonId || ''));
      if (!salon || !db.prepare('SELECT 1 FROM customer_salons WHERE user_id = ? AND salon_id = ?').get(ctx.user.id, salon.id)) throw new HttpError(403, 'Add this salon with its code first.');
    }
    if (!salon.approved) throw new HttpError(400, 'This salon isn’t open for bookings yet.');
    db.prepare('INSERT OR IGNORE INTO customer_salons (user_id, salon_id, created_at) VALUES (?, ?, ?)').run(ctx.user.id, salon.id, Date.now());
  } else {
    if (!CUSTOMERS_OPEN) throw new HttpError(403, CUSTOMERS_CLOSED_MSG);
    salon = getSalon(String(b.salonId || ''));
    if (!salon || !salon.approved) throw new HttpError(404, 'Salon not found');
  }
  const contact = ctx.user.phone || ctx.user.contact_phone;
  if (!contact) throw new HttpError(400, 'Please add your mobile number in your details first, so the salon can reach you.');
  if (!salon.accepting) throw new HttpError(400, 'This salon is not taking online bookings right now');
  const svcs = salonServices(salon.id, b.serviceIds);
  const duration = svcs.reduce((a, s) => a + s.duration, 0);
  const total = svcs.reduce((a, s) => a + s.price, 0);
  const name = str(b.name || ctx.user.name, { field: 'your name', min: 2, max: 40 });

  if (!U.isValidDate(b.date)) throw new HttpError(400, 'Invalid date');
  const date = b.date, start = int(b.start, { field: 'time', max: 24 * 60 });
  const now = U.istNow();
  if (date < now.date || date > U.addDays(now.date, U.BOOK_DAYS - 1)) throw new HttpError(400, `You can book up to ${U.BOOK_DAYS} days ahead`);
  if (JSON.parse(salon.closed_days).includes(U.dayOfWeek(date))) throw new HttpError(400, 'The salon is closed on this day');
  const open = U.toMin(salon.open), close = U.toMin(salon.close);
  if (start < open || start + duration > close || (start - open) % (salon.gap_min ? 15 : U.SLOT_STEP) !== 0) throw new HttpError(400, 'This time is outside salon hours');
  if (date === now.date && start < now.min) throw new HttpError(400, 'This time has already passed. Please pick a later slot.');

  const out = tx(() => {
    const upcoming = db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'confirmed' AND started_at IS NULL
      AND (date > ? OR (date = ? AND start + duration > ?))`).get(ctx.user.id, now.date, now.date, now.min).n;
    if (upcoming >= MAX_UPCOMING) throw new HttpError(409, `You already have ${MAX_UPCOMING} upcoming bookings. Please finish or cancel one first.`);
    if (viaInvite) {
      const open = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'requested' AND hold_until > ?").get(ctx.user.id, Date.now()).n;
      if (open >= MAX_REQUESTS) throw new HttpError(409, `You already have ${MAX_REQUESTS} requests waiting for an answer. Please wait for the salon, or cancel one.`);
      const sameDay = db.prepare("SELECT 1 FROM bookings WHERE user_id = ? AND salon_id = ? AND date = ? AND (status = 'confirmed' OR (status = 'requested' AND hold_until > ?))").get(ctx.user.id, salon.id, date, Date.now());
      if (sameDay) throw new HttpError(409, 'You already have a booking or request at this salon on that day. Cancel it first to pick another time.');
    }
    const barberId = String(b.barberId || 'any');
    const barbers = eligibleBarbers(salon.id, svcs.map(s => s.id)).filter(x => barberId === 'any' || x.id === barberId);
    if (!barbers.length) throw new HttpError(400, barberId === 'any' ? 'No stylist offers all of these services together. Try booking them separately.' : 'This stylist does not offer all the selected services. Please choose another.');
    const busy = busyWindows(salon.id, date, now);
    const clashW = clashesWith(start, duration, salon.gap_min || 0);
    const free = barbers.filter(br => !busy.some(w => w.barberId === br.id && clashW(w)));
    if (!free.length) throw new HttpError(409, 'Sorry, that time is no longer free. Please pick another time.');
    const clash = overlaps(start, duration);
    const mine = db.prepare(`SELECT start, duration FROM bookings WHERE user_id = ? AND date = ? AND (status = 'confirmed' OR (status = 'requested' AND hold_until > ?))`).all(ctx.user.id, date, Date.now());
    if (mine.some(clash)) throw new HttpError(409, 'You already have a booking at this time.');
    const load = id => busy.filter(x => x.barberId === id).length;
    const barber = free.sort((a, c) => load(a.id) - load(c.id))[0];

    const id = U.newId('k');
    const snapshot = svcs.map(s => ({ id: s.id, name: s.name, price: s.price, duration: s.duration }));
    // a request holds the slot HOLD_MINUTES of the salon's OPENING time (a request at closing time waits for the
    // salon to open), never past the slot's start; the first request in wins – this runs in one transaction
    let holdUntil = null;
    if (viaInvite) {
      const slotMs = slotStartMs(date, start);
      const t0 = Date.now();
      holdUntil = Math.min(holdEnd(salon, t0, HOLD_MINUTES), slotMs);
      if (openMsBetween(salon, t0, holdUntil) < Math.min(MIN_ANSWER_MIN, HOLD_MINUTES) * 60e3) {
        throw new HttpError(409, 'That time is too soon for the salon to confirm (they need a few open minutes to answer). Please pick a later time, or call the salon.');
      }
    }
    db.prepare(`INSERT INTO bookings (id, code, salon_id, barber_id, barber_name, user_id, customer_name, customer_phone, services, duration, total, date, start, status, source, created_by, created_at, hold_until)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?, ?)`)
      .run(id, U.bookingCode(), salon.id, barber.id, barber.name, ctx.user.id, name, contact, JSON.stringify(snapshot), duration, total, date, start, viaInvite ? 'requested' : 'confirmed', ctx.user.id, Date.now(), holdUntil);
    if (viaInvite) db.prepare('UPDATE bookings SET via_request = 1 WHERE id = ?').run(id);
    if (!ctx.user.name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, ctx.user.id);
    if (!viaInvite) recomputeDelays(salon.id, barber.id, date);
    return { booking: bookingOut(getBooking(id)) };
  });
  if (viaInvite) { notifyStaffRequest(out.booking.id); bookingEmail(out.booking.id, 'received'); }
  else notifyBarber(out.booking.id, ctx.user.id);
  return out;
});

/** Opening stretches of a salon from a moment on, day by day: [{ from, to }] in ms (closed days skipped). */
function* openStretches(salon, fromMs) {
  const open = U.toMin(salon.open), close = U.toMin(salon.close), closed = JSON.parse(salon.closed_days);
  let date = U.istAt(fromMs).date;
  for (let i = 0; i < 14; i++, date = U.addDays(date, 1)) {
    if (closed.includes(U.dayOfWeek(date))) continue;
    const to = slotStartMs(date, close); if (to <= fromMs) continue;
    yield { from: Math.max(fromMs, slotStartMs(date, open)), to };
  }
}
/** When `minutes` of the salon's opening time have passed after fromMs. */
function holdEnd(salon, fromMs, minutes) {
  let need = minutes * 60e3;
  for (const s of openStretches(salon, fromMs)) { const take = Math.min(need, s.to - s.from); need -= take; if (need <= 0) return s.from + take; }
  return fromMs + minutes * 60e3;
}
/** Opening time (ms) between two moments. */
function openMsBetween(salon, a, b) {
  let ms = 0;
  for (const s of openStretches(salon, a)) { if (s.from >= b) break; ms += Math.min(s.to, b) - s.from; }
  return ms;
}
/** ms timestamp of a slot (IST date + minutes of the day). */
const slotStartMs = (date, min) => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d, 0, min) - 330 * 60e3; };
const dayText = date => { const t = U.istNow().date; return date === t ? 'today' : date === U.addDays(t, 1) ? 'tomorrow'
  : new Date(date + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); };

/** New request → the chosen barber (if they have a login) and the owner: push + in-app. */
function notifyStaffRequest(bookingId) {
  const b = getBooking(bookingId);
  const ids = new Set();
  const barberUser = db.prepare(`SELECT u.id FROM barbers br JOIN users u ON u.phone = br.phone WHERE br.id = ? AND br.phone IS NOT NULL AND br.phone != ''`).get(b.barber_id);
  if (barberUser) ids.add(barberUser.id);
  const owner = db.prepare('SELECT owner_id FROM salons WHERE id = ?').get(b.salon_id);
  if (owner?.owner_id) ids.add(owner.owner_id);
  const title = 'New booking request ⏳';
  const services = JSON.parse(b.services).map(v => v.name).join(', ');
  const mins = Math.max(1, Math.round((b.hold_until - Date.now()) / 60e3));
  const by = mins > 60 ? `by ${dayText(U.istAt(b.hold_until).date)}, ${U.timeLabel(U.istAt(b.hold_until).min)}` : `within ${mins} min`;
  const body = `${b.customer_name} · ${services} · ${dayText(b.date)}, ${U.timeLabel(b.start)} with ${b.barber_name}. Accept or reject ${by}.`;
  for (const id of ids) {
    db.prepare('INSERT INTO notifications (id, user_id, booking_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(U.newId('n'), id, b.id, 'request', title, body, Date.now());
    push.pushToUser(id, { title, body, tag: `request-${b.id}`, url: '#/o/dashboard' });
  }
}
/** Emails about a request: received / confirmed / rejected / expired (email customers only). */
function bookingEmail(bookingId, kind) {
  const b = getBooking(bookingId);
  const u = b?.user_id && db.prepare('SELECT email FROM users WHERE id = ?').get(b.user_id);
  if (!u?.email) return;
  const s = getSalon(b.salon_id);
  const when = `${dayText(b.date)}, ${U.timeLabel(b.start)}`;
  const services = JSON.parse(b.services).map(v => v.name).join(', ');
  const link = { label: 'Open your booking', url: `${APP_URL}/#/k/req/${b.id}` };
  const t = {
    received: [`Request sent to ${s.name}`, { title: 'We sent your request', lines: [
      `${s.name} will confirm your ${services} on ${when} ${b.hold_until - Date.now() > 60 * 60e3 ? `by ${dayText(U.istAt(b.hold_until).date)}, ${U.timeLabel(U.istAt(b.hold_until).min)} (after they open)` : `within ${Math.max(1, Math.round((b.hold_until - Date.now()) / 60e3))} minutes`}.`,
      'The time is held for you until then. We will email you their answer.'], button: link }],
    confirmed: [`Confirmed: ${s.name}, ${when}`, { title: 'Your booking is confirmed ✅', lines: [
      { html: `<b>${mail.escHtml(s.name)}</b><br>${mail.escHtml(s.address)}, ${mail.escHtml(s.city)}`, text: `${s.name}\n${s.address}, ${s.city}` },
      `When: ${when}`, `Service: ${services} (${b.duration} min, pay ${'₹' + b.total} at the salon)`, `Barber: ${b.barber_name}`, `Booking code: ${b.code}`,
      { html: `<a href="https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}">Open in Google Maps</a>`, text: `Map: https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}` },
      'Can’t come? Please cancel in Ykyoo so someone else can take the time.'], button: link }],
    rejected: [`${s.name} couldn’t take your booking`, { title: 'Sorry, that time isn’t available', lines: [
      `${s.name} couldn’t accept your ${services} on ${when}${b.reject_reason ? ` (${b.reject_reason})` : ''}.`, 'Please pick another time.'], button: { label: 'Book another time', url: `${APP_URL}/#/k/salon/${s.id}` } }],
    expired: [`No answer yet from ${s.name}`, { title: 'Your request ran out of time', lines: [
      `${s.name} didn’t answer your request for ${when} in time, so it was released.`, 'You can send a new request, or call the salon.'], button: { label: 'Book again', url: `${APP_URL}/#/k/salon/${s.id}` } }],
  }[kind];
  if (t) mail.sendMailLater(u.email, t[0], t[1]);
}
/** In-app + push to the customer about their request. */
function tellCustomer(b, kind, title, body) {
  if (!b.user_id) return;
  db.prepare('INSERT INTO notifications (id, user_id, booking_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(U.newId('n'), b.user_id, b.id, kind, title, body, Date.now());
  push.pushToUser(b.user_id, { title, body, tag: `${kind}-${b.id}`, url: `#/k/req/${b.id}` });
}
/** Unanswered requests whose hold has run out → 'expired' (slot free again). Runs every minute and at start-up. */
function expireRequests() {
  const due = db.prepare(`${BOOKING_SELECT} WHERE b.status = 'requested' AND b.hold_until <= ?`).all(Date.now());
  for (const b of due) {
    if (!db.prepare("UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'requested'").run(b.id).changes) continue;
    tellCustomer(b, 'expired', 'Request ran out of time', `${b.salon_name} didn't answer your request for ${dayText(b.date)}, ${U.timeLabel(b.start)} in time. You can send a new one.`);
    bookingEmail(b.id, 'expired');
  }
  return due.length;
}

route('POST', '/api/bookings/:id/cancel', { auth: true }, ctx => {
  const b = getBooking(ctx.params.id);
  if (!b || b.user_id !== ctx.user.id) throw new HttpError(404, 'Booking not found');
  if (b.status === 'requested') {      // withdrawing a request doesn't count as a cancellation on the customer's record
    db.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_by = 'request' WHERE id = ? AND status = 'requested'`).run(b.id);
    return { booking: bookingOut(getBooking(b.id)) };
  }
  if (b.status !== 'confirmed' || b.started_at || isPast(b)) throw new HttpError(400, 'This booking can no longer be cancelled');
  db.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_by = 'customer' WHERE id = ?`).run(b.id);
  recomputeDelays(b.salon_id, b.barber_id, b.date);
  notifyBarber(b.id, ctx.user.id, 'cancel');
  return { booking: bookingOut(getBooking(b.id)) };
});

route('POST', '/api/bookings/:id/rate', { auth: true }, ctx => {
  const b = getBooking(ctx.params.id);
  if (!b || b.user_id !== ctx.user.id) throw new HttpError(404, 'Booking not found');
  if (b.rated) throw new HttpError(400, 'You have already rated this visit');
  const n = U.istNow();
  const endedLongAgo = b.date < n.date || (b.date === n.date && b.start + b.duration + RATE_AFTER_MIN <= n.min);
  if (!(b.status === 'completed' || (b.status === 'confirmed' && !b.started_at && endedLongAgo))) throw new HttpError(400, 'You can rate after your appointment');
  const stars = int(ctx.body.stars, { field: 'rating', min: 1, max: 5 });
  const comment = str(ctx.body.comment, { field: 'comment', max: 300, required: false });
  tx(() => {
    db.prepare('INSERT INTO ratings (id, salon_id, barber_id, booking_id, user_id, customer_name, stars, comment, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(U.newId('r'), b.salon_id, b.barber_id, b.id, ctx.user.id, b.customer_name, stars, comment, Date.now());
  });
  return { ok: true };
});

/* ---- salon staff: owner sees everything, a barber only their own ---- */
route('GET', '/api/staff/bookings', { staff: true }, ctx => {
  const from = U.addDays(U.istNow().date, -31);
  const rows = ctx.barberId
    ? db.prepare(`${BOOKING_SELECT} WHERE b.salon_id = ? AND b.barber_id = ? AND b.date >= ? ORDER BY b.date, b.start LIMIT 3000`).all(ctx.salon.id, ctx.barberId, from)
    : db.prepare(`${BOOKING_SELECT} WHERE b.salon_id = ? AND b.date >= ? ORDER BY b.date, b.start LIMIT 5000`).all(ctx.salon.id, from);
  const since = U.addDays(U.istNow().date, -RISK_DAYS);
  // email customers' contact numbers aren't verified: their record is kept per account, never merged by number
  const emailUsers = new Set(db.prepare('SELECT id FROM users WHERE email IS NOT NULL AND phone IS NULL').all().map(u => u.id));
  const keyOf = r => (r.user_id && emailUsers.has(r.user_id) ? 'u:' + r.user_id : r.customer_phone);
  const rec = new Map();
  for (const r of db.prepare(`SELECT user_id, customer_phone, status, cancelled_by FROM bookings WHERE date >= ? AND (customer_phone != '' OR user_id IS NOT NULL)`).all(since)) {
    const k = keyOf(r); if (!k) continue;
    const x = rec.get(k) || { ns: 0, cx: 0 };
    if (r.status === 'noshow') x.ns++;
    if (r.status === 'cancelled' && r.cancelled_by === 'customer') x.cx++;
    rec.set(k, x);
  }
  return { bookings: rows.map(r => {
    const x = rec.get(keyOf(r)) || { ns: 0, cx: 0 };
    // a booking's own cancellation doesn't count against it
    const cx = x.cx - (r.status === 'cancelled' && r.cancelled_by === 'customer' ? 1 : 0), ns = x.ns - (r.status === 'noshow' ? 1 : 0);
    return { ...bookingOut(r), customerNoShows: ns, customerCancels: cx, risky: r.source === 'online' && (ns >= RISK_NOSHOWS || cx >= RISK_CANCELS) };
  }) };
});
route('GET', '/api/staff/team', { staff: true }, ctx => {
  const svcMap = barberServiceMap();
  return {
    timing: ctx.barberId ? undefined : serviceTiming(ctx.salon.id),
    timeOff: timeOffList(ctx),
    salon: { ...salonOut(ctx.salon), ...(ctx.barberId ? {} : { inviteToken: ctx.salon.invite_token }) },   // the private link: owner only
    services: db.prepare('SELECT * FROM services WHERE salon_id = ? AND deleted = 0 ORDER BY rowid').all(ctx.salon.id).map(serviceOut),
    barbers: db.prepare(`SELECT ${BARBER_COLS} FROM barbers WHERE salon_id = ? AND deleted = 0`).all(ctx.salon.id).map(r => barberOut(r, svcMap, !ctx.barberId)),
  };
});

/**
 * How long each service really takes, from the barbers' Start / Finish taps in the last 30 days.
 * Only bookings with a single service count; obviously wrong ones (under 3 min, or over 3× the set time) are skipped.
 * Median, so one very long or very short job doesn't skew it. Shown once there are 5 or more.
 */
const TIMING_MIN_SAMPLES = 5;
function serviceTiming(salonId) {
  const since = Date.now() - 30 * 864e5;
  const rows = db.prepare(`SELECT barber_id, services, started_at, finished_at FROM bookings
    WHERE salon_id = ? AND status = 'completed' AND started_at IS NOT NULL AND finished_at IS NOT NULL AND auto_closed IS NULL AND finished_at >= ?`).all(salonId, since);
  const sets = {};                                    // serviceId → { all: [], byBarber: { id: [] } }
  for (const r of rows) {
    let svcs; try { svcs = JSON.parse(r.services); } catch { continue; }
    if (!Array.isArray(svcs) || svcs.length !== 1) continue;
    const mins = (r.finished_at - r.started_at) / 60e3;
    if (mins < 3 || mins > svcs[0].duration * 3) continue;
    const s = (sets[svcs[0].id] ||= { all: [], byBarber: {} });
    s.all.push(mins); (s.byBarber[r.barber_id] ||= []).push(mins);
  }
  const median = a => { const x = [...a].sort((p, q) => p - q), m = x.length >> 1; return Math.round(x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2); };
  return Object.entries(sets).filter(([, s]) => s.all.length >= TIMING_MIN_SAMPLES).map(([serviceId, s]) => ({
    serviceId, n: s.all.length, median: median(s.all),
    byBarber: Object.entries(s.byBarber).filter(([, a]) => a.length >= 3).map(([barberId, a]) => ({ barberId, n: a.length, median: median(a) })),
  }));
}

/** Mark a visit finished. how: null = real Finish tap; cutoff / next / nostart = closed without real times. */
function closeVisit(b, how) {
  const now = Date.now();
  if (!how && b.started_at && pastCutoff(U.istAt(b.started_at).min, b.duration, U.istNow().min + (b.date < U.istNow().date ? 1440 : 0))) how = 'cutoff';
  const startedAt = b.started_at || now;
  // after the cut-off the real end is unknown: record it as ending on time
  const finishedAt = how === 'cutoff' ? startedAt + b.duration * 60e3 : how === 'nostart' ? now : now;
  db.prepare(`UPDATE bookings SET status = 'completed', started_at = ?, finished_at = ?, auto_closed = ? WHERE id = ?`).run(how === 'nostart' ? now : startedAt, finishedAt, how, b.id);
}
/** "Did you finish?" to the barber (and the owner): nth = 1 when its time ends, 2 ten minutes later. */
function remindFinish(b, nth) {
  const title = 'Did you finish? ✂️';
  const body = nth === 1 ? `Time's up for ${b.customer_name} (${b.duration} min). Tap Finish when done, so the next customers get the right time.`
    : `${b.customer_name}'s service is ${FINISH_REMIND_AT[1]} min over. Tap Finish when done. After ${RUN_CUTOFF_MIN} min over we count it as ended on time.`;
  const ids = new Set();
  const barberUser = db.prepare(`SELECT u.id FROM barbers br JOIN users u ON u.phone = br.phone WHERE br.id = ? AND br.phone IS NOT NULL AND br.phone != ''`).get(b.barber_id);
  if (barberUser) ids.add(barberUser.id);
  const owner = db.prepare('SELECT owner_id FROM salons WHERE id = ?').get(b.salon_id);
  if (owner?.owner_id) ids.add(owner.owner_id);
  for (const id of ids) {
    db.prepare('INSERT INTO notifications (id, user_id, booking_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(U.newId('n'), id, b.id, 'finish', title, body, Date.now());
    push.pushToUser(id, { title, body, tag: `finish-${b.id}-${nth}`, url: '#/o/dashboard' });
  }
  db.prepare('UPDATE bookings SET finish_reminded = ? WHERE id = ?').run(nth, b.id);
}

/* ---------------- barber time off ----------------
   kinds: leave (whole day, can span days) · block (from–to) · early (leaving early: from → close) · late (coming late: open → until)
          · shift (works only from–to: everything else that day is blocked). Stored as the blocked stretches. */
const TIME_OFF_DAYS = 60;
const TIME_OFF_KINDS = ['leave', 'block', 'early', 'late', 'shift'];
function timeOffList(ctx) {
  const rows = db.prepare(`SELECT * FROM time_off WHERE salon_id = ? AND date >= ? ${ctx.barberId ? 'AND barber_id = ?' : ''} ORDER BY date, start`)
    .all(...[ctx.salon.id, U.istNow().date, ctx.barberId].filter(Boolean));
  const groups = new Map();
  for (const r of rows) {
    const g = groups.get(r.grp) || { id: r.grp, barberId: r.barber_id, kind: r.kind, note: r.note, dates: [], parts: [] };
    if (!g.dates.includes(r.date)) g.dates.push(r.date);
    g.parts.push({ date: r.date, start: r.start, end: r.end });
    groups.set(r.grp, g);
  }
  return [...groups.values()];
}
const hhmm = (v, field) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '')); const t = m ? +m[1] * 60 + +m[2] : NaN; if (!(t >= 0 && t <= 1440)) throw new HttpError(400, `Please pick ${field}`); return t; };
route('POST', '/api/staff/time-off', { staff: true }, ctx => {
  const b = ctx.body, n = U.istNow();
  const barberId = ctx.barberId || String(b.barberId || '');
  const barber = db.prepare('SELECT id, name FROM barbers WHERE id = ? AND salon_id = ? AND deleted = 0').get(barberId, ctx.salon.id);
  if (!barber) throw new HttpError(404, 'Barber not found');
  const kind = String(b.kind || '');
  if (!TIME_OFF_KINDS.includes(kind)) throw new HttpError(400, 'Pick what kind of time off');
  if (!U.isValidDate(b.date) || b.date < n.date || b.date > U.addDays(n.date, TIME_OFF_DAYS)) throw new HttpError(400, `Pick a date in the next ${TIME_OFF_DAYS} days`);
  let dates = [b.date];
  if (kind === 'leave' && b.toDate && b.toDate !== b.date) {
    if (!U.isValidDate(b.toDate) || b.toDate < b.date || b.toDate > U.addDays(b.date, 30)) throw new HttpError(400, 'Leave can be up to 31 days at a time');
    dates = []; for (let d = b.date; d <= b.toDate; d = U.addDays(d, 1)) dates.push(d);
  }
  const open = U.toMin(ctx.salon.open), close = U.toMin(ctx.salon.close);
  let parts;
  if (kind === 'leave') parts = [[0, 1440]];
  else if (kind === 'early') parts = [[hhmm(b.from, 'the time you leave'), 1440]];
  else if (kind === 'late') parts = [[0, hhmm(b.to, 'the time you start')]];
  else {
    const from = hhmm(b.from, 'a start time'), to = hhmm(b.to, 'an end time');
    if (to <= from) throw new HttpError(400, 'End time must be after the start time');
    parts = kind === 'block' ? [[from, to]] : [[0, from], [to, 1440]];
  }
  if (kind === 'early' && parts[0][0] <= open) throw new HttpError(400, 'That is before the salon opens. Use "Leave" for the whole day.');
  if (kind === 'late' && parts[0][1] >= close) throw new HttpError(400, 'That is after the salon closes. Use "Leave" for the whole day.');
  parts = parts.filter(([s, e]) => e > s);
  if (dates.length === 1 && dates[0] === n.date && parts.every(([, e]) => e <= n.min)) throw new HttpError(400, 'That time has already passed');
  // bookings already in that time: warn first, the owner / barber decides (force) and tells the customers
  const clashes = [];
  for (const d of dates) for (const [s, e] of parts) {
    for (const k of db.prepare(`SELECT id, date, start, duration, customer_name FROM bookings WHERE barber_id = ? AND date = ? AND (status = 'confirmed' OR (status = 'requested' AND hold_until > ?)) AND started_at IS NULL AND start < ? AND start + duration > ?`).all(barber.id, d, Date.now(), e, s))
      if (!clashes.some(x => x.id === k.id)) clashes.push(k);
  }
  if (clashes.length && !b.force) {
    return { ok: false, clashes: clashes.map(k => ({ id: k.id, date: k.date, start: k.start, customerName: k.customer_name })) };
  }
  const grp = U.newId('t');
  const note = str(b.note, { field: 'note', max: 60, required: false });
  tx(() => { for (const d of dates) for (const [s, e] of parts) db.prepare('INSERT INTO time_off (id, grp, salon_id, barber_id, date, start, end, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(U.newId('o'), grp, ctx.salon.id, barber.id, d, s, e, kind, note, ctx.user.id, Date.now()); });
  return { ok: true, timeOff: timeOffList(ctx), kept: clashes.length };
});
route('DELETE', '/api/staff/time-off/:id', { staff: true }, ctx => {
  const r = db.prepare(`DELETE FROM time_off WHERE grp = ? AND salon_id = ? ${ctx.barberId ? 'AND barber_id = ?' : ''}`).run(...[ctx.params.id, ctx.salon.id, ctx.barberId].filter(Boolean));
  if (!r.changes) throw new HttpError(404, 'Not found');
  return { timeOff: timeOffList(ctx) };
});

function staffBooking(ctx) {
  const b = getBooking(ctx.params.id);
  if (!b || b.salon_id !== ctx.salon.id || (ctx.barberId && b.barber_id !== ctx.barberId)) throw new HttpError(404, 'Booking not found');
  return b;
}
route('POST', '/api/staff/bookings/:id/start', { staff: true }, ctx => {
  const b = staffBooking(ctx);
  if (b.status !== 'confirmed' || b.started_at) throw new HttpError(400, 'This booking is not waiting to start');
  if (b.date !== U.istNow().date) throw new HttpError(400, 'You can only start today’s appointments');
  // the barber moved on without tapping Finish: close the previous one now (left out of real times)
  const running = db.prepare(`SELECT id, customer_name, started_at, duration FROM bookings WHERE barber_id = ? AND date = ? AND status = 'confirmed' AND started_at IS NOT NULL`).get(b.barber_id, b.date);
  if (running) closeVisit(running, 'next');
  db.prepare('UPDATE bookings SET started_at = ?, delay_min = 0 WHERE id = ?').run(Date.now(), b.id);
  recomputeDelays(b.salon_id, b.barber_id, b.date);
  return { booking: bookingOut(getBooking(b.id)), autoFinished: running ? running.customer_name : null };
});
route('POST', '/api/staff/bookings/:id/finish', { staff: true }, ctx => {
  const b = staffBooking(ctx);
  if (b.status !== 'confirmed') throw new HttpError(400, 'This booking was already updated');
  const n = U.istNow(), wait = minFinishMin(b.duration);
  if (b.started_at) {
    const mins = Math.floor((Date.now() - b.started_at) / 60e3);
    if (mins < wait) throw new HttpError(400, `Started only ${mins} min ago. You can tap Finish after ${wait} min.`);
    closeVisit(b, null);
  } else {
    // never started: only once its time has really begun, so a mistaken tap can't free the slot
    const due = b.start + (b.date === n.date ? b.delay_min || 0 : 0);
    if (b.date > n.date || (b.date === n.date && n.min < due + wait)) throw new HttpError(400, `This booking hasn't started yet. Tap Start when the customer sits down.`);
    closeVisit(b, 'nostart');
  }
  recomputeDelays(b.salon_id, b.barber_id, b.date);
  return { booking: bookingOut(getBooking(b.id)) };
});
/** Accept or reject a booking request (owner, or the barber it was made with). */
route('POST', '/api/staff/bookings/:id/accept', { staff: true }, ctx => {
  const b = staffBooking(ctx);
  if (b.status !== 'requested') throw new HttpError(400, b.status === 'expired' ? 'This request has run out of time.' : 'This request was already answered.');
  if (!(b.hold_until > Date.now())) { expireRequests(); throw new HttpError(400, 'This request has run out of time.'); }
  db.prepare("UPDATE bookings SET status = 'confirmed', hold_until = NULL, answered_at = ? WHERE id = ? AND status = 'requested'").run(Date.now(), b.id);
  recomputeDelays(b.salon_id, b.barber_id, b.date);
  tellCustomer(b, 'confirmed', 'Booking confirmed ✅', `${b.salon_name} confirmed your ${dayText(b.date)}, ${U.timeLabel(b.start)} booking with ${b.barber_name}. Code ${b.code}.`);
  bookingEmail(b.id, 'confirmed');
  return { booking: bookingOut(getBooking(b.id)) };
});
route('POST', '/api/staff/bookings/:id/reject', { staff: true }, ctx => {
  const b = staffBooking(ctx);
  if (b.status !== 'requested') throw new HttpError(400, b.status === 'expired' ? 'This request has run out of time.' : 'This request was already answered.');
  const reason = str(ctx.body.reason, { field: 'reason', max: 120, required: false });
  db.prepare("UPDATE bookings SET status = 'rejected', reject_reason = ?, hold_until = NULL, answered_at = ? WHERE id = ? AND status = 'requested'").run(reason || null, Date.now(), b.id);
  tellCustomer(b, 'rejected', 'Time not available', `Sorry, ${b.salon_name} couldn't take your ${dayText(b.date)}, ${U.timeLabel(b.start)} request${reason ? ` (${reason})` : ''}. Please pick another time.`);
  bookingEmail(b.id, 'rejected');
  return { booking: bookingOut(getBooking(b.id)) };
});

route('POST', '/api/staff/bookings/:id/status', { staff: true }, ctx => {
  const b = staffBooking(ctx);
  const status = ctx.body.status;
  if (!['noshow', 'cancelled'].includes(status)) throw new HttpError(400, 'Invalid status');
  if (b.status !== 'confirmed') throw new HttpError(400, 'This booking was already updated');
  const reason = str(ctx.body.reason, { field: 'reason', max: 120, required: false });
  if (status === 'noshow' && !isPast(b) && !(b.date === U.istNow().date)) throw new HttpError(400, 'You can mark a no-show only on the day or after');
  tx(() => {
    db.prepare('UPDATE bookings SET status = ?, cancelled_by = ? WHERE id = ?').run(status, status === 'cancelled' ? (ctx.barberId ? 'barber' : 'salon') : null, b.id);
    if (status === 'noshow') db.prepare('DELETE FROM ratings WHERE booking_id = ?').run(b.id);   // no review for a visit that didn't happen
  });
  if (status === 'cancelled' && !isPast(b)) {
    notify(b, 'cancel', ctx.body.rejected ? 'Booking not accepted' : 'Appointment cancelled',
      ctx.body.rejected
        ? `Sorry, ${b.salon_name} couldn't accept your ${U.timeLabel(b.start)} booking on ${b.date}${reason ? ` (${reason})` : ''}.`
        : `Sorry, ${b.salon_name} had to cancel your ${U.timeLabel(b.start)} appointment on ${b.date}${reason ? ` (${reason})` : ''}. Please book another slot in Ykyoo.`,
      { time: U.timeLabel(b.start), date: b.date, salon: b.salon_name });
  }
  recomputeDelays(b.salon_id, b.barber_id, b.date);
  return { booking: bookingOut(getBooking(b.id)) };
});

/** Offline booking (walk-in / phone call) added by the owner or a barber. */
route('POST', '/api/staff/bookings', { staff: true }, ctx => {
  const body = ctx.body; const salon = ctx.salon;
  const svcs = salonServices(salon.id, body.serviceIds);
  const duration = svcs.reduce((a, s) => a + s.duration, 0);
  const total = svcs.reduce((a, s) => a + s.price, 0);
  const name = str(body.customerName, { field: 'customer name', min: 2, max: 40 });
  const phone = body.customerPhone ? phoneOf(body.customerPhone, 'a valid customer mobile number (or leave it empty)') : '';
  if (!U.isValidDate(body.date)) throw new HttpError(400, 'Invalid date');
  const date = body.date, start = int(body.start, { field: 'time', max: 24 * 60 });
  const now = U.istNow();
  if (date < now.date || date > U.addDays(now.date, U.BOOK_DAYS - 1)) throw new HttpError(400, `Pick a date within the next ${U.BOOK_DAYS} days`);
  if (start % 5) throw new HttpError(400, 'Invalid time');
  if (date === now.date && start < now.min - 10) throw new HttpError(400, 'This time has already passed');
  const close = U.toMin(salon.close);
  if (start + duration > close + 60) throw new HttpError(400, 'This runs too far past closing time');

  const out = tx(() => {
    const barberId = ctx.barberId || String(body.barberId || '');
    const barber = eligibleBarbers(salon.id, svcs.map(s => s.id)).find(x => x.id === barberId);
    if (!barber) throw new HttpError(400, ctx.barberId ? 'You don’t offer all of these services – ask the owner to update your services.' : 'This barber does not offer all the selected services');
    // "Now" may start right after the last customer really finished: the break isn't forced on someone already in the chair
    const gap = body.startNow ? 0 : salon.gap_min || 0;
    const busy = busyWindows(salon.id, date, now, gap).filter(w => w.barberId === barber.id);
    const hit = busy.find(clashesWith(start, duration, gap));
    if (hit) throw new HttpError(409, hit.off ? `${barber.name} has time off then. Pick another time or barber.` : `${barber.name} already has a booking at ${U.timeLabel(start)}. Pick another time.`);
    const user = phone ? db.prepare('SELECT id FROM users WHERE phone = ?').get(phone) : null;
    const id = U.newId('k');
    db.prepare(`INSERT INTO bookings (id, code, salon_id, barber_id, barber_name, user_id, customer_name, customer_phone, services, duration, total, date, start, status, source, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 'walkin', ?, ?)`)
      .run(id, U.bookingCode(), salon.id, barber.id, barber.name, user?.id ?? null, name, phone,
        JSON.stringify(svcs.map(s => ({ id: s.id, name: s.name, price: s.price, duration: s.duration }))), duration, total, date, start, ctx.user.id, Date.now());
    if (body.startNow && date === now.date) db.prepare('UPDATE bookings SET started_at = ? WHERE id = ?').run(Date.now(), id);
    recomputeDelays(salon.id, barber.id, date);
    return { booking: bookingOut(getBooking(id)) };
  });
  // the owner adding a walk-in for a barber → tell that barber (not when barbers add their own)
  if (!ctx.barberId) notifyBarber(out.booking.id, ctx.user.id);
  return out;
});

/** Salon photo (shown on the salon's card and page). Owner only. Body: { image: "data:image/jpeg;base64,..." } or { image: null } */
route('GET', '/api/salon-photos/:id', ctx => {
  const r = db.prepare('SELECT photo, mime FROM salon_photos WHERE salon_id = ?').get(ctx.params.id);
  if (!r) throw new HttpError(404, 'No photo');
  return { $raw: Buffer.from(r.photo, 'base64'), type: r.mime, cache: 'public, max-age=31536000, immutable' };
});
route('PUT', '/api/owner/salon/photo', { owner: true }, ctx => {
  const id = ctx.salon.id;
  if (ctx.body.image == null) {
    db.prepare('DELETE FROM salon_photos WHERE salon_id = ?').run(id);
    db.prepare('UPDATE salons SET photo_v = 0 WHERE id = ?').run(id);
    return { salon: salonOut(getSalon(id)) };
  }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(ctx.body.image));
  if (!m) throw new HttpError(400, 'Please upload a JPG, PNG or WebP image');
  if (m[2].length * 0.75 > 450 * 1024) throw new HttpError(400, 'Photo is too large');
  db.prepare('INSERT INTO salon_photos (salon_id, photo, mime) VALUES (?, ?, ?) ON CONFLICT(salon_id) DO UPDATE SET photo = excluded.photo, mime = excluded.mime').run(id, m[2], m[1]);
  db.prepare('UPDATE salons SET photo_v = ? WHERE id = ?').run(Date.now(), id);
  return { salon: salonOut(getSalon(id)) };
});

/** Barber photo: owner for any barber, a barber for themselves. Body: { image: "data:image/jpeg;base64,..." } or { image: null } */
route('PUT', '/api/staff/barbers/:id/photo', { staff: true }, ctx => {
  if (ctx.barberId && ctx.barberId !== ctx.params.id) throw new HttpError(403, 'You can only change your own photo');
  const b = db.prepare('SELECT id FROM barbers WHERE id = ? AND salon_id = ? AND deleted = 0').get(ctx.params.id, ctx.salon.id);
  if (!b) throw new HttpError(404, 'Barber not found');
  if (ctx.body.image == null) { db.prepare('UPDATE barbers SET photo = NULL, photo_mime = NULL, photo_v = 0 WHERE id = ?').run(b.id); return { photo: null }; }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(ctx.body.image));
  if (!m) throw new HttpError(400, 'Please upload a JPG, PNG or WebP image');
  if (m[2].length * 0.75 > 400 * 1024) throw new HttpError(400, 'Photo is too large');
  const v = Date.now();
  db.prepare('UPDATE barbers SET photo = ?, photo_mime = ?, photo_v = ? WHERE id = ?').run(m[2], m[1], v, b.id);
  return { photo: `/api/photos/${b.id}?v=${v}` };
});

/* ---- salon location from a Google Maps link ----
   Owners who aren't at the salon paste a Maps link or "lat, lng". Long links and coordinates are read in the app;
   short share links (maps.app.goo.gl/…) only show the place after a redirect, so the server follows it here.
   Only Google Maps addresses are followed (never any other site), at most 5 redirects, 5 seconds. */
const MAP_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.(com|co\.in))$/i;
function coordsFrom(text) {
  const t = decodeURIComponent(String(text || '')).replace(/\+/g, ' ');
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /^\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{2,3}\.\d+)\s*$/];
  for (const p of pats) { const m = t.match(p); if (m) { const lat = +m[1], lng = +m[2]; if (lat > 6 && lat < 37 && lng > 68 && lng < 98) return { lat, lng }; } }
  return null;
}
route('POST', '/api/owner/map-link', { auth: true }, async ctx => {
  const raw = str(ctx.body.url, { field: 'a Google Maps link', max: 2000 });
  let found = coordsFrom(raw);
  let url;
  try { url = new URL(raw.trim()); } catch { url = null; }
  for (let hop = 0; !found && url && hop < 5; hop++) {
    if (url.protocol !== 'https:' || !MAP_HOSTS.test(url.hostname)) break;
    let res;
    try { res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { 'user-agent': 'Mozilla/5.0 (Ykyoo salon setup)' } }); }
    catch { throw new HttpError(502, 'Couldn’t open that link. Check your internet, or paste the coordinates instead.'); }
    const next = res.headers.get('location');
    if (!next) break;
    url = new URL(next, url);
    found = coordsFrom(url.href);
  }
  if (!found) throw new HttpError(400, 'Couldn’t find the location in that link. In Google Maps, press and hold on your salon to drop a pin, then Share → Copy link, and paste it here.');
  return found;
});

/* ---- salon owner ---- */
route('POST', '/api/owner/salon', { auth: true }, ctx => {
  // salons are added by Ykyoo (an owner without a salon can't make one) – kept for self sign-up mode
  if (!ALLOW_SELF_SIGNUP) throw new HttpError(403, 'Salons are added by Ykyoo. Please contact Ykyoo.');   // Ykyoo admins use the dashboard's + Add salon
  // salon accounts sign in with mobile + password; an email (customer) account can't become a salon owner
  if (!ctx.user.phone) throw new HttpError(403, 'Salon owners sign in with their mobile number and password. Please sign out and use "New salon".');
  if (db.prepare('SELECT 1 FROM salons WHERE owner_id = ?').get(ctx.user.id)) throw new HttpError(400, 'You already have a salon');
  const d = salonInput(ctx.body);
  const id = U.newId('s');
  const inviteToken = newInviteToken();
  db.prepare(`INSERT INTO salons (id, owner_id, name, type, city, area, address, lat, lng, phone, open, close, closed_days, hue, about, gap_min, accepting, approved, created_at, invite_token)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`)
    .run(id, ctx.user.id, d.name, d.type, d.city, d.area, d.address, d.lat, d.lng, d.phone, d.open, d.close, JSON.stringify(d.closedDays), U.hashHue(d.name), d.about, d.gap, Date.now(), inviteToken);
  return { salon: salonOut(getSalon(id)) };
});
route('PUT', '/api/owner/salon', { owner: true }, ctx => {
  const d = salonInput(ctx.body);
  db.prepare(`UPDATE salons SET name = ?, type = ?, city = ?, area = ?, address = ?, lat = ?, lng = ?, phone = ?, open = ?, close = ?, closed_days = ?, about = ?, gap_min = ? WHERE id = ?`)
    .run(d.name, d.type, d.city, d.area, d.address, d.lat, d.lng, d.phone, d.open, d.close, JSON.stringify(d.closedDays), d.about, d.gap, ctx.salon.id);
  return { salon: salonOut(getSalon(ctx.salon.id)) };
});
route('POST', '/api/owner/salon/accepting', { owner: true }, ctx => {
  db.prepare('UPDATE salons SET accepting = ? WHERE id = ?').run(ctx.body.accepting ? 1 : 0, ctx.salon.id);
  return { salon: salonOut(getSalon(ctx.salon.id)) };
});

function ownedBarber(ctx) {
  const b = db.prepare('SELECT * FROM barbers WHERE id = ? AND salon_id = ? AND deleted = 0').get(ctx.params.id, ctx.salon.id);
  if (!b) throw new HttpError(404, 'Barber not found');
  return b;
}
function barberInput(ctx, prev = {}) {
  const body = ctx.body;
  const exp = body.exp === undefined ? (prev.exp ?? null) : body.exp === null || body.exp === '' ? null : int(body.exp, { field: 'experience', max: 60 });
  let phone = prev.phone || null;
  if (body.phone !== undefined) {
    phone = body.phone ? phoneOf(body.phone, 'a valid 10-digit mobile number for the barber (or leave it empty)') : null;
    if (phone) {
      const dup = db.prepare('SELECT 1 FROM barbers WHERE phone = ? AND deleted = 0 AND id != ?').get(phone, prev.id || '');
      if (dup) throw new HttpError(400, 'This mobile number is already used by another barber');
      if (phone === ctx.user.phone) throw new HttpError(400, 'That is your own number – you already see all bookings as the owner');
    }
  }
  return {
    name: body.name === undefined ? prev.name : str(body.name, { field: 'a name', min: 2, max: 40 }),
    specialty: body.specialty === undefined ? (prev.specialty ?? '') : str(body.specialty, { field: 'speciality', max: 40, required: false }),
    exp: exp ?? null, phone,
    active: body.active === undefined ? prev.active ?? 1 : body.active ? 1 : 0,
  };
}
function setBarberServices(barberId, salonId, ids) {
  if (!Array.isArray(ids)) return;
  db.prepare('DELETE FROM barber_services WHERE barber_id = ?').run(barberId);
  const ok = db.prepare('SELECT 1 FROM services WHERE id = ? AND salon_id = ? AND deleted = 0');
  const ins = db.prepare('INSERT OR IGNORE INTO barber_services (barber_id, service_id) VALUES (?, ?)');
  for (const id of new Set(ids.map(String))) if (ok.get(id, salonId)) ins.run(barberId, id);
}
const teamMember = id => barberOut(db.prepare(`SELECT ${BARBER_COLS} FROM barbers WHERE id = ?`).get(id), null, true);
route('POST', '/api/owner/barbers', { owner: true }, ctx => {
  const d = barberInput(ctx); const id = U.newId('b');
  tx(() => {
    db.prepare('INSERT INTO barbers (id, salon_id, name, specialty, exp, phone, active) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, ctx.salon.id, d.name, d.specialty, d.exp, d.phone, d.active);
    const all = db.prepare('SELECT id FROM services WHERE salon_id = ? AND deleted = 0').all(ctx.salon.id).map(s => s.id);
    setBarberServices(id, ctx.salon.id, Array.isArray(ctx.body.serviceIds) ? ctx.body.serviceIds : all);
  });
  return { barber: teamMember(id) };
});
route('PUT', '/api/owner/barbers/:id', { owner: true }, ctx => {
  const prev = ownedBarber(ctx); const d = barberInput(ctx, prev);
  tx(() => {
    db.prepare('UPDATE barbers SET name = ?, specialty = ?, exp = ?, phone = ?, active = ? WHERE id = ?').run(d.name, d.specialty, d.exp, d.phone, d.active, prev.id);
    if ((d.phone || null) !== (prev.phone || null)) { db.prepare('UPDATE barbers SET password_hash = NULL WHERE id = ?').run(prev.id); if (prev.phone) forgetPhone(prev.phone); }   // new number = new password
    setBarberServices(prev.id, ctx.salon.id, ctx.body.serviceIds);
  });
  return { barber: teamMember(prev.id) };
});
route('DELETE', '/api/owner/barbers/:id', { owner: true }, ctx => {
  const b = ownedBarber(ctx);
  const n = U.istNow();
  const upcoming = db.prepare(`SELECT COUNT(*) c FROM bookings WHERE barber_id = ? AND status = 'confirmed' AND (date > ? OR (date = ? AND start + duration > ?))`)
    .get(b.id, n.date, n.date, n.min).c;
  if (upcoming) { db.prepare('UPDATE barbers SET active = 0 WHERE id = ?').run(b.id); return { deactivated: true, upcoming }; }
  db.prepare('UPDATE barbers SET deleted = 1, active = 0, phone = NULL, password_hash = NULL WHERE id = ?').run(b.id);
  if (b.phone) forgetPhone(b.phone);     // a removed barber is signed out everywhere and their PINs stop working
  return { deleted: true };
});

function serviceInput(body) {
  return {
    name: str(body.name, { field: 'a service name', min: 2, max: 40 }),
    category: str(body.category, { field: 'category', max: 20, required: false }) || 'Other',
    price: int(body.price, { field: 'price', max: 100000 }),
    duration: int(body.duration, { field: 'duration', min: 5, max: 600 }),
  };
}
/** Which barbers do this service (replaces the list when barberIds is given). */
function setServiceBarbers(serviceId, salonId, ids) {
  if (!Array.isArray(ids)) return;
  const team = db.prepare('SELECT id FROM barbers WHERE salon_id = ? AND deleted = 0').all(salonId).map(b => b.id);
  const want = new Set(ids.map(String));
  const ins = db.prepare('INSERT OR IGNORE INTO barber_services (barber_id, service_id) VALUES (?, ?)');
  const del = db.prepare('DELETE FROM barber_services WHERE barber_id = ? AND service_id = ?');
  for (const b of team) (want.has(b) ? ins : del).run(b, serviceId);
}
route('POST', '/api/owner/services', { owner: true }, ctx => {
  const d = serviceInput(ctx.body); const id = U.newId('v');
  tx(() => {
    db.prepare('INSERT INTO services (id, salon_id, name, category, duration, price) VALUES (?, ?, ?, ?, ?, ?)').run(id, ctx.salon.id, d.name, d.category, d.duration, d.price);
    const allActive = db.prepare('SELECT id FROM barbers WHERE salon_id = ? AND deleted = 0 AND active = 1').all(ctx.salon.id).map(b => b.id);
    setServiceBarbers(id, ctx.salon.id, Array.isArray(ctx.body.barberIds) ? ctx.body.barberIds : allActive);
  });
  return { service: serviceOut(db.prepare('SELECT * FROM services WHERE id = ?').get(id)) };
});
route('PUT', '/api/owner/services/:id', { owner: true }, ctx => {
  const v = db.prepare('SELECT * FROM services WHERE id = ? AND salon_id = ? AND deleted = 0').get(ctx.params.id, ctx.salon.id);
  if (!v) throw new HttpError(404, 'Service not found');
  const d = serviceInput(ctx.body);
  tx(() => {
    db.prepare('UPDATE services SET name = ?, category = ?, duration = ?, price = ? WHERE id = ?').run(d.name, d.category, d.duration, d.price, v.id);
    setServiceBarbers(v.id, ctx.salon.id, ctx.body.barberIds);
  });
  return { service: serviceOut(db.prepare('SELECT * FROM services WHERE id = ?').get(v.id)) };
});
route('DELETE', '/api/owner/services/:id', { owner: true }, ctx => {
  const r = db.prepare('UPDATE services SET deleted = 1 WHERE id = ? AND salon_id = ? AND deleted = 0').run(ctx.params.id, ctx.salon.id);
  if (!r.changes) throw new HttpError(404, 'Service not found');
  db.prepare('DELETE FROM barber_services WHERE service_id = ?').run(ctx.params.id);
  return { deleted: true };
});

/* ---------------- http plumbing ---------------- */
function authenticate(req) {
  const m = /^Bearer\s+(.+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const tokenHash = U.sha256(m[1]);
  const row = db.prepare(`SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(tokenHash);
  if (!row || row.expires_at < Date.now()) return null;
  // keep people signed in on their phone: a session used in its second half is renewed for another SESSION_DAYS
  if (row.expires_at - Date.now() < SESSION_DAYS * 864e5 / 2) db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(Date.now() + SESSION_DAYS * 864e5, tokenHash);
  return { user: row, tokenHash };
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 640 * 1024) { reject(new HttpError(413, 'Request too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); } catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}
function send(res, status, data) {
  if (data && data.$raw) {
    res.writeHead(status, { 'Content-Type': data.type, 'Cache-Control': data.cache || 'no-store' });
    return res.end(data.$raw);
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
async function handleApi(req, res, url) {
  const r = routes.find(x => x.method === req.method && x.re.test(url.pathname));
  if (!r) return send(res, 404, { error: 'Not found' });
  try {
    const ctx = { params: {}, query: Object.fromEntries(url.searchParams), ip: clientIp(req) };
    const m = r.re.exec(url.pathname); r.keys.forEach((k, i) => { ctx.params[k] = decodeURIComponent(m[i + 1]); });
    if (r.opts.auth || r.opts.owner || r.opts.staff) {
      const a = authenticate(req);
      if (!a) throw new HttpError(401, 'Please sign in again');
      Object.assign(ctx, a);
    }
    if (r.opts.owner || r.opts.staff) {
      const roles = rolesOf(ctx.user);
      if (!roles.role) throw new HttpError(403, 'Create your salon first');
      if (r.opts.owner && roles.role !== 'owner') throw new HttpError(403, 'Only the salon owner can do this');
      ctx.salon = getSalon(roles.salonId);
      ctx.barberId = roles.barberId;      // null for the owner
      ctx.role = roles.role;
    }
    ctx.body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {};
    send(res, 200, await r.handler(ctx));
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'Something went wrong. Please try again.' });
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/' || p === '/index.html') p = '/index.html';
  else if (p === '/sw.js' || p === '/manifest.webmanifest') { /* served from the root so the worker can control the whole app */ }
  else if (p === '/privacy' || p === '/terms') p = `/legal${p}.html`;
  else if (!/^\/(css|js|assets)\/[\w.\-/]+$/.test(p)) { res.writeHead(404); return res.end('Not found'); }
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': PROD ? 'public, max-age=300' : 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  serveStatic(req, res, url);
});

// every minute: services running over their time push the queue back → update delays & notify
setInterval(() => {
  try {
    const today = U.istNow().date;
    const running = db.prepare(`SELECT DISTINCT salon_id, barber_id FROM bookings WHERE date = ? AND status = 'confirmed' AND started_at IS NOT NULL`).all(today);
    for (const r of running) recomputeDelays(r.salon_id, r.barber_id, today);
    // today only: never remind about old days. If both are due at once (server was down), only the second is sent.
    const forgotten = db.prepare(`SELECT * FROM bookings WHERE status = 'confirmed' AND started_at IS NOT NULL AND finish_reminded < 2 AND date = ? AND started_at + duration * 60000 <= ?`).all(today, Date.now());
    for (const b of forgotten) {
      const over = (Date.now() - b.started_at) / 60e3 - b.duration;
      const nth = over >= FINISH_REMIND_AT[1] ? 2 : 1;
      if (nth > b.finish_reminded) remindFinish(b, nth);
    }
  } catch (e) { console.error('Delay check failed:', e); }
}, 60e3).unref();

/** Appointment reminders: one per confirmed online booking, ~REMIND_BEFORE minutes before the start
 *  (or at once when it was booked closer than that). Reminders cut no-shows and let people cancel in time. */
const REMIND_BEFORE = 120;
function sendReminders() {
  const n = U.istNow();
  const due = db.prepare(`${BOOKING_SELECT} WHERE b.date = ? AND b.status = 'confirmed' AND b.source = 'online' AND b.started_at IS NULL
    AND b.reminded_at IS NULL AND b.start > ? AND b.start <= ?`).all(n.date, n.min, n.min + REMIND_BEFORE);
  const mark = db.prepare('UPDATE bookings SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL');
  for (const b of due) {
    if (!mark.run(Date.now(), b.id).changes) continue;      // another tick already sent it
    const barber = b.barber_name ? ` with ${b.barber_name}` : '';
    notify(b, 'reminder', `Reminder: ${U.timeLabel(b.start)} today ✂️`,
      `Your appointment at ${b.salon_name}${barber} is at ${U.timeLabel(b.start)} today. Booking code ${b.code}. Can't come? Please cancel in My bookings so someone else can take the slot.`,
      { salon: b.salon_name, time: U.timeLabel(b.start), code: b.code });
  }
}
/** Evening-before reminder (customer can turn it off): for tomorrow's online bookings that were made on an earlier
 *  day, sent between 7 PM and 9:30 PM IST (a late window so a restart still catches it). Push + in-app only, no SMS. */
const DAYBEFORE_FROM = 19 * 60, DAYBEFORE_TO = 21 * 60 + 30;
function sendDayBefore(n = U.istNow()) {
  if (n.min < DAYBEFORE_FROM || n.min >= DAYBEFORE_TO) return 0;
  const todayStart = Date.now() - n.min * 60e3 - 60e3;     // ≈ midnight IST today (a minute early is fine)
  const due = db.prepare(`${BOOKING_SELECT} JOIN users u ON u.id = b.user_id WHERE b.date = ? AND b.status = 'confirmed' AND b.source = 'online'
    AND b.daybefore_at IS NULL AND b.created_at < ? AND u.remind_daybefore = 1`).all(U.addDays(n.date, 1), todayStart);
  const mark = db.prepare('UPDATE bookings SET daybefore_at = ? WHERE id = ? AND daybefore_at IS NULL');
  let sent = 0;
  for (const b of due) {
    if (!mark.run(Date.now(), b.id).changes) continue;
    const what = JSON.parse(b.services).map(s => s.name).join(', ');
    notify(b, 'daybefore', `Tomorrow at ${U.timeLabel(b.start)} 🗓️`,
      `Your ${what} at ${b.salon_name}${b.barber_name ? ` with ${b.barber_name}` : ''} is tomorrow at ${U.timeLabel(b.start)}. Booking code ${b.code}. Can't come? Please cancel in My bookings so someone else can take the slot.`);
    sent++;
  }
  return sent;
}

/** "Time to book again" (customer picks 2/3/4/6 weeks or off): once per visit, N weeks after the customer's latest
 *  visit, only when they have nothing booked since. Visits older than N weeks + 14 days are skipped, so turning it on
 *  doesn't wake up old history. Sent 10 AM – 7 PM IST. Push + in-app only, no SMS. */
const REBOOK_FROM = 10 * 60, REBOOK_TO = 19 * 60;
function sendRebookNudges(n = U.istNow()) {
  if (n.min < REBOOK_FROM || n.min >= REBOOK_TO) return 0;
  const due = db.prepare(`${BOOKING_SELECT} JOIN users u ON u.id = b.user_id
    WHERE u.rebook_weeks > 0 AND b.rebook_at IS NULL AND s.approved = 1
      AND (b.status = 'completed' OR (b.status = 'confirmed' AND b.date < ?))
      AND b.date <= date(?, '-' || (u.rebook_weeks * 7) || ' days')
      AND b.date >  date(?, '-' || (u.rebook_weeks * 7 + 14) || ' days')
      AND NOT EXISTS (SELECT 1 FROM bookings b2 WHERE b2.user_id = b.user_id AND b2.id != b.id AND b2.status IN ('confirmed', 'completed')
                      AND (b2.date > b.date OR (b2.date = b.date AND b2.start > b.start)))`).all(n.date, n.date, n.date);
  const mark = db.prepare('UPDATE bookings SET rebook_at = ? WHERE id = ? AND rebook_at IS NULL');
  const weeksOf = db.prepare('SELECT rebook_weeks FROM users WHERE id = ?');
  let sent = 0;
  for (const b of due) {
    if (!mark.run(Date.now(), b.id).changes) continue;
    const w = weeksOf.get(b.user_id).rebook_weeks;
    const what = JSON.parse(b.services)[0]?.name?.toLowerCase() || 'visit';
    notify(b, 'rebook', 'Time for a fresh cut? ✂️',
      `It's been ${w} weeks since your ${what} at ${b.salon_name}. Book your next visit${b.barber_name ? ` with ${b.barber_name}` : ''} in a few taps.`,
      undefined, `#/c/salon/${b.salon_id}`);
    sent++;
  }
  return sent;
}

function reminderTick() {
  for (const f of [expireRequests, sendReminders, sendDayBefore, sendRebookNudges]) { try { f(); } catch (e) { console.error(`${f.name} failed:`, e); } }
}
setInterval(reminderTick, 60e3).unref();
setTimeout(reminderTick, 5e3).unref();

// tidy expired sessions/OTPs hourly
setInterval(() => {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare('DELETE FROM otps WHERE expires_at < ? AND window_start < ?').run(now, now - 3600e3);
  db.prepare('DELETE FROM email_codes WHERE expires_at < ? AND window_start < ?').run(now, now - 3600e3);
  for (const [k, v] of emailIpHits) if (now - v.start > 3600e3) emailIpHits.delete(k);
  for (const [k, v] of ipHits) if (now - v.start > 3600e3) ipHits.delete(k);
}, 3600e3).unref();

server.listen(PORT, () => {
  console.log(`TrimSlot running at http://localhost:${PORT}  (SMS: ${PROVIDER}${DEV_OTP ? ', dev OTP shown in app' : ''}; email: ${mail.PROVIDER}; customers ${CUSTOMERS_OPEN ? 'open' : 'closed'}; invite booking ${INVITE_BOOKING ? `on, hold ${HOLD_MINUTES} min` : 'off'})`);
});

module.exports = { sendDayBefore, sendRebookNudges };   // for tests
