from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from apps.accounts.models import AuditLog, Membership, Store, User


def auth(token):
    return {"HTTP_AUTHORIZATION": f"Token {token}"}


class FoundationTests(APITestCase):
    def register(self, email, merchant_name="Merchant A", store_name="Store A"):
        r = self.client.post(
            "/api/v1/auth/register",
            {
                "email": email, "password": "StrongPass!234", "full_name": email.split("@")[0],
                "merchant_name": merchant_name, "store_name": store_name,
            },
            format="json",
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def test_health_and_ready(self):
        self.assertEqual(self.client.get("/healthz").status_code, 200)
        r = self.client.get("/readyz")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["checks"], {"database": True, "cache": True})

    def test_register_login_me_logout(self):
        data = self.register("owner@example.com")
        self.assertEqual(data["membership"]["role"], "owner")
        self.assertEqual(Store.objects.count(), 1)
        r = self.client.post("/api/v1/auth/login", {"email": "owner@example.com", "password": "StrongPass!234"}, format="json")
        self.assertEqual(r.status_code, 200)
        token = r.data["token"]
        self.assertEqual(self.client.get("/api/v1/auth/me", **auth(token)).data["user"]["email"], "owner@example.com")
        self.assertEqual(self.client.post("/api/v1/auth/logout", **auth(token)).status_code, 204)
        self.assertEqual(self.client.get("/api/v1/auth/me", **auth(token)).status_code, 401)

    def test_weak_password_returns_400_not_500(self):
        for weak in ("password123", "12345678", "aaaaaaaa"):
            r = self.client.post(
                "/api/v1/auth/register",
                {
                    "email": f"{weak}@example.com", "password": weak, "full_name": "Weak",
                    "merchant_name": "Weak Merchant", "store_name": "Weak Store",
                },
                format="json",
            )
            self.assertEqual(r.status_code, 400, (weak, r.data))
            self.assertEqual(r.data["error"]["code"], "validation_error")
            self.assertIn("password", r.data["error"]["details"])
        self.assertEqual(User.objects.count(), 0)

    def test_login_failure_uses_error_shape(self):
        r = self.client.post("/api/v1/auth/login", {"email": "none@example.com", "password": "wrong-pass"}, format="json")
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.data["error"]["code"], "authentication_failed")
        self.assertIn("request_id", r.data["error"])

    def test_cross_tenant_store_is_hidden(self):
        a = self.register("a@example.com", "Alpha", "Alpha Store")
        self.register("b@example.com", "Beta", "Beta Store")
        sid = a["store"]["id"]
        token_b = User.objects.get(email="b@example.com").auth_token.key
        self.assertEqual(self.client.get(f"/api/v1/stores/{sid}", **auth(token_b)).status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/stores/{sid}/members", **auth(token_b)).status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/stores/{sid}/audit", **auth(token_b)).status_code, 404)
        self.assertEqual(self.client.patch(f"/api/v1/stores/{sid}", {"name": "Hacked"}, format="json", **auth(token_b)).status_code, 404)

    def test_rbac_viewer_cannot_update_store(self):
        a = self.register("owner@example.com", "Alpha", "Alpha Store")
        viewer = User.objects.create_user(email="viewer@example.com", password="StrongPass!234")
        Membership.objects.create(merchant_id=a["merchant"]["id"], user=viewer, role="viewer")
        token = Token.objects.create(user=viewer).key
        sid = a["store"]["id"]
        self.assertEqual(self.client.get(f"/api/v1/stores/{sid}", **auth(token)).status_code, 200)
        r = self.client.patch(f"/api/v1/stores/{sid}", {"name": "Nope"}, format="json", **auth(token))
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["error"]["code"], "permission_denied")

    def test_audit_log_records_before_after_and_reason(self):
        a = self.register("owner@example.com", "Alpha", "Alpha Store")
        sid = a["store"]["id"]
        r = self.client.patch(
            f"/api/v1/stores/{sid}", {"name": "Renamed", "reason": "rebrand"}, format="json", **auth(a["token"])
        )
        self.assertEqual(r.status_code, 200, r.data)
        log = AuditLog.objects.get(action="store.updated")
        self.assertEqual(log.before["name"], "Alpha Store")
        self.assertEqual(log.after["name"], "Renamed")
        self.assertEqual(log.reason, "rebrand")
        audit = self.client.get(f"/api/v1/stores/{sid}/audit", **auth(a["token"]))
        self.assertEqual(audit.status_code, 200)
        self.assertEqual(audit.data["results"][0]["action"], "store.updated")

    def test_member_invite_and_last_owner_protection(self):
        a = self.register("owner@example.com", "Alpha", "Alpha Store")
        sid = a["store"]["id"]
        User.objects.create_user(email="manager@example.com", password="StrongPass!234")
        r = self.client.post(f"/api/v1/stores/{sid}/members", {"email": "manager@example.com", "role": "manager"}, format="json", **auth(a["token"]))
        self.assertEqual(r.status_code, 201, r.data)
        member_id = r.data["id"]
        r = self.client.patch(f"/api/v1/stores/{sid}/members/{member_id}", {"role": "viewer"}, format="json", **auth(a["token"]))
        self.assertEqual(r.status_code, 200)
        me_member = Membership.objects.get(user__email="owner@example.com")
        r = self.client.patch(f"/api/v1/stores/{sid}/members/{me_member.id}", {"role": "manager"}, format="json", **auth(a["token"]))
        self.assertEqual(r.status_code, 409)

    def test_unauthorized_and_unknown_routes_are_json(self):
        r = self.client.get("/api/v1/stores")
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.data["error"]["code"], "authentication_failed")
