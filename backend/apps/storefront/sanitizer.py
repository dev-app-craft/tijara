"""Allow-list sanitizer for custom storefront HTML/CSS and page blocks.

Custom HTML is never trusted: scripts, event handlers, dangerous URLs and
unknown tags are stripped, and the output is rendered inside a sandboxed
container with a restrictive CSP. Custom CSS is restricted to safe rules so it
cannot escape its scope, fetch remote resources, or touch the checkout.
"""

import re
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlparse

from rest_framework import exceptions

MAX_HTML_LENGTH = 50_000
MAX_CSS_LENGTH = 20_000
MAX_BLOCKS = 60
MAX_JSON_DEPTH = 8

ALLOWED_TAGS = {
    "div", "section", "article", "header", "footer", "main", "aside", "p", "span", "br", "hr",
    "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "b", "i", "u", "small", "ul", "ol", "li",
    "blockquote", "a", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td",
}
VOID_TAGS = {"br", "hr", "img"}
ALLOWED_ATTRS = {
    "a": {"href", "title", "target", "rel"},
    "img": {"src", "alt", "width", "height", "loading"},
    "*": {"class", "id", "title", "dir", "lang"},
}
UNSAFE_URL_RE = re.compile(r"^\s*(javascript|vbscript|data(?![;,]))", re.IGNORECASE)


def _safe_url(value, allow_data_image):
    value = (value or "").strip()
    if not value or any(ord(c) < 32 for c in value) or UNSAFE_URL_RE.match(value):
        return None
    parsed = urlparse(value)
    if parsed.scheme == "data":
        if allow_data_image and value.lower().startswith("data:image/"):
            return value
        return None
    if parsed.scheme in ("", "http", "https"):
        if parsed.scheme == "" and value.startswith("//"):
            return value
        return value
    if parsed.scheme in ("tel", "mailto"):
        return value
    return None


class _Cleaner(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.stack = []
        self.dropped_depth = 0

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in ("script", "style", "iframe", "object", "embed", "form", "input", "button", "link", "meta", "base", "svg", "math"):
            self.dropped_depth += 1
            # push a marker so the matching end tag ends the dropped region
            if tag not in ("input", "link", "meta", "base"):
                self.stack.append("__dropped__")
            return
        if self.dropped_depth:
            if tag not in VOID_TAGS:
                self.stack.append(None)
            return
        if tag not in ALLOWED_TAGS:
            return
        clean = []
        allowed = ALLOWED_ATTRS["*"] | ALLOWED_ATTRS.get(tag, set())
        attrs_map = {k.lower(): v for k, v in attrs if not k.lower().startswith("on")}
        if tag == "a":
            href = _safe_url(attrs_map.get("href"), False)
            if href:
                clean.append(f'href="{escape(href, quote=True)}"')
                if attrs_map.get("target") == "_blank":
                    clean.append('target="_blank" rel="noopener noreferrer"')
        if tag == "img":
            src = _safe_url(attrs_map.get("src"), True)
            if not src:
                return
            clean.append(f'src="{escape(src, quote=True)}"')
        for key in allowed:
            if key in ("href", "target", "rel", "src", "on*"):
                continue
            val = attrs_map.get(key)
            if val is None:
                continue
            val = val.strip()[:200]
            if key in ("width", "height") and not val.isdigit():
                continue
            clean.append(f'{key}="{escape(val, quote=True)}"')
        self.out.append("<" + tag + (" " + " ".join(clean) if clean else "") + ">")
        if tag not in VOID_TAGS:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        tag = tag.lower()
        if tag in ("img", "br", "hr"):
            self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if self.dropped_depth:
            if self.stack and self.stack[-1] in (None, "__dropped__"):
                self.stack.pop()
                self.dropped_depth -= 1
            return
        if tag not in ALLOWED_TAGS or tag in VOID_TAGS:
            return
        if tag in self.stack:
            while self.stack:
                top = self.stack.pop()
                self.out.append(f"</{top}>")
                if top == tag:
                    break

    def handle_data(self, data):
        if self.dropped_depth:
            return
        self.out.append(escape(data, quote=False))

    def result(self):
        while self.stack:
            top = self.stack.pop()
            if top:
                self.out.append(f"</{top}>")
        return "".join(self.out)


def sanitize_html(value):
    if value is None:
        return ""
    if not isinstance(value, str):
        raise exceptions.ValidationError({"custom_html": ["HTML must be a string."]})
    if len(value) > MAX_HTML_LENGTH:
        raise exceptions.ValidationError({"custom_html": [f"HTML exceeds {MAX_HTML_LENGTH} characters."]})
    parser = _Cleaner()
    parser.feed(value)
    parser.close()
    return parser.result()


_CSS_FORBIDDEN = [
    (re.compile(r"@import", re.IGNORECASE), ""),
    (re.compile(r"expression\s*\(", re.IGNORECASE), ""),
    (re.compile(r"javascript\s*:", re.IGNORECASE), ""),
    (re.compile(r"behavior\s*:", re.IGNORECASE), ""),
    (re.compile(r"-moz-binding", re.IGNORECASE), ""),
    (re.compile(r"url\s*\(\s*['\"]?\s*(?!https://)", re.IGNORECASE), "none("),
    (re.compile(r"</?\s*style", re.IGNORECASE), ""),
    (re.compile(r"position\s*:\s*fixed", re.IGNORECASE), "position: static"),
]


def sanitize_css(value):
    if value is None:
        return ""
    if not isinstance(value, str):
        raise exceptions.ValidationError({"custom_css": ["CSS must be a string."]})
    if len(value) > MAX_CSS_LENGTH:
        raise exceptions.ValidationError({"custom_css": [f"CSS exceeds {MAX_CSS_LENGTH} characters."]})
    css = value
    for pattern, replacement in _CSS_FORBIDDEN:
        css = pattern.sub(replacement, css)
    return css


def _check_depth(obj, depth=0):
    if depth > MAX_JSON_DEPTH:
        raise exceptions.ValidationError({"blocks": ["Content nesting is too deep."]})
    if isinstance(obj, dict):
        for v in obj.values():
            _check_depth(v, depth + 1)
    elif isinstance(obj, list):
        for v in obj:
            _check_depth(v, depth + 1)


# Per-block allowed keys. Anything else is rejected at the boundary.
BLOCK_SCHEMA = {
    "hero": {"heading", "subheading", "cta_label", "cta_href", "image_url", "images", "rating", "benefits", "badge", "align", "background"},
    "heading": {"text", "level", "align"},
    "text": {"html", "align"},
    "image": {"url", "alt", "caption", "width"},
    "gallery": {"images", "title", "columns", "caption"},
    "custom_html": {"html", "css"},
    "ticker": {"items", "text", "separator", "speed"},
    "benefits": {"items", "title", "subtitle"},
    "trust_badges": {"items", "title"},
    "product_card": {"product_id", "show_price", "cta_label"},
    "product_grid": {"product_ids", "columns", "title"},
    "cta": {"label", "href", "style", "note"},
    "features": {"items", "title"},
    "testimonials": {"items", "title", "subtitle"},
    "faq": {"items", "title", "subtitle"},
    "countdown": {"ends_at", "label"},
    "shipping_info": {"title", "items"},
    "spacer": {"height"},
    "divider": {"style"},
    "form": {"title", "fields", "submit_label", "success_message", "button_label", "funnel_slug"},
    "video": {"url", "poster", "title", "autoplay", "muted", "loop", "cta_label"},
    "slider": {"images", "title", "interval", "autoplay", "show_dots"},
    "price": {"price", "compare_at_price", "currency", "label", "note", "cta_label", "cta_href", "badge"},
    "button": {"label", "href", "style", "align", "note", "full_width", "color"},
}
MAX_TEXT = 2000


def _clean_text(v, field, limit=MAX_TEXT):
    if v is None:
        return ""
    if not isinstance(v, str):
        raise exceptions.ValidationError({field: ["Must be a string."]})
    if len(v) > limit:
        raise exceptions.ValidationError({field: [f"Exceeds {limit} characters."]})
    return v


def _clean_value(key, value, field):
    if isinstance(value, str):
        if key in ("html",):
            return sanitize_html(value)
        if key in ("css",):
            return sanitize_css(_clean_text(value, field, MAX_CSS_LENGTH))
        if key in ("href", "cta_href", "url", "image_url", "poster", "avatar", "image"):
            if value and _safe_url(value, True) is None:
                raise exceptions.ValidationError({field: ["URL scheme is not allowed."]})
            return _clean_text(value, field)
        return _clean_text(value, field)
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, list):
        if len(value) > 50:
            raise exceptions.ValidationError({field: ["Too many items."]})
        return [_clean_component_item(value_item, field) for value_item in value]
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if not isinstance(k, str) or len(k) > 40 or k.startswith("on"):
                raise exceptions.ValidationError({field: ["Invalid key."]})
            if k in ("html", "answer", "text", "description", "body"):
                out[k] = sanitize_html(_clean_text(v, field)) if isinstance(v, str) else ""
            elif k in ("url", "href", "image_url", "src", "poster", "avatar", "image"):
                if v and _safe_url(str(v), True) is None:
                    raise exceptions.ValidationError({field: ["URL scheme is not allowed."]})
                out[k] = _clean_text(str(v), field)
            elif k in ("icon",):
                out[k] = _clean_text(v, field, 40)
            elif isinstance(v, (str, int, float, bool)) or v is None:
                out[k] = _clean_value(k, v, field)
            else:
                raise exceptions.ValidationError({field: ["Unsupported value."]})
        return out
    raise exceptions.ValidationError({field: ["Unsupported value."]})


def _clean_component_item(item, field):
    if isinstance(item, dict):
        return _clean_value("item", item, field)
    if isinstance(item, str):
        return sanitize_html(_clean_text(item, field))
    raise exceptions.ValidationError({field: ["Invalid list item."]})


PROTECTED_CLASSES = re.compile(r"\b(checkout|payment|order-confirm|cart)\b", re.IGNORECASE)


def validate_blocks(blocks, field="blocks"):
    """Validate + sanitize the ordered list of page builder components."""
    if blocks is None:
        return []
    if not isinstance(blocks, list):
        raise exceptions.ValidationError({field: ["Blocks must be a list."]})
    if len(blocks) > MAX_BLOCKS:
        raise exceptions.ValidationError({field: [f"A page can have at most {MAX_BLOCKS} blocks."]})
    _check_depth(blocks)
    cleaned = []
    seen_ids = set()
    for idx, block in enumerate(blocks):
        if not isinstance(block, dict):
            raise exceptions.ValidationError({field: {idx: ["Each block must be an object."]}})
        btype = block.get("type")
        if btype not in BLOCK_SCHEMA:
            raise exceptions.ValidationError({field: {idx: {"type": ["Unknown block type."]}}})
        component_id = block.get("id")
        if component_id is None:
            component_id = f"b{idx + 1}"
        if not isinstance(component_id, str) or not re.match(r"^[a-zA-Z0-9_-]{1,40}$", component_id):
            raise exceptions.ValidationError({field: {idx: {"id": ["Invalid component id."]}}})
        if component_id in seen_ids:
            raise exceptions.ValidationError({field: {idx: {"id": ["Duplicate component id."]}}})
        seen_ids.add(component_id)
        props = block.get("props") or {}
        if not isinstance(props, dict):
            raise exceptions.ValidationError({field: {idx: {"props": ["Props must be an object."]}}})
        unknown = set(props.keys()) - BLOCK_SCHEMA[btype]
        if unknown:
            raise exceptions.ValidationError({field: {idx: {"props": {k: ["Unknown prop."] for k in sorted(unknown)}}}})
        clean_props = {}
        for k, v in props.items():
            clean_props[k] = _clean_value(k, v, f"{field}.{idx}.{k}")
            if k == "id" or (k == "class" and PROTECTED_CLASSES.search(str(clean_props[k] or ""))):
                clean_props[k] = PROTECTED_CLASSES.sub("section", str(clean_props[k] or ""))
        if btype == "hero" and isinstance(clean_props.get("cta_href"), str) and clean_props["cta_href"].lower().startswith("javascript"):
            raise exceptions.ValidationError({field: {idx: {"cta_href": ["URL scheme is not allowed."]}}})
        cleaned.append({"id": component_id, "type": btype, "props": clean_props})
    return cleaned


def sanitize_page_settings(settings_value):
    if settings_value is None:
        return {}
    if not isinstance(settings_value, dict):
        raise exceptions.ValidationError({"settings": ["Settings must be an object."]})
    allowed = {
        "title", "description", "og_image", "noindex", "background", "max_width", "rtl", "show_header",
        "show_footer", "thank_you_message", "shipping_methods", "tracking_ids",
    }
    unknown = set(settings_value.keys()) - allowed
    if unknown:
        raise exceptions.ValidationError({"settings": {k: ["Unknown setting."] for k in sorted(unknown)}})
    if "shipping_methods" in settings_value:
        methods = settings_value["shipping_methods"]
        if not isinstance(methods, list) or len(methods) > 20:
            raise exceptions.ValidationError({"settings": {"shipping_methods": ["Must be a list of at most 20 methods."]}})
        for m in methods:
            if not isinstance(m, dict) or set(m.keys()) - {"provider", "enabled", "label", "note"}:
                raise exceptions.ValidationError({"settings": {"shipping_methods": ["Invalid shipping override."]}})
    if not isinstance(settings_value.get("rtl", True), bool):
        raise exceptions.ValidationError({"settings": {"rtl": ["Must be a boolean."]}})
    return settings_value
