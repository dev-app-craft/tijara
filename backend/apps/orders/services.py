import hashlib
import os
import secrets
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions

from apps.accounts.services import log_audit, normalize_phone
from apps.catalog.models import Cart, Coupon, CouponRedemption
from apps.catalog.services import PricingError, money, recalculate_cart
from apps.geo.models import GeoCommune, GeoWilaya
from apps.orders.models import DownloadEvent, DownloadToken, Order, OrderItem, OrderStatusHistory


def _order_number(store):
    import uuid
    return f"TDZ-{store.id}-{uuid.uuid4().hex[:8].upper()}"


@transaction.atomic
def checkout(store, cart_token, data, request=None):
    cart = Cart.objects.select_for_update().filter(store=store, token=cart_token).first()
    if cart is None:
        raise exceptions.NotFound("Cart not found.")
    if cart.status != "active":
        raise PricingError("Cart has already been converted to an order.")
    from apps.owner.services import enforce_limit
    month_start = timezone.now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    enforce_limit(store.merchant, "orders_monthly", Order.objects.filter(store__merchant=store.merchant, created_at__gte=month_start).count())
    items = list(cart.items.select_related("product", "variant"))
    if not items:
        raise PricingError("Cart is empty.")
    execution_type = "digital" if any(i.product.kind == "digital" for i in items) else "physical"
    if any(i.product.kind == "digital" for i in items) and any(i.product.kind != "digital" for i in items):
        raise PricingError("Mixed digital and physical products are not allowed.")
    if any(i.product.status != "active" for i in items):
        raise PricingError("A product in the cart is no longer available.")

    customer_name = str(data.get("customer_name", "")).strip()
    phone = normalize_phone(data.get("phone", ""))
    email = str(data.get("email", "")).strip().lower()
    wilaya_code = str(data.get("wilaya_code", "")).strip()
    commune_code = str(data.get("commune_code", "")).strip()
    address = str(data.get("address", "")).strip()
    delivery_method = str(data.get("delivery_method", "home")).strip() or "home"
    customer_note = str(data.get("customer_note", "")).strip()[:1000]
    errors = {}
    if len(customer_name) < 2:
        errors["customer_name"] = ["Customer name is required."]
    if len(phone) < 9 or len(phone) > 15:
        errors["phone"] = ["A valid phone number is required."]
    if delivery_method not in ("home", "stopdesk"):
        errors["delivery_method"] = ["Must be home or stopdesk."]
    if execution_type == "digital":
        if "@" not in email:
            errors["email"] = ["A valid email is required for digital orders."]
    else:
        if not GeoWilaya.objects.filter(pk=wilaya_code).exists():
            errors["wilaya_code"] = ["Unknown wilaya code."]
        elif not GeoCommune.objects.filter(pk=commune_code, wilaya_id=wilaya_code).exists():
            errors["commune_code"] = ["Commune does not belong to the selected wilaya."]
        if delivery_method == "home" and len(address) < 5:
            errors["address"] = ["A delivery address is required for home delivery."]
    if errors:
        raise exceptions.ValidationError(errors)

    coupon = None
    if cart.coupon_id:
        coupon = Coupon.objects.select_for_update().get(pk=cart.coupon_id)
        now = timezone.now()
        if not coupon.is_valid_now(now):
            raise PricingError("Coupon is invalid or has reached its usage limit.")
        if cart.subtotal < coupon.min_purchase:
            raise PricingError("Cart subtotal is below the coupon minimum.")
        customer_key = phone
        used_by_customer = CouponRedemption.objects.filter(coupon=coupon, customer_key=customer_key).count()
        if used_by_customer >= coupon.per_customer_limit:
            raise PricingError("Coupon usage limit reached for this customer.")
        cart.coupon = coupon
    recalculate_cart(cart)

    from apps.crm.services import upsert_customer

    customer = upsert_customer(store, data.get("customer_name", ""), data.get("phone", ""), data.get("email", ""))
    funnel = None
    shipping_total = Decimal("0.00")
    funnel_slug = str(data.get("funnel_slug") or "").strip()
    if funnel_slug:
        from apps.funnels.models import Funnel
        from apps.funnels.pricing import apply_funnel_offer, funnel_shipping_total

        funnel = Funnel.objects.filter(store=store, slug=funnel_slug, status="published").first()
        if funnel is None:
            raise exceptions.ValidationError({"funnel_slug": ["Unknown or unpublished funnel."]})
        offer = apply_funnel_offer(funnel, cart, data.get("offer_index"))
        if offer is not None:
            recalculate_cart(cart)
            items = list(cart.items.select_related("product", "variant"))
        if execution_type == "physical":
            shipping_total = funnel_shipping_total(
                funnel,
                Decimal(cart.subtotal),
                delivery_method,
                free_shipping=bool(offer and offer.get("free_shipping")),
            )
    order = Order.objects.create(
        store=store,
        funnel=funnel,
        number=_order_number(store),
        status="new",
        payment_status="pending_verification" if execution_type == "digital" else "cod_pending",
        execution_type=execution_type,
        fulfillment_type=execution_type,
        customer=customer,
        customer_name=customer_name,
        phone=phone,
        email=email,
        wilaya_code=wilaya_code,
        commune_code=commune_code,
        address=address,
        delivery_method=delivery_method,
        customer_note=customer_note,
        subtotal=cart.subtotal,
        discount_total=cart.discount_total,
        shipping_total=shipping_total,
        total=money(Decimal(cart.total) + shipping_total),
        coupon=coupon,
        placed_at=timezone.now(),
    )
    remaining_discount = Decimal(cart.discount_total)
    for idx, item in enumerate(items):
        if idx == len(items) - 1:
            share = remaining_discount
        elif cart.subtotal:
            share = money(Decimal(item.line_total) * Decimal(cart.discount_total) / Decimal(cart.subtotal))
        else:
            share = Decimal("0.00")
        remaining_discount -= share
        OrderItem.objects.create(
            order=order,
            product=item.product,
            variant=item.variant,
            name_snapshot=item.name_snapshot,
            sku_snapshot=item.variant.sku if item.variant else "",
            kind=item.product.kind,
            quantity=item.quantity,
            unit_price=item.unit_price,
            discount_share=share,
            total=money(Decimal(item.line_total) - share),
            options=item.options,
            status="pending",
            requires_shipping=item.product.kind != "digital",
        )
    OrderStatusHistory.objects.create(order=order, from_status="", to_status="new", reason="Checkout created order")
    if coupon is not None:
        CouponRedemption.objects.create(coupon=coupon, order=order, customer_key=phone)
        coupon.used_count += 1
        coupon.save(update_fields=["used_count", "updated_at"])
    cart.status = "converted"
    cart.save(update_fields=["status", "updated_at"])
    log_audit(request, store, "order.created", order, after={"number": order.number, "total": str(order.total), "execution_type": execution_type})
    from apps.webhooks.services import emit_event

    emit_event(store, "order.created", "order", order.id, {"order_id": order.id, "number": order.number, "status": order.status, "total": str(order.total), "execution_type": execution_type})
    from apps.orders.sheets import schedule_order_row

    schedule_order_row(order)
    try:
        from apps.marketing.services import record_order_event

        visitor_id = data.get("visitor_id") or (request.headers.get("X-Visitor-Id") if request is not None else "") or ""
        record_order_event(order, "OrderCreated", visitor_id=visitor_id or None)
    except Exception:
        import logging

        logging.getLogger(__name__).exception("marketing OrderCreated hook failed", extra={"order_id": order.id})
    return order


@transaction.atomic
def create_manual_order(store, data, actor=None, request=None):
    from apps.catalog.models import Product
    from apps.crm.services import upsert_customer
    from apps.owner.services import enforce_limit

    month_start = timezone.now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    enforce_limit(store.merchant, "orders_monthly", Order.objects.filter(store__merchant=store.merchant, created_at__gte=month_start).count())

    customer_name = str(data.get("customer_name", "")).strip()
    phone = normalize_phone(data.get("phone", ""))
    email = str(data.get("email", "")).strip().lower()
    wilaya_code = str(data.get("wilaya_code", "")).strip()
    commune_code = str(data.get("commune_code", "")).strip()
    address = str(data.get("address", "")).strip()
    delivery_method = str(data.get("delivery_method", "home")).strip() or "home"
    customer_note = str(data.get("customer_note", "")).strip()[:1000]
    errors = {}
    if len(customer_name) < 2:
        errors["customer_name"] = ["Customer name is required."]
    if len(phone) < 9 or len(phone) > 15:
        errors["phone"] = ["A valid phone number is required."]
    if delivery_method not in ("home", "stopdesk"):
        errors["delivery_method"] = ["Must be home or stopdesk."]
    if not GeoWilaya.objects.filter(pk=wilaya_code).exists():
        errors["wilaya_code"] = ["Unknown wilaya code."]
    elif commune_code and not GeoCommune.objects.filter(pk=commune_code, wilaya_id=wilaya_code).exists():
        errors["commune_code"] = ["Commune does not belong to the selected wilaya."]
    if delivery_method == "home" and len(address) < 5:
        errors["address"] = ["A delivery address is required for home delivery."]

    raw_items = data.get("items")
    if not isinstance(raw_items, list) or not raw_items or len(raw_items) > 50:
        errors["items"] = ["At least one order item is required."]
        raw_items = []
    parsed_items = []
    for index, raw in enumerate(raw_items):
        if not isinstance(raw, dict):
            errors[f"items.{index}"] = ["Invalid item."]
            continue
        try:
            quantity = int(raw.get("quantity", 0))
        except (TypeError, ValueError):
            quantity = 0
        if quantity < 1 or quantity > 1000:
            errors[f"items.{index}.quantity"] = ["Quantity must be between 1 and 1000."]
            continue
        product = None
        product_id = raw.get("product_id")
        if product_id not in (None, ""):
            try:
                product = Product.objects.filter(pk=int(product_id), store=store).first()
            except (TypeError, ValueError):
                product = None
            if product is None:
                errors[f"items.{index}.product_id"] = ["Unknown product."]
                continue
        name = str(raw.get("name", "")).strip() or (product.name if product else "")
        if not name:
            errors[f"items.{index}.name"] = ["Item name is required."]
            continue
        raw_price = raw.get("unit_price")
        if raw_price in (None, ""):
            raw_price = product.price if product else None
        try:
            unit_price = money(Decimal(str(raw_price)))
        except Exception:
            errors[f"items.{index}.unit_price"] = ["Unit price must be a number."]
            continue
        if unit_price < 0:
            errors[f"items.{index}.unit_price"] = ["Unit price cannot be negative."]
            continue
        variant = product.variants.order_by("id").first() if product else None
        parsed_items.append({
            "product": product, "name": name[:250], "sku": variant.sku if variant else "",
            "kind": product.kind if product else "simple", "quantity": quantity, "unit_price": unit_price,
        })
    try:
        shipping_total = money(Decimal(str(data.get("shipping_total", 0) or 0)))
        discount_total = money(Decimal(str(data.get("discount_total", 0) or 0)))
    except Exception:
        errors["shipping_total"] = ["Amounts must be numbers."]
        shipping_total = discount_total = Decimal("0.00")
    if shipping_total < 0 or discount_total < 0:
        errors["shipping_total"] = ["Amounts cannot be negative."]
    if errors:
        raise exceptions.ValidationError(errors)

    subtotal = sum((it["unit_price"] * it["quantity"] for it in parsed_items), Decimal("0.00"))
    total = max(subtotal + shipping_total - discount_total, Decimal("0.00"))
    customer = upsert_customer(store, data.get("customer_name", ""), data.get("phone", ""), data.get("email", ""))
    order = Order.objects.create(
        store=store,
        number=_order_number(store),
        status="new",
        payment_status="cod_pending",
        execution_type="physical",
        fulfillment_type="physical",
        customer=customer,
        customer_name=customer_name,
        phone=phone,
        email=email,
        wilaya_code=wilaya_code,
        commune_code=commune_code,
        address=address,
        delivery_method=delivery_method,
        customer_note=customer_note,
        subtotal=money(subtotal),
        discount_total=discount_total,
        shipping_total=shipping_total,
        total=money(total),
        placed_at=timezone.now(),
    )
    for it in parsed_items:
        OrderItem.objects.create(
            order=order,
            product=it["product"],
            name_snapshot=it["name"],
            sku_snapshot=it["sku"],
            kind=it["kind"],
            quantity=it["quantity"],
            unit_price=it["unit_price"],
            discount_share=Decimal("0.00"),
            total=money(it["unit_price"] * it["quantity"]),
            status="pending",
            requires_shipping=it["kind"] != "digital",
        )
    OrderStatusHistory.objects.create(order=order, from_status="", to_status="new", actor=actor, reason="Manual order created")
    log_audit(request, store, "order.created", order, after={"number": order.number, "total": str(order.total), "manual": True})
    from apps.webhooks.services import emit_event

    emit_event(store, "order.created", "order", order.id, {"order_id": order.id, "number": order.number, "status": order.status, "total": str(order.total), "execution_type": "physical"})
    from apps.orders.sheets import schedule_order_row

    schedule_order_row(order)
    return order


def create_download_token(order, actor=None):
    item = order.items.filter(kind="digital").first()
    if item is None:
        raise exceptions.ValidationError({"order": ["Digital order has no digital item."]})
    raw = secrets.token_urlsafe(32)
    token = DownloadToken.objects.create(
        order=order,
        order_item=item,
        token_hash=hashlib.sha256(raw.encode()).hexdigest(),
        token_prefix=raw[:8],
        expires_at=timezone.now() + timezone.timedelta(hours=24),
        max_downloads=5,
        created_by=actor,
    )
    return raw, token


@transaction.atomic
def approve_digital_payment(order, actor=None, request=None, reissue=False):
    order = Order.objects.select_for_update().select_related("store").get(pk=order.pk)
    if order.execution_type != "digital":
        raise PricingError("Payment approval is only supported for digital orders.")
    if order.status == "cancelled":
        raise PricingError("Cannot approve payment for a cancelled order.")
    if reissue and order.payment_status != "approved":
        raise PricingError("Only an approved payment can be reissued.")
    if order.payment_status == "approved" and not reissue:
        raise PricingError("Payment is already approved; use reissue to generate a new download link.")
    now = timezone.now()
    DownloadToken.objects.filter(order=order, revoked_at__isnull=True).update(revoked_at=now)
    order.payment_status = "approved"
    order.save(update_fields=["payment_status", "updated_at"])
    raw, token = create_download_token(order, actor)
    log_audit(
        request, order.store, "order.payment_approved", order,
        after={"payment_status": "approved", "reissue": reissue, "token_prefix": token.token_prefix},
    )
    from apps.marketing.services import record_order_event, record_order_purchase

    record_order_event(order, "OrderConfirmed")
    record_order_purchase(order)
    return raw, token


@transaction.atomic
def reject_digital_payment(order, actor=None, request=None, reason=""):
    order = Order.objects.select_for_update().select_related("store").get(pk=order.pk)
    if order.execution_type != "digital":
        raise PricingError("Payment review is only supported for digital orders.")
    if not reason or not str(reason).strip():
        raise exceptions.ValidationError({"reason": ["Rejection reason is required."]})
    order.payment_status = "rejected"
    order.save(update_fields=["payment_status", "updated_at"])
    DownloadToken.objects.filter(order=order, revoked_at__isnull=True).update(revoked_at=timezone.now())
    log_audit(request, order.store, "order.payment_rejected", order, after={"payment_status": "rejected"}, reason=str(reason)[:500])
    return order


def redeem_download(raw_token, request=None):
    """Return (asset, reason). reason is empty on success."""
    if not raw_token:
        return None, "invalid"
    digest = hashlib.sha256(raw_token.encode()).hexdigest()
    token = DownloadToken.objects.select_related("order").filter(token_hash=digest).first()
    if token is None:
        return None, "invalid"
    ip = request.META.get("REMOTE_ADDR") if request else None
    ua = (request.headers.get("User-Agent", "") if request else "")[:300]
    with transaction.atomic():
        token = DownloadToken.objects.select_for_update().get(pk=token.pk)
        token = DownloadToken.objects.select_related("order", "order_item__product").get(pk=token.pk)
        now = timezone.now()
        if token.revoked_at is not None:
            reason = "revoked"
        elif token.expires_at <= now:
            reason = "expired"
        elif token.download_count >= token.max_downloads:
            reason = "limit_reached"
        elif token.order.payment_status != "approved":
            reason = "payment_not_approved"
        else:
            reason = ""
        if reason:
            DownloadEvent.objects.create(token=token, ip=ip, user_agent=ua, success=False, reason=reason)
            return None, reason
        product = token.order_item.product
        asset = getattr(product, "digital_asset", None) if product is not None else None
        if asset is None or not asset.file or not os.path.exists(asset.file.path):
            DownloadEvent.objects.create(token=token, ip=ip, user_agent=ua, success=False, reason="file_missing")
            return None, "file_missing"
        token.download_count += 1
        token.last_downloaded_at = now
        token.save(update_fields=["download_count", "last_downloaded_at"])
        DownloadEvent.objects.create(token=token, ip=ip, user_agent=ua, success=True)
        return asset, ""
