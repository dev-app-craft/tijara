# Frontend → API mapping (Tijara DZ dashboard)

All calls go to `/api/v1` through the Vite/nginx proxy, authenticated with `Authorization: Token <token>` (stored in `localStorage` as `tijara_token`). Every store-scoped endpoint is nested under `/api/v1/stores/{storeId}` and is gated by the role permissions mirrored in `frontend/src/lib/permissions.ts` (`can(role, perm)` hides actions the API would reject).

| Screen | Route | Endpoints used | Permission |
|---|---|---|---|
| Login / Register | `/login`, `/register` | `POST /auth/login`, `POST /auth/register` | public |
| Stores | `/app` | `GET /stores`, `POST /stores` | authenticated |
| Dashboard | `/app/stores/:storeId/dashboard` | `GET /finance/kpis?from&to`, `GET /orders?page_size=5`, `GET /inventory` | `finance.read`, `orders.read`, `inventory.read` |
| Orders | `/orders` | `GET /orders?status&payment_status&q`, `GET /orders/{id}`, `POST /orders/{id}/confirm`, `POST /orders/{id}/approve-payment`, `POST /orders/{id}/edit`, `POST /orders/{id}/cancel`, `POST /orders/{id}/shipment`, `GET /shipping/providers` | `orders.read/write/confirm/edit/ship` |
| Products | `/products` | `GET/POST /products`, `PATCH/DELETE /products/{id}`, `POST /products/{id}/media`, `GET/POST /categories`, `GET/POST /coupons`, `PATCH /coupons/{id}` | `catalog.read/write` |
| Inventory | `/inventory` | `GET/POST /warehouses`, `GET /inventory?warehouse=`, `POST /warehouses/{id}/adjust` | `inventory.read/write` |
| Shipping | `/shipping` | `GET /shipping/providers`, `GET /orders?status=shipment_created`, `GET /orders?status=out_for_delivery` | `shipping.read`, `orders.read` |
| Returns | `/returns` | `GET /returns?status=`, `POST /returns`, `POST /returns/{id}/receive`, `/inspect`, `/approve`, `/reject`, `/complete`, `/refunds` | `returns.read/write/inspect/approve` |
| CRM | `/crm` | `GET/POST /customers?q=` (cursor paginated), `GET /reviews?status=`, `POST /reviews/{id}/moderate` | `customers.read/write`, `reviews.read/moderate` |
| Finance | `/finance` | `GET /finance/kpis`, `GET /reports/{products\|shipping\|store}?from&to`, `GET/POST /cod-settlements` + `/transfer` + `/reconcile`, `GET/POST /expenses`, `GET/POST /documents`, `GET /documents/{id}/pdf` | `finance.read/manage`, `reports.read`, `settlements.read/write` |
| Integrations | `/integrations` | `GET/POST /webhooks`, `PATCH/DELETE /webhooks/{id}`, `GET /webhooks/deliveries`, `POST /webhooks/deliveries/{id}/retry`, `GET/PUT /marketing/integrations/{provider}`, `GET/POST /mcp/connections`, `POST /mcp/connections/{id}/revoke`, `GET /mcp/approvals?status=pending`, `POST /mcp/approvals/{id}/approve\|reject` | `webhooks.read/write`, `marketing.read/write`, `mcp.*` |
| Settings | `/settings` | `PATCH /stores/{id}`, `GET/POST /members`, `PATCH/DELETE /members/{id}`, `GET /audit`, `GET /billing/subscription`, `POST /billing/redeem-code` (base `/api/v1`) | `store.update`, `staff.invite`, `audit.read`, `subscription.read/manage` |
| Funnel Studio | `/studio` | `GET/PUT /storefront/design`, `GET/POST /storefront/pages`, `POST /storefront/pages/{id}/approve-publish`, `GET/POST/DELETE /storefront/domains`, `POST /storefront/domains/{id}/verify` | `funnels.read/write/publish` |
| Public storefront | `/s/:slug`, `/s/:slug/p/:pageSlug` | `GET /storefront/{slug}`, `GET /storefront/{slug}/pages/{pageSlug}` | public |

Conventions:
- List endpoints return either a plain array (`categories`, `warehouses`, `inventory`, `returns`, `reviews`, `cod-settlements`, `expenses`, `documents`, `shipping/providers`, `members`, `webhooks`, `marketing/integrations`, `mcp/connections`) or DRF cursor pagination `{next, previous, results}` (`orders`, `products`, `coupons`, `customers`, `audit`). `usePaged` in `frontend/src/lib/hooks.ts` accepts both.
- Errors use `{error: {code, message, details}}`; pages surface `message` and map field `details` to form errors.
- Formatting (currency, numbers, dates, RTL) goes through `frontend/src/lib/i18n.tsx`; locales are Arabic (default, `dir=rtl`), French and English.
- Geo labels for wilaya/commune selectors come from static `public/geo/*.json` copied from `data/geo/` (69 wilayas, 1541 communes).
