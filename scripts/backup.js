'use strict';
/**
 * Daily backup of the TrimSlot database while the app keeps running.
 * Uses SQLite's `VACUUM INTO`, which writes a consistent copy from a single read transaction
 * (safe with WAL and live writes – never copy trimslot.db with `cp` while the app runs).
 *
 *   node scripts/backup.js                 → $DATA_DIR/backups/trimslot-YYYY-MM-DD.db, keeps the newest 14
 * Env: DATA_DIR (default ./data), BACKUP_DIR (default $DATA_DIR/backups), BACKUP_KEEP (default 14)
 * Exit code 1 on failure, so cron/systemd can alert you.
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(DATA_DIR, 'backups');
const KEEP = Math.max(1, parseInt(process.env.BACKUP_KEEP, 10) || 14);
const src = path.join(DATA_DIR, 'trimslot.db');

try {
  if (!fs.existsSync(src)) throw new Error(`No database at ${src}`);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());   // YYYY-MM-DD, India time
  const out = path.join(BACKUP_DIR, `trimslot-${day}.db`);
  const tmp = `${out}.tmp`;
  fs.rmSync(tmp, { force: true });

  const db = new DatabaseSync(src);
  db.exec('PRAGMA busy_timeout = 10000;');
  db.prepare('VACUUM INTO ?').run(tmp);
  db.close();

  // check the copy opens and has data before replacing today's backup
  const check = new DatabaseSync(tmp, { readOnly: true });
  const ok = check.prepare('PRAGMA integrity_check').get();
  const counts = check.prepare('SELECT (SELECT COUNT(*) FROM salons) AS salons, (SELECT COUNT(*) FROM bookings) AS bookings, (SELECT COUNT(*) FROM users) AS users').get();
  check.close();
  if (Object.values(ok)[0] !== 'ok') throw new Error('Backup failed the integrity check');
  fs.renameSync(tmp, out);

  // keep the newest KEEP daily files
  const old = fs.readdirSync(BACKUP_DIR).filter(f => /^trimslot-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(KEEP);
  for (const f of old) fs.rmSync(path.join(BACKUP_DIR, f));

  const mb = (fs.statSync(out).size / 1048576).toFixed(2);
  console.log(`Backup OK: ${out} (${mb} MB; ${counts.salons} salons, ${counts.bookings} bookings, ${counts.users} users). Removed ${old.length} old.`);
} catch (e) {
  console.error('BACKUP FAILED:', e.message);
  process.exit(1);
}
