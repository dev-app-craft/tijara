from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from common.models import TimeStampedModel


class ReturnRequest(TimeStampedModel):
    KIND_CHOICES = [
        ("refusal", "Customer refusal"), ("delivery_failed", "Delivery failed"),
        ("wrong_address", "Wrong address"), ("post_delivery", "Post delivery"),
        ("damaged", "Damaged"), ("mismatch", "Item mismatch"), ("partial", "Partial return"),
    ]
    STATUS_CHOICES = [
        ("requested", "Requested"), ("received", "Received"), ("inspected", "Inspected"),
        ("approved", "Approved"), ("rejected", "Rejected"), ("completed", "Completed"),
    ]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="return_requests")
    order = models.ForeignKey("orders.Order", on_delete=models.CASCADE, related_name="return_requests")
    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="requested")
    reason = models.TextField(blank=True)
    inspection_note = models.TextField(blank=True)
    decision_reason = models.TextField(blank=True)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    received_at = models.DateTimeField(null=True, blank=True)
    inspected_at = models.DateTimeField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["store", "status"]), models.Index(fields=["order"])]


class ReturnItem(models.Model):
    INSPECTION_CHOICES = [
        ("saleable", "Saleable"), ("damaged", "Damaged"), ("missing", "Missing"), ("maintenance", "Maintenance"),
    ]
    return_request = models.ForeignKey(ReturnRequest, on_delete=models.CASCADE, related_name="items")
    order_item = models.ForeignKey("orders.OrderItem", on_delete=models.CASCADE, related_name="return_items")
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    inspection_result = models.CharField(max_length=20, choices=INSPECTION_CHOICES, blank=True)
    restock = models.BooleanField(default=False)
    restocked = models.BooleanField(default=False)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["return_request", "order_item"], name="uniq_return_item_per_request"),
        ]


class Exchange(TimeStampedModel):
    return_request = models.OneToOneField(ReturnRequest, on_delete=models.CASCADE, related_name="exchange")
    replacement_items = models.JSONField(default=list)
    price_difference = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    shipping_cost = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    settlement_note = models.TextField(blank=True)


class RefundRecord(TimeStampedModel):
    METHOD_CHOICES = [("offline", "Offline"), ("cash", "Cash"), ("ccp", "CCP transfer")]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="refund_records")
    return_request = models.ForeignKey(ReturnRequest, on_delete=models.CASCADE, related_name="refunds")
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    method = models.CharField(max_length=10, choices=METHOD_CHOICES, default="offline")
    reference = models.CharField(max_length=120, blank=True)
    note = models.TextField(blank=True)
    recorded_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(check=Q(amount__gt=0), name="refund_amount_positive"),
        ]
