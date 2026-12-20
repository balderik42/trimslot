# Ykyoo – salon booking app (India)

Customers see the app as **Ykyoo** ("Book salons, drivers, cars & carriers"). It was called Kyoo until 20 Dec 2026; the code and repository still use the working name TrimSlot.

Brand (final logo, 20 Dec 2026, files in `assets/ykyoo-*.svg`): a white Y with a short leg on an indigo rounded tile (gradient #5A49F2 → #3D2BD6), finished by a small orange dot (#FF8A1E) with a white tick, and the lowercase name "ykyoo" in Inter SemiBold (ink #14142B, white on dark #0E0D24). App theme (`css/styles.css`): indigo for main buttons, selected states and links; orange only for small accents (badges, the active tab, the booked tick) with dark text on it; deep indigo #0E0D24 for the welcome and loading screens. The in-app logo (`js/app.js`, Y_SYMBOL and Y_WORD) and the app icons (`node scripts/make-icons.js`) use the exact shapes from the logo files.

Mobile-first salon booking with two sides, backed by a Node.js API and a SQLite database.

- **Customer**: nearest salons (GPS or city), search & filters, salon page with stylists, services and reviews, one-screen booking (services → stylist → date → time), OTP sign-in at checkout, booking code, cancel, book again, rate the barber after the visit.
- **Salon owner**: OTP sign-in, create a salon (type, address, map pin, hours, weekly holiday), add/edit/hide barbers with a photo, services with price + duration, choose which barber does which service, pause online bookings, sales report (today / 7 / 30 days, per barber, top services).
- **Barber**: the owner adds the barber's mobile number; the barber signs in with OTP and sees only their own queue and sales. Start → Mark as finished, No-show, Cancel (customer is told the reason), and add walk-in (offline) bookings. Barbers get a **new-booking alert** (bell + phone alert) for every online booking in their queue, when the owner adds a walk-in for them, and a **cancellation alert** when a customer cancels.
- **Running-late alerts**: when a service runs over its time, the app works out the knock-on delay for the next customers of that barber. Anyone whose turn moves by 10+ minutes gets a notification ("may be delayed by about 10 minutes"), and again if it grows by another 5+ minutes. Shown in the app (bell icon) and as a **phone alert even when the app is closed** (Web Push) once the customer turns on "Phone alerts". Cancellations by the salon are sent the same way.

- **No-show protection**: a customer can hold at most 2 upcoming online bookings. Customers are never blocked for past no-shows; instead, when someone with 1+ no-show or 3+ own cancellations in the last 90 days books online, the barber gets a "⚠️ check this customer" alert and the queue shows a risk note with a **Reject** button (the customer is told the booking wasn't accepted). Staff see each customer's recent no-show and cancellation counts. A reminder goes out ~2 hours before each online booking ("Reminder sent" shows in the queue).
- **Customer reminders** (Profile → Reminders, each customer chooses): an **evening-before** reminder at 7–9:30 PM IST for bookings made on an earlier day (on by default), and a **book-again** nudge 2, 3, 4 or 6 weeks after a visit (default 2, or off), only if they have nothing booked since, sent 10 AM–7 PM IST with a Book again button. Both are phone alerts + in-app notifications, no SMS.
- **Salon approval + admin**: new salons stay hidden until a TrimSlot admin (`ADMIN_PHONES`) approves them at `#/admin`, which also shows 7- and 30-day numbers (bookings, walk-ins, cancellations, no-show rate, new customers).
- **Privacy & account deletion**: `/privacy` and `/terms` (placeholder text in `legal/` – replace before launch); *Profile → Delete my account* cancels upcoming bookings and removes the person's name and number.
- **Launch area**: Kondotty is the default city (with Malappuram and Manjeri).

## Run locally

Needs Node.js 22.13 or newer (Node 24 LTS recommended) (uses the built-in `node:sqlite`, no `npm install` required).

```
npm start
```
Open http://localhost:5173. The first start creates `data/trimslot.db` with demo salons.

In development the OTP is printed in the server log **and** shown in the app ("Test mode"), so no SMS account is needed.
The "Demo owner" button signs in as the owner of The Gentlemen's Den; "Demo barber" signs in as its barber Ravi (test mode only).

## How it works

| Piece | File |
|---|---|
| API server + static files | `server/index.js` |
| Database schema & demo seed | `server/db.js` |
| OTP SMS sending | `server/sms.js` |
| Frontend (screens, slot picker) | `index.html`, `css/styles.css`, `js/app.js` |
| Cities & demo salon data | `js/data.js` |

- **Times are India time (IST)** on both server and app, whatever timezone the phone is in.
- **No double booking**: the server re-checks the slot inside a database transaction; if someone else just took it the customer gets "slot was just booked" and picks another.
- **Privacy**: the public slot data only contains busy times, never customer names or numbers. Reviews show first name + initial.
- **OTP security**: codes are hashed, expire in 5 minutes, max 5 wrong attempts, 30 s resend wait, max 5 OTPs per number per hour.
- Sessions last 60 days.

## Phone alerts (Web Push)

- `sw.js` (service worker) shows the alert and opens *My bookings* when tapped; `server/push.js` signs (VAPID) and encrypts (RFC 8291) each alert – no external library or paid service.
- Customers turn it on from the booking confirmation, the bell sheet or *Profile → Phone alerts* (a test alert is sent).
- Barbers turn it on from the banner on *My Queue* or *Profile → Phone alerts*; tapping a new-booking alert opens their queue. Barbers only get alerts once they have signed in at least once with the mobile number the owner saved.
- **Android / desktop Chrome, Edge, Firefox**: works in the browser.
- **iPhone (iOS 16.4+)**: Apple only allows it once TrimSlot is added to the Home Screen (Share → Add to Home Screen). The app shows these steps.
- Needs **HTTPS** in production (localhost works for testing).
- Keys: generated once into `data/.vapid.json`. Keep that file (or set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` such as `mailto:you@yoursalon.in`); changing keys means customers must turn alerts on again.

## Going live

**Phase 1 (shops only, no SMS):** salon owners and barbers sign in the first time on a phone with mobile number + **password**, then set a **PIN** for that phone; after that, that phone signs in with the PIN only. The PIN works only on that phone (it is tied to a secret key stored there); 5 wrong PINs turn it off and the password is needed again. Salons can't sign up themselves: the Ykyoo team adds each salon on the **Ykyoo dashboard** (`#/admin` → + Add salon: salon name, type, city, area, owner's name, mobile and a first password). The owner signs in at "I own or work at a salon", chooses their own password, then adds the photo, address, hours, barbers and services as before, and sets each barber's password from the barber's profile. (`ALLOW_SELF_SIGNUP=1` brings back self sign-up – for tests only.) Set `CUSTOMERS_OPEN=0` (the default in production) to keep customer sign-in and online booking closed until Phase 2; `CUSTOMERS_OPEN=1` opens them (needs the SMS provider below). Admin numbers (`ADMIN_PHONES`) can't self-register: give the admin a password on the server with `DATA_DIR=... node scripts/set-password.js 9XXXXXXXXX 'password' "Name"`. The admin resets a locked-out owner's password at `#/admin`. Passwords are 6–64 characters, PINs 4–6 digits, both stored as salted scrypt hashes; 5 wrong passwords lock the number for 15 minutes.

**Ykyoo dashboard (`#/admin`, numbers in `ADMIN_PHONES`):** Overview (salons live, customers, bookings, visit value, open requests; today / 7 / 30 days: requests, accept rate, average time to answer, expired, rejected, online bookings, walk-ins, visits and their value, no-shows, cancellations, new customers and salons; top salons), Salons (search; code, owner and whether they've signed in, barbers, services, customers, 30-day bookings, requests accepted, value, last booking; details with barbers, services and latest bookings; hide/show; reset the owner's password – they choose a new one at next sign-in), Customers (search; name, email, mobile, bookings, visits, no-shows, salons) and + Add salon.

**Phase 1.5 (invite booking, no SMS):** each salon has a 6-digit **salon code** (e.g. `482913`; owner: My salon → Details → Copy code / Share / Change the code). Customers tap **Book at my salon** on the home screen (`#/k`), sign in with their email (they stay signed in on that phone; a session in use keeps renewing), and add salons by code to **My salons** – they see only the salons they added (`#/s/<code>` adds one too). Customers who added a salon keep it if the salon changes its code. From there they send a booking **request**. Sign-in is a 6-digit code by email; name and a mobile number are required – the number is contact information only and never signs in or matches another account. The slot is held for `HOLD_MINUTES` (default 30) of the salon's **opening time** – a request made after closing waits until the salon opens – and never past the slot start; a slot with fewer than 15 open minutes left to answer can't be requested. A held slot counts as taken; the owner and the chosen barber get an alert and Accept or Reject it at the top of Bookings, then can send the customer a ready WhatsApp message from their own WhatsApp. Unanswered requests expire and free the slot. Limits: 2 open requests per customer, one per salon per day. Emails (request received, confirmed, not available, expired) go through `server/mail.js` (`MAIL_PROVIDER=console` prints them, `brevo` sends them – see DEPLOY.md). Wrong codes are limited to 30 an hour per visitor. `INVITE_BOOKING=0` turns salon codes off; invite booking works while `CUSTOMERS_OPEN=0`.

Step-by-step server setup (Caddy, systemd, firewall, daily backups with `scripts/backup.js`): see **[DEPLOY.md](DEPLOY.md)**.


1. **SMS provider** – sign up with MSG91 (or similar), register a DLT template containing `##otp##`, then set:
   ```
   NODE_ENV=production
   SMS_PROVIDER=msg91
   MSG91_AUTH_KEY=...
   MSG91_TEMPLATE_ID=...
   ```
   Optional SMS for delay and cancellation alerts (needs their own DLT templates; untested until you have an account):
   ```
   MSG91_DELAY_TEMPLATE_ID=...
   MSG91_CANCEL_TEMPLATE_ID=...
   ```
   Without these, alerts are in-app / browser notifications only.
   With `NODE_ENV=production` the OTP is never shown in the app and the demo-owner button disappears.
2. **Start without demo salons**: `SEED_DEMO=0` (before the first start, or delete `data/` first).
3. **Host** on any server that runs Node (a small VPS, Railway, Render, etc.) with a persistent disk for `data/` (or set `DATA_DIR`). Put it behind HTTPS – browsers only allow GPS location on HTTPS.
   Run **one** copy of the app (the database is a single file and the running-late checker runs inside the app).
   **Behind a proxy** (Nginx, Caddy, Render, Railway…) set `TRUST_PROXY` to the number of proxies in front of the app – `TRUST_PROXY=1` for a single Nginx/Caddy. Otherwise every visitor looks like the proxy and the OTP limit per IP address blocks everyone together.
4. Set `APP_SECRET` to a long random string (otherwise one is generated in `data/.secret`).
5. Back up `data/trimslot.db` regularly.

## API (JSON)

Public: `GET /api/config`, `GET /api/bootstrap`, `POST /api/auth/otp`, `POST /api/auth/verify` (customers; closed when `CUSTOMERS_OPEN=0`), `POST /api/auth/password` (shop sign-in), `POST /api/auth/register` (new owner), `POST /api/auth/pin` (PIN sign-in on a phone with its id + key), `POST /api/auth/device/forget`, `GET /api/invite/:code` (one salon), `GET/POST /api/my/salons`, `DELETE /api/my/salons/:id` (My salons), `POST /api/auth/email/start`, `POST /api/auth/email/verify` (email sign-in). Staff: `POST /api/staff/bookings/:id/accept`, `POST /api/staff/bookings/:id/reject`; owner: `POST /api/owner/salon/invite` (new link)
Signed in: `POST /api/auth/device` (set this phone's PIN), `POST /api/me/password` (owner: `POST /api/owner/barbers/:id/password`; admin: `POST /api/admin/salons/:id/owner-password`)
Signed in: `GET/PATCH /api/me`, `POST /api/auth/logout`, `GET /api/my/bookings`, `POST /api/bookings`, `POST /api/bookings/:id/cancel`, `POST /api/bookings/:id/rate`
Account: `DELETE /api/me` (delete account)
Admin (`ADMIN_PHONES`): `GET /api/admin/overview`, `POST /api/admin/salons/:id/approve`
Notifications: `GET /api/notifications`, `POST /api/notifications/read`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`, `POST /api/push/test`; photos: `GET /api/photos/:barberId`
Owner or barber (barber limited to self): `GET /api/staff/bookings`, `GET /api/staff/team`, `POST /api/staff/bookings` (walk-in), `POST /api/staff/bookings/:id/start`, `/finish`, `/status`, `PUT /api/staff/barbers/:id/photo`
Owner only: `POST/PUT /api/owner/salon`, `POST /api/owner/salon/accepting`, `POST/PUT/DELETE /api/owner/barbers[/:id]` (with `phone`, `serviceIds`), `POST/PUT/DELETE /api/owner/services[/:id]` (with `barberIds`)
