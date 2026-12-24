from django.db import models
from django.utils import timezone

from common.models import TimeStampedModel


class Funnel(TimeStampedModel):
    STATUS_CHOICES = [("draft", "Draft"), ("published", "Published")]

    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="funnels")
    product = models.ForeignKey(
        "catalog.Product", null=True, blank=True, on_delete=models.SET_NULL, related_name="funnels"
    )
    title = models.CharField(max_length=200)
    slug = models.SlugField(max_length=100)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft", db_index=True)
    sales_config = models.JSONField(default=dict, blank=True)
    page_config = models.JSONField(default=dict, blank=True)
    theme_config = models.JSONField(default=dict, blank=True)
    custom_css = models.TextField(blank=True, default="")
    blocks = models.JSONField(default=list, blank=True)
    thank_you_blocks = models.JSONField(default=list, blank=True)
    visits_count = models.PositiveIntegerField(default=0)
    orders_count = models.PositiveIntegerField(default=0)
    confirmed_orders_count = models.PositiveIntegerField(default=0)
    published_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="created_funnels"
    )
    updated_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="updated_funnels"
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["store", "slug"], name="uniq_funnel_store_slug"),
        ]
        indexes = [
            models.Index(fields=["store", "status"]),
            models.Index(fields=["store", "-updated_at"]),
        ]
        ordering = ["-updated_at", "-id"]

    def __str__(self):
        return f"{self.store_id}:{self.slug}"

    @property
    def conversion_rate(self):
        if not self.visits_count:
            return 0.0
        return round((self.orders_count / self.visits_count) * 100, 2)

    def publish(self):
        self.status = "published"
        if self.published_at is None:
            self.published_at = timezone.now()

    def unpublish(self):
        self.status = "draft"


class FunnelVisit(models.Model):
    funnel = models.ForeignKey(Funnel, on_delete=models.CASCADE, related_name="visits")
    visitor_key = models.CharField(max_length=64, blank=True)
    path = models.CharField(max_length=255, blank=True)
    referrer = models.URLField(max_length=500, blank=True)
    user_agent = models.CharField(max_length=500, blank=True)
    ip_hash = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["funnel", "visitor_key"],
                condition=~models.Q(visitor_key=""),
                name="uniq_funnel_visit_visitor",
            ),
        ]
        indexes = [models.Index(fields=["funnel", "-created_at"])]

    def __str__(self):
        return f"visit:{self.funnel_id}"
