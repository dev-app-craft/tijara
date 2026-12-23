# Security Audit

Date: 2026-12-23 (UTC)
Code reviewed: `main` at `783d53d` plus uncommitted `.env.example`, `docker-compose.yml`, Dockerfiles and `frontend/nginx.conf`.
Type: static review and automated checks. Not a penetration test; no dynamic scanner was run.

## Controls verified in the repository

| Area | Evidence |
|---|---|
| Secrets in repository | `git ls-files` shows only `.env.example`; `.env` is ignored; regex scan for private keys / cloud keys / common token prefixes found no matches |
| Passwords | Django password validation; weak/common passwords return 400 `validation_error` and create no user (`apps/accounts/services.py`, `apps/accounts/tests.py`); passwords hashed via `set_password` |
| API tokens | MCP connection tokens (`token_hash`), download tokens (`token_hash`) and owner session tokens (`token_hash`) are stored as SHA-256 hashes (`apps/mcp/models.py:16`, `apps/orders/models.py:180`, `apps/owner/models.py:31`) |
| Production headers | With `DJANGO_DEBUG=0` gunicorn smoke returned `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`; `/api/v1/stores` unauthenticated returned 401 |
| Tenant and RBAC isolation | Cross-tenant 404, viewer denial and separate finance permissions covered in `apps/accounts/tests.py` (9 tests) and `apps/finance/tests.py` (6 tests) |
| Owner console | Owner password + TOTP (`apps/owner/services.py`), session revocation and security events tested in `apps/owner/tests.py` (6 tests) |
| Webhooks | Merchant webhook HMAC signing, retries and DLQ (`apps/webhooks/tests.py` 3 tests); shipping webhook signature/dedup tested in `apps/orders/tests.py` (8 tests) |
| MCP | Scopes, approval single-use, per-connection rate limit, revocation and audit tested in `apps/mcp/tests.py` (4 tests) |
| Upload/download | Upload MIME/size validation and signed limited download tokens tested in `apps/catalog/tests.py` (8 tests) |

## Findings and open hardening items

1. **Medium — no HSTS or HTTPS redirect in Django settings.** `manage.py check --deploy` reports `security.W004` (`SECURE_HSTS_SECONDS` unset) and `security.W008` (`SECURE_SSL_REDIRECT` not True). TLS termination is expected at the reverse proxy/load balancer, which is not part of this repository (nginx serves plain HTTP on port 80 inside Compose). Decision needed before internet exposure: set HSTS and redirect at the edge or in Django.
2. **Medium — no login/register rate limit.** DRF throttling is not configured globally; only MCP connections have a per-connection rate limit (`apps/mcp/services.py:70`). Login failures are recorded as security events but there is no lockout or IP throttle on `/api/v1/auth/login` or `/register`. Add DRF throttling or proxy-level limits before production.
3. **Medium — insecure fallbacks if env is unset.** `DJANGO_SECRET_KEY` falls back to `dev-only-insecure-key-change-me` (`backend/config/settings.py:8`) and `DJANGO_DEBUG` defaults to `1` (`backend/config/settings.py:9`). Compose forces `DJANGO_DEBUG=0`, but the settings module does not fail fast when `DEBUG=0` and the default secret is used. Recommend a startup check rejecting the fallback key in production.
4. **Low — DRF auth tokens stored in plaintext.** `rest_framework.authtoken.Token.key` is stored as plaintext in the database and has no expiry. Tokens for MCP, downloads and owner sessions are hashed, but merchant API tokens are not. Consider hashed tokens or a session TTL.
5. **Low — signing secrets stored as plaintext DB fields.** Merchant webhook secrets (`apps/webhooks/models.py:27`), shipping webhook secrets (`apps/shipping/models.py:20`) and marketing `server_secret` (`apps/marketing/models.py:16`) are plaintext `CharField`s needed for HMAC/signing. Protect at rest via database/volume encryption or a secret manager.
6. **Low — OpenAPI schema warnings.** `check --deploy` emits 143 `drf_spectacular.W002` warnings for APIViews without inferred serializers (predominantly `apps/storefront/views.py` and `apps/webhooks/views.py`); these affect schema generation, not runtime authorization, but should be annotated.

## Conclusion

No critical or high-severity code execution, authentication bypass or cross-tenant leak was found in the static review and passing test suite. Production exposure still depends on decisions for findings 1–3 and on external credentials; the project should not be treated as production-ready until those are resolved and Docker/live provider checks run on a host.
