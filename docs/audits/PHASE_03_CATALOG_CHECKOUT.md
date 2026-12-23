# Phase 03 Gate — Catalog & Checkout

Status: PASS

## Delivered

- `apps/geo`: `load_geo` command seeds the verified dataset (69 wilayas, 1,541 communes); checkout validates wilaya/commune membership.
- `apps/catalog`: categories, products (simple/variable/custom/digital/bundle), variants, options with price deltas, image media, private digital assets, bundles (no nested/self bundles), coupons, carts, price snapshots.
- Server-side pricing: variant override, quantity tiers, active percent discount window, required option validation and deltas; client prices are ignored. `PriceSnapshot` records created/updated prices.
- Storefront API: public catalog (active products only), cart lifecycle, mixed digital/physical cart rejected (`mixed_cart`), coupon apply/remove.
- Checkout: atomic cart conversion, COD physical order (`payment_status=cod_pending`), digital order (`pending_verification`), coupon usage locked and counted with per-customer and total limits, no stock reservation at checkout (reservation is Phase 04).
- Digital fulfillment: finance-only payment approval/rejection, raw download token returned once and stored only as SHA-256, 24h expiry, 5-download limit, revocation on reissue/rejection, `DownloadEvent` audit trail, private file streaming; payment/rejection/reissue/upload actions audited.
- Upload validation: image magic bytes + size; digital assets reject dangerous/unknown extensions and validate PDF/archive/image signatures.

## Verification (final phase code)

- `DJANGO_SETTINGS_MODULE=config.settings_test ../.venv/bin/python manage.py test apps.catalog --noinput` → **8 tests passed**.
- `../.venv/bin/python manage.py check` → no issues.
- Migrations applied; `load_geo` → `Loaded 69 wilayas, 1541 communes.`

## API examples

```bash
curl -X POST http://127.0.0.1:8000/api/v1/stores/1/products -H "Authorization: Token $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Hoodie","kind":"simple","price":"1000.00","status":"active"}'
curl -X POST http://127.0.0.1:8000/api/v1/storefront/alpha-store/carts
curl -X POST http://127.0.0.1:8000/api/v1/storefront/alpha-store/carts/$CART/items -H 'Content-Type: application/json' \
  -d '{"product_id":1,"quantity":1}'
curl -X POST http://127.0.0.1:8000/api/v1/storefront/alpha-store/checkout -H 'Content-Type: application/json' \
  -d '{"cart_token":"'$CART'","customer_name":"Ali","phone":"0550123456","wilaya_code":"16","commune_code":"1601","address":"1 Rue Test"}'
curl -X POST http://127.0.0.1:8000/api/v1/stores/1/orders/1/approve-payment -H "Authorization: Token $OWNER_TOKEN"
```

## Open / deferred

- Real payment verification for digital orders is manual by design (no PSP integration in kit).
- Stock is not reserved until confirmation (implemented in Phase 04).
