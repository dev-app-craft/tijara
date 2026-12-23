from celery import shared_task

from apps.marketing import services


@shared_task(name="marketing.send_event")
def send_marketing_event(event_id):
    event = services.send_event(event_id)
    return event.status if event else None


@shared_task(name="marketing.dispatch_pending")
def dispatch_pending_events():
    from apps.marketing.models import MarketingEvent

    ids = list(MarketingEvent.objects.filter(status="pending", consent=True).order_by("id").values_list("id", flat=True)[:200])
    for event_id in ids:
        services.send_event(event_id)
    return len(ids)
