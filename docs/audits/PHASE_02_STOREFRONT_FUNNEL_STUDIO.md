# Phase 02 — Storefront & Funnel Studio

Status: **PASS** (automated backend tests + frontend typecheck/build on final code)

## Backend (`apps.storefront`)
- **Templates (5)**: `premium_luxury`, `modern_minimal`, `high_conversion`, `modern_store`, `hybrid`; switching a template replaces only design tokens — products, orders, pages and store settings are untouched.
- **Models**: `StoreDesign` (template, tokens, content, shipping overrides, `auto_publish`), `StorePage` (draft state, custom HTML/CSS, linked product/variant/offer, shipping overrides, published/pending versions), `StorePageVersion` (immutable version history), `StoreDomain` (custom domains with DNS TXT verification token; only verified domains resolve).
- **Sanitizer (`sanitizer.py`)**: allow-list HTML parser (strips scripts/styles/iframes/forms, `on*` handlers, `javascript:`/`vbscript:`/unsafe `data:` URLs, enforces `noopener`), CSS cleaner (removes `@import`, `expression(`, `javascript:`, non-https `url(`, `position:fixed`), size limits (HTML 50 KB, CSS 20 KB), block allow-list with per-type prop schemas, max 60 blocks, depth limit.
- **Publishing workflow**: default requires owner approval (manager → `202 pending`, owner → approve/reject); owner or `auto_publish=True` publishes immediately; `funnels_enabled` entitlement enforced at publish; unpublish removes public access without deleting data; rollback restores any version as a new version through the same approval rules.
- **Public rendering**: JSON endpoint for the React renderer and server-side HTML endpoint with strict CSP (`script-src 'none'`, `frame-ancestors 'none'`, `default-src 'none'`); host-based resolution for verified custom domains and `*.STOREFRONT_BASE_DOMAIN` subdomains.

## Frontend (`frontend/`, React + TypeScript + Vite + Tailwind + lucide-react)
- Auth (login/register), merchant dashboard (stores, create store), **Funnel Studio** (design tab with 5 template cards and color tokens; pages tab with block palette, reorder/delete, per-block props, custom HTML/CSS, live draft preview, save draft, publish/approve/unpublish, version history + rollback; domains tab with DNS instructions), public storefront home and published page renderer (`/s/:slug`, `/s/:slug/p/:pageSlug`).
- Verified: `tsc -b` exit 0, `vite build` exit 0 (215 kB JS / 23 kB CSS), login page rendered in headless Chromium at 1280×900. `pnpm install` exits 1 with `ERR_PNPM_IGNORED_BUILDS` for esbuild's postinstall under pnpm 12, yet dependencies install and builds pass.

## Tests
`apps/storefront/tests.py` (8): templates/preserve data, draft+versions+validation, HTML/CSS sanitization, publish approval/unpublish, rollback, RBAC/tenant isolation, funnels entitlement, domains/product link/host resolution. Full backend suite: 55/55 OK at final review (54/54 at phase time); `manage.py check` clean; migrations applied.
