from celery import shared_task

from apps.webhooks import services


@shared_task(name="webhooks.process_outbox_event")
def process_outbox_event(event_id):
    return services.process_outbox_event(event_id)


@shared_task(name="webhooks.deliver_delivery")
def deliver_delivery(delivery_id):
    delivery = services.deliver_delivery(delivery_id)
    return delivery.status if delivery else None


@shared_task(name="webhooks.dispatch_due_deliveries")
def dispatch_due_deliveries():
    return services.dispatch_due_deliveries()


@shared_task(name="webhooks.process_pending_outbox")
def process_pending_outbox():
    from apps.webhooks.models import OutboxEvent

    ids = list(OutboxEvent.objects.filter(processed_at__isnull=True).order_by("id").values_list("id", flat=True)[:200])
    for event_id in ids:
        services.process_outbox_event(event_id)
    return len(ids)
