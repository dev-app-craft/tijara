from django.db import models
from django.utils import timezone

from common.models import TimeStampedModel


class TrackingIntegration(TimeStampedModel):
    PROVIDER_CHOICES = [
        ("ga4", "Google Analytics 4"), ("gtm", "Google Tag Manager"),
        ("meta_pixel", "Meta Pixel"), ("meta_capi", "Meta Conversions API"),
        ("tiktok_pixel", "TikTok Pixel"), ("tiktok_events", "TikTok Events API"),
    ]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="tracking_integrations")
    provider = models.CharField(max_length=20, choices=PROVIDER_CHOICES)
    public_id = models.CharField(max_length=120)
    server_secret = models.CharField(max_length=255, blank=True)
    is_active = models.BooleanField(default=True)
    settings = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["store", "provider"], name="uniq_tracking_provider_per_store"),
        ]


class MarketingEvent(TimeStampedModel):
    EVENT_CHOICES = [
        ("PageView", "Page view"), ("ViewContent", "View content"), ("AddToCart", "Add to cart"),
        ("InitiateCheckout", "Initiate checkout"), ("AddPaymentInfo", "Add payment info"),
        ("Purchase", "Purchase"), ("Lead", "Lead"),
        ("OrderCreated", "Order created"), ("OrderConfirmed", "Order confirmed"),
        ("OrderShipped", "Order shipped"), ("OrderDelivered", "Order delivered"),
    ]
    STATUS_CHOICES = [("pending", "Pending"), ("sent", "Sent"), ("failed", "Failed"), ("skipped", "Skipped")]
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="marketing_events")
    event_name = models.CharField(max_length=30, choices=EVENT_CHOICES)
    event_id = models.CharField(max_length=120)
    occurred_at = models.DateTimeField(default=timezone.now)
    source = models.CharField(max_length=30, default="storefront")
    payload = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    consent = models.BooleanField(default=False)
    analytics_consent = models.BooleanField(default=False)
    marketing_consent = models.BooleanField(default=False)
    sent_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(blank=True)

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.UniqueConstraint(fields=["store", "event_id"], name="uniq_marketing_event_id_per_store"),
        ]
        indexes = [models.Index(fields=["store", "status"])]


class VisitorConsent(TimeStampedModel):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="visitor_consents")
    visitor_id = models.CharField(max_length=64)
    analytics = models.BooleanField(default=False)
    marketing = models.BooleanField(default=False)
    policy_version = models.CharField(max_length=20, default="1")
    source = models.CharField(max_length=20, default="banner")
    occurred_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.UniqueConstraint(fields=["store", "visitor_id"], name="uniq_visitor_consent_per_store"),
        ]
        indexes = [models.Index(fields=["store", "visitor_id"])]
