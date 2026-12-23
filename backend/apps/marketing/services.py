import hashlib
import re

import requests
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import exceptions

from apps.marketing.models import MarketingEvent, TrackingIntegration

PII_KEYS = {
    "email", "phone", "phone_number", "tel", "telephone", "mobile", "full_name", "first_name", "last_name",
    "name", "customer_name", "address", "street", "wilaya", "commune", "zip", "postal_code", "birthdate", "ccp",
}
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"\+?\d[\d\s\-]{7,}\d")
SERVER_PROVIDERS = {"ga4", "meta_capi", "tiktok_events"}
PROVIDER_ENDPOINTS = {
    "ga4": "https://www.google-analytics.com/mp/collect",
    "meta_capi": "https://graph.facebook.com/v19.0/{public_id}/events",
    "tiktok_events": "https://business-api.tiktok.com/open_api/v1.3/event/track/",
}
REQUEST_TIMEOUT_SECONDS = 5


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


@transaction.atomic
def ingest_event(store, event_name, event_id, payload=None, consent=False, source="storefront", occurred_at=None, allow_duplicate=False):
    valid_names = {c for c, _ in MarketingEvent.EVENT_CHOICES}
    if event_name not in valid_names:
        raise exceptions.ValidationError({"event_name": ["Unsupported marketing event."]})
    event_id = str(event_id or "").strip()
    if len(event_id) < 3 or len(event_id) > 120:
        raise exceptions.ValidationError({"event_id": ["A stable event_id between 3 and 120 characters is required."]})
    payload = sanitize_payload(payload or {})
    existing = MarketingEvent.objects.filter(store=store, event_id=event_id).first()
    if existing is not None:
        return existing, False
    if event_name == "Purchase" and not _purchase_is_eligible(store, payload):
        raise _conflict("purchase_not_eligible", "Purchase events are accepted only after COD delivery or approved digital payment.")
    status = "pending" if consent else "skipped"
    event = MarketingEvent.objects.create(
        store=store, event_name=event_name, event_id=event_id, occurred_at=occurred_at or timezone.now(),
        source=str(source or "storefront")[:30], payload=payload, consent=bool(consent), status=status,
        error="" if consent else "consent_not_granted",
    )
    log_extra = {"event_id": event.id, "event_name": event_name, "status": status}
    import logging

    logging.getLogger(__name__).info("marketing event ingested", extra=log_extra)
    if status == "pending":
        _schedule_send(event.id)
    return event, True


def _schedule_send(event_id):
    def _enqueue():
        try:
            from apps.marketing.tasks import send_marketing_event

            send_marketing_event.delay(event_id)
        except Exception:  # pragma: no cover
            pass

    transaction.on_commit(_enqueue)


def _send_to_integration(integration, event):
    url = PROVIDER_ENDPOINTS.get(integration.provider)
    if url is None:
        raise ValueError(f"provider {integration.provider} has no server endpoint")
    if integration.provider == "ga4":
        resp = requests.post(url, params={"measurement_id": integration.public_id, "api_secret": integration.server_secret},
                             json={"client_id": event.event_id, "events": [{"name": event.event_name, "params": event.payload}]},
                             timeout=REQUEST_TIMEOUT_SECONDS)
    else:
        resp = requests.post(url.format(public_id=integration.public_id),
                             headers={"Authorization": f"Bearer {integration.server_secret}"},
                             json={"event_name": event.event_name, "event_id": event.event_id, "event_time": int(event.occurred_at.timestamp()), "custom_data": event.payload},
                             timeout=REQUEST_TIMEOUT_SECONDS)
    if not (200 <= resp.status_code < 300):
        raise RuntimeError(f"provider HTTP {resp.status_code}")


def send_event(event_id):
    event = MarketingEvent.objects.select_related("store").filter(pk=event_id).first()
    if event is None:
        return None
    if not event.consent or event.status in ("sent", "skipped"):
        return event
    integrations = list(TrackingIntegration.objects.filter(store=event.store, is_active=True, provider__in=SERVER_PROVIDERS))
    if not integrations:
        event.status = "skipped"
        event.error = "no_active_server_integration"
        event.save(update_fields=["status", "error", "updated_at"])
        return event
    errors = []
    sent_any = False
    for integration in integrations:
        if not integration.server_secret:
            errors.append(f"{integration.provider}: missing secret")
            continue
        try:
            _send_to_integration(integration, event)
            sent_any = True
        except Exception as exc:
            errors.append(f"{integration.provider}: {exc}")
    event.status = "sent" if sent_any else "failed"
    event.sent_at = timezone.now() if sent_any else None
    event.error = "; ".join(errors)[:1000]
    event.save(update_fields=["status", "sent_at", "error", "updated_at"])
    return event


def record_order_purchase(order):
    """Called when a physical COD order is delivered or a digital payment is approved."""
    store = order.store
    if not TrackingIntegration.objects.filter(store=store, is_active=True).exists():
        return None
    event_id = f"purchase-order-{order.id}"
    payload = {"order_id": order.id, "value": str(order.total), "currency": "DZD"}
    try:
        event, _ = ingest_event(store, "Purchase", event_id, payload, consent=True, source="server")
        return event
    except exceptions.APIException:
        return None


def public_tracking_config(store):
    integrations = TrackingIntegration.objects.filter(store=store, is_active=True)
    return {
        "integrations": [
            {"provider": i.provider, "public_id": i.public_id}
            for i in integrations if i.provider not in ("meta_capi", "tiktok_events", "ga4")
        ],
        "server_side_enabled": any(i.provider in SERVER_PROVIDERS for i in integrations),
    }


def insert_purchase_server_event(order):
    return record_order_purchase(order)
