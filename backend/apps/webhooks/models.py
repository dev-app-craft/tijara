from django.db import models

from common.models import TimeStampedModel


class OutboxEvent(models.Model):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="outbox_events")
    event_type = models.CharField(max_length=80)
    aggregate_type = models.CharField(max_length=60)
    aggregate_id = models.CharField(max_length=80)
    payload = models.JSONField(default=dict)
    status = models.CharField(max_length=20, default="pending")
    created_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["id"]
        indexes = [
            models.Index(fields=["store", "event_type"]),
            models.Index(fields=["status", "processed_at"]),
        ]


class MerchantWebhookEndpoint(TimeStampedModel):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="webhook_endpoints")
    url = models.URLField(max_length=500)
    secret = models.CharField(max_length=128)
    events = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["id"]


class WebhookDelivery(TimeStampedModel):
    STATUS_CHOICES = [
        ("pending", "Pending"), ("delivered", "Delivered"),
        ("failed", "Failed"), ("dead_letter", "Dead letter"),
    ]
    endpoint = models.ForeignKey(MerchantWebhookEndpoint, on_delete=models.CASCADE, related_name="deliveries")
    event = models.ForeignKey(OutboxEvent, on_delete=models.CASCADE, related_name="deliveries")
    event_uid = models.CharField(max_length=80, default="")
    event_type = models.CharField(max_length=80)
    payload = models.JSONField(default=dict)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    attempts = models.PositiveIntegerField(default=0)
    max_attempts = models.PositiveIntegerField(default=5)
    next_attempt_at = models.DateTimeField(null=True, blank=True)
    last_status = models.IntegerField(null=True, blank=True)
    last_error = models.TextField(blank=True)
    response_code = models.IntegerField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["endpoint", "event"], name="uniq_delivery_endpoint_event"),
        ]
        indexes = [models.Index(fields=["status", "next_attempt_at"])]
