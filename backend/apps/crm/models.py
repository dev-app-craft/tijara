from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from common.models import TimeStampedModel


class Customer(TimeStampedModel):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="customers")
    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=30)
    email = models.EmailField(blank=True)
    notes = models.TextField(blank=True)
    tags = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.UniqueConstraint(fields=["store", "phone"], name="uniq_customer_store_phone"),
        ]
        indexes = [models.Index(fields=["store", "name"])]


class CustomerMergeLog(models.Model):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="customer_merge_logs")
    source = models.ForeignKey(Customer, on_delete=models.SET_NULL, null=True, related_name="merged_source_logs")
    target = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="merge_logs")
    merged_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    source_snapshot = models.JSONField(default=dict)
    moved_orders = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]


class Review(TimeStampedModel):
    STATUS_CHOICES = [("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected")]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="reviews")
    order_item = models.OneToOneField("orders.OrderItem", on_delete=models.CASCADE, related_name="review")
    product = models.ForeignKey("catalog.Product", on_delete=models.CASCADE, related_name="reviews")
    variant = models.ForeignKey("catalog.ProductVariant", null=True, blank=True, on_delete=models.SET_NULL, related_name="reviews")
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.SET_NULL, related_name="reviews")
    rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    comment = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    moderated_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    moderated_at = models.DateTimeField(null=True, blank=True)
    reward_coupon = models.ForeignKey("catalog.Coupon", null=True, blank=True, on_delete=models.SET_NULL, related_name="review_rewards")

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["store", "status"])]
