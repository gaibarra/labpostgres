#!/usr/bin/env bash
set -euo pipefail
# Activate the already-tested, route-specific PDF upload limit. No migrations,
# frontend rebuilds or email sends are performed by this script.
if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta: sudo bash /home/gaibarra/labg40/deploy/activate-report-email-size.sh" >&2
  exit 1
fi
REPO_DIR=/home/gaibarra/labg40
NGINX_CONFIG=/etc/nginx/sites-available/labg40.conf
BACKUP_FILE=$(mktemp /etc/nginx/sites-available/labg40.conf.email-backup.XXXXXX)
cp -p "$NGINX_CONFIG" "$BACKUP_FILE"
python3 - "$NGINX_CONFIG" "$REPO_DIR/deploy/nginx-report-email-location.conf" <<'PY'
from pathlib import Path
import sys,re
path=Path(sys.argv[1]);text=path.read_text();block=Path(sys.argv[2]).read_text()
pattern=r'    # BEGIN LABG40 REPORT EMAIL BODY LIMIT\n.*?    # END LABG40 REPORT EMAIL BODY LIMIT\n\n?'
if re.search(pattern,text,re.S):
    text=re.sub(pattern,lambda _:block,text,flags=re.S)
else:
    marker='    location /api/ {'
    if text.count(marker)!=1: raise SystemExit('No se encontró un único bloque de API. No se modificó Nginx.')
    text=text.replace(marker,block+marker,1)
path.write_text(text)
PY
if ! nginx -t; then
  cp -p "$BACKUP_FILE" "$NGINX_CONFIG"
  echo "Validación de Nginx fallida. Configuración restaurada desde $BACKUP_FILE" >&2
  exit 1
fi
systemctl restart labg40-api.service
for attempt in {1..20}; do
  if curl --silent --fail http://127.0.0.1:4100/api/health > /dev/null; then break; fi
  sleep 1
done
curl --silent --show-error --fail http://127.0.0.1:4100/api/health
systemctl reload nginx
echo
python3 - <<'PYVERIFY'
import base64,json,urllib.request,urllib.error
# No credentials: reaching HTTP 401 proves both body limits were passed.
# Authentication stops the request before any lookup or email dispatch.
payload=json.dumps({'pdfBase64':base64.b64encode(b'A'*(8*1024*1024)).decode()}).encode()
request=urllib.request.Request('https://labg40.com/api/work-orders/body-limit-check/send-report/email',data=payload,headers={'Content-Type':'application/json'},method='POST')
try:
    response=urllib.request.urlopen(request,timeout=45)
    status=response.status
except urllib.error.HTTPError as error:
    status=error.code
if status!=401: raise SystemExit(f'Verificación incompleta: se esperaba HTTP 401 sin credenciales, se recibió {status}.')
print('Verificado: solicitud de reporte de 8 MB admitida por Nginx y Express; autenticación intacta. No se envió correo.')
PYVERIFY
echo "Límite para reportes activado en API y Nginx. Respaldo: $BACKUP_FILE"
