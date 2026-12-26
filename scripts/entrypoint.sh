#!/bin/sh
set -eu
cd /app/server
python -m app.preflight
alembic upgrade head
if [ "${DEMO_MODE:-false}" = "true" ]; then
  python -m app.cli demo
fi
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-}"
