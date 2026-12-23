import re

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils.text import slugify
from rest_framework.exceptions import ValidationError as DRFValidationError

from apps.accounts.models import AuditLog, Membership, Merchant, Store, User


def unique_slug(model, base, max_length=80, queryset=None):
    base = slugify(base)[:max_length] or "item"
    qs = queryset if queryset is not None else model.objects.all()
    candidate = base
    i = 2
    while qs.filter(slug=candidate).exists():
        suffix = f"-{i}"
        candidate = f"{base[: max_length - len(suffix)]}{suffix}"
        i += 1
    return candidate


def _client_ip(request):
    if request is None:
        return None
    return request.META.get("REMOTE_ADDR") or None


def log_audit(request, store, action, obj=None, before=None, after=None, reason="", merchant=None):
    merchant = merchant or (store.merchant if store else None)
    if merchant is None and obj is not None:
        merchant = getattr(obj, "merchant", None)
    return AuditLog.objects.create(
        merchant=merchant,
        store=store,
        actor=getattr(request, "user", None) if getattr(request, "user", None) and request.user.is_authenticated else None,
        action=action,
        object_type=obj.__class__.__name__ if obj is not None else "",
        object_id=str(obj.pk) if obj is not None and getattr(obj, "pk", None) is not None else "",
        before=before,
        after=after,
        reason=reason or "",
        ip=_client_ip(request),
    )


@transaction.atomic
def register_merchant(*, email, password, full_name, merchant_name, store_name):
    email = email.strip().lower()
    try:
        validate_password(password)
    except DjangoValidationError as exc:
        raise DRFValidationError({"password": list(exc.messages)})
    user = User.objects.create_user(email=email, password=password, full_name=full_name)
    merchant = Merchant.objects.create(
        name=merchant_name.strip(), slug=unique_slug(Merchant, merchant_name, 80), owner=user
    )
    store = Store.objects.create(
        merchant=merchant, name=store_name.strip(), slug=unique_slug(Store, store_name, 80)
    )
    membership = Membership.objects.create(merchant=merchant, user=user, role="owner", is_active=True)
    return user, merchant, store, membership


def normalize_phone(raw):
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("00213"):
        digits = "0" + digits[5:]
    elif digits.startswith("213"):
        digits = "0" + digits[3:]
    return digits
