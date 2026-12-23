# Phase 04 — Orders, Inventory & Shipping

Status: **PASS** (automated tests + `manage.py check` on final code)

## Scope delivered

- **Inventory** (`backend/apps/orders/inventory.py`)
  - One pickup warehouse per store (`ensure_pickup_warehouse`), additional warehouses.
  - Stock adjustments with row locks (`select_for_update`), never below zero or below reserved.
  - Atomic reservation across warehouses (pickup first) with `StockReservation` and `StockMovement`.
  - Overselling blocked with HTTP 409 `insufficient_stock`; full rollback on shortage.
  - Bundle orders reserve component variants (`quantity × bundle quantity`).
  - `preorder` products may reserve partially without failing; tracked as `stock_status=preorder`.
  - Multi-warehouse orders go to `assembly_status=pending`, `status=preparing`; `assemble_order` transfers reserved stock to pickup.
  - `release_order_stock` (cancel/edit), `issue_order_stock` (shipment created), `unissue_order_stock` (shipment cancelled).
- **Shipping** (`backend/apps/shipping/`, `backend/apps/orders/shipping_service.py`)
  - `ShippingIntegration` per store/provider; credentials masked on read, never returned in plaintext.
  - `ZRExpressAdapter` (`VERIFIED_OFFICIAL`, official contract only: `X-Tenant` + `X-Api-Key`).
  - `YalidineAdapter`, `EcotrackAdapter`: `BLOCKED_NEEDS_OFFICIAL_DOCS`, raise 424 without network calls.
  - `MockAdapter`: `TEST_ONLY_MOCK`, signed webhooks (HMAC-SHA256).
  - One active shipment per order; creating a shipment issues stock and sets order `shipment_created`.
  - Cancel cancels an active shipment (only if provider confirms), returns stock, marks order/items cancelled.
  - Edit requires a reason, validates contact/address, recalculates subtotal/total and discount shares, cancels an active shipment before replacing, re-reserves stock, and records `OrderEditLog` + `AuditLog` before/after.
  - Shipping webhooks: signature verification, replay dedup on `(provider, event_id)`, out-of-order ignore via `last_event_at`, terminal states (`delivered`, `returned`, `cancelled`), order/payment/item updates on `delivered`.
- **Endpoints (store-scoped)**
  - `POST /api/v1/stores/{store_id}/orders/{order_id}/confirm`
  - `POST /api/v1/stores/{store_id}/orders/{order_id}/assemble`
  - `POST /api/v1/stores/{store_id}/orders/{order_id}/shipment`
  - `POST /api/v1/stores/{store_id}/orders/{order_id}/cancel`
  - `POST /api/v1/stores/{store_id}/orders/{order_id}/edit`
  - `GET/POST /api/v1/stores/{store_id}/warehouses`
  - `POST /api/v1/stores/{store_id}/warehouses/{warehouse_id}/adjust`
  - `GET /api/v1/stores/{store_id}/inventory`
  - `GET /api/v1/stores/{store_id}/shipping/providers`
  - `GET/PUT /api/v1/stores/{store_id}/shipping/integrations/{provider}`
  - `POST /api/v1/shipping/webhooks/{provider}` (public, signature-verified)

## Migrations

- `orders/0002_ordereditlog_stockreservation.py`
- `shipping/0001_initial.py`

## Tests

`DJANGO_SETTINGS_MODULE=config.settings_test ../.venv/bin/python manage.py test apps.accounts apps.catalog apps.orders --noinput`
→ 24 tests OK (8 new in `apps.orders.tests`).

## Blocked / open

- Live calls to ZR Express, Yalidine, and Ecotrack: `BLOCKED` (no merchant credentials in this environment; no network calls made).
- ZR Express cancel and webhook endpoints are not defined in the available official contract, so they raise `AdapterNotSupported` (424) until confirmed.
