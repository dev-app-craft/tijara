from rest_framework import serializers

from apps.orders.models import DownloadToken, Order, OrderItem, OrderStatusHistory, Shipment, ShipmentEvent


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


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    status_history = OrderStatusHistorySerializer(many=True, read_only=True)
    download_tokens = DownloadTokenMetaSerializer(many=True, read_only=True)
    shipments = ShipmentSerializer(many=True, read_only=True)
    coupon_code = serializers.CharField(source="coupon.code", read_only=True, default=None)

    class Meta:
        model = Order
        fields = [
            "id", "number", "store", "status", "payment_status", "execution_type", "fulfillment_type",
            "customer_name", "phone", "email", "wilaya_code", "commune_code", "address",
            "delivery_method", "customer_note", "subtotal", "discount_total", "shipping_total",
            "total", "coupon_code", "stock_status", "assembly_status", "warehouse", "placed_at",
            "items", "status_history", "download_tokens", "shipments", "created_at", "updated_at",
        ]
