import hashlib
import re
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import exceptions

from apps.catalog.models import (
    BundleItem, Cart, CartItem, Category, Coupon, DigitalAsset, PriceSnapshot, Product,
    ProductMedia, ProductOption, ProductOptionValue, ProductVariant,
)
from apps.accounts.services import unique_slug

TWO_DP = Decimal("0.01")


def money(value):
    return Decimal(value).quantize(TWO_DP, rounding=ROUND_HALF_UP)


class MixedCartError(exceptions.APIException):
    status_code = 400
    default_detail = "Mixed digital and physical products are not allowed in one cart."
    default_code = "mixed_cart"


class PricingError(exceptions.APIException):
    status_code = 400
    default_code = "pricing_error"


def active_discount_percent(product, now=None):
    now = now or timezone.now()
    pct = Decimal(product.discount_percent or 0)
    if pct <= 0:
        return Decimal("0")
    if product.discount_starts_at and now < product.discount_starts_at:
        return Decimal("0")
    if product.discount_ends_at and now > product.discount_ends_at:
        return Decimal("0")
    return min(pct, Decimal("100"))


def tier_price(product, base, quantity):
    tiers = product.metadata.get("tiers") if isinstance(product.metadata, dict) else None
    if not tiers:
        return base
    applicable = []
    for tier in tiers:
        try:
            min_qty = int(tier.get("min_qty", 0))
            price = Decimal(str(tier.get("price")))
        except Exception:
            continue
        if min_qty > 0 and quantity >= min_qty:
            applicable.append((min_qty, price))
    if not applicable:
        return base
    _, best = max(applicable, key=lambda pair: pair[0])
    return best


def price_cart_line(product, variant, quantity, option_value_ids=None):
    if product.status != "active":
        raise PricingError("Product is not available.")
    if quantity < 1:
        raise PricingError("Quantity must be at least 1.")
    if variant is None:
        if product.kind == "variable":
            raise PricingError("A variant must be selected for variable products.")
        variant = product.variants.filter(is_default=True, is_active=True).first()
        if variant is None:
            raise PricingError("Product has no active default variant.")
    elif variant.product_id != product.id or not variant.is_active:
        raise PricingError("Invalid variant for this product.")

    base = variant.price_override if variant.price_override is not None else product.price
    base = tier_price(product, base, quantity)
    pct = active_discount_percent(product)
    unit = money(base * (Decimal("100") - pct) / Decimal("100"))

    selected = []
    option_value_ids = list(option_value_ids or [])
    selected_values = list(
        ProductOptionValue.objects.filter(pk__in=option_value_ids, option__product=product)
        .select_related("option")
        .order_by("option__position", "id")
    )
    if len(selected_values) != len(set(option_value_ids)):
        raise PricingError("An option value does not belong to this product.")
    by_option = {}
    for value in selected_values:
        if value.option_id in by_option:
            raise PricingError("Only one value per option may be selected.")
        by_option[value.option_id] = value
    required_ids = set(product.options.filter(is_required=True).values_list("id", flat=True))
    if not required_ids.issubset(by_option.keys()):
        raise PricingError("A required option is missing.")
    for value in selected_values:
        unit = money(unit + Decimal(value.price_delta))
        selected.append(
            {
                "option_id": value.option_id,
                "option_name": value.option.name,
                "value_id": value.id,
                "value": value.value,
                "price_delta": str(money(value.price_delta)),
            }
        )
    return unit, selected, variant


def snapshot_price(product, variant=None, source="manual"):
    if variant is None:
        variant = product.variants.filter(is_default=True).first()
    return PriceSnapshot.objects.create(
        store=product.store,
        product=product,
        variant=variant,
        price=variant.price_override if variant and variant.price_override is not None else product.price,
        compare_at_price=product.compare_at_price,
        tax_rate=product.tax_rate,
        source=source,
    )


def recalculate_cart(cart):
    items = list(cart.items.all())
    subtotal = sum((Decimal(i.line_total) for i in items), Decimal("0.00"))
    discount = Decimal("0.00")
    if cart.coupon_id:
        coupon = cart.coupon
        if coupon.is_valid_now() and subtotal >= coupon.min_purchase:
            if coupon.kind == "percent":
                discount = money(subtotal * coupon.value / Decimal("100"))
            else:
                discount = money(min(coupon.value, subtotal))
    cart.subtotal = money(subtotal)
    cart.discount_total = money(discount)
    cart.total = money(subtotal - discount)
    cart.save(update_fields=["subtotal", "discount_total", "total", "updated_at"])
    return cart


@transaction.atomic
def add_cart_item(store, token, product_id, variant_id=None, quantity=1, option_value_ids=None):
    cart = Cart.objects.select_for_update().filter(store=store, token=token, status="active").first()
    if cart is None:
        raise exceptions.NotFound("Cart not found.")
    product = Product.objects.filter(pk=product_id, store=store).first()
    if product is None:
        raise exceptions.NotFound("Product not found.")
    if product.kind == "digital":
        if cart.items.exclude(product__kind="digital").exists():
            raise MixedCartError()
        cart.execution_type = "digital"
    else:
        if cart.items.filter(product__kind="digital").exists():
            raise MixedCartError()
        cart.execution_type = "physical"
    variant = ProductVariant.objects.filter(pk=variant_id, product=product).first() if variant_id else None
    if variant_id and variant is None:
        raise PricingError("Variant not found.")
    unit_price, selected_options, variant = price_cart_line(product, variant, quantity, option_value_ids)
    signature = sorted([v["value_id"] for v in selected_options])
    existing = None
    for item in cart.items.filter(product=product, variant=variant):
        if sorted([o.get("value_id") for o in item.options]) == signature:
            existing = item
            break
    if existing:
        existing.quantity += quantity
        existing.unit_price = unit_price
        existing.options = selected_options
        existing.line_total = money(unit_price * existing.quantity)
        existing.save(update_fields=["quantity", "unit_price", "options", "line_total"])
    else:
        CartItem.objects.create(
            cart=cart,
            product=product,
            variant=variant,
            name_snapshot=product.name if variant is None else f"{product.name} - {variant.name}",
            quantity=quantity,
            options=selected_options,
            unit_price=unit_price,
            line_total=money(unit_price * quantity),
        )
    recalculate_cart(cart)
    return cart


@transaction.atomic
def update_cart_item(store, token, item_id, quantity):
    cart = Cart.objects.select_for_update().filter(store=store, token=token, status="active").first()
    if cart is None:
        raise exceptions.NotFound("Cart not found.")
    item = cart.items.filter(pk=item_id).select_related("product", "variant").first()
    if item is None:
        raise exceptions.NotFound("Cart item not found.")
    if quantity <= 0:
        item.delete()
    else:
        unit_price, selected_options, variant = price_cart_line(
            item.product, item.variant, quantity, [o["value_id"] for o in item.options]
        )
        item.quantity, item.unit_price, item.options = quantity, unit_price, selected_options
        item.line_total = money(unit_price * quantity)
        item.save(update_fields=["quantity", "unit_price", "options", "line_total"])
    recalculate_cart(cart)
    return cart


@transaction.atomic
def apply_cart_coupon(store, token, code):
    cart = Cart.objects.select_for_update().filter(store=store, token=token, status="active").first()
    if cart is None:
        raise exceptions.NotFound("Cart not found.")
    coupon = Coupon.objects.filter(store=store, code=(code or "").strip().upper()).first()
    if coupon is None or not coupon.is_valid_now():
        raise PricingError("Coupon is invalid or expired.")
    if cart.subtotal < coupon.min_purchase:
        raise PricingError("Cart subtotal is below the coupon minimum.")
    cart.coupon = coupon
    cart.save(update_fields=["coupon", "updated_at"])
    recalculate_cart(cart)
    return cart


def public_product_payload(product):
    variants = []
    default_variant = None
    for v in product.variants.all():
        unit, _, _ = price_cart_line(product, v, 1) if product.status == "active" and v.is_active else (v.price_override or product.price, [], v)
        if v.is_default:
            default_variant = v.id
        variants.append(
            {
                "id": v.id, "name": v.name, "sku": v.sku, "is_default": v.is_default,
                "price": str(money(unit)), "stock_quantity": v.stock_quantity,
                "options": v.options,
            }
        )
    options = [
        {
            "id": o.id, "name": o.name, "is_required": o.is_required,
            "values": [
                {"id": val.id, "value": val.value, "price_delta": str(money(val.price_delta))}
                for val in o.values.all()
            ],
        }
        for o in product.options.all()
    ]
    if product.status == "active":
        base_unit, _, _ = price_cart_line(product, product.variants.filter(is_default=True, is_active=True).first(), 1) if product.kind != "variable" else (product.price, [], None)
    else:
        base_unit = product.price
    if product.hide_price:
        display_price = None
    else:
        display_price = str(money(base_unit))
    media = [
        {"id": m.id, "url": m.url or (m.file.url if m.file else ""), "alt": m.alt, "kind": m.kind}
        for m in product.media.all()
    ]
    return {
        "id": product.id, "name": product.name, "slug": product.slug, "kind": product.kind,
        "description": product.description, "price": display_price, "compare_at_price": str(product.compare_at_price) if product.compare_at_price is not None else None,
        "hide_price": product.hide_price, "tax_rate": str(product.tax_rate),
        "stock_mode": product.stock_mode, "metadata": product.metadata,
        "category_id": product.category_id, "variants": variants, "default_variant_id": default_variant,
        "options": options, "media": media,
    }


def cart_payload(cart):
    coupon = None
    if cart.coupon_id:
        coupon = {"id": cart.coupon.id, "code": cart.coupon.code, "kind": cart.coupon.kind, "value": str(money(cart.coupon.value))}
    return {
        "token": str(cart.token), "status": cart.status, "execution_type": cart.execution_type,
        "subtotal": str(cart.subtotal), "discount_total": str(cart.discount_total), "total": str(cart.total),
        "coupon": coupon,
        "items": [
            {
                "id": i.id, "product_id": i.product_id, "variant_id": i.variant_id, "name": i.name_snapshot,
                "quantity": i.quantity, "unit_price": str(i.unit_price), "line_total": str(i.line_total),
                "options": i.options, "kind": i.product.kind,
            }
            for i in cart.items.select_related("product").all()
        ],
    }


IMAGE_SIGNATURES = {
    "jpg": (b"\xff\xd8\xff",),
    "jpeg": (b"\xff\xd8\xff",),
    "png": (b"\x89PNG\r\n\x1a\n",),
    "gif": (b"GIF87a", b"GIF89a"),
    "webp": (b"RIFF",),
}
VIDEO_EXTENSIONS = {"mp4", "webm"}
MEDIA_EXTENSIONS = set(IMAGE_SIGNATURES) | VIDEO_EXTENSIONS
IMAGE_MAX_BYTES = 5 * 1024 * 1024
VIDEO_MAX_BYTES = 20 * 1024 * 1024
ALLOWED_DIGITAL_EXTENSIONS = {
    "pdf", "zip", "epub", "mp3", "mp4", "m4a", "png", "jpg", "jpeg", "webp",
    "docx", "xlsx", "pptx", "txt", "csv",
}
DANGEROUS_EXTENSIONS = {"exe", "bat", "cmd", "sh", "js", "mjs", "html", "htm", "php", "py", "ps1", "svg", "com", "scr"}


def _ext(filename):
    return Path(filename or "").suffix.lower().lstrip(".")


def validate_media_upload(uploaded):
    ext = _ext(uploaded.name)
    if ext not in MEDIA_EXTENSIONS:
        raise exceptions.ValidationError({"file": ["Unsupported media type. Allowed: jpg, png, gif, webp, mp4, webm."]})
    if ext in VIDEO_EXTENSIONS:
        if uploaded.size > VIDEO_MAX_BYTES:
            raise exceptions.ValidationError({"file": ["Video exceeds the 20 MB limit."]})
        head = uploaded.read(64)
        uploaded.seek(0)
        if ext == "mp4" and b"ftyp" not in head:
            raise exceptions.ValidationError({"file": ["File content does not match its video extension."]})
        if ext == "webm" and not head.startswith(b"\x1a\x45\xdf\xa3"):
            raise exceptions.ValidationError({"file": ["File content does not match its video extension."]})
        return ext
    if uploaded.size > IMAGE_MAX_BYTES:
        raise exceptions.ValidationError({"file": ["Image exceeds the 5 MB limit."]})
    head = uploaded.read(16)
    uploaded.seek(0)
    if not any(head.startswith(sig) for sig in IMAGE_SIGNATURES[ext]):
        raise exceptions.ValidationError({"file": ["File content does not match its image extension."]})
    if ext == "webp" and b"WEBP" not in head:
        raise exceptions.ValidationError({"file": ["Invalid WebP file."]})
    return ext


def create_product_media(product, uploaded, alt=""):
    ext = validate_media_upload(uploaded)
    is_video = ext in VIDEO_EXTENSIONS
    uploaded.seek(0)
    digest = hashlib.sha256()
    for chunk in uploaded.chunks():
        digest.update(chunk)
    uploaded.seek(0)
    media = ProductMedia.objects.create(
        product=product, file=uploaded, alt=alt, kind="video" if is_video else "image",
        content_type=uploaded.content_type or f"{'video' if is_video else 'image'}/{ext}", size=uploaded.size, checksum=digest.hexdigest(),
    )
    return media


def create_product_media_url(product, url, alt="", kind=None):
    from django.core.validators import URLValidator
    from django.core.exceptions import ValidationError as DjangoValidationError

    url = str(url or "").strip()
    try:
        URLValidator(schemes=["http", "https"])(url)
    except DjangoValidationError as exc:
        raise exceptions.ValidationError({"url": ["Enter a valid http(s) URL."]}) from exc
    if kind not in ("image", "video"):
        kind = "video" if re.search(r"\.(mp4|webm|mov)(\?|$)", url, re.I) else "image"
    return ProductMedia.objects.create(product=product, url=url, alt=str(alt or "")[:200], kind=kind)


def validate_digital_upload(uploaded):
    ext = _ext(uploaded.name)
    if ext in DANGEROUS_EXTENSIONS or ext not in ALLOWED_DIGITAL_EXTENSIONS:
        raise exceptions.ValidationError({"file": ["Unsupported or unsafe digital file type."]})
    if uploaded.size > 50 * 1024 * 1024:
        raise exceptions.ValidationError({"file": ["Digital asset exceeds the 50 MB limit."]})
    head = uploaded.read(16)
    uploaded.seek(0)
    if ext == "pdf" and not head.startswith(b"%PDF"):
        raise exceptions.ValidationError({"file": ["Invalid PDF content."]})
    if ext in ("zip", "docx", "xlsx", "pptx", "epub") and not head.startswith((b"PK", b"PK\x03\x04")):
        raise exceptions.ValidationError({"file": ["Invalid archive/document content."]})
    if ext in IMAGE_SIGNATURES and not any(head.startswith(s) for s in IMAGE_SIGNATURES[ext]):
        raise exceptions.ValidationError({"file": ["Invalid image content."]})
    return ext


@transaction.atomic
def set_digital_asset(product, uploaded):
    if product.kind != "digital":
        raise exceptions.ValidationError({"product": ["Digital assets are only allowed for digital products."]})
    validate_digital_upload(uploaded)
    uploaded.seek(0)
    digest = hashlib.sha256()
    for chunk in uploaded.chunks():
        digest.update(chunk)
    uploaded.seek(0)
    asset, _ = DigitalAsset.objects.update_or_create(
        product=product,
        defaults={
            "file": uploaded,
            "original_filename": uploaded.name,
            "content_type": uploaded.content_type or "application/octet-stream",
            "size": uploaded.size,
            "sha256": digest.hexdigest(),
        },
    )
    return asset
