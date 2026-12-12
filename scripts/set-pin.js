/* Sets the PIN for a mobile number from the server's command line, without SMS.
   Use it once to give the admin (a number in ADMIN_PHONES) a PIN, or to rescue an owner who is locked out.
     DATA_DIR=/path/to/data node scripts/set-pin.js 9XXXXXXXXX 482913 "Dilshad"
   Creates the account if the number is new (the name is then used). The PIN must be 4–6 digits. */
const U = require('../server/util');
const { db } = require('../server/db');
const [phoneArg, pin, name = ''] = process.argv.slice(2);
const phone = U.cleanPhone(phoneArg || '');
if (!U.isValidPhone(phone) || !/^\d{4,6}$/.test(pin || '')) {
  console.error('Usage: node scripts/set-pin.js <10-digit mobile> <4-6 digit PIN> ["Name"]');
  process.exit(1);
}
const user = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
if (user) db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(U.hashPin(pin), user.id);
else db.prepare('INSERT INTO users (id, phone, name, created_at, pin_hash) VALUES (?, ?, ?, ?, ?)').run(U.newId('u'), phone, name, Date.now(), U.hashPin(pin));
db.prepare('DELETE FROM pin_tries WHERE phone = ?').run(phone);
console.log(`PIN ${user ? 'updated' : 'set (new account)'} for +91 ${phone}`);
