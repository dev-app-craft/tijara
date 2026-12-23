import secrets
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions

from apps.accounts.services import log_audit, normalize_phone
from apps.catalog.models import Coupon
from apps.crm.models import Customer, CustomerMergeLog, Review
from apps.orders.models import Order


def _conflict(code, message):
    exc = exceptions.APIException(message)
    exc.status_code = 409
    exc.default_code = code
    return exc


def upsert_customer(store, name, phone, email=""):
    phone_norm = normalize_phone(phone)
    if not phone_norm:
        return None
    customer, created = Customer.objects.get_or_create(
        store=store, phone=phone_norm, defaults={"name": (name or "").strip()[:150] or phone_norm, "email": email or ""},
    )
    if not created:
        changed = []
        if name and customer.name != name.strip()[:150]:
            customer.name = name.strip()[:150]
            changed.append("name")
        if email and not customer.email:
            customer.email = email
            changed.append("email")
        if changed:
            customer.save(update_fields=changed + ["updated_at"])
    return customer


@transaction.atomic
def merge_customers(store, source_id, target_id, actor=None, request=None):
    if str(source_id) == str(target_id):
        raise exceptions.ValidationError({"target_id": ["Cannot merge a customer into itself."]})
    customers = {c.id: c for c in Customer.objects.select_for_update().filter(store=store, pk__in=[source_id, target_id])}
    source = customers.get(source_id)
    target = customers.get(target_id)
    if source is None or target is None:
        raise exceptions.NotFound()
    moved = Order.objects.filter(store=store, customer=source).update(customer=target)
    Review.objects.filter(store=store, customer=source).update(customer=target)
    tags = list(target.tags or [])
    for tag in source.tags or []:
        if tag not in tags:
            tags.append(tag)
    target.tags = tags
    if not target.email and source.email:
        target.email = source.email
    if source.notes and source.notes not in (target.notes or ""):
        target.notes = ((target.notes or "") + "\n" + source.notes).strip()[:5000]
    target.save(update_fields=["tags", "email", "notes", "updated_at"])
    log = CustomerMergeLog.objects.create(
        store=store, source=source, target=target, merged_by=actor, moved_orders=moved,
        source_snapshot={"id": source.id, "name": source.name, "phone": source.phone, "email": source.email, "tags": source.tags},
    )
    source.delete()
    log_audit(request, store, "customer.merged", target, before=log.source_snapshot, after={"target_id": target.id, "moved_orders": moved})
    return target


@transaction.atomic
def submit_review(store, order_item_id, rating, comment="", customer_id=None, actor=None, request=None):
    from apps.orders.models import OrderItem

    try:
        rating = int(rating)
    except (TypeError, ValueError) as exc:
        raise exceptions.ValidationError({"rating": ["Rating must be an integer between 1 and 5."]}) from exc
    if rating < 1 or rating > 5:
        raise exceptions.ValidationError({"rating": ["Rating must be between 1 and 5."]})
    item = OrderItem.objects.select_related("order", "product", "order__customer").filter(pk=order_item_id, order__store=store).first()
    if item is None:
        raise exceptions.NotFound()
    if item.status != "delivered" or item.order.status != "delivered":
        raise _conflict("review_not_eligible", "Only delivered items can be reviewed.")
    if item.product_id is None:
        raise _conflict("review_not_eligible", "This item cannot be reviewed.")
    if Review.objects.filter(order_item=item).exists():
        raise _conflict("review_exists", "This item has already been reviewed.")
    customer = item.order.customer
    if customer_id:
        customer = Customer.objects.filter(pk=customer_id, store=store).first() or customer
    review = Review.objects.create(
        store=store, order_item=item, product_id=item.product_id, variant_id=item.variant_id,
        customer=customer, rating=rating, comment=str(comment or "")[:3000],
    )
    log_audit(request, store, "review.submitted", review, after={"order_item": item.id, "rating": rating})
    return review


@transaction.atomic
def moderate_review(store, review_id, decision, actor=None, request=None, reward_value="0.00"):
    review = Review.objects.select_for_update().filter(pk=review_id, store=store).first()
    if review is None:
        raise exceptions.NotFound()
    if review.status != "pending":
        raise _conflict("review_already_moderated", "Review has already been moderated.")
    if decision not in ("approved", "rejected"):
        raise exceptions.ValidationError({"decision": ["Must be approved or rejected."]})
    review.status = decision
    review.moderated_by = actor
    review.moderated_at = timezone.now()
    coupon = None
    if decision == "approved" and review.reward_coupon_id is None:
        try:
            value = Decimal(str(reward_value or "0.00"))
        except Exception:
            value = Decimal("0.00")
        if value > 0:
            coupon = Coupon.objects.create(
                store=store, code=f"REV-{review.id}-{secrets.token_hex(3).upper()}",
                kind="fixed", value=value, max_uses=1, per_customer_limit=1,
            )
            review.reward_coupon = coupon
    review.save(update_fields=["status", "moderated_by", "moderated_at", "reward_coupon", "updated_at"])
    log_audit(request, store, "review.moderated", review, after={"status": decision, "reward_coupon": coupon.code if coupon else None})
    return review
