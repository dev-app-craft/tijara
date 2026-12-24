import hashlib
import re

from django.db import IntegrityError, transaction
from django.db.models import F, Q
from django.http import Http404
from django.utils import timezone
from rest_framework import exceptions
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Store
from apps.accounts.services import log_audit
from apps.catalog.models import Product
from apps.funnels.models import Funnel, FunnelVisit
from apps.funnels.serializers import FunnelSerializer, PublicFunnelSerializer
from apps.funnels.validation import (
    validate_funnel_blocks,
    validate_funnel_css,
    validate_page_config,
    validate_sales_config,
    validate_theme_config,
)
from apps.orders.sheets import schedule_order_row
from apps.owner.services import enforce_feature, enforce_limit
from common.access import get_store_access

FUNNEL_FIELDS = {
    "title", "slug", "product", "status", "sales_config", "page_config",
    "theme_config", "custom_css", "blocks", "thank_you_blocks",
}


def _reject_unknown(data, allowed=FUNNEL_FIELDS):
    unknown = set(data.keys()) - allowed
    if unknown:
        raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})


def _slugify(value):
    value = str(value or "").strip().lower()
    value = re.sub(r"[^a-z0-9\u0600-\u06FF_-]+", "-", value)
    value = re.sub(r"-{2,}", "-", value).strip("-_")
    return value[:100]


def _resolve_product(store, raw):
    if raw in (None, ""):
        return None
    try:
        product_id = int(raw)
    except (TypeError, ValueError):
        raise exceptions.ValidationError({"product": ["Invalid product."]})
    product = Product.objects.filter(pk=product_id, store=store).first()
    if product is None:
        raise exceptions.ValidationError({"product": ["Product not found in this store."]})
    return product


def _check_slug(store, slug, instance=None):
    if not slug:
        raise exceptions.ValidationError({"slug": ["A slug is required."]})
    if not re.match(r"^[a-z0-9\u0600-\u06FF_-]+$", slug):
        raise exceptions.ValidationError({"slug": ["Slug may only contain letters, numbers, dashes and underscores."]})
    qs = Funnel.objects.filter(store=store, slug=slug)
    if instance is not None:
        qs = qs.exclude(pk=instance.pk)
    if qs.exists():
        raise exceptions.ValidationError({"slug": ["A funnel with this slug already exists in the store."]})


def _validate_cross_sell(store, sales_config):
    product_id = sales_config.get("cross_sell_product_id")
    if product_id and not Product.objects.filter(pk=product_id, store=store).exists():
        raise exceptions.ValidationError({"sales_config.cross_sell_product_id": ["Product not found in this store."]})


def _parse_input(store, data, instance=None):
    _reject_unknown(data)
    partial = instance is not None
    out = {}

    if "title" in data or not partial:
        title = str(data.get("title") or "").strip()
        if not title:
            raise exceptions.ValidationError({"title": ["A title is required."]})
        if len(title) > 200:
            raise exceptions.ValidationError({"title": ["Exceeds 200 characters."]})
        out["title"] = title

    if "slug" in data:
        slug = _slugify(data.get("slug"))
        _check_slug(store, slug, instance)
        out["slug"] = slug
    elif not partial:
        slug = _slugify(data.get("title"))
        if not slug:
            raise exceptions.ValidationError({"slug": ["A slug is required."]})
        base = slug
        suffix = 2
        while Funnel.objects.filter(store=store, slug=slug).exists():
            slug = f"{base[:95]}-{suffix}"
            suffix += 1
        out["slug"] = slug

    if "product" in data:
        out["product"] = _resolve_product(store, data.get("product"))
    elif not partial:
        out["product"] = _resolve_product(store, data.get("product_id"))

    if "status" in data:
        status_value = data.get("status")
        if status_value not in ("draft", "published"):
            raise exceptions.ValidationError({"status": ["Must be draft or published."]})
        out["status"] = status_value

    if "sales_config" in data:
        sales = validate_sales_config(data.get("sales_config"))
        _validate_cross_sell(store, sales)
        out["sales_config"] = sales
    elif not partial:
        out["sales_config"] = {}

    if "page_config" in data:
        out["page_config"] = validate_page_config(data.get("page_config"))
    elif not partial:
        out["page_config"] = {}

    if "theme_config" in data:
        out["theme_config"] = validate_theme_config(data.get("theme_config"))
    elif not partial:
        out["theme_config"] = {}

    if "custom_css" in data:
        out["custom_css"] = validate_funnel_css(data.get("custom_css"))
    elif not partial:
        out["custom_css"] = ""

    if "blocks" in data:
        out["blocks"] = validate_funnel_blocks(data.get("blocks"), "blocks")
    elif not partial:
        out["blocks"] = []

    if "thank_you_blocks" in data:
        out["thank_you_blocks"] = validate_funnel_blocks(data.get("thank_you_blocks"), "thank_you_blocks")
    elif not partial:
        out["thank_you_blocks"] = []

    return out


def _client_ip(request):
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "") or ""


def _record_visit(request, funnel, visitor_key=""):
    key = re.sub(r"[^a-zA-Z0-9_-]", "", str(visitor_key or ""))[:64]
    if key and FunnelVisit.objects.filter(funnel=funnel, visitor_key=key).exists():
        return False
    referrer = (request.headers.get("Referer") or "")[:500]
    user_agent = (request.headers.get("User-Agent") or "")[:500]
    ip_hash = hashlib.sha256((_client_ip(request) or "unknown").encode("utf-8")).hexdigest()[:64]
    with transaction.atomic():
        if key:
            _, created = FunnelVisit.objects.get_or_create(
                funnel=funnel, visitor_key=key,
                defaults={"referrer": referrer, "user_agent": user_agent, "ip_hash": ip_hash, "path": request.path[:255]},
            )
        else:
            FunnelVisit.objects.create(
                funnel=funnel, visitor_key="", referrer=referrer, user_agent=user_agent, ip_hash=ip_hash,
                path=request.path[:255],
            )
            created = True
        if created:
            Funnel.objects.filter(pk=funnel.pk).update(visits_count=F("visits_count") + 1)
    return created


class FunnelListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "funnels.read")
        qs = Funnel.objects.filter(store=store).select_related("product", "store")
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(Q(title__icontains=search) | Q(slug__icontains=search) | Q(product__name__icontains=search))
        status_value = (request.query_params.get("status") or "").strip()
        if status_value:
            if status_value not in ("draft", "published"):
                raise exceptions.ValidationError({"status": ["Must be draft or published."]})
            qs = qs.filter(status=status_value)
        product_id = request.query_params.get("product")
        if product_id:
            try:
                qs = qs.filter(product_id=int(product_id))
            except (TypeError, ValueError):
                raise exceptions.ValidationError({"product": ["Invalid product."]})
        return Response(FunnelSerializer(qs, many=True).data)

    def post(self, request, store_id):
        store, membership = get_store_access(request, store_id, "funnels.write")
        data = request.data if isinstance(request.data, dict) else {}
        values = _parse_input(store, data)
        enforce_limit(store.merchant, "funnels", Funnel.objects.filter(store__merchant=store.merchant).count())
        status_value = values.get("status", "draft")
        if status_value == "published":
            get_store_access(request, store_id, "funnels.publish")
            enforce_feature(store.merchant, "funnels_enabled")
        values["store"] = store
        values["created_by"] = request.user
        values["updated_by"] = request.user
        if status_value == "published":
            values["published_at"] = timezone.now()
        try:
            funnel = Funnel.objects.create(**values)
        except IntegrityError:
            raise exceptions.ValidationError({"slug": ["A funnel with this slug already exists in the store."]})
        log_audit(request, store, "funnel.create", funnel, after={"title": funnel.title, "slug": funnel.slug, "status": funnel.status})
        return Response(FunnelSerializer(funnel).data, status=201)


class FunnelDetailView(APIView):
    def _get(self, request, store_id, funnel_id, perm):
        store, _ = get_store_access(request, store_id, perm)
        funnel = Funnel.objects.select_related("product", "store").filter(pk=funnel_id, store=store).first()
        if funnel is None:
            raise exceptions.NotFound()
        return store, funnel

    def get(self, request, store_id, funnel_id):
        _, funnel = self._get(request, store_id, funnel_id, "funnels.read")
        return Response(FunnelSerializer(funnel).data)

    def patch(self, request, store_id, funnel_id):
        store, funnel = self._get(request, store_id, funnel_id, "funnels.write")
        data = request.data if isinstance(request.data, dict) else {}
        values = _parse_input(store, data, instance=funnel)
        if values.get("status") == "published" and funnel.status != "published":
            get_store_access(request, store_id, "funnels.publish")
            enforce_feature(store.merchant, "funnels_enabled")
            values["published_at"] = timezone.now()
        before = {"title": funnel.title, "slug": funnel.slug, "status": funnel.status}
        for key, value in values.items():
            setattr(funnel, key, value)
        funnel.updated_by = request.user
        try:
            funnel.save()
        except IntegrityError:
            raise exceptions.ValidationError({"slug": ["A funnel with this slug already exists in the store."]})
        log_audit(request, store, "funnel.update", funnel, before=before, after={"title": funnel.title, "slug": funnel.slug, "status": funnel.status})
        return Response(FunnelSerializer(funnel).data)

    def delete(self, request, store_id, funnel_id):
        store, funnel = self._get(request, store_id, funnel_id, "funnels.write")
        before = {"title": funnel.title, "slug": funnel.slug, "status": funnel.status}
        log_audit(request, store, "funnel.delete", funnel, before=before)
        funnel.delete()
        return Response(status=204)


class FunnelPublishView(APIView):
    def post(self, request, store_id, funnel_id):
        store, _ = get_store_access(request, store_id, "funnels.publish")
        funnel = Funnel.objects.select_related("product", "store").filter(pk=funnel_id, store=store).first()
        if funnel is None:
            raise exceptions.NotFound()
        enforce_feature(store.merchant, "funnels_enabled")
        if not funnel.blocks:
            raise exceptions.ValidationError({"blocks": ["Add at least one block before publishing."]})
        funnel.publish()
        funnel.updated_by = request.user
        funnel.save(update_fields=["status", "published_at", "updated_by", "updated_at"])
        log_audit(request, store, "funnel.publish", funnel, after={"status": funnel.status})
        return Response(FunnelSerializer(funnel).data)


class FunnelUnpublishView(APIView):
    def post(self, request, store_id, funnel_id):
        store, _ = get_store_access(request, store_id, "funnels.publish")
        funnel = Funnel.objects.select_related("product", "store").filter(pk=funnel_id, store=store).first()
        if funnel is None:
            raise exceptions.NotFound()
        funnel.unpublish()
        funnel.updated_by = request.user
        funnel.save(update_fields=["status", "updated_by", "updated_at"])
        log_audit(request, store, "funnel.unpublish", funnel, after={"status": funnel.status})
        return Response(FunnelSerializer(funnel).data)


def _can_preview(request, store):
    from common.access import get_membership, has_perm

    user = getattr(request, "user", None)
    if user is None or not user.is_authenticated:
        return False
    membership = get_membership(user, store.merchant, store)
    return membership is not None and has_perm(membership.role, "funnels.read")


def _resolve_funnel(request, store_slug, funnel_slug, allow_draft=False):
    store = Store.objects.select_related("merchant").filter(slug=store_slug, is_active=True).first()
    if store is None:
        raise Http404
    funnel = Funnel.objects.select_related("product", "store").filter(store=store, slug=funnel_slug).first()
    if funnel is None:
        raise Http404
    preview = str(request.query_params.get("preview") or "") == "1" and _can_preview(request, store)
    if funnel.status != "published" and not (allow_draft and preview):
        raise Http404
    return funnel, preview


def _published_funnel(store_slug, funnel_slug):
    store = Store.objects.filter(slug=store_slug, is_active=True).first()
    if store is None:
        raise Http404
    funnel = Funnel.objects.select_related("product", "store").filter(store=store, slug=funnel_slug, status="published").first()
    if funnel is None:
        raise Http404
    return funnel


class PublicFunnelView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug, funnel_slug):
        funnel, preview = _resolve_funnel(request, slug, funnel_slug, allow_draft=True)
        visitor_key = request.headers.get("X-Visitor-Id") or request.query_params.get("visitor_id") or ""
        recorded = False if preview else _record_visit(request, funnel, visitor_key)
        funnel.refresh_from_db(fields=["visits_count"])
        data = PublicFunnelSerializer(funnel).data
        data["visit_recorded"] = recorded
        data["preview"] = preview
        return Response(data)


class PublicFunnelOrderView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, slug, funnel_slug):
        import time
        from datetime import timedelta

        from apps.catalog.models import Cart
        from apps.catalog.services import add_cart_item
        from apps.orders.models import Order
        from apps.orders.services import checkout

        funnel = _published_funnel(slug, funnel_slug)
        data = request.data if isinstance(request.data, dict) else {}
        allowed = {
            "customer_name", "phone", "email", "wilaya_code", "commune_code", "address",
            "delivery_method", "customer_note", "quantity", "variant_id", "website",
            "offer_index", "form_opened_at",
        }
        unknown = set(data) - allowed
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        spam = (funnel.page_config or {}).get("spam_protection") or {}
        if spam.get("honeypot", True) and str(data.get("website") or "").strip():
            raise exceptions.ValidationError({"non_field_errors": ["Spam detected."]})
        min_seconds = int(spam.get("min_seconds") or 0)
        if min_seconds > 0:
            try:
                opened_at = float(data.get("form_opened_at"))
            except (TypeError, ValueError):
                raise exceptions.ValidationError({"form_opened_at": ["Form timestamp is required."]})
            if time.time() - opened_at < min_seconds:
                raise exceptions.ValidationError({"non_field_errors": ["Form submitted too quickly."]})
        rate_limit = int(spam.get("rate_limit_per_minute") or 0)
        if rate_limit > 0:
            recent = Order.objects.filter(funnel=funnel, created_at__gte=timezone.now() - timedelta(minutes=1)).count()
            if recent >= rate_limit:
                raise exceptions.Throttled(detail="Too many orders. Please try again shortly.")
        product = funnel.product
        if product is None or product.status != "active":
            raise exceptions.ValidationError({"product": ["Funnel product is not available."]})
        try:
            quantity = int(data.get("quantity", 1))
        except (TypeError, ValueError):
            raise exceptions.ValidationError({"quantity": ["Invalid quantity."]})
        if quantity < 1 or quantity > 20:
            raise exceptions.ValidationError({"quantity": ["Quantity must be between 1 and 20."]})
        variant_id = data.get("variant_id")
        payload = {
            k: data.get(k) for k in (
                "customer_name", "phone", "email", "wilaya_code", "commune_code",
                "address", "delivery_method", "customer_note",
            ) if k in data
        }
        payload["funnel_slug"] = funnel.slug
        if "offer_index" in data:
            payload["offer_index"] = data.get("offer_index")
        with transaction.atomic():
            cart = Cart.objects.create(store=funnel.store)
            add_cart_item(funnel.store, cart.token, product.id, variant_id=variant_id, quantity=quantity)
            order = checkout(funnel.store, cart.token, payload, request=request)
            schedule_order_row(order, funnel)
        funnel.refresh_from_db(fields=["orders_count", "confirmed_orders_count"])
        return Response({
            "id": order.pk,
            "number": order.number,
            "status": order.status,
            "total": str(order.total),
            "shipping_total": str(order.shipping_total),
            "currency": funnel.store.currency,
            "funnel_slug": funnel.slug,
        }, status=201)


class PublicFunnelVisitView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, slug, funnel_slug):
        funnel, preview = _resolve_funnel(request, slug, funnel_slug, allow_draft=True)
        data = request.data if isinstance(request.data, dict) else {}
        visitor_key = request.headers.get("X-Visitor-Id") or data.get("visitor_id") or request.query_params.get("visitor_id") or ""
        recorded = False if preview else _record_visit(request, funnel, visitor_key)
        funnel.refresh_from_db(fields=["visits_count"])
        return Response({"recorded": recorded, "visits_count": funnel.visits_count}, status=201 if recorded else 200)
