from django.shortcuts import get_object_or_404
from rest_framework import exceptions
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Store
from apps.accounts.services import log_audit
from apps.marketing import services
from apps.marketing.models import MarketingEvent, TrackingIntegration
from common.access import get_store_access
from common.pagination import StandardCursorPagination


def _integration_data(i):
    return {
        "id": i.id, "provider": i.provider, "public_id": i.public_id, "is_active": i.is_active,
        "settings": i.settings, "server_secret_set": bool(i.server_secret), "updated_at": i.updated_at,
    }


class TrackingIntegrationListView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "marketing.read")
        qs = TrackingIntegration.objects.filter(store=store).order_by("id")
        return Response([_integration_data(i) for i in qs])


class TrackingIntegrationDetailView(APIView):
    def _get(self, store, provider):
        if provider not in {c for c, _ in TrackingIntegration.PROVIDER_CHOICES}:
            raise exceptions.NotFound()
        return TrackingIntegration.objects.filter(store=store, provider=provider).first()

    def get(self, request, store_id, provider):
        store, _ = get_store_access(request, store_id, "marketing.read")
        integration = self._get(store, provider)
        if integration is None:
            raise exceptions.NotFound()
        return Response(_integration_data(integration))

    def put(self, request, store_id, provider):
        from django.db import transaction

        store, _ = get_store_access(request, store_id, "marketing.write")
        if provider not in {c for c, _ in TrackingIntegration.PROVIDER_CHOICES}:
            raise exceptions.NotFound()
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"public_id", "server_secret", "is_active", "settings"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        with transaction.atomic():
            integration = TrackingIntegration.objects.select_for_update().filter(store=store, provider=provider).first()
            if integration is None:
                integration = TrackingIntegration(store=store, provider=provider, public_id="")
            if "public_id" in data:
                integration.public_id = services.validate_public_id(provider, data.get("public_id"))
            if "server_secret" in data:
                secret = str(data.get("server_secret") or "")
                if secret != "********":
                    integration.server_secret = secret[:255]
            if "settings" in data:
                settings_in = data.get("settings") or {}
                if not isinstance(settings_in, dict):
                    raise exceptions.ValidationError({"settings": ["Must be an object."]})
                integration.settings = settings_in
            if "is_active" in data:
                integration.is_active = bool(data["is_active"])
            if not integration.public_id:
                raise exceptions.ValidationError({"public_id": ["Public measurement/tag id is required."]})
            if integration.provider in ("meta_capi", "tiktok_events", "ga4") and integration.is_active and not integration.server_secret:
                raise exceptions.ValidationError({"server_secret": ["Server-side providers require a server secret when active."]})
            integration.save()
        log_audit(request, store, "marketing.integration_updated", integration, after={"provider": provider, "is_active": integration.is_active, "server_secret_set": bool(integration.server_secret)})
        return Response(_integration_data(integration))


class MarketingEventListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "marketing.read")
        qs = MarketingEvent.objects.filter(store=store).order_by("-id")
        for param in ("event_name", "status"):
            if request.query_params.get(param):
                qs = qs.filter(**{param: request.query_params[param]})
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response([
            {"id": e.id, "event_name": e.event_name, "event_id": e.event_id, "source": e.source, "status": e.status,
             "consent": e.consent, "analytics_consent": e.analytics_consent,
             "marketing_consent": e.marketing_consent, "payload": e.payload, "error": e.error, "occurred_at": e.occurred_at,
             "sent_at": e.sent_at, "created_at": e.created_at}
            for e in page
        ])

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "marketing.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"event_name", "event_id", "payload", "consent", "source"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        event, created = services.ingest_event(
            store, data.get("event_name"), data.get("event_id"), data.get("payload") or {},
            consent=bool(data.get("consent", True)), source=data.get("source", "merchant"),
        )
        return Response({
            "id": event.id, "event_name": event.event_name, "event_id": event.event_id, "status": event.status,
            "consent": event.consent, "payload": event.payload, "created": created,
        }, status=201 if created else 200)


class PublicTrackingConfigView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug):
        store = get_object_or_404(Store, slug=slug, is_active=True)
        return Response(services.public_tracking_config(store))


class PublicTrackingConsentView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug):
        store = get_object_or_404(Store, slug=slug, is_active=True)
        record = services.get_visitor_consent(store, request.query_params.get("visitor_id"))
        if record is None:
            return Response({"found": False, "analytics": False, "marketing": False, "consent_required": services.consent_required(store)})
        return Response({
            "found": True, "visitor_id": record.visitor_id, "analytics": record.analytics, "marketing": record.marketing,
            "policy_version": record.policy_version, "occurred_at": record.occurred_at,
            "consent_required": services.consent_required(store),
        })

    def post(self, request, slug):
        store = get_object_or_404(Store, slug=slug, is_active=True)
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"visitor_id", "analytics", "marketing", "policy_version", "source"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        record = services.upsert_visitor_consent(
            store, data.get("visitor_id"), analytics=bool(data.get("analytics", False)),
            marketing=bool(data.get("marketing", False)), policy_version=data.get("policy_version") or services.CONSENT_POLICY_VERSION,
            source=data.get("source") or "banner",
        )
        return Response({
            "visitor_id": record.visitor_id, "analytics": record.analytics, "marketing": record.marketing,
            "policy_version": record.policy_version, "occurred_at": record.occurred_at,
        }, status=200)


class PublicTrackingEventView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, slug):
        store = get_object_or_404(Store, slug=slug, is_active=True)
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"event_name", "event_id", "payload", "visitor_id"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        event_name = data.get("event_name")
        if event_name not in services.PUBLIC_ALLOWED_EVENTS:
            raise exceptions.ValidationError({"event_name": ["This event is not accepted from the public storefront."]})
        visitor_id = services.valid_visitor_id(data.get("visitor_id"))
        analytics, marketing = services.resolve_consent_flags(store, visitor_id)
        payload = data.get("payload") or {}
        if not isinstance(payload, dict):
            raise exceptions.ValidationError({"payload": ["Must be an object."]})
        event, created = services.ingest_event(
            store, event_name, data.get("event_id"), payload,
            analytics_consent=analytics, marketing_consent=marketing, source="browser", visitor_id=visitor_id,
        )
        return Response({
            "accepted": True, "status": event.status, "duplicate": not created,
            "analytics_consent": analytics, "marketing_consent": marketing,
        }, status=202)
