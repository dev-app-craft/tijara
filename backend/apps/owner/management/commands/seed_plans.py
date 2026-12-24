from django.core.management.base import BaseCommand

from apps.owner.models import Plan

MONTHLY_PLANS = [
    ("free", "Free", "0.00", {
        "stores": 1, "staff": 1, "products": 20, "orders_monthly": 30, "funnels": 1,
        "mcp_enabled": False, "funnels_enabled": True, "analytics_enabled": False, "webhooks_enabled": False,
    }),
    ("starter", "Starter", "1500.00", {
        "stores": 1, "staff": 2, "products": 100, "orders_monthly": 200, "funnels": 2,
        "mcp_enabled": False, "funnels_enabled": True, "analytics_enabled": False, "webhooks_enabled": False,
    }),
    ("pro", "Pro", "4000.00", {
        "stores": 3, "staff": 10, "products": 2000, "orders_monthly": 3000, "funnels": 20,
        "mcp_enabled": True, "funnels_enabled": True, "analytics_enabled": True, "webhooks_enabled": True,
    }),
    ("ultra", "Ultra", "7000.00", {
        "stores": 10, "staff": 50, "products": 20000, "orders_monthly": 30000, "funnels": 100,
        "mcp_enabled": True, "funnels_enabled": True, "analytics_enabled": True, "webhooks_enabled": True,
    }),
]


class Command(BaseCommand):
    help = "Seed the four monthly subscription plans (idempotent)."

    def handle(self, *args, **options):
        for code, name, price, limits in MONTHLY_PLANS:
            plan, created = Plan.objects.get_or_create(
                code=code,
                defaults={"name": name, "price_monthly": price, "limits": limits, "is_active": True},
            )
            action = "created" if created else "kept"
            self.stdout.write(f"{code}: {action}")
