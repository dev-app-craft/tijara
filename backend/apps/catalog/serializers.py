from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.accounts.services import unique_slug
from apps.catalog.models import (
    BundleItem, Category, Coupon, Product, ProductMedia, ProductOption, ProductOptionValue,
    ProductVariant, DigitalAsset,
)
from apps.catalog.services import money, snapshot_price, validate_digital_upload, validate_media_upload


class CategorySerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=80, required=False, allow_blank=True)

    class Meta:
        model = Category
        fields = ["id", "parent", "name", "slug", "position", "is_active", "created_at"]
        read_only_fields = ["id", "created_at"]


class VariantSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductVariant
        fields = ["id", "name", "sku", "price_override", "stock_quantity", "is_default", "is_active", "options", "position"]
        read_only_fields = ["id"]


class VariantInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150, default="Default")
    sku = serializers.CharField(max_length=80, required=False, allow_blank=True)
    price_override = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    stock_quantity = serializers.IntegerField(default=0)
    is_default = serializers.BooleanField(default=False)
    is_active = serializers.BooleanField(default=True)
    options = serializers.DictField(default=dict)
    position = serializers.IntegerField(default=0)


class OptionValueSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductOptionValue
        fields = ["id", "value", "price_delta", "sku_suffix", "position"]


class ProductOptionSerializer(serializers.ModelSerializer):
    values = OptionValueSerializer(many=True, read_only=True)

    class Meta:
        model = ProductOption
        fields = ["id", "name", "is_required", "position", "values"]


class OptionValueInputSerializer(serializers.Serializer):
    value = serializers.CharField(max_length=120)
    price_delta = serializers.DecimalField(max_digits=12, decimal_places=2, default=0)
    sku_suffix = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    position = serializers.IntegerField(default=0)


class OptionInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    is_required = serializers.BooleanField(default=True)
    position = serializers.IntegerField(default=0)
    values = OptionValueInputSerializer(many=True)


class BundleItemInputSerializer(serializers.Serializer):
    component_id = serializers.IntegerField()
    variant_id = serializers.IntegerField(required=False, allow_null=True)
    quantity = serializers.IntegerField(min_value=1, default=1)


class ProductMediaSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = ProductMedia
        fields = ["id", "url", "alt", "kind", "content_type", "size", "checksum", "position", "created_at"]

    def get_url(self, obj):
        if obj.file:
            return obj.file.url
        return obj.url


class DigitalAssetSerializer(serializers.ModelSerializer):
    class Meta:
        model = DigitalAsset
        fields = ["id", "original_filename", "content_type", "size", "sha256", "uploaded_at"]


class ProductSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=100, required=False, allow_blank=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    variants = VariantSerializer(many=True, read_only=True)
    options = ProductOptionSerializer(many=True, read_only=True)
    media = ProductMediaSerializer(many=True, read_only=True)
    digital_asset = DigitalAssetSerializer(read_only=True)
    variants_input = VariantInputSerializer(many=True, required=False, write_only=True)
    options_input = OptionInputSerializer(many=True, required=False, write_only=True)
    bundle_items_input = BundleItemInputSerializer(many=True, required=False, write_only=True)
    bundle_items = serializers.SerializerMethodField()
    category_id = serializers.PrimaryKeyRelatedField(source="category", queryset=Category.objects.all(), required=False, allow_null=True, write_only=True)

    class Meta:
        model = Product
        fields = [
            "id", "category", "category_id", "category_name", "kind", "name", "slug", "description", "price",
            "compare_at_price", "discount_percent", "discount_starts_at", "discount_ends_at",
            "tax_rate", "status", "hide_price", "stock_mode", "metadata", "position",
            "variants", "options", "media", "digital_asset", "variants_input", "options_input",
            "bundle_items_input", "bundle_items", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "category", "created_at", "updated_at"]

    def get_bundle_items(self, obj):
        if obj.kind != "bundle":
            return []
        return [
            {"id": b.id, "component_id": b.component_id, "variant_id": b.variant_id, "quantity": b.quantity}
            for b in obj.bundle_items.all()
        ]

    def validate(self, attrs):
        kind = attrs.get("kind", getattr(self.instance, "kind", "simple"))
        variants_input = attrs.get("variants_input")
        if self.instance is None and kind == "variable" and not variants_input:
            raise serializers.ValidationError({"variants_input": ["Variable products require at least one variant."]})
        if attrs.get("discount_percent", getattr(self.instance, "discount_percent", 0)) < 0:
            raise serializers.ValidationError({"discount_percent": ["Must be non-negative."]})
        category = attrs.get("category", getattr(self.instance, "category", None))
        store = self.context["store"]
        if category is not None and category.store_id != store.id:
            raise serializers.ValidationError({"category_id": ["Category does not belong to this store."]})
        return attrs

    def _resolve_variant_sku(self, product, variant_data, used_skus):
        sku = (variant_data.get("sku") or "").strip()
        base = sku or f"{product.slug}-{variant_data.get('name', 'default').lower().replace(' ', '-')}"[:70]
        candidate = base[:78]
        i = 2
        while candidate in used_skus or product.variants.filter(sku=candidate).exists():
            candidate = f"{base[:70]}-{i}"
            i += 1
        used_skus.add(candidate)
        return candidate

    @transaction.atomic
    def create(self, validated_data):
        store = self.context["store"]
        variants_input = validated_data.pop("variants_input", None)
        options_input = validated_data.pop("options_input", None)
        bundle_input = validated_data.pop("bundle_items_input", None)
        slug = validated_data.get("slug") or unique_slug(Product, validated_data["name"], 100, Product.objects.filter(store=store))
        validated_data["slug"] = slug
        product = Product.objects.create(store=store, **validated_data)
        self._sync_options(product, options_input or [])
        self._sync_variants(product, variants_input or [], created=True)
        self._sync_bundle(product, bundle_input or [])
        for variant in product.variants.all():
            snapshot_price(product, variant, source="created")
        return product

    @transaction.atomic
    def update(self, instance, validated_data):
        variants_input = validated_data.pop("variants_input", None)
        options_input = validated_data.pop("options_input", None)
        bundle_input = validated_data.pop("bundle_items_input", None)
        old_price = instance.price
        old_compare = instance.compare_at_price
        old_tax = instance.tax_rate
        if validated_data.get("slug") == "":
            validated_data.pop("slug")
        for key, value in validated_data.items():
            setattr(instance, key, value)
        instance.save()
        if options_input is not None:
            self._sync_options(instance, options_input)
        if variants_input is not None:
            self._sync_variants(instance, variants_input, created=False)
        if bundle_input is not None:
            self._sync_bundle(instance, bundle_input)
        price_changed = any(getattr(instance, f) != old for f, old in [("price", old_price), ("compare_at_price", old_compare), ("tax_rate", old_tax)])
        if price_changed or variants_input is not None:
            for variant in instance.variants.all():
                snapshot_price(instance, variant, source="updated")
        return instance

    def _sync_options(self, product, options_input):
        product.options.all().delete()
        for oi in options_input:
            values = oi.pop("values", [])
            option = ProductOption.objects.create(product=product, **oi)
            for vi in values:
                ProductOptionValue.objects.create(option=option, **vi)

    def _sync_variants(self, product, variants_input, created):
        used_skus = set()
        existing_ids = []
        if created or not variants_input:
            if not variants_input and product.kind != "variable":
                variants_input = [{"name": "Default", "is_default": True}]
            for vi in variants_input:
                vi = dict(vi)
                vi["sku"] = self._resolve_variant_sku(product, vi, used_skus)
                ProductVariant.objects.create(product=product, **vi)
            return
        for vi in variants_input:
            vi = dict(vi)
            vid = vi.pop("id", None)
            if vid and product.variants.filter(pk=vid).exists():
                variant = product.variants.get(pk=vid)
                if not vi.get("sku"):
                    vi["sku"] = variant.sku
                for key, value in vi.items():
                    setattr(variant, key, value)
                variant.save()
                existing_ids.append(variant.id)
                used_skus.add(variant.sku)
            else:
                vi["sku"] = self._resolve_variant_sku(product, vi, used_skus)
                variant = ProductVariant.objects.create(product=product, **vi)
                existing_ids.append(variant.id)
        if existing_ids:
            product.variants.exclude(id__in=existing_ids).delete()
        elif product.kind == "variable":
            raise serializers.ValidationError({"variants_input": ["Variable products require at least one variant."]})

    def _sync_bundle(self, product, bundle_input):
        if product.kind != "bundle":
            if bundle_input:
                raise serializers.ValidationError({"bundle_items_input": ["Only bundle products can have bundle items."]})
            return
        BundleItem.objects.filter(bundle=product).delete()
        for bi in bundle_input:
            component = Product.objects.filter(pk=bi["component_id"], store=product.store).first()
            if component is None:
                raise serializers.ValidationError({"bundle_items_input": ["Component not found in this store."]})
            if component.id == product.id or component.kind == "bundle":
                raise serializers.ValidationError({"bundle_items_input": ["Nested or self bundles are not allowed."]})
            variant_id = bi.get("variant_id")
            if variant_id and not component.variants.filter(pk=variant_id).exists():
                raise serializers.ValidationError({"bundle_items_input": ["Variant does not belong to component."]})
            BundleItem.objects.create(bundle=product, component=component, variant_id=variant_id, quantity=bi["quantity"])


class CouponSerializer(serializers.ModelSerializer):
    class Meta:
        model = Coupon
        fields = [
            "id", "code", "kind", "value", "min_purchase", "max_uses", "used_count",
            "per_customer_limit", "valid_from", "valid_until", "is_active", "created_at",
        ]
        read_only_fields = ["id", "used_count", "created_at"]

    def validate_code(self, value):
        return value.strip().upper()

    def validate(self, attrs):
        kind = attrs.get("kind", getattr(self.instance, "kind", "fixed"))
        value = attrs.get("value", getattr(self.instance, "value", 0))
        if kind == "percent" and value > 100:
            raise serializers.ValidationError({"value": ["Percent must be between 0 and 100."]})
        return attrs


class ProductMediaUploadSerializer(serializers.Serializer):
    file = serializers.FileField(required=False)
    url = serializers.CharField(max_length=500, required=False, allow_blank=True)
    kind = serializers.ChoiceField(choices=["image", "video"], required=False)
    alt = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if not attrs.get("file") and not str(attrs.get("url", "")).strip():
            raise serializers.ValidationError({"file": ["Provide a file or a media URL."]})
        return attrs

    def validate_file(self, value):
        if value is not None:
            validate_media_upload(value)
        return value


class DigitalAssetUploadSerializer(serializers.Serializer):
    file = serializers.FileField()

    def validate_file(self, value):
        validate_digital_upload(value)
        return value
