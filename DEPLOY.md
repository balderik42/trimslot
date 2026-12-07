# Going live

TrimSlot runs as **one Node.js process** behind **Caddy** (HTTPS) on a small Linux server (1 vCPU, 1 GB RAM is plenty to start). These steps are for Ubuntu 22.04/24.04. Files referred to are in `deploy/` and `scripts/`.

## 1. Before you start

- [ ] A domain (e.g. `yourdomain.in`) with an **A record** pointing at the server's IP.
- [ ] MSG91 account with a **DLT-approved OTP template** (`##otp##` variable). Without it nobody can sign in.
- [ ] The final Privacy Policy and Terms text in `legal/privacy.html` and `legal/terms.html` (replace every `[...]`).
- [ ] The admin mobile number(s) for approving salons.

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
| `ADMIN_PHONES` | your mobile(s) | Who can approve salons at `#/admin` |
| `SMS_PROVIDER`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | from MSG91 | OTP SMS |
| `MSG91_DELAY_/CANCEL_/REMINDER_TEMPLATE_ID` | optional | SMS copies of alerts; in-app and phone alerts work without them |
| `VAPID_SUBJECT` | `mailto:you@yourdomain.in` | Contact for phone-alert services |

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
- [ ] Sign in with your own number – the OTP arrives by SMS (not shown on screen).
- [ ] Profile shows **TrimSlot admin**; create a test salon with a second number, approve it in admin, book it, then hide or delete it.
- [ ] Turn on phone alerts on an Android phone and receive the test alert.
- [ ] A backup file exists for today.

## Updating

```sh
cd /opt/trimslot && sudo git pull && sudo systemctl restart trimslot
```

The database updates its own tables on start. Take a backup first (`sudo systemctl start trimslot-backup`).
