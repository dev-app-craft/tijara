# Phase 09 — Release Gate & Deployment Package

Status: **PASS** (all automated checks green on final code); Docker build/run **BLOCKED** (no Docker daemon in this environment)

## Checks on final code
| Check | Result |
|---|---|
| Backend tests (`accounts, catalog, orders, finance, webhooks, mcp, marketing, owner, storefront`) | 54/54 OK |
| `manage.py check` | no issues |
| `manage.py makemigrations --check --dry-run` | no changes detected |
| `tsc -b` (frontend) | exit 0 |
| `vite build` | exit 0 — 220.5 kB JS (67.2 kB gzip), 27.0 kB CSS (6.1 kB gzip) |
| `collectstatic --noinput` | 154 files copied, 145 post-processed |
| Production smoke: gunicorn `config.wsgi` with `DJANGO_DEBUG=0` against local PostgreSQL 15 | `/healthz` 200, `/static/admin/css/base.css` 200, `/api/v1/storefront/current` 404 without matching host, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` |
| `docker-compose.yml` YAML parse | valid; services `db, redis, backend, worker, beat, web` |

## Deployment artifacts
- `backend/requirements.txt` (pinned; adds `whitenoise` and `gunicorn` to the previous runtime set).
- `backend/Dockerfile`: `python:3.12-slim`, non-root `app` user, migrate + collectstatic + gunicorn on boot, healthcheck `/healthz`.
- `frontend/Dockerfile`: `node:24-alpine` build → `nginx:1.27-alpine` runtime with healthcheck; `nginx.conf` proxies `/api` and `/healthz` to `backend:8000`, serves `/static` and `/media` from shared volumes and SPA fallback to `index.html`.
- `docker-compose.yml`: postgres 15 + redis 7 (healthchecked, named volumes), backend, Celery worker, Celery beat, web (nginx on `${WEB_PORT:-8080}`).
- `.env.example`: names only (Django secret/debug/hosts/CORS/storefront domain, Postgres, Redis, optional integration keys).
- Production settings: when `DJANGO_DEBUG=0`, secure session/CSRF cookies, `SECURE_PROXY_SSL_HEADER`, `X_FRAME_OPTIONS=DENY`, nosniff enabled; WhiteNoise serves collected static files.

## Known gaps / blocked items (from REQUIREMENTS_GAP_MATRIX)
- Docker build and container run: **BLOCKED** — no Docker daemon here; to verify on a host with Docker: `cp .env.example .env`, fill secrets, then `docker compose up --build -d`.
- Official shipping credentials: ZR Express adapter is `VERIFIED_OFFICIAL` (X-Tenant + X-Api-Key per user decision); Yalidine and Ecotrack remain `BLOCKED_NEEDS_OFFICIAL_DOCS` with clean adapters and mocks only. Real credentials must come from the user before production shipping.
- WhatsApp provider credentials and Google Sheets credentials: not provided; integrations run with mocked/unconfigured transports and degrade gracefully.
- Interactive browser automation for the Studio flows could not be executed because the built-in browser tool's interaction API failed; API flows are covered by tests and curl, static pages by headless screenshots.
