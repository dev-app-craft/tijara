import contextvars
import logging
import uuid

_request_id = contextvars.ContextVar("request_id", default=None)


def get_request_id():
    return _request_id.get()


class RequestIDLogFilter(logging.Filter):
    def filter(self, record):
        record.request_id = get_request_id() or "-"
        return True


class RequestIDMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        rid = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        rid = rid[:64]
        token = _request_id.set(rid)
        request.request_id = rid
        try:
            response = self.get_response(request)
        finally:
            _request_id.reset(token)
        response["X-Request-ID"] = rid
        return response


class SubscriptionGateMiddleware:
    """Blocks write operations for merchants whose subscription has expired.

    Reads stay available (GET/HEAD/OPTIONS), and billing routes are never gated
    so the merchant can renew.
    """

    STORE_RE = __import__("re").compile(r"^/api/v1/stores/(\d+)(/|$)")

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return self.get_response(request)
        match = self.STORE_RE.match(request.path_info)
        if not match or not request.headers.get("Authorization", "").startswith("Token "):
            return self.get_response(request)
        key = request.headers.get("Authorization", "").split(" ", 1)[1].strip()
        from rest_framework.authtoken.models import Token

        token = Token.objects.select_related("user").filter(key=key).first()
        if token is None or not token.user.is_active:
            return self.get_response(request)
        from apps.accounts.models import Store
        from apps.owner.services import merchant_is_expired

        store = Store.objects.select_related("merchant").filter(pk=match.group(1), is_active=True).first()
        if store is None or not merchant_is_expired(store.merchant):
            return self.get_response(request)
        from django.http import JsonResponse

        return JsonResponse(
            {"error": {"code": "subscription_expired", "message": "Your subscription has expired. Reading and exporting remain available; renew to add or change data.", "details": {}, "request_id": get_request_id() or "-"}},
            status=402,
        )
