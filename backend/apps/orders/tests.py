import hashlib
import hmac
import json

from apps.accounts.models import Membership, User
from apps.orders.models import Order, Shipment
from apps.shipping.models import ShippingIntegration
from common.testutils import TijaraAPITestCase


class InventoryAndShippingTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.slug = self.owner["store"]["slug"]
        self.token = self.owner["token"]

    def _warehouse(self, name, is_pickup=False):
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/warehouses", {"name": name, "is_pickup": is_pickup},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data["id"]

    def _stock(self, warehouse_id, variant_id, delta):
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/warehouses/{warehouse_id}/adjust",
            {"variant_id": variant_id, "delta": delta}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def _product(self, stock=None, price="1000.00", **extra):
        product = self.create_product(self.token, self.store_id, price=price, **extra)
        variant_id = product["variants"][0]["id"]
        if stock is not None:
            pickup = self._warehouse("Pickup", True)
            self._stock(pickup, variant_id, stock)
        return product, variant_id

    def _checkout(self, product_id, quantity=1, **extra):
        cart = self.new_cart(self.slug)
        r = self.add_to_cart(self.slug, cart, product_id, quantity)
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/checkout", self.physical_checkout_payload(cart, **extra), format="json"
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def _confirm(self, order_id, token=None):
        return self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order_id}/confirm", {}, format="json",
            **self.auth(token or self.token),
        )

    def _mock_integration(self, secret="mock-secret"):
        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/shipping/integrations/mock",
            {"is_active": True, "is_default": True, "webhook_secret": secret},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def _ship(self, order_id, provider="mock"):
        return self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order_id}/shipment", {"provider": provider},
            format="json", **self.auth(self.token),
        )

    def _webhook(self, payload, secret="mock-secret", signature=None):
        body = json.dumps(payload).encode()
        if signature is None:
            signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        return self.client.post(
            "/api/v1/shipping/webhooks/mock", data=body, content_type="application/json",
            HTTP_X_TIJARA_SIGNATURE=signature,
        )

    def _level(self, warehouse_id, variant_id):
        r = self.client.get(
            f"/api/v1/stores/{self.store_id}/inventory?warehouse={warehouse_id}&variant={variant_id}",
            **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200)
        return r.data[0]

    def test_confirm_reserves_stock_and_prevents_oversell(self):
        product, variant_id = self._product(stock=5)
        pickup = self.client.get(f"/api/v1/stores/{self.store_id}/warehouses", **self.auth(self.token)).data[0]["id"]
        order = self._checkout(product["id"], 3)
        self.assertEqual(order["stock_status"], "none")

        r = self._confirm(order["id"])
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "confirmed")
        self.assertEqual(r.data["stock_status"], "reserved")
        self.assertEqual(r.data["assembly_status"], "assembled")
        level = self._level(pickup, variant_id)
        self.assertEqual((level["quantity"], level["reserved"], level["available"]), (5, 3, 2))

        r = self._confirm(order["id"])
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "conflict")

        order2 = self._checkout(product["id"], 3)
        r = self._confirm(order2["id"])
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "insufficient_stock")
        self.assertEqual(self._level(pickup, variant_id)["reserved"], 3)

        viewer = User.objects.create_user(email="viewer@example.com", password="StrongPass!234", full_name="Viewer")
        Membership.objects.create(user=viewer, merchant_id=self.owner["merchant"]["id"], role="viewer")
        token = self.client.post("/api/v1/auth/login", {"email": viewer.email, "password": "StrongPass!234"}, format="json").data["token"]
        r = self._confirm(order2["id"], token)
        self.assertEqual(r.status_code, 403)

    def test_multi_warehouse_assembly_moves_stock_to_pickup(self):
        product, variant_id = self._product(stock=2)
        pickup = self.client.get(f"/api/v1/stores/{self.store_id}/warehouses", **self.auth(self.token)).data[0]["id"]
        depot = self._warehouse("Depot")
        self._stock(depot, variant_id, 5)
        order = self._checkout(product["id"], 4)

        r = self._confirm(order["id"])
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "preparing")
        self.assertEqual(r.data["assembly_status"], "pending")

        r = self._ship(order["id"])
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "order_not_ready_for_shipping")

        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order['id']}/assemble", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["assembly_status"], "assembled")
        self.assertEqual(r.data["status"], "confirmed")
        self.assertEqual(self._level(pickup, variant_id)["quantity"], 4)
        self.assertEqual(self._level(pickup, variant_id)["reserved"], 4)
        self.assertEqual((self._level(depot, variant_id)["quantity"], self._level(depot, variant_id)["reserved"]), (3, 0))

    def test_mock_shipment_issues_stock_and_blocks_duplicates(self):
        product, variant_id = self._product(stock=5)
        pickup = self.client.get(f"/api/v1/stores/{self.store_id}/warehouses", **self.auth(self.token)).data[0]["id"]
        order = self._checkout(product["id"], 2)
        self.assertEqual(self._confirm(order["id"]).status_code, 200)
        self._mock_integration()

        r = self._ship(order["id"], "mock")
        self.assertEqual(r.status_code, 201, r.data)
        shipment = r.data["shipment"]
        self.assertEqual(shipment["tracking_number"], f"MOCK-{order['number']}")
        self.assertEqual(shipment["status"], "created")
        self.assertEqual(r.data["order"]["status"], "shipment_created")
        self.assertEqual(r.data["order"]["stock_status"], "issued")
        level = self._level(pickup, variant_id)
        self.assertEqual((level["quantity"], level["reserved"]), (3, 0))

        r = self._ship(order["id"], "mock")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "shipment_exists")

        order2 = self._checkout(product["id"], 1)
        self._confirm(order2["id"])
        r = self._ship(order2["id"], "zr_express")
        self.assertEqual(r.status_code, 424, r.data)
        r = self._ship(order2["id"], "yalidine")
        self.assertEqual(r.status_code, 424, r.data)

    def test_cancel_releases_stock_and_cancels_active_shipment(self):
        product, variant_id = self._product(stock=5)
        pickup = self.client.get(f"/api/v1/stores/{self.store_id}/warehouses", **self.auth(self.token)).data[0]["id"]
        order = self._checkout(product["id"], 2)
        self._confirm(order["id"])
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order['id']}/cancel", {"reason": "Customer request"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "cancelled")
        self.assertEqual((self._level(pickup, variant_id)["quantity"], self._level(pickup, variant_id)["reserved"]), (5, 0))

        order2 = self._checkout(product["id"], 2)
        self._confirm(order2["id"])
        self._mock_integration()
        self.assertEqual(self._ship(order2["id"]).status_code, 201)
        self.assertEqual((self._level(pickup, variant_id)["quantity"], self._level(pickup, variant_id)["reserved"]), (3, 0))
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order2['id']}/cancel", {"reason": "Out of stock"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "cancelled")
        shipment = Shipment.objects.get(order_id=order2["id"])
        self.assertEqual(shipment.status, "cancelled")
        self.assertFalse(shipment.is_active)
        self.assertEqual((self._level(pickup, variant_id)["quantity"], self._level(pickup, variant_id)["reserved"]), (5, 0))

    def test_edit_order_recalculates_totals_and_reserves_again(self):
        product, variant_id = self._product(stock=10)
        order = self._checkout(product["id"], 2)
        self._confirm(order["id"])
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order['id']}/edit",
            {"customer_name": "Changed"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 400)
        self.assertIn("reason", r.data["error"]["details"])

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order['id']}/edit",
            {"reason": "Qty change", "quantities": {str(order["items"][0]["id"]): 1}, "customer_name": "New Name"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["subtotal"], "1000.00")
        self.assertEqual(r.data["customer_name"], "New Name")
        self.assertEqual(len(r.data["edit_logs"]), 1)
        active_res = [x for x in r.data["reservations"] if x["status"] == "active"]
        self.assertEqual(len(active_res), 1)
        self.assertEqual(active_res[0]["quantity"], 1)

        self._mock_integration()
        self.assertEqual(self._ship(order["id"]).status_code, 201)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order['id']}/edit",
            {"reason": "Increase", "quantities": {str(order["items"][0]["id"]): 3}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["subtotal"], "3000.00")
        self.assertEqual(r.data["status"], "confirmed")
        self.assertEqual(r.data["stock_status"], "reserved")
        self.assertEqual(len(r.data["shipments"]), 1)
        self.assertEqual(r.data["shipments"][0]["status"], "cancelled")
        self.assertEqual(sum(1 for s in r.data["shipments"] if s["is_active"]), 0)
        r2 = self._ship(order["id"])
        self.assertEqual(r2.status_code, 201, r2.data)
        r3 = self.client.get(f"/api/v1/stores/{self.store_id}/orders/{order['id']}", **self.auth(self.token))
        self.assertEqual(len(r3.data["shipments"]), 2)
        self.assertEqual(sum(1 for s in r3.data["shipments"] if s["is_active"]), 1)

    def test_mock_webhook_signature_dedup_ordering_and_delivery(self):
        product, variant_id = self._product(stock=5)
        order = self._checkout(product["id"], 1)
        self._confirm(order["id"])
        self._mock_integration()
        self.assertEqual(self._ship(order["id"]).status_code, 201)
        tracking = f"MOCK-{order['number']}"

        r = self._webhook({"event_id": "e1", "tracking_number": tracking, "status": "delivered", "occurred_at": "2026-01-01T10:00:00Z"}, signature="sha256=bad")
        self.assertEqual(r.status_code, 401)

        r = self._webhook({"event_id": "e1", "tracking_number": tracking, "status": "out_for_delivery", "occurred_at": "2026-01-01T10:00:00Z"})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "applied")
        self.assertEqual(Order.objects.get(pk=order["id"]).status, "out_for_delivery")

        r = self._webhook({"event_id": "e1", "tracking_number": tracking, "status": "out_for_delivery", "occurred_at": "2026-01-01T10:00:00Z"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "duplicate")

        r = self._webhook({"event_id": "e0", "tracking_number": tracking, "status": "in_transit", "occurred_at": "2026-01-01T09:00:00Z"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "stale")
        self.assertEqual(Order.objects.get(pk=order["id"]).status, "out_for_delivery")

        r = self._webhook({"event_id": "e2", "tracking_number": tracking, "status": "delivered", "occurred_at": "2026-01-01T12:00:00Z"})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "applied")
        order_db = Order.objects.get(pk=order["id"])
        self.assertEqual(order_db.status, "delivered")
        self.assertEqual(order_db.payment_status, "paid")
        shipment = Shipment.objects.get(order=order_db)
        self.assertFalse(shipment.is_active)
        self.assertEqual(shipment.status, "delivered")
        self.assertEqual(shipment.events.count(), 3)

        r = self._webhook({"event_id": "e3", "tracking_number": tracking, "status": "in_transit", "occurred_at": "2026-01-02T12:00:00Z"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "ignored_terminal")

    def test_zr_yalidine_and_ecotrack_adapters_are_honest(self):
        from rest_framework import exceptions as drf_exceptions

        from apps.shipping.adapters import AdapterBlocked, AdapterBlockedOfficial, get_adapter

        zr = get_adapter("zr_express", None)
        self.assertTrue(zr.BASE_URL.startswith("https://"))
        with self.assertRaises(AdapterBlocked):
            zr.create_shipment(None)
        integration = ShippingIntegration(provider="zr_express", credentials={"tenant": "t", "api_key": "k"})
        zr2 = get_adapter("zr_express", integration)
        self.assertEqual(zr2._headers()["X-Tenant"], "t")
        self.assertEqual(zr2._headers()["X-Api-Key"], "k")
        for code in ("yalidine", "ecotrack"):
            adapter = get_adapter(code, None)
            with self.assertRaises(AdapterBlockedOfficial):
                adapter.create_shipment(None)
            with self.assertRaises(drf_exceptions.APIException):
                adapter.verify_webhook(b"{}", {})

    def test_shipping_providers_and_masked_credentials(self):
        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/shipping/integrations/zr_express",
            {"is_active": True, "credentials": {"tenant": "tenant-x", "api_key": "secret-key"}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["credentials_masked"], {"api_key": "********", "tenant": "********"})
        self.assertNotIn("secret-key", json.dumps(r.data))
        self.assertNotIn("tenant-x", json.dumps(r.data))
        r = self.client.get(f"/api/v1/stores/{self.store_id}/shipping/integrations/zr_express", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("secret-key", json.dumps(r.data))
        r = self.client.get(f"/api/v1/stores/{self.store_id}/shipping/providers", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        providers = {p["provider"]: p for p in r.data}
        self.assertEqual(providers["zr_express"]["verification_status"], "VERIFIED_OFFICIAL")
        self.assertEqual(providers["yalidine"]["verification_status"], "BLOCKED_NEEDS_OFFICIAL_DOCS")
        self.assertEqual(providers["mock"]["verification_status"], "TEST_ONLY_MOCK")
        self.assertTrue(providers["zr_express"]["is_configured"])
        self.assertEqual(providers["zr_express"]["mode"], "live")
        self.assertEqual(providers["zr_express"]["credential_keys"], ["api_key", "tenant"])
        self.assertEqual(providers["mock"]["credential_keys"], [])

        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/shipping/integrations/zr_express",
            {"is_active": True, "settings": {"mode": "mock"}, "credentials": {"tenant": "tenant-x", "api_key": "secret-key"}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.get(f"/api/v1/stores/{self.store_id}/shipping/providers", **self.auth(self.token))
        providers = {p["provider"]: p for p in r.data}
        self.assertEqual(providers["zr_express"]["mode"], "mock")
        from apps.shipping.adapters import MockAdapter, adapter_for
        integration = ShippingIntegration.objects.get(store_id=self.store_id, provider="zr_express")
        self.assertIsInstance(adapter_for("zr_express", integration), MockAdapter)

    def test_shipping_credentials_encrypted_at_rest_and_mock_disabled_in_production(self):
        from apps.shipping.adapters import AdapterNotSupported, adapter_for, get_adapter
        from apps.shipping.models import ShippingIntegration

        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/shipping/integrations/zr_express",
            {"is_active": True, "webhook_secret": "hook-secret-123", "credentials": {"tenant": "tenant-x", "api_key": "secret-key"}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        integration = ShippingIntegration.objects.get(store_id=self.store_id, provider="zr_express")
        self.assertTrue(integration.credentials["api_key"].startswith("enc:v1:"))
        self.assertTrue(integration.webhook_secret.startswith("enc:v1:"))
        self.assertNotIn("secret-key", integration.credentials["api_key"])
        self.assertNotIn("hook-secret-123", integration.webhook_secret)
        self.assertEqual(adapter_for("zr_express", integration)._credentials()["api_key"], "secret-key")

        with self.settings(SHIPPING_ALLOW_MOCK=False):
            with self.assertRaises(AdapterNotSupported):
                get_adapter("mock")
            integration.settings = {"mode": "mock"}
            with self.assertRaises(AdapterNotSupported):
                adapter_for("zr_express", integration)
            r = self.client.put(
                f"/api/v1/stores/{self.store_id}/shipping/integrations/zr_express",
                {"is_active": True, "settings": {"mode": "mock"}},
                format="json", **self.auth(self.token),
            )
            self.assertEqual(r.status_code, 400)
            r = self.client.get(f"/api/v1/stores/{self.store_id}/shipping/providers", **self.auth(self.token))
            self.assertEqual(r.status_code, 200)
            providers = {p["provider"]: p for p in r.data}
            self.assertNotIn("mock", providers)
            self.assertEqual(providers["zr_express"]["mode"], "live")


class ManualOrderAndOverviewTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("manual@example.com", "Manual Co", "Manual Store")
        self.store_id = self.owner["store"]["id"]
        self.token = self.owner["token"]
        self.product = self.create_product(self.token, self.store_id, price="1500.00")

    def _manual(self, **extra):
        payload = {
            "customer_name": "Ahmed Benali",
            "phone": "0550123456",
            "wilaya_code": "16",
            "commune_code": "1601",
            "address": "12 Rue Didouche, Alger",
            "delivery_method": "home",
            "shipping_total": "600.00",
            "items": [{"product_id": self.product["id"], "quantity": 2}],
        }
        payload.update(extra)
        return self.client.post(
            f"/api/v1/stores/{self.store_id}/orders", payload, format="json", **self.auth(self.token)
        )

    def test_manual_order_creation_and_validation(self):
        r = self._manual()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "new")
        self.assertEqual(r.data["total"], "3600.00")
        self.assertEqual(len(r.data["items"]), 1)
        self.assertEqual(r.data["items"][0]["quantity"], 2)
        bad = self._manual(phone="12")
        self.assertEqual(bad.status_code, 400, bad.data)
        empty = self._manual(items=[])
        self.assertEqual(empty.status_code, 400, empty.data)
        custom = self._manual(items=[{"name": "Custom item", "unit_price": "500.00", "quantity": 1}], shipping_total="0")
        self.assertEqual(custom.status_code, 201, custom.data)
        self.assertEqual(custom.data["total"], "500.00")

    def test_order_filters_and_overview(self):
        self.assertEqual(self._manual().status_code, 201)
        self.assertEqual(self._manual(wilaya_code="31", commune_code="3101", address="Oran centre").status_code, 201)
        base = f"/api/v1/stores/{self.store_id}/orders"
        r = self.client.get(f"{base}?wilaya=31", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(len(r.data["results"]), 1)
        self.assertEqual(r.data["results"][0]["wilaya_code"], "31")
        r = self.client.get(f"{base}?q=Ahmed", **self.auth(self.token))
        self.assertEqual(len(r.data["results"]), 2)
        r = self.client.get(f"{base}?from=2000-01-01&to=2000-01-02", **self.auth(self.token))
        self.assertEqual(len(r.data["results"]), 0)
        r = self.client.get(f"{base}/overview", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status_counts"]["new"], 2)
        self.assertEqual(r.data["total"], 2)
        self.assertIsNone(r.data["confirmation_rate"])
        self.assertEqual(r.data["cod_pending_total"], "7200.00")
        self.assertEqual(len(r.data["daily"]), 30)
        self.assertEqual(r.data["daily"][-1]["orders"], 2)
        r = self.client.get(f"{base}/overview?from=2000-01-01&to=2000-01-02", **self.auth(self.token))
        self.assertEqual(len(r.data["daily"]), 2)
        self.assertEqual(r.data["total"], 0)
        self.assertEqual(r.data["daily"][0]["orders"], 0)


class ShippingWebhookIsolationTests(TijaraAPITestCase):
    def setUp(self):
        self.owner_a = self.register("owner-a@example.com", "Alpha", "Alpha Store")
        self.owner_b = self.register("owner-b@example.com", "Beta", "Beta Store")

    def _stock_product(self, owner):
        product = self.create_product(owner["token"], owner["store"]["id"])
        r = self.client.post(
            f"/api/v1/stores/{owner['store']['id']}/warehouses", {"name": "Pickup", "is_pickup": True},
            format="json", **self.auth(owner["token"]),
        )
        self.assertEqual(r.status_code, 201, r.data)
        warehouse_id = r.data["id"]
        r = self.client.post(
            f"/api/v1/stores/{owner['store']['id']}/warehouses/{warehouse_id}/adjust",
            {"variant_id": product["variants"][0]["id"], "delta": 5},
            format="json", **self.auth(owner["token"]),
        )
        self.assertEqual(r.status_code, 200, r.data)
        return product

    def _integration(self, owner, secret):
        r = self.client.put(
            f"/api/v1/stores/{owner['store']['id']}/shipping/integrations/mock",
            {"is_active": True, "is_default": True, "webhook_secret": secret},
            format="json", **self.auth(owner["token"]),
        )
        self.assertEqual(r.status_code, 200, r.data)

    def _shipped_order(self, owner):
        product = self._stock_product(owner)
        cart = self.new_cart(owner["store"]["slug"])
        self.assertEqual(self.add_to_cart(owner["store"]["slug"], cart, product["id"], 1).status_code, 200)
        r = self.client.post(
            f"/api/v1/storefront/{owner['store']['slug']}/checkout",
            self.physical_checkout_payload(cart), format="json",
        )
        self.assertEqual(r.status_code, 201, r.data)
        order_id = r.data["id"]
        r = self.client.post(
            f"/api/v1/stores/{owner['store']['id']}/orders/{order_id}/confirm", {}, format="json",
            **self.auth(owner["token"]),
        )
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.post(
            f"/api/v1/stores/{owner['store']['id']}/orders/{order_id}/shipment", {"provider": "mock"},
            format="json", **self.auth(owner["token"]),
        )
        self.assertEqual(r.status_code, 201, r.data)
        return Order.objects.get(pk=order_id)

    def _webhook(self, payload, secret):
        body = json.dumps(payload).encode()
        signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        return self.client.post(
            "/api/v1/shipping/webhooks/mock", data=body, content_type="application/json",
            HTTP_X_TIJARA_SIGNATURE=signature,
        )

    def test_mock_webhook_from_another_store_cannot_update_shipment(self):
        self._integration(self.owner_a, "secret-store-a")
        self._integration(self.owner_b, "secret-store-b")
        order_b = self._shipped_order(self.owner_b)
        shipment = Shipment.objects.get(order=order_b)
        payload = {
            "event_id": "evt-cross-1", "tracking_number": shipment.tracking_number,
            "status": "delivered", "occurred_at": "2026-12-25T10:00:00Z",
        }

        r = self._webhook(payload, "secret-store-a")
        self.assertEqual(r.status_code, 404, r.data)
        shipment.refresh_from_db()
        order_b.refresh_from_db()
        self.assertEqual(shipment.status, "created")
        self.assertEqual(order_b.status, "shipment_created")
        self.assertEqual(order_b.payment_status, "cod_pending")

        r = self._webhook({**payload, "event_id": "evt-cross-2"}, "wrong-secret")
        self.assertEqual(r.status_code, 401, r.data)
        shipment.refresh_from_db()
        self.assertEqual(shipment.status, "created")

        r = self._webhook({**payload, "event_id": "evt-legit-1"}, "secret-store-b")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["applied"])
        shipment.refresh_from_db()
        order_b.refresh_from_db()
        self.assertEqual(shipment.status, "delivered")
        self.assertEqual(order_b.status, "delivered")
        self.assertEqual(order_b.payment_status, "paid")


class GoogleSheetsOutboundIsolationTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("sheets-owner@example.com", "Sheets", "Sheets Store")
        self.store_id = self.owner["store"]["id"]
        self.token = self.owner["token"]
        product = self.create_product(self.token, self.store_id)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/warehouses", {"name": "Pickup", "is_pickup": True},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/warehouses/{r.data['id']}/adjust",
            {"variant_id": product["variants"][0]["id"], "delta": 3},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        cart = self.new_cart(self.owner["store"]["slug"])
        self.assertEqual(self.add_to_cart(self.owner["store"]["slug"], cart, product["id"], 1).status_code, 200)
        r = self.client.post(
            f"/api/v1/storefront/{self.owner['store']['slug']}/checkout",
            self.physical_checkout_payload(cart), format="json",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.order = Order.objects.get(pk=r.data["id"])

    def test_sheets_delivery_blocks_private_url(self):
        from unittest import mock

        from apps.orders import sheets

        payload = sheets.order_row(self.order)
        with mock.patch("apps.orders.sheets.requests.post") as post:
            status = sheets.deliver_order_row(self.order.id, "http://127.0.0.1:8000/exec", payload)
        post.assert_not_called()
        self.assertEqual(status, "failed")
        self.order.refresh_from_db()
        self.assertEqual(self.order.sheets_sync_status, "failed")
        self.assertIn("Blocked URL", self.order.sheets_sync_error)

    def test_sheets_funnel_config_from_other_store_is_ignored(self):
        from apps.funnels.models import Funnel
        from apps.orders import sheets

        other = self.register("sheets-other@example.com", "Other", "Other Store")
        other_product = self.create_product(other["token"], other["store"]["id"])
        foreign_funnel = Funnel.objects.create(
            store_id=other["store"]["id"], product_id=other_product["id"], slug="foreign",
            title="Foreign",
            page_config={"google_sheets": {"enabled": True, "webhook_url": "https://script.google.com/macros/s/x/exec"}},
        )
        self.assertEqual(sheets.resolve_webhook_url(self.order, funnel=foreign_funnel), "")
