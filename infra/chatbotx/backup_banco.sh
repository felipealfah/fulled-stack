#!/bin/bash
# Backup diário do banco do ChatbotX (crm.fulled.com.br). Roda na VPS pelo cron (/etc/cron.d/chatbotx-backup).
# Formato custom do pg_dump (restaura com pg_restore). Guarda 7 dias em /opt/chatbotx/backups.
# Não cobre os arquivos enviados (volume do RustFS) nem o Redis.
set -euo pipefail
DESTINO=/opt/chatbotx/backups
RETER_DIAS=7
mkdir -p "$DESTINO"
chmod 700 "$DESTINO"
ARQ="$DESTINO/chatbotx-$(date +%Y%m%d-%H%M).dump"

docker exec chatbotx-postgres-1 pg_dump -U chatbotx -d chatbotx -Fc > "$ARQ.parcial"
mv "$ARQ.parcial" "$ARQ"
chmod 600 "$ARQ"

# confere que o arquivo abre (lista o índice) antes de apagar os antigos
docker exec -i chatbotx-postgres-1 pg_restore --list < "$ARQ" > /dev/null

find "$DESTINO" -name 'chatbotx-*.dump' -mtime +$((RETER_DIAS - 1)) -delete
find "$DESTINO" -name '*.parcial' -mmin +60 -delete
echo "$(date -Is) ok $(du -h "$ARQ" | cut -f1) $ARQ"
