#!/bin/bash
# Saves the Brevo API key into /etc/trimslot.env without showing it on screen or keeping it in the shell history.
# Install once:  sudo install -m 700 /opt/trimslot/deploy/set-brevo-key.sh /usr/local/sbin/ykyoo-set-brevo-key
# Then run:      sudo ykyoo-set-brevo-key      (paste the key when asked)
# It also strips the stray "[200~" characters some web consoles (e.g. DigitalOcean's) add to pasted text.
set -e
ENV_FILE=/etc/trimslot.env
read -rs -p "Paste the Brevo API key, then press Enter: " KEY; echo
KEY=$(printf "%s" "$KEY" | sed -e "s/\x1b\[20[01]~//g" -e "s/\[20[01]~//g" | tr -d "[:space:]")
case "$KEY" in xkeysib-*) ;; *) echo "That does not look like a Brevo API key (it should start with xkeysib-). Nothing saved."; exit 1;; esac
grep -v "^BREVO_API_KEY=" "$ENV_FILE" > "$ENV_FILE.new"
echo "BREVO_API_KEY=$KEY" >> "$ENV_FILE.new"
chown root:trimslot "$ENV_FILE.new" && chmod 640 "$ENV_FILE.new" && mv "$ENV_FILE.new" "$ENV_FILE"
echo "Saved. Key ending ...${KEY: -4}. Set MAIL_PROVIDER=brevo and restart: sudo systemctl restart trimslot"
