from django.core.management import call_command
from rest_framework.test import APITestCase


class TijaraAPITestCase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("load_geo", verbosity=0)

    def register(self, email, merchant_name="Merchant A", store_name="Store A"):
        r = self.client.post(
            "/api/v1/auth/register",
            {
                "email": email, "password": "StrongPass!234", "full_name": email.split("@")[0],
                "merchant_name": merchant_name, "store_name": store_name,
            },
            format="json",
        )
        assert r.status_code == 201, r.data
        return r.data

    def auth(self, token):
        return {"HTTP_AUTHORIZATION": f"Token {token}"}

    def create_product(self, token, store_id, **overrides):
        payload = {
            "name": "Test Product", "kind": "simple", "price": "1000.00", "status": "active",
        }
        payload.update(overrides)
        r = self.client.post(f"/api/v1/stores/{store_id}/products", payload, format="json", **self.auth(token))
        assert r.status_code == 201, r.data
        return r.data

    def new_cart(self, store_slug):
        r = self.client.post(f"/api/v1/storefront/{store_slug}/carts", {}, format="json")
        assert r.status_code == 201, r.data
        return r.data["token"]

    def add_to_cart(self, store_slug, cart_token, product_id, quantity=1, variant_id=None, option_value_ids=None):
        payload = {"product_id": product_id, "quantity": quantity}
        if variant_id:
            payload["variant_id"] = variant_id
        if option_value_ids:
            payload["option_value_ids"] = option_value_ids
        return self.client.post(
            f"/api/v1/storefront/{store_slug}/carts/{cart_token}/items", payload, format="json"
        )

    def physical_checkout_payload(self, cart_token, phone="0550123456", **extra):
        payload = {
            "cart_token": cart_token, "customer_name": "Test Customer", "phone": phone,
            "wilaya_code": "16", "commune_code": "1601", "address": "1 Rue Test, Alger",
            "delivery_method": "home",
        }
        payload.update(extra)
        return payload
