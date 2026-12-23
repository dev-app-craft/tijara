from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework import exceptions

from apps.accounts.services import log_audit
from apps.catalog.models import ProductVariant
from apps.orders.inventory import ensure_pickup_warehouse, _sync_variant_stock
from apps.orders.models import OrderItem, StockLevel, StockMovement
from apps.returns.models import Exchange, RefundRecord, ReturnItem, ReturnRequest

RETURNABLE_ORDER_STATUSES = ("delivered", "customer_refused", "returned", "delivery_failed")


class ReturnError(exceptions.APIException):
    status_code = 409
    default_code = "return_conflict"
    default_detail = "Return cannot be processed in its current state."


def _conflict(code, message):
    exc = exceptions.APIException(message)
    exc.status_code = 409
    exc.default_code = code
    return exc


@transaction.atomic
def create_return(store, order_id, kind, items, reason="", actor=None, request=None):
    from apps.orders.models import Order

    order = Order.objects.select_for_update().filter(pk=order_id, store=store).first()
    if order is None:
        raise exceptions.NotFound()
    if order.status not in RETURNABLE_ORDER_STATUSES:
        raise _conflict("order_not_returnable", "Order is not eligible for a return or refusal.")
    valid_kinds = {c for c, _ in ReturnRequest.KIND_CHOICES}
    if kind not in valid_kinds:
        raise exceptions.ValidationError({"kind": ["Invalid return kind."]})
    if not isinstance(items, list) or not items:
        raise exceptions.ValidationError({"items": ["At least one item is required."]})
    order_items = {i.id: i for i in order.items.all()}
    seen = set()
    parsed = []
    for entry in items:
        if not isinstance(entry, dict) or set(entry.keys()) - {"order_item_id", "quantity"}:
            raise exceptions.ValidationError({"items": ["Each item requires order_item_id and quantity."]})
        try:
            item_id = int(entry.get("order_item_id"))
            qty = int(entry.get("quantity"))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"items": ["order_item_id and quantity must be integers."]}) from exc
        if item_id not in order_items:
            raise exceptions.ValidationError({"items": [f"Order item {item_id} does not belong to this order."]})
        if item_id in seen:
            raise exceptions.ValidationError({"items": ["Duplicate order item in return."]})
        seen.add(item_id)
        item = order_items[item_id]
        already = ReturnItem.objects.filter(
            order_item=item, return_request__status__in=("requested", "received", "inspected", "approved", "completed")
        ).aggregate(total=Sum("quantity"))["total"] or 0
        if qty < 1 or qty > item.quantity - already:
            raise exceptions.ValidationError({"items": [f"Invalid return quantity for {item.name_snapshot}."]})
        parsed.append((item, qty))
    rr = ReturnRequest.objects.create(store=store, order=order, kind=kind, reason=str(reason or "")[:2000], created_by=actor)
    for item, qty in parsed:
        ReturnItem.objects.create(return_request=rr, order_item=item, quantity=qty)
    log_audit(request, store, "return.created", rr, after={"order": order.number, "kind": kind, "items": len(parsed)})
    return rr


@transaction.atomic
def receive_return(store, return_id, actor=None, request=None):
    rr = ReturnRequest.objects.select_for_update().filter(pk=return_id, store=store).first()
    if rr is None:
        raise exceptions.NotFound()
    if rr.status != "requested":
        raise _conflict("invalid_transition", "Only requested returns can be received.")
    rr.status = "received"
    rr.received_at = timezone.now()
    rr.save(update_fields=["status", "received_at", "updated_at"])
    log_audit(request, store, "return.received", rr, after={"status": "received"})
    return rr


@transaction.atomic
def inspect_return(store, return_id, items, note="", actor=None, request=None):
    rr = ReturnRequest.objects.select_for_update().filter(pk=return_id, store=store).first()
    if rr is None:
        raise exceptions.NotFound()
    if rr.status not in ("received", "inspected"):
        raise _conflict("invalid_transition", "Return must be received before inspection.")
    if not isinstance(items, list) or not items:
        raise exceptions.ValidationError({"items": ["Inspection items are required."]})
    existing = {i.id: i for i in rr.items.all()}
    valid_results = {c for c, _ in ReturnItem.INSPECTION_CHOICES}
    for entry in items:
        if not isinstance(entry, dict) or set(entry.keys()) - {"id", "inspection_result", "restock"}:
            raise exceptions.ValidationError({"items": ["Each item requires id, inspection_result and restock."]})
        try:
            item_id = int(entry.get("id"))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"items": ["Invalid item id."]}) from exc
        if item_id not in existing:
            raise exceptions.ValidationError({"items": ["Return item does not belong to this return."]})
        result = entry.get("inspection_result")
        if result not in valid_results:
            raise exceptions.ValidationError({"items": ["Invalid inspection result."]})
        item = existing[item_id]
        item.inspection_result = result
        item.restock = bool(entry.get("restock")) and result == "saleable"
        item.save(update_fields=["inspection_result", "restock"])
    rr.status = "inspected"
    rr.inspection_note = str(note or "")[:2000]
    rr.inspected_at = timezone.now()
    rr.save(update_fields=["status", "inspection_note", "inspected_at", "updated_at"])
    log_audit(request, store, "return.inspected", rr, after={"status": "inspected", "items": len(items)})
    return rr


def _restock_item(store, rr, item, actor, request):
    order_item = item.order_item
    variant = order_item.variant
    if variant is None and order_item.product is not None and order_item.product.kind != "digital":
        variant = order_item.product.variants.filter(is_default=True, is_active=True).first()
    if variant is None:
        return 0
    pickup = ensure_pickup_warehouse(store)
    level, _ = StockLevel.objects.select_for_update().get_or_create(warehouse=pickup, variant=variant)
    level.quantity += item.quantity
    level.save(update_fields=["quantity", "updated_at"])
    StockMovement.objects.create(
        store=store, warehouse=pickup, variant=variant, kind="return", delta=item.quantity,
        reference_type="return", reference_id=str(rr.id), note=f"Return {rr.id} restock", actor=actor,
    )
    _sync_variant_stock(variant.id)
    return item.quantity


@transaction.atomic
def approve_return(store, return_id, reason="", actor=None, request=None):
    rr = ReturnRequest.objects.select_for_update().filter(pk=return_id, store=store).first()
    if rr is None:
        raise exceptions.NotFound()
    if rr.status != "inspected":
        raise _conflict("invalid_transition", "Return must be inspected before approval.")
    restocked = 0
    for item in rr.items.select_for_update():
        if item.inspection_result == "saleable" and item.restock and not item.restocked:
            restocked += _restock_item(store, rr, item, actor, request)
            item.restocked = True
            item.save(update_fields=["restocked"])
    rr.status = "approved"
    rr.decision_reason = str(reason or "")[:2000]
    rr.decided_at = timezone.now()
    rr.save(update_fields=["status", "decision_reason", "decided_at", "updated_at"])
    rr.order.items.filter(pk__in=[i.order_item_id for i in rr.items.all()]).update(status="returned")
    log_audit(request, store, "return.approved", rr, after={"status": "approved", "restocked": restocked})
    return rr


@transaction.atomic
def reject_return(store, return_id, reason, actor=None, request=None):
    reason = str(reason or "").strip()
    if not reason:
        raise exceptions.ValidationError({"reason": ["A rejection reason is required."]})
    rr = ReturnRequest.objects.select_for_update().filter(pk=return_id, store=store).first()
    if rr is None:
        raise exceptions.NotFound()
    if rr.status not in ("requested", "received", "inspected"):
        raise _conflict("invalid_transition", "Return cannot be rejected at this stage.")
    rr.status = "rejected"
    rr.decision_reason = reason[:2000]
    rr.decided_at = timezone.now()
    rr.save(update_fields=["status", "decision_reason", "decided_at", "updated_at"])
    log_audit(request, store, "return.rejected", rr, after={"status": "rejected"}, reason=reason[:500])
    return rr


@transaction.atomic
def complete_return(store, return_id, actor=None, request=None):
    rr = ReturnRequest.objects.select_for_update().filter(pk=return_id, store=store).first()
    if rr is None:
        raise exceptions.NotFound()
    if rr.status != "approved":
        raise _conflict("invalid_transition", "Only approved returns can be completed.")
    rr.status = "completed"
    rr.completed_at = timezone.now()
    rr.save(update_fields=["status", "completed_at", "updated_at"])
    log_audit(request, store, "return.completed", rr, after={"status": "completed"})
    return rr


@transaction.atomic
def record_exchange(store, return_id, replacement_items, price_difference="0.00", shipping_cost="0.00", note="", actor=None, request=None):
    rr = ReturnRequest.objects.select_for_update().filter(pk=return_id, store=store).first()
    if rr is None:
        raise exceptions.NotFound()
    if rr.status not in ("inspected", "approved"):
        raise _conflict("invalid_transition", "Exchange can only be recorded for an inspected return.")
    if Exchange.objects.filter(return_request=rr).exists():
        raise _conflict("exchange_exists", "An exchange already exists for this return.")
    if not isinstance(replacement_items, list):
        raise exceptions.ValidationError({"replacement_items": ["Must be a list."]})
    try:
        pdiff = Decimal(str(price_difference))
        scost = Decimal(str(shipping_cost))
    except Exception as exc:
        raise exceptions.ValidationError({"price_difference": ["Invalid amount."]}) from exc
    ex = Exchange.objects.create(
        return_request=rr, replacement_items=replacement_items, price_difference=pdiff,
        shipping_cost=scost, settlement_note=str(note or "")[:2000],
    )
    log_audit(request, store, "return.exchange_recorded", rr, after={"replacement_items": len(replacement_items), "price_difference": str(pdiff)})
    return ex


@transaction.atomic
def record_refund(store, return_id, amount, method="offline", reference="", note="", actor=None, request=None):
    rr = ReturnRequest.objects.select_for_update().filter(pk=return_id, store=store).first()
    if rr is None:
        raise exceptions.NotFound()
    if rr.status not in ("approved", "completed"):
        raise _conflict("return_not_approved", "Refund can only be recorded for an approved return.")
    try:
        amount = Decimal(str(amount))
    except Exception as exc:
        raise exceptions.ValidationError({"amount": ["Invalid amount."]}) from exc
    if amount <= 0:
        raise exceptions.ValidationError({"amount": ["Amount must be positive."]})
    if method not in {c for c, _ in RefundRecord.METHOD_CHOICES}:
        raise exceptions.ValidationError({"method": ["Invalid refund method."]})
    already = rr.refunds.aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
    if already + amount > rr.order.total:
        raise _conflict("refund_exceeds_order_total", "Total refunds cannot exceed the order total.")
    refund = RefundRecord.objects.create(
        store=store, return_request=rr, amount=amount, method=method,
        reference=str(reference or "")[:120], note=str(note or "")[:2000], recorded_by=actor,
    )
    log_audit(request, store, "return.refund_recorded", rr, after={"refund_id": refund.id, "amount": str(amount), "method": method})
    return refund
