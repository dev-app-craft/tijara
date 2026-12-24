from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from apps.orders.models import Order

CONFIRMED_STATUSES = (
    "confirmed",
    "preparing",
    "shipment_created",
    "out_for_delivery",
    "delivered",
)


def sync_funnel_order_counts(funnel_id):
    from apps.funnels.models import Funnel

    if not funnel_id:
        return
    orders = Order.objects.filter(funnel_id=funnel_id)
    Funnel.objects.filter(pk=funnel_id).update(
        orders_count=orders.count(),
        confirmed_orders_count=orders.filter(status__in=CONFIRMED_STATUSES).count(),
    )


@receiver(post_save, sender=Order)
def order_saved(sender, instance, **kwargs):
    if instance.funnel_id:
        sync_funnel_order_counts(instance.funnel_id)


@receiver(post_delete, sender=Order)
def order_deleted(sender, instance, **kwargs):
    if instance.funnel_id:
        sync_funnel_order_counts(instance.funnel_id)
