from rest_framework import exceptions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.returns import services
from apps.returns.models import ReturnRequest
from apps.returns.serializers import ExchangeSerializer, RefundRecordSerializer, ReturnRequestSerializer
from common.access import get_store_access


def _qs(store):
    return ReturnRequest.objects.filter(store=store).select_related("order").prefetch_related("items", "refunds")


def _get(store, return_id):
    rr = _qs(store).filter(pk=return_id).first()
    if rr is None:
        raise exceptions.NotFound()
    return rr


def _data(store, rr):
    return ReturnRequestSerializer(_qs(store).get(pk=rr.pk)).data


class ReturnListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "returns.read")
        qs = _qs(store).order_by("-id")
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        return Response(ReturnRequestSerializer(qs[:200], many=True).data)

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "returns.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"order_id", "kind", "items", "reason"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        try:
            order_id = int(data.get("order_id"))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"order_id": ["Invalid order id."]}) from exc
        rr = services.create_return(store, order_id, data.get("kind"), data.get("items"), data.get("reason", ""), actor=request.user, request=request)
        return Response(_data(store, rr), status=201)


class ReturnDetailView(APIView):
    def get(self, request, store_id, return_id):
        store, _ = get_store_access(request, store_id, "returns.read")
        return Response(_data(store, _get(store, return_id)))


class ReturnReceiveView(APIView):
    def post(self, request, store_id, return_id):
        store, _ = get_store_access(request, store_id, "returns.write")
        rr = services.receive_return(store, return_id, actor=request.user, request=request)
        return Response(_data(store, rr))


class ReturnInspectView(APIView):
    def post(self, request, store_id, return_id):
        store, _ = get_store_access(request, store_id, "returns.inspect")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"items", "note"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        rr = services.inspect_return(store, return_id, data.get("items"), data.get("note", ""), actor=request.user, request=request)
        return Response(_data(store, rr))


class ReturnApproveView(APIView):
    def post(self, request, store_id, return_id):
        store, _ = get_store_access(request, store_id, "returns.approve")
        reason = request.data.get("reason", "") if isinstance(request.data, dict) else ""
        rr = services.approve_return(store, return_id, reason=reason, actor=request.user, request=request)
        return Response(_data(store, rr))


class ReturnRejectView(APIView):
    def post(self, request, store_id, return_id):
        store, _ = get_store_access(request, store_id, "returns.approve")
        reason = request.data.get("reason", "") if isinstance(request.data, dict) else ""
        rr = services.reject_return(store, return_id, reason, actor=request.user, request=request)
        return Response(_data(store, rr))


class ReturnCompleteView(APIView):
    def post(self, request, store_id, return_id):
        store, _ = get_store_access(request, store_id, "returns.write")
        rr = services.complete_return(store, return_id, actor=request.user, request=request)
        return Response(_data(store, rr))


class ReturnExchangeView(APIView):
    def post(self, request, store_id, return_id):
        store, _ = get_store_access(request, store_id, "returns.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"replacement_items", "price_difference", "shipping_cost", "note"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        ex = services.record_exchange(
            store, return_id, data.get("replacement_items"), data.get("price_difference", "0.00"),
            data.get("shipping_cost", "0.00"), data.get("note", ""), actor=request.user, request=request,
        )
        return Response(ExchangeSerializer(ex).data, status=201)


class ReturnRefundView(APIView):
    def post(self, request, store_id, return_id):
        store, _ = get_store_access(request, store_id, "finance.manage")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"amount", "method", "reference", "note"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        refund = services.record_refund(
            store, return_id, data.get("amount"), data.get("method", "offline"),
            data.get("reference", ""), data.get("note", ""), actor=request.user, request=request,
        )
        return Response(RefundRecordSerializer(refund).data, status=201)
