from django.db.models import Q
from rest_framework import exceptions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.services import log_audit, normalize_phone
from apps.crm import services
from apps.crm.models import Customer, CustomerMergeLog, Review
from apps.crm.serializers import CustomerMergeLogSerializer, CustomerSerializer, ReviewSerializer
from common.access import get_store_access
from common.pagination import StandardCursorPagination

CUSTOMER_FIELDS = {"name", "phone", "email", "notes", "tags"}


class CustomerListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "customers.read")
        qs = Customer.objects.filter(store=store).order_by("-id")
        q = (request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(phone__icontains=q) | Q(email__icontains=q))
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(CustomerSerializer(page, many=True).data)

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "customers.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - CUSTOMER_FIELDS
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        name = str(data.get("name") or "").strip()
        phone = normalize_phone(data.get("phone"))
        if len(name) < 2:
            raise exceptions.ValidationError({"name": ["Customer name is required."]})
        if len(phone) < 9 or len(phone) > 15:
            raise exceptions.ValidationError({"phone": ["A valid phone number is required."]})
        if Customer.objects.filter(store=store, phone=phone).exists():
            exc = exceptions.APIException("A customer with this phone already exists.")
            exc.status_code = 409
            exc.default_code = "customer_exists"
            raise exc
        tags = data.get("tags") or []
        if not isinstance(tags, list):
            raise exceptions.ValidationError({"tags": ["Must be a list of strings."]})
        customer = Customer.objects.create(
            store=store, name=name[:150], phone=phone, email=str(data.get("email") or "")[:254],
            notes=str(data.get("notes") or "")[:5000], tags=[str(t)[:50] for t in tags][:50],
        )
        log_audit(request, store, "customer.created", customer, after={"name": customer.name, "phone": customer.phone})
        return Response(CustomerSerializer(customer).data, status=201)


class CustomerDetailView(APIView):
    def get(self, request, store_id, customer_id):
        store, _ = get_store_access(request, store_id, "customers.read")
        customer = Customer.objects.filter(store=store, pk=customer_id).first()
        if customer is None:
            raise exceptions.NotFound()
        return Response(CustomerSerializer(customer).data)

    def patch(self, request, store_id, customer_id):
        store, _ = get_store_access(request, store_id, "customers.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - (CUSTOMER_FIELDS - {"phone"})
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        customer = Customer.objects.filter(store=store, pk=customer_id).first()
        if customer is None:
            raise exceptions.NotFound()
        before = {"name": customer.name, "email": customer.email, "tags": customer.tags, "notes": customer.notes}
        if "name" in data:
            name = str(data["name"] or "").strip()
            if len(name) < 2:
                raise exceptions.ValidationError({"name": ["Customer name is required."]})
            customer.name = name[:150]
        if "email" in data:
            customer.email = str(data["email"] or "")[:254]
        if "notes" in data:
            customer.notes = str(data["notes"] or "")[:5000]
        if "tags" in data:
            tags = data["tags"] or []
            if not isinstance(tags, list):
                raise exceptions.ValidationError({"tags": ["Must be a list of strings."]})
            customer.tags = [str(t)[:50] for t in tags][:50]
        customer.save()
        log_audit(request, store, "customer.updated", customer, before=before, after={"name": customer.name, "email": customer.email, "tags": customer.tags})
        return Response(CustomerSerializer(customer).data)


class CustomerMergeView(APIView):
    def post(self, request, store_id, customer_id):
        store, _ = get_store_access(request, store_id, "customers.merge")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"target_id"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        try:
            target_id = int(data.get("target_id"))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"target_id": ["Invalid target customer id."]}) from exc
        target = services.merge_customers(store, customer_id, target_id, actor=request.user, request=request)
        log = CustomerMergeLog.objects.filter(store=store, target=target).first()
        return Response({"customer": CustomerSerializer(target).data, "log": CustomerMergeLogSerializer(log).data if log else None})


class ReviewListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "reviews.read")
        qs = Review.objects.filter(store=store).select_related("product", "reward_coupon").order_by("-id")
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        paginator = StandardCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(ReviewSerializer(page, many=True).data)

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "orders.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"order_item_id", "rating", "comment", "customer_id"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        try:
            order_item_id = int(data.get("order_item_id"))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"order_item_id": ["Invalid order item id."]}) from exc
        review = services.submit_review(
            store, order_item_id, data.get("rating"), data.get("comment", ""), data.get("customer_id"),
            actor=request.user, request=request,
        )
        return Response(ReviewSerializer(review).data, status=201)


class ReviewModerateView(APIView):
    def post(self, request, store_id, review_id):
        store, _ = get_store_access(request, store_id, "reviews.moderate")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"decision", "reward_value"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        review = services.moderate_review(store, review_id, data.get("decision"), actor=request.user, request=request, reward_value=data.get("reward_value", "0.00"))
        return Response(ReviewSerializer(Review.objects.select_related("product", "reward_coupon").get(pk=review.pk)).data)
