import hashlib
import json
import secrets
import time
from datetime import timedelta

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions

from apps.mcp.models import McpApproval, McpAuditLog, McpConnection

APPROVAL_DEFAULT_TTL_SECONDS = 600
WRITE_TOOLS = {"confirm_order", "update_stock"}


class McpError(Exception):
    def __init__(self, code, message, http_status=200, data=None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status
        self.data = data or {}


def hash_token(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def generate_connection_token():
    raw = "mcp_" + secrets.token_urlsafe(32)
    return raw, hash_token(raw)


def generate_approval_token():
    raw = "mcpap_" + secrets.token_urlsafe(24)
    return raw, hash_token(raw)


def canonical_arguments(arguments):
    return json.dumps(arguments or {}, sort_keys=True, separators=(",", ":"), default=str)


def hash_arguments(arguments):
    return hashlib.sha256(canonical_arguments(arguments).encode()).hexdigest()


def scope_allows(scopes, required):
    if not required:
        return True
    scopes = scopes or []
    if "*" in scopes or required in scopes:
        return True
    prefix = required.split(":")[0]
    return f"{prefix}:*" in scopes


def authenticate(raw_token):
    if not raw_token or not raw_token.startswith("mcp_"):
        raise McpError(-32001, "Unauthorized.", http_status=401)
    conn = McpConnection.objects.select_related("merchant", "store").filter(token_hash=hash_token(raw_token)).first()
    if conn is None or not conn.is_active or conn.revoked_at is not None:
        raise McpError(-32001, "Unauthorized.", http_status=401)
    if not conn.merchant.is_active:
        raise McpError(-32001, "Unauthorized.", http_status=401)
    return conn


def check_rate_limit(conn):
    window = int(time.time() // 60)
    key = f"mcp:rate:{conn.id}:{window}"
    cache.add(key, 0, 70)
    try:
        count = cache.incr(key)
    except ValueError:
        cache.set(key, 1, 70)
        count = 1
    if count > conn.rate_limit_per_minute:
        raise McpError(-32003, "Rate limit exceeded.", http_status=429)


def audit(conn, tool="", allowed=False, reason="", arguments_hash="", resource_id="", ip="", request_id=""):
    McpAuditLog.objects.create(
        connection=conn, merchant_id=conn.merchant_id if conn else None, store_id=conn.store_id if conn else None,
        tool=tool[:80], level=conn.level if conn else "", allowed=allowed, reason=reason[:200],
        arguments_hash=arguments_hash, resource_id=str(resource_id)[:120], ip=str(ip)[:64], request_id=str(request_id)[:64],
    )


# --- Tool registry ---------------------------------------------------------

def _schema(properties=None, required=None):
    return {"type": "object", "properties": properties or {}, "required": required or [], "additionalProperties": False}


TOOLS = {
    "list_orders": {
        "description": "List recent orders for the connected store.",
        "scope": "orders:read", "write": False, "resource": None,
        "inputSchema": _schema({"limit": {"type": "integer", "minimum": 1, "maximum": 50}}),
    },
    "get_order": {
        "description": "Fetch one order with items and status.",
        "scope": "orders:read", "write": False, "resource": "order_id",
        "inputSchema": _schema({"order_id": {"type": "integer"}}, ["order_id"]),
    },
    "list_products": {
        "description": "List catalog products.",
        "scope": "catalog:read", "write": False, "resource": None,
        "inputSchema": _schema({"limit": {"type": "integer", "minimum": 1, "maximum": 50}}),
    },
    "list_inventory": {
        "description": "List stock levels per warehouse and variant.",
        "scope": "inventory:read", "write": False, "resource": None,
        "inputSchema": _schema({"limit": {"type": "integer", "minimum": 1, "maximum": 100}}),
    },
    "get_kpis": {
        "description": "Read estimated sales KPIs for the last 30 days.",
        "scope": "finance:read", "write": False, "resource": None,
        "inputSchema": _schema({}),
    },
    "confirm_order": {
        "description": "Confirm a physical order and reserve stock. Requires an approval token from the merchant dashboard.",
        "scope": "orders:write", "write": True, "resource": "order_id",
        "inputSchema": _schema({"order_id": {"type": "integer"}}, ["order_id"]),
    },
    "update_stock": {
        "description": "Adjust stock for a warehouse and variant. Requires an approval token from the merchant dashboard.",
        "scope": "inventory:write", "write": True, "resource": "warehouse_id:variant_id",
        "inputSchema": _schema({
            "warehouse_id": {"type": "integer"}, "variant_id": {"type": "integer"},
            "delta": {"type": "integer"}, "note": {"type": "string"},
        }, ["warehouse_id", "variant_id", "delta"]),
    },
}


def list_tools(conn):
    result = []
    for name, spec in TOOLS.items():
        if conn.level == "read_only" and spec["write"]:
            continue
        if not scope_allows(conn.scopes, spec["scope"]):
            continue
        result.append({
            "name": name, "description": spec["description"], "inputSchema": spec["inputSchema"],
            "annotations": {"readOnlyHint": not spec["write"], "requiresApproval": spec["write"]},
        })
    return result


def _validate_arguments(spec, arguments):
    if not isinstance(arguments, dict):
        raise McpError(-32602, "arguments must be an object.")
    schema = spec["inputSchema"]
    allowed = set(schema.get("properties", {}).keys())
    unknown = set(arguments.keys()) - allowed
    if unknown:
        raise McpError(-32602, f"Unknown arguments: {', '.join(sorted(unknown))}.")
    for key in schema.get("required", []):
        if key not in arguments:
            raise McpError(-32602, f"Missing required argument: {key}.")
    for key, meta in schema.get("properties", {}).items():
        if key in arguments and meta.get("type") == "integer":
            if isinstance(arguments[key], bool) or not isinstance(arguments[key], int):
                raise McpError(-32602, f"Argument {key} must be an integer.")


def resource_for(spec, arguments, conn):
    key = spec.get("resource")
    if key == "order_id":
        return str(arguments.get("order_id", ""))
    if key == "warehouse_id:variant_id":
        return f"{arguments.get('warehouse_id')}:{arguments.get('variant_id')}"
    return ""


def _run_read_tool(conn, name, args):
    store = conn.store
    if store is None:
        raise McpError(-32602, "Connection is not bound to a store.")
    if name == "list_orders":
        from apps.orders.models import Order

        limit = min(int(args.get("limit", 10)), 50)
        rows = Order.objects.filter(store=store).order_by("-id")[:limit]
        return {"orders": [
            {"id": o.id, "number": o.number, "status": o.status, "stock_status": o.stock_status,
             "total": str(o.total), "execution_type": o.execution_type, "created_at": o.created_at.isoformat()}
            for o in rows
        ]}
    if name == "get_order":
        from apps.orders.models import Order

        o = Order.objects.filter(store=store, pk=args.get("order_id")).first()
        if o is None:
            raise McpError(-32004, "Order not found.", data={"code": "not_found"})
        return {"order": {
            "id": o.id, "number": o.number, "status": o.status, "stock_status": o.stock_status,
            "assembly_status": o.assembly_status, "payment_status": o.payment_status,
            "subtotal": str(o.subtotal), "total": str(o.total),
            "items": [{"id": i.id, "name": i.name_snapshot, "quantity": i.quantity, "status": i.status, "total": str(i.total)} for i in o.items.all()],
        }}
    if name == "list_products":
        from apps.catalog.models import Product

        limit = min(int(args.get("limit", 10)), 50)
        rows = Product.objects.filter(store=store).order_by("-id")[:limit]
        return {"products": [{"id": p.id, "name": p.name, "kind": p.kind, "status": p.status, "price": str(p.price)} for p in rows]}
    if name == "list_inventory":
        from apps.orders.models import StockLevel

        limit = min(int(args.get("limit", 20)), 100)
        rows = StockLevel.objects.filter(warehouse__store=store).select_related("warehouse", "variant").order_by("id")[:limit]
        return {"inventory": [
            {"warehouse_id": r.warehouse_id, "warehouse": r.warehouse.name, "variant_id": r.variant_id,
             "sku": r.variant.sku, "quantity": r.quantity, "reserved": r.reserved, "available": r.quantity - r.reserved}
            for r in rows
        ]}
    if name == "get_kpis":
        from apps.finance.services import compute_kpis

        from django.utils import timezone as tz

        end = tz.localdate()
        return {"kpis": compute_kpis(store, end - timedelta(days=29), end)}
    raise McpError(-32601, "Unknown tool.")


@transaction.atomic
def _run_write_tool(conn, name, args):
    from apps.accounts.services import log_audit
    from apps.catalog.models import ProductVariant
    from apps.orders.inventory import adjust_stock, reserve_order_stock
    from apps.orders.models import Order, OrderStatusHistory, Warehouse

    store = conn.store
    if store is None:
        raise McpError(-32602, "Connection is not bound to a store.")
    if name == "confirm_order":
        order = Order.objects.select_for_update().filter(pk=args.get("order_id"), store=store).first()
        if order is None:
            raise McpError(-32004, "Order not found.", data={"code": "not_found"})
        if order.execution_type != "physical":
            raise McpError(-32005, "Digital orders cannot be confirmed via MCP.", data={"code": "confirm_not_applicable"})
        if order.status not in ("new", "under_review") or order.stock_status in ("reserved", "issued"):
            raise McpError(-32005, "Order cannot be confirmed in its current status.", data={"code": "conflict"})
        before = order.status
        order = reserve_order_stock(order, actor=conn.created_by, request=None)
        if order.status != "preparing":
            order.status = "confirmed"
            order.save(update_fields=["status", "updated_at"])
            order.items.filter(requires_shipping=True).update(status="confirmed")
            OrderStatusHistory.objects.create(order=order, from_status=before, to_status="confirmed", actor=conn.created_by, reason="Confirmed via MCP with merchant approval")
        log_audit(None, store, "mcp.order_confirmed", order, before={"status": before}, after={"status": order.status})
        return {"order_id": order.id, "status": order.status, "stock_status": order.stock_status, "assembly_status": order.assembly_status}
    if name == "update_stock":
        warehouse = Warehouse.objects.filter(pk=args.get("warehouse_id"), store=store).first()
        variant = ProductVariant.objects.filter(pk=args.get("variant_id"), product__store=store).first()
        if warehouse is None or variant is None:
            raise McpError(-32004, "Warehouse or variant not found.", data={"code": "not_found"})
        level = adjust_stock(store, warehouse.id, variant.id, args.get("delta"), actor=conn.created_by, request=None, note=args.get("note", "MCP update"))
        return {"warehouse_id": warehouse.id, "variant_id": variant.id, "quantity": level.quantity, "reserved": level.reserved}
    raise McpError(-32601, "Unknown tool.")


def call_tool(conn, name, arguments, approval_token=None, ip="", request_id=""):
    spec = TOOLS.get(name)
    args = arguments or {}
    args_hash = hash_arguments(args)
    if spec is None:
        audit(conn, name, False, "unknown_tool", args_hash, ip=ip, request_id=request_id)
        raise McpError(-32601, f"Unknown tool: {name}.")
    if conn.level == "read_only" and spec["write"]:
        audit(conn, name, False, "read_only_level", args_hash, ip=ip, request_id=request_id)
        raise McpError(-32002, "Connection level allows read-only tools.", data={"code": "read_only"})
    if not scope_allows(conn.scopes, spec["scope"]):
        audit(conn, name, False, "missing_scope", args_hash, ip=ip, request_id=request_id)
        raise McpError(-32002, f"Missing scope: {spec['scope']}.", data={"code": "missing_scope"})
    _validate_arguments(spec, args)
    resource_id = resource_for(spec, args, conn)

    if spec["write"]:
        if not approval_token:
            audit(conn, name, False, "approval_required", args_hash, resource_id, ip=ip, request_id=request_id)
            raise McpError(-32002, "Approval token required for this tool.", data={"code": "approval_required", "resource_id": resource_id})
        with transaction.atomic():
            approval = (
                McpApproval.objects.select_for_update()
                .filter(token_hash=hash_token(str(approval_token)), connection=conn)
                .first()
            )
            now = timezone.now()
            if approval is None or approval.status != "approved" or approval.expires_at < now:
                audit(conn, name, False, "invalid_or_expired_approval", args_hash, resource_id, ip=ip, request_id=request_id)
                raise McpError(-32002, "Approval token is invalid or expired.", data={"code": "invalid_approval"})
            if approval.tool != name or approval.arguments_hash != args_hash or (approval.resource_id and approval.resource_id != resource_id):
                audit(conn, name, False, "approval_mismatch", args_hash, resource_id, ip=ip, request_id=request_id)
                raise McpError(-32002, "Approval does not match this tool call.", data={"code": "approval_mismatch"})
            approval.status = "consumed"
            approval.consumed_at = now
            approval.save(update_fields=["status", "consumed_at", "updated_at"])
        try:
            result = _run_write_tool(conn, name, args)
        except McpError:
            raise
        except exceptions.APIException as exc:
            code = getattr(exc, "default_code", "error")
            audit(conn, name, False, f"execution_failed:{code}", args_hash, resource_id, ip=ip, request_id=request_id)
            raise McpError(-32005, str(getattr(exc, "detail", exc)), data={"code": code}) from exc
        audit(conn, name, True, "approved", args_hash, resource_id, ip=ip, request_id=request_id)
        return result
    result = _run_read_tool(conn, name, args)
    audit(conn, name, True, "read", args_hash, resource_id, ip=ip, request_id=request_id)
    return result


def request_approval(user, store, connection_id, tool, arguments, resource_id="", ttl_seconds=APPROVAL_DEFAULT_TTL_SECONDS):
    conn = McpConnection.objects.filter(pk=connection_id, store=store).first()
    if conn is None:
        raise exceptions.NotFound()
    spec = TOOLS.get(tool)
    if spec is None or not spec["write"]:
        raise exceptions.ValidationError({"tool": ["Only write tools can be approved."]})
    if conn.revoked_at or not conn.is_active:
        raise exceptions.ValidationError({"connection_id": ["Connection is revoked."]})
    if not isinstance(arguments, dict):
        raise exceptions.ValidationError({"arguments": ["Must be an object."]})
    _validate_arguments(spec, arguments)
    computed = resource_for(spec, arguments, conn)
    if resource_id and str(resource_id) != computed:
        raise exceptions.ValidationError({"resource_id": ["Does not match the tool arguments."]})
    expires = timezone.now() + timedelta(seconds=max(60, min(int(ttl_seconds or 600), 3600)))
    return McpApproval.objects.create(
        connection=conn, tool=tool, arguments_hash=hash_arguments(arguments), arguments_preview=arguments,
        resource_id=computed, status="pending", expires_at=expires,
    )


@transaction.atomic
def approve_approval(user, approval, ttl_seconds=APPROVAL_DEFAULT_TTL_SECONDS):
    approval = McpApproval.objects.select_for_update().filter(pk=approval.pk).first()
    now = timezone.now()
    if approval.status != "pending":
        exc = exceptions.APIException("Approval has already been decided.")
        exc.status_code = 409
        exc.default_code = "approval_decided"
        raise exc
    if approval.expires_at < now:
        approval.status = "expired"
        approval.save(update_fields=["status", "updated_at"])
        exc = exceptions.APIException("Approval request has expired.")
        exc.status_code = 409
        exc.default_code = "approval_expired"
        raise exc
    raw, token_hash = generate_approval_token()
    approval.status = "approved"
    approval.decided_by = user
    approval.decided_at = now
    approval.token_hash = token_hash
    approval.expires_at = now + timedelta(seconds=max(60, min(int(ttl_seconds or 600), 3600)))
    approval.save()
    return approval, raw


@transaction.atomic
def reject_approval(user, approval):
    approval = McpApproval.objects.select_for_update().filter(pk=approval.pk).first()
    if approval.status != "pending":
        exc = exceptions.APIException("Approval has already been decided.")
        exc.status_code = 409
        exc.default_code = "approval_decided"
        raise exc
    approval.status = "rejected"
    approval.decided_by = user
    approval.decided_at = timezone.now()
    approval.save(update_fields=["status", "decided_by", "decided_at", "updated_at"])
    return approval
