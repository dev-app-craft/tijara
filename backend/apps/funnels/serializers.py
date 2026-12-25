from rest_framework import serializers

from apps.funnels.models import Funnel


def _product_summary(product):
    if product is None:
        return None
    image = ""
    first_image = product.media.filter(kind="image").order_by("position", "id").first()
    if first_image is not None:
        image = first_image.url or (first_image.file.url if first_image.file else "")
    return {
        "id": product.id,
        "name": product.name,
        "slug": product.slug,
        "price": str(product.price),
        "image": image,
    }


class FunnelSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product = serializers.SerializerMethodField()
    store_slug = serializers.SerializerMethodField()
    conversion_rate = serializers.SerializerMethodField()
    public_path = serializers.SerializerMethodField()
    visits_count = serializers.IntegerField(read_only=True)
    orders_count = serializers.IntegerField(read_only=True)
    confirmed_orders_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Funnel
        fields = [
            "id", "store", "store_slug", "product", "product_name", "title", "slug", "status",
            "sales_config", "page_config", "theme_config", "custom_css", "blocks", "thank_you_blocks",
            "visits_count", "orders_count", "confirmed_orders_count", "conversion_rate",
            "public_path", "published_at", "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "store", "store_slug", "product_name", "visits_count", "orders_count",
            "confirmed_orders_count", "conversion_rate", "public_path", "published_at",
            "created_at", "updated_at",
        ]

    def get_product_name(self, obj):
        return obj.product.name if obj.product_id else ""

    def get_product(self, obj):
        product = _product_summary(obj.product)
        if product is None:
            return None
        product["price"] = str(obj.product.price)
        return product

    def get_store_slug(self, obj):
        return obj.store.slug

    def get_conversion_rate(self, obj):
        return obj.conversion_rate

    def get_public_path(self, obj):
        return f"/s/{obj.store.slug}/p/{obj.slug}"


class PublicFunnelSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    store = serializers.SerializerMethodField()
    page_config = serializers.SerializerMethodField()
    tracking = serializers.SerializerMethodField()

    class Meta:
        model = Funnel
        fields = [
            "id", "title", "slug", "status", "product", "store", "sales_config",
            "page_config", "tracking", "theme_config", "custom_css", "blocks", "thank_you_blocks",
            "published_at", "updated_at",
        ]

    def get_tracking(self, obj):
        from apps.marketing.services import public_tracking_config

        return public_tracking_config(obj.store, overrides=obj.page_config or {})

    def get_product(self, obj):
        return _product_summary(obj.product)

    def get_store(self, obj):
        store = obj.store
        return {
            "id": store.id,
            "name": store.name,
            "slug": store.slug,
            "currency": getattr(store, "currency", "DZD"),
        }

    def get_page_config(self, obj):
        from apps.marketing.services import resolve_store_tracking

        config = obj.page_config or {}
        tracking = resolve_store_tracking(obj.store, overrides=config)
        return {
            "meta_pixel": tracking["meta_pixel"],
            "tiktok_pixel": tracking["tiktok_pixel"],
            "ga4": tracking["ga4"],
            "gtm": tracking["gtm"],
            "seo": config.get("seo") or {},
        }
