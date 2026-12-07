#!/usr/bin/env bash
set -euo pipefail
REPO_DIR=/home/gaibarra/labg40
BUILD_DIR="$REPO_DIR/build/marketing"
if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta: sudo bash $REPO_DIR/deploy/activate-marketing.sh" >&2
  exit 1
fi
cd "$REPO_DIR"
# Refuse to publish if source or build changed after validation.
sha256sum --check --status deploy/marketing.sha256
node --check server/routes/ai.js
node --check server/routes/marketing.js
node --check server/services/aiProvider.js
node --check server/services/administration.js
node --check server/routes/marketingCRM.js
node --check server/services/marketingCRM.js
node server/scripts/migrateMarketing.js --apply
BACKUP_DIR=$(mktemp -d /home/gaibarra/labg40-marketing-backup.XXXXXX)
cp -a "$REPO_DIR/dist" "$BACKUP_DIR/dist"
echo "Respaldo de interfaz: $BACKUP_DIR/dist"
# Keep previous immutable assets for sessions that still have the old entry page.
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
cp "$BUILD_DIR/index.html" "$REPO_DIR/dist/.index-marketing-next.html"
mv "$REPO_DIR/dist/.index-marketing-next.html" "$REPO_DIR/dist/index.html"
python3 - "$BUILD_DIR" "$BACKUP_DIR" <<'PY'
from pathlib import Path
import hashlib,json,re,sys,time,urllib.request
build=Path(sys.argv[1])
def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={'Cache-Control':'no-cache'}),timeout=30).read()
def check(data,path):
    if hashlib.sha256(data).digest()!=hashlib.sha256(path.read_bytes()).digest():
        raise SystemExit('No coincide el archivo publicado: '+str(path))
html=fetch('https://labg40.com/marketing?verify='+str(time.time_ns()))
check(html,build/'index.html')
chunks=set()
for asset in re.findall(r'(?:src|href)="(/assets/[^\"]+\.(?:js|css))"',html.decode()):
    data=fetch('https://labg40.com'+asset)
    check(data,build/asset.lstrip('/'))
    if asset.endswith('.js'):
        for chunk in set(re.findall(r'(?:Marketing|CRM|MarketingCalendar|AdCampaigns|SocialMediaManagement|EmailMarketing|SeoAndContent|AnalyticsAndKPIs|LoyaltyPrograms)-[A-Za-z0-9_-]+\.js',data.decode())):
            check(fetch('https://labg40.com/assets/'+chunk),build/'assets'/chunk)
            chunks.add(chunk)
required=['Marketing','CRM','MarketingCalendar','AdCampaigns','SocialMediaManagement','EmailMarketing','SeoAndContent','AnalyticsAndKPIs','LoyaltyPrograms']
if any(not any(c.startswith(name+'-') for c in chunks) for name in required):
    raise SystemExit('Falta verificar un módulo publicado.')
Path('/tmp/labg40-marketing-deploy.json').write_text(json.dumps({'published':True,'backup':sys.argv[2],'verifiedChunks':sorted(chunks),'verifiedAt':time.time()},indent=2))
print('\nMarketing y CRM activados. Interfaz pública y disponibilidad de API verificadas.')
PY
