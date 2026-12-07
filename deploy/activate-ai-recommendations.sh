#!/usr/bin/env bash
set -euo pipefail
REPO_DIR=/home/gaibarra/labg40
if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta: sudo bash $REPO_DIR/deploy/activate-ai-recommendations.sh" >&2
  exit 1
fi
cd "$REPO_DIR"
sha256sum --check --status deploy/ai-recommendations.sha256
node --check server/routes/ai.js
node --check server/services/aiRecommendationResponse.js
node --check server/services/aiProvider.js
systemctl restart labg40-api.service
for attempt in {1..25}; do
  if curl --silent --fail http://127.0.0.1:4100/api/health >/dev/null; then break; fi
  sleep 1
done
curl --silent --show-error --fail http://127.0.0.1:4100/api/health
echo
systemctl is-active labg40-api.service
echo 'Corrección de recomendaciones IA activada. No requiere build del frontend.'
