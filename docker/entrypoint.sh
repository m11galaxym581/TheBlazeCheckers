#!/usr/bin/env bash
set -euo pipefail

LISTEN_PORT="${PORT:-10000}"
export NODE_API_HOST="${NODE_API_HOST:-127.0.0.1}"
export NODE_API_PORT="3001"
export NODE_API_URL="http://127.0.0.1:${NODE_API_PORT}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=256}"

sed "s/__PORT__/${LISTEN_PORT}/g" /app/docker/nginx.conf.template > /etc/nginx/nginx.conf
cp /app/docker/security-headers.conf /etc/nginx/security-headers.conf

NODE_API_HOST="${NODE_API_HOST}" PORT="${NODE_API_PORT}" node /app/index.js &
NODE_PID=$!

php-fpm8.2 -F &
FPM_PID=$!

for _ in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:${NODE_API_PORT}/api/public-status" >/dev/null 2>&1; then
    break
  fi
  if ! kill -0 "$NODE_PID" 2>/dev/null; then
    echo "[entrypoint] Node backend exited before becoming ready." >&2
    exit 1
  fi
  sleep 0.5
done

nginx -g "daemon off;" &
NGINX_PID=$!

shutdown() {
  echo "[entrypoint] Stopping Nginx, PHP-FPM, and Node..."
  kill -TERM "$NGINX_PID" 2>/dev/null || true
  kill -TERM "$FPM_PID" 2>/dev/null || true
  kill -TERM "$NODE_PID" 2>/dev/null || true
  wait "$NODE_PID" 2>/dev/null || true
  wait "$NGINX_PID" 2>/dev/null || true
  wait "$FPM_PID" 2>/dev/null || true
  exit 0
}

trap shutdown SIGTERM SIGINT

while true; do
  if ! kill -0 "$NODE_PID" 2>/dev/null; then
    echo "[entrypoint] Node backend stopped unexpectedly." >&2
    shutdown
  fi
  if ! kill -0 "$FPM_PID" 2>/dev/null; then
    echo "[entrypoint] PHP-FPM stopped unexpectedly." >&2
    shutdown
  fi
  if ! kill -0 "$NGINX_PID" 2>/dev/null; then
    echo "[entrypoint] Nginx stopped unexpectedly." >&2
    shutdown
  fi
  sleep 2 &
  wait $! || true
done
