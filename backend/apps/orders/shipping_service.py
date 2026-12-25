import json
import logging
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import exceptions

from apps.accounts.services import log_audit, normalize_phone
from apps.catalog.services import money
from apps.geo.models import GeoCommune, GeoWilaya
from apps.orders.inventory import (
    StockError,
    issue_order_stock,
    release_order_stock,
    reserve_order_stock,
    unissue_order_stock,
)
from apps.orders.models import Order, OrderEditLog, OrderItem, OrderStatusHistory, Shipment, ShipmentEvent
from apps.orders.services import PricingError
from apps.shipping.adapters import AdapterBlocked, AdapterNotSupported, adapter_for, get_adapter
from apps.shipping.models import PROVIDER_CHOICES, ShippingIntegration

logger = logging.getLogger(__name__)

PROVIDER_CODES = {code for code, _ in PROVIDER_CHOICES}
EDITABLE_FIELDS = {
    "customer_name", "phone", "email", "wilaya_code", "commune_code", "address",
    "delivery_method", "customer_note", "quantities",
}


def _conflict(code, message):
    exc = exceptions.APIException(message)
    exc.status_code = 409
    exc.default_code = code
    return exc


def get_integration(store, provider):
    return ShippingIntegration.objects.filter(store=store, provider=provider, is_active=True).first()


def resolve_provider(store, requested=None):
    if requested:
        provider = str(requested).strip()
        if provider not in PROVIDER_CODES:
            raise exceptions.ValidationError({"provider": ["Unknown shipping provider."]})
        return provider
    integration = ShippingIntegration.objects.filter(store=store, is_active=True, is_default=True).first()
    if integration is None:
        raise exceptions.ValidationError({"provider": ["A shipping provider is required."]})
    return integration.provider


def _get_order(store, order_id, lock=False):
    qs = Order.objects.filter(pk=order_id, store=store).select_related("store")
    if lock:
        qs = qs.select_for_update()
    order = qs.first()
    if order is None:
        raise exceptions.NotFound()
    return order


def _history(order, before, after, actor, reason=""):
    if before != after:
        OrderStatusHistory.objects.create(order=order, from_status=before, to_status=after, actor=actor, reason=reason)


def _cancel_active_shipment(order, actor, reason, request=None):
    shipment = Shipment.objects.select_for_update().filter(order=order, is_active=True).first()
    if shipment is None:
        return None
    if shipment.provider == "mock":
        adapter = get_adapter("mock", get_integration(order.store, "mock"))
    else:
        adapter = adapter_for(shipment.provider, get_integration(order.store, shipment.provider))
    result = adapter.cancel_shipment(shipment)
    status_value = result.get("status") if isinstance(result, dict) else getattr(result, "status", None)
    if status_value != "cancelled":
        raise _conflict("shipment_not_cancelled", "Shipping provider did not confirm cancellation.")
    shipment.status = "cancelled"
    shipment.is_active = False
    shipment.cancelled_at = timezone.now()
    shipment.save(update_fields=["status", "is_active", "cancelled_at", "updated_at"])
    log_audit(request, order.store, "shipment.cancelled", shipment, after={"status": "cancelled"}, reason=str(reason)[:500])
    return shipment


@transaction.atomic
def create_shipment(store, order_id, provider, actor=None, request=None):
    order = _get_order(store, order_id, lock=True)
    provider = resolve_provider(store, provider)
    if order.execution_type != "physical":
        raise _conflict("shipping_not_applicable", "Digital orders cannot be shipped.")
    if Shipment.objects.filter(order=order, is_active=True).exists():
        raise _conflict("shipment_exists", "An active shipment already exists for this order.")
    if order.status not in ("confirmed", "preparing"):
        raise _conflict("order_not_ready_for_shipping", "Order must be confirmed or preparing before shipping.")
    if order.stock_status not in ("reserved", "preorder") or order.assembly_status != "assembled":
        raise _conflict("order_not_ready_for_shipping", "Order stock must be reserved and assembled before shipping.")
    integration = get_integration(store, provider)
    adapter = adapter_for(provider, integration)
    items = list(order.items.all())
    order_for_adapter = Order.objects.get(pk=order.pk)
    order_for_adapter._prefetched_objects_cache = {}
    result = adapter.create_shipment(order_for_adapter, request)
    shipment = Shipment.objects.create(
        order=order,
        provider=provider,
        tracking_number=result.tracking_number,
        external_id=result.external_id or "",
        status="created",
        is_active=True,
        request_payload={"provider": provider, "order": order.number, "items": len(items)},
        response_payload=result.raw if isinstance(result.raw, dict) else {},
        created_by=actor,
    )
    issue_order_stock(order, actor=actor, request=request)
    before_status = order.status
    order.status = "shipment_created"
    order.stock_status = "issued"
    order.save(update_fields=["status", "stock_status", "updated_at"])
    order.items.filter(requires_shipping=True).update(status="shipped")
    _history(order, before_status, "shipment_created", actor, f"Shipment {shipment.tracking_number} created via {provider}")
    log_audit(
        request, store, "shipment.created", shipment,
        before={"status": before_status, "shipment": None},
        after={"status": "shipment_created", "provider": provider, "tracking_number": shipment.tracking_number},
    )
    from apps.webhooks.services import emit_event

    emit_event(store, "shipment.created", "shipment", shipment.id, {"order_id": order.id, "tracking_number": shipment.tracking_number, "provider": provider})
    emit_event(store, "order.shipment_created", "order", order.id, {"order_id": order.id, "status": "shipment_created"})
    from apps.marketing.services import record_order_event

    record_order_event(order, "OrderShipped")
    return shipment


@transaction.atomic
def cancel_order(store, order_id, actor=None, reason="", request=None):
    order = _get_order(store, order_id, lock=True)
    if order.status not in ("new", "under_review", "confirmed", "preparing", "shipment_created"):
        raise _conflict("order_not_cancellable", "Order cannot be cancelled at this stage.")
    if order.execution_type == "digital" and order.payment_status == "approved":
        raise _conflict("order_not_cancellable", "Paid digital orders cannot be cancelled.")
    active = Shipment.objects.filter(order=order, is_active=True).first()
    if active is not None:
        _cancel_active_shipment(order, actor, reason, request)
        unissue_order_stock(order, actor=actor, reason=reason, request=request)
    elif order.stock_status in ("reserved", "preorder"):
        release_order_stock(order, actor=actor, reason=reason, request=request)
    before = order.status
    order.status = "cancelled"
    order.stock_status = "none" if order.stock_status != "issued" else order.stock_status
    order.save(update_fields=["status", "stock_status", "updated_at"])
    order.items.exclude(status="cancelled").update(status="cancelled")
    _history(order, before, "cancelled", actor, str(reason or "Order cancelled")[:500])
    log_audit(request, store, "order.cancelled", order, before={"status": before}, after={"status": "cancelled"}, reason=str(reason or "")[:500])
    from apps.webhooks.services import emit_event

    emit_event(store, "order.cancelled", "order", order.id, {"order_id": order.id, "status": "cancelled"})
    return order


def _validate_contact_address(data, order):
    errors = {}
    if "customer_name" in data and len(str(data["customer_name"]).strip()) < 2:
        errors["customer_name"] = ["Customer name is required."]
    if "phone" in data:
        phone = normalize_phone(data["phone"])
        if len(phone) < 9 or len(phone) > 15:
            errors["phone"] = ["A valid phone number is required."]
    if "email" in data and str(data["email"]).strip() and "@" not in str(data["email"]):
        errors["email"] = ["Enter a valid email address."]
    if "delivery_method" in data and data["delivery_method"] not in ("home", "stopdesk"):
        errors["delivery_method"] = ["Must be home or stopdesk."]
    if order.execution_type == "physical":
        wilaya = str(data.get("wilaya_code", order.wilaya_code)).strip()
        commune = str(data.get("commune_code", order.commune_code)).strip()
        if "wilaya_code" in data and not GeoWilaya.objects.filter(pk=wilaya).exists():
            errors["wilaya_code"] = ["Unknown wilaya code."]
        elif ("wilaya_code" in data or "commune_code" in data) and not GeoCommune.objects.filter(pk=commune, wilaya_id=wilaya).exists():
            errors["commune_code"] = ["Commune does not belong to the selected wilaya."]
        address = str(data.get("address", order.address)).strip()
        method = data.get("delivery_method", order.delivery_method)
        if method == "home" and len(address) < 5:
            errors["address"] = ["A delivery address is required for home delivery."]
    if errors:
        raise exceptions.ValidationError(errors)


@transaction.atomic
def edit_order(store, order_id, data, actor=None, reason="", request=None):
    if not isinstance(data, dict):
        raise exceptions.ValidationError({"body": ["Invalid payload."]})
    unknown = set(data.keys()) - EDITABLE_FIELDS
    if unknown:
        raise exceptions.ValidationError({key: ["Unknown field."] for key in sorted(unknown)})
    reason = str(reason or data.get("reason") or "").strip()
    if not reason:
        raise exceptions.ValidationError({"reason": ["An edit reason is required."]})
    order = _get_order(store, order_id, lock=True)
    if order.status in ("delivered", "cancelled", "returned", "return_processing"):
        raise _conflict("order_not_editable", "Order cannot be edited at this stage.")
    _validate_contact_address(data, order)

    items = {i.id: i for i in order.items.all()}
    quantities = data.get("quantities") or {}
    if not isinstance(quantities, dict):
        raise exceptions.ValidationError({"quantities": ["Must be an object mapping order item id to quantity."]})
    for raw_id, raw_qty in quantities.items():
        try:
            item_id = int(raw_id)
            qty = int(raw_qty)
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"quantities": ["Item ids and quantities must be integers."]}) from exc
        if item_id not in items:
            raise exceptions.ValidationError({"quantities": [f"Order item {item_id} does not belong to this order."]})
        if qty < 1 or qty > 1000:
            raise exceptions.ValidationError({"quantities": ["Quantities must be between 1 and 1000."]})

    before = {
        "customer_name": order.customer_name, "phone": order.phone, "email": order.email,
        "wilaya_code": order.wilaya_code, "commune_code": order.commune_code, "address": order.address,
        "delivery_method": order.delivery_method, "customer_note": order.customer_note,
        "subtotal": str(order.subtotal), "total": str(order.total),
        "items": {str(i.id): i.quantity for i in items.values()},
    }

    active_shipment = Shipment.objects.filter(order=order, is_active=True).first()
    was_shipped = active_shipment is not None
    if was_shipped:
        _cancel_active_shipment(order, actor, f"Order edited: {reason}", request)
        unissue_order_stock(order, actor=actor, reason=f"Order edited: {reason}", request=request)
    elif order.stock_status in ("reserved", "preorder"):
        release_order_stock(order, actor=actor, reason=f"Order edited: {reason}", request=request)
    order.refresh_from_db(fields=["stock_status", "assembly_status", "warehouse", "status"])

    for field in ("customer_name", "email", "wilaya_code", "commune_code", "address", "customer_note", "delivery_method"):
        if field in data:
            value = str(data[field] or "").strip()
            if field == "customer_note":
                value = value[:1000]
            setattr(order, field, value)
    if "phone" in data:
        order.phone = normalize_phone(data["phone"])

    recalc_needed = bool(quantities)
    for raw_id, raw_qty in quantities.items():
        item = items[int(raw_id)]
        item.quantity = int(raw_qty)
    if recalc_needed:
        line_totals = {item.id: money(Decimal(item.unit_price) * item.quantity) for item in items.values()}
        subtotal = sum(line_totals.values(), Decimal("0.00"))
        remaining = Decimal(order.discount_total)
        ordered = list(items.values())
        for idx, item in enumerate(ordered):
            if idx == len(ordered) - 1:
                share = min(remaining, line_totals[item.id])
            elif subtotal:
                share = money(line_totals[item.id] * Decimal(order.discount_total) / subtotal)
            else:
                share = Decimal("0.00")
            remaining -= share
            item.discount_share = share
            item.total = money(line_totals[item.id] - share)
            item.save(update_fields=["quantity", "discount_share", "total"])
        order.subtotal = money(subtotal)
        order.total = money(subtotal - Decimal(order.discount_total) + Decimal(order.shipping_total))

    order.save()
    if order.status in ("shipment_created", "out_for_delivery"):
        order.status = "confirmed"
        order.save(update_fields=["status", "updated_at"])

    physical = order.execution_type == "physical" and order.items.filter(requires_shipping=True).exists()
    if physical:
        order = reserve_order_stock(order, actor=actor, request=request)

    after = {
        "customer_name": order.customer_name, "phone": order.phone, "email": order.email,
        "wilaya_code": order.wilaya_code, "commune_code": order.commune_code, "address": order.address,
        "delivery_method": order.delivery_method, "customer_note": order.customer_note,
        "subtotal": str(order.subtotal), "total": str(order.total),
        "items": {str(i.id): i.quantity for i in order.items.all()},
        "shipment_cancelled": was_shipped,
    }
    OrderEditLog.objects.create(order=order, actor=actor, before=before, after=after, reason=reason[:1000])
    log_audit(request, store, "order.edited", order, before=before, after=after, reason=reason[:500])
    from apps.webhooks.services import emit_event

    emit_event(store, "order.updated", "order", order.id, {"order_id": order.id, "status": order.status, "total": str(order.total)})
    return order


STATUS_MAP = {
    "in_transit": {"shipment": "in_transit", "order": None, "item": None},
    "out_for_delivery": {"shipment": "out_for_delivery", "order": "out_for_delivery", "item": None},
    "delivered": {"shipment": "delivered", "order": "delivered", "item": "delivered", "terminal": True},
    "delivery_failed": {"shipment": "delivery_failed", "order": "delivery_failed", "item": None},
    "customer_refused": {"shipment": "customer_refused", "order": "customer_refused", "item": None},
    "returned": {"shipment": "returned", "order": "returned", "item": "returned", "terminal": True},
    "cancelled": {"shipment": "cancelled", "order": None, "item": None, "terminal": True},
}
MAX_CLOCK_SKEW_SECONDS = 300


def _authenticate_webhook(provider, raw_body, headers):
    """Return (payload, integration). Integration is set only when the signature identifies a store."""
    if provider not in PROVIDER_CODES:
        raise exceptions.NotFound()
    if provider == "mock":
        integrations = list(
            ShippingIntegration.objects.filter(provider="mock", is_active=True).exclude(webhook_secret="")
        )
        if not integrations:
            raise AdapterNotSupported("Mock webhook secret is not configured.")
        last_error = None
        for integration in integrations:
            try:
                payload = get_adapter("mock", integration).verify_webhook(raw_body, headers)
                return payload, integration
            except exceptions.APIException as exc:
                last_error = exc
        raise last_error or exceptions.AuthenticationFailed("Invalid webhook signature.")
    adapter = get_adapter(provider)
    return adapter.verify_webhook(raw_body, headers), None


@transaction.atomic
def process_shipping_webhook(provider, raw_body, headers, request=None):
    try:
        payload, integration = _authenticate_webhook(provider, raw_body, headers)
    except exceptions.APIException as exc:
        if getattr(exc, "status_code", 500) in (401, 403):
            try:
                from apps.owner.services import log_security_event
                log_security_event("webhook_abuse", "warning", request=request, metadata={"provider": provider, "reason": getattr(exc, "default_code", "denied")})
            except Exception:  # pragma: no cover
                pass
        raise
    event_id = str(payload["event_id"])[:160]
    tracking = str(payload["tracking_number"])
    status = str(payload["status"]).strip().lower()
    occurred_at = payload["occurred_at"]
    shipments = (
        Shipment.objects.select_for_update()
        .select_related("order", "order__store")
        .filter(provider=provider, tracking_number=tracking)
    )
    if integration is not None:
        shipments = shipments.filter(order__store_id=integration.store_id)
    shipment = shipments.order_by("-id").first()
    if shipment is None:
        raise exceptions.NotFound("Shipment not found.")
    if ShipmentEvent.objects.filter(provider=provider, event_id=event_id).exists():
        return {"status": "duplicate", "applied": False, "event_id": event_id}
    if status not in STATUS_MAP:
        raise exceptions.ValidationError({"status": ["Unsupported shipment status."]})
    order = shipment.order
    stale = shipment.last_event_at is not None and occurred_at < shipment.last_event_at
    try:
        event = ShipmentEvent.objects.create(
            shipment=shipment, provider=provider, event_id=event_id, status=status,
            occurred_at=occurred_at, raw=json.loads(json.dumps({"payload": payload}, default=str)),
        )
    except IntegrityError:
        return {"status": "duplicate", "applied": False, "event_id": event_id}
    if stale:
        return {"status": "stale", "applied": False, "event_id": event.id}
    if not shipment.is_active and shipment.status in ("delivered", "returned", "cancelled"):
        return {"status": "ignored_terminal", "applied": False, "event_id": event.id}
    mapping = STATUS_MAP[status]
    shipment.status = mapping["shipment"]
    if mapping.get("terminal"):
        shipment.is_active = False
    shipment.last_event_at = occurred_at
    shipment.save(update_fields=["status", "is_active", "last_event_at", "updated_at"])
    before_order = order.status
    if mapping["order"]:
        order.status = mapping["order"]
    if status == "delivered":
        order.payment_status = "paid"
    order.save(update_fields=["status", "payment_status", "updated_at"])
    if mapping["item"]:
        order.items.filter(requires_shipping=True).exclude(status="cancelled").update(status=mapping["item"])
    _history(order, before_order, order.status, None, f"Shipment {shipment.tracking_number}: {status}")
    log_audit(
        request, order.store, "shipment.webhook_applied", shipment,
        before={"shipment_status": shipment.status, "order_status": before_order},
        after={"shipment_status": mapping["shipment"], "order_status": order.status, "event_id": event_id},
    )
    from apps.webhooks.services import emit_event

    emit_event(order.store, f"order.{order.status}", "order", order.id, {"order_id": order.id, "status": order.status, "tracking_number": shipment.tracking_number})
    if status == "delivered":
        from apps.marketing.services import record_order_event, record_order_purchase

        record_order_event(order, "OrderDelivered")
        record_order_purchase(order)
    return {"status": "applied", "applied": True, "event_id": event.id, "order_status": order.status}
