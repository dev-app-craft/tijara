from apps.orders.models import Order, OrderItem
from apps.returns.models import RefundRecord, ReturnRequest
from common.testutils import TijaraAPITestCase


class ReturnsIsolationTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("returns-owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.slug = self.owner["store"]["slug"]
        self.token = self.owner["token"]
        self.other = self.register("returns-other@example.com", "Beta", "Beta Store")
        self.other_store = self.other["store"]["id"]
        self.other_token = self.other["token"]
        self.order = self._delivered_order(self.token, self.store_id, self.slug)

    def _delivered_order(self, token, store_id, slug):
        product = self.create_product(token, store_id)
        r = self.client.post(
            f"/api/v1/stores/{store_id}/warehouses", {"name": "Pickup", "is_pickup": True},
            format="json", **self.auth(token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(
            f"/api/v1/stores/{store_id}/warehouses/{r.data['id']}/adjust",
            {"variant_id": product["variants"][0]["id"], "delta": 3}, format="json", **self.auth(token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        cart = self.new_cart(slug)
        self.add_to_cart(slug, cart, product["id"], 1)
        r = self.client.post(f"/api/v1/storefront/{slug}/checkout", self.physical_checkout_payload(cart), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        order = Order.objects.get(pk=r.data["id"])
        Order.objects.filter(pk=order.pk).update(status="delivered")
        OrderItem.objects.filter(order=order).update(status="delivered")
        return order

    def _create_return(self):
        item = OrderItem.objects.get(order=self.order)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/returns",
            {"order_id": self.order.id, "kind": "post_delivery",
             "items": [{"order_item_id": item.id, "quantity": 1}], "reason": "Not as described"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def test_return_cannot_be_created_or_accessed_from_another_store(self):
        item = OrderItem.objects.get(order=self.order)
        r = self.client.post(
            f"/api/v1/stores/{self.other_store}/returns",
            {"order_id": self.order.id, "kind": "post_delivery",
             "items": [{"order_item_id": item.id, "quantity": 1}], "reason": "Cross-store"},
            format="json", **self.auth(self.other_token),
        )
        self.assertEqual(r.status_code, 404, r.data)
        self.assertEqual(ReturnRequest.objects.count(), 0)

        rr = self._create_return()
        rr_id = rr["id"]
        r = self.client.get(f"/api/v1/stores/{self.other_store}/returns", **self.auth(self.other_token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data, [])
        r = self.client.get(f"/api/v1/stores/{self.store_id}/returns/{rr_id}", **self.auth(self.other_token))
        self.assertEqual(r.status_code, 404, r.data)

        item_id = rr["items"][0]["id"]
        cross_store_actions = [
            (f"/api/v1/stores/{self.other_store}/returns/{rr_id}/receive", {}),
            (f"/api/v1/stores/{self.other_store}/returns/{rr_id}/inspect",
             {"items": [{"id": item_id, "inspection_result": "saleable", "restock": True}]}),
            (f"/api/v1/stores/{self.other_store}/returns/{rr_id}/approve", {}),
            (f"/api/v1/stores/{self.other_store}/returns/{rr_id}/reject", {"reason": "Cross-store"}),
            (f"/api/v1/stores/{self.other_store}/returns/{rr_id}/complete", {}),
            (f"/api/v1/stores/{self.other_store}/returns/{rr_id}/exchange",
             {"replacement_items": [{"order_item_id": item.id, "quantity": 1}]}),
            (f"/api/v1/stores/{self.other_store}/returns/{rr_id}/refunds", {"amount": "100.00", "method": "cash"}),
        ]
        for path, payload in cross_store_actions:
            r = self.client.post(path, payload, format="json", **self.auth(self.other_token))
            self.assertEqual(r.status_code, 404, (path, r.data))
        request_after = ReturnRequest.objects.get(pk=rr_id)
        self.assertEqual(request_after.status, "requested")
        self.assertEqual(RefundRecord.objects.count(), 0)

    def test_return_flow_permissions_and_full_lifecycle(self):
        rr = self._create_return()
        rr_id = rr["id"]
        item_id = rr["items"][0]["id"]
        base = f"/api/v1/stores/{self.store_id}/returns/{rr_id}"

        # A store-scoped member of another store cannot act even if they share the merchant.
        r = self.client.post(
            f"/api/v1/stores/{self.other_store}/returns/{rr_id}/refunds", {"amount": "100.00"},
            format="json", **self.auth(self.other_token),
        )
        self.assertEqual(r.status_code, 404)

        r = self.client.post(f"{base}/receive", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "received")
        r = self.client.post(
            f"{base}/inspect", {"items": [{"id": item_id, "inspection_result": "saleable", "restock": True}]},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "inspected")
        r = self.client.post(f"{base}/approve", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "approved")

        order_staff = self._member("order_staff", "staff-returns@example.com")
        r = self.client.post(f"{base}/refunds", {"amount": "100.00", "method": "cash"}, format="json", **self.auth(order_staff))
        self.assertEqual(r.status_code, 403, r.data)
        self.assertEqual(RefundRecord.objects.count(), 0)
        r = self.client.post(f"{base}/refunds", {"amount": "100.00", "method": "cash"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(RefundRecord.objects.filter(store_id=self.store_id, return_request_id=rr_id).count(), 1)

        r = self.client.post(f"{base}/complete", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "completed")
        self.assertEqual(OrderItem.objects.get(order=self.order).status, "returned")

    def _member(self, role, email):
        from apps.accounts.models import Membership, User

        user = User.objects.create_user(email=email, password="StrongPass!234", full_name=role.title())
        Membership.objects.create(user=user, merchant_id=self.owner["merchant"]["id"], role=role)
        r = self.client.post("/api/v1/auth/login", {"email": email, "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["token"]
