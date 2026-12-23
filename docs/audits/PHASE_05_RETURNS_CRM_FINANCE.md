# Phase 05 — Returns, CRM & Finance

Status: **PASS** (automated tests + `manage.py check` on final code)

## Delivered

- **Returns** (`apps/returns`)
  - `ReturnRequest` (kinds: refusal, delivery_failed, wrong_address, post_delivery, damaged, mismatch, partial) and `ReturnItem` with quantity validation against the order and other active returns.
  - Lifecycle: `requested → received → inspected → approved → completed`, or `rejected` (reason required).
  - Restock only on approval, only for inspected `saleable` items flagged `restock`; creates `StockMovement(kind=return)` at the pickup warehouse and re-syncs the variant stock.
  - `Exchange` (one per return) and offline `RefundRecord` (cash/ccp/offline) capped at the order total.
- **CRM** (`apps/crm`)
  - `Customer` unique per (store, normalized phone); checkout upserts the customer and links `Order.customer`.
  - `merge_customers` moves orders/reviews, merges tags, snapshots the source in `CustomerMergeLog`, then deletes the duplicate.
  - `Review` one per order item, allowed only for delivered items; approval creates a single-use reward `Coupon` atomically.
- **Finance** (`apps/finance`)
  - `CodSettlement` separates `collected_amount` from `transferred_amount`; expected transfer = collected − shipping fee − commission; transfer mismatch → `discrepancy`, reconcile refuses mismatch.
  - `ProductCost` (historical by `effective_from`, variant-specific fallback to product), `Expense` by category.
  - KPIs: orders, gross sales, delivered revenue, cancelled total, returns, shipping collected, commissions, net revenue, COGS, expenses, **estimated** profit with explicit `profit_note` that it is not confirmed.
  - Reports: products, shipping providers, store summary; filters `from`/`to`.
  - `Document` (monthly_financial / return / exchange) with snapshot and PDF download via reportlab (Latin/numeric; Arabic shaping is not rendered in the PDF).
- **Permissions**: added `reviews.read`; settlements use `settlements.read` / `settlements.write`; finance cannot write orders/returns, order staff cannot access finance KPIs or record refunds.

## Endpoints

- `/api/v1/stores/{store_id}/returns` (list/create), `/returns/{id}`, `/receive`, `/inspect`, `/approve`, `/reject`, `/complete`, `/exchange`, `/refunds`
- `/api/v1/stores/{store_id}/customers` (cursor-paginated list/create), `/customers/{id}`, `/customers/{id}/merge`
- `/api/v1/stores/{store_id}/reviews`, `/reviews/{id}/moderate`
- `/api/v1/stores/{store_id}/finance/kpis`, `/reports/{products|shipping|store}`
- `/api/v1/stores/{store_id}/cod-settlements`, `/{id}/transfer`, `/{id}/reconcile`
- `/api/v1/stores/{store_id}/product-costs`, `/expenses`, `/documents`, `/documents/{id}/pdf`

## Migrations

- `returns/0001_initial.py`, `crm/0001_initial.py`, `finance/0001_initial.py`, `orders/0003_order_customer.py`

## Tests

`DJANGO_SETTINGS_MODULE=config.settings_test ../.venv/bin/python manage.py test apps.accounts apps.catalog apps.orders apps.finance --noinput` → 30 tests OK (6 new).

## Open

- PDF Arabic text shaping is not implemented (Latin/numeric output only).
- Online refunds and real payment-provider calls are out of scope; refunds are records of offline transactions.
