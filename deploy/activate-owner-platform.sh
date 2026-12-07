#!/usr/bin/env bash
set -euo pipefail
REPO_DIR=/home/gaibarra/labg40
BUILD_DIR="$REPO_DIR/build/owner-platform"
if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta: sudo bash $REPO_DIR/deploy/activate-owner-platform.sh" >&2
  exit 1
fi
cd "$REPO_DIR"
sha256sum --check --status deploy/owner-platform.sha256
for source in server/platform/*.js server/scripts/migratePlatform.js server/scripts/platformWorker.js; do node --check "$source"; done
# Install only after validation. These SQL files are outside the automatic tenant migration timer.
node server/scripts/migratePlatform.js --apply
install -d -m 0750 -o root -g www-data /etc/labg40
if [ ! -e /etc/labg40/platform-api.env ]; then
  python3 - <<'PY'
import os,secrets
p='/etc/labg40/platform-api.env'
fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,'w') as f:
 f.write('PLATFORM_ENABLED=1\nPLATFORM_BILLING_ENABLED=0\nPLATFORM_PUBLIC_URL=https://labg40.com\nPLATFORM_ENCRYPTION_KEY='+secrets.token_hex(32)+'\nLABG40_MP_LIVE=0\n')
PY
fi
if [ ! -e /etc/labg40/platform-worker.env ]; then
  install -m 0600 /dev/null /etc/labg40/platform-worker.env
fi
if ! id labg40-platform >/dev/null 2>&1; then
  useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin --gid www-data labg40-platform
fi
install -d -m 0755 /etc/systemd/system/labg40-api.service.d
cat > /etc/systemd/system/labg40-api.service.d/platform.conf <<'UNIT'
[Service]
EnvironmentFile=/etc/labg40/platform-api.env
UNIT
install -m 0644 deploy/labg40-platform-worker.service /etc/systemd/system/
install -m 0644 deploy/labg40-platform-worker.timer /etc/systemd/system/
BACKUP_DIR=$(mktemp -d /home/gaibarra/labg40-owner-platform-backup.XXXXXX)
cp -a "$REPO_DIR/dist" "$BACKUP_DIR/dist"
python3 - "$BUILD_DIR" "$REPO_DIR/dist" <<'PY'
from pathlib import Path
import shutil,sys
build,dist=map(Path,sys.argv[1:])
for source in build.rglob('*'):
 if source.is_file() and source.name!='index.html':
  target=dist/source.relative_to(build)
  target.parent.mkdir(parents=True,exist_ok=True)
  shutil.copy2(source,target)
PY
systemctl daemon-reload
systemctl restart labg40-api.service
for attempt in {1..30}; do
  if curl --silent --fail http://127.0.0.1:4100/api/health >/dev/null; then break; fi
  sleep 1
done
curl --silent --show-error --fail http://127.0.0.1:4100/api/health >/dev/null
STATUS=$(curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:4100/api/platform/tenants)
[ "$STATUS" = 401 ] || { echo 'La API del propietario no superó la comprobación de acceso.' >&2; exit 1; }
cp "$BUILD_DIR/index.html" "$REPO_DIR/dist/.index-owner-platform-next.html"
mv "$REPO_DIR/dist/.index-owner-platform-next.html" "$REPO_DIR/dist/index.html"
systemctl enable --now labg40-platform-worker.timer
echo "Portal instalado: https://labg40.com/propietario"
echo "Respaldo: $BACKUP_DIR/dist"
echo 'Crea la cuenta propietaria siguiendo docs/owner_platform.md. Los cobros nuevos permanecen deshabilitados por defecto.'
echo 'Configura las credenciales de DENUE/Mercado Pago y el rol de aprovisionamiento antes de usar esas integraciones.'
