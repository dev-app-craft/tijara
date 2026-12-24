import base64
import hashlib
import hmac
import secrets
import struct
import time
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import authenticate
from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions
from rest_framework.authtoken.models import Token

from apps.owner.models import (
    ActivationCode, OwnerMembership, OwnerSession, OwnerTotp, PaymentRequest, Plan,
    SecurityEvent, Subscription, SubscriptionHistory,
)

OWNER_SESSION_TTL_HOURS = 8
OWNER_MFA_CHALLENGE_MINUTES = 10
ACTIVATION_CODE_TTL_DAYS = 30
MFA_REQUIRED_TTL_SECONDS = 30

BASE_LIMITS = {
    "stores": 1, "staff": 1, "products": 10, "orders_monthly": 50, "funnels": 1,
    "mcp_enabled": False, "funnels_enabled": False, "analytics_enabled": False, "webhooks_enabled": False,
}
DEFAULT_LIMITS = {
    "stores": 5, "staff": 50, "products": 5000, "orders_monthly": 100000, "funnels": 5,
    "mcp_enabled": True, "funnels_enabled": True, "analytics_enabled": True, "webhooks_enabled": True,
}

ROLE_PERMS = {
    "super_admin": {"*"},
    "finance_admin": {"plans.read", "merchants.read", "subscriptions.read", "subscriptions.write", "billing.review", "billing.codes", "analytics.read"},
    "support_admin": {"merchants.read", "subscriptions.read", "security.read", "incidents.write"},
    "security_admin": {"merchants.read", "security.read", "security.write", "sessions.revoke", "incidents.write"},
    "analytics_admin": {"merchants.read", "analytics.read"},
}


def _error(status_code, code, message):
    exc = exceptions.APIException(message)
    exc.status_code = status_code
    exc.default_code = code
    return exc


# --- TOTP ------------------------------------------------------------------

def generate_totp_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii")


def totp_code(secret, for_time=None, step=30, digits=6):
    key = base64.b32decode(secret.upper() + "=" * ((8 - len(secret) % 8) % 8))
    counter = int((for_time if for_time is not None else time.time()) // step)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(code % (10 ** digits)).zfill(digits)


def verify_totp(secret, code, window=1):
    if not secret or not code:
        return False
    now = time.time()
    code = str(code).strip()
    for delta in range(-window, window + 1):
        if hmac.compare_digest(totp_code(secret, for_time=now + delta * 30), code):
            return True
    return False


def provision_owner(user, role="super_admin"):
    user.is_platform_staff = True
    user.is_staff = True
    user.save(update_fields=["is_platform_staff", "is_staff"])
    membership, _ = OwnerMembership.objects.update_or_create(user=user, defaults={"role": role, "is_active": True})
    totp, _ = OwnerTotp.objects.get_or_create(user=user, defaults={"secret": generate_totp_secret()})
    return membership, totp


# --- Owner sessions --------------------------------------------------------

def _hash(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def owner_login(email, password, request=None):
    user = authenticate(request, email=str(email or "").lower().strip(), password=password)
    valid = user is not None and user.is_active and user.is_platform_staff
    membership = OwnerMembership.objects.filter(user=user, is_active=True).first() if valid else None
    if not valid or membership is None:
        log_security_event("login_failed", "warning", user=user if valid else None, request=request, metadata={"surface": "owner", "email": str(email or "")[:120]})
        raise _error(401, "authentication_failed", "Invalid owner credentials.")
    if not OwnerTotp.objects.filter(user=user).exists():
        raise _error(403, "mfa_not_provisioned", "MFA is not provisioned for this owner account.")
    raw = "own_" + secrets.token_urlsafe(32)
    session = OwnerSession.objects.create(
        user=user, token_hash=_hash(raw), mfa_verified=False,
        expires_at=timezone.now() + timedelta(minutes=OWNER_MFA_CHALLENGE_MINUTES),
        ip=(request.META.get("REMOTE_ADDR", "") if request else ""),
        user_agent=(request.headers.get("User-Agent", "")[:255] if request else ""),
    )
    return session, raw


@transaction.atomic
def owner_verify_mfa(raw_token, code):
    session = OwnerSession.objects.select_for_update().filter(token_hash=_hash(raw_token or "")).first()
    if session is None or session.revoked_at is not None or session.expires_at < timezone.now():
        raise _error(401, "session_expired", "Owner session expired; sign in again.")
    if session.mfa_verified:
        return session
    totp = OwnerTotp.objects.filter(user=session.user).first()
    if totp is None or not verify_totp(totp.secret, code):
        log_security_event("login_failed", "high", user=session.user, metadata={"surface": "owner_mfa"})
        raise _error(401, "mfa_invalid", "Invalid MFA code.")
    session.mfa_verified = True
    session.expires_at = timezone.now() + timedelta(hours=OWNER_SESSION_TTL_HOURS)
    session.save(update_fields=["mfa_verified", "expires_at"])
    if totp.confirmed_at is None:
        totp.confirmed_at = timezone.now()
        totp.save(update_fields=["confirmed_at"])
    return session


def authenticate_owner(request):
    raw = request.headers.get("X-Owner-Token", "")
    if not raw.startswith("own_"):
        raise _error(401, "owner_auth_required", "Owner authentication required.")
    session = OwnerSession.objects.select_related("user", "user__owner_membership").filter(token_hash=_hash(raw)).first()
    now = timezone.now()
    if session is None or session.revoked_at is not None or session.expires_at < now:
        raise _error(401, "owner_auth_required", "Owner session is invalid or expired.")
    if not session.mfa_verified:
        raise _error(403, "mfa_required", "Complete MFA verification first.")
    membership = OwnerMembership.objects.filter(user=session.user, is_active=True).first()
    if membership is None or not session.user.is_active:
        raise _error(403, "owner_forbidden", "Owner access has been revoked.")
    session.last_used_at = now
    session.save(update_fields=["last_used_at"])
    return session, membership


def role_allows(role, perm):
    perms = ROLE_PERMS.get(role, set())
    return "*" in perms or perm in perms


def require_owner_perm(request, perm):
    session, membership = authenticate_owner(request)
    if not role_allows(membership.role, perm):
        log_security_event("privilege_escalation", "warning", user=session.user, request=request, metadata={"surface": "owner", "perm": perm, "role": membership.role})
        raise _error(403, "owner_forbidden", "Your owner role does not allow this action.")
    return session, membership


# --- Security events -------------------------------------------------------

def log_security_event(event_type, severity="info", merchant=None, merchant_id=None, user=None, request=None, metadata=None):
    try:
        if merchant is None and merchant_id is not None:
            merchant = {"pk": merchant_id}
        return SecurityEvent.objects.create(
            event_type=event_type, severity=severity, merchant=merchant, user=user,
            ip=(request.META.get("REMOTE_ADDR", "") if request is not None else ""),
            metadata=metadata or {},
        )
    except Exception:  # pragma: no cover - security logging must never break a request
        return None


# --- Subscriptions & entitlements ------------------------------------------

def _add_months(dt, months):
    from datetime import datetime as _dt
    # 30-day months keep billing predictable and timezone-safe.
    return dt + timedelta(days=30 * int(months))


def current_subscription(merchant, now=None):
    now = now or timezone.now()
    sub = Subscription.objects.select_related("plan").filter(merchant=merchant).order_by("-id").first()
    if sub is None:
        return None
    if sub.status in ("active", "trialing") and sub.ends_at is not None and sub.ends_at <= now:
        old_status = sub.status
        sub.status = "expired"
        sub.save(update_fields=["status", "updated_at"])
        SubscriptionHistory.objects.create(subscription=sub, action="expired", from_status=old_status, to_status="expired", from_plan=sub.plan.code, to_plan=sub.plan.code)
    return sub


def get_entitlements(merchant):
    sub = current_subscription(merchant)
    if sub is None:
        return {"plan": None, "subscription_id": None, "status": "active", "limits": dict(DEFAULT_LIMITS), "starts_at": None, "ends_at": None, "expired": False}
    limits = dict(BASE_LIMITS)
    limits.update(sub.plan.limits or {})
    expired = sub.status in ("expired", "cancelled")
    return {
        "plan": {"code": sub.plan.code, "name": sub.plan.name, "price_monthly": str(sub.plan.price_monthly)},
        "subscription_id": sub.id, "status": sub.status, "limits": limits,
        "starts_at": sub.starts_at, "ends_at": sub.ends_at, "expired": expired,
    }


def merchant_is_expired(merchant):
    return bool(get_entitlements(merchant)["expired"])


def enforce_limit(merchant, key, current_count):
    ent = get_entitlements(merchant)
    if ent["expired"]:
        raise _error(402, "subscription_expired", "Your subscription has expired. Reading and exporting remain available; renew to add or change data.")
    limit = ent["limits"].get(key)
    if limit is not None and current_count >= int(limit):
        raise _error(402, "plan_limit_reached", f"Plan limit reached for {key}. Upgrade your plan to continue.")


def enforce_feature(merchant, key):
    ent = get_entitlements(merchant)
    if ent["expired"]:
        raise _error(402, "subscription_expired", "Your subscription has expired. Reading and exporting remain available; renew to publish or create.")
    if not ent["limits"].get(key, False):
        raise _error(402, "feature_not_in_plan", f"Feature '{key}' is not included in your current plan.")


def activate_subscription(merchant, plan, months, actor=None, note="", action="activated", payment=None):
    months = int(months)
    now = timezone.now()
    current = Subscription.objects.select_for_update().filter(merchant=merchant).order_by("-id").first()
    usable = current is not None and current.status in ("active", "trialing") and current.ends_at is not None and current.ends_at > now
    if usable:
        base = current.ends_at
        before = {"status": current.status, "plan": current.plan.code if current.plan_id else "", "ends_at": current.ends_at.isoformat()}
        current.plan = plan
        current.status = "active"
        current.ends_at = _add_months(base, months)
        current.save(update_fields=["plan", "status", "ends_at", "updated_at"])
        sub = current
        SubscriptionHistory.objects.create(
            subscription=sub, action=action, from_status=before["status"], to_status="active",
            from_plan=before["plan"], to_plan=plan.code, months=months, note=note[:255], actor=actor,
        )
    else:
        from_status = current.status if current else ""
        from_plan = current.plan.code if current and current.plan_id else ""
        sub = Subscription.objects.create(merchant=merchant, plan=plan, status="active", starts_at=now, ends_at=_add_months(now, months))
        SubscriptionHistory.objects.create(
            subscription=sub, action=action, from_status=from_status, to_status="active",
            from_plan=from_plan, to_plan=plan.code, months=months, note=note[:255], actor=actor,
        )
    return sub


def set_subscription(merchant, plan, status, ends_at=None, actor=None, note=""):
    now = timezone.now()
    current = Subscription.objects.select_for_update().filter(merchant=merchant).order_by("-id").first()
    if current is None:
        sub = Subscription.objects.create(merchant=merchant, plan=plan, status=status, starts_at=now, ends_at=ends_at)
        SubscriptionHistory.objects.create(subscription=sub, action="created", to_status=status, to_plan=plan.code, note=note[:255], actor=actor)
        return sub
    from_status, from_plan = current.status, current.plan.code
    current.plan = plan
    current.status = status
    if ends_at is not None:
        current.ends_at = ends_at
    current.save()
    SubscriptionHistory.objects.create(subscription=current, action="owner_update", from_status=from_status, to_status=status, from_plan=from_plan, to_plan=plan.code, note=note[:255], actor=actor)
    return current


# --- CCP manual payments & activation codes --------------------------------

@transaction.atomic
def create_payment_request(merchant, user, plan_code, duration_months, reference, amount, receipt=None):
    plan = Plan.objects.filter(code=str(plan_code or "").strip(), is_active=True).first()
    if plan is None:
        raise exceptions.ValidationError({"plan_code": ["Unknown or inactive plan."]})
    try:
        months = int(duration_months)
    except (TypeError, ValueError) as exc:
        raise exceptions.ValidationError({"duration_months": ["Must be an integer."]}) from exc
    if months != 1:
        raise exceptions.ValidationError({"duration_months": ["Monthly billing only: duration must be 1 month."]})
    reference = str(reference or "").strip()
    if len(reference) < 4 or len(reference) > 80:
        raise exceptions.ValidationError({"reference": ["A payment reference between 4 and 80 characters is required."]})
    if PaymentRequest.objects.filter(reference=reference).exists():
        raise _error(409, "payment_reference_exists", "This payment reference has already been submitted.")
    try:
        amount = Decimal(str(amount))
    except Exception as exc:
        raise exceptions.ValidationError({"amount": ["Invalid amount."]}) from exc
    if amount <= 0:
        raise exceptions.ValidationError({"amount": ["Amount must be positive."]})
    digest = ""
    if receipt is not None:
        if receipt.size > 5 * 1024 * 1024:
            raise exceptions.ValidationError({"receipt": ["Receipt file must be 5 MB or smaller."]})
        head = receipt.read(8)
        receipt.seek(0)
        allowed = (b"\x89PNG", b"\xff\xd8\xff", b"%PDF", b"GIF8")
        if not any(head.startswith(sig) for sig in allowed):
            raise exceptions.ValidationError({"receipt": ["Receipt must be a PNG, JPEG, GIF or PDF file."]})
        hasher = hashlib.sha256()
        for chunk in receipt.chunks():
            hasher.update(chunk)
        digest = hasher.hexdigest()
        receipt.seek(0)
    return PaymentRequest.objects.create(
        merchant=merchant, plan=plan, duration_months=months, reference=reference, amount=amount,
        receipt_file=receipt if receipt is not None else "", receipt_sha256=digest, submitted_by=user, status="pending_verification",
    )


@transaction.atomic
def approve_payment_request(owner_user, payment_id, mode="activate", duration_months=None, ttl_days=ACTIVATION_CODE_TTL_DAYS, request=None):
    payment = PaymentRequest.objects.select_for_update().select_related("plan", "merchant").filter(pk=payment_id).first()
    if payment is None:
        raise exceptions.NotFound()
    if payment.status != "pending_verification":
        raise _error(409, "payment_already_reviewed", "Payment request has already been reviewed.")
    months = int(duration_months or payment.duration_months)
    if months != 1:
        raise exceptions.ValidationError({"duration_months": ["Monthly billing only: duration must be 1 month."]})
    raw_code = None
    if mode == "activate":
        activate_subscription(payment.merchant, payment.plan, months, actor=owner_user, note=f"CCP payment {payment.reference}", action="ccp_activated", payment=payment)
    elif mode == "code":
        raw_code = "TJ-" + "-".join(secrets.token_hex(2).upper() for _ in range(4))
        ActivationCode.objects.create(
            merchant=payment.merchant, payment=payment, plan=payment.plan, duration_months=months,
            code_hash=_hash(raw_code), code_hint=raw_code[-4:],
            expires_at=timezone.now() + timedelta(days=int(ttl_days)), created_by=owner_user,
        )
    else:
        raise exceptions.ValidationError({"mode": ["Must be activate or code."]})
    payment.status = "approved"
    payment.reviewed_by = owner_user
    payment.reviewed_at = timezone.now()
    payment.save(update_fields=["status", "reviewed_by", "reviewed_at", "updated_at"])
    log_security_event("admin_action", "info", merchant=payment.merchant, user=owner_user, request=request, metadata={"action": "payment_approved", "payment_id": payment.id, "mode": mode})
    return payment, raw_code


@transaction.atomic
def reject_payment_request(owner_user, payment_id, reason, request=None):
    reason = str(reason or "").strip()
    if not reason:
        raise exceptions.ValidationError({"reason": ["A rejection reason is required."]})
    payment = PaymentRequest.objects.select_for_update().select_related("merchant").filter(pk=payment_id).first()
    if payment is None:
        raise exceptions.NotFound()
    if payment.status != "pending_verification":
        raise _error(409, "payment_already_reviewed", "Payment request has already been reviewed.")
    payment.status = "rejected"
    payment.rejection_reason = reason[:2000]
    payment.reviewed_by = owner_user
    payment.reviewed_at = timezone.now()
    payment.save(update_fields=["status", "rejection_reason", "reviewed_by", "reviewed_at", "updated_at"])
    log_security_event("admin_action", "info", merchant=payment.merchant, user=owner_user, request=request, metadata={"action": "payment_rejected", "payment_id": payment.id})
    return payment


@transaction.atomic
def redeem_activation_code(merchant, raw_code, actor=None):
    code_hash = _hash(str(raw_code or "").strip().upper())
    code = ActivationCode.objects.select_for_update().select_related("plan").filter(code_hash=code_hash).first()
    if code is None or code.merchant_id != merchant.id:
        raise _error(400, "invalid_activation_code", "Activation code is invalid.")
    now = timezone.now()
    if code.cancelled_at is not None:
        raise _error(409, "activation_code_cancelled", "Activation code has been cancelled.")
    if code.used_at is not None:
        raise _error(409, "activation_code_used", "Activation code has already been used.")
    if code.expires_at <= now:
        raise _error(409, "activation_code_expired", "Activation code has expired.")
    code.used_at = now
    code.save(update_fields=["used_at", "updated_at"])
    sub = activate_subscription(merchant, code.plan, code.duration_months, actor=actor, note=f"Activation code {code.code_hint}", action="code_redeemed")
    log_security_event("admin_action", "info", merchant=merchant, user=actor, metadata={"action": "activation_code_redeemed", "code_id": code.id})
    return sub, code


def revoke_merchant_sessions(merchant, actor, reason, request=None):
    from apps.mcp.models import McpConnection

    users = [m.user_id for m in merchant.memberships.all()]
    tokens_revoked = Token.objects.filter(user_id__in=users).delete()[0] if users else 0
    mcp_count = McpConnection.objects.filter(merchant=merchant, is_active=True).update(is_active=False, revoked_at=timezone.now())
    log_security_event("admin_action", "high", merchant=merchant, user=actor, request=request, metadata={"action": "revoke_sessions", "tokens_revoked": tokens_revoked, "mcp_revoked": mcp_count, "reason": reason[:200]})
    return {"tokens_revoked": tokens_revoked, "mcp_connections_revoked": mcp_count}
