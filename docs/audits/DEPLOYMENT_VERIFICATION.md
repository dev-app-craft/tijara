# Deployment Verification

Date: 2026-12-23 (UTC; final rerun 02:30 UTC)
Commit: `783d53d` (`main`, equal to `origin/main` at review start) plus uncommitted release documentation/config changes.
Environment: Python 3.12.16 (`.venv`), PostgreSQL 15.20 at 127.0.0.1:5432, Redis 7.0.15 at 127.0.0.1:6379, Node v24.23.0, pnpm 12.23.0.
Docker: **BLOCKED** — `docker` and `docker-compose` binaries are not installed; no image build or container run was executed. This report covers static validation and the non-Docker production smoke only.

## Checks performed

| Check | Command / method | Result | Time (UTC) |
|---|---|---|---|
| Backend test suite | `DJANGO_SETTINGS_MODULE=config.settings_test python manage.py test --noinput` | 55 tests, OK | 02:29:53 (after `783d53d`) |
| Django system check | `DJANGO_DEBUG=0 python manage.py check` | no issues | 02:30:20 |
| Deployment check | `manage.py check --deploy` | 143 warnings (W004, W008, W009 with test key, drf_spectacular W002); see `SECURITY_AUDIT.md` | 02:14:50 |
| Migrations | `manage.py makemigrations --check --dry-run` | No changes detected | 02:30:20 |
| Frontend type check | `pnpm exec tsc -b` | exit 0 | 02:30:20 |
| Frontend production build | `pnpm build` | exit 0; `dist/index.html` 0.40 kB, CSS 27.04 kB (6.14 kB gzip), JS 220.52 kB (67.20 kB gzip) | 02:30:28 |
| Gunicorn production smoke (`DJANGO_DEBUG=0`, 127.0.0.1:8011) | `curl /healthz` | 200, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` | 02:13:55 |
| Static file serving (WhiteNoise) | `curl /static/admin/css/base.css` | 200 | 02:13:55 |
| Unauthenticated API denial | `curl /api/v1/stores` | 401 | 02:13:55 |
| Environment consistency | Python script comparing `config/settings.py` env reads, `.env.example`, `docker-compose.yml`, `backend/Dockerfile` | 22/22 settings vars documented; 5/5 Compose vars documented; 28 documented names total; no unknown names | 02:30:24 |
| YAML validation | `yaml.safe_load` on `.github/workflows/ci.yml` and `docker-compose.yml` | both parse; CI jobs `backend, frontend, docker`; Compose services `db, redis, backend, worker, beat, web` | 02:30:24 |

## Compose and image artifacts (static review only)

- `docker-compose.yml`: PostgreSQL 15 + Redis 7 with healthchecks and named volumes; `backend` (gunicorn, migrate + collectstatic on boot), `worker`, `beat`, `web` (nginx; proxies `/api` and `/healthz` to `backend:8000`, serves `/static` and `/media`, SPA fallback). Host ports from `BACKEND_PORT` (default 8000) and `WEB_PORT` (default 8080); `POSTGRES_PASSWORD` is required (`:?`).
- `backend/Dockerfile`: `python:3.12-slim`, non-root `app` user (uid 1001), `GUNICORN_WORKERS` default 3, healthcheck on `/healthz`.
- `frontend/Dockerfile`: `node:24-alpine` build stage, `nginx:1.27-alpine` runtime with healthcheck.
- `frontend/nginx.conf`: security headers and `/api` proxy; HTTPS is expected to terminate at an external proxy.

## Not verified

- `docker compose build` and `docker compose up` were **not run** (BLOCKED, no Docker). To verify on a Docker host: fill `.env`, then `docker compose up --build -d` and check `curl http://localhost:8080/healthz` and a merchant login.
- CI workflow was validated locally as YAML and its commands were run locally, but the GitHub Actions workflow itself has not run yet (changes are uncommitted).
- Live shipping-provider API calls (ZR Express, Yalidine, Ecotrack) were not executed.
- Browser E2E flows were not executed in this review.
- Local proxy target in `frontend/vite.config.ts` is `http://127.0.0.1:8000`, matching the README local run command (`runserver 127.0.0.1:8000`) and the Compose default `BACKEND_PORT=8000`; not re-tested in a browser.
