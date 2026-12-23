# Tijara DZ — Progress

Execution order: `00 → 01 → 03 → 04 → 05 → 06 → 07 → 02 → 08 → 09` (Autopilot, commit + push to `origin/main` per passed phase).

| Phase | Status | Commit | Notes |
|---|---|---|---|
| 00 Repository Audit | PASS | pending | Baseline audit + gap matrix + gate table created |
| 01 Foundation & Tenancy | PASS | b7a4adc | 8 API tests passed; migrations; RBAC/audit |
| 03 Catalog & Checkout | PASS | 94027ec | 8 tests; server pricing, cart/COD checkout, digital downloads |
| 04 Orders, Inventory & Shipping | PASS | e1c0c18 | 24 API tests total (8 new); stock reserve/assemble/issue/release, mock shipping, ZR official adapter, Yalidine/Ecotrack blocked, webhooks |
| 05 Returns, CRM & Finance | PASS | see git log | 30 API tests total (6 new); returns inspect/restock, exchange, refunds, reviews+coupon, CRM dedup/merge, COD settlements, KPIs (estimated), PDF docs |
| 06 MCP, Webhooks & Tracking | PASS | 48a12d6 | 40 API tests total (10 new); signed merchant webhooks + retries/DLQ, MCP JSON-RPC with approvals/rate limits/audit, marketing tracking with consent/PII/dedup |
| 07 Owner Security, Subscriptions & CCP Billing | PASS | see git log | 46 API tests total (6 new); owner MFA/RBAC, security events/incidents, plans/entitlements, payment review + activation codes, expired-subscription gate |
| 07 Security, Owner & Subscriptions | PENDING | — | |
| 02 Storefront & Funnel Studio | PENDING | — | |
| 08 Design & Motion Polish | PENDING | — | |
| 09 Release Gate | PENDING | — | |

## Environment

- Python 3.12.16 (`.venv`), Django 5.2.20, DRF 3.18.3, Celery 5.7.0.
- PostgreSQL 15.20 at 127.0.0.1:5432 (`.local/pgdata`), Redis 7.0.15 at 127.0.0.1:6379 — kept running.
- Node v24.23.0, pnpm 12.23.0.
- Docker execution: `BLOCKED` (no daemon/root in this environment); files authored only.
- Geo dataset: `data/geo/` (69 wilayas, 1,541 communes; wilaya 16 daira gap accepted).

## Decisions

- D-050 stack fixed (Django 5.2 LTS, DRF, React/TS/Vite/Tailwind, PostgreSQL, Redis/Celery, Docker files).
- ZR Express: official API only (`X-Tenant` + `X-Api-Key`); Procolis legacy rejected.
- Yalidine and Ecotrack: adapters and mocks only until official docs/accounts are supplied; real calls `BLOCKED`.
- `lucide-react` is the only icon library; no emoji/icon fonts.
- No `sudo`; PostgreSQL and Redis stay running.

| 02 Storefront & Funnel Studio | PASS | see git log | 54 API tests total (8 new); 5 templates, page builder with draft/version/publish/approval/rollback, HTML/CSS sanitizer, custom domains, React Funnel Studio + public storefront |

| 08 Design System & Motion Polish | PASS | see git log | tokens light/dark, focus rings, reduced-motion, 44px targets, ThemeToggle, token migration; tsc + vite build pass |

| 09 Release Gate & Deployment | PASS | see git log | 54/54 tests, check clean, no pending migrations, tsc+build pass, gunicorn DEBUG=0 smoke (healthz/static/security headers); Docker files ready, docker run BLOCKED |
