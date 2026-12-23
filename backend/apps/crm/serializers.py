from rest_framework import serializers

from apps.crm.models import Customer, CustomerMergeLog, Review


class CustomerSerializer(serializers.ModelSerializer):
    orders_count = serializers.SerializerMethodField()

    class Meta:
        model = Customer
        fields = ["id", "name", "phone", "email", "notes", "tags", "orders_count", "created_at", "updated_at"]

    def get_orders_count(self, obj):
        return obj.orders.count() if hasattr(obj, "orders") else 0


class CustomerMergeLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerMergeLog
        fields = ["id", "source", "source_snapshot", "target", "moved_orders", "merged_by", "created_at"]


class ReviewSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    reward_coupon_code = serializers.CharField(source="reward_coupon.code", read_only=True, default=None)

    class Meta:
        model = Review
        fields = [
            "id", "order_item", "product", "product_name", "variant", "customer", "rating",
            "comment", "status", "reward_coupon_code", "moderated_by", "moderated_at", "created_at",
        ]
