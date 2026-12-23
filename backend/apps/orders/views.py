import os

from django.db.models import Q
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
        .select_related("coupon", "warehouse")
        .prefetch_related("items", "status_history__actor", "download_tokens", "shipments__events")
    )


class StoreOrderListView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "orders.read")
        qs = _orders_qs(store)
        status_filter = request.query_params.get("status")
        payment = request.query_params.get("payment_status")
        execution = request.query_params.get("execution_type")
        q = request.query_params.get("q")
        if status_filter:
            qs = qs.filter(status=status_filter)
        if payment:
            qs = qs.filter(payment_status=payment)
        if execution:
            qs = qs.filter(execution_type=execution)
        if q:
            qs = qs.filter(Q(number__icontains=q) | Q(phone__icontains=q) | Q(customer_name__icontains=q))
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(OrderSerializer(page, many=True).data)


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
        store, _ = get_store_access(request, store_id, "orders.write")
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
        return Response(OrderSerializer(_orders_qs(store).get(pk=order.pk)).data, status=201)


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
