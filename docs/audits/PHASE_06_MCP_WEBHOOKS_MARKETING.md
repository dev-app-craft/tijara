# Phase 06 — MCP, Merchant Webhooks & Marketing Tracking

Status: **PASS** (automated tests + `manage.py check` on final code)

## Delivered

- **Outbox & merchant webhooks** (`apps/webhooks`)
  - `OutboxEvent` written inside the order transaction; Celery beat (`webhooks.process_pending_outbox`) dispatches after commit.
  - `MerchantWebhookEndpoint` with event filters (`order.created`, `order.*`, `*`); secret never returned.
  - `WebhookDelivery`: unique per (endpoint, event), signed with `X-Tijara-Event-Id`, `X-Tijara-Event-Type`, `X-Tijara-Timestamp`, `X-Tijara-Signature: sha256=HMAC(secret, "{ts}.{body}")`, 5s timeout, exponential backoff (2^n min, capped 60), dead-letter after 5 attempts, manual retry endpoint.
  - Emitted on checkout (`order.created`), shipment creation, cancel, edit, and every shipping webhook status transition; `order.delivered` triggers Purchase tracking.
- **MCP** (`apps/mcp`)
  - `/api/mcp/` JSON-RPC 2.0: `initialize`, `ping`, `tools/list`, `tools/call`; Bearer `mcp_...` tokens stored as SHA-256 only.
  - Levels: `read_only`, `operate_with_approval`, `restricted_automation`, `advanced_authorized_control`; scope checks per tool; per-connection rate limit via cache (429 / -32003).
  - Tools: `list_orders`, `get_order`, `list_products`, `list_inventory`, `get_kpis` (read); `confirm_order`, `update_stock` (write — always require an approval token).
  - Approval flow from the merchant dashboard: request → approve/reject → raw `mcpap_...` token returned once, stored hashed; tool call must match connection, tool, canonical arguments hash and resource; single-use via row lock + `consumed`; expiry enforced.
  - Every call (allowed or denied) writes `McpAuditLog`; connection revocation invalidates tokens immediately.
- **Marketing tracking** (`apps/marketing`)
  - `TrackingIntegration` for ga4, gtm, meta_pixel, meta_capi, tiktok_pixel, tiktok_events; `server_secret` masked, never in public config.
  - `MarketingEvent` with unique (store, event_id) dedup, consent required (no consent → `skipped`), PII keys removed and email/phone patterns scrubbed.
  - Purchase accepted only after COD `delivered` or approved digital payment; auto-recorded on delivery/approval when tracking exists.
  - Server-side send via Celery task (`marketing.send_event`) with 5s timeout; no active provider → `skipped`; failures recorded with error.
  - Public endpoints: `GET /api/v1/storefront/{slug}/tracking`, `POST /api/v1/storefront/{slug}/tracking/events`.

## Endpoints

- Store: `/webhooks`, `/webhooks/{id}`, `/webhooks/deliveries`, `/webhooks/deliveries/{id}/retry`, `/webhooks/outbox`
- Store: `/mcp/connections`, `/mcp/connections/{id}`, `/{id}/revoke`, `/{id}/audit-logs`, `/mcp/approvals`, `/mcp/approvals/{id}/approve|reject`
- Store: `/marketing/integrations`, `/marketing/integrations/{provider}`, `/marketing/events`
- Public: `/api/mcp/`, `/api/v1/storefront/{slug}/tracking`, `/api/v1/storefront/{slug}/tracking/events`

## Migrations

- `webhooks/0001_initial.py`, `mcp/0001_initial.py`, `marketing/0001_initial.py`

## Tests

`manage.py test apps.accounts apps.catalog apps.orders apps.finance apps.webhooks apps.mcp apps.marketing` → 40 tests OK (10 new).

## Marketing tracking & consent (production pass)

- **Consent**: `VisitorConsent` (unique per store + anonymous `visitor_id`); `POST/GET /api/v1/storefront/{slug}/tracking/consent`. Events are gated per category: GA4/GTM need analytics consent, Meta/TikTok need marketing consent. Client-supplied consent flags are ignored; the server resolves flags from its own record. Stores default to `settings.tracking.consent_required = true` (set false to opt out).
- **Client engine** (`frontend/src/lib/tracking.ts` + `ConsentBanner.tsx`): no tracker script or event loads before consent. GTM, GA4, Meta Pixel and TikTok Pixel load lazily per allowed category with Google Consent Mode v2 defaults; provider scoping uses `fbq('trackSingle', id)`, `gtag(..., {send_to})` and `ttq.instance(id)` so one store's events never hit another store's pixels. Consent choice is persisted per store slug in localStorage.
- **Unified events**: PageView, ViewContent, AddToCart, InitiateCheckout, OrderCreated, OrderConfirmed, OrderShipped, OrderDelivered, Purchase. Mappings: Meta `OrderCreated`/`Purchase`; TikTok `PlaceAnOrder`/`CompletePayment`; GA4 `order_created`/`purchase`. PageView/ViewContent fire on storefront, funnel and landing pages; AddToCart/InitiateCheckout on storefront; OrderCreated on checkout success (browser + server with the same `order-{id}-created` event id for Meta/TikTok dedup; GA4 lifecycle events are server-only to avoid duplicates).
- **Order lifecycle**: server events use deterministic ids (`order-{id}-created|confirmed|shipped|delivered`, `purchase-order-{id}`). Purchase is recorded only on COD delivery or approved digital payment; the browser no longer fires Purchase at COD checkout.
- **Provider payloads**: Meta CAPI `data[0]` with `event_name/event_time/event_id/action_source/custom_data`, `access_token` in body (never URL); TikTok `/event/track/` with `Access-Token` header, `event_source`, `event_source_id`, `data[0]`; GA4 MP with `measurement_id/api_secret`, `client_id` (visitor id or server fallback) and curated params. Only curated non-PII fields are sent (value, currency, order id, product ids, item count); PII keys and email/phone patterns are stripped before storage.
- **Public config**: storefront `store.tracking`, funnel `tracking`/`page_config`, landing page `tracking` include GTM, GA4, Meta/TikTok pixel ids, `consent_required` and `consent_policy_version`. Public IDs are format-validated on save and on read; secrets and server-side providers are never exposed. Checkout responses include `tracking_event_id`.

## Notes / open

- Outbound HTTP transports (merchant webhooks and ad platforms) are mocked in tests; no live calls were made to Meta/TikTok/Google. The browser check ran without external network access, so real SDK delivery was not confirmed against the platforms.
- `publish_page` MCP tool is deferred to Phase 02 when storefront pages exist.
- Static server-rendered landing pages (`/s/{slug}/p/{page}` HTML) keep `script-src 'none'`; client tracking applies to the SPA storefront/funnel/page views.
- TikTok multi-pixel relies on the documented `ttq.instance(id)` API; real multi-store behaviour on the live TikTok SDK is unverified here.
- GTM containers configured externally are the merchant's responsibility; the platform pushes canonical event names with `event_id` into `dataLayer`.
