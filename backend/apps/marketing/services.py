import logging
import re

import requests
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions

from apps.marketing.models import MarketingEvent, TrackingIntegration, VisitorConsent

logger = logging.getLogger(__name__)

PII_KEYS = {
    "email", "phone", "phone_number", "tel", "telephone", "mobile", "full_name", "first_name", "last_name",
    "name", "customer_name", "address", "street", "wilaya", "commune", "zip", "postal_code", "birthdate", "ccp",
}
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"\+?\d[\d\s\-]{7,}\d")
PUBLIC_ID_RE = re.compile(r"^[A-Za-z0-9_-]{2,64}$")
GA4_ID_RE = re.compile(r"^G-[A-Za-z0-9]{4,32}$")
GTM_ID_RE = re.compile(r"^GTM-[A-Za-z0-9]{4,20}$")
VISITOR_ID_RE = re.compile(r"^[A-Za-z0-9_.-]{6,64}$")
EVENT_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{3,120}$")

SERVER_PROVIDERS = {"ga4", "meta_capi", "tiktok_events"}
PROVIDER_CATEGORY = {
    "ga4": "analytics",
    "gtm": "analytics",
    "meta_capi": "marketing",
    "tiktok_events": "marketing",
    "meta_pixel": "marketing",
    "tiktok_pixel": "marketing",
}
PROVIDER_ENDPOINTS = {
    "ga4": "https://www.google-analytics.com/mp/collect",
    "meta_capi": "https://graph.facebook.com/v19.0/{public_id}/events",
    "tiktok_events": "https://business-api.tiktok.com/open_api/v1.3/event/track/",
}
PROVIDER_EVENT_MAP = {
    "ga4": {
        "PageView": "page_view", "ViewContent": "view_item", "AddToCart": "add_to_cart",
        "InitiateCheckout": "begin_checkout", "AddPaymentInfo": "add_payment_info", "Lead": "generate_lead",
        "OrderCreated": "order_created", "OrderConfirmed": "order_confirmed",
        "OrderShipped": "order_shipped", "OrderDelivered": "order_delivered", "Purchase": "purchase",
    },
    "meta_capi": {
        "PageView": "PageView", "ViewContent": "ViewContent", "AddToCart": "AddToCart",
        "InitiateCheckout": "InitiateCheckout", "AddPaymentInfo": "AddPaymentInfo", "Lead": "Lead",
        "OrderCreated": "OrderCreated", "OrderConfirmed": "OrderConfirmed",
        "OrderShipped": "OrderShipped", "OrderDelivered": "OrderDelivered", "Purchase": "Purchase",
    },
    "tiktok_events": {
        "PageView": "PageView", "ViewContent": "ViewContent", "AddToCart": "AddToCart",
        "InitiateCheckout": "InitiateCheckout", "AddPaymentInfo": "AddPaymentInfo", "Lead": "Lead",
        "OrderCreated": "PlaceAnOrder", "OrderConfirmed": "OrderConfirmed",
        "OrderShipped": "OrderShipped", "OrderDelivered": "OrderDelivered", "Purchase": "CompletePayment",
    },
}
PUBLIC_ALLOWED_EVENTS = {
    "PageView", "ViewContent", "AddToCart", "InitiateCheckout", "AddPaymentInfo", "Lead", "OrderCreated",
}
ORDER_EVENT_IDS = {
    "OrderCreated": "order-{order_id}-created",
    "OrderConfirmed": "order-{order_id}-confirmed",
    "OrderShipped": "order-{order_id}-shipped",
    "OrderDelivered": "order-{order_id}-delivered",
    "Purchase": "purchase-order-{order_id}",
}
REQUEST_TIMEOUT_SECONDS = 5
CONSENT_POLICY_VERSION = "1"


def order_event_id(order_id, event_name):
    return ORDER_EVENT_IDS[event_name].format(order_id=order_id)


def _conflict(code, message):
    exc = exceptions.APIException(message)
    exc.status_code = 409
    exc.default_code = code
    return exc


def _scrub(value):
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if str(key).lower() in PII_KEYS:
                continue
            out[key] = _scrub(item)
        return out
    if isinstance(value, list):
        return [_scrub(v) for v in value]
    if isinstance(value, str):
        cleaned = EMAIL_RE.sub("[redacted]", value)
        cleaned = PHONE_RE.sub("[redacted]", cleaned)
        return cleaned[:500]
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    return str(value)[:200]


def sanitize_payload(payload):
    if not isinstance(payload, dict):
        return {}
    return _scrub(payload)


def valid_public_id(provider, public_id):
    value = str(public_id or "").strip()
    if not value:
        return ""
    if provider == "ga4":
        return value if GA4_ID_RE.match(value) else ""
    if provider == "meta_capi":
        return value if PUBLIC_ID_RE.match(value) else ""
    if provider == "gtm":
        return value if GTM_ID_RE.match(value) else ""
    if provider in ("meta_pixel", "tiktok_pixel", "tiktok_events"):
        return value if PUBLIC_ID_RE.match(value) else ""
    return ""


def validate_public_id(provider, public_id):
    value = str(public_id or "").strip()
    if not valid_public_id(provider, value):
        raise exceptions.ValidationError({"public_id": ["Invalid tracking identifier format for this provider."]})
    return value


def valid_visitor_id(visitor_id):
    value = str(visitor_id or "").strip()
    return value if VISITOR_ID_RE.match(value) else ""


def consent_required(store):
    tracking = ((store.settings or {}).get("tracking") or {}) if store is not None else {}
    default = bool(getattr(settings, "TRACKING_CONSENT_REQUIRED", True))
    return bool(tracking.get("consent_required", default))


def get_visitor_consent(store, visitor_id):
    visitor_id = valid_visitor_id(visitor_id)
    if not visitor_id:
        return None
    return VisitorConsent.objects.filter(store=store, visitor_id=visitor_id).first()


def resolve_consent_flags(store, visitor_id=None):
    """Return (analytics, marketing) consent flags for a visitor of this store."""
    record = get_visitor_consent(store, visitor_id)
    if record is not None:
        return bool(record.analytics), bool(record.marketing)
    if consent_required(store):
        return False, False
    return True, True


@transaction.atomic
def upsert_visitor_consent(store, visitor_id, analytics=False, marketing=False, policy_version=CONSENT_POLICY_VERSION, source="banner"):
    visitor_id = valid_visitor_id(visitor_id)
    if not visitor_id:
        raise exceptions.ValidationError({"visitor_id": ["A visitor identifier between 6 and 64 safe characters is required."]})
    record, _ = VisitorConsent.objects.update_or_create(
        store=store, visitor_id=visitor_id,
        defaults={
            "analytics": bool(analytics), "marketing": bool(marketing),
            "policy_version": str(policy_version or CONSENT_POLICY_VERSION)[:20],
            "source": str(source or "banner")[:20], "occurred_at": timezone.now(),
        },
    )
    return record


def _purchase_is_eligible(store, payload):
    from apps.orders.models import Order

    order_id = payload.get("order_id")
    if not order_id:
        return False
    order = Order.objects.filter(store=store, pk=order_id).first()
    if order is None:
        return False
    if order.execution_type == "physical":
        return order.status == "delivered"
    return order.payment_status == "approved"


def _order_created_is_eligible(store, payload):
    from apps.orders.models import Order

    order_id = payload.get("order_id")
    return bool(order_id and Order.objects.filter(store=store, pk=order_id).exists())


@transaction.atomic
def ingest_event(store, event_name, event_id, payload=None, consent=False, source="storefront", occurred_at=None,
                 allow_duplicate=False, analytics_consent=None, marketing_consent=None, visitor_id=None):
    valid_names = {c for c, _ in MarketingEvent.EVENT_CHOICES}
    if event_name not in valid_names:
        raise exceptions.ValidationError({"event_name": ["Unsupported marketing event."]})
    event_id = str(event_id or "").strip()
    if not EVENT_ID_RE.match(event_id):
        raise exceptions.ValidationError({"event_id": ["A stable event_id between 3 and 120 characters is required."]})
    payload = sanitize_payload(payload or {})
    if visitor_id:
        payload["visitor_id"] = valid_visitor_id(visitor_id) or ""
    existing = MarketingEvent.objects.filter(store=store, event_id=event_id).first()
    if existing is not None:
        return existing, False
    if event_name == "Purchase" and not _purchase_is_eligible(store, payload):
        raise _conflict("purchase_not_eligible", "Purchase events are accepted only after COD delivery or approved digital payment.")
    if event_name == "OrderCreated" and not _order_created_is_eligible(store, payload):
        raise exceptions.ValidationError({"payload": ["OrderCreated requires a valid order_id for this store."]})
    if analytics_consent is None or marketing_consent is None:
        flag = bool(consent)
        analytics_consent = flag if analytics_consent is None else bool(analytics_consent)
        marketing_consent = flag if marketing_consent is None else bool(marketing_consent)
    allowed = bool(analytics_consent or marketing_consent)
    event = MarketingEvent.objects.create(
        store=store, event_name=event_name, event_id=event_id, occurred_at=occurred_at or timezone.now(),
        source=str(source or "storefront")[:30], payload=payload, consent=allowed,
        analytics_consent=bool(analytics_consent), marketing_consent=bool(marketing_consent),
        status="pending" if allowed else "skipped",
        error="" if allowed else "consent_not_granted",
    )
    logger.info("marketing event ingested", extra={"event_id": event.id, "event_name": event_name, "status": event.status})
    if allowed:
        _schedule_send(event.id)
    return event, True


def _schedule_send(event_id):
    def _enqueue():
        try:
            from apps.marketing.tasks import send_marketing_event

            send_marketing_event.delay(event_id)
        except Exception:
            logger.exception("marketing event enqueue failed", extra={"event_id": event_id})

    transaction.on_commit(_enqueue)


def _numeric(value):
    try:
        return round(float(value), 2)
    except (TypeError, ValueError):
        return None


def _content_ids(payload):
    raw = payload.get("content_ids")
    if not isinstance(raw, list):
        raw = [raw] if raw else []
    out = []
    for item in raw[:20]:
        text = str(item).strip()[:64]
        if text:
            out.append(text)
    return out


def _custom_data(event):
    payload = event.payload or {}
    data = {}
    value = _numeric(payload.get("value"))
    if value is not None:
        data["value"] = value
    currency = str(payload.get("currency") or event.store.currency or "DZD").upper()[:3]
    data["currency"] = currency
    ids = _content_ids(payload)
    num_items = payload.get("num_items")
    try:
        num_items = int(num_items) if num_items is not None else None
    except (TypeError, ValueError):
        num_items = None
    if ids:
        data["content_ids"] = ids
        data["content_type"] = "product"
    if num_items is not None and num_items > 0:
        data["num_items"] = num_items
    order_ref = payload.get("order_number") or payload.get("order_id")
    if order_ref is not None:
        data["order_id"] = str(order_ref)
    return data


def _event_time(event):
    when = event.occurred_at or event.sent_at or timezone.now()
    return int(when.timestamp())


def _client_id(event):
    visitor_id = valid_visitor_id((event.payload or {}).get("visitor_id"))
    if visitor_id:
        return visitor_id
    return f"server.{event.store_id}"


def _send_to_integration(integration, event):
    url = PROVIDER_ENDPOINTS.get(integration.provider)
    if url is None:
        return
    provider_event = PROVIDER_EVENT_MAP.get(integration.provider, {}).get(event.event_name, event.event_name)
    custom = _custom_data(event)
    event_time = _event_time(event)
    if integration.provider == "ga4":
        params = {"engagement_time_msec": 1, "currency": custom["currency"]}
        if "value" in custom:
            params["value"] = custom["value"]
        if "order_id" in custom:
            params["transaction_id"] = custom["order_id"]
        if custom.get("content_ids"):
            params["items"] = [{"item_id": cid, "quantity": 1} for cid in custom["content_ids"]]
        body = {"client_id": _client_id(event), "events": [{"name": provider_event, "params": params}]}
        resp = requests.post(
            url, params={"measurement_id": integration.public_id, "api_secret": integration.server_secret},
            json=body, timeout=REQUEST_TIMEOUT_SECONDS,
        )
    elif integration.provider == "meta_capi":
        body = {
            "data": [{
                "event_name": provider_event,
                "event_time": event_time,
                "event_id": event.event_id,
                "action_source": "website",
                "custom_data": custom,
            }],
            "access_token": integration.server_secret,
        }
        test_code = str((integration.settings or {}).get("test_event_code") or "").strip()
        if test_code:
            body["test_event_code"] = test_code[:64]
        resp = requests.post(url.format(public_id=integration.public_id), json=body, timeout=REQUEST_TIMEOUT_SECONDS)
    else:
        contents = [
            {"content_id": cid, "content_type": "product", "quantity": 1}
            for cid in custom.get("content_ids", [])
        ]
        properties = {"contents": contents, "currency": custom["currency"]}
        if "value" in custom:
            properties["value"] = custom["value"]
        if "order_id" in custom:
            properties["order_id"] = custom["order_id"]
        body = {
            "event_source": "web",
            "event_source_id": integration.public_id,
            "data": [{
                "event": provider_event,
                "event_time": event_time,
                "event_id": event.event_id,
                "properties": properties,
            }],
        }
        resp = requests.post(
            url, headers={"Access-Token": integration.server_secret}, json=body, timeout=REQUEST_TIMEOUT_SECONDS,
        )
    if resp.status_code >= 400:
        raise RuntimeError(f"provider HTTP {resp.status_code}")


def _integration_allowed(integration, event):
    category = PROVIDER_CATEGORY.get(integration.provider)
    if category == "analytics":
        return bool(event.analytics_consent)
    if category == "marketing":
        return bool(event.marketing_consent)
    return False


def send_event(event_id):
    event = MarketingEvent.objects.select_related("store").filter(pk=event_id).first()
    if event is None:
        return None
    if event.status in ("sent", "skipped"):
        return event
    integrations = list(TrackingIntegration.objects.filter(store=event.store, is_active=True, provider__in=SERVER_PROVIDERS))
    if not integrations:
        event.status = "skipped"
        event.error = "no_active_server_integration"
        event.save(update_fields=["status", "error", "updated_at"])
        return event
    allowed = [i for i in integrations if _integration_allowed(i, event)]
    if not allowed:
        event.status = "skipped"
        event.error = "consent_not_granted_for_providers"
        event.save(update_fields=["status", "error", "updated_at"])
        return event
    errors = []
    sent_any = False
    for integration in allowed:
        if not integration.server_secret:
            errors.append(f"{integration.provider}: missing secret")
            continue
        try:
            _send_to_integration(integration, event)
            sent_any = True
        except Exception as exc:
            errors.append(f"{integration.provider}: {exc}")
    if sent_any:
        event.status = "sent"
        event.sent_at = timezone.now()
    else:
        event.status = "failed"
    event.error = "; ".join(errors)[:1000]
    event.save(update_fields=["status", "sent_at", "error", "updated_at"])
    return event


def _order_payload(order, visitor_id=None):
    try:
        items = list(order.items.select_related("product").all())
    except Exception:
        items = []
    content_ids = [str(item.product_id) for item in items if getattr(item, "product_id", None)]
    num_items = sum(int(getattr(item, "quantity", 0) or 0) for item in items)
    payload = {
        "order_id": order.id,
        "order_number": order.number,
        "value": str(order.total),
        "currency": order.store.currency or "DZD",
        "content_ids": content_ids,
    }
    if num_items:
        payload["num_items"] = num_items
    if visitor_id:
        payload["visitor_id"] = visitor_id
    return payload


def record_order_event(order, event_name, visitor_id=None):
    """Record and enqueue a server-side order lifecycle event for a store."""
    if event_name not in ORDER_EVENT_IDS:
        raise ValueError(f"Unsupported order event: {event_name}")
    store = order.store
    if not TrackingIntegration.objects.filter(store=store, is_active=True, provider__in=SERVER_PROVIDERS).exists():
        return None
    if not visitor_id:
        created = MarketingEvent.objects.filter(store=store, event_id=order_event_id(order.id, "OrderCreated")).first()
        if created is not None:
            visitor_id = (created.payload or {}).get("visitor_id")
    analytics, marketing = resolve_consent_flags(store, visitor_id)
    payload = _order_payload(order, visitor_id)
    try:
        event, _ = ingest_event(
            store, event_name, order_event_id(order.id, event_name), payload,
            analytics_consent=analytics, marketing_consent=marketing, source="server", visitor_id=visitor_id,
        )
        return event
    except exceptions.APIException:
        return None


def record_order_purchase(order):
    """Called when a physical COD order is delivered or a digital payment is approved."""
    return record_order_event(order, "Purchase")


def insert_purchase_server_event(order):
    return record_order_purchase(order)


def resolve_store_tracking(store, overrides=None):
    tracking = ((store.settings or {}).get("tracking") or {}) if store is not None else {}
    resolved = {"meta_pixel": {}, "tiktok_pixel": {}, "ga4": {}, "gtm": {}}
    for key in ("meta_pixel", "tiktok_pixel", "ga4", "gtm"):
        cfg = tracking.get(key) or {}
        if not isinstance(cfg, dict):
            cfg = {"id": cfg}
        public_id = valid_public_id(key, cfg.get("measurement_id") or cfg.get("id") or "")
        if public_id:
            resolved[key] = {"measurement_id": public_id} if key == "ga4" else {"id": public_id}
    if store is not None:
        provider_to_key = {"meta_pixel": "meta_pixel", "tiktok_pixel": "tiktok_pixel", "ga4": "ga4", "gtm": "gtm"}
        for integration in TrackingIntegration.objects.filter(store=store, is_active=True):
            key = provider_to_key.get(integration.provider)
            if key is None:
                continue
            public_id = valid_public_id(key, integration.public_id)
            if not public_id:
                continue
            resolved[key] = {"measurement_id": public_id} if key == "ga4" else {"id": public_id}
    overrides = overrides or {}
    for key in ("meta_pixel", "tiktok_pixel", "ga4", "gtm"):
        cfg = overrides.get(key) or {}
        if not isinstance(cfg, dict):
            cfg = {"id": cfg}
        public_id = valid_public_id(key, cfg.get("measurement_id") or cfg.get("id") or "")
        if public_id:
            resolved[key] = {"measurement_id": public_id} if key == "ga4" else {"id": public_id}
    return resolved


def public_tracking_config(store, overrides=None):
    integrations = list(TrackingIntegration.objects.filter(store=store, is_active=True))
    return {
        **resolve_store_tracking(store, overrides=overrides),
        "integrations": [
            {"provider": i.provider, "public_id": i.public_id}
            for i in integrations if i.provider not in ("meta_capi", "tiktok_events", "ga4")
        ],
        "server_side_enabled": any(i.provider in SERVER_PROVIDERS for i in integrations),
        "consent_required": consent_required(store),
        "consent_policy_version": CONSENT_POLICY_VERSION,
    }
