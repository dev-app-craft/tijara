from django.db import models

from common.models import TimeStampedModel

PROVIDER_CHOICES = [
    ("zr_express", "ZR Express"),
    ("yalidine", "Yalidine"),
    ("ecotrack", "Ecotrack"),
    ("mock", "Mock (tests only)"),
]


class ShippingIntegration(TimeStampedModel):
    store = models.ForeignKey("accounts.Store", on_delete=models.CASCADE, related_name="shipping_integrations")
    provider = models.CharField(max_length=30, choices=PROVIDER_CHOICES)
    is_active = models.BooleanField(default=False)
    is_default = models.BooleanField(default=False)
    credentials = models.JSONField(default=dict, blank=True)
    settings = models.JSONField(default=dict, blank=True)
    webhook_secret = models.CharField(max_length=128, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["store", "provider"], name="uniq_shipping_integration_store_provider")]
