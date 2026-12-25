from apps.accounts.models import Membership, User
from apps.crm.models import Customer, Review
from apps.orders.models import Order, OrderItem
from common.testutils import TijaraAPITestCase


class CrmIsolationTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("crm-owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.slug = self.owner["store"]["slug"]
        self.token = self.owner["token"]
        self.other = self.register("crm-other@example.com", "Beta", "Beta Store")
        self.other_store = self.other["store"]["id"]
        self.other_token = self.other["token"]

    def _customer(self, token, store_id, name, phone):
        r = self.client.post(
            f"/api/v1/stores/{store_id}/customers", {"name": name, "phone": phone}, format="json",
            **self.auth(token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def _member(self, role, email):
        user = User.objects.create_user(email=email, password="StrongPass!234", full_name=role.title())
        Membership.objects.create(user=user, merchant_id=self.owner["merchant"]["id"], role=role)
        r = self.client.post("/api/v1/auth/login", {"email": email, "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["token"]

    def _delivered_order(self):
        product = self.create_product(self.token, self.store_id)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/warehouses", {"name": "Pickup", "is_pickup": True},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/warehouses/{r.data['id']}/adjust",
            {"variant_id": product["variants"][0]["id"], "delta": 3}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        cart = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart, product["id"], 1)
        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/checkout", self.physical_checkout_payload(cart), format="json"
        )
        self.assertEqual(r.status_code, 201, r.data)
        order = Order.objects.get(pk=r.data["id"])
        Order.objects.filter(pk=order.pk).update(status="delivered")
        OrderItem.objects.filter(order=order).update(status="delivered")
        return order, OrderItem.objects.get(order=order)

    def test_customers_and_merges_are_store_scoped(self):
        alpha = self._customer(self.token, self.store_id, "Alpha Buyer", "0550000011")
        beta = self._customer(self.other_token, self.other_store, "Beta Buyer", "0550000011")

        r = self.client.get(f"/api/v1/stores/{self.other_store}/customers", **self.auth(self.other_token))
        self.assertEqual(r.status_code, 200, r.data)
        ids = {c["id"] for c in r.data["results"]}
        self.assertEqual(ids, {beta["id"]})

        r = self.client.get(f"/api/v1/stores/{self.store_id}/customers/{beta['id']}", **self.auth(self.token))
        self.assertEqual(r.status_code, 404, r.data)
        for path, token in (
            (f"/api/v1/stores/{self.store_id}/customers/{beta['id']}", self.token),
            (f"/api/v1/stores/{self.other_store}/customers/{alpha['id']}", self.token),
        ):
            r = self.client.patch(path, {"name": "Hijacked"}, format="json", **self.auth(token))
            self.assertEqual(r.status_code, 404, (path, r.data))
        self.assertEqual(Customer.objects.get(pk=beta["id"]).name, "Beta Buyer")
        self.assertEqual(Customer.objects.get(pk=alpha["id"]).name, "Alpha Buyer")

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/customers/{alpha['id']}/merge",
            {"target_id": beta["id"]}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 404, r.data)
        r = self.client.post(
            f"/api/v1/stores/{self.other_store}/customers/{beta['id']}/merge",
            {"target_id": alpha["id"]}, format="json", **self.auth(self.other_token),
        )
        self.assertEqual(r.status_code, 404, r.data)
        self.assertEqual(Customer.objects.filter(pk__in=[alpha["id"], beta["id"]]).count(), 2)

        merge_target = self._customer(self.token, self.store_id, "Alpha Target", "0550000022")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/customers/{alpha['id']}/merge",
            {"target_id": merge_target["id"]}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["customer"]["id"], merge_target["id"])

    def test_reviews_cannot_cross_stores_and_respect_permissions(self):
        order, item = self._delivered_order()
        r = self.client.post(
            f"/api/v1/stores/{self.other_store}/reviews",
            {"order_item_id": item.id, "rating": 5, "comment": "Cross-store review"}, format="json",
            **self.auth(self.other_token),
        )
        self.assertEqual(r.status_code, 404, r.data)
        self.assertEqual(Review.objects.count(), 0)

        viewer = self._member("viewer", "viewer-crm@example.com")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/reviews",
            {"order_item_id": item.id, "rating": 5, "comment": "No write permission"}, format="json",
            **self.auth(viewer),
        )
        self.assertEqual(r.status_code, 403, r.data)
        self.assertEqual(Review.objects.count(), 0)

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/reviews",
            {"order_item_id": item.id, "rating": 5, "comment": "Great product"}, format="json",
            **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        review_id = r.data["id"]

        r = self.client.get(f"/api/v1/stores/{self.other_store}/reviews", **self.auth(self.other_token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["results"], [])

        r = self.client.post(
            f"/api/v1/stores/{self.other_store}/reviews/{review_id}/moderate",
            {"decision": "approved"}, format="json", **self.auth(self.other_token),
        )
        self.assertEqual(r.status_code, 404, r.data)
        self.assertEqual(Review.objects.get(pk=review_id).status, "pending")

        staff = self._member("order_staff", "staff-crm@example.com")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/reviews/{review_id}/moderate",
            {"decision": "approved"}, format="json", **self.auth(staff),
        )
        self.assertEqual(r.status_code, 403, r.data)
        self.assertEqual(Review.objects.get(pk=review_id).status, "pending")

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/reviews/{review_id}/moderate",
            {"decision": "approved"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(Review.objects.get(pk=review_id).status, "approved")
