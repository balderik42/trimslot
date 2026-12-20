#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server for Ykyoo (TrimSlot code).
# Does DEPLOY.md steps 2–6 in one go: Node.js, Caddy (HTTPS), app user and code, settings file,
# app service, firewall, nightly backups, and a small swap file for 512 MB / 1 GB servers.
#
# Run as root on the new server:
#   curl -fsSL https://raw.githubusercontent.com/balderik42/trimslot/main/scripts/setup-server.sh -o setup-server.sh
#   bash setup-server.sh            # or: bash setup-server.sh <branch>
#
# Safe to run again: steps that are already done are skipped. It never overwrites /etc/trimslot.env.
set -euo pipefail

BRANCH="${1:-main}"
REPO="https://github.com/balderik42/trimslot.git"
APP_DIR=/opt/trimslot
DATA_DIR=/var/lib/trimslot
ENV_FILE=/etc/trimslot.env

if [ "$(id -u)" -ne 0 ]; then echo "Please run as root (sudo bash $0)"; exit 1; fi
step() { printf '\n==> %s\n' "$*"; }

step "Swap file (keeps small servers from running out of memory during updates)"
if ! swapon --show | grep -q .; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "1 GB swap added"
else
  echo "swap already on"
fi

step "System packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ufw ca-certificates

step "Node.js 24"
if ! command -v node >/dev/null || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node -v

step "Caddy (HTTPS)"
command -v caddy >/dev/null || apt-get install -y caddy
caddy version

step "App user, code and data folder"
id trimslot >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin trimslot
if [ ! -d "$APP_DIR/.git" ]; then
  git clone --branch "$BRANCH" "$REPO" "$APP_DIR"
else
  git -C "$APP_DIR" fetch origin "$BRANCH" && git -C "$APP_DIR" checkout "$BRANCH" && git -C "$APP_DIR" pull --ff-only origin "$BRANCH"
fi
mkdir -p "$DATA_DIR" && chown trimslot: "$DATA_DIR" && chmod 700 "$DATA_DIR"

step "Settings file $ENV_FILE"
if [ ! -f "$ENV_FILE" ]; then
  cp "$APP_DIR/deploy/trimslot.env.example" "$ENV_FILE"
  SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  sed -i "s/^APP_SECRET=.*/APP_SECRET=$SECRET/" "$ENV_FILE"
  echo "created with a new APP_SECRET"
else
  echo "already exists, left as it is"
fi
chmod 600 "$ENV_FILE"

step "App service"
cp "$APP_DIR/deploy/trimslot.service" /etc/systemd/system/trimslot.service
cp "$APP_DIR/deploy/trimslot-backup.service" "$APP_DIR/deploy/trimslot-backup.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable trimslot >/dev/null
systemctl restart trimslot
systemctl enable --now trimslot-backup.timer >/dev/null

step "HTTPS (Caddy)"
cp "$APP_DIR/deploy/Caddyfile" /etc/caddy/Caddyfile
systemctl reload caddy || systemctl restart caddy

step "Firewall: only SSH, 80 and 443"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status

step "Check"
sleep 2
journalctl -u trimslot -n 5 --no-pager || true
if curl -fsS http://127.0.0.1:5173/api/config >/dev/null; then echo "App answers on port 5173"; else echo "App is not answering yet: see 'journalctl -u trimslot -n 50'"; fi

cat <<EOF

Done. Next:
  1. nano $ENV_FILE   → fill ADMIN_PHONES and BREVO_API_KEY, then: systemctl restart trimslot
  2. Give the admin a password:
       sudo -u trimslot env DATA_DIR=$DATA_DIR node $APP_DIR/scripts/set-password.js 9XXXXXXXXX 'a-strong-password' "Your name"
  3. Once the ykyoo.in A records point here, open https://ykyoo.in (Caddy gets the certificate within a minute).
  4. Run a first backup: systemctl start trimslot-backup && journalctl -u trimslot-backup -n 5
EOF
