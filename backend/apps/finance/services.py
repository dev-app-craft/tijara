import io
from datetime import date, datetime, timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, F, Q, Sum
from django.utils import timezone
from rest_framework import exceptions
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from apps.accounts.services import log_audit
from apps.finance.models import CodSettlement, Document, Expense, ProductCost
from apps.orders.models import Order, OrderItem
from apps.returns.models import RefundRecord, ReturnRequest

ZERO = Decimal("0.00")


def _money(value):
    return f"{(value or ZERO):.2f}"


def _conflict(code, message):
    exc = exceptions.APIException(message)
    exc.status_code = 409
    exc.default_code = code
    return exc


def parse_date_range(params):
    today = timezone.localdate()
    raw_from = params.get("from")
    raw_to = params.get("to")
    try:
        start = date.fromisoformat(raw_from) if raw_from else today - timedelta(days=29)
        end = date.fromisoformat(raw_to) if raw_to else today
    except ValueError as exc:
        raise exceptions.ValidationError({"from": ["Dates must be ISO YYYY-MM-DD."]}) from exc
    if start > end:
        raise exceptions.ValidationError({"from": ["Start date must be before end date."]})
    return start, end


def latest_cost(product_id, variant_id, on_date):
    qs = ProductCost.objects.filter(product_id=product_id, effective_from__lte=on_date)
    if variant_id:
        variant_cost = qs.filter(variant_id=variant_id).order_by("-effective_from", "-id").first()
        if variant_cost:
            return variant_cost.cost
    cost = qs.filter(variant__isnull=True).order_by("-effective_from", "-id").first()
    return cost.cost if cost else ZERO


def compute_kpis(store, start, end):
    period = Q(created_at__date__gte=start, created_at__date__lte=end)
    orders = Order.objects.filter(store=store).filter(period)
    non_cancelled = orders.exclude(status="cancelled")
    gross_sales = non_cancelled.aggregate(v=Sum("total"))["v"] or ZERO
    delivered_qs = orders.filter(status="delivered")
    delivered_revenue = delivered_qs.aggregate(v=Sum("total"))["v"] or ZERO
    cancelled_total = orders.filter(status="cancelled").aggregate(v=Sum("total"))["v"] or ZERO
    shipping_collected = non_cancelled.aggregate(v=Sum("shipping_total"))["v"] or ZERO
    commissions = CodSettlement.objects.filter(store=store, order__in=orders).aggregate(v=Sum("commission"))["v"] or ZERO
    refunds_total = RefundRecord.objects.filter(
        store=store, return_request__status__in=("approved", "completed"),
        created_at__date__gte=start, created_at__date__lte=end,
    ).aggregate(v=Sum("amount"))["v"] or ZERO
    returns_count = ReturnRequest.objects.filter(
        store=store, status__in=("approved", "completed"), created_at__date__gte=start, created_at__date__lte=end,
    ).count()
    expenses_total = Expense.objects.filter(store=store, incurred_at__gte=start, incurred_at__lte=end).aggregate(v=Sum("amount"))["v"] or ZERO

    cogs = ZERO
    delivered_items = OrderItem.objects.filter(order__in=delivered_qs).select_related("order")
    for item in delivered_items:
        cost = latest_cost(item.product_id, item.variant_id, item.order.created_at.date()) if item.product_id else ZERO
        cogs += Decimal(cost) * item.quantity
    net_revenue = delivered_revenue - refunds_total - commissions
    estimated_profit = net_revenue - cogs - expenses_total

    return {
        "period": {"from": start.isoformat(), "to": end.isoformat()},
        "orders_count": orders.count(),
        "delivered_orders_count": delivered_qs.count(),
        "cancelled_orders_count": orders.filter(status="cancelled").count(),
        "gross_sales": _money(gross_sales),
        "delivered_revenue": _money(delivered_revenue),
        "cancelled_total": _money(cancelled_total),
        "returns_count": returns_count,
        "returns_total": _money(refunds_total),
        "shipping_collected": _money(shipping_collected),
        "commissions": _money(commissions),
        "net_revenue": _money(net_revenue),
        "cogs": _money(cogs),
        "expenses_total": _money(expenses_total),
        "estimated_profit": _money(estimated_profit),
        "estimated": True,
        "profit_note": "Estimated profit from delivered orders minus recorded refunds, commissions, COGS and expenses. Not a confirmed profit figure; COD settlements must be reconciled.",
    }


def product_report(store, start, end):
    rows = (
        OrderItem.objects.filter(order__store=store, order__created_at__date__gte=start, order__created_at__date__lte=end)
        .exclude(order__status="cancelled")
        .values("product_id", "name_snapshot")
        .annotate(units=Sum("quantity"), revenue=Sum("total"), orders=Count("order_id", distinct=True))
        .order_by("-revenue")
    )
    return [
        {"product_id": r["product_id"], "name": r["name_snapshot"], "units": r["units"], "revenue": _money(r["revenue"]), "orders": r["orders"]}
        for r in rows
    ]


def shipping_report(store, start, end):
    from apps.orders.models import Shipment

    rows = (
        Shipment.objects.filter(order__store=store, created_at__date__gte=start, created_at__date__lte=end)
        .values("provider")
        .annotate(shipments=Count("id"), active=Count("id", filter=Q(is_active=True)))
        .order_by("-shipments")
    )
    delivered = (
        Shipment.objects.filter(order__store=store, status="delivered", created_at__date__gte=start, created_at__date__lte=end)
        .values("provider").annotate(count=Count("id"))
    )
    delivered_map = {r["provider"]: r["count"] for r in delivered}
    return [
        {"provider": r["provider"], "shipments": r["shipments"], "active": r["active"], "delivered": delivered_map.get(r["provider"], 0)}
        for r in rows
    ]


@transaction.atomic
def record_settlement_collection(store, order_id, collected_amount, shipping_fee=ZERO, commission=ZERO, statement_ref="", note="", actor=None, request=None):
    order = Order.objects.select_for_update().filter(pk=order_id, store=store).first()
    if order is None:
        raise exceptions.NotFound()
    if order.execution_type != "physical":
        raise exceptions.ValidationError({"order_id": ["Only COD (physical) orders have settlements."]})
    try:
        collected = Decimal(str(collected_amount))
        fee = Decimal(str(shipping_fee))
        comm = Decimal(str(commission))
    except Exception as exc:
        raise exceptions.ValidationError({"collected_amount": ["Invalid amount."]}) from exc
    if collected < 0 or fee < 0 or comm < 0:
        raise exceptions.ValidationError({"collected_amount": ["Amounts cannot be negative."]})
    settlement, _ = CodSettlement.objects.select_for_update().get_or_create(store=store, order=order)
    if settlement.status in ("transferred", "paid", "reconciled"):
        raise _conflict("settlement_locked", "Settlement has already been transferred.")
    settlement.collected_amount = collected
    settlement.shipping_fee = fee
    settlement.commission = comm
    settlement.statement_ref = str(statement_ref or "")[:120]
    settlement.note = str(note or "")[:2000]
    settlement.status = "collected"
    settlement.collected_at = timezone.now()
    settlement.save()
    log_audit(request, store, "settlement.collected", settlement, after={"collected_amount": _money(collected), "shipping_fee": _money(fee), "commission": _money(comm)})
    return settlement


@transaction.atomic
def record_settlement_transfer(store, settlement_id, transferred_amount, statement_ref="", actor=None, request=None):
    settlement = CodSettlement.objects.select_for_update().filter(pk=settlement_id, store=store).first()
    if settlement is None:
        raise exceptions.NotFound()
    if settlement.status != "collected":
        raise _conflict("invalid_transition", "Settlement must be collected before transfer can be recorded.")
    try:
        transferred = Decimal(str(transferred_amount))
    except Exception as exc:
        raise exceptions.ValidationError({"transferred_amount": ["Invalid amount."]}) from exc
    if transferred < 0:
        raise exceptions.ValidationError({"transferred_amount": ["Amount cannot be negative."]})
    expected = settlement.collected_amount - settlement.shipping_fee - settlement.commission
    settlement.transferred_amount = transferred
    if statement_ref:
        settlement.statement_ref = str(statement_ref)[:120]
    settlement.transferred_at = timezone.now()
    discrepancy = transferred != expected
    settlement.status = "discrepancy" if discrepancy else "transferred"
    settlement.save()
    log_audit(
        request, store, "settlement.transferred", settlement,
        before={"expected": _money(expected)}, after={"transferred_amount": _money(transferred), "status": settlement.status},
    )
    return settlement


@transaction.atomic
def reconcile_settlement(store, settlement_id, statement_ref="", actor=None, request=None):
    settlement = CodSettlement.objects.select_for_update().filter(pk=settlement_id, store=store).first()
    if settlement is None:
        raise exceptions.NotFound()
    if settlement.status not in ("transferred", "discrepancy"):
        raise _conflict("invalid_transition", "Settlement must be transferred before reconciliation.")
    expected = settlement.collected_amount - settlement.shipping_fee - settlement.commission
    if settlement.transferred_amount != expected:
        settlement.status = "discrepancy"
        settlement.save(update_fields=["status", "updated_at"])
        raise _conflict("settlement_discrepancy", f"Transferred amount does not match expected {_money(expected)}.")
    settlement.status = "reconciled"
    settlement.reconciled_at = timezone.now()
    if statement_ref:
        settlement.statement_ref = str(statement_ref)[:120]
    settlement.save()
    log_audit(request, store, "settlement.reconciled", settlement, after={"status": "reconciled", "expected": _money(expected)})
    return settlement


def _next_number(store, kind, prefix):
    stamp = timezone.localdate().strftime("%Y%m")
    count = Document.objects.filter(kind=kind, number__startswith=f"{prefix}-{stamp}-").count()
    return f"{prefix}-{stamp}-{count + 1:04d}"


@transaction.atomic
def generate_document(store, kind, snapshot, actor=None, request=None):
    if kind not in {c for c, _ in Document.KIND_CHOICES}:
        raise exceptions.ValidationError({"kind": ["Invalid document kind."]})
    prefix = {"monthly_financial": "MF", "return": "RET", "exchange": "EXC"}[kind]
    number = _next_number(store, kind, prefix)
    doc = Document.objects.create(store=store, kind=kind, number=number, snapshot=snapshot, created_by=actor)
    log_audit(request, store, "document.generated", doc, after={"kind": kind, "number": number})
    return doc


def _wrap(text, width=95):
    words = str(text).split()
    lines, current = [], ""
    for word in words:
        if len(current) + len(word) + 1 > width:
            lines.append(current)
            current = word
        else:
            current = f"{current} {word}".strip()
    if current:
        lines.append(current)
    return lines


def render_pdf(doc):
    """Minimal Latin/numeric PDF so Arabic shaping is not required."""
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4
    y = height - 60
    pdf.setFont("Helvetica-Bold", 16)
    pdf.drawString(50, y, f"Tijara DZ - {doc.get_kind_display()} {doc.number}")
    y -= 28
    pdf.setFont("Helvetica", 10)
    snapshot = doc.snapshot or {}

    def emit(obj, indent=0):
        nonlocal y
        if y < 70:
            pdf.showPage()
            y = height - 60
            pdf.setFont("Helvetica", 10)
        if isinstance(obj, dict):
            for key, value in obj.items():
                if isinstance(value, (dict, list)):
                    pdf.drawString(50 + indent, y, f"{key}:")
                    y -= 16
                    emit(value, indent + 14)
                else:
                    for line in _wrap(f"{key}: {value}", 95 - indent // 6):
                        pdf.drawString(50 + indent, y, line)
                        y -= 15
        elif isinstance(obj, list):
            for entry in obj:
                emit(entry, indent + 6)
                y -= 4
        else:
            pdf.drawString(50 + indent, y, str(obj))
            y -= 15

    emit(snapshot)
    pdf.save()
    return buffer.getvalue()


def render_finance_report_pdf(store, start, end):
    """Latin/numeric financial report built from the store's real order and finance data."""
    kpis = compute_kpis(store, start, end)
    products = product_report(store, start, end)[:25]
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4
    y = height - 60

    def line(text, font="Helvetica", size=10):
        nonlocal y
        if y < 60:
            pdf.showPage()
            y = height - 60
        pdf.setFont(font, size)
        pdf.drawString(50, y, text)
        y -= 16

    line("Tijara DZ - Financial Report", "Helvetica-Bold", 16)
    y -= 4
    line(f"Store: {store.name}", "Helvetica", 11)
    line(f"Period: {kpis['period']['from']} to {kpis['period']['to']}   Currency: DZD")
    line(f"Generated: {timezone.localtime().strftime('%Y-%m-%d %H:%M')}")
    y -= 10
    line("Summary (estimated)", "Helvetica-Bold", 12)
    rows = [
        ("Orders", str(kpis["orders_count"])),
        ("Delivered orders", str(kpis["delivered_orders_count"])),
        ("Cancelled orders", str(kpis["cancelled_orders_count"])),
        ("Gross sales (non-cancelled)", kpis["gross_sales"]),
        ("Delivered revenue", kpis["delivered_revenue"]),
        ("Returns count", str(kpis["returns_count"])),
        ("Returns / refunds total", kpis["returns_total"]),
        ("Shipping collected", kpis["shipping_collected"]),
        ("COD commissions", kpis["commissions"]),
        ("Net revenue (delivered - refunds - commissions)", kpis["net_revenue"]),
        ("Cost of goods sold (COGS)", kpis["cogs"]),
        ("Expenses", kpis["expenses_total"]),
        ("Estimated net profit", kpis["estimated_profit"]),
    ]
    for label, value in rows:
        if y < 60:
            pdf.showPage()
            y = height - 60
        pdf.setFont("Helvetica", 10)
        pdf.drawString(60, y, label)
        pdf.drawRightString(width - 60, y, str(value))
        y -= 16
    y -= 10
    line("Top products", "Helvetica-Bold", 12)
    if products:
        for row in products:
            line(f"- {row['name'][:60]} | units {row['units']} | revenue {row['revenue']} DZD | orders {row['orders']}")
    else:
        line("- No non-cancelled order items in this period.")
    y -= 10
    line("Returns", "Helvetica-Bold", 12)
    returns = ReturnRequest.objects.filter(
        store=store, created_at__date__gte=start, created_at__date__lte=end,
    ).select_related("order").order_by("-created_at")[:25]
    returns = list(returns)
    if returns:
        for req in returns:
            refunded = sum((r.amount for r in RefundRecord.objects.filter(return_request=req)), ZERO)
            line(f"- Order {req.order.number} | status {req.status} | refunded {_money(refunded)} DZD")
    else:
        line("- No return requests in this period.")
    y -= 12
    line(kpis["profit_note"], "Helvetica-Oblique", 8)
    pdf.save()
    return buffer.getvalue()
