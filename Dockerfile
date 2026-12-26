FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS frontend
WORKDIR /build
COPY config ./config
COPY web/package.json web/package-lock.json ./web/
WORKDIR /build/web
RUN npm ci
COPY web ./
RUN npm run build

FROM python:3.13-slim-bookworm@sha256:a5a7017efc5969e00ae2b91c8eb0631049a569652aa4ffc4501769049ae45c72 AS runtime
COPY --from=ghcr.io/astral-sh/uv:0.13.9@sha256:d3b601f0c7b118bc1753febf7c41cc80981df678445e0254284eecf84db79a7d /uv /usr/local/bin/uv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH="/app/server/.venv/bin:$PATH" \
    DATABASE_PATH=/data/ladno.sqlite3 STATIC_DIR=/app/web/dist
WORKDIR /app/server
COPY server/pyproject.toml server/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY server ./
COPY config /app/config
COPY --from=frontend /build/web/dist /app/web/dist
COPY scripts/entrypoint.sh /app/entrypoint.sh
RUN groupadd --gid 10001 ladno && useradd --uid 10001 --gid 10001 --no-create-home ladno \
    && mkdir -p /data && chown 10001:10001 /data
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)"
ENTRYPOINT ["/app/entrypoint.sh"]
