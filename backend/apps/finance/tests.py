import hashlib
import hmac
import json

from apps.accounts.models import Membership, User
from apps.catalog.models import Coupon
from apps.crm.models import Customer
from apps.finance.models import CodSettlement
from apps.orders.models import Order
from common.testutils import TijaraAPITestCase


class ReturnsCrmFinanceTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.slug = self.owner["store"]["slug"]
        self.token = self.owner["token"]

    def _member(self, role, email):
        user = User.objects.create_user(email=email, password="StrongPass!234", full_name=role.title())
        Membership.objects.create(user=user, merchant_id=self.owner["merchant"]["id"], role=role)
        r = self.client.post("/api/v1/auth/login", {"email": email, "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["token"]

    def _product(self, price="1000.00", stock=5):
        product = self.create_product(self.token, self.store_id, price=price)
        variant_id = product["variants"][0]["id"]
        existing = self.client.get(f"/api/v1/stores/{self.store_id}/warehouses", **self.auth(self.token)).data
        pickup = [w for w in existing if w["is_pickup"]]
        if pickup:
            wh = pickup[0]["id"]
        else:
            r = self.client.post(f"/api/v1/stores/{self.store_id}/warehouses", {"name": "Pickup", "is_pickup": True}, format="json", **self.auth(self.token))
            self.assertEqual(r.status_code, 201, r.data)
            wh = r.data["id"]
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/warehouses/{wh}/adjust", {"variant_id": variant_id, "delta": stock},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        return product, variant_id, wh

    def _checkout(self, product_id, quantity=1, phone="0550000001", name="Client"):
        cart = self.new_cart(self.slug)
        r = self.add_to_cart(self.slug, cart, product_id, quantity)
        self.assertEqual(r.status_code, 200, r.data)
        payload = self.physical_checkout_payload(cart, customer_name=name, phone=phone)
        r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def _delivered_order(self, quantity=2, price="1000.00", phone="0550000001"):
        product, variant_id, wh = self._product(price=price, stock=5)
        order = self._checkout(product["id"], quantity, phone=phone)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order['id']}/confirm", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/shipping/integrations/mock",
            {"is_active": True, "is_default": True, "webhook_secret": "sec"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order['id']}/shipment", {"provider": "mock"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 201, r.data)
        tracking = r.data["shipment"]["tracking_number"]
        self._webhook({"event_id": f"del-{order['id']}", "tracking_number": tracking, "status": "delivered", "occurred_at": "2026-06-01T10:00:00Z"})
        detail = self.client.get(f"/api/v1/stores/{self.store_id}/orders/{order['id']}", **self.auth(self.token)).data
        self.assertEqual(detail["status"], "delivered")
        return detail, variant_id, wh

    def _webhook(self, payload):
        body = json.dumps(payload).encode()
        signature = "sha256=" + hmac.new(b"sec", body, hashlib.sha256).hexdigest()
        r = self.client.post("/api/v1/shipping/webhooks/mock", data=body, content_type="application/json", HTTP_X_TIJARA_SIGNATURE=signature)
        self.assertEqual(r.status_code, 200, r.data)
        return r

    def _return_to_inspected(self, order_id, order_item_id, quantity=1):
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/returns",
            {"order_id": order_id, "kind": "post_delivery", "items": [{"order_item_id": order_item_id, "quantity": quantity}], "reason": "Damaged"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        rr = r.data
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/receive", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/inspect",
            {"items": [{"id": rr["items"][0]["id"], "inspection_result": "saleable", "restock": True}]},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def test_return_inspection_restock_refund_and_rbac(self):
        detail, variant_id, wh = self._delivered_order(quantity=2)
        order = detail
        item_id = order["items"][0]["id"]
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/returns",
            {"order_id": order["id"], "kind": "post_delivery", "items": [{"order_item_id": item_id, "quantity": 2}]},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        rr = r.data
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/inspect", {"items": []}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 409)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/receive", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/inspect",
            {"items": [{"id": rr["items"][0]["id"], "inspection_result": "saleable", "restock": True}]},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "inspected")
        level_before = self.client.get(f"/api/v1/stores/{self.store_id}/inventory?warehouse={wh}&variant={variant_id}", **self.auth(self.token)).data[0]
        self.assertEqual(level_before["quantity"], 3)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/approve", {"reason": "ok"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "approved")
        self.assertTrue(r.data["items"][0]["restocked"])
        level_after = self.client.get(f"/api/v1/stores/{self.store_id}/inventory?warehouse={wh}&variant={variant_id}", **self.auth(self.token)).data[0]
        self.assertEqual(level_after["quantity"], 5)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/approve", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 409)

        order_staff = self._member("order_staff", "staff@example.com")
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/refunds", {"amount": "100.00"}, format="json", **self.auth(order_staff))
        self.assertEqual(r.status_code, 403)
        finance = self._member("finance", "finance@example.com")
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/refunds", {"amount": "500.00", "method": "ccp", "reference": "CCP-1"}, format="json", **self.auth(finance))
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/refunds", {"amount": "9999.00"}, format="json", **self.auth(finance))
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "refund_exceeds_order_total")
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/complete", {}, format="json", **self.auth(finance))
        self.assertEqual(r.status_code, 403)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr['id']}/complete", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.data["status"], "completed")
        self.assertEqual(f"{float(r.data['refunds_total']):.2f}", "500.00")

    def test_exchange_and_reject_requires_reason_and_no_restock(self):
        detail, variant_id, wh = self._delivered_order(quantity=1)
        item_id = detail["items"][0]["id"]
        inspected = self._return_to_inspected(detail["id"], item_id)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/returns/{inspected['id']}/exchange",
            {"replacement_items": [{"product_id": detail["items"][0]["product"], "quantity": 1}], "price_difference": "100.00", "shipping_cost": "200.00"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(len(r.data["replacement_items"]), 1)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{inspected['id']}/exchange", {"replacement_items": []}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 409)

        detail2, _, _ = self._delivered_order(quantity=1, phone="0550000002")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/returns",
            {"order_id": detail2["id"], "kind": "damaged", "items": [{"order_item_id": detail2["items"][0]["id"], "quantity": 1}]},
            format="json", **self.auth(self.token),
        )
        rr2 = r.data
        self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr2['id']}/receive", {}, format="json", **self.auth(self.token))
        self.client.post(
            f"/api/v1/stores/{self.store_id}/returns/{rr2['id']}/inspect",
            {"items": [{"id": rr2["items"][0]["id"], "inspection_result": "damaged", "restock": True}]},
            format="json", **self.auth(self.token),
        )
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr2['id']}/reject", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 400)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{rr2['id']}/reject", {"reason": "Not covered"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "rejected")
        self.assertFalse(r.data["items"][0]["restocked"])

    def test_review_eligibility_and_reward_coupon(self):
        product, _, _ = self._product(stock=5)
        pending_order = self._checkout(product["id"], 1, phone="0551000009")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/reviews",
            {"order_item_id": pending_order["items"][0]["id"], "rating": 5}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "review_not_eligible")

        detail, _, _ = self._delivered_order(quantity=1, phone="0550000003")
        item_id = detail["items"][0]["id"]
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/reviews",
            {"order_item_id": item_id, "rating": 5, "comment": "Great"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        review_id = r.data["id"]
        self.assertEqual(r.data["status"], "pending")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/reviews",
            {"order_item_id": item_id, "rating": 4}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 409)
        finance = self._member("finance", "finance2@example.com")
        r = self.client.post(f"/api/v1/stores/{self.store_id}/reviews/{review_id}/moderate", {"decision": "approved"}, format="json", **self.auth(finance))
        self.assertEqual(r.status_code, 403)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/reviews/{review_id}/moderate",
            {"decision": "approved", "reward_value": "500.00"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "approved")
        coupon = Coupon.objects.get(code=r.data["reward_coupon_code"])
        self.assertEqual(str(coupon.value), "500.00")
        self.assertEqual(coupon.max_uses, 1)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/reviews/{review_id}/moderate", {"decision": "rejected"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 409)

    def test_customer_dedup_and_merge(self):
        product, _, _ = self._product(stock=5)
        o1 = self._checkout(product["id"], 1, phone="0550000001", name="Ali")
        o2 = self._checkout(product["id"], 1, phone="0550000001", name="Ali Ben")
        self.assertEqual(Customer.objects.filter(store_id=self.store_id).count(), 1)
        customer = Customer.objects.get(store_id=self.store_id)
        self.assertEqual(Order.objects.filter(customer=customer).count(), 2)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/customers", {"name": "Ali", "phone": "0550000001"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 409)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/customers", {"name": "Other", "phone": "0660000002", "tags": ["vip"]}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        other_id = r.data["id"]
        r = self.client.post(f"/api/v1/stores/{self.store_id}/customers/{customer.id}/merge", {"target_id": other_id}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["log"]["moved_orders"], 2)
        self.assertFalse(Customer.objects.filter(pk=customer.id).exists())
        merged = Customer.objects.get(pk=other_id)
        self.assertIn("vip", merged.tags)
        self.assertEqual(Order.objects.filter(customer=merged).count(), 2)
        r = self.client.get(f"/api/v1/stores/{self.store_id}/customers", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.data["results"]), 1)

    def test_cod_settlement_reconcile_and_discrepancy(self):
        detail, _, _ = self._delivered_order(quantity=1)
        order_id = detail["id"]
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/cod-settlements",
            {"order_id": order_id, "collected_amount": "1300.00", "shipping_fee": "200.00", "commission": "100.00"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        sid = r.data["id"]
        self.assertEqual(r.data["expected_transfer"], "1000.00")
        r = self.client.post(f"/api/v1/stores/{self.store_id}/cod-settlements/{sid}/transfer", {"transferred_amount": "950.00"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "discrepancy")
        r = self.client.post(f"/api/v1/stores/{self.store_id}/cod-settlements/{sid}/reconcile", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "settlement_discrepancy")

        detail2, _, _ = self._delivered_order(quantity=1, phone="0550000004")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/cod-settlements",
            {"order_id": detail2["id"], "collected_amount": "1300.00", "shipping_fee": "200.00", "commission": "100.00"},
            format="json", **self.auth(self.token),
        )
        sid2 = r.data["id"]
        r = self.client.post(f"/api/v1/stores/{self.store_id}/cod-settlements/{sid2}/transfer", {"transferred_amount": "1000.00", "statement_ref": "ST-1"}, format="json", **self.auth(self.token))
        self.assertEqual(r.data["status"], "transferred")
        r = self.client.post(f"/api/v1/stores/{self.store_id}/cod-settlements/{sid2}/reconcile", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "reconciled")
        self.assertEqual(CodSettlement.objects.filter(store_id=self.store_id).count(), 2)

        inventory = self._member("inventory_staff", "inv3@example.com")
        r = self.client.get(f"/api/v1/stores/{self.store_id}/finance/kpis", **self.auth(inventory))
        self.assertEqual(r.status_code, 403)

    def test_finance_report_pdf_reflects_store_data(self):
        self._product(price="1000.00", stock=5)
        self._delivered_order(quantity=2, price="1000.00")
        url = f"/api/v1/stores/{self.store_id}/finance/report.pdf?from=2026-01-01&to=2026-12-31"
        self.assertEqual(self.client.get(url).status_code, 401)
        r = self.client.get(url, **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")
        self.assertIn("attachment", r["Content-Disposition"])
        self.assertIn("finance-report-", r["Content-Disposition"])
        self.assertTrue(r.content.startswith(b"%PDF"))
        self.assertGreater(len(r.content), 1000)

    def test_kpi_math_estimated_flag_and_pdf_document(self):
        detail, _, _ = self._delivered_order(quantity=2)
        product_id = detail["items"][0]["product"]
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/product-costs",
            {"product_id": product_id, "cost": "400.00", "effective_from": "2020-01-01"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/expenses",
            {"category": "packaging", "amount": "100.00", "incurred_at": "2026-06-01"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)

        inspected = self._return_to_inspected(detail["id"], detail["items"][0]["id"], quantity=1)
        self.client.post(f"/api/v1/stores/{self.store_id}/returns/{inspected['id']}/approve", {}, format="json", **self.auth(self.token))
        r = self.client.post(f"/api/v1/stores/{self.store_id}/returns/{inspected['id']}/refunds", {"amount": "500.00"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 201, r.data)

        r = self.client.get(f"/api/v1/stores/{self.store_id}/finance/kpis?from=2026-01-01&to=2026-12-31", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        k = r.data
        self.assertEqual(k["delivered_revenue"], "2000.00")
        self.assertEqual(k["returns_total"], "500.00")
        self.assertEqual(k["cogs"], "800.00")
        self.assertEqual(k["expenses_total"], "100.00")
        self.assertEqual(k["net_revenue"], "1500.00")
        self.assertEqual(k["estimated_profit"], "600.00")
        self.assertTrue(k["estimated"])
        costs = self.client.get(f"/api/v1/stores/{self.store_id}/product-costs", **self.auth(self.token))
        self.assertEqual(costs.status_code, 200, costs.data)
        product = self.client.get(f"/api/v1/stores/{self.store_id}/products/{product_id}", **self.auth(self.token))
        self.assertEqual(costs.data[0]["product_name"], product.data["name"])
        self.assertIn("not a confirmed profit", k["profit_note"].lower())

        r = self.client.get(f"/api/v1/stores/{self.store_id}/reports/products?from=2026-01-01&to=2026-12-31", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["results"][0]["units"], 2)

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/documents",
            {"kind": "monthly_financial", "from": "2026-01-01", "to": "2026-12-31"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        doc_id = r.data["id"]
        self.assertTrue(r.data["number"].startswith("MF-"))
        r = self.client.get(f"/api/v1/stores/{self.store_id}/documents/{doc_id}/pdf", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")
        self.assertTrue(r.content.startswith(b"%PDF"))

        r = self.client.get(
            f"/api/v1/stores/{self.store_id}/finance/report.pdf?from=2026-01-01&to=2026-12-31", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")
        self.assertIn("attachment", r["Content-Disposition"])
        self.assertTrue(r.content.startswith(b"%PDF"))
        self.assertGreater(len(r.content), 1000)


class FinanceRBACTests(TijaraAPITestCase):
    FINANCE_PATHS = ("finance/kpis", "finance/report.pdf", "reports/products", "reports/store", "reports/shipping")

    def setUp(self):
        self.owner = self.register("owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.merchant_id = self.owner["merchant"]["id"]
        r = self.client.post(
            "/api/v1/stores", {"name": "Store B", "slug": "store-b"}, format="json", **self.auth(self.owner["token"]),
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.store_b = r.data["id"]

    def _member(self, role, email, store_id=None):
        user = User.objects.create_user(email=email, password="StrongPass!234", full_name=role.title())
        Membership.objects.create(user=user, merchant_id=self.merchant_id, role=role, store_id=store_id)
        r = self.client.post("/api/v1/auth/login", {"email": email, "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["token"]

    def test_viewer_and_order_staff_cannot_read_financial_data(self):
        for role in ("viewer", "order_staff"):
            token = self._member(role, f"{role}-finance@example.com")
            for path in self.FINANCE_PATHS:
                r = self.client.get(f"/api/v1/stores/{self.store_id}/{path}", **self.auth(token))
                self.assertEqual(r.status_code, 403, (role, path, r.data))

    def test_finance_role_can_read_financial_data(self):
        token = self._member("finance", "finance-role@example.com")
        for path in self.FINANCE_PATHS:
            r = self.client.get(f"/api/v1/stores/{self.store_id}/{path}", **self.auth(token))
            self.assertEqual(r.status_code, 200, (path, r.status_code, r.get("Content-Type")))
        r = self.client.get(f"/api/v1/stores/{self.store_id}/finance/report.pdf", **self.auth(token))
        self.assertEqual(r["Content-Type"], "application/pdf")
        self.assertTrue(r.content.startswith(b"%PDF"))

    def test_store_scoped_finance_member_cannot_cross_store_or_billing(self):
        token = self._member("finance", "scoped-finance@example.com", store_id=self.store_id)
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_id}/finance/kpis", **self.auth(token)).status_code, 200)
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_b}/finance/kpis", **self.auth(token)).status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_b}/finance/report.pdf", **self.auth(token)).status_code, 404)
        self.assertEqual(self.client.get("/api/v1/billing/subscription", **self.auth(token)).status_code, 403)

    def test_store_scoped_finance_member_cannot_read_other_store_reports(self):
        token = self._member("finance", "scoped-reports@example.com", store_id=self.store_id)
        for report in ("products", "shipping", "store"):
            own = self.client.get(f"/api/v1/stores/{self.store_id}/reports/{report}", **self.auth(token))
            self.assertEqual(own.status_code, 200, (report, own.data))
            foreign = self.client.get(f"/api/v1/stores/{self.store_b}/reports/{report}", **self.auth(token))
            self.assertEqual(foreign.status_code, 404, (report, foreign.data))
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_b}/reports/unknown", **self.auth(token)).status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_id}/reports/unknown", **self.auth(token)).status_code, 404)
