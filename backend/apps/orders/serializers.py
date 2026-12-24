from rest_framework import serializers

from apps.orders.models import (
    DownloadToken, Order, OrderEditLog, OrderItem, OrderStatusHistory, Shipment, ShipmentEvent,
    StockLevel, StockReservation, Warehouse,
)
from apps.shipping.models import ShippingIntegration


class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = [
            "id", "product", "variant", "name_snapshot", "sku_snapshot", "kind", "quantity",
            "unit_price", "discount_share", "total", "options", "status", "requires_shipping",
        ]


class OrderStatusHistorySerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default=None)

    class Meta:
        model = OrderStatusHistory
        fields = ["id", "from_status", "to_status", "actor_email", "reason", "created_at"]


class DownloadTokenMetaSerializer(serializers.ModelSerializer):
    active = serializers.SerializerMethodField()

    class Meta:
        model = DownloadToken
        fields = ["id", "token_prefix", "expires_at", "max_downloads", "download_count", "revoked_at", "active", "created_at"]

    def get_active(self, obj):
        from django.utils import timezone
        return obj.revoked_at is None and obj.expires_at > timezone.now() and obj.download_count < obj.max_downloads


class ShipmentEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = ShipmentEvent
        fields = ["id", "event_id", "status", "occurred_at", "processed_at"]


class ShipmentSerializer(serializers.ModelSerializer):
    events = ShipmentEventSerializer(many=True, read_only=True)

    class Meta:
        model = Shipment
        fields = [
            "id", "provider", "tracking_number", "external_id", "status", "is_active",
            "last_event_at", "created_at", "updated_at", "cancelled_at", "events",
        ]


class OrderEditLogSerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default=None)

    class Meta:
        model = OrderEditLog
        fields = ["id", "actor_email", "before", "after", "reason", "created_at"]


class StockReservationSerializer(serializers.ModelSerializer):
    warehouse_name = serializers.CharField(source="warehouse.name", read_only=True)
    sku = serializers.CharField(source="variant.sku", read_only=True)

    class Meta:
        model = StockReservation
        fields = ["id", "order_item", "warehouse", "warehouse_name", "variant", "sku", "quantity", "status", "created_at", "released_at"]


class WarehouseSerializer(serializers.ModelSerializer):
    class Meta:
        model = Warehouse
        fields = ["id", "name", "is_pickup", "is_active", "created_at"]


class StockLevelSerializer(serializers.ModelSerializer):
    warehouse_name = serializers.CharField(source="warehouse.name", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    variant_name = serializers.CharField(source="variant.name", read_only=True)
    available = serializers.IntegerField(read_only=True)

    class Meta:
        model = StockLevel
        fields = ["id", "warehouse", "warehouse_name", "variant", "product_name", "variant_name", "quantity", "reserved", "available", "updated_at"]


class ShippingIntegrationSerializer(serializers.ModelSerializer):
    credentials_masked = serializers.SerializerMethodField()
    webhook_secret_set = serializers.SerializerMethodField()

    class Meta:
        model = ShippingIntegration
        fields = [
            "id", "provider", "is_active", "is_default", "credentials_masked",
            "settings", "webhook_secret_set", "created_at", "updated_at",
        ]

    def get_credentials_masked(self, obj):
        return {key: "********" for key in sorted((obj.credentials or {}).keys())}

    def get_webhook_secret_set(self, obj):
        return bool(obj.webhook_secret)


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    status_history = OrderStatusHistorySerializer(many=True, read_only=True)
    download_tokens = DownloadTokenMetaSerializer(many=True, read_only=True)
    shipments = ShipmentSerializer(many=True, read_only=True)
    edit_logs = OrderEditLogSerializer(many=True, read_only=True)
    reservations = serializers.SerializerMethodField()
    coupon_code = serializers.CharField(source="coupon.code", read_only=True, default=None)
    funnel_slug = serializers.CharField(source="funnel.slug", read_only=True, default=None)
    funnel_title = serializers.CharField(source="funnel.title", read_only=True, default=None)

    class Meta:
        model = Order
        fields = [
            "id", "number", "store", "funnel", "funnel_slug", "funnel_title", "status", "payment_status", "execution_type", "fulfillment_type",
            "customer_name", "phone", "email", "wilaya_code", "commune_code", "address",
            "delivery_method", "customer_note", "subtotal", "discount_total", "shipping_total",
            "total", "coupon_code", "stock_status", "assembly_status", "warehouse", "placed_at",
            "sheets_sync_status", "sheets_sync_error",
            "items", "status_history", "download_tokens", "shipments", "edit_logs", "reservations", "created_at", "updated_at",
        ]

    def get_reservations(self, obj):
        qs = StockReservation.objects.filter(order_item__order=obj).select_related("warehouse", "variant").order_by("id")
        return StockReservationSerializer(qs, many=True).data
