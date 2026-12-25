from django.core.management.base import BaseCommand

from apps.shipping.crypto import encrypt_value, is_encrypted
from apps.shipping.models import ShippingIntegration


class Command(BaseCommand):
    help = "Encrypt plaintext shipping provider credentials and webhook secrets at rest."

    def handle(self, *args, **options):
        updated = 0
        for integration in ShippingIntegration.objects.all():
            creds = dict(integration.credentials or {})
            new_creds = {k: encrypt_value(v) for k, v in creds.items()}
            new_secret = encrypt_value(integration.webhook_secret)
            if new_creds != creds or new_secret != integration.webhook_secret:
                integration.credentials = new_creds
                integration.webhook_secret = new_secret or ""
                integration.save(update_fields=["credentials", "webhook_secret", "updated_at"])
                updated += 1
        self.stdout.write(f"Encrypted shipping integrations: {updated}")
