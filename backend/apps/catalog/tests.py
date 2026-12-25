from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.accounts.models import Membership, User
from apps.catalog.models import Coupon, DigitalAsset, Product, ProductMedia
from apps.orders.models import DownloadToken, Order
from common.testutils import TijaraAPITestCase


class CatalogAndCheckoutTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.slug = self.owner["store"]["slug"]
        self.token = self.owner["token"]

    def test_pricing_tiers_options_discount_and_coupon_checkout(self):
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products",
            {
                "name": "Hoodie", "kind": "variable", "price": "1000.00", "compare_at_price": "1200.00",
                "discount_percent": "10.00", "status": "active",
                "metadata": {"tiers": [{"min_qty": 3, "price": "900.00"}]},
                "variants_input": [
                    {"name": "Red", "sku": "HOOD-RED", "is_default": True},
                    {"name": "Blue", "sku": "HOOD-BLUE", "price_override": "1100.00"},
                ],
                "options_input": [
                    {"name": "Size", "is_required": True, "values": [
                        {"value": "M", "price_delta": "0.00"}, {"value": "L", "price_delta": "200.00"}
                    ]}
                ],
            },
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        product = r.data
        self.assertEqual(len(product["variants"]), 2)
        red = next(v for v in product["variants"] if v["sku"] == "HOOD-RED")
        l_value = next(v for o in product["options"] for v in o["values"] if v["value"] == "L")

        cart = self.new_cart(self.slug)
        r = self.add_to_cart(self.slug, cart, product["id"], 3, red["id"], [l_value["id"]])
        self.assertEqual(r.status_code, 200, r.data)
        # tier 900 * 0.90 = 810 + option L 200 = 1010; line 3030
        self.assertEqual(r.data["items"][0]["unit_price"], "1010.00")
        self.assertEqual(r.data["subtotal"], "3030.00")

        coupon = Coupon.objects.create(store_id=self.store_id, code="SAVE200", kind="fixed", value=Decimal("200.00"), min_purchase=Decimal("1000.00"), max_uses=1, per_customer_limit=1)
        r = self.client.post(f"/api/v1/storefront/{self.slug}/carts/{cart}/coupon", {"code": "save200"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["total"], "2830.00")

        r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", self.physical_checkout_payload(cart), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["total"], "2830.00")
        self.assertEqual(r.data["payment_status"], "cod_pending")
        self.assertEqual(r.data["stock_status"], "none")
        coupon.refresh_from_db()
        self.assertEqual(coupon.used_count, 1)

        # max_uses=1 reached: same coupon can't be used again
        cart2 = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart2, product["id"], 3, red["id"], [l_value["id"]])
        r = self.client.post(f"/api/v1/storefront/{self.slug}/carts/{cart2}/coupon", {"code": "SAVE200"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["error"]["code"], "pricing_error")

    def test_coupon_per_customer_limit_enforced_at_checkout(self):
        product = self.create_product(self.token, self.store_id, name="Mug", price="500.00")
        Coupon.objects.create(store_id=self.store_id, code="ONCE", kind="fixed", value=Decimal("50.00"), max_uses=10, per_customer_limit=1)
        for i in range(2):
            cart = self.new_cart(self.slug)
            self.add_to_cart(self.slug, cart, product["id"], 1)
            self.client.post(f"/api/v1/storefront/{self.slug}/carts/{cart}/coupon", {"code": "ONCE"}, format="json")
            r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", self.physical_checkout_payload(cart, phone="0550123456"), format="json")
            if i == 0:
                self.assertEqual(r.status_code, 201, r.data)
            else:
                self.assertEqual(r.status_code, 400)
                self.assertEqual(r.data["error"]["code"], "pricing_error")

    def test_cart_rejects_mixed_digital_and_physical(self):
        physical = self.create_product(self.token, self.store_id, name="Physical")
        digital = self.create_product(
            self.token, self.store_id, name="Ebook", kind="digital",
            digital_asset=None,
        )
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{digital['id']}/digital-asset",
            {"file": SimpleUploadedFile("book.pdf", b"%PDF-1.4 sample content", content_type="application/pdf")},
            format="multipart", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        cart = self.new_cart(self.slug)
        self.assertEqual(self.add_to_cart(self.slug, cart, physical["id"]).status_code, 200)
        r = self.add_to_cart(self.slug, cart, digital["id"])
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["error"]["code"], "mixed_cart")

    def test_digital_payment_approval_and_download_lifecycle(self):
        digital = self.create_product(self.token, self.store_id, name="Course", kind="digital", price="2500.00")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{digital['id']}/digital-asset",
            {"file": SimpleUploadedFile("course.pdf", b"%PDF-1.4 private course", content_type="application/pdf")},
            format="multipart", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        cart = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart, digital["id"], 1)
        base = {"cart_token": cart, "customer_name": "Buyer", "phone": "0660112233"}
        r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", base, format="json")
        self.assertEqual(r.status_code, 400)  # email required
        r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", {**base, "email": "buyer@example.com"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        order_id = r.data["id"]
        self.assertEqual(r.data["payment_status"], "pending_verification")
        self.assertEqual(r.data["download_tokens"], [])

        staff = User.objects.create_user(email="staff@example.com", password="StrongPass!234")
        Membership.objects.create(merchant_id=self.owner["merchant"]["id"], user=staff, role="order_staff")
        staff_token = self.client.post("/api/v1/auth/login", {"email": "staff@example.com", "password": "StrongPass!234"}, format="json").data["token"]
        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order_id}/approve-payment", {}, format="json", **self.auth(staff_token))
        self.assertEqual(r.status_code, 403)

        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order_id}/approve-payment", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        raw = r.data["download_token"]
        self.assertIsNone(DownloadToken.objects.filter(token_hash=raw).first())  # raw token is not stored

        d = self.client.get(f"/api/v1/downloads/{raw}")
        self.assertEqual(d.status_code, 200)
        self.assertEqual(b"".join(d.streaming_content), b"%PDF-1.4 private course")
        self.assertEqual(DownloadToken.objects.get(order_id=order_id).download_count, 1)

        # reissue revokes the previous link
        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order_id}/reissue-download", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        new_raw = r.data["download_token"]
        self.assertEqual(self.client.get(f"/api/v1/downloads/{raw}").status_code, 410)
        self.assertEqual(self.client.get(f"/api/v1/downloads/{new_raw}").status_code, 200)

        # limit reached
        tok = DownloadToken.objects.get(order_id=order_id, revoked_at__isnull=True)
        tok.download_count = tok.max_downloads
        tok.save(update_fields=["download_count"])
        r = self.client.get(f"/api/v1/downloads/{new_raw}")
        self.assertEqual(r.status_code, 410)
        self.assertEqual(r.data["error"]["code"], "download_limit_reached")

        # expiry
        tok.download_count = 0
        tok.expires_at = timezone.now() - timezone.timedelta(minutes=1)
        tok.save(update_fields=["download_count", "expires_at"])
        r = self.client.get(f"/api/v1/downloads/{new_raw}")
        self.assertEqual(r.status_code, 410)
        self.assertEqual(r.data["error"]["code"], "download_expired")

    def test_reject_payment_requires_reason_and_blocks_download(self):
        digital = self.create_product(self.token, self.store_id, name="Guide", kind="digital", price="800.00")
        self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{digital['id']}/digital-asset",
            {"file": SimpleUploadedFile("guide.pdf", b"%PDF-1.4 guide", content_type="application/pdf")},
            format="multipart", **self.auth(self.token),
        )
        cart = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart, digital["id"], 1)
        order = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", {"cart_token": cart, "customer_name": "Buyer", "phone": "0660112233", "email": "b@example.com"}, format="json").data
        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order['id']}/reject-payment", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 400)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order['id']}/reject-payment", {"reason": "Receipt unreadable"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["order"]["payment_status"], "rejected")

    def test_video_and_url_media_can_be_added_and_deleted(self):
        product = self.create_product(self.token, self.store_id, name="Clip product")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media",
            {"file": SimpleUploadedFile("clip.mp4", b"\x00\x00\x00\x18ftypmp42" + b"0" * 30, content_type="video/mp4")},
            format="multipart", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["kind"], "video")
        video_id = r.data["id"]
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media",
            {"url": "https://cdn.example.com/demo.mp4", "alt": "Demo"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["kind"], "video")
        self.assertEqual(r.data["url"], "https://cdn.example.com/demo.mp4")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media",
            {"url": "javascript:alert(1)"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 400)
        r = self.client.delete(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media/{video_id}", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 204)
        self.assertFalse(ProductMedia.objects.filter(pk=video_id).exists())

    def test_media_and_digital_uploads_are_validated(self):
        product = self.create_product(self.token, self.store_id, name="P")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media",
            {"file": SimpleUploadedFile("fake.png", b"not really an image", content_type="image/png")},
            format="multipart", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 400)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media",
            {"file": SimpleUploadedFile("real.png", b"\x89PNG\r\n\x1a\n" + b"0" * 30, content_type="image/png")},
            format="multipart", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertTrue(ProductMedia.objects.filter(product_id=product["id"]).exists())

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media",
            {"file": SimpleUploadedFile("clip.mp4", b"\x00\x00\x00\x18ftypmp42" + b"0" * 30, content_type="video/mp4")},
            format="multipart", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["kind"], "video")
        video_id = r.data["id"]

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media",
            {"url": "https://cdn.example.com/demo.mp4", "alt": "Demo clip"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["kind"], "video")
        self.assertEqual(r.data["url"], "https://cdn.example.com/demo.mp4")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media",
            {"url": "javascript:alert(1)"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 400)

        r = self.client.delete(
            f"/api/v1/stores/{self.store_id}/products/{product['id']}/media/{video_id}", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 204)
        self.assertFalse(ProductMedia.objects.filter(pk=video_id).exists())

        digital = self.create_product(self.token, self.store_id, name="D", kind="digital")
        for name, content in [("virus.exe", b"MZ..."), ("evil.pdf", b"not pdf")]:
            r = self.client.post(
                f"/api/v1/stores/{self.store_id}/products/{digital['id']}/digital-asset",
                {"file": SimpleUploadedFile(name, content)},
                format="multipart", **self.auth(self.token),
            )
            self.assertEqual(r.status_code, 400, name)
        self.assertFalse(DigitalAsset.objects.filter(product_id=digital["id"]).exists())

    def test_bundle_and_tenant_isolation(self):
        a = self.create_product(self.token, self.store_id, name="A", price="500.00")
        b = self.create_product(self.token, self.store_id, name="B", price="700.00")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products",
            {"name": "Combo", "kind": "bundle", "price": "1000.00", "status": "active",
             "bundle_items_input": [{"component_id": a["id"], "quantity": 1}, {"component_id": b["id"], "quantity": 2}]},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        bundle = r.data
        self.assertEqual(len(bundle["bundle_items"]), 2)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products",
            {"name": "Nested", "kind": "bundle", "price": "1.00", "bundle_items_input": [{"component_id": bundle["id"], "quantity": 1}]},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 400)

        other = self.register("other@example.com", "Beta", "Beta Store")
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_id}/products/{a['id']}", **self.auth(other["token"])).status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_id}/products", **self.auth(other["token"])).status_code, 404)

    def test_storefront_hides_draft_products(self):
        self.create_product(self.token, self.store_id, name="Live", status="active")
        self.create_product(self.token, self.store_id, name="Draft", status="draft")
        r = self.client.get(f"/api/v1/storefront/{self.slug}")
        self.assertEqual(r.status_code, 200)
        names = [p["name"] for p in r.data["products"]]
        self.assertEqual(names, ["Live"])
        r = self.client.get(f"/api/v1/storefront/{self.slug}/products/draft")
        self.assertEqual(r.status_code, 404)

    def _digital_asset_product(self):
        digital = self.create_product(self.token, self.store_id, name="Course", kind="digital", price="2500.00")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products/{digital['id']}/digital-asset",
            {"file": SimpleUploadedFile("course.pdf", b"%PDF-1.4 private course", content_type="application/pdf")},
            format="multipart", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        return digital

    def _digital_order(self, product):
        cart = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart, product["id"], 1)
        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/checkout",
            {"cart_token": cart, "customer_name": "Buyer", "phone": "0660112233", "email": "buyer@example.com"},
            format="json",
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data["id"]

    def _role_token(self, role, email):
        user = User.objects.create_user(email=email, password="StrongPass!234")
        Membership.objects.create(merchant_id=self.owner["merchant"]["id"], user=user, role=role)
        r = self.client.post("/api/v1/auth/login", {"email": email, "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["token"]

    def test_reissue_download_requires_approved_payment_and_finance_permission(self):
        product = self._digital_asset_product()
        order_id = self._digital_order(product)
        url = f"/api/v1/stores/{self.store_id}/orders/{order_id}/reissue-download"
        r = self.client.post(url, {}, format="json")
        self.assertEqual(r.status_code, 401)
        r = self.client.post(url, {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 400, r.data)
        self.assertEqual(DownloadToken.objects.filter(order_id=order_id).count(), 0)

        for role in ("manager", "order_staff", "inventory_staff", "viewer"):
            token = self._role_token(role, f"{role}-reissue@example.com")
            r = self.client.post(url, {}, format="json", **self.auth(token))
            self.assertEqual(r.status_code, 403, (role, r.data))
        finance_token = self._role_token("finance", "finance-reissue@example.com")
        r = self.client.post(url, {}, format="json", **self.auth(finance_token))
        self.assertEqual(r.status_code, 400, r.data)

        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order_id}/approve-payment", {}, format="json",
            **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        original = r.data["download_token"]
        staff_token = self._role_token("order_staff", "staff-reissue@example.com")
        r = self.client.post(url, {}, format="json", **self.auth(staff_token))
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.client.get(f"/api/v1/downloads/{original}").status_code, 200)

        r = self.client.post(url, {}, format="json", **self.auth(finance_token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.client.get(f"/api/v1/downloads/{original}").status_code, 410)
        self.assertEqual(self.client.get(f"/api/v1/downloads/{r.data['download_token']}").status_code, 200)

    def test_reissue_download_is_store_isolated(self):
        product = self._digital_asset_product()
        order_id = self._digital_order(product)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order_id}/approve-payment", {}, format="json",
            **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        original = r.data["download_token"]
        other = self.register("other-reissue@example.com", "Beta", "Beta Store")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{order_id}/reissue-download", {}, format="json",
            **self.auth(other["token"]),
        )
        self.assertEqual(r.status_code, 404)
        r = self.client.post(
            f"/api/v1/stores/{other['store']['id']}/orders/{order_id}/reissue-download", {}, format="json",
            **self.auth(other["token"]),
        )
        self.assertEqual(r.status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/downloads/{original}").status_code, 200)

    def test_reissue_blocked_for_rejected_or_non_digital_orders(self):
        product = self._digital_asset_product()
        order_id = self._digital_order(product)
        base = f"/api/v1/stores/{self.store_id}/orders/{order_id}"
        r = self.client.post(f"{base}/reject-payment", {"reason": "Invalid receipt"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        r = self.client.post(f"{base}/reissue-download", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 400, r.data)
        self.assertEqual(DownloadToken.objects.filter(order_id=order_id, revoked_at__isnull=True).count(), 0)

        physical = self.create_product(self.token, self.store_id, name="Physical")
        cart = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart, physical["id"], 1)
        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/checkout", self.physical_checkout_payload(cart), format="json"
        )
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/orders/{r.data['id']}/reissue-download", {}, format="json",
            **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 400, r.data)
