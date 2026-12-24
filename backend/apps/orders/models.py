import uuid

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from common.models import TimeStampedModel


class Warehouse(TimeStampedModel):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="warehouses")
    name = models.CharField(max_length=120)
    is_pickup = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["store", "name"], name="uniq_warehouse_store_name"),
            models.UniqueConstraint(fields=["store"], condition=Q(is_pickup=True), name="one_pickup_warehouse_per_store"),
        ]


class StockLevel(models.Model):
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="stock_levels")
    variant = models.ForeignKey("catalog.ProductVariant", on_delete=models.CASCADE, related_name="stock_levels")
    quantity = models.IntegerField(default=0)
    reserved = models.IntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["warehouse", "variant"], name="uniq_stock_warehouse_variant"),
            models.CheckConstraint(check=Q(quantity__gte=0), name="stock_quantity_non_negative"),
            models.CheckConstraint(check=Q(reserved__gte=0), name="stock_reserved_non_negative"),
        ]
        indexes = [models.Index(fields=["variant", "warehouse"])]

    @property
    def available(self):
        return self.quantity - self.reserved


class StockReservation(models.Model):
    order_item = models.ForeignKey("OrderItem", on_delete=models.CASCADE, related_name="reservations")
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="reservations")
    variant = models.ForeignKey("catalog.ProductVariant", on_delete=models.CASCADE, related_name="reservations")
    quantity = models.PositiveIntegerField()
    status = models.CharField(max_length=12, choices=[("active", "Active"), ("issued", "Issued"), ("released", "Released")], default="active")
    created_at = models.DateTimeField(auto_now_add=True)
    released_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["order_item", "status"])]


class OrderEditLog(models.Model):
    order = models.ForeignKey("Order", on_delete=models.CASCADE, related_name="edit_logs")
    actor = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL)
    before = models.JSONField(default=dict)
    after = models.JSONField(default=dict)
    reason = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]


class StockMovement(models.Model):
    KINDS = [
        ("reserve", "Reserve"), ("release", "Release"), ("issue", "Issue"), ("return", "Return"),
        ("adjust", "Adjust"), ("transfer_in", "Transfer in"), ("transfer_out", "Transfer out"),
    ]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="stock_movements")
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="movements")
    variant = models.ForeignKey("catalog.ProductVariant", on_delete=models.CASCADE, related_name="movements")
    kind = models.CharField(max_length=20, choices=KINDS)
    delta = models.IntegerField(default=0)
    reference_type = models.CharField(max_length=40, blank=True)
    reference_id = models.CharField(max_length=80, blank=True)
    note = models.TextField(blank=True)
    actor = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["store", "-created_at"]), models.Index(fields=["variant", "-created_at"])]


class Order(TimeStampedModel):
    STATUS_CHOICES = [
        ("new", "New"), ("under_review", "Under review"), ("confirmed", "Confirmed"),
        ("preparing", "Preparing"), ("shipment_created", "Shipment created"),
        ("out_for_delivery", "Out for delivery"), ("delivered", "Delivered"), ("cancelled", "Cancelled"),
        ("delivery_failed", "Delivery failed"), ("customer_refused", "Customer refused"),
        ("returned", "Returned"), ("return_processing", "Return processing"),
    ]
    PAYMENT_CHOICES = [
        ("cod_pending", "COD pending"), ("pending_verification", "Pending verification"),
        ("approved", "Approved"), ("rejected", "Rejected"), ("paid", "Paid"),
    ]
    EXECUTION_CHOICES = [("physical", "Physical"), ("digital", "Digital")]
    DELIVERY_CHOICES = [("home", "Home"), ("stopdesk", "Stop desk")]

    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="orders")
    customer = models.ForeignKey("crm.Customer", null=True, blank=True, on_delete=models.SET_NULL, related_name="orders")
    funnel = models.ForeignKey("funnels.Funnel", null=True, blank=True, on_delete=models.SET_NULL, related_name="orders")
    number = models.CharField(max_length=40, unique=True)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default="new")
    payment_status = models.CharField(max_length=30, choices=PAYMENT_CHOICES, default="cod_pending")
    execution_type = models.CharField(max_length=10, choices=EXECUTION_CHOICES, default="physical")
    fulfillment_type = models.CharField(max_length=10, choices=EXECUTION_CHOICES, default="physical")
    customer_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=30)
    email = models.EmailField(blank=True)
    wilaya_code = models.CharField(max_length=2, blank=True)
    commune_code = models.CharField(max_length=10, blank=True)
    address = models.TextField(blank=True)
    delivery_method = models.CharField(max_length=10, choices=DELIVERY_CHOICES, default="home")
    customer_note = models.TextField(blank=True)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    shipping_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    coupon = models.ForeignKey("catalog.Coupon", null=True, blank=True, on_delete=models.SET_NULL, related_name="orders")
    stock_status = models.CharField(max_length=10, default="none")
    assembly_status = models.CharField(max_length=10, default="none")
    warehouse = models.ForeignKey(Warehouse, null=True, blank=True, on_delete=models.SET_NULL, related_name="orders")
    placed_at = models.DateTimeField(null=True, blank=True)
    sheets_sync_status = models.CharField(max_length=12, default="skipped")
    sheets_sync_error = models.CharField(max_length=255, blank=True)

    class Meta:
        indexes = [
            models.Index(fields=["store", "status"]),
            models.Index(fields=["store", "phone"]),
            models.Index(fields=["store", "-created_at"]),
        ]

    def save(self, *args, **kwargs):
        if not self.number:
            self.number = f"TDZ-{self.store_id}-{uuid.uuid4().hex[:8].upper()}"
        super().save(*args, **kwargs)


class OrderItem(models.Model):
    STATUS_CHOICES = [
        ("pending", "Pending"), ("confirmed", "Confirmed"), ("preparing", "Preparing"),
        ("shipped", "Shipped"), ("delivered", "Delivered"), ("cancelled", "Cancelled"),
        ("returned", "Returned"),
    ]
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey("catalog.Product", null=True, on_delete=models.SET_NULL, related_name="order_items")
    variant = models.ForeignKey("catalog.ProductVariant", null=True, on_delete=models.SET_NULL, related_name="order_items")
    name_snapshot = models.CharField(max_length=250)
    sku_snapshot = models.CharField(max_length=100, blank=True)
    kind = models.CharField(max_length=20, default="simple")
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    discount_share = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=12, decimal_places=2)
    options = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    requires_shipping = models.BooleanField(default=True)

    class Meta:
        indexes = [models.Index(fields=["order", "status"])]


class OrderStatusHistory(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="status_history")
    from_status = models.CharField(max_length=30, blank=True)
    to_status = models.CharField(max_length=30)
    actor = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL)
    reason = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]


class DownloadToken(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="download_tokens")
    order_item = models.ForeignKey(OrderItem, on_delete=models.CASCADE, related_name="download_tokens")
    token_hash = models.CharField(max_length=64, unique=True)
    token_prefix = models.CharField(max_length=12)
    expires_at = models.DateTimeField()
    max_downloads = models.PositiveIntegerField(default=5)
    download_count = models.PositiveIntegerField(default=0)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    last_downloaded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["order", "revoked_at"])]


class DownloadEvent(models.Model):
    token = models.ForeignKey(DownloadToken, on_delete=models.CASCADE, related_name="events")
    ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=300, blank=True)
    success = models.BooleanField(default=False)
    reason = models.CharField(max_length=80, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class Shipment(models.Model):
    STATUS_CHOICES = [
        ("created", "Created"), ("in_transit", "In transit"), ("out_for_delivery", "Out for delivery"),
        ("delivered", "Delivered"), ("delivery_failed", "Delivery failed"), ("customer_refused", "Customer refused"),
        ("returned", "Returned"), ("cancelled", "Cancelled"),
    ]
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="shipments")
    provider = models.CharField(max_length=30)
    tracking_number = models.CharField(max_length=100, blank=True)
    external_id = models.CharField(max_length=120, blank=True)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default="created")
    is_active = models.BooleanField(default=True)
    request_payload = models.JSONField(default=dict, blank=True)
    response_payload = models.JSONField(default=dict, blank=True)
    last_event_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["order"], condition=Q(is_active=True), name="one_active_shipment_per_order")]
        indexes = [models.Index(fields=["provider", "tracking_number"])]


class ShipmentEvent(models.Model):
    shipment = models.ForeignKey(Shipment, on_delete=models.CASCADE, related_name="events")
    provider = models.CharField(max_length=30)
    event_id = models.CharField(max_length=160)
    status = models.CharField(max_length=30)
    occurred_at = models.DateTimeField()
    raw = models.JSONField(default=dict, blank=True)
    processed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["provider", "event_id"], name="uniq_shipment_event_provider_id")]
