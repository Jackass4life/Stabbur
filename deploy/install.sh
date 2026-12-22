#!/bin/sh
# Installér i en Debian/Ubuntu-LXC uden Docker. Kør som root fra projektmappen: sh deploy/install.sh
set -eu
SRC=$(cd "$(dirname "$0")/.." && pwd)
apt-get update
apt-get install -y --no-install-recommends python3 python3-venv tzdata ca-certificates
id stabbur >/dev/null 2>&1 || useradd -r -M -d /nonexistent -s /usr/sbin/nologin stabbur
install -d -o stabbur -g stabbur -m 750 /var/lib/stabbur
install -d /opt/stabbur
# Opgradering fra da appen hed beredskab: stop den gamle tjeneste og tag data med (originalen bliver liggende)
if [ -f /var/lib/beredskab/beredskab.db ] && [ ! -f /var/lib/stabbur/stabbur.db ]; then
  systemctl disable --now beredskab 2>/dev/null || true
  for f in /var/lib/beredskab/beredskab.db*; do
    install -o stabbur -g stabbur -m 640 "$f" "/var/lib/stabbur/stabbur.db${f#/var/lib/beredskab/beredskab.db}"
  done
fi
cp -r "$SRC/app" "$SRC/requirements.txt" /opt/stabbur/
python3 -m venv /opt/stabbur/venv
/opt/stabbur/venv/bin/pip install --no-cache-dir -q -r /opt/stabbur/requirements.txt
/opt/stabbur/venv/bin/python -m compileall -q /opt/stabbur/app
[ -f /etc/stabbur.env ] || printf 'OFF_ENABLED=true\nCOOKIE_SECURE=auto\n# DISABLED_MODULES=locations\n# FORWARDED_ALLOW_IPS=192.0.2.10\n' > /etc/stabbur.env
install -m 644 "$SRC/deploy/stabbur.service" /etc/systemd/system/stabbur.service
systemctl daemon-reload
systemctl enable stabbur
systemctl restart stabbur      # også ved opgradering, så den nye kode indlæses
systemctl --no-pager status stabbur | head -5
echo "Kører på http://$(hostname -I | awk '{print $1}'):8080"
