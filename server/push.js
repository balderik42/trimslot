'use strict';
/**
 * Web Push (works when the app is closed) with no dependencies.
 * - VAPID (RFC 8292): ES256 JWT signed with the server key, so push services know the sender.
 * - Payload encryption (RFC 8291 + RFC 8188, "aes128gcm"): only the subscribed browser can read it.
 *
 * Keys: set VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (base64url, e.g. from `npx web-push generate-vapid-keys`),
 * otherwise a key pair is generated once and kept in data/.vapid.json. Changing keys invalidates all subscriptions.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR } = require('./db');

const b64u = buf => Buffer.from(buf).toString('base64url');
const fromB64u = s => Buffer.from(String(s), 'base64url');
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:support@trimslot.in';

function loadKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    const pub = fromB64u(process.env.VAPID_PUBLIC_KEY);
    return { publicKey: process.env.VAPID_PUBLIC_KEY, jwk: { kty: 'EC', crv: 'P-256', d: process.env.VAPID_PRIVATE_KEY, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) } };
  }
  const file = path.join(DATA_DIR, '.vapid.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const keys = { publicKey: b64u(Buffer.concat([Buffer.from([4]), fromB64u(jwk.x), fromB64u(jwk.y)])), jwk };
  fs.writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
  return keys;
}
const KEYS = loadKeys();
const PRIVATE_KEY = crypto.createPrivateKey({ key: KEYS.jwk, format: 'jwk' });

/* Only real browser push services – the server must never be made to POST to arbitrary URLs. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.services\.mozilla\.com$/];
function isAllowedEndpoint(endpoint) {
  try { const u = new URL(endpoint); return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(re => re.test(u.hostname)); } catch { return false; }
}

function vapidAuth(endpoint) {
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }));
  const sig = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key: PRIVATE_KEY, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${KEYS.publicKey}`;
}

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

/** Encrypt a payload for one subscription (single aes128gcm record). */
function encrypt(p256dh, auth, payload, fixed = null /* tests only: { asPrivate, salt } */) {
  const uaPublic = fromB64u(p256dh), authSecret = fromB64u(auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error('Bad subscription keys');
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(fromB64u(fixed.asPrivate)); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const salt = fixed ? fromB64u(fixed.salt) : crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head); head.writeUInt32BE(4096, 16); head[20] = 65;
  return Buffer.concat([head, asPublic, body]);
}

async function sendOne(sub, payload) {
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: vapidAuth(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' },
    body: encrypt(sub.p256dh, sub.auth, JSON.stringify(payload)),
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 404 || res.status === 410) {           // browser unsubscribed / expired
    db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(sub.endpoint);
  } else if (!res.ok) {
    console.warn(`[push] ${new URL(sub.endpoint).hostname} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.status;
}

/** Fire-and-forget: push to every device the user turned alerts on for. */
function pushToUser(userId, payload) {
  const subs = db.prepare('SELECT endpoint, p256dh, auth FROM push_subs WHERE user_id = ?').all(userId);
  for (const s of subs) sendOne(s, payload).catch(e => console.warn('[push] failed:', e.message));
  return subs.length;
}

function saveSubscription(userId, sub) {
  const endpoint = String(sub?.endpoint || ''), p256dh = String(sub?.keys?.p256dh || ''), auth = String(sub?.keys?.auth || '');
  if (!isAllowedEndpoint(endpoint) || endpoint.length > 1000) return false;
  if (fromB64u(p256dh).length !== 65 || fromB64u(auth).length !== 16) return false;
  // one device = one endpoint; signing in with another number on the same phone moves it to that account
  db.prepare(`INSERT INTO push_subs (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`)
    .run(endpoint, userId, p256dh, auth, Date.now());
  return true;
}
function removeSubscription(userId, endpoint) {
  db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').run(String(endpoint || ''), userId);
}

module.exports = { publicKey: KEYS.publicKey, pushToUser, saveSubscription, removeSubscription, encrypt, vapidAuth, isAllowedEndpoint, sendOne };
