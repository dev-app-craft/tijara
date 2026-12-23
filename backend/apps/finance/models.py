from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models

from common.models import TimeStampedModel


class CodSettlement(TimeStampedModel):
    STATUS_CHOICES = [
        ("pending", "Pending"), ("collected", "Collected from customer"), ("transferred", "Transferred to merchant"),
        ("paid", "Paid"), ("reconciled", "Reconciled"), ("discrepancy", "Discrepancy"),
    ]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="cod_settlements")
    order = models.OneToOneField("orders.Order", on_delete=models.CASCADE, related_name="cod_settlement")
    collected_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    transferred_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    shipping_fee = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    commission = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    statement_ref = models.CharField(max_length=120, blank=True)
    collected_at = models.DateTimeField(null=True, blank=True)
    transferred_at = models.DateTimeField(null=True, blank=True)
    reconciled_at = models.DateTimeField(null=True, blank=True)
    note = models.TextField(blank=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["store", "status"])]


class ProductCost(TimeStampedModel):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="product_costs")
    product = models.ForeignKey("catalog.Product", on_delete=models.CASCADE, related_name="costs")
    variant = models.ForeignKey("catalog.ProductVariant", null=True, blank=True, on_delete=models.CASCADE, related_name="costs")
    cost = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.00"))])
    effective_from = models.DateField()

    class Meta:
        ordering = ["-effective_from", "-id"]
        indexes = [models.Index(fields=["store", "product", "effective_from"])]


class Expense(TimeStampedModel):
    CATEGORY_CHOICES = [
        ("marketing", "Marketing"), ("packaging", "Packaging"), ("wages", "Wages"),
        ("rent", "Rent"), ("transport", "Transport"), ("other", "Other"),
    ]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="expenses")
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES)
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    incurred_at = models.DateField()
    note = models.TextField(blank=True)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-incurred_at", "-id"]
        indexes = [models.Index(fields=["store", "incurred_at"])]


class Document(TimeStampedModel):
    KIND_CHOICES = [("monthly_financial", "Monthly financial report"), ("return", "Return document"), ("exchange", "Exchange document")]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="documents")
    kind = models.CharField(max_length=30, choices=KIND_CHOICES)
    number = models.CharField(max_length=60, unique=True)
    snapshot = models.JSONField(default=dict)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["store", "kind"])]
