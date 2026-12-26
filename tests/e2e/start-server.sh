#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
DATA="$ROOT/.data/e2e"
UV=${UV:-uv}

mkdir -p "$DATA"
rm -f "$DATA/ladno.sqlite3" "$DATA/ladno.sqlite3-shm" "$DATA/ladno.sqlite3-wal"

export APP_ENV=test
PORT=${E2E_PORT:-4173}
export PUBLIC_URL="http://127.0.0.1:$PORT"
export ALLOWED_ORIGINS="$PUBLIC_URL"
export ALLOWED_HOSTS=127.0.0.1,localhost
export DATABASE_PATH="$DATA/ladno.sqlite3"
export BOOTSTRAP_TOKEN=e2e-bootstrap-token
export DEMO_MODE=false
export STATIC_DIR="$ROOT/web/dist"

if [ -x "$ROOT/.tools/node_modules/node/bin/node" ]; then
  PATH="$ROOT/.tools/node_modules/node/bin:$PATH"
  export PATH
fi

cd "$ROOT/web"
npm run build

cd "$ROOT/server"
"$UV" sync --extra test --frozen
"$UV" run alembic upgrade head
"$UV" run uvicorn app.main:app --host 127.0.0.1 --port "$PORT" >"$DATA/server.log" 2>&1 &
API_PID=$!

cleanup() {
  kill "$API_PID" 2>/dev/null || true
  wait "$API_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM
wait "$API_PID"
