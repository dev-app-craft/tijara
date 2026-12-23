import hashlib
import hmac
import json
from unittest.mock import MagicMock, patch

from apps.marketing import services
from apps.marketing.models import MarketingEvent, TrackingIntegration
from apps.orders.models import Order
from common.testutils import TijaraAPITestCase


class MarketingTrackingTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.slug = self.owner["store"]["slug"]
        self.token = self.owner["token"]

    def _integration(self, provider="ga4", public_id="G-TEST123", secret="server-secret"):
        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/marketing/integrations/{provider}",
            {"public_id": public_id, "server_secret": secret, "is_active": True},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def _checkout(self):
        product = self.create_product(self.token, self.store_id)
        variant_id = product["variants"][0]["id"]
        r = self.client.post(f"/api/v1/stores/{self.store_id}/warehouses", {"name": "Pickup", "is_pickup": True}, format="json", **self.auth(self.token))
        if r.status_code == 201:
            wh = r.data["id"]
        else:
            wh = [w for w in self.client.get(f"/api/v1/stores/{self.store_id}/warehouses", **self.auth(self.token)).data if w["is_pickup"]][0]["id"]
        r = self.client.post(f"/api/v1/stores/{self.store_id}/warehouses/{wh}/adjust", {"variant_id": variant_id, "delta": 5}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        cart = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart, product["id"], 1)
        r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", self.physical_checkout_payload(cart), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def _deliver(self, order):
        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order['id']}/confirm", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/shipping/integrations/mock",
            {"is_active": True, "is_default": True, "webhook_secret": "sec"}, format="json", **self.auth(self.token),
        )
        r = self.client.post(f"/api/v1/stores/{self.store_id}/orders/{order['id']}/shipment", {"provider": "mock"}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 201, r.data)
        body = json.dumps({"event_id": f"del-{order['id']}", "tracking_number": r.data["shipment"]["tracking_number"], "status": "delivered", "occurred_at": "2026-06-01T10:00:00Z"}).encode()
        sig = "sha256=" + hmac.new(b"sec", body, hashlib.sha256).hexdigest()
        r = self.client.post("/api/v1/shipping/webhooks/mock", data=body, content_type="application/json", HTTP_X_TIJARA_SIGNATURE=sig)
        self.assertEqual(r.status_code, 200, r.data)

    def test_integration_secret_masking_and_public_config(self):
        data = self._integration("ga4")
        self.assertTrue(data["server_secret_set"])
        self.assertNotIn("server-secret", json.dumps(data, default=str))
        self._integration("meta_pixel", public_id="PIXEL-1", secret="")
        r = self.client.get(f"/api/v1/stores/{self.store_id}/marketing/integrations/ga4", **self.auth(self.token))
        self.assertNotIn("server-secret", json.dumps(r.data, default=str))
        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/marketing/integrations/tiktok_events",
            {"public_id": "TT-1", "server_secret": "tt-secret", "is_active": True}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.get(f"/api/v1/storefront/{self.slug}/tracking")
        self.assertEqual(r.status_code, 200, r.data)
        providers = {i["provider"]: i for i in r.data["integrations"]}
        self.assertIn("meta_pixel", providers)
        self.assertNotIn("ga4", providers)
        self.assertNotIn("tiktok_events", providers)
        self.assertNotIn("server-secret", json.dumps(r.data, default=str))
        self.assertNotIn("tt-secret", json.dumps(r.data, default=str))
        self.assertTrue(r.data["server_side_enabled"])

    def test_public_event_consent_pii_sanitization_and_dedup(self):
        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/tracking/events",
            {"event_name": "ViewContent", "event_id": "evt-1", "consent": False, "payload": {"product_id": 5}},
            format="json",
        )
        self.assertEqual(r.status_code, 202)
        self.assertEqual(r.data["status"], "skipped")
        self.assertFalse(MarketingEvent.objects.get(event_id="evt-1").consent)

        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/tracking/events",
            {"event_name": "AddToCart", "event_id": "evt-2", "consent": True,
             "payload": {"value": 100, "email": "a@b.com", "phone": "0550000001", "note": "reach me at x@y.com or 0550111222"}},
            format="json",
        )
        self.assertEqual(r.status_code, 202)
        event = MarketingEvent.objects.get(event_id="evt-2")
        self.assertNotIn("email", event.payload)
        self.assertNotIn("phone", event.payload)
        self.assertNotIn("a@b.com", json.dumps(event.payload))
        self.assertNotIn("0550111222", json.dumps(event.payload))
        self.assertEqual(event.payload["value"], 100)

        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/tracking/events",
            {"event_name": "AddToCart", "event_id": "evt-2", "consent": True, "payload": {"value": 999}},
            format="json",
        )
        self.assertEqual(r.status_code, 202)
        self.assertTrue(r.data["duplicate"])
        self.assertEqual(MarketingEvent.objects.filter(event_id="evt-2").count(), 1)

    def test_purchase_only_after_delivery_and_server_send(self):
        self._integration("ga4")
        order = self._checkout()
        self.assertFalse(MarketingEvent.objects.filter(event_name="Purchase").exists())
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/marketing/events",
            {"event_name": "Purchase", "event_id": "manual-1", "payload": {"order_id": order["id"], "value": "1000.00"}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "purchase_not_eligible")

        self._deliver(order)
        purchase = MarketingEvent.objects.get(event_name="Purchase")
        self.assertEqual(purchase.event_id, f"purchase-order-{order['id']}")
        self.assertEqual(purchase.status, "pending")
        self.assertEqual(str(purchase.payload["value"]), str(Order.objects.get(pk=order["id"]).total))

        with patch("apps.marketing.services.requests.post", return_value=MagicMock(status_code=204)) as mocked:
            event = services.send_event(purchase.id)
        self.assertEqual(event.status, "sent")
        self.assertIsNotNone(event.sent_at)
        self.assertEqual(mocked.call_args.kwargs["params"]["measurement_id"], "G-TEST123")

        with patch("apps.marketing.services.requests.post", side_effect=services.requests.Timeout("slow")):
            event2, _ = services.ingest_event(order_store := Order.objects.get(pk=order["id"]).store, "Lead", "lead-1", {"value": 1}, consent=True)
            event2 = services.send_event(event2.id)
        self.assertEqual(event2.status, "failed")
        self.assertIn("ga4", event2.error)
