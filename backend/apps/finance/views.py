from django.http import HttpResponse
from rest_framework import exceptions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.services import log_audit
from apps.finance import services
from apps.finance.models import CodSettlement, Document, Expense, ProductCost
from apps.orders.models import Order
from common.access import get_store_access


def _dec(value, field, minimum="0.00"):
    from decimal import Decimal, InvalidOperation

    try:
        amount = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise exceptions.ValidationError({field: ["Invalid amount."]}) from exc
    if amount < Decimal(minimum):
        raise exceptions.ValidationError({field: [f"Must be at least {minimum}."]})
    return amount


def _settlement_data(s):
    return {
        "id": s.id, "order": s.order_id, "order_number": s.order.number,
        "collected_amount": f"{s.collected_amount:.2f}", "transferred_amount": f"{s.transferred_amount:.2f}",
        "shipping_fee": f"{s.shipping_fee:.2f}", "commission": f"{s.commission:.2f}",
        "expected_transfer": f"{(s.collected_amount - s.shipping_fee - s.commission):.2f}",
        "status": s.status, "statement_ref": s.statement_ref, "note": s.note,
        "collected_at": s.collected_at, "transferred_at": s.transferred_at, "reconciled_at": s.reconciled_at,
        "created_at": s.created_at,
    }


class KpiView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "finance.read")
        start, end = services.parse_date_range(request.query_params)
        return Response(services.compute_kpis(store, start, end))


class ReportView(APIView):
    def get(self, request, store_id, report):
        store, _ = get_store_access(request, store_id, "finance.read")
        start, end = services.parse_date_range(request.query_params)
        if report == "products":
            data = services.product_report(store, start, end)
        elif report == "shipping":
            data = services.shipping_report(store, start, end)
        elif report == "store":
            data = [services.compute_kpis(store, start, end)]
        else:
            raise exceptions.NotFound()
        return Response({"from": start.isoformat(), "to": end.isoformat(), "results": data, "estimated": True})


class CodSettlementListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "settlements.read")
        qs = CodSettlement.objects.filter(store=store).select_related("order").order_by("-id")
        status_filter = request.query_params.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter)
        return Response([_settlement_data(s) for s in qs[:200]])

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "settlements.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"order_id", "collected_amount", "shipping_fee", "commission", "statement_ref", "note"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        try:
            order_id = int(data.get("order_id"))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"order_id": ["Invalid order id."]}) from exc
        s = services.record_settlement_collection(
            store, order_id, data.get("collected_amount"), data.get("shipping_fee", "0.00"),
            data.get("commission", "0.00"), data.get("statement_ref", ""), data.get("note", ""),
            actor=request.user, request=request,
        )
        s = CodSettlement.objects.select_related("order").get(pk=s.pk)
        return Response(_settlement_data(s), status=201)


class CodSettlementTransferView(APIView):
    def post(self, request, store_id, settlement_id):
        store, _ = get_store_access(request, store_id, "settlements.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"transferred_amount", "statement_ref"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        s = services.record_settlement_transfer(store, settlement_id, data.get("transferred_amount"), data.get("statement_ref", ""), actor=request.user, request=request)
        s = CodSettlement.objects.select_related("order").get(pk=s.pk)
        return Response(_settlement_data(s))


class CodSettlementReconcileView(APIView):
    def post(self, request, store_id, settlement_id):
        store, _ = get_store_access(request, store_id, "settlements.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"statement_ref"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        s = services.reconcile_settlement(store, settlement_id, data.get("statement_ref", ""), actor=request.user, request=request)
        s = CodSettlement.objects.select_related("order").get(pk=s.pk)
        return Response(_settlement_data(s))


class ProductCostListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "finance.read")
        qs = ProductCost.objects.filter(store=store).select_related("product").order_by("-effective_from", "-id")[:200]
        return Response([
            {"id": c.id, "product": c.product_id, "product_name": c.product.name, "variant": c.variant_id, "cost": f"{c.cost:.2f}", "effective_from": c.effective_from}
            for c in qs
        ])

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "finance.manage")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"product_id", "variant_id", "cost", "effective_from"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        from django.utils.dateparse import parse_date

        from apps.catalog.models import Product, ProductVariant

        product = Product.objects.filter(pk=data.get("product_id"), store=store).first()
        if product is None:
            raise exceptions.ValidationError({"product_id": ["Unknown product."]})
        variant = None
        if data.get("variant_id"):
            variant = ProductVariant.objects.filter(pk=data.get("variant_id"), product=product).first()
            if variant is None:
                raise exceptions.ValidationError({"variant_id": ["Unknown variant."]})
        cost = _dec(data.get("cost"), "cost")
        effective = parse_date(str(data.get("effective_from") or ""))
        if effective is None:
            raise exceptions.ValidationError({"effective_from": ["Use YYYY-MM-DD."]})
        c = ProductCost.objects.create(store=store, product=product, variant=variant, cost=cost, effective_from=effective)
        log_audit(request, store, "product_cost.created", c, after={"product": product.id, "cost": f"{cost:.2f}", "effective_from": effective.isoformat()})
        return Response({"id": c.id, "product": c.product_id, "variant": c.variant_id, "cost": f"{c.cost:.2f}", "effective_from": c.effective_from}, status=201)


class ExpenseListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "finance.read")
        qs = Expense.objects.filter(store=store).order_by("-incurred_at", "-id")[:200]
        return Response([
            {"id": e.id, "category": e.category, "amount": f"{e.amount:.2f}", "incurred_at": e.incurred_at, "note": e.note}
            for e in qs
        ])

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "finance.manage")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"category", "amount", "incurred_at", "note"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        from django.utils.dateparse import parse_date

        if data.get("category") not in {c for c, _ in Expense.CATEGORY_CHOICES}:
            raise exceptions.ValidationError({"category": ["Invalid expense category."]})
        amount = _dec(data.get("amount"), "amount", "0.01")
        incurred = parse_date(str(data.get("incurred_at") or ""))
        if incurred is None:
            raise exceptions.ValidationError({"incurred_at": ["Use YYYY-MM-DD."]})
        e = Expense.objects.create(store=store, category=data["category"], amount=amount, incurred_at=incurred, note=str(data.get("note") or "")[:2000], created_by=request.user)
        log_audit(request, store, "expense.created", e, after={"category": e.category, "amount": f"{amount:.2f}"})
        return Response({"id": e.id, "category": e.category, "amount": f"{e.amount:.2f}", "incurred_at": e.incurred_at, "note": e.note}, status=201)


class DocumentListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "finance.read")
        qs = Document.objects.filter(store=store).order_by("-id")[:100]
        return Response([
            {"id": d.id, "kind": d.kind, "number": d.number, "snapshot": d.snapshot, "created_at": d.created_at}
            for d in qs
        ])

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "finance.manage")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"kind", "from", "to", "return_request_id"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        kind = data.get("kind")
        if kind == "monthly_financial":
            start, end = services.parse_date_range(data)
            snapshot = {
                "store": store.name,
                "kpis": services.compute_kpis(store, start, end),
                "products": services.product_report(store, start, end)[:30],
                "shipping": services.shipping_report(store, start, end),
            }
        elif kind in ("return", "exchange"):
            from apps.returns.models import ReturnRequest
            from apps.returns.serializers import ReturnRequestSerializer

            rr = ReturnRequest.objects.filter(pk=data.get("return_request_id"), store=store).prefetch_related("items", "refunds").first()
            if rr is None:
                raise exceptions.ValidationError({"return_request_id": ["Unknown return request."]})
            snapshot = {"store": store.name, "return": ReturnRequestSerializer(rr).data}
        else:
            raise exceptions.ValidationError({"kind": ["Invalid document kind."]})
        doc = services.generate_document(store, kind, snapshot, actor=request.user, request=request)
        return Response({"id": doc.id, "kind": doc.kind, "number": doc.number, "snapshot": doc.snapshot, "created_at": doc.created_at}, status=201)


class FinanceReportPdfView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "finance.read")
        start, end = services.parse_date_range(request.query_params)
        pdf = services.render_finance_report_pdf(store, start, end)
        response = HttpResponse(pdf, content_type="application/pdf")
        filename = f"finance-report-{start.isoformat()}-{end.isoformat()}.pdf"
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


class DocumentPdfView(APIView):
    def get(self, request, store_id, document_id):
        store, _ = get_store_access(request, store_id, "finance.read")
        doc = Document.objects.filter(store=store, pk=document_id).first()
        if doc is None:
            raise exceptions.NotFound()
        pdf = services.render_pdf(doc)
        response = HttpResponse(pdf, content_type="application/pdf")
        response["Content-Disposition"] = f'inline; filename="{doc.number}.pdf"'
        return response
