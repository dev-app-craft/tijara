from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.services import log_audit
from apps.mcp import services as mcp_services
from apps.mcp.models import McpApproval, McpAuditLog, McpConnection
from common.access import get_store_access


def _rpc_error(req_id, code, message, data=None):
    err = {"code": code, "message": message}
    if data:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": req_id, "error": err}


def _rpc_result(req_id, result):
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


class McpRpcView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        req_id = None
        raw_token = None
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            raw_token = auth_header[7:].strip()
        try:
            conn = mcp_services.authenticate(raw_token)
        except mcp_services.McpError as exc:
            mcp_services.audit(None, "", False, "unauthorized", ip=request.META.get("REMOTE_ADDR", ""))
            try:
                from apps.owner.services import log_security_event
                log_security_event("mcp_unauthorized", "warning", request=request, metadata={"code": exc.code})
            except Exception:  # pragma: no cover
                pass
            return Response(_rpc_error(req_id, exc.code, exc.message), status=exc.http_status)
        conn.last_used_at = timezone.now()
        conn.save(update_fields=["last_used_at"])
        try:
            mcp_services.check_rate_limit(conn)
            payload = request.data if isinstance(request.data, dict) else {}
            req_id = payload.get("id")
            method = payload.get("method")
            params = payload.get("params") or {}
            if not isinstance(method, str) or not isinstance(params, dict):
                return Response(_rpc_error(req_id, -32600, "Invalid Request."))
            if method == "initialize":
                return Response(_rpc_result(req_id, {
                    "protocolVersion": "2025-06-18",
                    "serverInfo": {"name": "tijara-dz-mcp", "version": "1.0.0"},
                    "capabilities": {"tools": {"listChanged": False}},
                    "instructions": "Merchant-scoped tools. Write tools require an approval token issued from the Tijara dashboard.",
                }))
            if method == "ping":
                return Response(_rpc_result(req_id, {}))
            if method == "tools/list":
                return Response(_rpc_result(req_id, {"tools": mcp_services.list_tools(conn)}))
            if method == "tools/call":
                name = params.get("name")
                arguments = params.get("arguments") or {}
                approval_token = params.get("approval_token")
                if not isinstance(name, str):
                    return Response(_rpc_error(req_id, -32602, "Tool name is required."))
                result = mcp_services.call_tool(
                    conn, name, arguments, approval_token=approval_token,
                    ip=request.META.get("REMOTE_ADDR", ""), request_id=getattr(request, "request_id", ""),
                )
                return Response(_rpc_result(req_id, {
                    "content": [{"type": "text", "text": mcp_services.canonical_arguments(result)}],
                    "structuredContent": result, "isError": False,
                }))
            return Response(_rpc_error(req_id, -32601, f"Method not found: {method}"))
        except mcp_services.McpError as exc:
            return Response(_rpc_error(req_id, exc.code, exc.message, exc.data), status=exc.http_status)


class McpConnectionListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "mcp.read")
        qs = McpConnection.objects.filter(store=store).order_by("-id")
        return Response([
            {"id": c.id, "name": c.name, "level": c.level, "scopes": c.scopes, "is_active": c.is_active,
             "token_hint": c.token_hint, "rate_limit_per_minute": c.rate_limit_per_minute,
             "last_used_at": c.last_used_at, "revoked_at": c.revoked_at, "created_at": c.created_at}
            for c in qs
        ])

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "mcp.write")
        from apps.owner.services import enforce_feature
        enforce_feature(store.merchant, "mcp_enabled")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"name", "level", "scopes", "rate_limit_per_minute"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        name = str(data.get("name") or "").strip()
        if len(name) < 2:
            raise exceptions.ValidationError({"name": ["Connection name is required."]})
        level = data.get("level", "read_only")
        if level not in {c for c, _ in McpConnection.LEVEL_CHOICES}:
            raise exceptions.ValidationError({"level": ["Invalid permission level."]})
        scopes = data.get("scopes") or []
        if not isinstance(scopes, list) or not all(isinstance(s, str) for s in scopes):
            raise exceptions.ValidationError({"scopes": ["Must be a list of scope strings."]})
        try:
            rate = int(data.get("rate_limit_per_minute", 60))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"rate_limit_per_minute": ["Must be an integer."]}) from exc
        if rate < 1 or rate > 600:
            raise exceptions.ValidationError({"rate_limit_per_minute": ["Must be between 1 and 600."]})
        raw, token_hash = mcp_services.generate_connection_token()
        conn = McpConnection.objects.create(
            merchant=store.merchant, store=store, name=name[:120], token_hash=token_hash, token_hint=raw[:10],
            level=level, scopes=scopes[:30], rate_limit_per_minute=rate, created_by=request.user,
        )
        log_audit(request, store, "mcp.connection_created", conn, after={"name": conn.name, "level": level, "scopes": conn.scopes})
        return Response({
            "id": conn.id, "name": conn.name, "level": conn.level, "scopes": conn.scopes,
            "is_active": conn.is_active, "rate_limit_per_minute": conn.rate_limit_per_minute,
            "created_at": conn.created_at, "token": raw,
        }, status=201)


class McpConnectionDetailView(APIView):
    def _get(self, store, connection_id):
        conn = McpConnection.objects.filter(store=store, pk=connection_id).first()
        if conn is None:
            raise exceptions.NotFound()
        return conn

    def patch(self, request, store_id, connection_id):
        store, _ = get_store_access(request, store_id, "mcp.write")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"name", "level", "scopes", "rate_limit_per_minute", "is_active"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        conn = self._get(store, connection_id)
        if "level" in data:
            if data["level"] not in {c for c, _ in McpConnection.LEVEL_CHOICES}:
                raise exceptions.ValidationError({"level": ["Invalid permission level."]})
            conn.level = data["level"]
        if "scopes" in data:
            if not isinstance(data["scopes"], list):
                raise exceptions.ValidationError({"scopes": ["Must be a list."]})
            conn.scopes = [str(s) for s in data["scopes"]][:30]
        if "name" in data:
            conn.name = str(data["name"] or "").strip()[:120]
        if "rate_limit_per_minute" in data:
            conn.rate_limit_per_minute = max(1, min(int(data["rate_limit_per_minute"]), 600))
        if "is_active" in data:
            conn.is_active = bool(data["is_active"])
        conn.save()
        log_audit(request, store, "mcp.connection_updated", conn, after={"level": conn.level, "is_active": conn.is_active})
        return Response({"id": conn.id, "name": conn.name, "level": conn.level, "scopes": conn.scopes, "is_active": conn.is_active, "rate_limit_per_minute": conn.rate_limit_per_minute})

    def delete(self, request, store_id, connection_id):
        store, _ = get_store_access(request, store_id, "mcp.write")
        conn = self._get(store, connection_id)
        conn.is_active = False
        conn.revoked_at = timezone.now()
        conn.save(update_fields=["is_active", "revoked_at", "updated_at"])
        log_audit(request, store, "mcp.connection_revoked", conn)
        return Response({"id": conn.id, "is_active": conn.is_active, "revoked_at": conn.revoked_at})


class McpConnectionRevokeView(McpConnectionDetailView):
    def post(self, request, store_id, connection_id):
        return self.delete(request, store_id, connection_id)


class McpConnectionAuditView(APIView):
    def get(self, request, store_id, connection_id):
        store, _ = get_store_access(request, store_id, "mcp.read")
        conn = McpConnection.objects.filter(store=store, pk=connection_id).first()
        if conn is None:
            raise exceptions.NotFound()
        logs = McpAuditLog.objects.filter(connection=conn).order_by("-id")[:200]
        return Response([
            {"id": l.id, "tool": l.tool, "allowed": l.allowed, "reason": l.reason, "resource_id": l.resource_id, "ip": l.ip, "created_at": l.created_at}
            for l in logs
        ])


def _approval_data(a):
    return {
        "id": a.id, "connection": a.connection_id, "tool": a.tool, "arguments_preview": a.arguments_preview,
        "arguments_hash": a.arguments_hash, "resource_id": a.resource_id, "status": a.status,
        "expires_at": a.expires_at, "decided_by": a.decided_by_id, "decided_at": a.decided_at,
        "consumed_at": a.consumed_at, "created_at": a.created_at,
    }


class McpApprovalListCreateView(APIView):
    def get(self, request, store_id):
        store, _ = get_store_access(request, store_id, "mcp.read")
        qs = McpApproval.objects.filter(connection__store=store).order_by("-id")
        if request.query_params.get("status"):
            qs = qs.filter(status=request.query_params["status"])
        return Response([_approval_data(a) for a in qs[:200]])

    def post(self, request, store_id):
        store, _ = get_store_access(request, store_id, "mcp.read")
        data = request.data if isinstance(request.data, dict) else {}
        unknown = set(data.keys()) - {"connection_id", "tool", "arguments", "resource_id", "ttl_seconds"}
        if unknown:
            raise exceptions.ValidationError({k: ["Unknown field."] for k in sorted(unknown)})
        try:
            connection_id = int(data.get("connection_id"))
        except (TypeError, ValueError) as exc:
            raise exceptions.ValidationError({"connection_id": ["Invalid connection id."]}) from exc
        approval = mcp_services.request_approval(
            request.user, store, connection_id, data.get("tool"), data.get("arguments") or {},
            resource_id=data.get("resource_id", ""), ttl_seconds=data.get("ttl_seconds", 600),
        )
        return Response(_approval_data(approval), status=201)


class McpApprovalApproveView(APIView):
    def post(self, request, store_id, approval_id):
        store, _ = get_store_access(request, store_id, "mcp.approve")
        approval = McpApproval.objects.filter(connection__store=store, pk=approval_id).first()
        if approval is None:
            raise exceptions.NotFound()
        data = request.data if isinstance(request.data, dict) else {}
        approval, raw_token = mcp_services.approve_approval(request.user, approval, ttl_seconds=data.get("ttl_seconds", 600))
        log_audit(request, store, "mcp.approval_approved", approval, after={"tool": approval.tool, "resource_id": approval.resource_id})
        payload = _approval_data(approval)
        payload["approval_token"] = raw_token
        return Response(payload)


class McpApprovalRejectView(APIView):
    def post(self, request, store_id, approval_id):
        store, _ = get_store_access(request, store_id, "mcp.approve")
        approval = McpApproval.objects.filter(connection__store=store, pk=approval_id).first()
        if approval is None:
            raise exceptions.NotFound()
        approval = mcp_services.reject_approval(request.user, approval)
        log_audit(request, store, "mcp.approval_rejected", approval, after={"tool": approval.tool})
        return Response(_approval_data(approval))
