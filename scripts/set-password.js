/* Sets the password for a mobile number from the server's command line, without SMS.
   Use it once to give the admin (a number in ADMIN_PHONES) a password, or to rescue an owner who is locked out.
     DATA_DIR=/path/to/data node scripts/set-password.js 9XXXXXXXXX 'a-good-password' "Dilshad"
   Creates the account if the number is new (the name is then used). The password must be 6 to 64 characters.
   Afterwards the person signs in with it once on their phone and sets a PIN there. */
const U = require('../server/util');
const { db } = require('../server/db');
const [phoneArg, password, name = ''] = process.argv.slice(2);
const phone = U.cleanPhone(phoneArg || '');
if (!U.isValidPhone(phone) || !password || password.length < 6 || password.length > 64) {
  console.error('Usage: node scripts/set-password.js <10-digit mobile> <password, 6-64 characters> ["Name"]');
  process.exit(1);
}
const user = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
if (user) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(U.hashSecret(password), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM devices WHERE user_id = ?').run(user.id);
} else db.prepare('INSERT INTO users (id, phone, name, created_at, password_hash) VALUES (?, ?, ?, ?, ?)').run(U.newId('u'), phone, name, Date.now(), U.hashSecret(password));
db.prepare('DELETE FROM pin_tries WHERE phone = ?').run(phone);
console.log(`Password ${user ? 'updated (signed out everywhere, PINs off)' : 'set (new account)'} for +91 ${phone}`);
