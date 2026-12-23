from django.conf import settings
from django.db.models import Max
from django.http import HttpResponse
from django.utils.html import escape
from rest_framework import exceptions
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Membership, Store
from apps.accounts.services import log_audit
from apps.catalog.models import Product
from apps.storefront import sanitizer, services
from apps.storefront.models import StoreDomain, StorePage, StorePageVersion
from common.access import get_store_access

PAGE_FIELDS = {"title", "kind", "slug", "content", "settings", "custom_html", "custom_css", "product", "variant_id", "offer_code", "shipping_overrides", "note"}


def _reject_unknown(data, allowed):
    unknown = set(data.keys()) - allowed
    if unknown:
        raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})


def _parse_page_input(data, partial=False):
    out = {}
    if "title" in data:
        title = str(data.get("title") or "").strip()
        if not title:
            raise exceptions.ValidationError({"title": ["A title is required."]})
        out["title"] = title[:150]
    elif not partial:
        raise exceptions.ValidationError({"title": ["A title is required."]})
    if "kind" in data:
        if data["kind"] not in {k for k, _ in StorePage.KIND_CHOICES}:
            raise exceptions.ValidationError({"kind": ["Unknown page kind."]})
        out["kind"] = data["kind"]
    if "slug" in data:
        slug = str(data.get("slug") or "").strip().lower()
        if not slug:
            raise exceptions.ValidationError({"slug": ["A slug is required."]})
        out["slug"] = slug[:100]
    if "content" in data:
        content = data.get("content")
        if isinstance(content, list):
            content = {"blocks": content}
        if content is not None and not isinstance(content, dict):
            raise exceptions.ValidationError({"content": ["Content must be an object or list of blocks."]})
        content = content or {}
        _reject_unknown(content, {"blocks"})
        out["content"] = {"blocks": sanitizer.validate_blocks(content.get("blocks", []), "content.blocks")}
    if "settings" in data:
        out["settings"] = sanitizer.sanitize_page_settings(data.get("settings"))
    if "custom_html" in data:
        out["custom_html"] = sanitizer.sanitize_html(data.get("custom_html"))
    if "custom_css" in data:
        out["custom_css"] = sanitizer.sanitize_css(data.get("custom_css"))
    if "product" in data:
        out["product_id"] = data.get("product")
    if "variant_id" in data:
        out["variant_id"] = str(data.get("variant_id") or "")[:64]
    if "offer_code" in data:
        out["offer_code"] = str(data.get("offer_code") or "").strip().lower()[:40]
    if "shipping_overrides" in data:
        so = data.get("shipping_overrides") or {}
        if not isinstance(so, dict):
            raise exceptions.ValidationError({"shipping_overrides": ["Must be an object."]})
        out["shipping_overrides"] = so
    if "note" in data:
        out["note"] = str(data.get("note") or "")[:200]
    return out


class StoreDesignView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "funnels.read")
        design = services.get_design(store)
        return Response({
            "template": design.template, "tokens": design.tokens, "content": design.content,
            "shipping_overrides": design.shipping_overrides, "auto_publish": design.auto_publish,
            "templates": [{"code": code, **meta} for code, meta in services.TEMPLATES.items()],
            "updated_at": design.updated_at,
        })

    def patch(self, request, store_id):
        store, membership = get_store_access(request, store_id, "funnels.write")
        data = request.data if isinstance(request.data, dict) else {}
        _reject_unknown(data, {"template", "tokens", "content", "shipping_overrides", "auto_publish"})
        design = services.get_design(store)
        before = {"template": design.template, "auto_publish": design.auto_publish}
        if "template" in data:
            design = services.apply_template(store, data["template"], user=request.user)
        if "tokens" in data:
            tokens = data["tokens"] or {}
            if not isinstance(tokens, dict):
                raise exceptions.ValidationError({"tokens": ["Must be an object."]})
            tokens = dict(tokens)
            tokens.pop("custom_css", None)
            tokens.pop("script", None)
            design.tokens = tokens
        if "content" in data:
            content = data["content"] or {}
            if not isinstance(content, dict):
                raise exceptions.ValidationError({"content": ["Must be an object."]})
            if isinstance(content.get("blocks"), list):
                content = {**content, "blocks": sanitizer.validate_blocks(content["blocks"], "content.blocks")}
            for key in ("hero_html", "announcement_html"):
                if isinstance(content.get(key), str):
                    content[key] = sanitizer.sanitize_html(content[key])
            design.content = content
        if "shipping_overrides" in data:
            so = data["shipping_overrides"] or {}
            if not isinstance(so, dict):
                raise exceptions.ValidationError({"shipping_overrides": ["Must be an object."]})
            design.shipping_overrides = so
        if "auto_publish" in data:
            if not isinstance(data["auto_publish"], bool):
                raise exceptions.ValidationError({"auto_publish": ["Must be a boolean."]})
            if data["auto_publish"] and membership.role != "owner":
                raise exceptions.PermissionDenied("Only the store owner can enable automatic publishing.")
            design.auto_publish = data["auto_publish"]
        design.updated_by = request.user
        design.save()
        log_audit(request, store, "storefront.design_updated", design, before=before, after={"template": design.template, "auto_publish": design.auto_publish})
        return Response({"template": design.template, "tokens": design.tokens, "content": design.content, "shipping_overrides": design.shipping_overrides, "auto_publish": design.auto_publish, "templates": [{"code": code, **meta} for code, meta in services.TEMPLATES.items()], "updated_at": design.updated_at})


class StorePageListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "funnels.read")
        qs = StorePage.objects.filter(store=store).select_related("published_version", "pending_version").order_by("-updated_at")
        return Response([services.page_admin_data(p) for p in qs])

    def post(self, request, store_id):
        store, membership = get_store_access(request, store_id, "funnels.write")
        data = request.data if isinstance(request.data, dict) else {}
        _reject_unknown(data, PAGE_FIELDS | {"slug"})
        parsed = _parse_page_input(data)
        slug = parsed.pop("slug", None) or f"page-{StorePage.objects.filter(store=store).count() + 1}"
        if StorePage.objects.filter(store=store, slug=slug).exists():
            raise services.exceptions.ValidationError({"slug": ["Page slug already exists."]})
        product = None
        if parsed.get("product_id"):
            product = Product.objects.filter(pk=parsed["product_id"], store=store).first()
            if product is None:
                raise exceptions.ValidationError({"product": ["Unknown product."]})
        with services.transaction.atomic():
            page = StorePage.objects.create(
                store=store, slug=slug, title=parsed["title"], kind=parsed.get("kind", "landing"),
                draft_content=parsed.get("content", {"blocks": []}), draft_settings=parsed.get("settings", {}),
                custom_html=parsed.get("custom_html", ""), custom_css=parsed.get("custom_css", ""),
                product=product, variant_id=parsed.get("variant_id", ""), offer_code=parsed.get("offer_code", ""),
                shipping_overrides=parsed.get("shipping_overrides", {}), updated_by=request.user,
            )
            services.save_draft(
                page, content=page.draft_content, settings=page.draft_settings, custom_html=page.custom_html,
                custom_css=page.custom_css, user=request.user, note=parsed.get("note", "initial draft"),
            )
        log_audit(request, store, "storefront.page_created", page, after={"slug": page.slug, "kind": page.kind})
        page.refresh_from_db()
        return Response(services.page_admin_data(page), status=201)


class StorePageDetailView(APIView):
    def _get(self, store, page_id):
        page = StorePage.objects.select_related("published_version", "pending_version").filter(store=store, pk=page_id).first()
        if page is None:
            raise exceptions.NotFound()
        return page

    def get(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.read")
        page = self._get(store, page_id)
        body = services.page_admin_data(page)
        body["versions"] = [
            {"version": v.version, "note": v.note, "published_at": v.published_at, "created_by": v.created_by_id, "created_at": v.created_at}
            for v in page.versions.order_by("-version")[:50]
        ]
        return Response(body)

    def patch(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        page = self._get(store, page_id)
        data = request.data if isinstance(request.data, dict) else {}
        _reject_unknown(data, PAGE_FIELDS)
        parsed = _parse_page_input(data, partial=True)
        if "slug" in parsed and StorePage.objects.filter(store=store, slug=parsed["slug"]).exclude(pk=page.id).exists():
            raise exceptions.ValidationError({"slug": ["Page slug already exists."]})
        if "product_id" in parsed and parsed["product_id"]:
            if Product.objects.filter(pk=parsed["product_id"], store=store).first() is None:
                raise exceptions.ValidationError({"product": ["Unknown product."]})
        changes = {}
        for key in ("title", "kind", "slug", "variant_id", "offer_code", "shipping_overrides"):
            if key in parsed:
                changes[key] = parsed[key]
        if "product_id" in parsed:
            changes["product_id"] = parsed["product_id"]
        if "content" in parsed:
            changes["draft_content"] = parsed["content"]
        if "settings" in parsed:
            changes["draft_settings"] = parsed["settings"]
        if "custom_html" in parsed:
            changes["custom_html"] = parsed["custom_html"]
        if "custom_css" in parsed:
            changes["custom_css"] = parsed["custom_css"]
        changes["updated_by"] = request.user
        with services.transaction.atomic():
            for k, v in changes.items():
                setattr(page, k, v)
            page.save()
            if any(k in parsed for k in ("content", "settings", "custom_html", "custom_css")):
                services.save_draft(
                    page, content=page.draft_content, settings=page.draft_settings, custom_html=page.custom_html,
                    custom_css=page.custom_css, user=request.user, note=parsed.get("note", "draft update"),
                )
        log_audit(request, store, "storefront.page_updated", page, after={"slug": page.slug})
        page.refresh_from_db()
        return Response(services.page_admin_data(page))

    def delete(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        page = self._get(store, page_id)
        if page.status == "published":
            raise exceptions.ValidationError({"detail": ["Unpublish the page before deleting it."]})
        slug = page.slug
        page.delete()
        log_audit(request, store, "storefront.page_deleted", None, before={"slug": slug})
        return Response(status=204)


class StorePagePublishView(APIView):
    def post(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        page = StorePage.objects.select_related("published_version", "pending_version").filter(store=store, pk=page_id).first()
        if page is None:
            raise exceptions.NotFound()
        data = request.data if isinstance(request.data, dict) else {}
        _reject_unknown(data, {"note"})
        if data.get("note"):
            page.versions.filter(version=page.versions.aggregate(m=Max("version"))["m"]).update(note=str(data["note"])[:200])
        page, pending = services.request_publish(page, request.user)
        log_audit(request, store, "storefront.publish_requested" if pending else "storefront.published", page, after={"status": page.status, "pending": pending})
        return Response({**services.page_admin_data(page), "approval_required": pending}, status=202 if pending else 200)


class StorePageApprovePublishView(APIView):
    def post(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        page = StorePage.objects.select_related("published_version", "pending_version").filter(store=store, pk=page_id).first()
        if page is None:
            raise exceptions.NotFound()
        page = services.approve_publish(page, request.user)
        log_audit(request, store, "storefront.publish_approved", page, after={"status": page.status})
        return Response(services.page_admin_data(page))

    def delete(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        page = StorePage.objects.select_related("pending_version").filter(store=store, pk=page_id).first()
        if page is None:
            raise exceptions.NotFound()
        page = services.reject_publish(page, request.user)
        log_audit(request, store, "storefront.publish_rejected", page)
        return Response(services.page_admin_data(page))


class StorePageUnpublishView(APIView):
    def post(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        page = StorePage.objects.select_related("published_version").filter(store=store, pk=page_id).first()
        if page is None:
            raise exceptions.NotFound()
        services.unpublish(page)
        log_audit(request, store, "storefront.unpublished", page)
        return Response(services.page_admin_data(page))


class StorePageVersionsView(APIView):
    def get(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.read")
        page = StorePage.objects.filter(store=store, pk=page_id).first()
        if page is None:
            raise exceptions.NotFound()
        return Response([
            {"version": v.version, "note": v.note, "content": v.content, "settings": v.settings, "custom_html": v.custom_html,
             "custom_css": v.custom_css, "published_at": v.published_at, "created_by": v.created_by_id, "created_at": v.created_at}
            for v in page.versions.order_by("-version")[:50]
        ])


class StorePageRollbackView(APIView):
    def post(self, request, store_id, page_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        page = StorePage.objects.select_related("published_version", "pending_version").filter(store=store, pk=page_id).first()
        if page is None:
            raise exceptions.NotFound()
        data = request.data if isinstance(request.data, dict) else {}
        _reject_unknown(data, {"version"})
        try:
            version = int(data.get("version"))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"version": ["Version number is required."]}) from exc
        page, pending = services.rollback(page, version, request.user)
        log_audit(request, store, "storefront.rollback", page, after={"version": version, "pending": pending})
        return Response({**services.page_admin_data(page), "approval_required": pending}, status=202 if pending else 200)


class StoreDomainListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "funnels.read")
        base = getattr(settings, "STOREFRONT_BASE_DOMAIN", "")
        return Response({
            "subdomain": f"{store.slug}.{base}" if base else f"{store.slug}",
            "domains": [{"id": d.id, "hostname": d.hostname, "is_primary": d.is_primary, "verified_at": d.verified_at, "verification_token": d.verification_token} for d in StoreDomain.objects.filter(store=store).order_by("id")],
        })

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        import re, secrets
        data = request.data if isinstance(request.data, dict) else {}
        _reject_unknown(data, {"hostname"})
        hostname = str(data.get("hostname") or "").strip().lower().rstrip(".")
        if not hostname or len(hostname) > 253 or not re.match(r"^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$", hostname):
            raise exceptions.ValidationError({"hostname": ["A valid domain name is required."]})
        if StoreDomain.objects.filter(hostname=hostname).exists():
            raise exceptions.ValidationError({"hostname": ["Domain is already registered."]})
        domain = StoreDomain.objects.create(store=store, hostname=hostname, verification_token=secrets.token_urlsafe(24), is_primary=False)
        log_audit(request, store, "storefront.domain_added", domain, after={"hostname": hostname})
        return Response({"id": domain.id, "hostname": domain.hostname, "is_primary": False, "verified_at": None, "verification_token": domain.verification_token, "dns_record": {"type": "TXT", "name": f"_tijara-verify.{hostname}", "value": domain.verification_token}}, status=201)


class StoreDomainDetailView(APIView):
    def delete(self, request, store_id, domain_id):
        store, _ = get_store_access(request, store_id, "funnels.write")
        domain = StoreDomain.objects.filter(store=store, pk=domain_id).first()
        if domain is None:
            raise exceptions.NotFound()
        domain.delete()
        log_audit(request, store, "storefront.domain_removed", None, before={"id": domain_id})
        return Response(status=204)


# --- Public storefront ------------------------------------------------------

def _render_blocks_html(blocks):
    parts = []
    for block in blocks:
        props = block.get("props") or {}
        btype = block.get("type")
        if btype == "hero":
            img = f'<img src="{escape(props.get("image_url", ""))}" alt="">' if props.get("image_url") else ""
            parts.append(f'<section class="tj-hero"><h1>{escape(props.get("heading", ""))}</h1><p>{escape(props.get("subheading", ""))}</p>{img}</section>')
        elif btype == "heading":
            level = min(max(int(props.get("level", 2) or 2), 1), 4)
            parts.append(f'<h{level} class="tj-heading">{escape(props.get("text", ""))}</h{level}>')
        elif btype == "text":
            parts.append(f'<div class="tj-text">{sanitizer.sanitize_html(props.get("html", ""))}</div>')
        elif btype == "image" and props.get("url"):
            parts.append(f'<figure class="tj-image"><img src="{escape(props["url"])}" alt="{escape(props.get("alt", ""))}"><figcaption>{escape(props.get("caption", ""))}</figcaption></figure>')
        elif btype == "product_card" and props.get("product_id"):
            parts.append(f'<div class="tj-product-card" data-product-id="{int(props["product_id"])}"></div>')
        elif btype == "cta" and props.get("label"):
            parts.append(f'<a class="tj-cta" href="{escape(props.get("href") or "#")}">{escape(props["label"])}</a>')
        elif btype == "shipping_info":
            items = "".join(f"<li>{escape(str(i))}</li>" for i in (props.get("items") or []))
            parts.append(f'<section class="tj-shipping"><h3>{escape(props.get("title", ""))}</h3><ul>{items}</ul></section>')
    return "".join(parts)


def _public_page(request, slug, page_slug):
    store = Store.objects.filter(slug=slug, is_active=True).first()
    if store is None:
        return None
    page = StorePage.objects.select_related("published_version", "product", "store").filter(store=store, slug=page_slug, status="published").first()
    if page is None:
        return None
    return services.public_render(page)


class PublicPageView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug, page_slug):
        data = _public_page(request, slug, page_slug)
        if data is None:
            raise exceptions.NotFound()
        return Response(data)


class PublicPageHtmlView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug, page_slug):
        data = _public_page(request, slug, page_slug)
        if data is None:
            raise exceptions.NotFound()
        blocks_html = _render_blocks_html(data["blocks"])
        product = data["link"]["product"]
        product_html = f'<div class="tj-product-card" data-product-slug="{escape(product["slug"])}">{escape(product["name"])}</div>' if product else ""
        html = (
            '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
            f'<title>{escape(data["page"]["seo"]["title"])}</title>'
            "<style>body{margin:0;font-family:system-ui,sans-serif}" + sanitizer.sanitize_css(data["custom_css"]) + "</style>"
            '</head><body><div class="tj-page" data-template="' + escape(data["template"]) + '">'
            + blocks_html + product_html
            + '<div class="tj-custom">' + sanitizer.sanitize_html(data["custom_html"]) + "</div>"
            + "</div></body></html>"
        )
        response = HttpResponse(html, content_type="text/html; charset=utf-8")
        response["Content-Security-Policy"] = "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'none'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = response["Content-Security-Policy"]
        if data["page"]["noindex"]:
            response["X-Robots-Tag"] = "noindex"
        return response


class PublicCurrentStoreView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        store = services.resolve_store_from_host(request.get_host())
        if store is None:
            raise exceptions.NotFound()
        design = services.get_design(store)
        return Response({"store": {"id": store.id, "name": store.name, "slug": store.slug}, "template": design.template, "tokens": design.tokens})
