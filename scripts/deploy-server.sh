#!/usr/bin/env bash
set -euo pipefail

# One-command automated deploy to 177.0.143.62 with persistent PostgreSQL database
DEPLOY_HOST="${DEPLOY_HOST:-177.0.143.62}"
DEPLOY_USER="${DEPLOY_USER:-root}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/wander-step}"
SSH_OPTS="-p ${DEPLOY_PORT}"
if [ -n "${DEPLOY_SSH_KEY_PATH:-}" ]; then
  SSH_OPTS="${SSH_OPTS} -i ${DEPLOY_SSH_KEY_PATH}"
fi

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
echo "==> Deploying WanderStep (PostgreSQL + Server) to ${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_DIR}"

ssh ${SSH_OPTS} "${DEPLOY_USER}@${DEPLOY_HOST}" "mkdir -p ${DEPLOY_DIR}/data/pgdata ${DEPLOY_DIR}/data/server"

rsync -az --delete \
  --exclude='.git' \
  --exclude='mobile' \
  --exclude='release-assets' \
  --exclude='release-files' \
  --exclude='*.apk' \
  --exclude='*.ipa' \
  --exclude='node_modules' \
  --exclude='server/node_modules' \
  --exclude='data' \
  --exclude='.env' \
  -e "ssh ${SSH_OPTS}" \
  "${ROOT_DIR}/" "${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_DIR}/"

ssh ${SSH_OPTS} "${DEPLOY_USER}@${DEPLOY_HOST}" "bash -s" <<EOF
set -euo pipefail
cd "${DEPLOY_DIR}"
if [ ! -f .env ]; then
  PG_PASS="\$(openssl rand -hex 16)"
  cat > .env <<ENVFILE
PORT=3001
POSTGRES_DB=wanderstep
POSTGRES_USER=wanderstep
POSTGRES_PASSWORD=\${PG_PASS}
ADMIN_PASSWORD=
ENVFILE
  chmod 600 .env
fi

docker compose up -d --build --remove-orphans

echo "Waiting for API + PostgreSQL health check..."
for i in \$(seq 1 30); do
  if curl -fsS http://127.0.0.1:3001/api/health | grep -q '"dbConnected":true'; then
    echo "✅ Server deployed and database connected!"
    curl -fsS http://127.0.0.1:3001/api/health
    echo ""
    exit 0
  fi
  sleep 2
done

echo "❌ Health check failed:"
docker compose logs --tail=60 server
exit 1
EOF
