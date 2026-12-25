from django.db.models import Q
from rest_framework import exceptions

ROLE_PERMISSIONS = {
    "owner": {"*"},
    "manager": {
        "store.read", "store.update", "staff.read", "staff.invite", "audit.read",
        "catalog.read", "catalog.write", "orders.read", "orders.write", "orders.confirm",
        "orders.edit", "orders.ship", "inventory.read", "inventory.write", "shipping.read",
        "shipping.manage", "returns.read", "returns.write", "returns.inspect", "returns.approve",
        "customers.read", "customers.write", "customers.merge", "reviews.read", "reviews.moderate",
        "finance.read", "settlements.read", "settlements.write",
        "webhooks.read", "webhooks.write", "funnels.read", "funnels.write", "funnels.publish",
        "marketing.read", "marketing.write", "subscription.read", "subscription.manage", "mcp.read", "mcp.write", "mcp.approve",
    },
    "order_staff": {
        "store.read", "catalog.read", "orders.read", "orders.write", "orders.confirm",
        "orders.edit", "orders.ship", "shipping.read", "returns.read", "returns.write",
        "customers.read", "customers.write", "reviews.read",
    },
    "inventory_staff": {
        "store.read", "catalog.read", "catalog.write", "inventory.read", "inventory.write",
        "orders.read", "returns.read", "returns.inspect", "shipping.read",
    },
    "finance": {
        "store.read", "orders.read", "finance.read", "finance.manage", "settlements.read",
        "settlements.write", "returns.read", "returns.approve",
        "reviews.read", "subscription.read", "subscription.manage",
    },
    "viewer": {
        "store.read", "catalog.read", "orders.read", "inventory.read", "shipping.read",
        "returns.read", "reviews.read", "funnels.read", "webhooks.read", "marketing.read",
        "subscription.read",
    },
}

ROLE_CHOICES = [
    ("owner", "Owner"),
    ("manager", "Manager"),
    ("order_staff", "Order staff"),
    ("inventory_staff", "Inventory staff"),
    ("finance", "Finance"),
    ("viewer", "Viewer"),
]


def has_perm(role, perm):
    perms = ROLE_PERMISSIONS.get(role, set())
    return "*" in perms or perm in perms


def get_membership(user, merchant, store=None):
    from apps.accounts.models import Membership

    qs = Membership.objects.filter(user=user, merchant=merchant, is_active=True)
    if store is not None:
        qs = qs.filter(Q(store=store) | Q(store__isnull=True))
    return qs.order_by("-id").first()


def get_store_access(request, store_id, perm=None):
    from apps.accounts.models import Store

    store = Store.objects.select_related("merchant").filter(pk=store_id, is_active=True).first()
    if store is None:
        raise exceptions.NotFound()
    membership = get_membership(request.user, store.merchant, store)
    if membership is None:
        _log_security("cross_tenant", "warning", merchant=store.merchant, user=getattr(request, "user", None), request=request, metadata={"store": store.id, "path": getattr(request, "path", "")})
        raise exceptions.NotFound()
    if perm and not has_perm(membership.role, perm):
        _log_security("privilege_escalation", "warning", merchant=store.merchant, user=getattr(request, "user", None), request=request, metadata={"store": store.id, "role": membership.role, "perm": perm, "path": getattr(request, "path", "")})
        raise exceptions.PermissionDenied()
    return store, membership


def _log_security(event_type, severity, merchant=None, user=None, request=None, metadata=None):
    try:
        from apps.owner.services import log_security_event
        if user is not None and not getattr(user, "is_authenticated", False):
            user = None
        log_security_event(event_type, severity, merchant=merchant, user=user, request=request, metadata=metadata)
    except Exception:  # pragma: no cover - security logging must never break a request
        pass


def get_merchant_access(request, merchant_id, perm=None):
    from apps.accounts.models import Membership, Merchant

    merchant = Merchant.objects.filter(pk=merchant_id).first()
    if merchant is None:
        raise exceptions.NotFound()
    membership = Membership.objects.filter(user=request.user, merchant=merchant, is_active=True, store__isnull=True).order_by("-id").first()
    if membership is None:
        _log_security("cross_tenant", "warning", merchant=merchant, user=getattr(request, "user", None), request=request, metadata={"merchant": merchant.id, "path": getattr(request, "path", "")})
        raise exceptions.NotFound()
    if perm and not has_perm(membership.role, perm):
        _log_security("privilege_escalation", "warning", merchant=merchant, user=getattr(request, "user", None), request=request, metadata={"merchant": merchant.id, "role": membership.role, "perm": perm, "path": getattr(request, "path", "")})
        raise exceptions.PermissionDenied()
    return merchant, membership


def require_merchant_wide(merchant, membership, request=None):
    if getattr(membership, "store_id", None) is not None:
        _log_security(
            "privilege_escalation", "warning", merchant=merchant, user=getattr(request, "user", None), request=request,
            metadata={"reason": "store_scoped_membership", "store": membership.store_id, "role": membership.role, "path": getattr(request, "path", "") if request else ""},
        )
        raise exceptions.PermissionDenied()

