# Tijara DZ — Progress

Execution order: `00 → 01 → 03 → 04 → 05 → 06 → 07 → 02 → 08 → 09` (Autopilot, commit + push to `origin/main` per passed phase).

## Final phase records

| Phase | Status | Commit | Notes |
|---|---|---|---|
| 00 Repository Audit | PASS | e8084e4 | Baseline audit, gap matrix and gate table created |
| 01 Foundation & Tenancy | PASS | b7a4adc | Django 5.2 + DRF + PostgreSQL + Redis + Celery; tenants, RBAC, audit log; `apps.accounts` API tests pass; migrations applied |
| 03 Catalog & Checkout | PASS | 94027ec | 8 catalog tests; server-side pricing, cart/COD checkout, digital downloads |
| 04 Orders, Inventory & Shipping | PASS | e1c0c18 | Order lifecycle, stock reserve/assemble/issue/release, mock shipping, ZR official adapter, Yalidine/Ecotrack blocked adapters, shipping webhooks |
| 05 Returns, CRM & Finance | PASS | 66c1782 | 6 finance tests; returns inspect/restock, exchange, refunds, reviews+coupon, CRM dedup/merge, COD settlements, KPIs, PDF documents |
| 06 MCP, Webhooks & Tracking | PASS | 48a12d6 | 10 tests (webhooks 3, MCP 4, marketing 3); signed merchant webhooks + retries/DLQ, MCP JSON-RPC with approvals/rate limits/audit, marketing tracking |
| 07 Owner Security, Subscriptions & CCP Billing | PASS | e0f448a | 6 owner tests; owner MFA/RBAC, security events/incidents, plans/entitlements, payment review + activation codes, expired-subscription gate |
| 02 Storefront & Funnel Studio | PASS | 847c21f | 8 storefront tests; 5 templates, page builder draft/publish/rollback, sanitizer, custom domains, React Funnel Studio + public storefront |
| 08 Design System & Motion Polish | PASS | 817fcfb | Tokens light/dark, focus rings, reduced-motion, 44px targets, ThemeToggle; `tsc -b` + `pnpm build` pass; static Chromium screenshots |
| 09 Release Gate & Deployment | PASS | 39082ea | 55/55 backend tests, `manage.py check` clean, no pending migrations, `tsc -b` + `pnpm build` pass; release gate/runbook/rollback in `docs/release/RELEASE_GATE.md`; Docker files authored, Docker execution BLOCKED (not run in this environment) |

## Post-gate fixes

| Date (UTC) | Commit | Change |
|---|---|---|
| 2026-12-23 | 783d53d | Merchant registration with a weak/common password now returns HTTP 400 `validation_error` instead of HTTP 500; regression tests in `apps/accounts/tests.py` |

## Environment

- Python 3.12.16 (`.venv`), Django 5.2.20, DRF 3.18.3, Celery 5.7.0.
- PostgreSQL 15.20 at 127.0.0.1:5432 (`.local/pgdata`), Redis 7.0.15 at 127.0.0.1:6379 — kept running.
- Node v24.23.0, pnpm 12.23.0.
- Docker execution: `BLOCKED` (no Docker daemon in this environment); Dockerfile/compose authored only.
- Geo dataset: `data/geo/` (69 wilayas, 1,541 communes; wilaya 16 daira gap accepted).

## Decisions

- D-050 stack fixed (Django 5.2 LTS, DRF, React/TS/Vite/Tailwind, PostgreSQL, Redis/Celery, Docker files).
- ZR Express: official API only (`X-Tenant` + `X-Api-Key`); Procolis legacy rejected.
- Yalidine and Ecotrack: adapters and mocks only until official docs/accounts are supplied; real calls `BLOCKED`.
- `lucide-react` is the only icon library; no emoji/icon fonts.
- No `sudo`; PostgreSQL and Redis stay running.
