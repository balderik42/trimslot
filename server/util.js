'use strict';
const crypto = require('crypto');

const SLOT_STEP = 30;  // minutes between slot starts
const BOOK_DAYS = 14;  // booking window (days, incl. today)
const TZ = 'Asia/Kolkata';

const pad = n => String(n).padStart(2, '0');
const newId = prefix => prefix + crypto.randomBytes(6).toString('hex');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

const IST_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});
/** Date (YYYY-MM-DD) and minutes-since-midnight in India time, for now or a timestamp. */
function istAt(ms) {
  const parts = IST_FMT.formatToParts(new Date(ms));
  const g = t => parts.find(p => p.type === t).value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, min: (Number(g('hour')) % 24) * 60 + Number(g('minute')) };
}
const istNow = () => istAt(Date.now());
function timeLabel(m) { let h = Math.floor(m / 60); const mm = m % 60; const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${pad(mm)} ${ap}`; }
function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const dayOfWeek = date => new Date(date + 'T00:00:00Z').getUTCDay();
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const isValidDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z'));
const isValidTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const isValidPhone = p => typeof p === 'string' && /^[6-9]\d{9}$/.test(p);
const cleanPhone = p => String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
function hashHue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/** Salon code customers type to book (e.g. "RC4K7P"): 6 characters without look-alikes (no 0/O, 1/I/L). */
const SALON_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SALON_CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
function salonCode() { const crypto = require('crypto'); let s = ''; for (let i = 0; i < 6; i++) s += SALON_CODE_CHARS[crypto.randomInt(SALON_CODE_CHARS.length)]; return s; }
/** What a customer typed → a code to look up: capitals, no spaces or dashes. */
const normSalonCode = v => String(v ?? '').toUpperCase().replace(/[\s-]/g, '');
function bookingCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 6; i++) s += c[crypto.randomInt(c.length)];
  return s;
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/* Passwords and PINs for shop login: salted scrypt hashes, never the secret itself */
function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  return 'scrypt$' + salt.toString('base64') + '$' + crypto.scryptSync(String(secret), salt, 32).toString('base64');
}
const DUMMY_HASH = hashSecret('not-a-real-secret');
/** True if the secret matches the stored hash. With no hash it still does the same work, so timing doesn't show which numbers exist. */
function secretMatches(secret, stored) {
  const [kind, salt, hash] = String(stored || DUMMY_HASH).split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const ok = crypto.timingSafeEqual(crypto.scryptSync(String(secret), Buffer.from(salt, 'base64'), want.length), want);
  return ok && !!stored;
}

module.exports = { hashSecret, secretMatches, SLOT_STEP, BOOK_DAYS, pad, newId, sha256, istNow, istAt, timeLabel, addDays, dayOfWeek, toMin, isValidDate, isValidTime, isValidPhone, cleanPhone, hashHue, mulberry32, bookingCode, salonCode, normSalonCode, SALON_CODE_RE, HttpError };
