import re
from urllib.parse import urlparse

from rest_framework import exceptions

from apps.storefront.sanitizer import sanitize_css, validate_blocks

SALES_KEYS = {"pricing", "offers", "cross_sell_product_id", "exit_intent", "shipping"}
PAGE_KEYS = {"meta_pixel", "tiktok_pixel", "ga4", "google_sheets", "spam_protection", "seo"}
THEME_KEYS = {
    "primary_color", "cta_color", "bg_color", "text_color", "font_family", "radius",
    "sticky_cta", "header_footer", "announcement_text",
}
THEME_FONTS = {"default", "cairo", "tajawal", "almarai", "ibm-plex", "noto-kufi", "amiri", "changa"}
THEME_RADII = {"sharp", "sm", "md", "lg", "xl"}
HEX_COLOR = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")


def _err(field, message):
    raise exceptions.ValidationError({field: [message]})


def _ensure_dict(value, field):
    if value is None:
        return {}
    if not isinstance(value, dict):
        _err(field, "Must be an object.")
    unknown = set(value.keys()) - set()
    return value


def _check_keys(value, field, allowed):
    if not isinstance(value, dict):
        _err(field, "Must be an object.")
    unknown = sorted(set(value.keys()) - allowed)
    if unknown:
        raise exceptions.ValidationError({f"{field}.{k}": ["Unknown field."] for k in unknown})
    return value


def _text(value, field, max_length=255):
    if value is None:
        return ""
    if not isinstance(value, str):
        _err(field, "Must be a string.")
    if len(value) > max_length:
        _err(field, f"Exceeds {max_length} characters.")
    return value.strip()


def _bool(value, field, default=False):
    if value is None:
        return default
    if not isinstance(value, bool):
        _err(field, "Must be a boolean.")
    return value


def _int(value, field, minimum=0, maximum=1_000_000_000, default=None):
    if value is None or value == "":
        return default
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        _err(field, "Must be a number.")
    if isinstance(value, float) and not value.is_integer():
        _err(field, "Must be an integer.")
    value = int(value)
    if value < minimum or value > maximum:
        _err(field, f"Must be between {minimum} and {maximum}.")
    return value


def _money(value, field, allow_none=True):
    if value is None or value == "":
        if allow_none:
            return None
        _err(field, "This field is required.")
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        _err(field, "Must be a number.")
    try:
        number = float(value)
    except (TypeError, ValueError):
        _err(field, "Must be a number.")
    if number < 0 or number > 100_000_000:
        _err(field, "Must be a positive amount.")
    return round(number, 2)


def _url(value, field, max_length=500, allow_blank=True):
    value = _text(value, field, max_length)
    if not value:
        if allow_blank:
            return ""
        _err(field, "This field is required.")
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        _err(field, "Must be an http(s) URL.")
    return value


def _validate_pricing(raw, field="sales_config.pricing"):
    data = _check_keys(raw or {}, field, {"mode", "price", "compare_at_price", "note"})
    mode = data.get("mode") or "product"
    if mode not in ("product", "custom"):
        _err(f"{field}.mode", "Must be 'product' or 'custom'.")
    return {
        "mode": mode,
        "price": _money(data.get("price"), f"{field}.price"),
        "compare_at_price": _money(data.get("compare_at_price"), f"{field}.compare_at_price"),
        "note": _text(data.get("note"), f"{field}.note"),
    }


def _validate_offers(raw, field="sales_config.offers"):
    if raw is None:
        return []
    if not isinstance(raw, list):
        _err(field, "Must be a list.")
    if len(raw) > 20:
        _err(field, "At most 20 offers are allowed.")
    offers = []
    for idx, item in enumerate(raw):
        prefix = f"{field}.{idx}"
        if not isinstance(item, dict):
            _err(prefix, "Must be an object.")
        data = _check_keys(
            item, prefix,
            {"title", "quantity", "price", "compare_at_price", "badge", "free_shipping", "is_default", "note"},
        )
        quantity = _int(data.get("quantity"), f"{prefix}.quantity", minimum=1, maximum=999, default=1)
        offers.append({
            "title": _text(data.get("title"), f"{prefix}.title", 120),
            "quantity": quantity,
            "price": _money(data.get("price"), f"{prefix}.price"),
            "compare_at_price": _money(data.get("compare_at_price"), f"{prefix}.compare_at_price"),
            "badge": _text(data.get("badge"), f"{prefix}.badge", 40),
            "free_shipping": _bool(data.get("free_shipping"), f"{prefix}.free_shipping"),
            "is_default": _bool(data.get("is_default"), f"{prefix}.is_default"),
            "note": _text(data.get("note"), f"{prefix}.note", 240),
        })
    return offers


def _validate_exit_intent(raw, field="sales_config.exit_intent"):
    data = _check_keys(raw or {}, field, {"enabled", "title", "body", "offer_text", "coupon_code", "discount_percent"})
    discount = _money(data.get("discount_percent"), f"{field}.discount_percent")
    if discount is not None and discount > 100:
        _err(f"{field}.discount_percent", "Must be 100 or less.")
    return {
        "enabled": _bool(data.get("enabled"), f"{field}.enabled"),
        "title": _text(data.get("title"), f"{field}.title", 160),
        "body": _text(data.get("body"), f"{field}.body", 600),
        "offer_text": _text(data.get("offer_text"), f"{field}.offer_text", 160),
        "coupon_code": _text(data.get("coupon_code"), f"{field}.coupon_code", 40),
        "discount_percent": discount,
    }


def _validate_shipping(raw, field="sales_config.shipping"):
    data = _check_keys(
        raw or {}, field,
        {"mode", "cost", "free_threshold", "home_cost", "stopdesk_cost", "note"},
    )
    mode = data.get("mode") or "store"
    if mode not in ("store", "custom"):
        _err(f"{field}.mode", "Must be 'store' or 'custom'.")
    return {
        "mode": mode,
        "cost": _money(data.get("cost"), f"{field}.cost"),
        "free_threshold": _money(data.get("free_threshold"), f"{field}.free_threshold"),
        "home_cost": _money(data.get("home_cost"), f"{field}.home_cost"),
        "stopdesk_cost": _money(data.get("stopdesk_cost"), f"{field}.stopdesk_cost"),
        "note": _text(data.get("note"), f"{field}.note", 240),
    }


def validate_sales_config(raw):
    if raw is None:
        return {}
    data = _check_keys(raw, "sales_config", SALES_KEYS)
    cleaned = {}
    if "pricing" in data:
        cleaned["pricing"] = _validate_pricing(data.get("pricing"))
    if "offers" in data:
        cleaned["offers"] = _validate_offers(data.get("offers"))
    if "cross_sell_product_id" in data:
        cleaned["cross_sell_product_id"] = _int(
            data.get("cross_sell_product_id"), "sales_config.cross_sell_product_id", minimum=1, default=None
        )
    if "exit_intent" in data:
        cleaned["exit_intent"] = _validate_exit_intent(data.get("exit_intent"))
    if "shipping" in data:
        cleaned["shipping"] = _validate_shipping(data.get("shipping"))
    return cleaned


def _validate_pixel(raw, field, id_key="id"):
    data = _check_keys(raw or {}, field, {id_key})
    return {id_key: _text(data.get(id_key), f"{field}.{id_key}", 80)}


def validate_page_config(raw):
    if raw is None:
        return {}
    data = _check_keys(raw, "page_config", PAGE_KEYS)
    cleaned = {}
    if "meta_pixel" in data:
        cleaned["meta_pixel"] = _validate_pixel(data.get("meta_pixel"), "page_config.meta_pixel")
    if "tiktok_pixel" in data:
        cleaned["tiktok_pixel"] = _validate_pixel(data.get("tiktok_pixel"), "page_config.tiktok_pixel")
    if "ga4" in data:
        cleaned["ga4"] = _validate_pixel(data.get("ga4"), "page_config.ga4", "measurement_id")
    if "google_sheets" in data:
        field = "page_config.google_sheets"
        sheets = _check_keys(data.get("google_sheets") or {}, field, {"enabled", "sheet_url", "webhook_url"})
        cleaned["google_sheets"] = {
            "enabled": _bool(sheets.get("enabled"), f"{field}.enabled"),
            "sheet_url": _url(sheets.get("sheet_url"), f"{field}.sheet_url"),
            "webhook_url": _url(sheets.get("webhook_url"), f"{field}.webhook_url"),
        }
    if "spam_protection" in data:
        field = "page_config.spam_protection"
        spam = _check_keys(data.get("spam_protection") or {}, field, {"honeypot", "min_seconds", "rate_limit_per_minute"})
        cleaned["spam_protection"] = {
            "honeypot": _bool(spam.get("honeypot"), f"{field}.honeypot", True),
            "min_seconds": _int(spam.get("min_seconds"), f"{field}.min_seconds", minimum=0, maximum=120, default=2),
            "rate_limit_per_minute": _int(
                spam.get("rate_limit_per_minute"), f"{field}.rate_limit_per_minute", minimum=1, maximum=1000, default=30
            ),
        }
    if "seo" in data:
        field = "page_config.seo"
        seo = _check_keys(data.get("seo") or {}, field, {"title", "description", "og_image"})
        cleaned["seo"] = {
            "title": _text(seo.get("title"), f"{field}.title", 160),
            "description": _text(seo.get("description"), f"{field}.description", 320),
            "og_image": _url(seo.get("og_image"), f"{field}.og_image"),
        }
    return cleaned


def _theme_color(value, field, default):
    if value in (None, ""):
        return default
    if not isinstance(value, str) or not HEX_COLOR.match(value.strip()):
        _err(field, "Must be a hex color such as #4338CA.")
    return value.strip()


def validate_theme_config(raw):
    if raw is None:
        return {}
    data = _check_keys(raw, "theme_config", THEME_KEYS)
    font = data.get("font_family") or "default"
    if font not in THEME_FONTS:
        _err("theme_config.font_family", "Unsupported font.")
    radius = data.get("radius") or "md"
    if radius not in THEME_RADII:
        _err("theme_config.radius", "Unsupported radius.")
    return {
        "primary_color": _theme_color(data.get("primary_color"), "theme_config.primary_color", "#4338CA"),
        "cta_color": _theme_color(data.get("cta_color"), "theme_config.cta_color", "#F97316"),
        "bg_color": _theme_color(data.get("bg_color"), "theme_config.bg_color", "#FFFFFF"),
        "text_color": _theme_color(data.get("text_color"), "theme_config.text_color", "#0F172A"),
        "font_family": font,
        "radius": radius,
        "sticky_cta": _bool(data.get("sticky_cta"), "theme_config.sticky_cta", True),
        "header_footer": _bool(data.get("header_footer"), "theme_config.header_footer", True),
        "announcement_text": _text(data.get("announcement_text"), "theme_config.announcement_text", 120),
    }


def validate_funnel_css(raw):
    return sanitize_css(raw)


def validate_funnel_blocks(raw, field="blocks"):
    return validate_blocks(raw, field=field)
