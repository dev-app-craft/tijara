# Tijara DZ — Release Gate, Runbook & Rollback

Scope: release gate evidence, deployment runbook, rollback path and backup/restore procedure for the Docker Compose stack (`db`, `redis`, `backend`, `worker`, `beat`, `web`).

## 1. Release gate (final code)

| Check | Result | Evidence |
|---|---|---|
| Backend tests (9 apps) | 55/55 OK | `manage.py test` rerun 2026-12-23 02:30 UTC after commit `783d53d` |
| `manage.py check` | no issues | 2026-12-23 02:30 UTC |
| `manage.py makemigrations --check --dry-run` | no changes | 2026-12-23 02:30 UTC |
| Frontend `tsc -b` | exit 0 | 2026-12-23 02:30 UTC |
| Frontend `pnpm build` | exit 0, 220.52 kB JS (67.20 kB gzip), 27.04 kB CSS (6.14 kB gzip) | 2026-12-23 02:30 UTC |
| Gunicorn smoke (`DJANGO_DEBUG=0`, 127.0.0.1:8011) | `/healthz` 200 with `X-Frame-Options: DENY` + `nosniff`; static 200; `/api/v1/stores` 401 | 2026-12-23 02:13:55 UTC |
| Env/YAML consistency | 22/22 Django settings vars + 5/5 Compose vars documented; `ci.yml` and `docker-compose.yml` parse | 2026-12-23 02:30:24 UTC |
| `manage.py check --deploy` | 143 warnings (W004 HSTS, W008 SSL redirect, W009 test key, 140 drf_spectacular schema) | see `docs/audits/SECURITY_AUDIT.md` |
| Register/login via Vite proxy (`/api/v1/auth/register`, `/login`, `/me`, `/stores`, `/dashboard`) | weak password 400, register 201, login 200, me/stores/dashboard 200 | earlier on 2026-12-23 via curl through `127.0.0.1:3000`; test account removed; not rerun in the final review |
| Backup/restore | `pg_dump -Fc` (345,756 bytes), `pg_restore` into a fresh PostgreSQL 15 cluster: 6/6 users restored | earlier on 2026-12-23; not rerun in the final review |
| Docker build/run | BLOCKED — `docker`/`docker-compose` not installed in the build workspace | run `docker compose up --build -d` on a Docker host |

Post-`783d53d` rerun (2026-12-23 02:30 UTC, after the cleanup fixes): backend 55/55 OK, `manage.py check` clean, `makemigrations --check` no changes, `tsc -b` exit 0, `pnpm build` exit 0. Docker build/run and browser E2E were not executed in this pass (Docker is not installed; browser E2E is not claimed).

## 2. Build and release pipeline

1. CI (`.github/workflows/ci.yml`) on every push to `main` and every pull request:
   - `backend`: PostgreSQL 15 + Redis 7 service containers, `pip install -r requirements.txt`, `check`, `makemigrations --check`, full app test suite.
   - `frontend`: pnpm 10 with frozen lockfile on Node 24, `tsc -b`, `pnpm build`.
   - `docker`: `docker compose config --quiet` syntax validation of the release compose file.
2. Release image: `docker compose build` produces `backend` (python:3.12-slim, non-root `app`, gunicorn) and `frontend` (node:24-alpine build → nginx:1.27-alpine).
3. Promote a release by checking out the tagged commit on the host and running `docker compose up --build -d`; the backend container runs `migrate --noinput` and `collectstatic --noinput` before starting gunicorn.

## 3. Environment and secrets

- `.env` is created on the host from `.env.example`; never committed.
- `.env.example` documents all 22 variables read by `backend/config/settings.py`, the 5 Compose variables (`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `BACKEND_PORT`, `WEB_PORT`) and `GUNICORN_WORKERS` (backend Dockerfile), each marked required or optional with its settings/Compose default.
- Required: `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=0`, `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `STOREFRONT_BASE_DOMAIN`, `POSTGRES_PASSWORD` (compose fails fast if missing).
- Optional with defaults: `LOG_LEVEL` (INFO), `MEDIA_ROOT`/`PRIVATE_MEDIA_ROOT` (backend paths; Compose mounts volumes at `/app/media` and `/app/private_media`), `DATABASE_URL`, `REDIS_URL`, `CACHE_BACKEND`, `CACHE_URL`, `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND`, `CELERY_EAGER`, `SHIPPING_MODE` (mock), `SHIPPING_TIMEOUT_SECONDS` (10), `WEBHOOK_TIMEOUT_SECONDS` (5), `PLATFORM_WHATSAPP` (empty), `OWNER_SESSION_TTL_SECONDS` (28800), `ACTIVATION_CODE_TTL_HOURS` (72), `MCP_APPROVAL_TTL_SECONDS` (900), `POSTGRES_DB`/`POSTGRES_USER` (tijara), `BACKEND_PORT` (8000), `WEB_PORT` (8080), `GUNICORN_WORKERS` (3).
- Merchant shipping integrations (ZR Express `X-Tenant` + `X-Api-Key`, tracking integrations) are stored per merchant in the database (`ShippingIntegration`, `TrackingIntegration`), not in `.env`; `SHIPPING_MODE=mock` is the default until official credentials are supplied.
- For a managed secret store, inject the same variable names from the platform secret manager instead of a `.env` file.

## 4. Deploy runbook

```bash
cp .env.example .env        # first deploy only; fill secrets
docker compose pull         # db/redis base images
docker compose up --build -d
docker compose ps
curl -fsS http://127.0.0.1:${WEB_PORT:-8080}/healthz
curl -fsS http://127.0.0.1:${WEB_PORT:-8080}/api/v1/stores -o /dev/null -w '%{http_code}\n'   # expect 401
docker compose logs --tail=100 backend worker beat web
```

Health checks: `db` (`pg_isready`) and `redis` (`redis-cli ping`) gate startup; `backend` hits `/healthz`; `web` hits `/`. Worker/beat liveness: `docker compose exec worker celery -A config inspect ping`.

## 5. Rollback

Choose the smallest step that fixes the release:

1. **Application code rollback (preferred):**
   ```bash
   git checkout <previous-good-tag-or-commit>
   docker compose up --build -d
   ```
   Images are rebuilt from the previous commit; data volumes are untouched.
2. **Image rollback (no rebuild):** re-run `docker compose up -d` after pointing the service to the previously built image tag, if images were tagged in a registry.
3. **Database rollback:** migrations are forward-only in this release. Roll back the application first; if a migration must be reverted, restore the pre-deploy dump (section 6) with the stack stopped:
   ```bash
   docker compose stop backend worker beat web
   docker compose exec -T db pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists < backup.dump
   docker compose start backend worker beat web
   ```
4. **Verify after rollback:** `/healthz` 200, login works, merchant dashboard loads, then record the incident and root cause before redeploying.

## 6. Backup and restore

Backup (run before every deploy and on a schedule):

```bash
docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "backup-$(date +%Y%m%d-%H%M%S).dump"
```

Restore (stack stopped, empty or matching database):

```bash
docker compose stop backend worker beat web
docker compose exec -T db pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists < backup.dump
docker compose start backend worker beat web
```

Evidence (2026-12-23, local PostgreSQL 15.20): `pg_dump -Fc` produced 345,756 bytes from `tijara`; restoring with `pg_restore --no-owner` into a fresh `initdb` cluster succeeded and `accounts_user` row count matched (6 = 6).

## 7. Known limitations before production

- Docker build/run has not been executed here (no daemon); verify on a Docker host.
- TLS/HSTS and HTTPS redirect are not set in Django (`check --deploy` W004/W008); configure them at the reverse proxy or in Django before internet exposure. Login/register endpoints have no rate limit or lockout yet (see `docs/audits/SECURITY_AUDIT.md`).
- Yalidine and Ecotrack remain `BLOCKED_NEEDS_OFFICIAL_DOCS`; ZR Express uses the official `X-Tenant` + `X-Api-Key` API and needs real credentials.
- WhatsApp and Google Sheets credentials are not configured; transports are mocked.
- Media uploads live on a named volume and are not part of the PostgreSQL dump — back up `media` and `private_media` volumes separately.
