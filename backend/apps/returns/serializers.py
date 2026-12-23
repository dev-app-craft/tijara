from rest_framework import serializers

from apps.returns.models import Exchange, RefundRecord, ReturnItem, ReturnRequest


class ReturnItemSerializer(serializers.ModelSerializer):
    name_snapshot = serializers.CharField(source="order_item.name_snapshot", read_only=True)
    order_item_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = ReturnItem
        fields = ["id", "order_item", "order_item_id", "name_snapshot", "quantity", "inspection_result", "restock", "restocked"]


class ExchangeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Exchange
        fields = ["id", "replacement_items", "price_difference", "shipping_cost", "settlement_note", "created_at"]


class RefundRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = RefundRecord
        fields = ["id", "amount", "method", "reference", "note", "recorded_by", "created_at"]


class ReturnRequestSerializer(serializers.ModelSerializer):
    items = ReturnItemSerializer(many=True, read_only=True)
    refunds = RefundRecordSerializer(many=True, read_only=True)
    exchange = serializers.SerializerMethodField()
    order_number = serializers.CharField(source="order.number", read_only=True)
    refunds_total = serializers.SerializerMethodField()

    class Meta:
        model = ReturnRequest
        fields = [
            "id", "order", "order_number", "kind", "status", "reason", "inspection_note",
            "decision_reason", "items", "exchange", "refunds", "refunds_total",
            "created_at", "updated_at", "received_at", "inspected_at", "decided_at", "completed_at",
        ]

    def get_exchange(self, obj):
        try:
            return ExchangeSerializer(obj.exchange).data
        except Exchange.DoesNotExist:
            return None

    def get_refunds_total(self, obj):
        total = sum((r.amount for r in obj.refunds.all()), 0)
        return f"{total:.2f}" if obj.refunds.all() else "0.00"
