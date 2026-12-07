#!/usr/bin/env bash
set -euo pipefail
REPO_DIR=/home/gaibarra/labg40
BUILD_DIR="$REPO_DIR/build/owner-platform"
if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta: sudo bash $REPO_DIR/deploy/activate-directory-search.sh" >&2
  exit 1
fi
cd "$REPO_DIR"
sha256sum --check --status deploy/owner-platform.sha256
node --check server/platform/routes.js
node --check server/platform/directorySearch.js
BACKUP_DIR=$(mktemp -d /home/gaibarra/labg40-directory-search-backup.XXXXXX)
cp -a dist "$BACKUP_DIR/dist"
# Keep old assets for browsers that still have an earlier page open.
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
for attempt in {1..30}; do
  if curl --silent --fail http://127.0.0.1:4100/api/health >/dev/null; then break; fi
  sleep 1
done
curl --silent --show-error --fail http://127.0.0.1:4100/api/health >/dev/null
STATUS=$(curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:4100/api/platform/directory)
[ "$STATUS" = 401 ] || { echo 'No se pudo verificar la protección del directorio.' >&2; exit 1; }
cp "$BUILD_DIR/index.html" dist/.index-directory-search-next.html
mv dist/.index-directory-search-next.html dist/index.html
echo 'Búsqueda del directorio publicada: https://labg40.com/propietario'
echo "Respaldo de interfaz: $BACKUP_DIR/dist"
