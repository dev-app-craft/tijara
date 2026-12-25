import os

from django.db.models import Count, Q
from django.http import FileResponse
from django.utils import timezone
from rest_framework import exceptions
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Membership
from apps.catalog.models import Product
from apps.funnels.models import Funnel
from apps.orders.models import Order
from apps.owner import services
from apps.owner.models import ActivationCode, OwnerMembership, PaymentRequest, Plan, Subscription
from apps.owner.views import _code_data, _payment_data, _subscription_data
from common.access import get_merchant_access, has_perm


def _resolve_merchant(request, perm):
    merchant_param = request.query_params.get("merchant") or (request.data.get("merchant") if isinstance(request.data, dict) else None)
    if merchant_param:
        return get_merchant_access(request, merchant_param, perm)
    memberships = Membership.objects.filter(user=request.user, is_active=True, store__isnull=True).select_related("merchant").order_by("id")
    for m in memberships:
        from common.access import has_perm
        if has_perm(m.role, perm):
            return m.merchant, m
    if memberships:
        m = memberships.first()
        return get_merchant_access(request, m.merchant_id, perm)
    raise exceptions.PermissionDenied()


def _usage(merchant):
    month_start = timezone.now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return {
        "stores": merchant.stores.filter(is_active=True).count(),
        "staff": merchant.memberships.filter(is_active=True).exclude(role="owner").count(),
        "products": Product.objects.filter(store__merchant=merchant).count(),
        "orders_monthly": Order.objects.filter(store__merchant=merchant, created_at__gte=month_start).count(),
        "funnels": Funnel.objects.filter(store__merchant=merchant).count(),
    }


class BillingSubscriptionView(APIView):
    def get(self, request):
        merchant, _ = _resolve_merchant(request, "subscription.read")
        sub = services.current_subscription(merchant)
        plans = Plan.objects.filter(is_active=True).order_by("price_monthly", "id")
        return Response({
            "merchant": {"id": merchant.id, "name": merchant.name},
            "entitlements": services.get_entitlements(merchant),
            "usage": _usage(merchant),
            "subscription": _subscription_data(sub) if sub else None,
            "plans": [{"code": p.code, "name": p.name, "price_monthly": str(p.price_monthly), "limits": p.limits} for p in plans],
            "payment_instructions": {
                "method": "CCP / BaridiMob bank transfer",
                "note": "Submit a payment request with your transfer reference and receipt; an owner reviews it manually. Sending a WhatsApp notification does not activate the subscription.",
            },
        })


class BillingPaymentRequestListCreateView(APIView):
    def get(self, request):
        merchant, _ = _resolve_merchant(request, "subscription.read")
        qs = PaymentRequest.objects.filter(merchant=merchant).select_related("plan").order_by("-id")
        return Response([_payment_data(p) for p in qs[:100]])

    def post(self, request):
        merchant, membership = _resolve_merchant(request, "subscription.manage")
        data = request.data if hasattr(request.data, "get") else {}
        unknown = set(data.keys()) - {"plan_code", "duration_months", "reference", "amount", "receipt"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        payment = services.create_payment_request(
            merchant, request.user, data.get("plan_code"), data.get("duration_months"),
            data.get("reference"), data.get("amount"), receipt=request.FILES.get("receipt"),
        )
        return Response(_payment_data(payment), status=201)


class BillingPaymentRequestDetailView(APIView):
    def get(self, request, payment_id):
        merchant, _ = _resolve_merchant(request, "subscription.read")
        payment = PaymentRequest.objects.filter(pk=payment_id, merchant=merchant).select_related("plan").first()
        if payment is None:
            raise exceptions.NotFound()
        return Response(_payment_data(payment))


class BillingPaymentRequestWhatsappView(APIView):
    def post(self, request, payment_id):
        merchant, _ = _resolve_merchant(request, "subscription.manage")
        payment = PaymentRequest.objects.filter(pk=payment_id, merchant=merchant).first()
        if payment is None:
            raise exceptions.NotFound()
        if payment.status != "pending_verification":
            raise services._error(409, "payment_already_reviewed", "Payment request has already been reviewed.")
        if payment.whatsapp_sent_at is None:
            payment.whatsapp_sent_at = timezone.now()
            payment.save(update_fields=["whatsapp_sent_at", "updated_at"])
        return Response({
            **_payment_data(payment),
            "whatsapp": {
                "sent_at": payment.whatsapp_sent_at,
                "manual": True,
                "note": "Notify the owner manually over WhatsApp. This does not activate the subscription; activation happens only after owner review or code redemption.",
            },
        })


class BillingRedeemCodeView(APIView):
    def post(self, request):
        merchant, _ = _resolve_merchant(request, "subscription.manage")
        data = request.data if isinstance(request.data, dict) else {}
        code = data.get("code")
        if not code:
            raise exceptions.ValidationError({"code": ["Activation code is required."]})
        sub, used = services.redeem_activation_code(merchant, code, actor=request.user)
        return Response({"subscription": _subscription_data(sub), "code": _code_data(used), "entitlements": services.get_entitlements(merchant)})


class _OwnerConsoleView(APIView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if not (request.user and request.user.is_authenticated and request.user.is_superuser):
            raise exceptions.PermissionDenied()

    def _data(self, request):
        return request.data if isinstance(request.data, dict) else {}

    def _reject_unknown(self, data, allowed):
        unknown = set(data.keys()) - set(allowed)
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})


class OwnerConsolePaymentListView(_OwnerConsoleView):
    def get(self, request):
        qs = PaymentRequest.objects.filter(status="pending_verification").select_related("plan", "merchant").order_by("created_at", "id")
        return Response({"results": [_payment_data(p) for p in qs], "count": qs.count()})


class OwnerConsoleApproveView(_OwnerConsoleView):
    def post(self, request, payment_id):
        data = self._data(request)
        self._reject_unknown(data, {"duration_months"})
        payment, _ = services.approve_payment_request(
            request.user, payment_id, mode="activate", duration_months=data.get("duration_months"), request=request,
        )
        payment = PaymentRequest.objects.select_related("plan", "merchant").get(pk=payment.pk)
        sub = Subscription.objects.filter(merchant=payment.merchant).order_by("-id").first()
        return Response({
            "payment": _payment_data(payment),
            "subscription": _subscription_data(sub) if sub else None,
            "entitlements": services.get_entitlements(payment.merchant),
        })


class OwnerConsoleRejectView(_OwnerConsoleView):
    def post(self, request, payment_id):
        data = self._data(request)
        self._reject_unknown(data, {"reason"})
        payment = services.reject_payment_request(request.user, payment_id, data.get("reason"), request=request)
        payment = PaymentRequest.objects.select_related("plan", "merchant").get(pk=payment.pk)
        return Response({"payment": _payment_data(payment)})


class PaymentReceiptDownloadView(APIView):
    permission_classes = [IsAuthenticated]

    @staticmethod
    def _allowed(user, payment):
        if user.is_superuser:
            return True
        owner = OwnerMembership.objects.filter(user=user, is_active=True).first()
        if owner is not None and services.role_allows(owner.role, "billing.review"):
            return True
        membership = Membership.objects.filter(
            user=user, merchant=payment.merchant, is_active=True, store__isnull=True,
        ).order_by("-id").first()
        return membership is not None and has_perm(membership.role, "subscription.read")

    def get(self, request, payment_id):
        payment = PaymentRequest.objects.select_related("merchant").filter(pk=payment_id).first()
        if payment is None or not payment.receipt_file:
            raise exceptions.NotFound()
        if not self._allowed(request.user, payment):
            services.log_security_event(
                "cross_tenant", "warning", merchant=payment.merchant, user=request.user, request=request,
                metadata={"payment": payment.id, "path": request.path},
            )
            raise exceptions.NotFound()
        try:
            handle = payment.receipt_file.open("rb")
        except (FileNotFoundError, OSError):
            raise exceptions.NotFound()
        return FileResponse(handle, as_attachment=True, filename=os.path.basename(payment.receipt_file.name))
