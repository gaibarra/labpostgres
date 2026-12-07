#!/usr/bin/env bash
set -euo pipefail
REPO_DIR=/home/gaibarra/labg40
BUILD_DIR="$REPO_DIR/build/referrer-portal"
if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta: sudo bash $REPO_DIR/deploy/activate-referrer-portal.sh" >&2
  exit 1
fi
cd "$REPO_DIR"
sha256sum --check --status deploy/referrer-portal.sha256
for source in server/index.js server/routes/referrerPortal.js server/routes/referrerPortalAdmin.js server/services/referrerPortal.js server/services/referrerReportPdf.js server/routes/workOrders.js server/routes/antibiogram.js; do
  node --check "$source"
done
# Reapply the idempotent final migration even when the scheduled migration service
# already registered version 027 during development. Keep tenant enablement intact.
node server/scripts/migrateReferrerPortal.js --apply
BACKUP_DIR=$(mktemp -d /home/gaibarra/labg40-referrer-portal-backup.XXXXXX)
cp -a "$REPO_DIR/dist" "$BACKUP_DIR/dist"
echo "Respaldo de interfaz: $BACKUP_DIR/dist"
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
systemctl restart labg40-api.service
for attempt in {1..25}; do
  if curl --silent --fail http://127.0.0.1:4100/api/health >/dev/null; then break; fi
  sleep 1
done
curl --silent --show-error --fail http://127.0.0.1:4100/api/health
cp "$BUILD_DIR/index.html" "$REPO_DIR/dist/.index-referrer-portal-next.html"
mv "$REPO_DIR/dist/.index-referrer-portal-next.html" "$REPO_DIR/dist/index.html"
python3 - "$BUILD_DIR" <<'PY'
from pathlib import Path
import hashlib,re,sys,time,urllib.request,urllib.error
build=Path(sys.argv[1])
def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={'Cache-Control':'no-cache'}),timeout=30).read()
html=fetch('https://labg40.com/portal-referentes/local?verify='+str(time.time_ns()))
assert hashlib.sha256(html).digest()==hashlib.sha256((build/'index.html').read_bytes()).digest(), 'No coincide la interfaz publicada'
for asset in re.findall(r'(?:src|href)="(/assets/[^\"]+\.(?:js|css))"',html.decode()):
    assert hashlib.sha256(fetch('https://labg40.com'+asset)).digest()==hashlib.sha256((build/asset.lstrip('/')).read_bytes()).digest(), 'No coincide el recurso '+asset
for file in build.glob('assets/ReferrerPortalPage-*.js'):
    assert hashlib.sha256(fetch('https://labg40.com/assets/'+file.name)).digest()==hashlib.sha256(file.read_bytes()).digest(), 'No coincide el portal externo'
# This smoke test must never expose an order or create an account/session.
try:
    fetch('https://labg40.com/api/referrer-portal/local/orders')
    raise SystemExit('La API permitió una consulta sin autenticación')
except urllib.error.HTTPError as error:
    assert error.code in (401,403), 'La API del portal no está disponible'
print('\nPortal publicado. Administra las cuentas y la activación del laboratorio en Referentes → Acceso a resultados.')
PY
