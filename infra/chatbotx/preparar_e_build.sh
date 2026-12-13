#!/usr/bin/env bash
# Roda NA VPS (FUL-78): prepara /opt/chatbotx, gera o .env com segredos novos (sem imprimir) e faz o build arm64.
# Idempotente: não sobrescreve o .env existente nem reclona o código se a versão já estiver lá.
set -euo pipefail
VERSAO="${1:-v1.29.0}"
BASE=/opt/chatbotx
sudo mkdir -p "$BASE" && sudo chown "$(id -u):$(id -g)" "$BASE"
cd "$BASE"

if [ ! -d build/.git ]; then
  git clone -q https://github.com/ChatbotXIO/ChatbotX.git build
fi
git -C build fetch -q --tags
git -C build -c advice.detachedHead=false checkout -q "$VERSAO"
echo "código em $(git -C build describe --tags) ($(git -C build rev-parse --short HEAD))"

if [ ! -f .env ]; then
  umask 077
  {
    echo "CHATBOTX_VERSAO=$VERSAO"
    echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)"
    echo "ENCRYPTION_KEY=$(openssl rand -hex 32)"
    echo "JAVASCRIPT_EXECUTOR_TOKEN=$(openssl rand -hex 32)"
    echo "REALTIME_API_KEY=$(openssl rand -hex 24)"
    echo "REALTIME_BROADCAST_SECRET=$(openssl rand -hex 32)"
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    echo "RUSTFS_SECRET_KEY=$(openssl rand -hex 24)"
  } > .env
  chmod 600 .env
  echo ".env criado (segredos novos, chmod 600; valores não impressos)"
else
  echo ".env já existe: mantido"
fi

mkdir -p logs
for img in javascript-executor realtime worker builder; do
  tag="fulled/chatbotx-${img}:${VERSAO}-arm64"
  inicio=$(date +%s)
  if sudo DOCKER_BUILDKIT=1 docker build --progress=plain -f "build/apps/${img}/docker/Dockerfile" -t "$tag" build > "logs/${img}.log" 2>&1; then
    echo "OK ${img}: $(( $(date +%s) - inicio ))s, $(sudo docker image inspect "$tag" --format '{{.Architecture}} {{.Size}}')"
  else
    echo "FALHOU ${img} depois de $(( $(date +%s) - inicio ))s:"; tail -20 "logs/${img}.log"; exit 1
  fi
done
free -h | head -2
