from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from rest_framework import exceptions

from apps.accounts.models import Membership
from apps.storefront.models import StoreDesign, StoreDomain, StorePage, StorePageVersion

TEMPLATES = {
    "premium_luxury": {
        "name": "Premium Luxury", "name_ar": "فخامة راقية",
        "description": "Dark elegant palette, serif headings, generous spacing.",
        "description_ar": "لوحة داكنة أنيقة، عناوين بخط كلاسيكي، ومسافات واسعة.",
        "tokens": {"colors": {"primary": "#B08D57", "bg": "#0F0F0F", "surface": "#1A1A1A", "text": "#F5F0E6", "muted": "#B8AE9C"}, "font": "serif", "radius": "2px", "spacing": "xl"},
    },
    "modern_minimal": {
        "name": "Modern Minimal", "name_ar": "بساطة عصرية",
        "description": "White canvas, black type, light rules.",
        "description_ar": "خلفية بيضاء، خطوط سوداء، وتفاصيل خفيفة.",
        "tokens": {"colors": {"primary": "#111111", "bg": "#FFFFFF", "surface": "#F6F6F6", "text": "#111111", "muted": "#666666"}, "font": "sans", "radius": "4px", "spacing": "lg"},
    },
    "high_conversion": {
        "name": "High Conversion", "name_ar": "تحويل مرتفع",
        "description": "Bold CTA colors, urgency blocks, social proof first.",
        "description_ar": "ألوان بارزة للأزرار، كتل إلحاح، وإثبات اجتماعي في المقدمة.",
        "tokens": {"colors": {"primary": "#E63946", "bg": "#FFFFFF", "surface": "#FFF1F2", "text": "#1D1D1D", "muted": "#6B7280"}, "font": "sans", "radius": "12px", "spacing": "md"},
    },
    "modern_store": {
        "name": "Modern Store", "name_ar": "متجر عصري",
        "description": "Balanced grid storefront with green accents.",
        "description_ar": "واجهة متجر متوازنة بلمسات خضراء.",
        "tokens": {"colors": {"primary": "#0F766E", "bg": "#FFFFFF", "surface": "#F0FDFA", "text": "#111827", "muted": "#6B7280"}, "font": "sans", "radius": "8px", "spacing": "md"},
    },
    "hybrid": {
        "name": "Hybrid", "name_ar": "هجين",
        "description": "Storefront plus landing sections in one page.",
        "description_ar": "متجر مع أقسام صفحة هبوط في صفحة واحدة.",
        "tokens": {"colors": {"primary": "#2563EB", "bg": "#FFFFFF", "surface": "#EFF6FF", "text": "#0F172A", "muted": "#64748B"}, "font": "sans", "radius": "10px", "spacing": "lg"},
    },
}
TEMPLATE_CODES = list(TEMPLATES.keys())


def get_design(store):
    design, _ = StoreDesign.objects.get_or_create(store=store, defaults={"template": "modern_store", "tokens": TEMPLATES["modern_store"]["tokens"]})
    return design


def apply_template(store, template, user=None):
    if template not in TEMPLATES:
        raise exceptions.ValidationError({"template": ["Unknown template."]})
    design = get_design(store)
    design.template = template
    # Switching a template only changes presentation tokens; content, pages, products and orders are untouched.
    design.tokens = dict(TEMPLATES[template]["tokens"])
    if user is not None:
        design.updated_by = user
    design.save()
    return design


def _next_version(page):
    last = page.versions.aggregate(m=Max("version"))["m"] or 0
    return last + 1


def save_draft(page, *, content, settings, custom_html, custom_css, user, note=""):
    with transaction.atomic():
        version = StorePageVersion.objects.create(
            page=page, version=_next_version(page), content=content, settings=settings,
            custom_html=custom_html, custom_css=custom_css, note=note[:200], created_by=user,
        )
        page.draft_content = content
        page.draft_settings = settings
        page.custom_html = custom_html
        page.custom_css = custom_css
        page.updated_by = user
        page.save()
    return version


def _version_snapshot(version):
    return {
        "version": version.version, "content": version.content, "settings": version.settings,
        "custom_html": version.custom_html, "custom_css": version.custom_css,
    }


def latest_draft_as_version(page, user):
    """Returns a version holding the current draft; creates one if the draft is ahead of history."""
    latest = page.versions.order_by("-version").first()
    current = {"content": page.draft_content, "settings": page.draft_settings, "custom_html": page.custom_html, "custom_css": page.custom_css}
    if latest is not None and _snapshot_matches(latest, current):
        return latest
    return StorePageVersion.objects.create(page=page, version=_next_version(page), created_by=user, **current)


def _snapshot_matches(version, current):
    return (
        version.content == current["content"] and version.settings == current["settings"]
        and version.custom_html == current["custom_html"] and version.custom_css == current["custom_css"]
    )


def _membership_role(user, store):
    m = Membership.objects.filter(user=user, merchant=store.merchant, is_active=True).order_by("-id").first()
    return m.role if m else None


def publish_now(page, version):
    version.published_at = timezone.now()
    version.save(update_fields=["published_at", "updated_at"])
    page.published_version = version
    page.pending_version = None
    page.status = "published"
    page.published_at = version.published_at
    page.publish_requested_by = None
    page.publish_requested_at = None
    page.save()
    return page


def request_publish(page, user):
    """Publish a page: owner or auto-publish stores go live immediately, others await owner approval."""
    from apps.owner.services import enforce_feature

    enforce_feature(page.store.merchant, "funnels_enabled")
    design = get_design(page.store)
    version = latest_draft_as_version(page, user)
    if design.auto_publish or _membership_role(user, page.store) == "owner":
        return publish_now(page, version), False
    page.pending_version = version
    page.publish_requested_by = user
    page.publish_requested_at = timezone.now()
    page.save()
    return page, True


def approve_publish(page, user):
    if _membership_role(user, page.store) != "owner":
        raise exceptions.PermissionDenied()
    if page.pending_version is None:
        raise exceptions.ValidationError({"detail": ["No publish request is pending."]})
    return publish_now(page, page.pending_version)


def reject_publish(page, user):
    if _membership_role(user, page.store) != "owner":
        raise exceptions.PermissionDenied()
    if page.pending_version is None:
        raise exceptions.ValidationError({"detail": ["No publish request is pending."]})
    page.pending_version = None
    page.publish_requested_by = None
    page.publish_requested_at = None
    page.save()
    return page


def unpublish(page):
    page.status = "unpublished"
    page.pending_version = None
    page.save()
    return page


def rollback(page, version_number, user):
    """Restore an earlier version as a new draft and publish it through the normal approval flow."""
    version = page.versions.filter(version=version_number).first()
    if version is None:
        raise exceptions.NotFound("Version not found.")
    with transaction.atomic():
        new_version = StorePageVersion.objects.create(
            page=page, version=_next_version(page), content=version.content, settings=version.settings,
            custom_html=version.custom_html, custom_css=version.custom_css, note=f"rollback to v{version.version}", created_by=user,
        )
        page.draft_content = new_version.content
        page.draft_settings = new_version.settings
        page.custom_html = new_version.custom_html
        page.custom_css = new_version.custom_css
        page.updated_by = user
        page.save()
    design = get_design(page.store)
    if design.auto_publish or _membership_role(user, page.store) == "owner":
        return publish_now(page, new_version), False
    page.pending_version = new_version
    page.publish_requested_by = user
    page.publish_requested_at = timezone.now()
    page.save()
    return page, True


def public_render(page):
    version = page.published_version
    if page.status != "published" or version is None:
        return None
    design = get_design(page.store)
    product = page.product
    shipping_overrides = dict(design.shipping_overrides or {})
    shipping_overrides.update(page.shipping_overrides or {})
    from apps.marketing.services import public_tracking_config

    return {
        "store": {"id": page.store_id, "name": page.store.name, "slug": page.store.slug, "currency": page.store.currency},
        "tracking": public_tracking_config(page.store),
        "page": {
            "id": page.id, "slug": page.slug, "title": page.title, "kind": page.kind, "version": version.version,
            "seo": {"title": version.settings.get("title") or page.title, "description": version.settings.get("description", ""), "og_image": version.settings.get("og_image", ""), "noindex": bool(version.settings.get("noindex", False))},
            "noindex": bool(version.settings.get("noindex", False)),
        },
        "template": design.template,
        "tokens": design.tokens,
        "content": {"blocks": version.content.get("blocks", []), "settings": version.settings},
        "blocks": version.content.get("blocks", []),
        "settings": version.settings,
        "custom_html": version.custom_html,
        "custom_css": version.custom_css,
        "shipping_overrides": shipping_overrides,
        "link": {
            "product": {"id": product.id, "name": product.name, "slug": product.slug} if product and product.status == "active" else None,
            "variant_id": page.variant_id or None,
            "offer_code": page.offer_code or None,
        },
    }


def page_admin_data(page):
    return {
        "id": page.id, "slug": page.slug, "title": page.title, "kind": page.kind, "status": page.status,
        "draft_content": page.draft_content, "draft_settings": page.draft_settings,
        "custom_html": page.custom_html, "custom_css": page.custom_css,
        "product": page.product_id, "variant_id": page.variant_id, "offer_code": page.offer_code,
        "shipping_overrides": page.shipping_overrides,
        "published_version": page.published_version.version if page.published_version_id else None,
        "pending_version": page.pending_version.version if page.pending_version_id else None,
        "publish_requested_by": page.publish_requested_by_id, "publish_requested_at": page.publish_requested_at,
        "published_at": page.published_at, "updated_at": page.updated_at,
    }


def resolve_store_from_host(host):
    host = (host or "").split(":")[0].lower().strip(".")
    if not host:
        return None
    domain = StoreDomain.objects.select_related("store").filter(hostname=host, verified_at__isnull=False, store__is_active=True).first()
    if domain:
        return domain.store
    from django.conf import settings
    base = getattr(settings, "STOREFRONT_BASE_DOMAIN", "").lower()
    if base and host.endswith("." + base):
        slug = host[: -(len(base) + 1)]
        if slug and "." not in slug:
            from apps.accounts.models import Store
            return Store.objects.filter(slug=slug, is_active=True).first()
    return None
