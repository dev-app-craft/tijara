# Requirements Gap Matrix

Status values: `VERIFIED_COMPLETE`, `PARTIAL`, `PRESENT_UNVERIFIED`, `NOT_IMPLEMENTED`, `BLOCKED`.
This matrix is updated after each phase; evidence means a command/test or a file read in this run.

| ID | Requirement | Phase | Baseline status | Target evidence |
|---|---|---|---|---|
| R-01 | Django 5.2 + DRF + PostgreSQL + Redis + Celery foundation | 01 | VERIFIED_COMPLETE | `manage.py check`, migrations, health endpoint; Phase 01 report |
| R-02 | Tenant-scoped users, merchants, stores, memberships | 01 | VERIFIED_COMPLETE | 8 API tests incl. cross-tenant 404 denials |
| R-03 | Server-side RBAC incl. separate finance permissions | 01/05 | VERIFIED_COMPLETE (phase 01); finance workflows phase 05 | Permission map + viewer denial test; finance endpoints in phase 05 |
| R-04 | Audit log with actor/before/after/reason | 01 | VERIFIED_COMPLETE | Audit test on store update |
| R-05 | Five product types, variants, options, media, bundles | 03 | VERIFIED_COMPLETE | Catalog API + upload validation tests |
| R-06 | Decimal pricing, discounts, tier prices, snapshots | 03 | VERIFIED_COMPLETE | Tier/option/discount/coupon pricing test; snapshots created |
| R-07 | Digital private files + manual payment approval + signed limited downloads | 03 | VERIFIED_COMPLETE | Approve/reject/reissue/expiry/limit tests; raw token not stored |
| R-08 | Cart/checkout COD, no mixed digital/physical cart | 03 | VERIFIED_COMPLETE | Checkout + mixed cart + coupon limit tests |
| R-09 | Order lifecycle, item states, edit with before/after | 04 | PASS | `apps/orders/tests.py` confirm/ship/cancel/edit tests; OrderEditLog |
| R-10 | Multi-warehouse stock, atomic reserve/release, no overselling | 04 | PASS | `inventory.py` row locks; confirm/assembly/oversell tests |
| R-11 | ZR official adapter; Yalidine/Ecotrack blocked adapters + mocks | 04 | PASS (adapters) / BLOCKED (live calls) | ZR official contract implemented, Yalidine/Ecotrack raise AdapterBlockedOfficial, mock adapter test-only; no live network call |
| R-12 | One order = one shipment, single pickup warehouse, cancel-before-replace | 04 | PASS | active-shipment uniqueness, cancel-before-replacement edit test |
| R-13 | Shipping webhooks: signature, dedup, replay/out-of-order | 04 | PASS (mock) | signature, duplicate, stale, terminal tests; ZR webhook contract not documented → BLOCKED |
| R-14 | Returns inspection before restock, exchange, offline refund record | 05 | PASS | `apps/finance/tests.py` return, exchange, reject and refund tests |
| R-15 | Reviews after delivery, approval, atomic coupon reward | 05 | PASS | delivered-only eligibility, single review, approval coupon `max_uses=1` |
| R-16 | CRM dedup/merge, COD settlement, costs, expenses, KPIs | 05 | PASS | customer dedup/merge, settlement discrepancy/reconcile, KPI math with estimated flag |
| R-17 | Printable PDF documents (monthly, return, exchange) | 05 | PASS | `%PDF` response check; Latin/numeric layout (Arabic shaping not in PDF yet) |
| R-18 | Merchant webhooks via outbox, signing, retries, DLQ | 06 | PASS | `apps/webhooks/tests.py` signature, filtering, backoff/dead-letter, manual retry |
| R-19 | MCP levels, scopes, approvals, rate limits, audit, revocation | 06 | PASS | `apps/mcp/tests.py` read-only, approval match/single-use, rate limit, revoke, audit |
| R-20 | Ad tracking GA4/GTM/Meta/TikTok config, dedup, consent, PII | 06 | PASS | `apps/marketing/tests.py` masking, public config, consent, PII scrub, dedup, Purchase gating, server send |
| R-21 | Owner panel, MFA, owner RBAC, security events/incidents | 07 | NOT_IMPLEMENTED | Owner/security tests |
| R-22 | Subscriptions, entitlements, CCP manual review + activation codes | 07 | NOT_IMPLEMENTED | Billing tests |
| R-23 | Storefront, 5 templates, Funnel Studio drafts/versions/publish | 02 | NOT_IMPLEMENTED | Storefront/studio tests + UI |
| R-24 | Custom HTML/CSS sanitization and isolation | 02 | NOT_IMPLEMENTED | Sanitizer tests |
| R-25 | Design tokens, RTL/LTR, dark mode, responsive, accessibility | 08 | NOT_IMPLEMENTED | Browser checks |
| R-26 | Motion choreography + reduced-motion + data-driven layers | 08 | NOT_IMPLEMENTED | Browser/motion checks |
| R-27 | Dockerfile + compose ready (execution BLOCKED) | 01–09 | BLOCKED | Static validation only |
| R-28 | Release gate, runbooks, rollback, backup/restore evidence | 09 | NOT_IMPLEMENTED | `docs/release/RELEASE_GATE.md` |
| R-29 | Geo 69/1,541 dataset | setup | VERIFIED_COMPLETE | `data/geo/README.md` |
| R-21 | Owner panel, MFA/TOTP, owner RBAC, security events/incidents, session revocation | 07 | PASS | `apps/owner/tests.py` auth+MFA, RBAC, incident/events, revoke sessions |
| R-22 | Subscriptions, plans/entitlements, CCP manual review, activation codes, expired read-only gate | 07 | PASS | `apps/owner/tests.py` payment cycle/codes, plan limits, expired gate |
| R-23 | Storefront templates, funnel page builder (draft/version/publish/approval/rollback), sanitized HTML/CSS, custom domains | 02 | PASS | apps.storefront tests 8/8; frontend Funnel Studio build passes |
| R-24 | Design tokens (light/dark), focus, reduced-motion, lucide-only icons, touch targets | 08 | PASS | token contrast table; tsc/build; static screenshots |
| R-25 | Release gate: full test/build checks, Dockerfile + compose, env template, production settings | 09 | PASS (Docker BLOCKED) | 54/54 tests, tsc+build, gunicorn smoke; docker build/run blocked (no daemon) |
