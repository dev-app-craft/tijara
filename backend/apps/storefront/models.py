from django.db import models

from common.models import TimeStampedModel

TEMPLATE_CODES = [
    ("premium_luxury", "Premium Luxury"),
    ("modern_minimal", "Modern Minimal"),
    ("high_conversion", "High Conversion"),
    ("modern_store", "Modern Store"),
    ("hybrid", "Hybrid"),
]

BLOCK_TYPES = [
    "hero", "heading", "text", "image", "gallery", "product_card", "product_grid", "cta",
    "features", "testimonials", "faq", "countdown", "shipping_info", "spacer", "divider", "form",
]


class StoreDesign(TimeStampedModel):
    store = models.OneToOneField("accounts.Store", on_delete=models.CASCADE, related_name="design")
    template = models.CharField(max_length=32, choices=TEMPLATE_CODES, default="modern_store")
    tokens = models.JSONField(default=dict, blank=True)
    content = models.JSONField(default=dict, blank=True)
    shipping_overrides = models.JSONField(default=dict, blank=True)
    auto_publish = models.BooleanField(default=False)
    updated_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    def __str__(self):
        return f"{self.store_id}:{self.template}"


class StorePage(TimeStampedModel):
    KIND_CHOICES = [("home", "Home"), ("landing", "Landing"), ("product", "Product"), ("custom", "Custom")]
    STATUS_CHOICES = [("draft", "Draft"), ("published", "Published"), ("unpublished", "Unpublished")]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="pages")
    slug = models.SlugField(max_length=100)
    title = models.CharField(max_length=150)
    kind = models.CharField(max_length=16, choices=KIND_CHOICES, default="landing")
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default="draft")
    draft_content = models.JSONField(default=dict, blank=True)
    draft_settings = models.JSONField(default=dict, blank=True)
    custom_html = models.TextField(blank=True, default="")
    custom_css = models.TextField(blank=True, default="")
    product = models.ForeignKey("catalog.Product", null=True, blank=True, on_delete=models.SET_NULL, related_name="pages")
    variant_id = models.CharField(max_length=64, blank=True, default="")
    offer_code = models.CharField(max_length=40, blank=True, default="")
    shipping_overrides = models.JSONField(default=dict, blank=True)
    published_version = models.ForeignKey("StorePageVersion", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    pending_version = models.ForeignKey("StorePageVersion", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    published_at = models.DateTimeField(null=True, blank=True)
    publish_requested_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    publish_requested_at = models.DateTimeField(null=True, blank=True)
    updated_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["store", "slug"], name="uniq_store_page_slug")]
        indexes = [models.Index(fields=["store", "status"])]

    def __str__(self):
        return f"{self.store_id}:{self.slug}"


class StorePageVersion(TimeStampedModel):
    page = models.ForeignKey(StorePage, on_delete=models.CASCADE, related_name="versions")
    version = models.PositiveIntegerField()
    content = models.JSONField(default=dict, blank=True)
    settings = models.JSONField(default=dict, blank=True)
    custom_html = models.TextField(blank=True, default="")
    custom_css = models.TextField(blank=True, default="")
    note = models.CharField(max_length=200, blank=True, default="")
    published_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["page", "version"], name="uniq_page_version")]
        ordering = ["-version"]


class StoreDomain(TimeStampedModel):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="domains")
    hostname = models.CharField(max_length=253, unique=True)
    is_primary = models.BooleanField(default=False)
    verification_token = models.CharField(max_length=64)
    verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["store", "is_primary"])]
