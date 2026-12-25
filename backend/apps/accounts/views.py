from django.contrib.auth import authenticate
from django.db import transaction
from django.db.models import Q
from rest_framework import exceptions, status
from rest_framework.authtoken.models import Token
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import AuditLog, Membership, Merchant, Store, User
from apps.accounts.serializers import (
    AuditLogSerializer, LoginSerializer, MemberSerializer, MemberUpdateSerializer,
    RegisterSerializer, StoreSerializer, UserSerializer,
)
from apps.accounts.services import log_audit, register_merchant, unique_slug
from common.access import ROLE_PERMISSIONS, get_merchant_access, get_store_access, has_perm, require_merchant_wide
from common.errors import error_response
from common.pagination import StandardCursorPagination


class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        s = RegisterSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        try:
            user, merchant, store, membership = register_merchant(**s.validated_data)
        except exceptions.ValidationError as exc:
            return error_response("validation_error", "Validation failed.", 400, exc.detail)
        token = Token.objects.create(user=user)
        return Response(
            {
                "user": UserSerializer(user).data,
                "merchant": {"id": merchant.id, "name": merchant.name, "slug": merchant.slug},
                "store": StoreSerializer(store).data,
                "membership": {"id": membership.id, "role": membership.role},
                "token": token.key,
            },
            status=status.HTTP_201_CREATED,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        s = LoginSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = authenticate(request, email=s.validated_data["email"].lower(), password=s.validated_data["password"])
        if user is None or not user.is_active:
            try:
                from apps.owner.services import log_security_event
                from apps.accounts.models import User as _User
                log_security_event(
                    "login_failed", "warning",
                    user=_User.objects.filter(email=s.validated_data["email"].lower()).first(),
                    request=request, metadata={"surface": "api", "email": s.validated_data["email"].lower()[:120]},
                )
            except Exception:  # pragma: no cover
                pass
            return error_response("authentication_failed", "Invalid email or password.", 401)
        token, _ = Token.objects.get_or_create(user=user)
        return Response({"token": token.key, "user": UserSerializer(user).data})


class LogoutView(APIView):
    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    def get(self, request):
        memberships = Membership.objects.filter(user=request.user, is_active=True).select_related("merchant")
        return Response(
            {
                "user": UserSerializer(request.user).data,
                "memberships": [
                    {"id": m.id, "merchant": m.merchant_id, "role": m.role, "store": m.store_id}
                    for m in memberships
                ],
            }
        )

    def patch(self, request):
        s = UserSerializer(request.user, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(s.data)


class StoreListCreateView(APIView):
    def get(self, request):
        merchant_ids = Membership.objects.filter(
            user=request.user, is_active=True, store__isnull=True,
        ).values_list("merchant_id", flat=True)
        store_ids = Membership.objects.filter(
            user=request.user, is_active=True, store__isnull=False,
        ).values_list("store_id", flat=True)
        qs = Store.objects.filter(Q(merchant_id__in=merchant_ids) | Q(id__in=store_ids)).distinct().order_by("id")
        return Response(StoreSerializer(qs, many=True).data)

    def post(self, request):
        membership = Membership.objects.filter(
            user=request.user, is_active=True, store__isnull=True, role__in=("owner", "manager"),
        ).select_related("merchant").order_by("id").first()
        if membership is None:
            raise exceptions.PermissionDenied()
        s = StoreSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        from apps.owner.services import enforce_limit
        enforce_limit(membership.merchant, "stores", Store.objects.filter(merchant=membership.merchant, is_active=True).count())
        slug = s.validated_data.get("slug") or unique_slug(Store, s.validated_data["name"])
        if Store.objects.filter(slug=slug).exists():
            return error_response("conflict", "Store slug already exists.", 409)
        with transaction.atomic():
            store = s.save(merchant=membership.merchant, slug=slug)
            log_audit(request, store, "store.created", store, after={"name": store.name, "slug": store.slug})
        return Response(StoreSerializer(store).data, status=status.HTTP_201_CREATED)


class StoreDetailView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "store.read")
        return Response(StoreSerializer(store).data)

    def patch(self, request, store_id):
        store, membership = get_store_access(request, store_id, "store.update")
        s = StoreSerializer(store, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        before = {"name": store.name, "is_active": store.is_active, "settings": store.settings}
        s.save()
        log_audit(
            request, store, "store.updated", store, before=before,
            after={"name": store.name, "is_active": store.is_active, "settings": store.settings},
            reason=str(request.data.get("reason", ""))[:500],
        )
        return Response(StoreSerializer(store).data)


class StoreMembersView(APIView):
    def get(self, request, store_id):
        store, membership = get_store_access(request, store_id, "staff.read")
        require_merchant_wide(store.merchant, membership, request)
        qs = Membership.objects.filter(merchant=store.merchant).select_related("user").order_by("id")
        return Response(MemberSerializer(qs, many=True).data)

    def post(self, request, store_id):
        store, membership = get_store_access(request, store_id, "staff.invite")
        require_merchant_wide(store.merchant, membership, request)
        s = MemberSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        role = s.validated_data["role"]
        if membership.role != "owner":
            actor_perms = ROLE_PERMISSIONS.get(membership.role, set())
            target_perms = ROLE_PERMISSIONS.get(role, set())
            if "*" not in actor_perms and not target_perms.issubset(actor_perms):
                raise exceptions.PermissionDenied()
        user = User.objects.filter(email=s.validated_data["email"].lower()).first()
        if user is None:
            return error_response("validation_error", "User must register before being added.", 400, {"email": ["No registered user with this email."]})
        if Membership.objects.filter(merchant=store.merchant, user=user).exists():
            return error_response("conflict", "User is already a member.", 409)
        from apps.owner.services import enforce_limit
        enforce_limit(store.merchant, "staff", Membership.objects.filter(merchant=store.merchant, is_active=True).exclude(role="owner").count())
        with transaction.atomic():
            m = Membership.objects.create(merchant=store.merchant, user=user, role=role, is_active=True)
            log_audit(request, store, "member.added", m, after={"email": user.email, "role": role})
        return Response(MemberSerializer(m).data, status=status.HTTP_201_CREATED)


class StoreMemberDetailView(APIView):
    def patch(self, request, store_id, member_id):
        store, actor = get_store_access(request, store_id, "staff.invite")
        if actor.role != "owner":
            raise exceptions.PermissionDenied()
        require_merchant_wide(store.merchant, actor, request)
        m = Membership.objects.filter(pk=member_id, merchant=store.merchant).select_related("user").first()
        if m is None:
            raise exceptions.NotFound()
        s = MemberUpdateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        new_role = s.validated_data.get("role", m.role)
        new_active = s.validated_data.get("is_active", m.is_active)
        if m.role == "owner" and (new_role != "owner" or not new_active):
            owners = Membership.objects.filter(merchant=store.merchant, role="owner", is_active=True).exclude(pk=m.pk).count()
            if owners == 0:
                return error_response("conflict", "Merchant must keep at least one active owner.", 409)
        before = {"role": m.role, "is_active": m.is_active}
        m.role, m.is_active = new_role, new_active
        if not m.is_active:
            Token.objects.filter(user=m.user).delete()
        m.save(update_fields=["role", "is_active", "updated_at"])
        log_audit(request, store, "member.updated", m, before=before, after={"role": m.role, "is_active": m.is_active})
        return Response(MemberSerializer(m).data)


class StoreAuditView(APIView):
    def get(self, request, store_id):
        store, membership = get_store_access(request, store_id, "audit.read")
        qs = AuditLog.objects.filter(merchant=store.merchant)
        if membership.store_id is not None:
            qs = qs.filter(store=store)
        else:
            qs = qs.filter(Q(store=store) | Q(store__isnull=True))
        qs = qs.select_related("actor")
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(AuditLogSerializer(page, many=True).data)
