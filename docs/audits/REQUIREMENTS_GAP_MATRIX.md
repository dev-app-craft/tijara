# Requirements Gap Matrix

Status values: `VERIFIED_COMPLETE`, `PARTIAL`, `PRESENT_UNVERIFIED`, `NOT_IMPLEMENTED`, `BLOCKED`.
One row per requirement: one ID, one status, one evidence block. A status is `VERIFIED_COMPLETE` only when a command, test or file read in the repository reproduces the evidence. Review pass: 2026-12-23.

| ID | Requirement | Phase | Status | Evidence |
|---|---|---|---|---|
| R-01 | Django 5.2 + DRF + PostgreSQL + Redis + Celery foundation | 01 | VERIFIED_COMPLETE | `manage.py check` clean; migrations applied; `/healthz`; `backend/requirements.txt` pins |
| R-02 | Tenant-scoped users, merchants, stores, memberships | 01 | VERIFIED_COMPLETE | `apps/accounts/tests.py` (9 tests) incl. cross-tenant 404 denials |
| R-03 | Server-side RBAC incl. separate finance permissions | 01/05 | VERIFIED_COMPLETE | Permission map in `common/access.py`; viewer denial test; finance endpoints tested in `apps/finance/tests.py` (6/6) |
| R-04 | Audit log with actor/before/after/reason | 01 | VERIFIED_COMPLETE | Audit test on store update in `apps/accounts/tests.py` |
| R-05 | Five product types, variants, options, media, bundles | 03 | VERIFIED_COMPLETE | `apps/catalog/tests.py` (8/8): catalog API + upload validation |
| R-06 | Decimal pricing, discounts, tier prices, snapshots | 03 | VERIFIED_COMPLETE | `apps/catalog/tests.py`: tier/option/discount/coupon pricing; snapshots created |
| R-07 | Digital private files + manual payment approval + signed limited downloads | 03 | VERIFIED_COMPLETE | `apps/catalog/tests.py`: approve/reject/reissue/expiry/limit; raw token not stored |
| R-08 | Cart/checkout COD, no mixed digital/physical cart | 03 | VERIFIED_COMPLETE | `apps/catalog/tests.py`: checkout, mixed-cart rejection, coupon limit |
| R-09 | Order lifecycle, item states, edit with before/after | 04 | VERIFIED_COMPLETE | `apps/orders/tests.py` (8/8): confirm/ship/cancel/edit; `OrderEditLog` |
| R-10 | Multi-warehouse stock, atomic reserve/release, no overselling | 04 | VERIFIED_COMPLETE | `apps/orders/inventory.py` row locks; confirm/assembly/oversell tests |
| R-11 | ZR official adapter; Yalidine/Ecotrack blocked adapters + mocks | 04 | PARTIAL | ZR official contract implemented (`X-Tenant` + `X-Api-Key`); Yalidine/Ecotrack raise blocked error; mock adapter test-only; live provider calls not executed (no official credentials/docs) |
| R-12 | One order = one shipment, single pickup warehouse, cancel-before-replace | 04 | VERIFIED_COMPLETE | `apps/orders/tests.py`: active-shipment uniqueness, cancel-before-replacement edit |
| R-13 | Shipping webhooks: signature, dedup, replay/out-of-order | 04 | PARTIAL | `apps/orders/tests.py`: signature, duplicate, stale and terminal-state tests pass against mock/ZR contract; live ZR webhook contract undocumented |
| R-14 | Returns inspection before restock, exchange, offline refund record | 05 | VERIFIED_COMPLETE | `apps/finance/tests.py` (6/6): return, exchange, reject and refund tests |
| R-15 | Reviews after delivery, approval, atomic coupon reward | 05 | VERIFIED_COMPLETE | `apps/finance/tests.py`: delivered-only eligibility, single review, approval coupon `max_uses=1` |
| R-16 | CRM dedup/merge, COD settlement, costs, expenses, KPIs | 05 | VERIFIED_COMPLETE | `apps/finance/tests.py`: dedup/merge, settlement discrepancy/reconcile, KPI math with estimated flag |
| R-17 | Printable PDF documents (monthly, return, exchange) | 05 | VERIFIED_COMPLETE | `apps/finance/tests.py`: `%PDF` response check; Latin/numeric layout (Arabic shaping not in PDF yet) |
| R-18 | Merchant webhooks via outbox, signing, retries, DLQ | 06 | VERIFIED_COMPLETE | `apps/webhooks/tests.py` (3/3): signature, filtering, backoff/dead-letter, manual retry |
| R-19 | MCP levels, scopes, approvals, rate limits, audit, revocation | 06 | VERIFIED_COMPLETE | `apps/mcp/tests.py` (4/4): read-only, approval match/single-use, rate limit, revoke, audit |
| R-20 | Ad tracking GA4/GTM/Meta/TikTok config, dedup, consent, PII | 06 | VERIFIED_COMPLETE | `apps/marketing/tests.py` (3/3): masking, public config, consent, PII scrub, dedup, Purchase gating, server send |
| R-21 | Owner panel, MFA/TOTP, owner RBAC, security events/incidents, session revocation | 07 | VERIFIED_COMPLETE | `apps/owner/tests.py` (6/6): auth+MFA, RBAC, incidents/events, revoke sessions |
| R-22 | Subscriptions, plans/entitlements, CCP manual review, activation codes, expired read-only gate | 07 | VERIFIED_COMPLETE | `apps/owner/tests.py` (6/6): payment cycle/codes, plan limits, expired gate |
| R-23 | Storefront, 5 templates, Funnel Studio drafts/versions/publish, custom domains | 02 | PARTIAL | `apps/storefront/tests.py` (8/8): templates, drafts/versions, publish approval, rollback, domains, entitlement; frontend `tsc -b` + `pnpm build` pass; interactive Funnel Studio UI not verified in a browser |
| R-24 | Custom HTML/CSS sanitization and isolation | 02 | VERIFIED_COMPLETE | `apps/storefront/sanitizer.py` + `apps/storefront/tests.py` sanitization test (scripts, handlers, unsafe URLs, CSS expressions, size/depth limits) |
| R-25 | Design tokens, RTL/LTR, dark mode, responsive, accessibility | 08 | PARTIAL | `frontend/src/index.css` tokens + contrast table 4.5–13.7:1 in `docs/audits/PHASE_08_DESIGN_SYSTEM_MOTION.md`; `tsc -b`/`pnpm build` pass; static login screenshots phone/desktop; interactive flows and dark screenshot not verified |
| R-26 | Motion choreography + reduced-motion + data-driven layers | 08 | PARTIAL | Motion tokens and `prefers-reduced-motion` collapse in `frontend/src/index.css`; not verified in a browser this pass |
| R-27 | Dockerfile + compose ready (execution BLOCKED) | 01–09 | BLOCKED | `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `frontend/nginx.conf` present; static validation only — Docker daemon not installed, build/run not executed |
| R-28 | Release gate, runbooks, rollback, backup/restore evidence | 09 | PARTIAL | `docs/release/RELEASE_GATE.md` runbook/rollback/backup+restore; 55/55 backend tests, `tsc -b`, `pnpm build`, CI YAML validated; Docker deploy not executed |
| R-29 | Geo 69 wilayas / 1,541 communes dataset | setup | VERIFIED_COMPLETE | `data/geo/README.md`; loader reports 69 wilayas, 1,541 communes; wilaya 16 dairas absent (accepted) |
