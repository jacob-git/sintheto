#!/usr/bin/env sh
set -eu

RELEASE_DIR="${RELEASE_DIR:-./data/releases}"
DATA_DIR="${DATA_DIR:-./data/records}"
STRICT_FLAG="${STRICT_FLAG:-}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/healthz}"

echo "Checking managed releases and records before container upgrade..."
npx @pallattu/sintheto check-upgrade --release-dir "$RELEASE_DIR" --data-dir "$DATA_DIR" $STRICT_FLAG

echo "Rebuilding and starting upgraded Sintheto container..."
docker compose up -d --build sintheto

echo "Waiting for health check at $HEALTH_URL..."
ATTEMPTS=15
while [ "$ATTEMPTS" -gt 0 ]; do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    echo "Upgrade healthy."
    exit 0
  fi
  ATTEMPTS=$((ATTEMPTS - 1))
  sleep 2
done

echo "Health check did not pass in time." >&2
exit 1
