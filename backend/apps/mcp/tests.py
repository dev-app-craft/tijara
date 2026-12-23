from apps.accounts.models import Membership, User
from apps.mcp.models import McpApproval, McpAuditLog
from apps.orders.models import Order
from common.testutils import TijaraAPITestCase


class McpServerTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.slug = self.owner["store"]["slug"]
        self.token = self.owner["token"]

    def _connection(self, level="read_only", scopes=None, rate=60):
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/mcp/connections",
            {"name": "Claude Desktop", "level": level, "scopes": scopes or ["orders:read"], "rate_limit_per_minute": rate},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def _rpc(self, token, method, params=None, req_id=1):
        return self.client.post(
            "/api/mcp/", {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}},
            format="json", HTTP_AUTHORIZATION=f"Bearer {token}",
        )

    def _stocked_order(self):
        product = self.create_product(self.token, self.store_id)
        variant_id = product["variants"][0]["id"]
        r = self.client.post(f"/api/v1/stores/{self.store_id}/warehouses", {"name": "Pickup", "is_pickup": True}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 201, r.data)
        wh = r.data["id"]
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/warehouses/{wh}/adjust", {"variant_id": variant_id, "delta": 5},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        cart = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart, product["id"], 2)
        r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", self.physical_checkout_payload(cart), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data, variant_id, wh

    def test_read_only_connection_initialize_list_and_read_tool(self):
        conn = self._connection(level="read_only", scopes=["orders:read", "orders:write"])
        token = conn["token"]
        r = self._rpc(token, "initialize")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["result"]["serverInfo"]["name"], "tijara-dz-mcp")
        r = self._rpc(token, "tools/list")
        names = {t["name"] for t in r.data["result"]["tools"]}
        self.assertIn("list_orders", names)
        self.assertNotIn("confirm_order", names)
        self.assertNotIn("update_stock", names)

        order, _, _ = self._stocked_order()
        r = self._rpc(token, "tools/call", {"name": "list_orders", "arguments": {"limit": 5}})
        self.assertEqual(r.status_code, 200, r.data)
        result = r.data["result"]["structuredContent"]
        self.assertEqual(result["orders"][0]["id"], order["id"])

        r = self._rpc(token, "tools/call", {"name": "confirm_order", "arguments": {"order_id": order["id"]}})
        self.assertIn("error", r.data)
        self.assertEqual(r.data["error"]["code"], -32002)
        self.assertEqual(r.data["error"]["data"]["code"], "read_only")
        self.assertEqual(Order.objects.get(pk=order["id"]).status, "new")

        audit = McpAuditLog.objects.filter(connection_id=conn["id"], tool="confirm_order").first()
        self.assertIsNotNone(audit)
        self.assertFalse(audit.allowed)

    def test_write_tool_requires_matching_single_use_approval(self):
        conn = self._connection(level="operate_with_approval", scopes=["orders:read", "orders:write", "inventory:write"])
        token = conn["token"]
        order, variant_id, wh = self._stocked_order()

        r = self._rpc(token, "tools/call", {"name": "confirm_order", "arguments": {"order_id": order["id"]}})
        self.assertEqual(r.data["error"]["data"]["code"], "approval_required")

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/mcp/approvals",
            {"connection_id": conn["id"], "tool": "confirm_order", "arguments": {"order_id": order["id"]}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        approval_id = r.data["id"]
        self.assertEqual(r.data["status"], "pending")

        r = self.client.post(f"/api/v1/stores/{self.store_id}/mcp/approvals/{approval_id}/approve", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        approval_token = r.data["approval_token"]

        r = self._rpc(token, "tools/call", {"name": "confirm_order", "arguments": {"order_id": order["id"] + 999}, "approval_token": approval_token})
        self.assertEqual(r.data["error"]["data"]["code"], "approval_mismatch")

        r = self._rpc(token, "tools/call", {"name": "confirm_order", "arguments": {"order_id": order["id"]}, "approval_token": approval_token})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIn("structuredContent", r.data["result"])
        self.assertEqual(r.data["result"]["structuredContent"]["status"], "confirmed")
        self.assertEqual(Order.objects.get(pk=order["id"]).stock_status, "reserved")

        r = self._rpc(token, "tools/call", {"name": "confirm_order", "arguments": {"order_id": order["id"]}, "approval_token": approval_token})
        self.assertEqual(r.data["error"]["data"]["code"], "invalid_approval")
        self.assertEqual(McpApproval.objects.get(pk=approval_id).status, "consumed")

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/mcp/approvals",
            {"connection_id": conn["id"], "tool": "update_stock", "arguments": {"warehouse_id": wh, "variant_id": variant_id, "delta": 3}},
            format="json", **self.auth(self.token),
        )
        r = self.client.post(f"/api/v1/stores/{self.store_id}/mcp/approvals/{r.data['id']}/approve", {}, format="json", **self.auth(self.token))
        stock_token = r.data["approval_token"]
        r = self._rpc(token, "tools/call", {"name": "update_stock", "arguments": {"warehouse_id": wh, "variant_id": variant_id, "delta": 3}, "approval_token": stock_token})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["result"]["structuredContent"]["quantity"], 8)
        r = self.client.get(f"/api/v1/stores/{self.store_id}/mcp/connections/{conn['id']}/audit-logs", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertTrue(any(log["allowed"] and log["tool"] == "update_stock" for log in r.data))

    def test_rejected_approval_rate_limit_and_revocation(self):
        conn = self._connection(level="operate_with_approval", scopes=["orders:read", "orders:write"], rate=2)
        token = conn["token"]
        self.assertEqual(self._rpc(token, "ping").status_code, 200)
        self.assertEqual(self._rpc(token, "ping").status_code, 200)
        r = self._rpc(token, "ping")
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.data["error"]["code"], -32003)

        conn2 = self._connection(level="operate_with_approval", scopes=["orders:read", "orders:write"], rate=100)
        order, _, _ = self._stocked_order()
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/mcp/approvals",
            {"connection_id": conn2["id"], "tool": "confirm_order", "arguments": {"order_id": order["id"]}},
            format="json", **self.auth(self.token),
        )
        approval_id = r.data["id"]
        r = self.client.post(f"/api/v1/stores/{self.store_id}/mcp/approvals/{approval_id}/reject", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "rejected")
        r = self._rpc(conn2["token"], "tools/call", {"name": "confirm_order", "arguments": {"order_id": order["id"]}, "approval_token": "mcpap_bogus"})
        self.assertEqual(r.data["error"]["data"]["code"], "invalid_approval")

        r = self.client.delete(f"/api/v1/stores/{self.store_id}/mcp/connections/{conn2['id']}", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        r = self._rpc(conn2["token"], "ping")
        self.assertEqual(r.status_code, 401)

    def test_mcp_permissions_and_bad_token(self):
        staff = User.objects.create_user(email="staff@example.com", password="StrongPass!234", full_name="Staff")
        Membership.objects.create(user=staff, merchant_id=self.owner["merchant"]["id"], role="order_staff")
        token = self.client.post("/api/v1/auth/login", {"email": staff.email, "password": "StrongPass!234"}, format="json").data["token"]
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/mcp/connections", {"name": "X", "level": "read_only", "scopes": ["orders:read"]},
            format="json", **self.auth(token),
        )
        self.assertEqual(r.status_code, 403)
        r = self.client.post("/api/mcp/", {"jsonrpc": "2.0", "id": 1, "method": "ping"}, format="json", HTTP_AUTHORIZATION="Bearer mcp_invalid")
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.data["error"]["code"], -32001)
