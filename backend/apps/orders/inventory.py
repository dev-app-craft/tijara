from django.db import transaction
from django.db.models import F, Sum
from django.utils import timezone
from rest_framework import exceptions

from apps.accounts.services import log_audit
from apps.catalog.models import ProductVariant
from apps.orders.models import Order, OrderStatusHistory, StockLevel, StockMovement, StockReservation, Warehouse


class StockError(exceptions.APIException):
    status_code = 409
    default_code = "insufficient_stock"
    default_detail = "Insufficient stock for one or more items."


def _conflict(code, message):
    exc = exceptions.APIException(message)
    exc.status_code = 409
    exc.default_code = code
    return exc


def ensure_pickup_warehouse(store):
    warehouse = Warehouse.objects.filter(store=store, is_pickup=True).first()
    if warehouse is None:
        warehouse = Warehouse.objects.create(store=store, name="Pickup", is_pickup=True)
    return warehouse


def create_warehouse(store, name, is_pickup=False, actor=None, request=None):
    name = str(name or "").strip()
    if not name:
        raise exceptions.ValidationError({"name": ["Warehouse name is required."]})
    if is_pickup and Warehouse.objects.filter(store=store, is_pickup=True).exists():
        raise _conflict("pickup_warehouse_exists", "A pickup warehouse already exists for this store.")
    try:
        warehouse = Warehouse.objects.create(store=store, name=name[:120], is_pickup=bool(is_pickup))
    except Exception as exc:
        raise _conflict("warehouse_exists", "A warehouse with this name already exists.") from exc
    log_audit(request, store, "warehouse.created", warehouse, after={"name": warehouse.name, "is_pickup": warehouse.is_pickup})
    return warehouse


def _sync_variant_stock(variant_id):
    total = StockLevel.objects.filter(variant_id=variant_id).aggregate(total=Sum("quantity"))["total"] or 0
    ProductVariant.objects.filter(pk=variant_id).update(stock_quantity=total)


@transaction.atomic
def adjust_stock(store, warehouse_id, variant_id, delta, actor=None, request=None, note=""):
    warehouse = Warehouse.objects.filter(pk=warehouse_id, store=store, is_active=True).first()
    if warehouse is None:
        raise exceptions.NotFound()
    variant = ProductVariant.objects.filter(pk=variant_id, product__store=store).first()
    if variant is None:
        raise exceptions.NotFound()
    try:
        delta = int(delta)
    except (TypeError, ValueError) as exc:
        raise exceptions.ValidationError({"delta": ["Must be an integer."]}) from exc
    if delta == 0:
        raise exceptions.ValidationError({"delta": ["Must be non-zero."]})
    level = StockLevel.objects.select_for_update().filter(warehouse=warehouse, variant=variant).first()
    if level is None:
        level = StockLevel.objects.create(warehouse=warehouse, variant=variant, quantity=0, reserved=0)
        level = StockLevel.objects.select_for_update().get(pk=level.pk)
    new_quantity = level.quantity + delta
    if new_quantity < 0 or new_quantity < level.reserved:
        raise StockError("Adjustment would drop stock below zero or below reserved quantity.")
    level.quantity = new_quantity
    level.save(update_fields=["quantity", "updated_at"])
    StockMovement.objects.create(
        store=store, warehouse=warehouse, variant=variant, kind="adjust", delta=delta,
        reference_type="manual", note=str(note or "")[:500], actor=actor,
    )
    _sync_variant_stock(variant.id)
    log_audit(
        request, store, "inventory.adjusted", variant,
        before={"warehouse": warehouse.id, "quantity": new_quantity - delta, "reserved": level.reserved},
        after={"warehouse": warehouse.id, "quantity": new_quantity, "reserved": level.reserved, "delta": delta},
        reason=str(note or "")[:500],
    )
    return level


def _required_components(order):
    """Return list of (order_item, variant, quantity, is_preorder)."""
    required = []
    for item in order.items.select_related("product", "variant").all():
        if not item.requires_shipping:
            continue
        product = item.product
        if product is not None and product.kind == "bundle":
            components = product.bundle_items.select_related("variant", "component").all()
            for bi in components:
                variant = bi.variant
                if variant is None:
                    variant = bi.component.variants.filter(is_default=True, is_active=True).first()
                if variant is None:
                    raise StockError("Bundle component has no active variant.")
                required.append((item, variant, item.quantity * bi.quantity, bi.component.stock_mode == "preorder"))
        else:
            variant = item.variant
            if variant is None and product is not None:
                variant = product.variants.filter(is_default=True, is_active=True).first()
            if variant is None:
                raise StockError("Order item has no variant to reserve.")
            required.append((item, variant, item.quantity, getattr(product, "stock_mode", "deny") == "preorder"))
    return required


@transaction.atomic
def reserve_order_stock(order, actor=None, request=None, allow_preorder=True):
    order = Order.objects.select_for_update().select_related("store").get(pk=order.pk)
    if order.execution_type != "physical":
        raise _conflict("stock_not_applicable", "Digital orders do not reserve stock.")
    if order.stock_status in ("reserved", "preorder", "issued"):
        raise _conflict("stock_already_reserved", "Stock has already been reserved for this order.")
    store = order.store
    pickup = ensure_pickup_warehouse(store)
    warehouses = list(
        Warehouse.objects.filter(store=store, is_active=True).order_by("-is_pickup", "id")
    )
    if pickup not in warehouses:
        warehouses.insert(0, pickup)
    required = _required_components(order)
    variants = {v.id: v for _, v, _, _ in required}

    levels = {}
    for level in StockLevel.objects.select_for_update().filter(warehouse__in=warehouses, variant_id__in=variants.keys()).order_by("id"):
        levels[(level.warehouse_id, level.variant_id)] = level

    allocations = []
    shortages = []
    for item, variant, qty, is_preorder in required:
        remaining = qty
        for wh in warehouses:
            if remaining <= 0:
                break
            level = levels.get((wh.id, variant.id))
            available = (level.quantity - level.reserved) if level is not None else 0
            if available <= 0:
                continue
            take = min(available, remaining)
            allocations.append((item, wh, variant, take, level))
            remaining -= take
        if remaining > 0:
            if is_preorder and allow_preorder:
                shortages.append((item, variant, remaining))
            else:
                raise StockError(f"Insufficient stock for {item.name_snapshot} (short by {remaining}).")

    allocations_by_item = {}
    used_warehouses = {}
    now = timezone.now()
    for item, wh, variant, take, level in allocations:
        level.reserved = F("reserved") + take
        level.save(update_fields=["reserved", "updated_at"])
        level.refresh_from_db()
        StockReservation.objects.create(order_item=item, warehouse=wh, variant=variant, quantity=take, status="active")
        StockMovement.objects.create(
            store=store, warehouse=wh, variant=variant, kind="reserve", delta=0,
            reference_type="order", reference_id=str(order.id), note=f"Reserved for {order.number}", actor=actor,
        )
        allocations_by_item.setdefault(item.id, set()).add(wh.id)
        used_warehouses[wh.id] = wh

    multi_source = any(len(wh_ids) > 1 for wh_ids in allocations_by_item.values())
    stock_status = "preorder" if shortages else "reserved"
    assembly = "pending" if multi_source else "assembled"
    before_status = order.status
    order.stock_status = stock_status
    order.assembly_status = assembly
    if multi_source:
        order.status = "preparing"
        order.warehouse = None
    else:
        order.warehouse = next(iter(used_warehouses.values())) if used_warehouses else None
    order.save(update_fields=["stock_status", "assembly_status", "status", "warehouse", "updated_at"])
    order.items.filter(requires_shipping=True).update(status="preparing" if multi_source else "confirmed")
    if before_status != order.status:
        OrderStatusHistory.objects.create(
            order=order, from_status=before_status, to_status=order.status, actor=actor,
            reason="Stock reserved across multiple warehouses; assembly required" if multi_source else "Stock reserved",
        )
    log_audit(
        request, store, "order.stock_reserved", order,
        before={"stock_status": "none", "status": before_status},
        after={"stock_status": stock_status, "assembly_status": assembly, "status": order.status, "reserved_warehouses": sorted(used_warehouses.keys())},
    )
    return order


@transaction.atomic
def assemble_order(order, actor=None, request=None):
    order = Order.objects.select_for_update().select_related("store").get(pk=order.pk)
    if order.assembly_status != "pending":
        raise _conflict("assembly_not_pending", "Order does not require assembly.")
    if order.stock_status not in ("reserved", "preorder"):
        raise _conflict("stock_not_reserved", "Stock must be reserved before assembly.")
    store = order.store
    pickup = ensure_pickup_warehouse(store)
    reservations = list(
        StockReservation.objects.select_for_update().filter(order_item__order=order, status="active").select_related("warehouse", "variant", "order_item")
    )
    touched_variants = set()
    for res in reservations:
        if res.warehouse_id == pickup.id:
            continue
        src = StockLevel.objects.select_for_update().get(warehouse=res.warehouse, variant=res.variant)
        src.quantity -= res.quantity
        src.reserved -= res.quantity
        src.save(update_fields=["quantity", "reserved", "updated_at"])
        level, _ = StockLevel.objects.select_for_update().get_or_create(warehouse=pickup, variant=res.variant)
        level.quantity += res.quantity
        level.reserved += res.quantity
        level.save(update_fields=["quantity", "reserved", "updated_at"])
        StockMovement.objects.create(
            store=store, warehouse=res.warehouse, variant=res.variant, kind="transfer_out", delta=-res.quantity,
            reference_type="order", reference_id=str(order.id), note=f"Assembly transfer for {order.number}", actor=actor,
        )
        StockMovement.objects.create(
            store=store, warehouse=pickup, variant=res.variant, kind="transfer_in", delta=res.quantity,
            reference_type="order", reference_id=str(order.id), note=f"Assembly transfer for {order.number}", actor=actor,
        )
        res.warehouse = pickup
        res.save(update_fields=["warehouse"])
        touched_variants.add(res.variant_id)
    for variant_id in touched_variants:
        _sync_variant_stock(variant_id)
    before_status = order.status
    order.assembly_status = "assembled"
    order.warehouse = pickup
    order.save(update_fields=["assembly_status", "warehouse", "updated_at"])
    if order.status not in ("confirmed",):
        order.status = "confirmed"
        order.save(update_fields=["status", "updated_at"])
        OrderStatusHistory.objects.create(order=order, from_status=before_status, to_status="confirmed", actor=actor, reason="Order assembled at pickup warehouse")
    log_audit(request, store, "order.assembled", order, after={"assembly_status": "assembled", "warehouse": pickup.id})
    return order


@transaction.atomic
def release_order_stock(order, actor=None, reason="", request=None, movement_kind="release"):
    """Release active reservations (stock never left the warehouse)."""
    order = Order.objects.select_for_update().get(pk=order.pk)
    reservations = list(StockReservation.objects.select_for_update().filter(order_item__order=order, status="active"))
    now = timezone.now()
    for res in reservations:
        level = StockLevel.objects.select_for_update().filter(warehouse=res.warehouse, variant=res.variant).first()
        if level is not None:
            level.reserved = max(0, level.reserved - res.quantity)
            level.save(update_fields=["reserved", "updated_at"])
        res.status = "released"
        res.released_at = now
        res.save(update_fields=["status", "released_at"])
        StockMovement.objects.create(
            store_id=order.store_id, warehouse_id=res.warehouse_id, variant_id=res.variant_id, kind=movement_kind, delta=0,
            reference_type="order", reference_id=str(order.id), note=str(reason or f"Released for {order.number}")[:500], actor=actor,
        )
    if order.stock_status in ("reserved", "preorder"):
        order.stock_status = "none"
        order.assembly_status = "none"
        order.save(update_fields=["stock_status", "assembly_status", "updated_at"])
    return order


@transaction.atomic
def issue_order_stock(order, actor=None, request=None):
    """Convert active reservations to issued: stock physically leaves the warehouses."""
    order = Order.objects.select_for_update().get(pk=order.pk)
    reservations = list(StockReservation.objects.select_for_update().filter(order_item__order=order, status="active"))
    touched = set()
    for res in reservations:
        level = StockLevel.objects.select_for_update().get(warehouse=res.warehouse, variant=res.variant)
        if level.reserved < res.quantity or level.quantity < res.quantity:
            raise StockError("Reserved stock is no longer available to issue.")
        level.quantity -= res.quantity
        level.reserved -= res.quantity
        level.save(update_fields=["quantity", "reserved", "updated_at"])
        res.status = "issued"
        res.save(update_fields=["status"])
        StockMovement.objects.create(
            store_id=order.store_id, warehouse_id=res.warehouse_id, variant_id=res.variant_id, kind="issue", delta=-res.quantity,
            reference_type="order", reference_id=str(order.id), note=f"Issued for shipment {order.number}", actor=actor,
        )
        touched.add(res.variant_id)
    for variant_id in touched:
        _sync_variant_stock(variant_id)
    if order.stock_status in ("reserved", "preorder"):
        order.stock_status = "issued"
        order.save(update_fields=["stock_status", "updated_at"])
    return order


@transaction.atomic
def unissue_order_stock(order, actor=None, reason="", request=None):
    """Return issued stock to its warehouse and release the reservations."""
    order = Order.objects.select_for_update().get(pk=order.pk)
    reservations = list(StockReservation.objects.select_for_update().filter(order_item__order=order, status="issued"))
    now = timezone.now()
    touched = set()
    for res in reservations:
        level, _ = StockLevel.objects.select_for_update().get_or_create(warehouse=res.warehouse, variant=res.variant)
        level.quantity += res.quantity
        level.save(update_fields=["quantity", "updated_at"])
        res.status = "released"
        res.released_at = now
        res.save(update_fields=["status", "released_at"])
        StockMovement.objects.create(
            store_id=order.store_id, warehouse_id=res.warehouse_id, variant_id=res.variant_id, kind="return", delta=res.quantity,
            reference_type="order", reference_id=str(order.id), note=str(reason or f"Returned to stock for {order.number}")[:500], actor=actor,
        )
        touched.add(res.variant_id)
    for variant_id in touched:
        _sync_variant_stock(variant_id)
    if order.stock_status == "issued":
        order.stock_status = "none"
        order.assembly_status = "none"
        order.save(update_fields=["stock_status", "assembly_status", "updated_at"])
    return order
