import time

from apps.funnels.models import Funnel, FunnelVisit
from apps.orders.models import Order
from common.testutils import TijaraAPITestCase


BLOCKS = [
    {"type": "hero", "props": {"heading": "عرض خاص", "subheading": "توصيل لكل الولايات"}},
    {"type": "video", "props": {"url": "https://example.com/demo.mp4", "poster": "https://example.com/poster.jpg", "autoplay": True}},
    {"type": "slider", "props": {"images": [{"url": "https://example.com/1.jpg"}, {"url": "https://example.com/2.jpg"}], "interval": 3}},
    {"type": "countdown", "props": {"ends_at": "2027-01-01T00:00:00Z", "label": "ينتهي العرض"}},
    {"type": "price", "props": {"price": 2500, "compare_at_price": 3500, "currency": "DZD"}},
    {"type": "form", "props": {"title": "اطلب الآن", "fields": [{"name": "full_name", "label": "الاسم", "type": "text", "required": True}]}},
    {"type": "button", "props": {"label": "اشترِ الآن", "href": "#form", "style": "primary"}},
]


class FunnelApiTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("funnels@example.com", "Merchant", "Funnel Store")
        self.store_id = self.owner["store"]["id"]
        self.token = self.owner["token"]
        self.slug = self.owner["store"]["slug"]
        self.product = self.create_product(self.token, self.store_id, name="ساعة ذكية", price="2500.00")
        self.other_product = self.create_product(self.token, self.store_id, name="حزام إضافي", price="500.00")

    def base(self):
        return f"/api/v1/stores/{self.store_id}/funnels"

    def create_funnel(self, **overrides):
        payload = {
            "title": "فانل الساعة",
            "slug": "watch-offer",
            "product": self.product["id"],
            "sales_config": {
                "pricing": {"mode": "custom", "price": 2500, "compare_at_price": 3500},
                "offers": [
                    {"title": "1 قطعة", "quantity": 1, "price": 2500, "is_default": True},
                    {"title": "2 قطع", "quantity": 2, "price": 4500, "badge": "الأكثر طلباً", "free_shipping": True},
                ],
                "cross_sell_product_id": self.other_product["id"],
                "exit_intent": {"enabled": True, "title": "انتظر!", "discount_percent": 10, "coupon_code": "STAY10"},
                "shipping": {"mode": "custom", "cost": 400, "home_cost": 500, "stopdesk_cost": 350, "free_threshold": 5000},
            },
            "page_config": {
                "meta_pixel": {"id": "123456"},
                "tiktok_pixel": {"id": "TT123"},
                "ga4": {"measurement_id": "G-TEST"},
                "google_sheets": {"enabled": True, "sheet_url": "https://docs.google.com/spreadsheets/d/test"},
                "spam_protection": {"honeypot": True, "min_seconds": 3, "rate_limit_per_minute": 20},
                "seo": {"title": "فانل الساعة", "description": "وصف", "og_image": "https://example.com/og.jpg"},
            },
            "blocks": BLOCKS,
            "thank_you_blocks": [{"type": "text", "props": {"html": "<p>شكراً لطلبك</p>"}}],
        }
        payload.update(overrides)
        return self.client.post(self.base(), payload, format="json", **self.auth(self.token))

    def test_crud_and_stats(self):
        r = self.create_funnel()
        self.assertEqual(r.status_code, 201, r.data)
        funnel_id = r.data["id"]
        self.assertEqual(r.data["status"], "draft")
        self.assertEqual(r.data["slug"], "watch-offer")
        self.assertEqual(r.data["visits_count"], 0)
        self.assertEqual(r.data["orders_count"], 0)
        self.assertEqual(r.data["confirmed_orders_count"], 0)
        self.assertEqual(r.data["conversion_rate"], 0.0)
        self.assertEqual(r.data["product"]["name"], "ساعة ذكية")
        self.assertEqual(len(r.data["blocks"]), len(BLOCKS))
        self.assertEqual(r.data["sales_config"]["offers"][1]["badge"], "الأكثر طلباً")
        self.assertEqual(r.data["page_config"]["seo"]["title"], "فانل الساعة")
        self.assertEqual(r.data["public_path"], f"/s/{self.slug}/p/watch-offer")

        listing = self.client.get(self.base(), **self.auth(self.token))
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.data), 1)

        search = self.client.get(f"{self.base()}?search=الساعة", **self.auth(self.token))
        self.assertEqual(len(search.data), 1)
        search_none = self.client.get(f"{self.base()}?search=لا-يوجد", **self.auth(self.token))
        self.assertEqual(len(search_none.data), 0)

        patch = self.client.patch(
            f"{self.base()}/{funnel_id}",
            {"title": "فانل محدّث", "sales_config": {"pricing": {"mode": "product"}}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(patch.status_code, 200, patch.data)
        self.assertEqual(patch.data["title"], "فانل محدّث")
        self.assertEqual(patch.data["sales_config"], {"pricing": {"mode": "product", "price": None, "compare_at_price": None, "note": ""}})

        delete = self.client.delete(f"{self.base()}/{funnel_id}", **self.auth(self.token))
        self.assertEqual(delete.status_code, 204)
        self.assertFalse(Funnel.objects.filter(pk=funnel_id).exists())

    def test_validation_and_slug_uniqueness(self):
        first = self.create_funnel()
        self.assertEqual(first.status_code, 201, first.data)
        duplicate = self.create_funnel()
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("slug", duplicate.data["error"]["details"])

        unknown = self.create_funnel(slug="other", unexpected=1)
        self.assertEqual(unknown.status_code, 400)

        bad_sales = self.create_funnel(slug="bad-sales", sales_config={"pricing": {"mode": "custom", "price": -5}})
        self.assertEqual(bad_sales.status_code, 400)
        self.assertIn("sales_config.pricing.price", bad_sales.data["error"]["details"])

        bad_cross = self.create_funnel(slug="bad-cross", sales_config={"cross_sell_product_id": 999999})
        self.assertEqual(bad_cross.status_code, 400)
        self.assertIn("sales_config.cross_sell_product_id", bad_cross.data["error"]["details"])

        bad_block = self.create_funnel(slug="bad-block", blocks=[{"type": "video", "props": {"url": "javascript:alert(1)"}}])
        self.assertEqual(bad_block.status_code, 400)

        bad_title = self.create_funnel(slug="no-title", title="")
        self.assertEqual(bad_title.status_code, 400)
        self.assertIn("title", bad_title.data["error"]["details"])

        auto_slug = self.client.post(self.base(), {"title": "New Funnel"}, format="json", **self.auth(self.token))
        self.assertEqual(auto_slug.status_code, 201, auto_slug.data)
        self.assertEqual(auto_slug.data["slug"], "new-funnel")

    def test_publish_public_view_and_visit_tracking(self):
        draft = self.create_funnel().data
        public_url = f"/api/v1/storefront/{self.slug}/funnels/{draft['slug']}"
        self.assertEqual(self.client.get(public_url).status_code, 404)

        empty = self.create_funnel(slug="empty-blocks", blocks=[])
        self.assertEqual(self.client.post(f"{self.base()}/{empty.data['id']}/publish", {}, format="json", **self.auth(self.token)).status_code, 400)

        published = self.client.post(f"{self.base()}/{draft['id']}/publish", {}, format="json", **self.auth(self.token))
        self.assertEqual(published.status_code, 200, published.data)
        self.assertEqual(published.data["status"], "published")
        self.assertIsNotNone(published.data["published_at"])

        r = self.client.get(public_url, HTTP_X_VISITOR_ID="visitor-1")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["title"], "فانل الساعة")
        self.assertNotIn("google_sheets", r.data["page_config"])
        self.assertEqual(r.data["page_config"]["meta_pixel"]["id"], "123456")
        self.assertEqual([b["type"] for b in r.data["blocks"]], [b["type"] for b in BLOCKS])
        self.assertTrue(r.data["visit_recorded"])

        again = self.client.get(public_url, HTTP_X_VISITOR_ID="visitor-1")
        self.assertFalse(again.data["visit_recorded"])
        visit = self.client.post(f"{public_url}/visit", {}, format="json", HTTP_X_VISITOR_ID="visitor-2")
        self.assertEqual(visit.status_code, 201)
        self.assertTrue(visit.data["recorded"])
        self.assertEqual(visit.data["visits_count"], 2)
        self.assertEqual(FunnelVisit.objects.filter(funnel_id=draft["id"]).count(), 2)

        detail = self.client.get(f"{self.base()}/{draft['id']}", **self.auth(self.token))
        self.assertEqual(detail.data["visits_count"], 2)

        unpublish = self.client.post(f"{self.base()}/{draft['id']}/unpublish", {}, format="json", **self.auth(self.token))
        self.assertEqual(unpublish.status_code, 200)
        self.assertEqual(unpublish.data["status"], "draft")
        self.assertEqual(self.client.get(public_url).status_code, 404)

    def test_order_attribution_updates_real_stats(self):
        funnel = self.create_funnel(slug="order-funnel").data
        self.client.post(f"{self.base()}/{funnel['id']}/publish", {}, format="json", **self.auth(self.token))
        self.client.get(f"/api/v1/storefront/{self.slug}/funnels/order-funnel", HTTP_X_VISITOR_ID="v1")

        cart_token = self.new_cart(self.slug)
        add = self.add_to_cart(self.slug, cart_token, self.product["id"])
        self.assertEqual(add.status_code, 200, add.data)
        payload = self.physical_checkout_payload(cart_token, funnel_slug="order-funnel")
        checkout = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", payload, format="json")
        self.assertEqual(checkout.status_code, 201, checkout.data)
        order = Order.objects.get(pk=checkout.data["id"])
        self.assertEqual(order.funnel_id, funnel["id"])

        detail = self.client.get(f"{self.base()}/{funnel['id']}", **self.auth(self.token)).data
        self.assertEqual(detail["orders_count"], 1)
        self.assertEqual(detail["confirmed_orders_count"], 0)
        self.assertEqual(detail["conversion_rate"], 100.0)

        order.status = "confirmed"
        order.save(update_fields=["status"])
        detail = self.client.get(f"{self.base()}/{funnel['id']}", **self.auth(self.token)).data
        self.assertEqual(detail["confirmed_orders_count"], 1)

        bad = self.physical_checkout_payload(cart_token, funnel_slug="missing-funnel")
        self.assertEqual(self.client.post(f"/api/v1/storefront/{self.slug}/checkout", bad, format="json").status_code, 400)

    def test_access_control_and_cross_store_isolation(self):
        funnel = self.create_funnel().data
        other = self.register("other@example.com", "Other", "Other Store")
        r = self.client.get(self.base(), **self.auth(other["token"]))
        self.assertIn(r.status_code, (403, 404))
        r = self.client.get(f"{self.base()}/{funnel['id']}", **self.auth(other["token"]))
        self.assertIn(r.status_code, (403, 404))
        self.assertEqual(self.client.get(self.base()).status_code, 401)

    def test_public_funnel_order_endpoint(self):
        funnel = self.create_funnel(slug="direct-order").data
        self.client.post(f"{self.base()}/{funnel['id']}/publish", {}, format="json", **self.auth(self.token))
        url = f"/api/v1/storefront/{self.slug}/funnels/direct-order/order"
        visit = self.client.post(
            f"/api/v1/storefront/{self.slug}/funnels/direct-order/visit", {}, format="json", HTTP_X_VISITOR_ID="order-visitor"
        )
        self.assertEqual(visit.data["visits_count"], 1)
        payload = {
            "customer_name": "Test Customer", "phone": "0550123456", "wilaya_code": "16",
            "commune_code": "1601", "address": "1 Rue Test, Alger", "delivery_method": "home", "quantity": 1,
            "form_opened_at": time.time() - 10,
        }
        r = self.client.post(url, payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["funnel_slug"], "direct-order")
        order = Order.objects.get(pk=r.data["id"])
        self.assertEqual(order.funnel_id, funnel["id"])
        self.assertEqual(order.items.count(), 1)

        detail = self.client.get(f"{self.base()}/{funnel['id']}", **self.auth(self.token)).data
        self.assertEqual(detail["orders_count"], 1)
        self.assertEqual(detail["conversion_rate"], 100.0)

        spam = self.client.post(url, {**payload, "website": "http://spam.example"}, format="json")
        self.assertEqual(spam.status_code, 400)
        bad = self.client.post(url, {**payload, "phone": "12"}, format="json")
        self.assertEqual(bad.status_code, 400)
        unknown = self.client.post(url, {**payload, "foo": "bar"}, format="json")
        self.assertEqual(unknown.status_code, 400)

        self.client.post(f"{self.base()}/{funnel['id']}/unpublish", {}, format="json", **self.auth(self.token))
        self.assertEqual(self.client.post(url, payload, format="json").status_code, 404)

    def test_order_pushes_row_to_google_sheets_non_blocking(self):
        from unittest import mock

        funnel = self.create_funnel(slug="sheet-funnel", page_config={
            "google_sheets": {"enabled": True, "webhook_url": "https://script.google.com/macros/s/demo/exec"},
        }).data
        self.client.post(f"{self.base()}/{funnel['id']}/publish", {}, format="json", **self.auth(self.token))
        url = f"/api/v1/storefront/{self.slug}/funnels/sheet-funnel/order"
        payload = {
            "customer_name": "Sheet Customer", "phone": "0550123456", "wilaya_code": "16",
            "commune_code": "1601", "address": "1 Rue Test, Alger", "delivery_method": "home", "quantity": 1,
            "form_opened_at": time.time() - 10,
        }

        class _SyncThread:
            def __init__(self, target=None, args=(), daemon=None, **kwargs):
                self._target, self._args = target, args

            def start(self):
                self._target(*self._args)

        response = mock.Mock(status_code=200)
        with mock.patch("apps.orders.sheets.threading.Thread", _SyncThread), \
                mock.patch("apps.orders.sheets.requests.post", return_value=response) as post, \
                self.captureOnCommitCallbacks(execute=True):
            r = self.client.post(url, payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        post.assert_called_once()
        self.assertEqual(post.call_args.args[0], "https://script.google.com/macros/s/demo/exec")
        self.assertEqual(post.call_args.kwargs["timeout"], 3)
        row = post.call_args.kwargs["json"]
        self.assertEqual(row["currency"], "DZD")
        self.assertEqual(row["funnel_slug"], "sheet-funnel")
        order = Order.objects.get(pk=r.data["id"])
        self.assertEqual(order.sheets_sync_status, "sent")

        with mock.patch("apps.orders.sheets.threading.Thread", _SyncThread), \
                mock.patch("apps.orders.sheets.requests.post", side_effect=RuntimeError("boom")), \
                self.captureOnCommitCallbacks(execute=True):
            r2 = self.client.post(url, payload, format="json")
        self.assertEqual(r2.status_code, 201, r2.data)
        order2 = Order.objects.get(pk=r2.data["id"])
        self.assertEqual(order2.sheets_sync_status, "failed")
        self.assertIn("boom", order2.sheets_sync_error)

    def test_theme_custom_css_and_visual_blocks(self):
        blocks = [
            {"type": "ticker", "props": {"items": ["دفع عند الاستلام", "توصيل 58 ولاية"]}},
            {
                "type": "custom_html",
                "props": {
                    "html": '<div onclick="alert(1)">مرحبا<script>alert(1)</script></div>',
                    "css": "body{color:red} @import url('https://evil.example/x.css'); width: expression(alert(1));",
                },
            },
            {"type": "gallery", "props": {"title": "صور المنتج", "columns": 2, "images": [{"url": "https://example.com/a.jpg"}]}},
            {"type": "benefits", "props": {"title": "المميزات", "items": [{"title": "بطارية", "description": "تدوم طويلاً", "icon": "battery"}]}},
            {"type": "testimonials", "props": {"title": "آراء العملاء", "items": [{"name": "أمين", "text": "جودة ممتازة", "rating": 5}]}},
            {"type": "faq", "props": {"title": "أسئلة شائعة", "items": [{"question": "هل الدفع عند الاستلام؟", "answer": "نعم"}]}},
            {"type": "trust_badges", "props": {"items": [{"title": "الدفع عند الاستلام", "description": "ادفع عند الباب"}]}},
        ]
        r = self.create_funnel(
            slug="visual-offer",
            blocks=blocks,
            theme_config={
                "primary_color": "#4338CA", "cta_color": "#F97316", "bg_color": "#FFFFFF",
                "text_color": "#0F172A", "font_family": "cairo", "radius": "lg",
                "sticky_cta": True, "header_footer": True, "announcement_text": "توصيل لجميع الولايات",
            },
            custom_css=".funnel-scope{--x:1} @import url('https://evil.example/x.css'); behavior: expression(alert(1));",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["theme_config"]["font_family"], "cairo")
        self.assertNotIn("@import", r.data["custom_css"])
        self.assertNotIn("expression", r.data["custom_css"])
        self.assertIn("funnel-scope", r.data["custom_css"])
        html = r.data["blocks"][1]["props"]["html"]
        self.assertNotIn("<script", html)
        self.assertNotIn("onclick", html)
        self.assertIn("مرحبا", html)
        block_css = r.data["blocks"][1]["props"]["css"]
        self.assertNotIn("@import", block_css)
        self.assertNotIn("expression", block_css)

        bad = self.create_funnel(slug="bad-color", theme_config={"primary_color": "red;}"})
        self.assertEqual(bad.status_code, 400)
        unknown = self.create_funnel(slug="bad-key", theme_config={"evil": "#000000"})
        self.assertEqual(unknown.status_code, 400)

        self.client.post(f"{self.base()}/{r.data['id']}/publish", {}, format="json", **self.auth(self.token))
        public = self.client.get(f"/api/v1/storefront/{self.slug}/funnels/visual-offer")
        self.assertEqual(public.status_code, 200, public.data)
        self.assertEqual(public.data["theme_config"]["cta_color"], "#F97316")
        self.assertIn("funnel-scope", public.data["custom_css"])

    def _published(self, slug="ship-offer"):
        funnel = self.create_funnel(slug=slug).data
        self.client.post(f"{self.base()}/{funnel['id']}/publish", {}, format="json", **self.auth(self.token))
        return funnel

    def test_funnel_shipping_and_offer_applied_to_order(self):
        funnel = self._published()
        url = f"/api/v1/storefront/{self.slug}/funnels/ship-offer/order"
        payload = {
            "customer_name": "Test Customer", "phone": "0550123456", "wilaya_code": "16",
            "commune_code": "1601", "address": "1 Rue Test, Alger", "delivery_method": "home", "quantity": 1,
            "form_opened_at": time.time() - 10,
        }
        home = self.client.post(url, payload, format="json")
        self.assertEqual(home.status_code, 201, home.data)
        order = Order.objects.get(pk=home.data["id"])
        self.assertEqual(str(order.subtotal), "2500.00")
        self.assertEqual(str(order.shipping_total), "500.00")
        self.assertEqual(str(order.total), "3000.00")
        self.assertEqual(home.data["shipping_total"], "500.00")

        stopdesk = self.client.post(url, {**payload, "delivery_method": "stopdesk"}, format="json")
        self.assertEqual(stopdesk.status_code, 201, stopdesk.data)
        self.assertEqual(str(Order.objects.get(pk=stopdesk.data["id"]).shipping_total), "350.00")

        offer = self.client.post(url, {**payload, "offer_index": 1}, format="json")
        self.assertEqual(offer.status_code, 201, offer.data)
        offer_order = Order.objects.get(pk=offer.data["id"])
        self.assertEqual(str(offer_order.subtotal), "4500.00")
        self.assertEqual(str(offer_order.shipping_total), "0.00")
        self.assertEqual(str(offer_order.total), "4500.00")
        self.assertEqual(offer_order.items.count(), 1)
        self.assertIn("2 قطع", offer_order.items.first().name_snapshot)

        bad_offer = self.client.post(url, {**payload, "offer_index": 9}, format="json")
        self.assertEqual(bad_offer.status_code, 400)

        sales = dict(funnel["sales_config"])
        sales["shipping"] = {**sales["shipping"], "free_threshold": 2000}
        patch = self.client.patch(f"{self.base()}/{funnel['id']}", {"sales_config": sales}, format="json", **self.auth(self.token))
        self.assertEqual(patch.status_code, 200, patch.data)
        free = self.client.post(url, payload, format="json")
        self.assertEqual(free.status_code, 201, free.data)
        self.assertEqual(str(Order.objects.get(pk=free.data["id"]).shipping_total), "0.00")

        listing = self.client.get(f"/api/v1/stores/{self.store_id}/orders", **self.auth(self.token))
        self.assertEqual(listing.status_code, 200, listing.data)
        rows = listing.data["results"] if isinstance(listing.data, dict) else listing.data
        self.assertTrue(any(row.get("funnel_title") == "فانل الساعة" and row.get("funnel_slug") == "ship-offer" for row in rows))

    def test_spam_min_seconds_and_rate_limit(self):
        funnel = self._published(slug="spam-funnel")
        sales = dict(funnel["sales_config"])
        patch = self.client.patch(
            f"{self.base()}/{funnel['id']}",
            {"page_config": {**funnel["page_config"], "spam_protection": {"honeypot": True, "min_seconds": 3, "rate_limit_per_minute": 1}}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(patch.status_code, 200, patch.data)
        url = f"/api/v1/storefront/{self.slug}/funnels/spam-funnel/order"
        base = {
            "customer_name": "Test Customer", "phone": "0550123456", "wilaya_code": "16",
            "commune_code": "1601", "address": "1 Rue Test, Alger", "delivery_method": "home", "quantity": 1,
        }
        missing = self.client.post(url, base, format="json")
        self.assertEqual(missing.status_code, 400)
        self.assertIn("form_opened_at", missing.data["error"]["details"])

        too_fast = self.client.post(url, {**base, "form_opened_at": time.time()}, format="json")
        self.assertEqual(too_fast.status_code, 400)
        self.assertIn("non_field_errors", too_fast.data["error"]["details"])

        ok = self.client.post(url, {**base, "form_opened_at": time.time() - 5}, format="json")
        self.assertEqual(ok.status_code, 201, ok.data)
        throttled = self.client.post(url, {**base, "form_opened_at": time.time() - 5}, format="json")
        self.assertEqual(throttled.status_code, 429, throttled.data)

    def test_preview_owner_can_see_draft_without_recording_visit(self):
        draft = self.create_funnel(slug="draft-preview").data
        url = f"/api/v1/storefront/{self.slug}/funnels/draft-preview"
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.get(f"{url}?preview=1").status_code, 404)

        preview = self.client.get(f"{url}?preview=1", **self.auth(self.token))
        self.assertEqual(preview.status_code, 200, preview.data)
        self.assertTrue(preview.data["preview"])
        self.assertFalse(preview.data["visit_recorded"])
        self.assertEqual(Funnel.objects.get(pk=draft["id"]).visits_count, 0)
        self.assertEqual(FunnelVisit.objects.filter(funnel_id=draft["id"]).count(), 0)

        visit = self.client.post(f"{url}/visit?preview=1", {}, format="json", **self.auth(self.token))
        self.assertEqual(visit.status_code, 200)
        self.assertFalse(visit.data["recorded"])
        self.assertEqual(FunnelVisit.objects.filter(funnel_id=draft["id"]).count(), 0)

        other = self.register("preview-other@example.com", "Other", "Other Store")
        self.assertEqual(self.client.get(f"{url}?preview=1", **self.auth(other["token"])).status_code, 404)

        self.client.post(f"{self.base()}/{draft['id']}/publish", {}, format="json", **self.auth(self.token))
        published_preview = self.client.get(f"{url}?preview=1", HTTP_X_VISITOR_ID="pv1", **self.auth(self.token))
        self.assertEqual(published_preview.status_code, 200)
        self.assertFalse(published_preview.data["visit_recorded"])
        self.assertEqual(FunnelVisit.objects.filter(funnel_id=draft["id"]).count(), 0)

        real = self.client.get(url, HTTP_X_VISITOR_ID="pv1")
        self.assertTrue(real.data["visit_recorded"])
        self.assertEqual(FunnelVisit.objects.filter(funnel_id=draft["id"]).count(), 1)
