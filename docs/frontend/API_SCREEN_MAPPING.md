# Tijara DZ — API ↔ Screen Mapping

Every screen in the redesigned dashboard mapped to the real backend endpoints it calls.

## Global conventions

- **Base URL:** `/api/v1` (proxied by Vite dev server and nginx to Django on `127.0.0.1:8000`).
- **Auth:** `Authorization: Token <token>` (`localStorage.tijara_token`, set by `/auth/login` or `/auth/register`; `GET /auth/me` restores the session on load).
- **Store scope:** all store endpoints are nested under `/api/v1/stores/{storeId}`. The store is chosen on `/app` from `GET /stores`.
- **Permissions:** enforced server-side per role; the UI mirrors them in `frontend/src/lib/permissions.ts` via `can(role, perm)` and hides actions the API would reject.
- **Pagination:** DRF cursor pagination `{next, previous, results}` with `page_size` (default 20, max 100) for `orders`, `products`, `coupons`, `customers`, `audit`, `webhooks/deliveries`; other lists return plain arrays. `usePaged` in `frontend/src/lib/hooks.ts` accepts both shapes.
- **Filters:**
  - Orders: `status`, `payment_status`, `q`, `page_size`
  - Products: `q`, `category`, `page_size`
  - Customers: `q`, `page_size`
  - Returns: `status`
  - Reviews: `status`
  - Audit: `action`, `page_size`
  - Reports / KPIs: `from`, `to` (ISO dates)
- **Errors:** `{error: {code, message, details, request_id}}` for every non-2xx. Pages surface `message` in a toast/inline alert and map field-level `details` to form errors. `401` clears the token and redirects to `/login`; `403` renders a read-only notice.
- **Formatting:** currency, numbers and dates go through `frontend/src/lib/i18n.tsx`; locales are Arabic (default, `dir=rtl`), French and English. Geo labels come from `public/geo/*.json` (69 wilayas, 1541 communes).

## Screen mapping

| Screen | Route | Endpoints (method · path) | Permission | Request schema | Response schema | Status |
|---|---|---|---|---|---|---|
| Login | `/login` | `POST /auth/login` | public | `{email, password}` | `{token, user}` | Implemented |
| Register | `/register` | `POST /auth/register` | public | `{email, password, merchant_name, store_name, full_name}` | `{token, user, merchant, store, membership}`; weak password → `400` with `error.details` | Implemented |
| Stores | `/app` | `GET /stores`, `POST /stores` | authenticated | `POST {name, currency?}` | `Store[]` / `Store` | Implemented |
| Dashboard | `/app/stores/:storeId/dashboard` | `GET /finance/kpis?from&to`, `GET /orders?page_size=5`, `GET /inventory` | `finance.read`, `orders.read`, `inventory.read` | query `from`, `to` | KPIs object, paged orders, stock rows | Implemented |
| Orders | `/app/stores/:storeId/orders` | `GET /orders?status&payment_status&q&page_size`, `GET /orders/{id}`, `POST /orders/{id}/confirm`, `POST /orders/{id}/approve-payment`, `POST /orders/{id}/edit`, `POST /orders/{id}/cancel`, `POST /orders/{id}/shipment`, `GET /shipping/providers` | `orders.read/write/confirm/edit/ship` | action bodies (`{provider}`, edit fields) | paged `Order[]`; `OrderDetail` with items, history, shipment | Implemented |
| Products | `/app/stores/:storeId/products` | `GET/POST /products`, `PATCH/DELETE /products/{id}`, `POST /products/{id}/media`, `GET/POST /categories`, `GET/POST /coupons`, `PATCH /coupons/{id}` | `catalog.read/write` | product fields (`name`, `price`, `category`, `description`, `is_active`, …), category/coupon fields | `Product[]` (paged), `Category[]`, `Coupon[]` | Implemented |
| Inventory | `/app/stores/:storeId/inventory` | `GET/POST /warehouses`, `GET /inventory?warehouse=`, `POST /warehouses/{id}/adjust` | `inventory.read/write` | `POST /warehouses {name, wilaya}`, `adjust {variant, quantity, reason}` | `Warehouse[]`, `StockRow[]` | Implemented |
| Shipping | `/app/stores/:storeId/shipping` | `GET /shipping/providers`, `GET /shipping/integrations/{provider}`, `GET /orders?status=shipment_created`, `GET /orders?status=out_for_delivery` | `shipping.read`, `orders.read` | — | providers with status (`official`/`blocked`), paged orders | Implemented; Yalidine/Ecotrack integrations remain blocked per Decision 3 (mocked providers shown) |
| Returns | `/app/stores/:storeId/returns` | `GET /returns?status=`, `POST /returns`, `POST /returns/{id}/receive`, `/inspect`, `/approve`, `/reject`, `/complete`, `/refunds` | `returns.read/write/inspect/approve` | `{order_id, reason, items?}`, action bodies | `Return[]` | Implemented |
| CRM | `/app/stores/:storeId/crm` | `GET/POST /customers?q&page_size`, `GET /reviews?status=`, `POST /reviews/{id}/moderate` | `customers.read/write`, `reviews.read/moderate` | `{name, phone, wilaya, ...}`, `{decision}` | paged `Customer[]`, `Review[]` | Implemented |
| Finance | `/app/stores/:storeId/finance` | `GET /finance/kpis?from&to`, `GET /reports/{products\|shipping\|store}?from&to`, `GET/POST /cod-settlements`, `POST /cod-settlements/{id}/transfer`, `POST /cod-settlements/{id}/reconcile`, `GET/POST /expenses`, `GET/POST /documents`, `GET /documents/{id}/pdf` | `finance.read/manage`, `reports.read`, `settlements.read/write` | date range, settlement/expense/document fields | KPIs, report rows, arrays; PDF binary | Implemented (PDF Arabic shaping is a known gap, see audits) |
| Integrations | `/app/stores/:storeId/integrations` | `GET/POST /webhooks`, `PATCH/DELETE /webhooks/{id}`, `GET /webhooks/deliveries`, `POST /webhooks/deliveries/{id}/retry`, `GET/PUT /marketing/integrations/{provider}`, `GET/POST /mcp/connections`, `POST /mcp/connections/{id}/revoke`, `GET /mcp/approvals?status=pending`, `POST /mcp/approvals/{id}/approve\|reject` | `webhooks.read/write`, `marketing.read/write`, `mcp.*` | `{url, events, is_active}`, `{provider, config}`, `{name, scopes}` | arrays, paged deliveries | Implemented; outbound provider delivery is stubbed in this environment |
| Settings | `/app/stores/:storeId/settings` | `PATCH /stores/{id}`, `GET/POST /members`, `PATCH/DELETE /members/{id}`, `GET /audit?page_size=25`, `GET /billing/subscription`, `POST /billing/redeem-code` | `store.update`, `staff.invite`, `audit.read`, `subscription.read/manage` | store settings, `{email, role}`, `{code}` | `Store`, `Member[]`, paged audit entries, subscription | Implemented |
| Funnel Studio | `/app/stores/:storeId/studio` | `GET/PATCH /storefront/design`, `GET/POST /storefront/pages`, `PATCH/DELETE /storefront/pages/{id}`, `POST /storefront/pages/{id}/publish`, `/approve-publish`, `/rollback`, `/unpublish`, `GET /storefront/domains`, `POST/DELETE /storefront/domains`, `POST /storefront/domains/{id}/verify` | `funnels.read/write/publish` | design tokens/blocks, page `{title, blocks, template}`, domain `{domain}` | design object, `Page[]`, `Domain[]`; template list includes Arabic title + description | Implemented; 5 approved templates localized in Arabic |
| Public storefront | `/s/:slug`, `/s/:slug/p/:pageSlug` | `GET /storefront/{slug}`, `GET /storefront/{slug}/pages/{pageSlug}`, `POST /storefront/{slug}/carts`, `POST /storefront/{slug}/carts/{token}/items`, `POST /storefront/{slug}/carts/{token}/coupon`, `POST /storefront/{slug}/checkout` | public | cart item `{variant, quantity}`, checkout `{customer, wilaya, commune, address, payment_method}` | storefront payload (inactive → `404`), page payload, cart/order | Implemented |

## Screen → component map

| Screen | File |
|---|---|
| Auth (login/register) | `frontend/src/pages/Auth.tsx` |
| Shell / navigation / theme / locale | `frontend/src/components/Shell.tsx`, `frontend/src/lib/theme.ts`, `frontend/src/lib/i18n.tsx` |
| Stores, Dashboard, Orders, Products, Inventory, Shipping, Returns, CRM, Finance, Integrations, Settings | `frontend/src/pages/*.tsx` |
| Funnel Studio | `frontend/src/pages/Studio.tsx` |
| Public storefront | `frontend/src/pages/Storefront.tsx` |

## Verification notes

- Real API requests exercised through the Vite proxy returned expected 200/201 responses for auth, stores and store dashboards; test accounts used for checks were removed afterward.
- Docker build/run and automated Browser E2E were **not** executed (Docker unavailable; the browser check tool failed internally in this environment), so neither is claimed as passing.
