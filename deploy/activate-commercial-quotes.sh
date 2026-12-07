#!/usr/bin/env bash
set -euo pipefail
REPO_DIR=/home/gaibarra/labg40
BUILD_DIR="$REPO_DIR/build/commercial-quotes"
if [ "$(id -u)" -ne 0 ]; then
  echo "Se requiere administrador para reiniciar labg40-api.service." >&2
  echo "Ejecuta: sudo bash $REPO_DIR/deploy/activate-commercial-quotes.sh" >&2
  exit 1
fi
cd "$REPO_DIR"
# Refuse activation if the tested source/build changed in the meantime.
sha256sum --check --status deploy/commercial-quotes.sha256
node --check server/routes/quotes.js
node --check server/services/quotes.js
node --check server/services/quoteOrders.js
# Additive migration; the running API remains available until every database passes.
node server/scripts/migrateCommercialQuotes.js --apply
BACKUP_DIR=$(mktemp -d /home/gaibarra/labg40-quotes-backup.XXXXXX)
cp -a "$REPO_DIR/dist" "$BACKUP_DIR/dist"
# Copy immutable assets before changing the public entry document.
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
  if curl --silent --fail http://127.0.0.1:4100/api/health > /dev/null; then break; fi
  sleep 1
done
curl --silent --show-error --fail http://127.0.0.1:4100/api/health
cp "$BUILD_DIR/index.html" "$REPO_DIR/dist/.index-quotes-next.html"
mv "$REPO_DIR/dist/.index-quotes-next.html" "$REPO_DIR/dist/index.html"
python3 - "$BUILD_DIR" "$BACKUP_DIR" <<'PY'
from pathlib import Path
import hashlib,json,re,sys,time,urllib.request
build=Path(sys.argv[1])
def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={'Cache-Control':'no-cache'}),timeout=30).read()
def check(data,path):
    if hashlib.sha256(data).digest()!=hashlib.sha256(path.read_bytes()).digest():
        raise SystemExit('No coincide el archivo publicado: '+str(path))
html=fetch('https://labg40.com/quotes?verify='+str(time.time_ns()))
check(html,build/'index.html')
chunks=[]
for asset in re.findall(r'(?:src|href)="(/assets/[^\"]+\.(?:js|css))"',html.decode()):
    data=fetch('https://labg40.com'+asset)
    check(data,build/asset.lstrip('/'))
    if asset.endswith('.js'):
        for chunk in set(re.findall(r'(?:Quotes|Orders)-[A-Za-z0-9_-]+\.js',data.decode())):
            check(fetch('https://labg40.com/assets/'+chunk),build/'assets'/chunk)
            chunks.append(chunk)
if not any(c.startswith('Quotes-') for c in chunks): raise SystemExit('No se encontró el módulo de cotizaciones publicado.')
report={'published':True,'backup':sys.argv[2],'verifiedChunks':chunks,'verifiedAt':time.time()}
Path('/tmp/labg40-quotes-deploy.json').write_text(json.dumps(report,indent=2))
print('\nCotizaciones activadas. Interfaz pública y API verificadas.')
print('Respaldo de interfaz: '+sys.argv[2])
PY
