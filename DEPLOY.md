# Going live

TrimSlot (Ykyoo) runs as **one Node.js process** behind **Caddy** (HTTPS) on a small Linux server. 1 vCPU with 1 GB RAM is comfortable; the 512 MB plan works too with 1 GB of swap (step 2). These steps are for Ubuntu 24.04 (22.04 works the same). Files referred to are in `deploy/` and `scripts/`.

The live Ykyoo server (December 2026): DigitalOcean Droplet in Bangalore, 512 MB + 1 GB swap, `ykyoo.in` (DNS at Hostinger), email through Brevo.

**Web console tip:** DigitalOcean's browser console can add invisible characters (`[200~`) to the start of pasted text, so a pasted command may fail with "command not found" or a pasted value may be saved wrongly. Type the first word of a command by hand, or connect with SSH from your own computer (`ssh root@SERVER-IP`), where pasting works normally. Never paste secrets into the console as part of a command – use the helpers below that ask for them.

## 1. Before you start

- [ ] A domain (e.g. `yourdomain.in`) with an **A record** pointing at the server's IP.
- [ ] **Brevo** account for email (see "Email for invite booking" below). Phase 1.5 customers (who book with a salon code) sign in by email, so without it customers can't book.
- [ ] MSG91 account with a **DLT-approved OTP template** (`##otp##` variable) – only needed for Phase 2 (customers signing in with their mobile number).
- [ ] The final Privacy Policy and Terms text in `legal/privacy.html` and `legal/terms.html` (replace every `[...]`).
- [ ] The admin mobile number(s): they open the Ykyoo dashboard and add every salon (salons can't sign up themselves).

## 2. Install

```sh
# India time (backups and logs in IST) and system updates
sudo timedatectl set-timezone Asia/Kolkata
sudo apt update && sudo apt upgrade -y

# 512 MB servers only: 1 GB swap, so installs and updates don't run out of memory
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swap.conf && sudo sysctl -p /etc/sysctl.d/99-swap.conf

# Node.js 22.13+ (24 LTS recommended)
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs git ufw
node -v                      # must be 22.13 or newer – the app refuses to start otherwise

# Caddy from its official repository. Do NOT use Ubuntu's own "caddy" package (2.6.2 on Ubuntu 24.04):
# it crashed while getting the certificate and can't use ZeroSSL any more.
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
caddy version                # 2.10 or newer

# app user, code and data folder (data lives outside the code so updates never touch it)
sudo useradd --system --home /opt/trimslot --shell /usr/sbin/nologin trimslot
sudo git clone https://github.com/balderik42/trimslot.git /opt/trimslot
sudo git config --global --add safe.directory /opt/trimslot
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
| `SMS_PROVIDER`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | `console` for now; from MSG91 in Phase 2 | OTP SMS (not used while `CUSTOMERS_OPEN=0`) |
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
2. **Senders, domains & dedicated IPs → Domains → Add a domain**: `yourdomain.in`. Brevo shows DNS records to add at your domain registrar:
   - the **Brevo code** (TXT) to prove the domain is yours,
   - **DKIM** (TXT or CNAME) so emails are signed,
   - **SPF**: add `include:spf.brevo.com` to your SPF TXT record (only one SPF record per domain, e.g. `v=spf1 include:spf.brevo.com ~all`),
   - **DMARC** (recommended): TXT `_dmarc` → `v=DMARC1; p=none; rua=mailto:you@yourdomain.in`.
   Wait until Brevo shows the domain as authenticated (can take a few hours). Without this, codes land in spam.
3. **Senders → Add a sender**: `bookings@yourdomain.in`, name `Ykyoo`. Put the same address in `MAIL_FROM`.
4. **SMTP & API → API keys → Generate** (it's shown only once). Save it on the server with the helper – it asks for the key, doesn't show it and strips stray characters from the web console:
   ```sh
   sudo install -m 700 /opt/trimslot/deploy/set-brevo-key.sh /usr/local/sbin/ykyoo-set-brevo-key   # once
   sudo ykyoo-set-brevo-key
   ```
   Keep the key only in `/etc/trimslot.env`; never paste it into chat or a command line. If it ever shows up anywhere else, delete it in Brevo and make a new one.
5. Set `MAIL_PROVIDER=brevo`, restart (`sudo systemctl restart trimslot`), open the site → **Book at my salon** and enter your own email: the code should arrive within a minute (check spam). The log line on start says `email: brevo`.
   If no email arrives: the domain must show **Authenticated** in Brevo, the sender must exist, and if Brevo shows a notice about unknown IP addresses, allow the server's IP.

### Phase 2 later (everyone can book, mobile sign-in)

1. Get the MSG91 DLT templates approved and fill `SMS_PROVIDER`, `MSG91_*`.
2. Set `CUSTOMERS_OPEN=1` and restart. The salon list, search and mobile OTP sign-in open; bookings made there are confirmed straight away. Salon codes keep working and stay request-based.
3. Email customers keep their accounts. Verifying their mobile number by SMS (so it can also sign in) is a planned Phase 2 feature – not built yet.

## 4. Start the app

```sh
sudo cp /opt/trimslot/deploy/trimslot.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now trimslot
sudo journalctl -u trimslot -n 20        # expect: "TrimSlot running at http://localhost:5173  (SMS: console; email: brevo; customers closed; invite booking on, hold 30 min)"

# first admin password (ADMIN_PHONES): type it yourself, then clear the history
cd /opt/trimslot && sudo -u trimslot DATA_DIR=/var/lib/trimslot node scripts/set-password.js 9XXXXXXXXX 'YOUR-PASSWORD' "Your name" && history -c
```

## 5. HTTPS with Caddy

```sh
sudo cp /opt/trimslot/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile           # put your domain (twice) and your email
sudo systemctl reload caddy
sudo journalctl -u caddy -n 30 | grep -i "certificate obtained"   # one line per domain
```

Caddy gets and renews the certificate itself. Do this **after** the domain's A records point at the server; if it tried earlier, it retries by itself – restart Caddy to retry at once. `www.yourdomain.in` redirects to `yourdomain.in`. HTTPS is required for phone alerts, location and "Add to Home Screen".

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
- [ ] Your admin number lands on the **Ykyoo dashboard**; **+ Add salon** with a second number, sign in as that owner, book it as a customer, then **Delete salon** in the dashboard.
- [ ] Turn on phone alerts on an Android phone and receive the test alert.
- [ ] A backup file exists for today.

## Updating

```sh
sudo systemctl start trimslot-backup && sudo journalctl -u trimslot-backup -n 2   # backup first: "Backup OK"
cd /opt/trimslot && sudo git pull --ff-only && sudo systemctl restart trimslot
sudo journalctl -u trimslot -n 5                                                 # "TrimSlot running …", no errors
```

The database updates its own tables on start. To go back: `sudo git checkout <previous commit>`, restart, and restore the backup if the database changed (see Restore above).
