from rest_framework import exceptions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.services import log_audit
from apps.webhooks import services
from apps.webhooks.models import MerchantWebhookEndpoint, OutboxEvent, WebhookDelivery
from common.access import get_store_access
from common.outbound import UnsafeOutboundURL, validate_outbound_url
from common.pagination import StandardCursorPagination


def _endpoint_data(ep):
    return {
        "id": ep.id, "url": ep.url, "events": ep.events, "is_active": ep.is_active,
        "secret_set": bool(ep.secret), "created_at": ep.created_at, "updated_at": ep.updated_at,
    }


def _delivery_data(d):
    return {
        "id": d.id, "endpoint": d.endpoint_id, "event": d.event_id, "event_id": d.event_uid,
        "event_type": d.event_type, "status": d.status, "attempts": d.attempts,
        "max_attempts": d.max_attempts, "next_attempt_at": d.next_attempt_at, "last_status": d.last_status,
        "last_error": d.last_error, "response_code": d.response_code, "delivered_at": d.delivered_at,
        "created_at": d.created_at,
    }


class WebhookEndpointListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "webhooks.read")
        qs = MerchantWebhookEndpoint.objects.filter(store=store).order_by("id")
        return Response([_endpoint_data(e) for e in qs])

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "webhooks.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"url", "secret", "events", "is_active"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        url = str(data.get("url") or "").strip()
        try:
            url = validate_outbound_url(url)
        except UnsafeOutboundURL as exc:
            raise exceptions.ValidationError({"url": [str(exc)]}) from exc
        secret = str(data.get("secret") or "")
        if len(secret) < 16:
            raise exceptions.ValidationError({"secret": ["Secret must be at least 16 characters."]})
        events = data.get("events") or []
        if not isinstance(events, list):
            raise exceptions.ValidationError({"events": ["Must be a list of event types."]})
        ep = MerchantWebhookEndpoint.objects.create(
            store=store, url=url[:500], secret=secret[:128], events=[str(e)[:80] for e in events][:50],
            is_active=bool(data.get("is_active", True)),
        )
        log_audit(request, store, "webhook.endpoint_created", ep, after={"url": ep.url, "events": ep.events})
        return Response(_endpoint_data(ep), status=201)


class WebhookEndpointDetailView(APIView):
    def _get(self, store, endpoint_id):
        ep = MerchantWebhookEndpoint.objects.filter(store=store, pk=endpoint_id).first()
        if ep is None:
            raise exceptions.NotFound()
        return ep

    def patch(self, request, store_id, endpoint_id):
        store, _ = get_store_access(request, store_id, "webhooks.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"url", "secret", "events", "is_active"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        ep = self._get(store, endpoint_id)
        if "url" in data:
            url = str(data["url"] or "").strip()
            try:
                url = validate_outbound_url(url)
            except UnsafeOutboundURL as exc:
                raise exceptions.ValidationError({"url": [str(exc)]}) from exc
            ep.url = url[:500]
        if "secret" in data:
            secret = str(data["secret"] or "")
            if len(secret) < 16:
                raise exceptions.ValidationError({"secret": ["Secret must be at least 16 characters."]})
            ep.secret = secret[:128]
        if "events" in data:
            if not isinstance(data["events"], list):
                raise exceptions.ValidationError({"events": ["Must be a list."]})
            ep.events = [str(e)[:80] for e in data["events"]][:50]
        if "is_active" in data:
            ep.is_active = bool(data["is_active"])
        ep.save()
        log_audit(request, store, "webhook.endpoint_updated", ep, after={"url": ep.url, "is_active": ep.is_active})
        return Response(_endpoint_data(ep))

    def delete(self, request, store_id, endpoint_id):
        store, _ = get_store_access(request, store_id, "webhooks.write")
        ep = self._get(store, endpoint_id)
        ep.is_active = False
        ep.save(update_fields=["is_active", "updated_at"])
        log_audit(request, store, "webhook.endpoint_disabled", ep)
        return Response(status=204)


class WebhookDeliveryListView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "webhooks.read")
        qs = WebhookDelivery.objects.filter(endpoint__store=store).order_by("-id")
        if request.query_params.get("endpoint"):
            qs = qs.filter(endpoint_id=request.query_params["endpoint"]) if str(request.query_params["endpoint"]).isdigit() else qs.none()
        if request.query_params.get("status"):
            qs = qs.filter(status=request.query_params["status"])
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response([_delivery_data(d) for d in page])


class WebhookDeliveryRetryView(APIView):
    def post(self, request, store_id, delivery_id):
        store, _ = get_store_access(request, store_id, "webhooks.write")
        d = WebhookDelivery.objects.filter(endpoint__store=store, pk=delivery_id).first()
        if d is None:
            raise exceptions.NotFound()
        if d.status == "delivered":
            exc = exceptions.APIException("Delivery was already delivered.")
            exc.status_code = 409
            exc.default_code = "already_delivered"
            raise exc
        d.status = "pending"
        d.next_attempt_at = None
        d.save(update_fields=["status", "next_attempt_at", "updated_at"])
        services.deliver_delivery(d.id)
        d.refresh_from_db()
        return Response(_delivery_data(d))


class OutboxEventListView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "webhooks.read")
        qs = OutboxEvent.objects.filter(store=store).order_by("-id")[:100]
        return Response([
            {"id": e.id, "event_type": e.event_type, "aggregate_type": e.aggregate_type, "aggregate_id": e.aggregate_id,
             "payload": e.payload, "status": e.status, "created_at": e.created_at, "processed_at": e.processed_at}
            for e in qs
        ])
