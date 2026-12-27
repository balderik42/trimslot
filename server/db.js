'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const U = require('./util');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'trimslot.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS otps (
  phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL, window_start INTEGER NOT NULL, window_count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS salons (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  name TEXT NOT NULL, type TEXT NOT NULL, city TEXT NOT NULL, area TEXT NOT NULL, address TEXT NOT NULL,
  lat REAL NOT NULL, lng REAL NOT NULL, phone TEXT NOT NULL, open TEXT NOT NULL, close TEXT NOT NULL,
  closed_days TEXT NOT NULL DEFAULT '[]', hue INTEGER NOT NULL, about TEXT NOT NULL DEFAULT '',
  accepting INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS barbers (
  id TEXT PRIMARY KEY, salon_id TEXT NOT NULL REFERENCES salons(id), name TEXT NOT NULL,
  specialty TEXT NOT NULL DEFAULT '', exp INTEGER, active INTEGER NOT NULL DEFAULT 1, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY, salon_id TEXT NOT NULL REFERENCES salons(id), name TEXT NOT NULL, category TEXT NOT NULL,
  duration INTEGER NOT NULL, price INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY, code TEXT NOT NULL, salon_id TEXT NOT NULL REFERENCES salons(id),
  barber_id TEXT NOT NULL REFERENCES barbers(id), barber_name TEXT NOT NULL, user_id TEXT REFERENCES users(id),
  customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL, services TEXT NOT NULL,
  duration INTEGER NOT NULL, total INTEGER NOT NULL, date TEXT NOT NULL, start INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed', cancelled_by TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_salon_date ON bookings(salon_id, date);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);
CREATE TABLE IF NOT EXISTS ratings (
  id TEXT PRIMARY KEY, salon_id TEXT NOT NULL REFERENCES salons(id), barber_id TEXT NOT NULL REFERENCES barbers(id),
  booking_id TEXT UNIQUE, user_id TEXT, customer_name TEXT NOT NULL,
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5), comment TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ratings_salon ON ratings(salon_id);
`);

/* ---- v2: barber photos & logins, services per barber, live queue, walk-ins, notifications ---- */
function addColumn(table, col, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumn('barbers', 'phone', 'TEXT');
addColumn('barbers', 'photo', 'TEXT');
addColumn('barbers', 'photo_mime', 'TEXT');
addColumn('barbers', 'photo_v', 'INTEGER NOT NULL DEFAULT 0');
addColumn('bookings', 'source', "TEXT NOT NULL DEFAULT 'online'");
addColumn('bookings', 'started_at', 'INTEGER');
addColumn('bookings', 'finished_at', 'INTEGER');
addColumn('bookings', 'delay_min', 'INTEGER NOT NULL DEFAULT 0');
addColumn('bookings', 'notified_delay', 'INTEGER NOT NULL DEFAULT 0');
addColumn('bookings', 'created_by', 'TEXT');
addColumn('bookings', 'reminded_at', 'INTEGER');                     // appointment reminder sent (once)
addColumn('salons', 'approved', 'INTEGER NOT NULL DEFAULT 1');       // existing salons stay live; new ones start at 0
// customer reminder choices (Profile → Reminders) and when each extra reminder went out
addColumn('users', 'remind_daybefore', 'INTEGER NOT NULL DEFAULT 1');  // evening-before reminder for bookings made in advance
addColumn('users', 'rebook_weeks', 'INTEGER NOT NULL DEFAULT 2');      // "time to book again" N weeks after a visit; 0 = off
addColumn('bookings', 'daybefore_at', 'INTEGER');
addColumn('bookings', 'rebook_at', 'INTEGER');
/* Phase 1 shop login (no SMS): the first sign-in on a phone is mobile number + password; the person then sets a PIN
   for that phone, and later sign-ins there need only the PIN. Owners' and admins' passwords are on users, barbers'
   passwords on barbers (set by their owner). Each phone's PIN is in devices, tied to a secret key kept on that phone.
   All stored as scrypt hashes. (pin_hash columns from the first version are no longer used.) */
addColumn('users', 'pin_hash', 'TEXT');
addColumn('barbers', 'pin_hash', 'TEXT');
addColumn('users', 'password_hash', 'TEXT');
addColumn('barbers', 'password_hash', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS pin_tries (phone TEXT PRIMARY KEY, fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0)`);
db.exec(`CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, key_hash TEXT NOT NULL, pin_hash TEXT NOT NULL,
  fails INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, used_at INTEGER)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id)');
/* salon photo: the image sits in its own table so salon lists never load it; photo_v changes the URL when it's replaced */
/* barber time off: each row is one stretch the barber can't be booked; one request (leave for 3 days, a part shift) shares a grp */
db.exec(`CREATE TABLE IF NOT EXISTS time_off (
  id TEXT PRIMARY KEY, grp TEXT NOT NULL, salon_id TEXT NOT NULL, barber_id TEXT NOT NULL, date TEXT NOT NULL,
  start INTEGER NOT NULL, end INTEGER NOT NULL, kind TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT, created_at INTEGER NOT NULL)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_time_off ON time_off(salon_id, date)');
addColumn('bookings', 'finish_reminded', 'INTEGER NOT NULL DEFAULT 0');  // "did you finish?" reminders sent so far (0, 1 at the end time, 2 ten min later)
addColumn('bookings', 'auto_closed', 'TEXT');   // how a visit was closed without real Start/Finish taps: cutoff | next | nostart (left out of real times)
addColumn('salons', 'gap_min', 'INTEGER NOT NULL DEFAULT 0');   // break the owner wants between bookings (0, 5 or 10 min)
addColumn('salons', 'photo_v', 'INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE TABLE IF NOT EXISTS salon_photos (salon_id TEXT PRIMARY KEY, photo TEXT NOT NULL, mime TEXT NOT NULL)');
db.exec(`
CREATE TABLE IF NOT EXISTS barber_services (
  barber_id TEXT NOT NULL REFERENCES barbers(id), service_id TEXT NOT NULL REFERENCES services(id),
  PRIMARY KEY (barber_id, service_id)
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), booking_id TEXT, kind TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_barbers_phone ON barbers(phone);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subs(user_id);
`);
if (db.prepare('PRAGMA user_version').get().user_version < 2) {
  // existing salons: every barber does every service of their salon (owners can change it)
  db.exec(`INSERT OR IGNORE INTO barber_services (barber_id, service_id)
           SELECT b.id, s.id FROM barbers b JOIN services s ON s.salon_id = b.salon_id WHERE b.deleted = 0 AND s.deleted = 0`);
  db.exec('PRAGMA user_version = 2');
}


/* ---- v5: invite booking (Phase 1.5) ----
   Customers who come through a salon's private link sign in with EMAIL. Their mobile number is contact information
   only (users.contact_phone): it never signs anyone in and never matches another account. users.phone (the sign-in
   number of owners, barbers and SMS customers) therefore becomes optional; SQLite can't drop NOT NULL in place, so
   the table is rebuilt once with the same columns and data. */
{
  const cols = db.prepare('PRAGMA table_info(users)').all();
  if (cols.find(c => c.name === 'phone')?.notnull) {
    const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get().sql;
    const rebuilt = sql.replace(/^CREATE TABLE "?users"?/i, 'CREATE TABLE users_new').replace(/phone TEXT NOT NULL UNIQUE/i, 'phone TEXT UNIQUE');
    if (!/^CREATE TABLE users_new/.test(rebuilt) || !/phone TEXT UNIQUE/.test(rebuilt)) throw new Error('users table: unexpected schema, migration stopped');
    const names = cols.map(c => c.name).join(', ');
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.exec('BEGIN IMMEDIATE');
      db.exec(rebuilt);
      db.exec(`INSERT INTO users_new (${names}) SELECT ${names} FROM users`);
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_new RENAME TO users');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
  }
}
addColumn('users', 'email', 'TEXT');                 // lower-cased; email sign-in (invite booking)
addColumn('users', 'contact_phone', 'TEXT');         // contact only – never used to sign in or to find an account
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email)');
db.exec(`CREATE TABLE IF NOT EXISTS email_codes (
  email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL, window_start INTEGER NOT NULL, window_count INTEGER NOT NULL)`);
addColumn('salons', 'invite_token', 'TEXT');         // the salon's booking code (6 digits) – customers type it, or open #/s/<code>
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_salons_invite ON salons(invite_token)');
for (const s of db.prepare('SELECT id, invite_token FROM salons').all()) {
  if (s.invite_token && U.SALON_CODE_RE.test(s.invite_token)) continue;      // earlier long link tokens become short codes
  let code; do { code = U.salonCode(); } while (db.prepare('SELECT 1 FROM salons WHERE invite_token = ?').get(code));
  db.prepare('UPDATE salons SET invite_token = ? WHERE id = ?').run(code, s.id);
}
/* the salons a customer added with a salon code ("My salons"); they keep them even if the salon changes its code */
db.exec('CREATE TABLE IF NOT EXISTS customer_salons (user_id TEXT NOT NULL, salon_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, salon_id))');
addColumn('users', 'must_change_pw', 'INTEGER NOT NULL DEFAULT 0');   // password set by Ykyoo: the owner chooses their own at first sign-in
addColumn('bookings', 'via_request', 'INTEGER NOT NULL DEFAULT 0');      // made as a request (salon code) – for company numbers
addColumn('bookings', 'answered_at', 'INTEGER');                          // when the salon accepted or rejected the request
addColumn('bookings', 'hold_until', 'INTEGER');       // status 'requested': the slot is held for the salon to answer until then
addColumn('bookings', 'reject_reason', 'TEXT');
db.exec("CREATE INDEX IF NOT EXISTS idx_bookings_requested ON bookings(status, hold_until)");

/* ---- v6: wedding artists: bride & groom stylists and mehendi artists. Full-day work booked in advance, one booking
   a day. An artist is either a salon's barber/stylist marked as an artist (barber_id, salon_id; the salon owner and that
   barber answer requests) or an independent artist with their own sign-in (user_id; mobile + password, then PIN). ---- */
db.exec(`
CREATE TABLE IF NOT EXISTS artists (
  id TEXT PRIMARY KEY, user_id TEXT UNIQUE REFERENCES users(id), salon_id TEXT REFERENCES salons(id), barber_id TEXT UNIQUE REFERENCES barbers(id),
  name TEXT NOT NULL, service TEXT NOT NULL DEFAULT 'bride', gender TEXT NOT NULL DEFAULT 'ladies',
  city TEXT NOT NULL, area TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', price_from INTEGER NOT NULL DEFAULT 0,
  hue INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS artist_bookings (
  id TEXT PRIMARY KEY, code TEXT NOT NULL, artist_id TEXT NOT NULL REFERENCES artists(id), user_id TEXT REFERENCES users(id),
  customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested', cancelled_by TEXT, created_at INTEGER NOT NULL, answered_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_artist_bookings_artist ON artist_bookings(artist_id, date);
CREATE INDEX IF NOT EXISTS idx_artist_bookings_user ON artist_bookings(user_id);
`);
addColumn('artist_bookings', 'cancel_reason', 'TEXT');   // the artist's reason for cancelling an accepted day (the customer sees it)

/** Run fn inside a write transaction. */
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

/** Secret used to hash OTPs – from env, or generated once and kept in the data folder. */
function getSecret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const f = path.join(DATA_DIR, '.secret');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8').trim();
}

/** Fill an empty database with demo salons (set SEED_DEMO=0 to skip). */
function seedDemoIfEmpty() {
  if (process.env.SEED_DEMO === '0') return;
  if (db.prepare('SELECT COUNT(*) n FROM salons').get().n > 0) return;
  const D = require('../js/data.js');
  const rnd = U.mulberry32(2024);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const today = U.istNow().date;
  const now = Date.now();
  const ins = {
    user: db.prepare('INSERT INTO users (id, phone, name, created_at) VALUES (?, ?, ?, ?)'),
    salon: db.prepare(`INSERT INTO salons (id, owner_id, name, type, city, area, address, lat, lng, phone, open, close, closed_days, hue, about, accepting, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`),
    service: db.prepare('INSERT INTO services (id, salon_id, name, category, duration, price) VALUES (?, ?, ?, ?, ?, ?)'),
    barber: db.prepare('INSERT INTO barbers (id, salon_id, name, specialty, exp) VALUES (?, ?, ?, ?, ?)'),
    barberSvc: db.prepare('INSERT INTO barber_services (barber_id, service_id) VALUES (?, ?)'),
    rating: db.prepare('INSERT INTO ratings (id, salon_id, barber_id, booking_id, user_id, customer_name, stars, comment, at) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?)'),
    booking: db.prepare(`INSERT INTO bookings (id, code, salon_id, barber_id, barber_name, user_id, customer_name, customer_phone, services, duration, total, date, start, status, created_at)
                         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`),
  };
  tx(() => {
    D.SEED_SALONS.forEach((s, i) => {
      const ownerId = U.newId('u');
      ins.user.run(ownerId, '90000000' + U.pad(i + 1), s.owner, now);
      const salonId = U.newId('s');
      ins.salon.run(salonId, ownerId, s.name, s.type, s.city, s.area, s.address, s.lat, s.lng,
        '98' + String(45000000 + i * 1371).padStart(8, '0'), s.open, s.close, JSON.stringify(s.closed), s.hue, s.about, now);

      const tmpl = s.type === 'men' ? D.SVC_MEN : s.type === 'women' ? D.SVC_WOMEN : [...D.SVC_MEN.slice(0, 4), ...[0, 2, 3, 5, 6].map(x => D.SVC_WOMEN[x])];
      const svcs = tmpl.map(t => {
        const v = { id: U.newId('v'), name: t[0], category: t[1], duration: t[2], price: Math.round(t[3] * s.price / 100) * 10 };
        ins.service.run(v.id, salonId, v.name, v.category, v.duration, v.price);
        return v;
      });
      const barbers = s.barbers.map(b => {
        const br = { id: U.newId('b'), name: b[0] };
        ins.barber.run(br.id, salonId, b[0], b[1], b[2]);
        svcs.forEach(v => ins.barberSvc.run(br.id, v.id));
        const n = 3 + Math.floor(rnd() * 8);
        for (let k = 0; k < n; k++) {
          const stars = rnd() < 0.65 ? 5 : rnd() < 0.75 ? 4 : 3;
          ins.rating.run(U.newId('r'), salonId, br.id, pick(D.SEED_NAMES), stars, pick(D.SEED_COMMENTS), now - Math.floor(rnd() * 60) * 864e5);
        }
        return br;
      });
      // a few existing bookings so the slot grid looks realistic
      const taken = [];
      [0, 1, 2].forEach(off => {
        const date = U.addDays(today, off);
        if (s.closed.includes(U.dayOfWeek(date))) return;
        const open = U.toMin(s.open), close = U.toMin(s.close);
        const n = 3 + Math.floor(rnd() * 6);
        for (let k = 0; k < n; k++) {
          const v = pick(svcs), br = pick(barbers);
          const start = open + U.SLOT_STEP * Math.floor(rnd() * ((close - open - v.duration) / U.SLOT_STEP));
          if (taken.some(b => b.barber === br.id && b.date === date && start < b.start + b.duration && b.start < start + v.duration)) continue;
          taken.push({ barber: br.id, date, start, duration: v.duration });
          ins.booking.run(U.newId('k'), U.bookingCode(), salonId, br.id, br.name, pick(D.SEED_NAMES),
            '9' + Math.floor(100000000 + rnd() * 899999999), JSON.stringify([v]), v.duration, v.price, date, start, now);
        }
      });
    });
  });
  console.log(`Seeded ${D.SEED_SALONS.length} demo salons`);
}

module.exports = { db, tx, getSecret, seedDemoIfEmpty, DATA_DIR };
