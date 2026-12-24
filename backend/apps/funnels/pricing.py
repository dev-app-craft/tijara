from decimal import Decimal, InvalidOperation

from rest_framework import exceptions

from apps.catalog.services import money


def _decimal(value):
    if value is None or value == "":
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None


def apply_funnel_offer(funnel, cart, offer_index):
    offers = (funnel.sales_config or {}).get("offers") or []
    if offer_index in (None, ""):
        return None
    try:
        index = int(offer_index)
    except (TypeError, ValueError):
        raise exceptions.ValidationError({"offer_index": ["Invalid offer."]})
    if index < 0 or index >= len(offers):
        raise exceptions.ValidationError({"offer_index": ["Unknown offer."]})
    offer = offers[index]
    price = _decimal(offer.get("price"))
    if price is None or price < 0:
        raise exceptions.ValidationError({"offer_index": ["Offer has no valid price."]})
    items = list(cart.items.all())
    if len(items) != 1:
        raise exceptions.ValidationError({"offer_index": ["Offer applies only to a single funnel product."]})
    item = items[0]
    title = str(offer.get("title") or "").strip()
    snapshot = item.name_snapshot
    if title and title not in snapshot:
        snapshot = f"{snapshot} — {title}"[:255]
    item.name_snapshot = snapshot
    item.quantity = 1
    item.unit_price = money(price)
    item.line_total = money(price)
    item.save(update_fields=["name_snapshot", "quantity", "unit_price", "line_total"])
    return offer


def funnel_shipping_total(funnel, subtotal, delivery_method="home", free_shipping=False):
    shipping = (funnel.sales_config or {}).get("shipping") or {}
    if shipping.get("mode") != "custom":
        return Decimal("0.00")
    key = "home_cost" if delivery_method == "home" else "stopdesk_cost"
    amount = _decimal(shipping.get(key))
    if amount is None:
        amount = _decimal(shipping.get("cost")) or Decimal("0")
    if amount < 0:
        amount = Decimal("0")
    threshold = _decimal(shipping.get("free_threshold")) or Decimal("0")
    if free_shipping or (threshold > 0 and subtotal >= threshold):
        return Decimal("0.00")
    return money(amount)
