# Phase 07 — Owner Security Panel, Subscriptions & Manual CCP Billing

Status: **PASS** (automated tests + `manage.py check` on final code)

## Delivered

- **Owner panel & MFA** (`apps.owner`)
  - Separate owner surface under `/api/owner/v1/`; owner login requires `is_platform_staff` + active `OwnerMembership` + provisioned TOTP.
  - Two-step login: password → short-lived (10 min) unverified session token `own_...`, then TOTP (RFC 6238, 6 digits, 30s step, ±1 window) → session valid 8h. Tokens stored as SHA-256 only; logout revokes.
  - Owner RBAC roles: `super_admin`, `finance_admin`, `support_admin`, `security_admin`, `analytics_admin`; every action calls `require_owner_perm`.
  - Security events (`login_failed`, `cross_tenant`, `privilege_escalation`, `webhook_abuse`, `mcp_unauthorized`, `admin_action`) recorded from accounts login, `common.access`, shipping webhook verification, MCP auth and owner actions.
  - Security incidents: create/list/detail/update (status, severity, assignee, resolution note → `resolved_at`) and attach events.
- **Subscriptions & entitlements**
  - `Plan` (JSON limits: stores, staff, products, orders_monthly, mcp_enabled, funnels_enabled, analytics_enabled, webhooks_enabled), `Subscription` (one active per merchant), `SubscriptionHistory` audit trail.
  - `enforce_limit` / `enforce_feature` → HTTP 402 with `plan_limit_reached` / `feature_not_in_plan`; wired into product creation, staff invites, monthly orders in checkout, MCP connection creation.
  - Expired subscription: `SubscriptionGateMiddleware` blocks non-read methods under `/api/v1/stores/<id>` with 402 `subscription_expired`; reads, exports, billing routes and public storefront remain available; data is never deleted.
  - Merchants without a subscription keep permissive defaults so existing flows are unaffected.
- **CCP manual payments & activation codes**
  - `PaymentRequest`: plan, duration, reference (unique), amount, receipt upload (PNG/JPEG/GIF/PDF ≤5 MB, SHA-256 stored, private media path), status `pending_verification → approved | rejected`.
  - WhatsApp notify endpoint records `whatsapp_sent_at` only; it never activates.
  - Owner approve: `mode=activate` activates/extents immediately; `mode=code` issues a one-time activation code (`TJ-XXXX-...`, stored as hash + last-4 hint, TTL, merchant-bound); reject requires a reason.
  - `redeem_activation_code`: row lock, single-use (409 `activation_code_used`), merchant-bound (400), expiry/cancel checks, extends subscription by 30 days/month.

## Endpoints

- Owner (`/api/owner/v1/`, header `X-Owner-Token`): `auth/login`, `auth/mfa`, `auth/logout`, `me`, `plans`, `plans/{id}`, `merchants`, `merchants/{id}`, `merchants/{id}/revoke-sessions`, `subscriptions`, `subscriptions/{id}`, `payment-requests`, `payment-requests/{id}/approve|reject`, `activation-codes`, `activation-codes/{id}/cancel`, `security/events`, `security/incidents`, `security/incidents/{id}`, `security/incidents/{id}/attach-events`, `analytics/merchants`.
- Merchant billing (`/api/v1/billing/`, DRF Token): `subscription`, `payment-requests`, `payment-requests/{id}`, `payment-requests/{id}/whatsapp`, `redeem-code`.

## Tests

`apps/owner/tests.py` (6): owner auth + MFA + logout, owner RBAC, payment review + code flow, plan limits/features, expired subscription gate, security events/incidents/revocation. Full backend suite: 46/46 OK; `manage.py check` clean; no pending migrations.
