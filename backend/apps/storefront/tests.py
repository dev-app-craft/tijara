import json

from django.test import override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token

from apps.accounts.models import Membership, Merchant, Store, User
from apps.owner import services as owner_services
from apps.owner.models import Plan
from apps.storefront.models import StoreDomain, StorePage, StorePageVersion
from common.testutils import TijaraAPITestCase


class StorefrontFunnelTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("merchant@example.com", "Merchant", "Store One")
        self.store_id = self.owner["store"]["id"]
        self.token = self.owner["token"]
        self.slug = self.owner["store"]["slug"]
        self.merchant_id = self.owner["merchant"]["id"]

    def headers(self, token=None):
        return self.auth(token or self.token)

    def base(self):
        return f"/api/v1/stores/{self.store_id}/storefront"

    def make_page(self, **kw):
        payload = {"title": "Landing", "slug": "landing", "kind": "landing", "content": {"blocks": [
            {"type": "hero", "props": {"heading": "مرحبا", "subheading": "توصيل 58 ولاية"}},
            {"type": "text", "props": {"html": "<p>نص <strong>مهم</strong></p><script>alert(1)</script>"}},
        ]}}
        payload.update(kw)
        return self.client.post(f"{self.base()}/pages", payload, format="json", **self.headers())

    def publish_owner(self, page_id):
        r = self.client.post(f"{self.base()}/pages/{page_id}/publish", {}, format="json", **self.headers())
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "published")
        return r

    # 1. five templates, switching keeps content/products/pages/settings
    def test_five_templates_switch_preserves_data(self):
        r = self.client.get(f"{self.base()}/design", **self.headers())
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["template"], "modern_store")
        self.assertEqual(len(r.data["templates"]), 5)
        codes = {t["code"] for t in r.data["templates"]}
        self.assertEqual(codes, {"premium_luxury", "modern_minimal", "high_conversion", "modern_store", "hybrid"})

        product = self.create_product(self.token, self.store_id)
        page = self.make_page().data
        before = Store.objects.get(pk=self.store_id).settings
        r = self.client.patch(f"{self.base()}/design", {"template": "premium_luxury", "content": {"announcement_html": "<p>تخفيضات<script>x</script></p>"}}, format="json", **self.headers())
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["template"], "premium_luxury")
        self.assertNotIn("<script", r.data["content"]["announcement_html"])
        self.assertIn("تخفيضات", r.data["content"]["announcement_html"])
        self.assertEqual(Store.objects.get(pk=self.store_id).settings, before)
        self.assertTrue(StorePage.objects.filter(pk=page["id"], store_id=self.store_id).exists())
        r = self.client.get(f"/api/v1/stores/{self.store_id}/products", **self.headers())
        self.assertEqual(r.status_code, 200)
        r = self.client.patch(f"{self.base()}/design", {"template": "unknown"}, format="json", **self.headers())
        self.assertEqual(r.status_code, 400)

    # 2. draft creation and validation at the boundary
    def test_page_draft_versions_and_validation(self):
        r = self.make_page()
        self.assertEqual(r.status_code, 201, r.data)
        page = r.data
        self.assertEqual(page["status"], "draft")
        self.assertEqual(page["published_version"], None)
        self.assertEqual(StorePageVersion.objects.filter(page_id=page["id"]).count(), 1)
        blocks = StorePageVersion.objects.get(page_id=page["id"]).content["blocks"]
        self.assertNotIn("<script", blocks[1]["props"]["html"])

        r = self.client.patch(f"{self.base()}/pages/{page['id']}", {"content": {"blocks": [{"type": "script", "props": {}}]}}, format="json", **self.headers())
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(f"{self.base()}/pages/{page['id']}", {"content": {"blocks": [{"type": "hero", "props": {"evil": "x"}}]}}, format="json", **self.headers())
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(f"{self.base()}/pages/{page['id']}", {"unknown_field": 1}, format="json", **self.headers())
        self.assertEqual(r.status_code, 400)
        r = self.client.post(f"{self.base()}/pages", {"title": "Dup", "slug": "landing"}, format="json", **self.headers())
        self.assertEqual(r.status_code, 400)

        r = self.client.patch(f"{self.base()}/pages/{page['id']}", {"content": {"blocks": [{"type": "heading", "props": {"text": "Second"}}]}}, format="json", **self.headers())
        self.assertEqual(r.status_code, 200)
        self.assertEqual(StorePageVersion.objects.filter(page_id=page["id"]).count(), 2)
        r = self.client.get(f"{self.base()}/pages/{page['id']}/versions", **self.headers())
        self.assertEqual([v["version"] for v in r.data], [2, 1])

    # 3. sanitizer blocks scripts, handlers, dangerous URLs and CSS escapes
    def test_custom_html_css_sanitization(self):
        html = (
            '<div class="ok" onclick="steal()">Hi <a href="javascript:alert(1)">x</a>'
            '<a href="https://example.com" target="_blank">safe</a>'
            '<img src="x" onerror="alert(1)"><img src="https://cdn.example.com/a.png" alt="a">'
            '<iframe src="https://evil.example"></iframe><script>document.cookie</script></div>'
        )
        css = "@import url(https://evil.example/x.css); body{background:url(javascript:alert(1));position:fixed} .x{color:red}"
        r = self.make_page(slug="safe", custom_html=html, custom_css=css)
        self.assertEqual(r.status_code, 201, r.data)
        clean_html = r.data["custom_html"]
        for bad in ("<script", "onclick", "onerror", "javascript:", "<iframe", "document.cookie"):
            self.assertNotIn(bad, clean_html.lower())
        self.assertIn('href="https://example.com"', clean_html)
        self.assertIn('rel="noopener noreferrer"', clean_html)
        self.assertIn('src="https://cdn.example.com/a.png"', clean_html)
        clean_css = r.data["custom_css"]
        self.assertNotIn("@import", clean_css)
        self.assertNotIn("javascript:", clean_css)
        self.assertNotIn("position:fixed", clean_css.replace(" ", ""))
        self.assertIn("color:red", clean_css)
        r = self.make_page(slug="after-script", custom_html="<p>قبل</p><script>x</script><p>بعد</p><style>body{}</style><p>نهاية</p>")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertIn("قبل", r.data["custom_html"])
        self.assertIn("بعد", r.data["custom_html"])
        self.assertIn("نهاية", r.data["custom_html"])
        self.assertNotIn("script", r.data["custom_html"].lower())
        r = self.make_page(slug="big", custom_html="<p>" + "a" * 60000 + "</p>")
        self.assertEqual(r.status_code, 400)

    # 4. publish requires owner approval by default; preview is draft-only; unpublish removes public access
    def test_publish_approval_and_unpublish(self):
        page = self.make_page().data
        # draft is not public
        self.assertEqual(self.client.get(f"/api/v1/storefront/{self.slug}/pages/landing").status_code, 404)

        manager = User.objects.create_user(email="manager@example.com", password="StrongPass!234")
        Membership.objects.create(merchant_id=self.merchant_id, user=manager, role="manager", is_active=True)
        mtoken = Token.objects.create(user=manager).key

        r = self.client.post(f"{self.base()}/pages/{page['id']}/publish", {}, format="json", **self.headers(mtoken))
        self.assertEqual(r.status_code, 202, r.data)
        self.assertTrue(r.data["approval_required"])
        self.assertEqual(self.client.get(f"/api/v1/storefront/{self.slug}/pages/landing").status_code, 404)
        # manager cannot approve own request
        r = self.client.post(f"{self.base()}/pages/{page['id']}/approve-publish", {}, format="json", **self.headers(mtoken))
        self.assertEqual(r.status_code, 403)

        r = self.client.post(f"{self.base()}/pages/{page['id']}/approve-publish", {}, format="json", **self.headers())
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "published")
        r = self.client.get(f"/api/v1/storefront/{self.slug}/pages/landing")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["template"], "modern_store")
        self.assertEqual(r.data["page"]["version"], 1)
        self.assertEqual(len(r.data["blocks"]), 2)
        self.assertNotIn("<script", json.dumps(r.data))

        r = self.client.get(f"/api/v1/storefront/{self.slug}/pages/landing/html")
        self.assertEqual(r.status_code, 200)
        self.assertIn("script-src 'none'", r["Content-Security-Policy"])
        self.assertIn("frame-ancestors 'none'", r["Content-Security-Policy"])
        self.assertIn('dir="rtl"', r.content.decode())
        self.assertNotIn("<script", r.content.decode())

        # manager cannot enable auto-publish; owner can
        self.assertEqual(self.client.patch(f"{self.base()}/design", {"auto_publish": True}, format="json", **self.headers(mtoken)).status_code, 403)
        r = self.client.patch(f"{self.base()}/design", {"auto_publish": True}, format="json", **self.headers())
        self.assertTrue(r.data["auto_publish"])

        # unpublish removes public access, data stays
        r = self.client.post(f"{self.base()}/pages/{page['id']}/unpublish", {}, format="json", **self.headers())
        self.assertEqual(r.data["status"], "unpublished")
        self.assertEqual(self.client.get(f"/api/v1/storefront/{self.slug}/pages/landing").status_code, 404)
        self.assertTrue(StorePage.objects.filter(pk=page["id"]).exists())

    # 5. rollback restores earlier version as a new published version
    def test_version_rollback(self):
        page = self.make_page().data
        self.publish_owner(page["id"])
        r = self.client.patch(f"{self.base()}/pages/{page['id']}", {"content": {"blocks": [{"type": "heading", "props": {"text": "Updated"}}]}}, format="json", **self.headers())
        self.assertEqual(r.status_code, 200)
        self.publish_owner(page["id"])
        self.assertEqual(self.client.get(f"/api/v1/storefront/{self.slug}/pages/landing").data["blocks"][0]["type"], "heading")

        r = self.client.post(f"{self.base()}/pages/{page['id']}/rollback", {"version": 1}, format="json", **self.headers())
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["published_version"], 3)
        public = self.client.get(f"/api/v1/storefront/{self.slug}/pages/landing")
        self.assertEqual(public.data["blocks"][0]["type"], "hero")
        r = self.client.post(f"{self.base()}/pages/{page['id']}/rollback", {"version": 99}, format="json", **self.headers())
        self.assertEqual(r.status_code, 404)

    # 6. RBAC and tenant isolation
    def test_rbac_and_tenant_isolation(self):
        page = self.make_page().data
        viewer = User.objects.create_user(email="viewer@example.com", password="StrongPass!234")
        Membership.objects.create(merchant_id=self.merchant_id, user=viewer, role="viewer", is_active=True)
        vtoken = Token.objects.create(user=viewer).key
        self.assertEqual(self.client.get(f"{self.base()}/pages", **self.headers(vtoken)).status_code, 200)
        self.assertEqual(self.client.post(f"{self.base()}/pages", {"title": "X"}, format="json", **self.headers(vtoken)).status_code, 403)
        self.assertEqual(self.client.patch(f"{self.base()}/pages/{page['id']}", {"title": "Y"}, format="json", **self.headers(vtoken)).status_code, 403)

        other = self.register("other@example.com", "Other", "Other Store")
        r = self.client.get(f"{self.base()}/pages/{page['id']}", **self.headers(other["token"]))
        self.assertEqual(r.status_code, 404)
        r = self.client.post(f"{self.base()}/pages/{page['id']}/publish", {}, format="json", **self.headers(other["token"]))
        self.assertEqual(r.status_code, 404)

    # 7. funnels entitlement gates publishing
    def test_funnels_entitlement_gate(self):
        plan = Plan.objects.create(code="no-funnels", name="No Funnels", price_monthly="0.00", limits={"funnels_enabled": False, "products": 100})
        owner_services.activate_subscription(Merchant.objects.get(pk=self.merchant_id), plan, 1, actor=None, action="test")
        page = self.make_page().data
        r = self.client.post(f"{self.base()}/pages/{page['id']}/publish", {}, format="json", **self.headers())
        self.assertEqual(r.status_code, 402)
        self.assertEqual(r.data["error"]["code"], "feature_not_in_plan")

    # 8. domains, product link and host resolution
    @override_settings(STOREFRONT_BASE_DOMAIN="tijara.dz")
    def test_domains_link_product_and_host_resolution(self):
        product = self.create_product(self.token, self.store_id)
        other = self.register("other2@example.com", "Other2", "Other2 Store")
        other_product = self.create_product(other["token"], other["store"]["id"])
        r = self.make_page(product=other_product["id"])
        self.assertEqual(r.status_code, 400)
        r = self.make_page(slug="promo", product=product["id"], shipping_overrides={"providers": [{"provider": "zr_express", "enabled": True}]})
        self.assertEqual(r.status_code, 201, r.data)
        self.publish_owner(r.data["id"])
        public = self.client.get(f"/api/v1/storefront/{self.slug}/pages/promo")
        self.assertEqual(public.data["link"]["product"]["slug"], product["slug"])
        self.assertEqual(public.data["shipping_overrides"]["providers"][0]["provider"], "zr_express")

        r = self.client.post(f"{self.base()}/domains", {"hostname": "Not A Domain"}, format="json", **self.headers())
        self.assertEqual(r.status_code, 400)
        r = self.client.post(f"{self.base()}/domains", {"hostname": "shop.example.dz"}, format="json", **self.headers())
        self.assertEqual(r.status_code, 201, r.data)
        self.assertIn("dns_record", r.data)
        self.assertIsNone(r.data["verified_at"])
        self.assertEqual(self.client.post(f"{self.base()}/domains", {"hostname": "shop.example.dz"}, format="json", **self.headers()).status_code, 400)
        # unverified domain does not resolve yet
        self.assertEqual(self.client.get("/api/v1/storefront/current", HTTP_HOST="shop.example.dz").status_code, 404)
        domain = StoreDomain.objects.get(hostname="shop.example.dz")
        domain.verified_at = timezone.now()
        domain.save(update_fields=["verified_at"])
        r = self.client.get("/api/v1/storefront/current", HTTP_HOST="shop.example.dz")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["store"]["id"], self.store_id)
        # subdomain first
        r = self.client.get("/api/v1/storefront/current", HTTP_HOST=f"{self.slug}.tijara.dz")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["store"]["slug"], self.slug)
        r = self.client.get(f"{self.base()}/domains", **self.headers())
        self.assertEqual(r.data["subdomain"], f"{self.slug}.tijara.dz")
