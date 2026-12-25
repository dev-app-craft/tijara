import hashlib
import hmac
import json
import time
from datetime import timedelta

import requests
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from common.outbound import UnsafeOutboundURL, validate_outbound_url

from apps.webhooks.models import MerchantWebhookEndpoint, OutboxEvent, WebhookDelivery

MAX_BACKOFF_MINUTES = 60
REQUEST_TIMEOUT_SECONDS = 5


def sign_payload(secret, timestamp, body_bytes):
    message = f"{timestamp}.".encode() + body_bytes
    return "sha256=" + hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def build_headers(secret, event_type, event_id, body_bytes, timestamp=None):
    timestamp = str(int(timestamp if timestamp is not None else time.time()))
    return {
        "Content-Type": "application/json",
        "User-Agent": "TijaraDZ-Webhook/1.0",
        "X-Tijara-Event-Id": str(event_id),
        "X-Tijara-Event-Type": str(event_type),
        "X-Tijara-Timestamp": timestamp,
        "X-Tijara-Signature": sign_payload(secret, timestamp, body_bytes),
    }


def verify_tijara_signature(secret, headers, body_bytes, tolerance_seconds=300):
    signature = headers.get("X-Tijara-Signature") or headers.get("x-tijara-signature") or ""
    timestamp = headers.get("X-Tijara-Timestamp") or headers.get("x-tijara-timestamp") or ""
    if not signature or not timestamp:
        return False
    try:
        if abs(int(time.time()) - int(timestamp)) > tolerance_seconds:
            return False
    except ValueError:
        return False
    expected = sign_payload(secret, timestamp, body_bytes)
    return hmac.compare_digest(expected, signature)


def emit_event(store, event_type, aggregate_type, aggregate_id, payload):
    """Create an outbox row inside the caller's transaction and schedule dispatch after commit."""
    event = OutboxEvent.objects.create(
        store=store, event_type=event_type, aggregate_type=str(aggregate_type),
        aggregate_id=str(aggregate_id), payload=payload or {},
    )

    def _schedule():
        try:
            from apps.webhooks.tasks import process_outbox_event

            process_outbox_event.delay(event.id)
        except Exception:  # pragma: no cover - broker unavailable must not break requests
            pass

    transaction.on_commit(_schedule)
    return event


def endpoint_matches(endpoint, event_type):
    if not endpoint.is_active:
        return False
    events = endpoint.events or []
    if not events or "*" in events:
        return True
    if event_type in events:
        return True
    prefix = event_type.split(".")[0]
    return f"{prefix}.*" in events


@transaction.atomic
def process_outbox_event(event_id):
    event = OutboxEvent.objects.select_for_update().filter(pk=event_id).first()
    if event is None:
        return 0
    if event.processed_at is not None:
        return 0
    endpoints = [ep for ep in MerchantWebhookEndpoint.objects.filter(store=event.store) if endpoint_matches(ep, event.event_type)]
    created = 0
    now = timezone.now()
    for endpoint in endpoints:
        payload = {
            "id": event.id, "event_id": f"evt_{event.id}", "event_type": event.event_type,
            "aggregate_type": event.aggregate_type, "aggregate_id": event.aggregate_id,
            "data": event.payload, "created_at": event.created_at.isoformat(),
        }
        delivery, was_created = WebhookDelivery.objects.select_for_update().get_or_create(
            endpoint=endpoint, event=event,
            defaults={
                "event_uid": payload["event_id"], "event_type": event.event_type,
                "payload": payload, "status": "pending", "next_attempt_at": now,
            },
        )
        if was_created:
            created += 1
    event.processed_at = now
    event.status = "processed"
    event.save(update_fields=["processed_at", "status"])
    return created


def _deliver(delivery_id):
    delivery = WebhookDelivery.objects.select_related("endpoint").filter(pk=delivery_id).first()
    if delivery is None or delivery.status in ("delivered", "dead_letter"):
        return delivery
    body = json.dumps(delivery.payload, sort_keys=True, separators=(",", ":"), default=str).encode()
    headers = build_headers(delivery.endpoint.secret, delivery.event_type, delivery.event_uid, body)
    status_code, error = None, ""
    try:
        url = validate_outbound_url(delivery.endpoint.url, resolve=True)
        response = requests.post(
            url, data=body, headers=headers, timeout=REQUEST_TIMEOUT_SECONDS, allow_redirects=False
        )
        status_code = response.status_code
        if not (200 <= status_code < 300):
            error = f"HTTP {status_code}"
    except UnsafeOutboundURL as exc:
        error = f"Blocked URL: {str(exc)[:480]}"
    except requests.RequestException as exc:
        error = str(exc)[:500]
    with transaction.atomic():
        delivery = WebhookDelivery.objects.select_for_update().filter(pk=delivery_id).first()
        if delivery is None or delivery.status in ("delivered", "dead_letter"):
            return delivery
        delivery.attempts += 1
        delivery.last_status = status_code
        delivery.response_code = status_code
        now = timezone.now()
        if not error:
            delivery.status = "delivered"
            delivery.delivered_at = now
            delivery.last_error = ""
            delivery.next_attempt_at = None
        else:
            delivery.last_error = error
            if delivery.attempts >= delivery.max_attempts:
                delivery.status = "dead_letter"
                delivery.next_attempt_at = None
            else:
                delivery.status = "failed"
                delay = min(2 ** delivery.attempts, MAX_BACKOFF_MINUTES)
                delivery.next_attempt_at = now + timedelta(minutes=delay)
        delivery.save()
    return delivery


def deliver_delivery(delivery_id):
    return _deliver(delivery_id)


def dispatch_due_deliveries(now=None):
    now = now or timezone.now()
    ids = list(
        WebhookDelivery.objects.filter(status__in=("pending", "failed"))
        .filter(Q(next_attempt_at__isnull=True) | Q(next_attempt_at__lte=now))
        .order_by("id").values_list("id", flat=True)[:200]
    )
    for delivery_id in ids:
        _deliver(delivery_id)
    return len(ids)
