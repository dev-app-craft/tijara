from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import exceptions
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Membership, Merchant, Store
from apps.owner import services
from apps.owner.models import (
    ActivationCode, PaymentRequest, Plan, SecurityEvent, SecurityIncident, Subscription, SubscriptionHistory,
)
from common.pagination import StandardCursorPagination

User = get_user_model()


def _dt(value):
    return value.isoformat() if value else None


def _plan_data(p):
    return {
        "id": p.id, "code": p.code, "name": p.name, "price_monthly": str(p.price_monthly),
        "limits": p.limits, "is_active": p.is_active, "created_at": p.created_at, "updated_at": p.updated_at,
    }


def _subscription_data(sub):
    return {
        "id": sub.id, "merchant": sub.merchant_id, "plan": sub.plan.code, "status": sub.status,
        "starts_at": _dt(sub.starts_at), "ends_at": _dt(sub.ends_at),
        "cancel_at_period_end": sub.cancel_at_period_end,
    }


def _payment_data(p):
    return {
        "id": p.id, "merchant": p.merchant_id, "merchant_name": p.merchant.name if p.merchant_id else None,
        "plan": p.plan.code, "plan_name": p.plan.name, "duration_months": p.duration_months,
        "reference": p.reference, "amount": str(p.amount), "status": p.status,
        "receipt_url": f"/api/v1/billing/payment-requests/{p.id}/receipt" if p.receipt_file else None, "receipt_sha256": p.receipt_sha256,
        "whatsapp_sent_at": _dt(p.whatsapp_sent_at), "reviewed_by": p.reviewed_by_id,
        "reviewed_at": _dt(p.reviewed_at), "rejection_reason": p.rejection_reason,
        "created_at": p.created_at,
    }


def _code_data(c):
    return {
        "id": c.id, "merchant": c.merchant_id, "plan": c.plan.code, "duration_months": c.duration_months,
        "code_hint": c.code_hint, "expires_at": _dt(c.expires_at), "used_at": _dt(c.used_at),
        "cancelled_at": _dt(c.cancelled_at), "created_at": c.created_at,
    }


def _event_data(e):
    return {
        "id": e.id, "event_type": e.event_type, "severity": e.severity, "merchant": e.merchant_id,
        "user": e.user_id, "ip": e.ip, "metadata": e.metadata, "incident": e.incident_id, "created_at": e.created_at,
    }


def _incident_data(i):
    return {
        "id": i.id, "title": i.title, "summary": i.summary, "severity": i.severity, "status": i.status,
        "merchant": i.merchant_id, "created_by": i.created_by_id, "assigned_to": i.assigned_to_id,
        "resolution_note": i.resolution_note, "resolved_at": _dt(i.resolved_at),
        "created_at": i.created_at, "updated_at": i.updated_at,
    }


def _paginate(request, view, qs, serializer):
    paginator = StandardCursorPagination()
    page = paginator.paginate_queryset(qs, request, view=view)
    return paginator.get_paginated_response([serializer(x) for x in page])


# --- Owner auth -------------------------------------------------------------

class OwnerLoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        email = str(data.get("email") or "").strip()
        password = str(data.get("password") or "")
        if not email or not password:
            raise exceptions.ValidationError({"email": ["Email and password are required."]})
        session, raw = services.owner_login(email, password, request=request)
        return Response({"mfa_required": True, "owner_token": raw, "expires_at": session.expires_at})


class OwnerMfaView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        raw = request.headers.get("X-Owner-Token", "")
        data = request.data if isinstance(request.data, dict) else {}
        session = services.owner_verify_mfa(raw, data.get("code"))
        membership = session.user.owner_membership
        return Response({
            "mfa_verified": True, "role": membership.role, "expires_at": session.expires_at,
            "user": {"id": session.user.id, "email": session.user.email, "full_name": session.user.full_name},
        })


class OwnerLogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        raw = request.headers.get("X-Owner-Token", "")
        if raw.startswith("own_"):
            from apps.owner.models import OwnerSession
            OwnerSession.objects.filter(token_hash=services._hash(raw), revoked_at__isnull=True).update(revoked_at=timezone.now())
        return Response(status=204)


class OwnerMeView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        session, membership = services.authenticate_owner(request)
        return Response({
            "user": {"id": session.user.id, "email": session.user.email, "full_name": session.user.full_name},
            "role": membership.role, "session_expires_at": session.expires_at,
        })


# --- Plans ------------------------------------------------------------------

class PlanListCreateView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        services.require_owner_perm(request, "plans.read")
        return Response([_plan_data(p) for p in Plan.objects.order_by("price_monthly", "id")])

    def post(self, request):
        session, _ = services.require_owner_perm(request, "plans.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"code", "name", "price_monthly", "limits", "is_active"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        code = str(data.get("code") or "").strip().lower()
        name = str(data.get("name") or "").strip()
        if not code or len(code) > 40:
            raise exceptions.ValidationError({"code": ["A plan code is required."]})
        if not name:
            raise exceptions.ValidationError({"name": ["A plan name is required."]})
        if Plan.objects.filter(code=code).exists():
            raise services._error(409, "plan_exists", "Plan code already exists.")
        limits = data.get("limits") or {}
        if not isinstance(limits, dict):
            raise exceptions.ValidationError({"limits": ["Limits must be an object."]})
        try:
            price = services.Decimal(str(data.get("price_monthly", "0")))
        except Exception as exc:
            raise exceptions.ValidationError({"price_monthly": ["Invalid amount."]}) from exc
        if price < 0:
            raise exceptions.ValidationError({"price_monthly": ["Amount must be non-negative."]})
        plan = Plan.objects.create(
            code=code, name=name[:120], price_monthly=price, limits={str(k): v for k, v in limits.items()},
            is_active=bool(data.get("is_active", True)),
        )
        services.log_security_event("admin_action", "info", user=session.user, request=request, metadata={"action": "plan_created", "plan": code})
        return Response(_plan_data(plan), status=201)


class PlanDetailView(APIView):
    permission_classes = [AllowAny]

    def _get(self, plan_id):
        plan = Plan.objects.filter(pk=plan_id).first()
        if plan is None:
            raise exceptions.NotFound()
        return plan

    def get(self, request, plan_id):
        services.require_owner_perm(request, "plans.read")
        return Response(_plan_data(self._get(plan_id)))

    def patch(self, request, plan_id):
        session, _ = services.require_owner_perm(request, "plans.write")
        plan = self._get(plan_id)
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"name", "price_monthly", "limits", "is_active"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        if "name" in data:
            plan.name = str(data.get("name") or "").strip()[:120] or plan.name
        if "price_monthly" in data:
            try:
                price = services.Decimal(str(data.get("price_monthly")))
            except Exception as exc:
                raise exceptions.ValidationError({"price_monthly": ["Invalid amount."]}) from exc
            if price < 0:
                raise exceptions.ValidationError({"price_monthly": ["Amount must be non-negative."]})
            plan.price_monthly = price
        if "limits" in data:
            if not isinstance(data.get("limits"), dict):
                raise exceptions.ValidationError({"limits": ["Limits must be an object."]})
            plan.limits = {str(k): v for k, v in data["limits"].items()}
        if "is_active" in data:
            plan.is_active = bool(data["is_active"])
        plan.save()
        services.log_security_event("admin_action", "info", user=session.user, request=request, metadata={"action": "plan_updated", "plan": plan.code})
        return Response(_plan_data(plan))


# --- Merchants --------------------------------------------------------------

class MerchantListView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        services.require_owner_perm(request, "merchants.read")
        qs = Merchant.objects.order_by("-id").annotate(
            stores_count=Count("stores", distinct=True),
            memberships_count=Count("memberships", distinct=True),
        )
        q = (request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(slug__icontains=q))
        return _paginate(request, self, qs, lambda m: {
            "id": m.id, "name": m.name, "slug": m.slug, "is_active": m.is_active,
            "stores_count": m.stores_count, "memberships_count": m.memberships_count,
            "subscription": _subscription_data(s) if (s := services.current_subscription(m)) else None,
            "created_at": m.created_at,
        })


class MerchantDetailView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, merchant_id):
        services.require_owner_perm(request, "merchants.read")
        merchant = Merchant.objects.filter(pk=merchant_id).first()
        if merchant is None:
            raise exceptions.NotFound()
        sub = services.current_subscription(merchant)
        return Response({
            "id": merchant.id, "name": merchant.name, "slug": merchant.slug, "is_active": merchant.is_active,
            "entitlements": services.get_entitlements(merchant),
            "subscription": _subscription_data(sub) if sub else None,
            "history": [
                {"id": h.id, "action": h.action, "from_status": h.from_status, "to_status": h.to_status,
                 "from_plan": h.from_plan, "to_plan": h.to_plan, "months": h.months, "note": h.note,
                 "created_at": h.created_at}
                for h in SubscriptionHistory.objects.filter(subscription__merchant=merchant).order_by("-id")[:50]
            ],
            "stores": [{"id": s.id, "name": s.name, "slug": s.slug, "is_active": s.is_active} for s in Store.objects.filter(merchant=merchant).order_by("id")],
        })


class MerchantRevokeSessionsView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, merchant_id):
        _, membership = services.require_owner_perm(request, "sessions.revoke")
        merchant = Merchant.objects.filter(pk=merchant_id).first()
        if merchant is None:
            raise exceptions.NotFound()
        data = request.data if isinstance(request.data, dict) else {}
        reason = str(data.get("reason") or "owner_revoke").strip()[:200]
        result = services.revoke_merchant_sessions(merchant, membership.user, reason, request=request)
        return Response(result)


# --- Subscriptions ----------------------------------------------------------

class SubscriptionListCreateView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        services.require_owner_perm(request, "subscriptions.read")
        qs = Subscription.objects.select_related("plan").order_by("-id")
        merchant_id = request.query_params.get("merchant")
        status_filter = request.query_params.get("status")
        if merchant_id:
            qs = qs.filter(merchant_id=merchant_id)
        if status_filter:
            qs = qs.filter(status=status_filter)
        return _paginate(request, self, qs, _subscription_data)

    def post(self, request):
        session, _ = services.require_owner_perm(request, "subscriptions.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"merchant", "plan", "duration_months", "status", "ends_at", "note"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        merchant = Merchant.objects.filter(pk=data.get("merchant")).first()
        if merchant is None:
            raise exceptions.ValidationError({"merchant": ["Unknown merchant."]})
        plan = Plan.objects.filter(code=str(data.get("plan") or "").strip()).first()
        if plan is None:
            raise exceptions.ValidationError({"plan": ["Unknown plan."]})
        with transaction.atomic():
            if data.get("status") == "manual" or data.get("status") in {"past_due", "cancelled"}:
                status_value = "cancelled" if data.get("status") == "manual" else data.get("status")
                ends_at = None
                if data.get("ends_at"):
                    from django.utils.dateparse import parse_datetime
                    ends_at = parse_datetime(str(data["ends_at"]))
                    if ends_at is None:
                        raise exceptions.ValidationError({"ends_at": ["Invalid datetime."]})
                sub = services.set_subscription(merchant, plan, status_value, ends_at=ends_at, actor=session.user, note=str(data.get("note") or "")[:255])
            else:
                try:
                    months = int(data.get("duration_months", 1))
                except (TypeError, ValueError) as exc:
                    raise exceptions.ValidationError({"duration_months": ["Must be an integer."]}) from exc
                if months != 1:
                    raise exceptions.ValidationError({"duration_months": ["Monthly billing only: duration must be 1 month."]})
                sub = services.activate_subscription(merchant, plan, months, actor=session.user, note=str(data.get("note") or "")[:255], action="owner_activated")
        services.log_security_event("admin_action", "info", merchant=merchant, user=session.user, request=request, metadata={"action": "subscription_set", "plan": plan.code, "status": sub.status})
        return Response(_subscription_data(sub), status=201)


class SubscriptionDetailView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, subscription_id):
        services.require_owner_perm(request, "subscriptions.read")
        sub = Subscription.objects.select_related("plan").filter(pk=subscription_id).first()
        if sub is None:
            raise exceptions.NotFound()
        return Response(_subscription_data(sub))

    def patch(self, request, subscription_id):
        session, _ = services.require_owner_perm(request, "subscriptions.write")
        sub = Subscription.objects.select_related("plan").filter(pk=subscription_id).first()
        if sub is None:
            raise exceptions.NotFound()
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"status", "ends_at", "cancel_at_period_end", "note"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        from django.utils.dateparse import parse_datetime
        with transaction.atomic():
            before_status = sub.status
            if "status" in data:
                valid = {c for c, _ in Subscription.STATUS_CHOICES}
                if data["status"] not in valid:
                    raise exceptions.ValidationError({"status": ["Invalid status."]})
                sub.status = data["status"]
            if "ends_at" in data:
                sub.ends_at = parse_datetime(str(data["ends_at"])) if data["ends_at"] else None
            if "cancel_at_period_end" in data:
                sub.cancel_at_period_end = bool(data["cancel_at_period_end"])
            sub.save()
            SubscriptionHistory.objects.create(
                subscription=sub, action="owner_update", from_status=before_status, to_status=sub.status,
                from_plan=sub.plan.code, to_plan=sub.plan.code, note=str(data.get("note") or "")[:255], actor=session.user,
            )
        services.log_security_event("admin_action", "info", merchant_id=sub.merchant_id, user=session.user, request=request, metadata={"action": "subscription_updated", "status": sub.status})
        return Response(_subscription_data(sub))


# --- Payment requests -------------------------------------------------------

class PaymentRequestListView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        services.require_owner_perm(request, "billing.review")
        qs = PaymentRequest.objects.select_related("plan").order_by("-id")
        for key in ("status", "merchant"):
            val = request.query_params.get(key)
            if val:
                qs = qs.filter(**{key: val})
        return _paginate(request, self, qs, _payment_data)


class PaymentRequestApproveView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, payment_id):
        session, _ = services.require_owner_perm(request, "billing.review")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"mode", "duration_months", "ttl_days"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        mode = data.get("mode", "activate")
        payment, raw_code = services.approve_payment_request(
            session.user, payment_id, mode=mode, duration_months=data.get("duration_months"),
            ttl_days=data.get("ttl_days") or services.ACTIVATION_CODE_TTL_DAYS, request=request,
        )
        body = _payment_data(payment)
        body["activation_code"] = raw_code
        return Response(body)


class PaymentRequestRejectView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, payment_id):
        session, _ = services.require_owner_perm(request, "billing.review")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"reason"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        payment = services.reject_payment_request(session.user, payment_id, data.get("reason"), request=request)
        return Response(_payment_data(payment))


class ActivationCodeListView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        services.require_owner_perm(request, "billing.codes")
        qs = ActivationCode.objects.select_related("plan").order_by("-id")
        for key in ("merchant", "used", "cancelled"):
            val = request.query_params.get(key)
            if val in ("true", "false"):
                flag = val == "true"
                field = {"used": "used_at", "cancelled": "cancelled_at"}.get(key)
                qs = qs.filter(**{f"{field}__isnull": not flag})
        return _paginate(request, self, qs, _code_data)


class ActivationCodeCancelView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, code_id):
        session, _ = services.require_owner_perm(request, "billing.codes")
        code = ActivationCode.objects.filter(pk=code_id).first()
        if code is None:
            raise exceptions.NotFound()
        if code.used_at is not None:
            raise services._error(409, "activation_code_used", "Activation code has already been used.")
        if code.cancelled_at is None:
            code.cancelled_at = timezone.now()
            code.save(update_fields=["cancelled_at", "updated_at"])
        services.log_security_event("admin_action", "info", merchant=code.merchant, user=session.user, request=request, metadata={"action": "activation_code_cancelled", "code_id": code.id})
        return Response(_code_data(code))


# --- Security events & incidents -------------------------------------------

class SecurityEventListView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        services.require_owner_perm(request, "security.read")
        qs = SecurityEvent.objects.order_by("-id")
        for key in ("event_type", "severity", "merchant", "incident"):
            val = request.query_params.get(key)
            if val:
                qs = qs.filter(**{key: val})
        return _paginate(request, self, qs, _event_data)


class IncidentListCreateView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        services.require_owner_perm(request, "security.read")
        qs = SecurityIncident.objects.order_by("-id")
        for key in ("status", "severity", "merchant"):
            val = request.query_params.get(key)
            if val:
                qs = qs.filter(**{key: val})
        return _paginate(request, self, qs, _incident_data)

    def post(self, request):
        session, _ = services.require_owner_perm(request, "incidents.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"title", "summary", "severity", "merchant", "assigned_to", "event_ids"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        title = str(data.get("title") or "").strip()
        if not title:
            raise exceptions.ValidationError({"title": ["A title is required."]})
        severity = data.get("severity", "medium")
        if severity not in {c for c, _ in SecurityIncident.SEVERITY_CHOICES}:
            raise exceptions.ValidationError({"severity": ["Invalid severity."]})
        merchant = None
        if data.get("merchant"):
            merchant = Merchant.objects.filter(pk=data.get("merchant")).first()
            if merchant is None:
                raise exceptions.ValidationError({"merchant": ["Unknown merchant."]})
        assigned_to = None
        if data.get("assigned_to"):
            assigned_to = User.objects.filter(pk=data.get("assigned_to")).first()
            if assigned_to is None:
                raise exceptions.ValidationError({"assigned_to": ["Unknown user."]})
        with transaction.atomic():
            incident = SecurityIncident.objects.create(
                title=title[:200], summary=str(data.get("summary") or ""), severity=severity,
                merchant=merchant, created_by=session.user, assigned_to=assigned_to,
            )
            event_ids = data.get("event_ids") or []
            if not isinstance(event_ids, list):
                raise exceptions.ValidationError({"event_ids": ["Must be a list of event ids."]})
            if event_ids:
                SecurityEvent.objects.filter(pk__in=event_ids).update(incident=incident)
        services.log_security_event("admin_action", "info", merchant=merchant, user=session.user, request=request, metadata={"action": "incident_created", "incident_id": incident.id})
        return Response(_incident_data(incident), status=201)


class IncidentDetailView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, incident_id):
        services.require_owner_perm(request, "security.read")
        incident = SecurityIncident.objects.filter(pk=incident_id).first()
        if incident is None:
            raise exceptions.NotFound()
        body = _incident_data(incident)
        body["events"] = [_event_data(e) for e in SecurityEvent.objects.filter(incident=incident).order_by("-id")[:100]]
        return Response(body)

    def patch(self, request, incident_id):
        session, _ = services.require_owner_perm(request, "incidents.write")
        incident = SecurityIncident.objects.filter(pk=incident_id).first()
        if incident is None:
            raise exceptions.NotFound()
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"status", "severity", "assigned_to", "resolution_note", "summary"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        if "status" in data:
            if data["status"] not in {c for c, _ in SecurityIncident.STATUS_CHOICES}:
                raise exceptions.ValidationError({"status": ["Invalid status."]})
            incident.status = data["status"]
            if incident.status == "resolved" and incident.resolved_at is None:
                incident.resolved_at = timezone.now()
            elif incident.status != "resolved":
                incident.resolved_at = None
        if "severity" in data:
            if data["severity"] not in {c for c, _ in SecurityIncident.SEVERITY_CHOICES}:
                raise exceptions.ValidationError({"severity": ["Invalid severity."]})
            incident.severity = data["severity"]
        if "assigned_to" in data:
            if data["assigned_to"]:
                user = User.objects.filter(pk=data["assigned_to"]).first()
                if user is None:
                    raise exceptions.ValidationError({"assigned_to": ["Unknown user."]})
                incident.assigned_to = user
            else:
                incident.assigned_to = None
        if "resolution_note" in data:
            incident.resolution_note = str(data.get("resolution_note") or "")
        if "summary" in data:
            incident.summary = str(data.get("summary") or "")
        incident.save()
        services.log_security_event("admin_action", "info", merchant=incident.merchant, user=session.user, request=request, metadata={"action": "incident_updated", "incident_id": incident.id, "status": incident.status})
        return Response(_incident_data(incident))


class IncidentAttachEventsView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, incident_id):
        session, _ = services.require_owner_perm(request, "incidents.write")
        incident = SecurityIncident.objects.filter(pk=incident_id).first()
        if incident is None:
            raise exceptions.NotFound()
        data = request.data if isinstance(request.data, dict) else {}
        event_ids = data.get("event_ids")
        if not isinstance(event_ids, list) or not all(isinstance(x, int) for x in event_ids):
            raise exceptions.ValidationError({"event_ids": ["Must be a list of event ids."]})
        count = SecurityEvent.objects.filter(pk__in=event_ids).update(incident=incident)
        services.log_security_event("admin_action", "info", merchant=incident.merchant, user=session.user, request=request, metadata={"action": "incident_events_attached", "incident_id": incident.id, "count": count})
        return Response({"attached": count})


# --- Analytics --------------------------------------------------------------

class OwnerAnalyticsView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        services.require_owner_perm(request, "analytics.read")
        subs = Subscription.objects.select_related("plan")
        active = subs.filter(status__in=["active", "trialing"], ends_at__gt=timezone.now())
        revenue = PaymentRequest.objects.filter(status="approved").aggregate(total=Sum("amount"))["total"] or 0
        by_plan = list(active.values("plan__code").annotate(count=Count("id")).order_by("-count"))
        return Response({
            "merchants_total": Merchant.objects.count(),
            "stores_total": Store.objects.count(),
            "subscriptions": {
                "active": active.count(),
                "expired": subs.filter(status="expired").count(),
                "cancelled": subs.filter(status="cancelled").count(),
                "by_plan": [{"plan": r["plan__code"], "count": r["count"]} for r in by_plan],
            },
            "payments": {
                "pending": PaymentRequest.objects.filter(status="pending_verification").count(),
                "approved": PaymentRequest.objects.filter(status="approved").count(),
                "rejected": PaymentRequest.objects.filter(status="rejected").count(),
                "approved_total": str(revenue),
            },
            "security": {
                "events_24h": SecurityEvent.objects.filter(created_at__gte=timezone.now() - timezone.timedelta(hours=24)).count(),
                "open_incidents": SecurityIncident.objects.exclude(status="resolved").count(),
            },
        })
