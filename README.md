# Tijara DZ

Algerian e-commerce SaaS: Django 5.2 LTS + DRF + Celery backend, PostgreSQL 15 + Redis 7, React + TypeScript + Vite + Tailwind (lucide-react icons) frontend, Docker deployment.

## Repository layout
- `backend/` — Django project (`config/`), apps under `apps/` (accounts, geo, catalog, orders, shipping, returns, crm, finance, webhooks, mcp, marketing, owner, storefront), tests alongside each app.
- `frontend/` — merchant dashboard, Funnel Studio and public storefront (`/s/:slug`, `/s/:slug/p/:pageSlug`).
- `data/geo/` — 69 wilayas and 1,541 communes (Arabic + French).
- `docs/audits/` — per-phase audit reports, gate status and requirements gap matrix; `docs/shipping_api_reference.md` — shipping provider verification.
- `PROGRESS.md` — phase execution log.

## Local development
Backend (from `backend/`, with a virtualenv that has `requirements.txt` installed):
```bash
export DATABASE_URL=postgres://postgres@127.0.0.1:5432/tijara
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```
Frontend (from `frontend/`):
```bash
pnpm install
pnpm dev   # proxies /api to 127.0.0.1:8000
```
Tests:
```bash
cd backend && DJANGO_SETTINGS_MODULE=config.settings_test python manage.py test apps.accounts apps.catalog apps.orders apps.finance apps.webhooks apps.mcp apps.marketing apps.owner apps.storefront --noinput
cd frontend && pnpm exec tsc -b && pnpm build
```

## Deployment (Docker)
```bash
cp .env.example .env   # fill in secrets and hostnames
docker compose up --build -d
```
Services: `db` (PostgreSQL 15), `redis` (Redis 7), `backend` (gunicorn, runs migrations and collectstatic on boot), `worker` and `beat` (Celery), `web` (nginx on port 8080 by default, proxies `/api` to the backend).

Docker has not been executed in the build workspace (no Docker daemon); build and run it on a host with Docker.

Release gate, runbook, rollback and backup/restore: `docs/release/RELEASE_GATE.md`. CI runs on pushes to `main` and pull requests via `.github/workflows/ci.yml`.
