import json
from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.authtoken.models import Token

from apps.accounts.models import Membership, Merchant, User
from apps.catalog.models import Product
from apps.orders.models import Order
from apps.owner import services
from apps.owner.models import (
    ActivationCode, OwnerMembership, OwnerTotp, PaymentRequest, Plan, SecurityEvent, SecurityIncident, Subscription,
)
from common.testutils import TijaraAPITestCase

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


class OwnerBillingTests(TijaraAPITestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.super_user = User.objects.create_user(email="root@tijara.dz", password="StrongPass!234", full_name="Root")
        _, cls.super_totp = services.provision_owner(cls.super_user, "super_admin")
        cls.finance_user = User.objects.create_user(email="finance@tijara.dz", password="StrongPass!234", full_name="Fin")
        _, cls.finance_totp = services.provision_owner(cls.finance_user, "finance_admin")
        cls.support_user = User.objects.create_user(email="support@tijara.dz", password="StrongPass!234", full_name="Sup")
        _, cls.support_totp = services.provision_owner(cls.support_user, "support_admin")
        cls.analytics_user = User.objects.create_user(email="analytics@tijara.dz", password="StrongPass!234", full_name="Ana")
        _, cls.analytics_totp = services.provision_owner(cls.analytics_user, "analytics_admin")
        cls.starter = Plan.objects.create(code="starter", name="Starter", price_monthly="1500.00", limits={
            "stores": 1, "staff": 1, "products": 1, "orders_monthly": 2, "funnels": 1, "mcp_enabled": False,
        })
        cls.pro = Plan.objects.create(code="pro", name="Pro", price_monthly="4000.00", limits={
            "stores": 3, "staff": 10, "products": 1000, "orders_monthly": 1000, "funnels": 10, "mcp_enabled": True,
        })

    def setUp(self):
        self.merchant_owner = self.register("shop@example.com", "Shop", "Shop Store")
        self.store_id = self.merchant_owner["store"]["id"]
        self.merchant_id = self.merchant_owner["merchant"]["id"]
        self.token = self.merchant_owner["token"]

    def owner_headers(self, email, totp, password="StrongPass!234"):
        r = self.client.post("/api/owner/v1/auth/login", {"email": email, "password": password}, format="json")
        assert r.status_code == 200, r.data
        raw = r.data["owner_token"]
        code = services.totp_code(totp.secret)
        r = self.client.post("/api/owner/v1/auth/mfa", {"code": code}, format="json", HTTP_X_OWNER_TOKEN=raw)
        assert r.status_code == 200, r.data
        return {"HTTP_X_OWNER_TOKEN": raw}

    def submit_payment(self, reference, plan_code="starter", months=1, receipt=PNG_BYTES, amount="1500.00"):
        payload = {"plan_code": plan_code, "duration_months": months, "reference": reference, "amount": amount}
        if receipt is not None:
            payload["receipt"] = SimpleUploadedFile("receipt.png", receipt, content_type="image/png")
        return self.client.post("/api/v1/billing/payment-requests", payload, format="multipart", **self.auth(self.token))

    # 1. owner auth + MFA
    def test_owner_auth_mfa_and_logout(self):
        r = self.client.post("/api/owner/v1/auth/login", {"email": "root@tijara.dz", "password": "wrong"}, format="json")
        self.assertEqual(r.status_code, 401)
        r = self.client.post("/api/owner/v1/auth/login", {"email": "shop@example.com", "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 401)

        r = self.client.post("/api/owner/v1/auth/login", {"email": "root@tijara.dz", "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["mfa_required"])
        raw = r.data["owner_token"]

        # unverified session cannot call owner APIs
        r = self.client.get("/api/owner/v1/me", HTTP_X_OWNER_TOKEN=raw)
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["error"]["code"], "mfa_required")

        r = self.client.post("/api/owner/v1/auth/mfa", {"code": "000000"}, format="json", HTTP_X_OWNER_TOKEN=raw)
        self.assertEqual(r.status_code, 401)
        r = self.client.post("/api/owner/v1/auth/mfa", {"code": services.totp_code(self.super_totp.secret)}, format="json", HTTP_X_OWNER_TOKEN=raw)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["role"], "super_admin")

        r = self.client.get("/api/owner/v1/me", HTTP_X_OWNER_TOKEN=raw)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["role"], "super_admin")

        r = self.client.post("/api/owner/v1/auth/logout", HTTP_X_OWNER_TOKEN=raw)
        self.assertEqual(r.status_code, 204)
        self.assertEqual(self.client.get("/api/owner/v1/me", HTTP_X_OWNER_TOKEN=raw).status_code, 401)

    # 2. owner RBAC
    def test_owner_rbac_and_analytics(self):
        fin = self.owner_headers("finance@tijara.dz", self.finance_totp)
        sup = self.owner_headers("support@tijara.dz", self.support_totp)
        ana = self.owner_headers("analytics@tijara.dz", self.analytics_totp)

        self.assertEqual(self.client.get("/api/owner/v1/payment-requests", **fin).status_code, 200)
        self.assertEqual(self.client.post("/api/owner/v1/plans", {"code": "x", "name": "X"}, format="json", **fin).status_code, 403)
        self.assertEqual(self.client.get("/api/owner/v1/security/events", **fin).status_code, 403)

        self.assertEqual(self.client.get("/api/owner/v1/merchants", **sup).status_code, 200)
        self.assertEqual(self.client.get("/api/owner/v1/security/events", **sup).status_code, 200)
        self.assertEqual(self.client.post(f"/api/owner/v1/merchants/{self.merchant_id}/revoke-sessions", {}, format="json", **sup).status_code, 403)

        self.assertEqual(self.client.get("/api/owner/v1/analytics/merchants", **ana).status_code, 200)
        self.assertEqual(self.client.get("/api/owner/v1/plans", **ana).status_code, 403)
        self.assertEqual(self.client.get("/api/owner/v1/security/incidents", **ana).status_code, 403)

    # 3. payment cycle, activation code and manual review
    def test_payment_request_review_and_activation_code(self):
        # invalid receipt rejected
        r = self.submit_payment("REF-BAD-1", receipt=b"not-a-real-image")
        self.assertEqual(r.status_code, 400)
        r = self.submit_payment("REF-NO-RECEIPT", receipt=None)
        self.assertEqual(r.status_code, 201)
        PaymentRequest.objects.filter(reference="REF-NO-RECEIPT").delete()

        r = self.submit_payment("REF-ACTIVATE-1")
        self.assertEqual(r.status_code, 201, r.data)
        payment_id = r.data["id"]
        self.assertEqual(r.data["status"], "pending_verification")
        self.assertTrue(r.data["receipt_sha256"])
        self.assertNotIn("receipt_file", r.data)
        # duplicate reference
        self.assertEqual(self.submit_payment("REF-ACTIVATE-1").status_code, 409)

        # whatsapp notification does not activate
        r = self.client.post(f"/api/v1/billing/payment-requests/{payment_id}/whatsapp", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertIsNotNone(r.data["whatsapp_sent_at"])
        self.assertIsNone(services.current_subscription(Merchant.objects.get(pk=self.merchant_id)))

        fin = self.owner_headers("finance@tijara.dz", self.finance_totp)
        r = self.client.post(f"/api/owner/v1/payment-requests/{payment_id}/approve", {"mode": "activate"}, format="json", **fin)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "approved")
        sub = services.current_subscription(Merchant.objects.get(pk=self.merchant_id))
        self.assertEqual(sub.status, "active")
        self.assertEqual(sub.plan.code, "starter")
        self.assertEqual(services.get_entitlements(Merchant.objects.get(pk=self.merchant_id))["limits"]["products"], 1)

        # approve again is a conflict
        self.assertEqual(self.client.post(f"/api/owner/v1/payment-requests/{payment_id}/approve", {"mode": "activate"}, format="json", **fin).status_code, 409)

        # second payment approved as code -> raw code returned once, stored only as hash
        r = self.submit_payment("REF-CODE-1", plan_code="pro", months=1, amount="4000.00")
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(f"/api/owner/v1/payment-requests/{r.data['id']}/approve", {"mode": "code", "ttl_days": 7}, format="json", **fin)
        self.assertEqual(r.status_code, 200, r.data)
        raw_code = r.data["activation_code"]
        self.assertTrue(raw_code.startswith("TJ-"))
        code = ActivationCode.objects.get(merchant_id=self.merchant_id)
        self.assertNotEqual(code.code_hash, raw_code)
        self.assertEqual(code.code_hint, raw_code[-4:])

        # another merchant cannot redeem it
        other = self.register("other@example.com", "Other", "Other Store")
        r = self.client.post("/api/v1/billing/redeem-code", {"code": raw_code}, format="json", **self.auth(other["token"]))
        self.assertEqual(r.status_code, 400)

        # owner redeems it -> extends subscription with pro plan
        ends_before = Subscription.objects.get(merchant_id=self.merchant_id).ends_at
        r = self.client.post("/api/v1/billing/redeem-code", {"code": raw_code}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        sub = Subscription.objects.get(merchant_id=self.merchant_id)
        self.assertEqual(sub.plan.code, "pro")
        self.assertGreater(sub.ends_at, ends_before + timedelta(days=25))
        self.assertEqual(r.data["entitlements"]["limits"]["mcp_enabled"], True)

        # code reuse -> 409
        r = self.client.post("/api/v1/billing/redeem-code", {"code": raw_code}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "activation_code_used")

        # rejection flow requires a reason
        r = self.submit_payment("REF-REJECT-1")
        pid = r.data["id"]
        self.assertEqual(self.client.post(f"/api/owner/v1/payment-requests/{pid}/reject", {}, format="json", **fin).status_code, 400)
        r = self.client.post(f"/api/owner/v1/payment-requests/{pid}/reject", {"reason": "Receipt unreadable"}, format="json", **fin)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "rejected")
        self.assertEqual(r.data["rejection_reason"], "Receipt unreadable")

    def test_payment_receipt_download_is_access_controlled(self):
        r = self.submit_payment("REF-RECEIPT-1")
        self.assertEqual(r.status_code, 201, r.data)
        payment_id = r.data["id"]
        url = f"/api/v1/billing/payment-requests/{payment_id}/receipt"
        self.assertEqual(r.data["receipt_url"], url)

        # anonymous and unrelated merchants cannot fetch the file
        self.assertEqual(self.client.get(url).status_code, 401)
        other = self.register("receipt-other@example.com", "Other", "Other Store")
        self.assertEqual(self.client.get(url, **self.auth(other["token"])).status_code, 404)

        # a member scoped to one store cannot read merchant billing documents
        staff = User.objects.create_user(email="receipt-staff@example.com", password="StrongPass!234")
        Membership.objects.create(user=staff, merchant_id=self.merchant_id, store_id=self.store_id, role="owner", is_active=True)
        staff_token = Token.objects.create(user=staff).key
        self.assertEqual(self.client.get(url, **self.auth(staff_token)).status_code, 404)

        # the owning merchant and an owner user can download it
        r = self.client.get(url, **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Disposition"].split(";")[0], "attachment")
        self.assertEqual(b"".join(r.streaming_content), PNG_BYTES)
        sup_token = Token.objects.create(user=self.super_user).key
        self.assertEqual(self.client.get(url, **self.auth(sup_token)).status_code, 200)

        # direct media URL is not public
        name = PaymentRequest.objects.get(pk=payment_id).receipt_file.name
        self.assertEqual(self.client.get(f"/media/{name}").status_code, 404)

    # 4. plan limits and features
    def test_plan_limits_and_features(self):
        Merchant_sub = Merchant.objects.get(pk=self.merchant_id)
        services.activate_subscription(Merchant_sub, self.starter, 1, actor=self.super_user, action="test")
        self.create_product(self.token, self.store_id)
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products",
            {"name": "Second", "kind": "simple", "price": "500.00", "status": "active"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 402)
        self.assertEqual(r.data["error"]["code"], "plan_limit_reached")
        self.assertEqual(Product.objects.filter(store_id=self.store_id).count(), 1)

        # starter disables MCP
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/mcp/connections",
            {"name": "Bot", "level": "read_only", "scopes": ["orders:read"]},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 402)
        self.assertEqual(r.data["error"]["code"], "feature_not_in_plan")

        # staff limit (owner excluded)
        staff = User.objects.create_user(email="staff@example.com", password="StrongPass!234")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/members",
            {"email": staff.email, "role": "viewer"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        staff2 = User.objects.create_user(email="staff2@example.com", password="StrongPass!234")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/members",
            {"email": staff2.email, "role": "viewer"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 402)

    # 5. expired subscription keeps reads, blocks writes
    def test_expired_subscription_gate(self):
        merchant = Merchant.objects.get(pk=self.merchant_id)
        sub = services.set_subscription(merchant, self.starter, "active", ends_at=timezone.now() + timedelta(days=5), actor=self.super_user)
        product = self.create_product(self.token, self.store_id)
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_id}/products", **self.auth(self.token)).status_code, 200)

        sub.ends_at = timezone.now() - timedelta(days=1)
        sub.save(update_fields=["ends_at"])
        self.assertTrue(services.merchant_is_expired(merchant))

        # reading and exporting remain available
        self.assertEqual(self.client.get(f"/api/v1/stores/{self.store_id}/products", **self.auth(self.token)).status_code, 200)
        self.assertEqual(self.client.get("/api/v1/billing/subscription", **self.auth(self.token)).status_code, 200)

        # writes are blocked with 402
        r = self.client.patch(f"/api/v1/stores/{self.store_id}", {"name": "New Name"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 402)
        self.assertEqual(json.loads(r.content)["error"]["code"], "subscription_expired")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/products",
            {"name": "Blocked", "kind": "simple", "price": "500.00", "status": "active"},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 402)
        self.assertEqual(json.loads(r.content)["error"]["code"], "subscription_expired")

        # data still present
        self.assertTrue(Product.objects.filter(pk=product["id"]).exists())

        # renewal via owner re-enables writes
        services.activate_subscription(merchant, self.starter, 1, actor=self.super_user, action="renew")
        r = self.client.patch(f"/api/v1/stores/{self.store_id}", {"name": "Renewed Name"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)

    # 6. security events, incidents, session revocation
    def test_security_events_incidents_and_revocation(self):
        SecurityEvent.objects.all().delete()
        r = self.client.post("/api/v1/auth/login", {"email": "shop@example.com", "password": "bad-password"}, format="json")
        self.assertEqual(r.status_code, 401)
        self.assertTrue(SecurityEvent.objects.filter(event_type="login_failed").exists())

        other = self.register("intruder@example.com", "Intruder", "Intruder Store")
        SecurityEvent.objects.all().delete()
        r = self.client.get(f"/api/v1/stores/{self.store_id}", **self.auth(other["token"]))
        self.assertEqual(r.status_code, 404)
        self.assertTrue(SecurityEvent.objects.filter(event_type="cross_tenant").exists())

        sup = self.owner_headers("support@tijara.dz", self.support_totp)
        events = SecurityEvent.objects.all()
        r = self.client.post("/api/owner/v1/security/incidents", {"title": "Tenant probe", "severity": "medium", "event_ids": [e.id for e in events]}, format="json", **sup)
        self.assertEqual(r.status_code, 201, r.data)
        incident_id = r.data["id"]
        r = self.client.patch(f"/api/owner/v1/security/incidents/{incident_id}", {"status": "resolved", "resolution_note": "False alarm"}, format="json", **sup)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "resolved")
        self.assertIsNotNone(r.data["resolved_at"])
        r = self.client.get(f"/api/owner/v1/security/incidents/{incident_id}", **sup)
        self.assertEqual(len(r.data["events"]), events.count())
        self.assertEqual(SecurityIncident.objects.get(pk=incident_id).created_by, self.support_user)

        # revoke sessions invalidates merchant tokens
        Token.objects.filter(user__email="shop@example.com").delete()
        r = self.client.post("/api/v1/auth/login", {"email": "shop@example.com", "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 200)
        fresh_token = r.data["token"]
        self.assertEqual(self.client.get("/api/v1/auth/me", **self.auth(fresh_token)).status_code, 200)
        sec = self.owner_headers("root@tijara.dz", self.super_totp)
        r = self.client.post(f"/api/owner/v1/merchants/{self.merchant_id}/revoke-sessions", {"reason": "compromised"}, format="json", **sec)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertGreaterEqual(r.data["tokens_revoked"], 1)
        self.assertEqual(self.client.get("/api/v1/auth/me", **self.auth(fresh_token)).status_code, 401)

        # billing subscription usage reflects orders and stores
        services.activate_subscription(Merchant.objects.get(pk=self.merchant_id), self.pro, 1, actor=self.super_user, action="test")
        r = self.client.post("/api/v1/auth/login", {"email": "shop@example.com", "password": "StrongPass!234"}, format="json")
        r = self.client.get("/api/v1/billing/subscription", **self.auth(r.data["token"]))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIn("usage", r.data)
        self.assertEqual(r.data["subscription"]["plan"], "pro")
        self.assertEqual(Order.objects.filter(store__merchant_id=self.merchant_id).count(), r.data["usage"]["orders_monthly"])

    # 7. store and funnel plan limits
    def test_store_and_funnel_limits_enforced(self):
        merchant = Merchant.objects.get(pk=self.merchant_id)
        services.activate_subscription(merchant, self.starter, 1, actor=self.super_user, action="test")
        r = self.client.post("/api/v1/stores", {"name": "Second Store"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 402)
        self.assertEqual(r.data["error"]["code"], "plan_limit_reached")
        funnel_payload = {"title": "F1", "slug": "f1"}
        r = self.client.post(f"/api/v1/stores/{self.store_id}/funnels", funnel_payload, format="json", **self.auth(self.token))
        self.assertIn(r.status_code, (200, 201), r.data)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/funnels", {"title": "F2", "slug": "f2"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 402)
        self.assertEqual(r.data["error"]["code"], "plan_limit_reached")

        services.activate_subscription(merchant, self.pro, 1, actor=self.super_user, action="test")
        r = self.client.post("/api/v1/stores", {"name": "Second Store"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(f"/api/v1/stores/{self.store_id}/funnels", {"title": "F2", "slug": "f2"}, format="json", **self.auth(self.token))
        self.assertIn(r.status_code, (200, 201), r.data)
        billing = self.client.get("/api/v1/billing/subscription", **self.auth(self.token))
        self.assertEqual(billing.status_code, 200)
        self.assertEqual(billing.data["usage"]["stores"], 2)
        self.assertEqual(billing.data["usage"]["funnels"], 2)

    # 8. owner console (superuser session) for pending payment requests
    def test_owner_console_pending_approve_and_reject(self):
        r = self.submit_payment("REF-CONSOLE-1")
        self.assertEqual(r.status_code, 201, r.data)
        pid = r.data["id"]
        r = self.submit_payment("REF-CONSOLE-2")
        pid2 = r.data["id"]

        self.super_user.is_superuser = True
        self.super_user.save(update_fields=["is_superuser"])
        sup_token = Token.objects.create(user=self.super_user).key
        r = self.client.get("/api/v1/owner-console/payment-requests", **self.auth(self.token))
        self.assertEqual(r.status_code, 403)
        r = self.client.get("/api/v1/owner-console/payment-requests", **self.auth(sup_token))
        self.assertEqual(r.status_code, 200)
        pending_ids = {p["id"] for p in r.data["results"]}
        self.assertTrue({pid, pid2}.issubset(pending_ids))

        r = self.client.post(f"/api/v1/owner-console/payment-requests/{pid}/approve", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 403)
        r = self.client.post(f"/api/v1/owner-console/payment-requests/{pid}/approve", {}, format="json", **self.auth(sup_token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["payment"]["status"], "approved")
        self.assertEqual(r.data["subscription"]["plan"], "starter")
        self.assertTrue(r.data["subscription"]["ends_at"])

        r = self.client.post(f"/api/v1/owner-console/payment-requests/{pid2}/reject", {}, format="json", **self.auth(sup_token))
        self.assertEqual(r.status_code, 400)
        r = self.client.post(f"/api/v1/owner-console/payment-requests/{pid2}/reject", {"reason": "Invalid receipt"}, format="json", **self.auth(sup_token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["payment"]["status"], "rejected")
        self.assertEqual(r.data["payment"]["rejection_reason"], "Invalid receipt")

        r = self.client.get("/api/v1/owner-console/payment-requests", **self.auth(sup_token))
        self.assertNotIn(pid, {p["id"] for p in r.data["results"]})
        self.assertNotIn(pid2, {p["id"] for p in r.data["results"]})

    def test_monthly_billing_only_and_seed_plans_idempotent(self):
        from django.core.management import call_command

        r = self.submit_payment("REF-MONTHLY-2", months=2)
        self.assertEqual(r.status_code, 400)
        self.assertIn("duration_months", r.data["error"]["details"])
        r = self.submit_payment("REF-MONTHLY-1", months=1)
        self.assertEqual(r.status_code, 201, r.data)

        call_command("seed_plans", verbosity=0)
        call_command("seed_plans", verbosity=0)
        codes = set(Plan.objects.filter(code__in=["free", "starter", "pro", "ultra"]).values_list("code", flat=True))
        self.assertEqual(codes, {"free", "starter", "pro", "ultra"})
        self.assertEqual(Plan.objects.filter(code="free").count(), 1)
        self.assertEqual(Plan.objects.filter(code="ultra").count(), 1)
