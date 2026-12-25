from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import exceptions, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.services import log_audit, unique_slug
from apps.catalog.models import Cart, Category, Coupon, Product, ProductVariant
from apps.catalog.serializers import (
    CategorySerializer, CouponSerializer, ProductMediaSerializer, ProductMediaUploadSerializer,
    ProductSerializer, VariantSerializer, DigitalAssetUploadSerializer,
)
from apps.catalog.services import (
    add_cart_item, apply_cart_coupon, cart_payload, create_product_media, public_product_payload,
    recalculate_cart, set_digital_asset, snapshot_price, update_cart_item,
)
from apps.marketing.services import public_tracking_config
from common.access import get_store_access
from common.errors import error_response
from common.pagination import StandardCursorPagination


class StoreScopedMixin:
    def access(self, request, perm):
        return get_store_access(request, self.kwargs["store_id"], perm)


class CategoryListCreateView(StoreScopedMixin, APIView):
    def get(self, request, store_id):
        store, _ = self.access(request, "catalog.read")
        qs = Category.objects.filter(store=store).order_by("position", "id")
        return Response(CategorySerializer(qs, many=True).data)

    def post(self, request, store_id):
        store, _ = self.access(request, "catalog.write")
        s = CategorySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        parent = s.validated_data.get("parent")
        if parent is not None and parent.store_id != store.id:
            return error_response("validation_error", "Parent category must belong to this store.", 400)
        slug = s.validated_data.get("slug") or unique_slug(Category, s.validated_data["name"], 80, Category.objects.filter(store=store))
        if Category.objects.filter(store=store, slug=slug).exists():
            return error_response("conflict", "Category slug already exists.", 409)
        with transaction.atomic():
            cat = s.save(store=store, slug=slug)
            log_audit(request, store, "category.created", cat, after={"name": cat.name, "slug": cat.slug})
        return Response(CategorySerializer(cat).data, status=201)


class CategoryDetailView(StoreScopedMixin, APIView):
    def get_object(self, store, pk):
        cat = Category.objects.filter(pk=pk, store=store).first()
        if cat is None:
            raise exceptions.NotFound()
        return cat

    def get(self, request, store_id, category_id):
        store, _ = self.access(request, "catalog.read")
        return Response(CategorySerializer(self.get_object(store, category_id)).data)

    def patch(self, request, store_id, category_id):
        store, _ = self.access(request, "catalog.write")
        cat = self.get_object(store, category_id)
        s = CategorySerializer(cat, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        parent = s.validated_data.get("parent")
        if parent is not None and (parent.store_id != store.id or parent.pk == cat.pk):
            return error_response("validation_error", "Invalid parent category.", 400)
        before = {"name": cat.name, "slug": cat.slug, "is_active": cat.is_active}
        cat = s.save()
        log_audit(request, store, "category.updated", cat, before=before, after={"name": cat.name, "slug": cat.slug, "is_active": cat.is_active})
        return Response(CategorySerializer(cat).data)

    def delete(self, request, store_id, category_id):
        store, _ = self.access(request, "catalog.write")
        cat = self.get_object(store, category_id)
        log_audit(request, store, "category.deleted", cat, before={"name": cat.name})
        cat.delete()
        return Response(status=204)


class ProductListCreateView(StoreScopedMixin, APIView):
    def get(self, request, store_id):
        store, _ = self.access(request, "catalog.read")
        qs = Product.objects.filter(store=store).select_related("category").prefetch_related("variants", "options__values", "media", "bundle_items")
        status_filter = request.query_params.get("status")
        kind = request.query_params.get("kind")
        q = request.query_params.get("q")
        if status_filter:
            qs = qs.filter(status=status_filter)
        if kind:
            qs = qs.filter(kind=kind)
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(slug__icontains=q))
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(ProductSerializer(page, many=True).data)

    def post(self, request, store_id):
        store, _ = self.access(request, "catalog.write")
        from apps.owner.services import enforce_limit
        enforce_limit(store.merchant, "products", Product.objects.filter(store__merchant=store.merchant).count())
        s = ProductSerializer(data=request.data, context={"request": request, "store": store})
        s.is_valid(raise_exception=True)
        try:
            product = s.save()
        except exceptions.ValidationError as exc:
            raise exc
        log_audit(request, store, "product.created", product, after={"name": product.name, "price": str(product.price)})
        return Response(ProductSerializer(product).data, status=201)


class ProductDetailView(StoreScopedMixin, APIView):
    def get_object(self, store, pk):
        product = Product.objects.filter(pk=pk, store=store).select_related("category").prefetch_related("variants", "options__values", "media", "bundle_items").first()
        if product is None:
            raise exceptions.NotFound()
        return product

    def get(self, request, store_id, product_id):
        store, _ = self.access(request, "catalog.read")
        return Response(ProductSerializer(self.get_object(store, product_id)).data)

    def patch(self, request, store_id, product_id):
        store, _ = self.access(request, "catalog.write")
        product = self.get_object(store, product_id)
        before = {"name": product.name, "price": str(product.price), "status": product.status, "kind": product.kind}
        s = ProductSerializer(product, data=request.data, partial=True, context={"request": request, "store": store})
        s.is_valid(raise_exception=True)
        product = s.save()
        log_audit(request, store, "product.updated", product, before=before, after={"name": product.name, "price": str(product.price), "status": product.status})
        return Response(ProductSerializer(product).data)

    def delete(self, request, store_id, product_id):
        store, _ = self.access(request, "catalog.write")
        product = self.get_object(store, product_id)
        if product.bundle_items.exists() or product.used_in_bundles.exists():
            return error_response("conflict", "Product is part of a bundle and cannot be deleted.", 409)
        log_audit(request, store, "product.deleted", product, before={"name": product.name})
        product.delete()
        return Response(status=204)


class ProductVariantCreateView(StoreScopedMixin, APIView):
    def post(self, request, store_id, product_id):
        store, _ = self.access(request, "catalog.write")
        product = Product.objects.filter(pk=product_id, store=store).first()
        if product is None:
            raise exceptions.NotFound()
        data = request.data.copy()
        if not data.get("name"):
            data["name"] = "Default"
        if not data.get("sku"):
            base = f"{product.slug}-{str(data.get('name', 'default')).lower().replace(' ', '-')}"[:70]
            i = 2
            sku = base
            while product.variants.filter(sku=sku).exists():
                sku = f"{base}-{i}"
                i += 1
            data["sku"] = sku
        s = VariantSerializer(data=data)
        s.is_valid(raise_exception=True)
        if product.variants.filter(sku=s.validated_data["sku"]).exists():
            return error_response("conflict", "Variant SKU already exists for this product.", 409)
        variant = s.save(product=product)
        snapshot_price(product, variant, source="variant_created")
        log_audit(request, store, "variant.created", product, after={"variant_id": variant.id, "sku": variant.sku})
        return Response(VariantSerializer(variant).data, status=201)


class VariantDetailView(StoreScopedMixin, APIView):
    def get_variant(self, store, product_id, variant_id):
        variant = ProductVariant.objects.filter(pk=variant_id, product_id=product_id, product__store=store).select_related("product").first()
        if variant is None:
            raise exceptions.NotFound()
        return variant

    def patch(self, request, store_id, product_id, variant_id):
        store, _ = self.access(request, "catalog.write")
        variant = self.get_variant(store, product_id, variant_id)
        s = VariantSerializer(variant, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        variant = s.save()
        snapshot_price(variant.product, variant, source="variant_updated")
        log_audit(request, store, "variant.updated", variant.product, after={"variant_id": variant.id, "price_override": str(variant.price_override)})
        return Response(VariantSerializer(variant).data)

    def delete(self, request, store_id, product_id, variant_id):
        store, _ = self.access(request, "catalog.write")
        variant = self.get_variant(store, product_id, variant_id)
        if variant.product.variants.count() <= 1 and variant.product.kind == "variable":
            return error_response("conflict", "Variable product must keep at least one variant.", 409)
        log_audit(request, store, "variant.deleted", variant.product, before={"variant_id": variant.id, "sku": variant.sku})
        variant.delete()
        return Response(status=204)


class ProductMediaUploadView(StoreScopedMixin, APIView):
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request, store_id, product_id):
        from apps.catalog.models import ProductMedia
        from apps.catalog.services import create_product_media_url

        store, _ = self.access(request, "catalog.write")
        product = Product.objects.filter(pk=product_id, store=store).first()
        if product is None:
            raise exceptions.NotFound()
        s = ProductMediaUploadSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        alt = s.validated_data.get("alt", "")
        if s.validated_data.get("file"):
            media = create_product_media(product, s.validated_data["file"], alt)
        else:
            media = create_product_media_url(product, s.validated_data["url"], alt, s.validated_data.get("kind"))
        log_audit(request, store, "product.media_added", product, after={"media_id": media.id, "kind": media.kind, "checksum": media.checksum})
        return Response(ProductMediaSerializer(media).data, status=201)


class ProductMediaDeleteView(StoreScopedMixin, APIView):
    def delete(self, request, store_id, product_id, media_id):
        from apps.catalog.models import ProductMedia

        store, _ = self.access(request, "catalog.write")
        media = ProductMedia.objects.filter(pk=media_id, product_id=product_id, product__store=store).first()
        if media is None:
            raise exceptions.NotFound()
        if media.file:
            media.file.delete(save=False)
        log_audit(request, store, "product.media_deleted", media.product, before={"media_id": media.id, "kind": media.kind})
        media.delete()
        return Response(status=204)


class DigitalAssetUploadView(StoreScopedMixin, APIView):
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, store_id, product_id):
        store, _ = self.access(request, "catalog.write")
        product = Product.objects.filter(pk=product_id, store=store).first()
        if product is None:
            raise exceptions.NotFound()
        s = DigitalAssetUploadSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        asset = set_digital_asset(product, s.validated_data["file"])
        log_audit(request, store, "digital_asset.uploaded", product, after={"sha256": asset.sha256, "size": asset.size})
        return Response({"id": asset.id, "original_filename": asset.original_filename, "size": asset.size, "sha256": asset.sha256}, status=201)


class CouponListCreateView(StoreScopedMixin, APIView):
    def get(self, request, store_id):
        store, _ = self.access(request, "catalog.read")
        qs = Coupon.objects.filter(store=store).order_by("-id")
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(CouponSerializer(page, many=True).data)

    def post(self, request, store_id):
        store, _ = self.access(request, "catalog.write")
        s = CouponSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if Coupon.objects.filter(store=store, code=s.validated_data["code"]).exists():
            return error_response("conflict", "Coupon code already exists.", 409)
        coupon = s.save(store=store)
        log_audit(request, store, "coupon.created", coupon, after={"code": coupon.code, "kind": coupon.kind, "value": str(coupon.value)})
        return Response(CouponSerializer(coupon).data, status=201)


class CouponDetailView(StoreScopedMixin, APIView):
    def get_coupon(self, store, pk):
        coupon = Coupon.objects.filter(pk=pk, store=store).first()
        if coupon is None:
            raise exceptions.NotFound()
        return coupon

    def get(self, request, store_id, coupon_id):
        store, _ = self.access(request, "catalog.read")
        return Response(CouponSerializer(self.get_coupon(store, coupon_id)).data)

    def patch(self, request, store_id, coupon_id):
        store, _ = self.access(request, "catalog.write")
        coupon = self.get_coupon(store, coupon_id)
        s = CouponSerializer(coupon, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        coupon = s.save()
        log_audit(request, store, "coupon.updated", coupon, after={"code": coupon.code, "is_active": coupon.is_active})
        return Response(CouponSerializer(coupon).data)

    def delete(self, request, store_id, coupon_id):
        store, _ = self.access(request, "catalog.write")
        coupon = self.get_coupon(store, coupon_id)
        log_audit(request, store, "coupon.deleted", coupon, before={"code": coupon.code})
        coupon.delete()
        return Response(status=204)


class PublicStoreMixin:
    def get_store(self, slug):
        store = get_object_or_404(__import__("apps.accounts.models", fromlist=["Store"]).Store, slug=slug, is_active=True)
        return store


class PublicStorefrontView(PublicStoreMixin, APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug):
        store = self.get_store(slug)
        products = Product.objects.filter(store=store, status="active").select_related("category").prefetch_related("variants", "options__values", "media").order_by("position", "id")
        categories = Category.objects.filter(store=store, is_active=True).order_by("position", "id")
        return Response(
            {
                "store": {
                    "id": store.id,
                    "name": store.name,
                    "slug": store.slug,
                    "currency": store.currency,
                    "tracking": public_tracking_config(store),
                },
                "categories": CategorySerializer(categories, many=True).data,
                "products": [public_product_payload(p) for p in products],
            }
        )


class PublicProductDetailView(PublicStoreMixin, APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug, product_slug):
        store = self.get_store(slug)
        product = Product.objects.filter(store=store, slug=product_slug, status="active").select_related("category").prefetch_related("variants", "options__values", "media").first()
        if product is None:
            raise exceptions.NotFound()
        return Response(public_product_payload(product))


class PublicCartCreateView(PublicStoreMixin, APIView):
    permission_classes = [AllowAny]

    def post(self, request, slug):
        store = self.get_store(slug)
        cart = Cart.objects.create(store=store)
        return Response(cart_payload(cart), status=201)


class PublicCartDetailView(PublicStoreMixin, APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug, token):
        store = self.get_store(slug)
        cart = Cart.objects.filter(store=store, token=token).first()
        if cart is None:
            raise exceptions.NotFound("Cart not found.")
        return Response(cart_payload(cart))


class PublicCartItemsView(PublicStoreMixin, APIView):
    permission_classes = [AllowAny]

    def post(self, request, slug, token):
        store = self.get_store(slug)
        try:
            quantity = int(request.data.get("quantity", 1))
            product_id = int(request.data.get("product_id"))
            variant_id = request.data.get("variant_id")
            variant_id = int(variant_id) if variant_id not in (None, "") else None
            option_value_ids = [int(x) for x in (request.data.get("option_value_ids") or [])]
        except (TypeError, ValueError):
            return error_response("validation_error", "product_id, variant_id, quantity and option_value_ids must be valid.", 400)
        if quantity < 1 or quantity > 1000:
            return error_response("validation_error", "Quantity must be between 1 and 1000.", 400)
        cart = add_cart_item(store, token, product_id, variant_id, quantity, option_value_ids)
        return Response(cart_payload(cart), status=200)


class PublicCartItemDetailView(PublicStoreMixin, APIView):
    permission_classes = [AllowAny]

    def patch(self, request, slug, token, item_id):
        store = self.get_store(slug)
        try:
            quantity = int(request.data.get("quantity", 0))
        except (TypeError, ValueError):
            return error_response("validation_error", "quantity must be an integer.", 400)
        cart = update_cart_item(store, token, item_id, quantity)
        return Response(cart_payload(cart))

    def delete(self, request, slug, token, item_id):
        store = self.get_store(slug)
        cart = update_cart_item(store, token, item_id, 0)
        return Response(cart_payload(cart))


class PublicCartCouponView(PublicStoreMixin, APIView):
    permission_classes = [AllowAny]

    def post(self, request, slug, token):
        store = self.get_store(slug)
        cart = apply_cart_coupon(store, token, request.data.get("code", ""))
        return Response(cart_payload(cart))

    def delete(self, request, slug, token):
        store = self.get_store(slug)
        cart = Cart.objects.filter(store=store, token=token, status="active").first()
        if cart is None:
            raise exceptions.NotFound("Cart not found.")
        cart.coupon = None
        cart.save(update_fields=["coupon", "updated_at"])
        recalculate_cart(cart)
        return Response(cart_payload(cart))
