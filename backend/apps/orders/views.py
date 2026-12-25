import os

from decimal import Decimal

from django.db.models import Count, DecimalField, Q, Sum
from django.db.models.functions import Coalesce
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import exceptions, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Store
from apps.accounts.services import log_audit
from apps.orders.models import Order
from apps.orders.serializers import OrderSerializer
from apps.orders.services import approve_digital_payment, checkout, redeem_download, reject_digital_payment
from common.access import get_store_access
from common.errors import error_response
from common.pagination import StandardCursorPagination


def _orders_qs(store):
    return (
        Order.objects.filter(store=store)
        .select_related("coupon", "warehouse", "funnel")
        .prefetch_related("items", "status_history__actor", "download_tokens", "shipments__events")
    )


def _filter_orders(qs, params, include_status=True):
    status_filter = params.get("status")
    payment = params.get("payment_status")
    execution = params.get("execution_type")
    q = (params.get("q") or "").strip()
    wilaya = (params.get("wilaya") or "").strip()
    provider = (params.get("provider") or "").strip()
    date_from = (params.get("from") or "").strip()
    date_to = (params.get("to") or "").strip()
    if include_status and status_filter:
        statuses = [s.strip() for s in status_filter.split(",") if s.strip()]
        qs = qs.filter(status__in=statuses)
    if payment:
        qs = qs.filter(payment_status=payment)
    if execution:
        qs = qs.filter(execution_type=execution)
    if q:
        qs = qs.filter(Q(number__icontains=q) | Q(phone__icontains=q) | Q(customer_name__icontains=q))
    if wilaya:
        qs = qs.filter(wilaya_code=wilaya)
    if provider:
        qs = qs.filter(shipments__provider=provider).distinct()
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)
    return qs


class StoreOrderListView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "orders.read")
        qs = _filter_orders(_orders_qs(store), request.query_params)
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(OrderSerializer(page, many=True).data)

    def post(self, request, store_id):
        from apps.orders.services import create_manual_order

        store, _ = get_store_access(request, store_id, "orders.write")
        order = create_manual_order(store, request.data, actor=request.user, request=request)
        return Response(OrderSerializer(_orders_qs(store).get(pk=order.pk)).data, status=201)


class StoreOrderOverviewView(APIView):
    def get(self, request, store_id):
        from datetime import date, timedelta

        from django.utils import timezone

        from apps.orders.models import Shipment

        store, _ = get_store_access(request, store_id, "orders.read")
        today = timezone.localdate()
        try:
            start = date.fromisoformat(request.query_params.get("from") or (today - timedelta(days=29)).isoformat())
            end = date.fromisoformat(request.query_params.get("to") or today.isoformat())
        except ValueError as exc:
            raise exceptions.ValidationError({"from": ["Dates must be ISO YYYY-MM-DD."]}) from exc
        if start > end:
            raise exceptions.ValidationError({"from": ["Start date must be before end date."]})
        qs = _filter_orders(Order.objects.filter(store=store), request.query_params, include_status=False)
        counts = {status: 0 for status, _ in Order.STATUS_CHOICES}
        for row in qs.values("status").annotate(n=Count("id")):
            counts[row["status"]] = row["n"]
        daily_rows = (
            qs.filter(created_at__date__gte=start, created_at__date__lte=end)
            .values("created_at__date")
            .annotate(orders=Count("id"), sales=Coalesce(Sum("total", filter=~Q(status="cancelled")), Decimal("0.00"), output_field=DecimalField(max_digits=14, decimal_places=2)))
            .order_by("created_at__date")
        )
        by_day = {row["created_at__date"]: row for row in daily_rows}
        daily = []
        cursor = start
        while cursor <= end:
            row = by_day.get(cursor)
            daily.append({
                "date": cursor.isoformat(),
                "orders": row["orders"] if row else 0,
                "sales": f"{row['sales'] if row else 0:.2f}",
            })
            cursor += timedelta(days=1)
        providers = [
            {"provider": row["shipments__provider"], "count": row["n"]}
            for row in qs.filter(shipments__provider__isnull=False)
            .values("shipments__provider")
            .annotate(n=Count("id", distinct=True))
            .order_by("-n")
        ]
        settled = {"delivered", "cancelled", "delivery_failed", "customer_refused", "returned"}
        confirmed_statuses = ("confirmed", "preparing", "shipment_created", "out_for_delivery", "delivered")
        confirmed_count = sum(counts.get(s, 0) for s in confirmed_statuses)
        decision_pool = sum(counts.get(s, 0) for s in counts if s not in ("new", "under_review"))
        delivered_count = counts.get("delivered", 0)
        delivery_pool = sum(counts.get(s, 0) for s in settled)
        cod_pending = (
            qs.filter(execution_type="physical")
            .exclude(status__in=settled)
            .filter(payment_status__in=("cod_pending", "pending_verification"))
            .aggregate(v=Sum("total"))["v"] or 0
        )
        return Response({
            "status_counts": counts,
            "total": sum(counts.values()),
            "daily": daily,
            "providers": providers,
            "confirmed_count": confirmed_count,
            "confirmation_rate": round(confirmed_count / decision_pool, 4) if decision_pool else None,
            "delivery_rate": round(delivered_count / delivery_pool, 4) if delivery_pool else None,
            "cod_pending_total": f"{cod_pending:.2f}",
            "pending_shipments": counts.get("shipment_created", 0) + counts.get("out_for_delivery", 0),
        })


class StoreOrderDetailView(APIView):
    def get_order(self, store, pk):
        order = _orders_qs(store).filter(pk=pk).first()
        if order is None:
            raise exceptions.NotFound()
        return order

    def get(self, request, store_id, order_id):
        store, _ = get_store_access(request, store_id, "orders.read")
        return Response(OrderSerializer(self.get_order(store, order_id)).data)

    def patch(self, request, store_id, order_id):
        store, _ = get_store_access(request, store_id, "orders.write")
        order = self.get_order(store, order_id)
        if order.status != "new":
            return error_response("conflict", "Only new orders can be reviewed before confirmation.", 409)
        new_status = request.data.get("status")
        if new_status not in ("under_review", "new"):
            return error_response("validation_error", "Use the confirmation endpoint to confirm orders.", 400)
        before = order.status
        order.status = new_status
        order.save(update_fields=["status", "updated_at"])
        from apps.orders.models import OrderStatusHistory
        OrderStatusHistory.objects.create(order=order, from_status=before, to_status=new_status, actor=request.user, reason=str(request.data.get("reason", ""))[:500])
        log_audit(request, store, "order.status_changed", order, before={"status": before}, after={"status": new_status}, reason=str(request.data.get("reason", ""))[:500])
        return Response(OrderSerializer(order).data)


class ApprovePaymentView(APIView):
    def post(self, request, store_id, order_id):
        store, membership = get_store_access(request, store_id, "finance.manage")
        order = Order.objects.filter(pk=order_id, store=store).first()
        if order is None:
            raise exceptions.NotFound()
        raw, token = approve_digital_payment(order, request.user, request)
        order.refresh_from_db()
        return Response(
            {
                "order": OrderSerializer(_orders_qs(store).get(pk=order.pk)).data,
                "download_token": raw,
                "download_url": f"/api/v1/downloads/{raw}",
                "expires_at": token.expires_at,
                "max_downloads": token.max_downloads,
            }
        )


class RejectPaymentView(APIView):
    def post(self, request, store_id, order_id):
        store, _ = get_store_access(request, store_id, "finance.manage")
        order = Order.objects.filter(pk=order_id, store=store).first()
        if order is None:
            raise exceptions.NotFound()
        order = reject_digital_payment(order, request.user, request, reason=request.data.get("reason", ""))
        return Response({"order": OrderSerializer(_orders_qs(store).get(pk=order.pk)).data})


class ReissueDownloadView(APIView):
    def post(self, request, store_id, order_id):
        store, _ = get_store_access(request, store_id, "finance.manage")
        order = Order.objects.filter(pk=order_id, store=store).first()
        if order is None:
            raise exceptions.NotFound()
        raw, token = approve_digital_payment(order, request.user, request, reissue=True)
        return Response(
            {"download_token": raw, "download_url": f"/api/v1/downloads/{raw}", "expires_at": token.expires_at, "max_downloads": token.max_downloads},
            status=200,
        )


class PublicCheckoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, slug):
        store = get_object_or_404(Store, slug=slug, is_active=True)
        order = checkout(store, request.data.get("cart_token"), request.data, request=request)
        data = OrderSerializer(_orders_qs(store).get(pk=order.pk)).data
        data["tracking_event_id"] = f"order-{order.id}-created"
        data["currency"] = store.currency
        return Response(data, status=201)


class DownloadView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, token):
        asset, reason = redeem_download(token, request)
        if asset is None:
            messages = {
                "invalid": "Download link is invalid.",
                "revoked": "Download link has been revoked.",
                "expired": "Download link has expired.",
                "limit_reached": "Download limit reached.",
                "payment_not_approved": "Payment has not been approved.",
                "file_missing": "File is unavailable.",
            }
            return error_response(f"download_{reason}", messages.get(reason, "Download unavailable."), 410 if reason in ("expired", "revoked", "limit_reached") else 403)
        if not os.path.exists(asset.file.path):
            return error_response("download_file_missing", "File is unavailable.", 404)
        return FileResponse(open(asset.file.path, "rb"), as_attachment=True, filename=asset.original_filename, content_type=asset.content_type)


class StoreOrderConfirmView(APIView):
    def post(self, request, store_id, order_id):
        from apps.orders.inventory import reserve_order_stock
        from apps.orders.models import OrderStatusHistory

        store, _ = get_store_access(request, store_id, "orders.confirm")
        order = Order.objects.filter(pk=order_id, store=store).first()
        if order is None:
            raise exceptions.NotFound()
        if order.execution_type != "physical":
            return error_response("confirm_not_applicable", "Digital orders are confirmed through payment verification.", 409)
        if order.status not in ("new", "under_review"):
            return error_response("conflict", "Order cannot be confirmed in its current status.", 409)
        if order.stock_status in ("reserved", "issued"):
            return error_response("conflict", "Stock is already reserved for this order.", 409)
        before = order.status
        order = reserve_order_stock(order, actor=request.user, request=request)
        if order.status != "preparing":
            order.status = "confirmed"
            order.save(update_fields=["status", "updated_at"])
            order.items.filter(requires_shipping=True).update(status="confirmed")
            OrderStatusHistory.objects.create(order=order, from_status=before, to_status="confirmed", actor=request.user, reason="Order confirmed")
        log_audit(request, store, "order.confirmed", order, before={"status": before}, after={"status": order.status, "stock_status": order.stock_status})
        from apps.marketing.services import record_order_event

        record_order_event(order, "OrderConfirmed")
        return Response(OrderSerializer(_orders_qs(store).get(pk=order.pk)).data)


class StoreOrderAssembleView(APIView):
    def post(self, request, store_id, order_id):
        from apps.orders.inventory import assemble_order

        store, _ = get_store_access(request, store_id, "inventory.write")
        order = Order.objects.filter(pk=order_id, store=store).first()
        if order is None:
            raise exceptions.NotFound()
        order = assemble_order(order, actor=request.user, request=request)
        return Response(OrderSerializer(_orders_qs(store).get(pk=order.pk)).data)


class StoreOrderShipmentView(APIView):
    def post(self, request, store_id, order_id):
        from apps.orders.shipping_service import create_shipment

        store, _ = get_store_access(request, store_id, "orders.ship")
        provider = request.data.get("provider") if isinstance(request.data, dict) else None
        shipment = create_shipment(store, order_id, provider, actor=request.user, request=request)
        order = _orders_qs(store).get(pk=shipment.order_id)
        from apps.orders.serializers import ShipmentSerializer

        return Response({"shipment": ShipmentSerializer(shipment).data, "order": OrderSerializer(order).data}, status=201)


class StoreOrderCancelView(APIView):
    def post(self, request, store_id, order_id):
        from apps.orders.shipping_service import cancel_order

        store, _ = get_store_access(request, store_id, "orders.write")
        reason = str(request.data.get("reason", "")) if isinstance(request.data, dict) else ""
        order = cancel_order(store, order_id, actor=request.user, reason=reason, request=request)
        return Response(OrderSerializer(_orders_qs(store).get(pk=order.pk)).data)


class StoreOrderEditView(APIView):
    def post(self, request, store_id, order_id):
        from apps.orders.shipping_service import edit_order

        store, _ = get_store_access(request, store_id, "orders.edit")
        if not isinstance(request.data, dict):
            raise exceptions.ValidationError({"body": ["Invalid payload."]})
        data = dict(request.data)
        reason = data.pop("reason", "")
        order = edit_order(store, order_id, data, actor=request.user, reason=reason, request=request)
        return Response(OrderSerializer(_orders_qs(store).get(pk=order.pk)).data)


class StoreWarehouseListCreateView(APIView):
    def get(self, request, store_id):
        from apps.orders.models import Warehouse
        from apps.orders.serializers import WarehouseSerializer

        store, _ = get_store_access(request, store_id, "inventory.read")
        qs = Warehouse.objects.filter(store=store).order_by("-is_pickup", "id")
        return Response(WarehouseSerializer(qs, many=True).data)

    def post(self, request, store_id):
        from apps.orders.inventory import create_warehouse
        from apps.orders.serializers import WarehouseSerializer

        store, _ = get_store_access(request, store_id, "inventory.write")
        if not isinstance(request.data, dict):
            raise exceptions.ValidationError({"body": ["Invalid payload."]})
        unknown = set(request.data.keys()) - {"name", "is_pickup"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        warehouse = create_warehouse(store, request.data.get("name"), bool(request.data.get("is_pickup")), actor=request.user, request=request)
        return Response(WarehouseSerializer(warehouse).data, status=201)


class StoreWarehouseAdjustView(APIView):
    def post(self, request, store_id, warehouse_id):
        from apps.orders.inventory import adjust_stock
        from apps.orders.serializers import StockLevelSerializer

        store, _ = get_store_access(request, store_id, "inventory.write")
        if not isinstance(request.data, dict):
            raise exceptions.ValidationError({"body": ["Invalid payload."]})
        unknown = set(request.data.keys()) - {"variant_id", "delta", "note"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        level = adjust_stock(
            store, warehouse_id, request.data.get("variant_id"), request.data.get("delta"),
            actor=request.user, request=request, note=request.data.get("note", ""),
        )
        level = level.__class__.objects.select_related("warehouse", "variant", "variant__product").get(pk=level.pk)
        return Response(StockLevelSerializer(level).data)


class StoreInventoryListView(APIView):
    def get(self, request, store_id):
        from apps.orders.models import StockLevel
        from apps.orders.serializers import StockLevelSerializer

        store, _ = get_store_access(request, store_id, "inventory.read")
        qs = StockLevel.objects.filter(warehouse__store=store).select_related("warehouse", "variant", "variant__product")
        warehouse_id = request.query_params.get("warehouse")
        variant_id = request.query_params.get("variant")
        if warehouse_id and str(warehouse_id).isdigit():
            qs = qs.filter(warehouse_id=int(warehouse_id))
        if variant_id and str(variant_id).isdigit():
            qs = qs.filter(variant_id=int(variant_id))
        return Response(StockLevelSerializer(qs.order_by("warehouse_id", "variant_id"), many=True).data)


class ShippingProvidersView(APIView):
    def get(self, request, store_id):
        from apps.shipping.adapters import ADAPTERS, mock_allowed
        from apps.shipping.models import PROVIDER_CHOICES, ShippingIntegration

        store, _ = get_store_access(request, store_id, "shipping.read")
        allow_mock = mock_allowed()
        active = dict(ShippingIntegration.objects.filter(store=store, is_active=True).values_list("provider", "is_default"))
        modes = {p: ("mock" if allow_mock and (s or {}).get("mode") == "mock" else "live") for p, s in ShippingIntegration.objects.filter(store=store, is_active=True).values_list("provider", "settings")}
        credential_keys = {p: sorted((c or {}).keys()) for p, c in ShippingIntegration.objects.filter(store=store).values_list("provider", "credentials")}
        data = []
        for code, adapter_cls in ADAPTERS.items():
            if code == "mock" and not allow_mock:
                continue
            data.append({
                "provider": code,
                "mock_allowed": allow_mock,
                "name": dict(PROVIDER_CHOICES).get(code, code),
                "verification_status": getattr(adapter_cls, "status", "UNKNOWN"),
                "is_configured": code in active,
                "is_default": bool(active.get(code)),
                "mode": modes.get(code, "live"),
                "credential_keys": credential_keys.get(code, []),
                "supports_cancel": bool(getattr(adapter_cls, "supports_cancel", False)),
                "supports_webhook": bool(getattr(adapter_cls, "supports_webhooks", False)),
            })
        return Response(data)


class ShippingIntegrationView(APIView):
    def _get(self, store, provider):
        from apps.shipping.adapters import mock_allowed
        from apps.shipping.models import PROVIDER_CHOICES, ShippingIntegration

        if provider not in {c for c, _ in PROVIDER_CHOICES}:
            raise exceptions.NotFound()
        if provider == "mock" and not mock_allowed():
            raise exceptions.NotFound()
        return ShippingIntegration.objects.filter(store=store, provider=provider).first()

    def get(self, request, store_id, provider):
        from apps.orders.serializers import ShippingIntegrationSerializer

        store, _ = get_store_access(request, store_id, "shipping.read")
        integration = self._get(store, provider)
        if integration is None:
            raise exceptions.NotFound()
        return Response(ShippingIntegrationSerializer(integration).data)

    def put(self, request, store_id, provider):
        from django.db import transaction

        from apps.orders.serializers import ShippingIntegrationSerializer
        from apps.shipping.adapters import mock_allowed
        from apps.shipping.crypto import encrypt_value
        from apps.shipping.models import PROVIDER_CHOICES, ShippingIntegration

        store, _ = get_store_access(request, store_id, "shipping.manage")
        if provider not in {c for c, _ in PROVIDER_CHOICES}:
            raise exceptions.NotFound()
        if not isinstance(request.data, dict):
            raise exceptions.ValidationError({"body": ["Invalid payload."]})
        unknown = set(request.data.keys()) - {"is_active", "is_default", "credentials", "settings", "webhook_secret"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        with transaction.atomic():
            integration = ShippingIntegration.objects.select_for_update().filter(store=store, provider=provider).first()
            if integration is None:
                integration = ShippingIntegration(store=store, provider=provider)
            if "credentials" in request.data:
                incoming = request.data.get("credentials") or {}
                if not isinstance(incoming, dict):
                    raise exceptions.ValidationError({"credentials": ["Must be an object."]})
                merged = dict(integration.credentials or {})
                for key, value in incoming.items():
                    if value is None or value == "********":
                        continue
                    merged[str(key)] = encrypt_value(str(value))
                integration.credentials = merged
            if "settings" in request.data:
                settings_in = request.data.get("settings") or {}
                if not isinstance(settings_in, dict):
                    raise exceptions.ValidationError({"settings": ["Must be an object."]})
                if settings_in.get("mode") == "mock" and not mock_allowed():
                    raise exceptions.ValidationError({"settings": ["Mock mode is disabled in production."]})
                integration.settings = settings_in
            if "webhook_secret" in request.data:
                secret = str(request.data.get("webhook_secret") or "")
                if secret != "********":
                    integration.webhook_secret = encrypt_value(secret[:128])
            if "is_active" in request.data:
                integration.is_active = bool(request.data["is_active"])
            if "is_default" in request.data:
                integration.is_default = bool(request.data["is_default"])
            if integration.is_default and not integration.is_active:
                raise exceptions.ValidationError({"is_default": ["Inactive integration cannot be the default."]})
            integration.save()
            if integration.is_default:
                ShippingIntegration.objects.filter(store=store).exclude(pk=integration.pk).update(is_default=False)
        log_audit(request, store, "shipping.integration_updated", integration, after={"provider": provider, "is_active": integration.is_active, "is_default": integration.is_default})
        return Response(ShippingIntegrationSerializer(integration).data)


class ShippingWebhookView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, provider):
        from apps.orders.shipping_service import process_shipping_webhook

        result = process_shipping_webhook(provider, request.body, dict(request.headers), request=request)
        return Response(result, status=200)
