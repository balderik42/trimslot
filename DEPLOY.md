# Going live

TrimSlot runs as **one Node.js process** behind **Caddy** (HTTPS) on a small Linux server (1 vCPU, 1 GB RAM is plenty to start). These steps are for Ubuntu 22.04/24.04. Files referred to are in `deploy/` and `scripts/`.

## Quick path: ykyoo.in on DigitalOcean

`deploy/trimslot.env.example` and `deploy/Caddyfile` are already set for `ykyoo.in`, and `scripts/setup-server.sh` does steps 2–6 below in one go.

1. **Server.** DigitalOcean → Create → Droplets: region **Bangalore (BLR1)**, image **Ubuntu 24.04 LTS**, plan **Basic → Regular → $4/month (512 MB RAM, 10 GB disk)**, tick **Backups (weekly, +20%, about $4.80 in all)**, and add your SSH key. Note the server's IPv4 address. 512 MB is enough for testing with a few shops: the app uses well under 150 MB and the setup script adds 1 GB of swap.

   **Moving to 1 GB later** (when the server feels slow or `free -m` shows swap in steady use): take a backup (`systemctl start trimslot-backup`), then in DigitalOcean open the Droplet → **Power** → Turn off → **Resize** → **CPU and RAM only** → $6/month (1 GB) → Resize → turn it on again. It takes a few minutes, the IP address and all data stay the same, and "CPU and RAM only" keeps the disk at 10 GB so you can move back down if needed.
2. **Domain (Hostinger).** hPanel → Domains → ykyoo.in → DNS / Nameservers → DNS records. Delete Hostinger's parking `A` record for `@` and any `CNAME` or `A` for `www`, then add:

   | Type | Name | Points to | TTL |
   |---|---|---|---|
   | A | `@` | the server's IPv4 address | 3600 |
   | A | `www` | the server's IPv4 address | 3600 |

   Leave Hostinger's own `MX` records alone if you use Hostinger email. Check with `nslookup ykyoo.in` (it can take up to a few hours).
3. **Email (Brevo).** Add the domain `ykyoo.in` in Brevo and copy its records into the same Hostinger page (see "Email for invite booking" below). In the Name field type only the part before `.ykyoo.in`, because Hostinger adds the domain itself.
4. **Set up the server.** `ssh root@<server IP>`, then:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/balderik42/trimslot/main/scripts/setup-server.sh -o setup-server.sh
   bash setup-server.sh            # before this branch is merged: use .../trimslot/deploy-ykyoo-in/scripts/setup-server.sh and run: bash setup-server.sh deploy-ykyoo-in
   nano /etc/trimslot.env          # fill ADMIN_PHONES and BREVO_API_KEY
   systemctl restart trimslot
   sudo -u trimslot env DATA_DIR=/var/lib/trimslot node /opt/trimslot/scripts/set-password.js 9XXXXXXXXX 'a-strong-password' "Your name"
   ```
5. Open `https://ykyoo.in` and go through **7. Check before telling shops**.

## 1. Before you start

- [ ] A domain (e.g. `yourdomain.in`) with an **A record** pointing at the server's IP.
- [ ] **Brevo** account for email (see "Email for invite booking" below). Phase 1.5 customers (who book with a salon code) sign in by email, so without it customers can't book.
- [ ] MSG91 account with a **DLT-approved OTP template** (`##otp##` variable) – only needed for Phase 2 (customers signing in with their mobile number).
- [ ] The final Privacy Policy and Terms text in `legal/privacy.html` and `legal/terms.html` (replace every `[...]`).
- [ ] The admin mobile number(s): they open the Ykyoo dashboard and add every salon (salons can't sign up themselves).

## 2. Install

```sh
# Node.js 22.13+ (24 LTS recommended) and Caddy
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs caddy git
node -v                      # must be 22.13 or newer – the app refuses to start otherwise

# app user, code and data folder (data lives outside the code so updates never touch it)
sudo useradd --system --home /opt/trimslot trimslot
sudo git clone https://github.com/balderik42/trimslot.git /opt/trimslot
sudo mkdir -p /var/lib/trimslot && sudo chown trimslot: /var/lib/trimslot && sudo chmod 700 /var/lib/trimslot
```

## 3. Settings

```sh
sudo cp /opt/trimslot/deploy/trimslot.env.example /etc/trimslot.env
sudo chmod 600 /etc/trimslot.env
sudo nano /etc/trimslot.env
```

| Setting | Value | Why |
|---|---|---|
| `NODE_ENV` | `production` | Hides test OTPs and demo logins |
| `SEED_DEMO` | `0` | No fake demo salons |
| `APP_SECRET` | long random string | Protects OTP codes and sessions. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `DATA_DIR` | `/var/lib/trimslot` | Database, keys and backups – on the server's persistent disk |
| `TRUST_PROXY` | `1` | Caddy sits in front; needed for the OTP limit per visitor |
| `ADMIN_PHONES` | your mobile(s) | Who can use the Ykyoo dashboard at `#/admin`: add salons, see all numbers, salons and customers. Give them a password with `scripts/set-password.js` |
| `SMS_PROVIDER`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | from MSG91 | OTP SMS |
| `MSG91_DELAY_/CANCEL_/REMINDER_TEMPLATE_ID` | optional | SMS copies of alerts; in-app and phone alerts work without them |
| `VAPID_SUBJECT` | `mailto:you@yourdomain.in` | Contact for phone-alert services |
| `CUSTOMERS_OPEN` | `0` now, `1` in Phase 2 | `0`: no public salon list, no SMS sign-in for customers |
| `INVITE_BOOKING` | `1` | Salon codes: customers type their salon's code, sign in by email and send booking requests |
| `HOLD_MINUTES` | `30` | Minutes of the salon's opening time a request holds its slot for the salon to accept or reject |
| `APP_URL` | `https://yourdomain.in` | Used for the links in emails |
| `MAIL_PROVIDER` | `brevo` | `console` only prints emails in the log (testing) |
| `BREVO_API_KEY`, `MAIL_FROM`, `MAIL_FROM_NAME` | from Brevo, e.g. `bookings@yourdomain.in`, `Ykyoo` | Sign-in codes and booking emails |

### Email for invite booking (Brevo)

1. Create a free account at brevo.com. The free plan sends **300 emails a day** – enough to start: a booking uses about 3 (code, request received, answer).
2. **Senders, domains & dedicated IPs → Domains → Add a domain**: `ykyoo.in`. Brevo shows DNS records to add at your domain registrar (Hostinger: hPanel → Domains → ykyoo.in → DNS records; type only the part of the name before `.ykyoo.in`):
   - the **Brevo code**: TXT, name `@`, to prove the domain is yours,
   - **DKIM**: two CNAMEs (`brevo1._domainkey`, `brevo2._domainkey`) or one TXT, so emails are signed,
   - **DMARC**: TXT, name `_dmarc` → `v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com` (only one DMARC record per domain: edit an existing one instead of adding a second).
   Brevo no longer needs an SPF record for this. Click **Authenticate** and wait until Brevo shows the domain as authenticated (can take a few hours). Without this, codes land in spam.
3. **Senders → Add a sender**: `bookings@yourdomain.in`, name `Ykyoo`. Put the same address in `MAIL_FROM`.
4. **SMTP & API → API keys → Generate**: copy it into `BREVO_API_KEY` (it's shown only once). Keep it only in `/etc/trimslot.env`.
5. Restart the app and sign in through a salon's link with your own email: the code should arrive within a minute.

### Phase 2 later (everyone can book, mobile sign-in)

1. Get the MSG91 DLT templates approved and fill `SMS_PROVIDER`, `MSG91_*`.
2. Set `CUSTOMERS_OPEN=1` and restart. The salon list, search and mobile OTP sign-in open; bookings made there are confirmed straight away. Salon codes keep working and stay request-based.
3. Email customers keep their accounts. Verifying their mobile number by SMS (so it can also sign in) is a planned Phase 2 feature – not built yet.

## 4. Start the app

```sh
sudo cp /opt/trimslot/deploy/trimslot.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now trimslot
sudo journalctl -u trimslot -n 20        # expect: "TrimSlot running at http://localhost:5173  (SMS: msg91)"
```

## 5. HTTPS with Caddy

```sh
sudo cp /opt/trimslot/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile           # put your domain
sudo systemctl reload caddy
```

Caddy gets and renews the certificate itself. HTTPS is required for phone alerts, location and "Add to Home Screen".

**Firewall** – only SSH and web ports open; the app port must not be reachable directly (with `TRUST_PROXY=1` a direct visitor could fake their address):

```sh
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

## 6. Daily backups

```sh
sudo cp /opt/trimslot/deploy/trimslot-backup.service /opt/trimslot/deploy/trimslot-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now trimslot-backup.timer
sudo systemctl start trimslot-backup      # run once now
sudo journalctl -u trimslot-backup -n 5   # expect "Backup OK: ..."
```

`scripts/backup.js` writes `trimslot-YYYY-MM-DD.db` to `/var/lib/trimslot/backups` every night at 03:30 IST using SQLite's `VACUUM INTO` (a consistent copy while the app runs), checks it, and keeps the newest 14.

**Also copy backups off the server** (a server failure takes local backups with it), e.g. weekly to your laptop:

```sh
scp -r user@server:/var/lib/trimslot/backups ./trimslot-backups
```

Keep a separate safe copy of `/var/lib/trimslot/.secret` and `/var/lib/trimslot/.vapid.json` once – losing `.vapid.json` turns off every customer's phone alerts.

**Restore:** `sudo systemctl stop trimslot`, copy the backup over `/var/lib/trimslot/trimslot.db`, delete `trimslot.db-wal` and `trimslot.db-shm` next to it, `sudo systemctl start trimslot`.

## 7. Check before telling shops

- [ ] `https://yourdomain.in` opens with a padlock, and `/privacy` and `/terms` show the final text.
- [ ] In **My salon → Details**, note the salon code. On your phone open the site, tap "Book at my salon", sign in with your email – the sign-in code arrives by email (not shown on screen) – and add the salon with its code.
- [ ] Send a request, accept it from the salon's dashboard, and check the confirmation email and the WhatsApp button.
- [ ] Phase 2 only: sign in with your own number – the OTP arrives by SMS (not shown on screen).
- [ ] Profile shows **TrimSlot admin**; create a test salon with a second number, approve it in admin, book it, then hide or delete it.
- [ ] Turn on phone alerts on an Android phone and receive the test alert.
- [ ] A backup file exists for today.

## Updating

```sh
cd /opt/trimslot && sudo git pull && sudo systemctl restart trimslot
```

The database updates its own tables on start. Take a backup first (`sudo systemctl start trimslot-backup`).
