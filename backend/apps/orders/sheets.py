import logging
import threading

import requests
from django.db import close_old_connections, transaction

from common.outbound import UnsafeOutboundURL, validate_outbound_url

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 3


def order_row(order):
    return {
        "order_number": order.number,
        "created_at": order.created_at.isoformat(),
        "status": order.status,
        "customer_name": order.customer_name,
        "phone": order.phone,
        "wilaya_code": order.wilaya_code,
        "commune_code": order.commune_code,
        "delivery_method": order.delivery_method,
        "subtotal": str(order.subtotal),
        "shipping_total": str(order.shipping_total),
        "total": str(order.total),
        "currency": order.store.currency if order.store_id else "DZD",
        "funnel_slug": order.funnel.slug if order.funnel_id else "",
        "items": [
            {"product": item.name_snapshot, "quantity": item.quantity, "unit_price": str(item.unit_price)}
            for item in order.items.all()
        ],
    }


def deliver_order_row(order_id, webhook_url, payload, timeout=TIMEOUT_SECONDS):
    from apps.orders.models import Order

    status, error = "sent", ""
    try:
        url = validate_outbound_url(webhook_url, resolve=True)
        response = requests.post(url, json=payload, timeout=timeout, allow_redirects=False)
        if response.status_code >= 300:
            status, error = "failed", f"HTTP {response.status_code}"
    except UnsafeOutboundURL as exc:
        status, error = "failed", f"Blocked URL: {str(exc)[:243]}"
    except Exception as exc:  # noqa: BLE001 - delivery must never raise into the request path
        status, error = "failed", str(exc)[:255]
    Order.objects.filter(pk=order_id).update(sheets_sync_status=status, sheets_sync_error=error)
    return status


def _run_delivery(order_id, webhook_url, payload):
    own_thread = threading.current_thread() is not threading.main_thread()
    if own_thread:
        close_old_connections()
    try:
        deliver_order_row(order_id, webhook_url, payload)
    except Exception:  # pragma: no cover - defensive
        logger.exception("google_sheets delivery failed for order %s", order_id)
    finally:
        if own_thread:
            close_old_connections()


def resolve_webhook_url(order, funnel=None):
    if funnel is None and order.funnel_id:
        funnel = order.funnel
    if funnel is not None and funnel.store_id != order.store_id:
        funnel = None
    if funnel is not None:
        config = (funnel.page_config or {}).get("google_sheets") or {}
        if config.get("enabled") and config.get("webhook_url"):
            return config["webhook_url"]
    config = ((order.store.settings or {}).get("google_sheets") or {}) if order.store_id else {}
    if config.get("enabled") and config.get("webhook_url"):
        return config["webhook_url"]
    return ""


def schedule_order_row(order, funnel=None):
    from apps.orders.models import Order

    webhook_url = resolve_webhook_url(order, funnel=funnel)
    if not webhook_url:
        return False
    payload = order_row(order)
    Order.objects.filter(pk=order.pk).update(sheets_sync_status="pending", sheets_sync_error="")
    transaction.on_commit(lambda: threading.Thread(target=_run_delivery, args=(order.pk, webhook_url, payload), daemon=True).start())
    return True
