# Phase 01 Gate — Foundation & Tenant Safety

Status: PASS

## Delivered

- Django 5.2 project under `backend/` with settings, Celery app, JSON structured logging with request IDs, `/healthz`, `/readyz` (DB + cache), DRF cursor pagination, uniform error shape `{error:{code,message,details,request_id}}`, OpenAPI schema at `/api/schema/`.
- Custom email user model, `Merchant`, `Store`, `Membership`, `AuditLog` (`apps/accounts`).
- Token authentication; register creates merchant + store + owner membership atomically; login/logout/me.
- Merchant-wide membership with roles `owner`, `manager`, `order_staff`, `inventory_staff`, `finance`, `viewer`; centralized permission map in `common/access.py` (finance permissions separated from order permissions).
- Store access resolution returns 404 for non-members (no tenant enumeration), 403 for insufficient role; audit log with actor, before/after, reason and IP.
- Last active owner cannot be demoted/deactivated; deactivation revokes user tokens.

## Verification (run on final phase code)

- `DJANGO_SETTINGS_MODULE=config.settings_test ../.venv/bin/python manage.py test apps.accounts --noinput` → **8 tests passed** against PostgreSQL.
- `../.venv/bin/python manage.py check` → no issues.
- Migrations applied to `tijara` database.

## API examples

```bash
curl -X POST http://127.0.0.1:8000/api/v1/auth/register -H 'Content-Type: application/json' \
  -d '{"email":"owner@example.com","password":"StrongPass!234","merchant_name":"Alpha","store_name":"Alpha Store"}'
curl -H "Authorization: Token $TOKEN" http://127.0.0.1:8000/api/v1/stores/1
curl -X PATCH -H "Authorization: Token $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Renamed","reason":"rebrand"}' http://127.0.0.1:8000/api/v1/stores/1
```

## Open / deferred

- Invitations require the invitee to have registered first (no email delivery yet).
- Login throttling and owner-panel security events are scheduled for Phase 07.
- Subscription limits are scheduled for Phase 07.
