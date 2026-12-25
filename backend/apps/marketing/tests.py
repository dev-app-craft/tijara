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

    def _consent(self, visitor_id="visitor-000001", analytics=True, marketing=True, slug=None):
        r = self.client.post(
            f"/api/v1/storefront/{slug or self.slug}/tracking/consent",
            {"visitor_id": visitor_id, "analytics": analytics, "marketing": marketing, "policy_version": "1"},
            format="json",
        )
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def _checkout(self, visitor_id=None):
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
        payload = self.physical_checkout_payload(cart)
        if visitor_id:
            payload["visitor_id"] = visitor_id
        r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", payload, format="json")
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
            {"event_name": "ViewContent", "event_id": "evt-1", "payload": {"product_id": 5}},
            format="json",
        )
        self.assertEqual(r.status_code, 202)
        self.assertEqual(r.data["status"], "skipped")
        self.assertFalse(MarketingEvent.objects.get(event_id="evt-1").consent)

        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/tracking/events",
            {"event_name": "AddToCart", "event_id": "evt-client-consent", "consent": True, "payload": {"value": 1}},
            format="json",
        )
        self.assertEqual(r.status_code, 400)
        self.assertFalse(MarketingEvent.objects.filter(event_id="evt-client-consent").exists())

        self._consent("visitor-000002", analytics=True, marketing=True)
        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/tracking/events",
            {"event_name": "AddToCart", "event_id": "evt-2", "visitor_id": "visitor-000002",
             "payload": {"value": 100, "email": "a@b.com", "phone": "0550000001", "note": "reach me at x@y.com or 0550111222"}},
            format="json",
        )
        self.assertEqual(r.status_code, 202)
        self.assertEqual(r.data["status"], "pending")
        event = MarketingEvent.objects.get(event_id="evt-2")
        self.assertNotIn("email", event.payload)
        self.assertNotIn("phone", event.payload)
        self.assertNotIn("a@b.com", json.dumps(event.payload))
        self.assertNotIn("0550111222", json.dumps(event.payload))
        self.assertEqual(event.payload["value"], 100)

        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/tracking/events",
            {"event_name": "AddToCart", "event_id": "evt-2", "visitor_id": "visitor-000002", "payload": {"value": 999}},
            format="json",
        )
        self.assertEqual(r.status_code, 202)
        self.assertTrue(r.data["duplicate"])
        self.assertEqual(MarketingEvent.objects.filter(event_id="evt-2").count(), 1)

    def test_purchase_only_after_delivery_and_server_send(self):
        self._integration("ga4")
        self._consent("visitor-000003")
        order = self._checkout(visitor_id="visitor-000003")
        self.assertFalse(MarketingEvent.objects.filter(event_name="Purchase").exists())
        created = MarketingEvent.objects.get(event_id=f"order-{order['id']}-created")
        self.assertEqual(created.event_name, "OrderCreated")
        self.assertEqual(created.status, "pending")
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/marketing/events",
            {"event_name": "Purchase", "event_id": "manual-1", "payload": {"order_id": order["id"], "value": "1000.00"}},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "purchase_not_eligible")

        self._deliver(order)
        names = list(MarketingEvent.objects.filter(store_id=self.store_id).order_by("id").values_list("event_name", flat=True))
        self.assertEqual(names, ["OrderCreated", "OrderConfirmed", "OrderShipped", "OrderDelivered", "Purchase"])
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

    def test_server_send_and_api_access_are_store_scoped(self):
        from apps.accounts.models import Store

        self._integration("ga4", public_id="G-ALPHA", secret="alpha-secret")
        other = self.register("owner2@example.com", "Beta", "Beta Store")
        other_store = other["store"]["id"]
        r = self.client.put(
            f"/api/v1/stores/{other_store}/marketing/integrations/ga4",
            {"public_id": "G-BETA", "server_secret": "beta-secret", "is_active": True},
            format="json", **self.auth(other["token"]),
        )
        self.assertEqual(r.status_code, 200, r.data)

        store_a = Store.objects.get(pk=self.store_id)
        store_b = Store.objects.get(pk=other_store)
        event_a, _ = services.ingest_event(store_a, "Lead", "lead-alpha-1", {"value": 1}, consent=True)
        event_b, _ = services.ingest_event(store_b, "Lead", "lead-beta-1", {"value": 2}, consent=True)

        with patch("apps.marketing.services.requests.post", return_value=MagicMock(status_code=204)) as mocked:
            services.send_event(event_a.id)
        self.assertEqual(mocked.call_count, 1)
        self.assertEqual(mocked.call_args.kwargs["params"]["measurement_id"], "G-ALPHA")
        self.assertEqual(mocked.call_args.kwargs["params"]["api_secret"], "alpha-secret")

        from apps.marketing.tasks import send_marketing_event

        with patch("apps.marketing.services.requests.post", return_value=MagicMock(status_code=204)) as mocked:
            send_marketing_event.apply(args=[event_b.id])
        self.assertEqual(mocked.call_count, 1)
        self.assertEqual(mocked.call_args.kwargs["params"]["measurement_id"], "G-BETA")
        self.assertEqual(mocked.call_args.kwargs["params"]["api_secret"], "beta-secret")

        r = self.client.get(f"/api/v1/stores/{other_store}/marketing/events", **self.auth(other["token"]))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual([e["id"] for e in r.data["results"]], [event_b.id])
        r = self.client.get(f"/api/v1/stores/{self.store_id}/marketing/events", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual([e["id"] for e in r.data["results"]], [event_a.id])

        r = self.client.get(f"/api/v1/stores/{self.store_id}/marketing/integrations/ga4", **self.auth(other["token"]))
        self.assertEqual(r.status_code, 404, r.data)
        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/marketing/integrations/ga4",
            {"public_id": "G-HIJACK", "server_secret": "hijack", "is_active": True},
            format="json", **self.auth(other["token"]),
        )
        self.assertEqual(r.status_code, 404, r.data)
        self.assertEqual(TrackingIntegration.objects.get(store_id=self.store_id, provider="ga4").public_id, "G-ALPHA")

    def test_public_config_includes_gtm_consent_and_validates_ids(self):
        self._integration("ga4")
        self._integration("gtm", public_id="GTM-ABC1234", secret="")
        self._integration("meta_pixel", public_id="PIXEL-1", secret="")
        r = self.client.get(f"/api/v1/storefront/{self.slug}/tracking")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["gtm"]["id"], "GTM-ABC1234")
        self.assertEqual(r.data["ga4"]["measurement_id"], "G-TEST123")
        self.assertEqual(r.data["meta_pixel"]["id"], "PIXEL-1")
        self.assertTrue(r.data["consent_required"])
        self.assertEqual(r.data["consent_policy_version"], "1")
        self.assertNotIn("server-secret", json.dumps(r.data, default=str))
        for provider, bad in (("gtm", "GTM-bad<script>"), ("ga4", "NOT-GA"), ("meta_pixel", "bad space")):
            r = self.client.put(
                f"/api/v1/stores/{self.store_id}/marketing/integrations/{provider}",
                {"public_id": bad, "is_active": True}, format="json", **self.auth(self.token),
            )
            self.assertEqual(r.status_code, 400, (provider, r.data))
        r = self.client.put(
            f"/api/v1/stores/{self.store_id}/marketing/integrations/meta_pixel",
            {"public_id": "PIXEL-1", "is_active": False}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.get(f"/api/v1/storefront/{self.slug}/tracking")
        self.assertEqual(r.data["meta_pixel"], {})
        self.assertNotIn("meta_pixel", {i["provider"] for i in r.data["integrations"]})

    def test_consent_is_store_scoped_and_filters_provider_categories(self):
        self._consent("visitor-000010", analytics=True, marketing=False)
        r = self.client.get(f"/api/v1/storefront/{self.slug}/tracking/consent?visitor_id=visitor-000010")
        self.assertTrue(r.data["found"])
        self.assertTrue(r.data["analytics"])
        self.assertFalse(r.data["marketing"])
        other = self.register("owner3@example.com", "Gamma", "Gamma Store")
        r = self.client.get(f"/api/v1/storefront/{other['store']['slug']}/tracking/consent?visitor_id=visitor-000010")
        self.assertFalse(r.data["found"])
        r = self.client.post(
            f"/api/v1/storefront/{other['store']['slug']}/tracking/events",
            {"event_name": "ViewContent", "event_id": "gamma-evt-1", "visitor_id": "visitor-000010", "payload": {"value": 5}},
            format="json",
        )
        self.assertEqual(r.status_code, 202)
        self.assertEqual(r.data["status"], "skipped")
        r = self.client.post(
            f"/api/v1/storefront/{self.slug}/tracking/events",
            {"event_name": "ViewContent", "event_id": "alpha-evt-1", "visitor_id": "visitor-000010", "payload": {"value": 5}},
            format="json",
        )
        self.assertEqual(r.status_code, 202)
        self.assertEqual(r.data["status"], "pending")
        self.assertTrue(r.data["analytics_consent"])
        self.assertFalse(r.data["marketing_consent"])

        self._integration("meta_capi", public_id="META123", secret="meta-secret")
        event = MarketingEvent.objects.get(store_id=self.store_id, event_id="alpha-evt-1")
        with patch("apps.marketing.services.requests.post") as mocked:
            event = services.send_event(event.id)
        self.assertEqual(event.status, "skipped")
        self.assertEqual(event.error, "consent_not_granted_for_providers")
        mocked.assert_not_called()

    def test_server_payloads_meta_tiktok_ga4_and_lifecycle_mapping(self):
        self._integration("ga4", public_id="G-TEST123", secret="ga-secret")
        self._integration("meta_capi", public_id="META123", secret="meta-secret")
        self._integration("tiktok_events", public_id="TT123", secret="tt-secret")
        self._consent("visitor-000011", analytics=True, marketing=True)
        order = self._checkout(visitor_id="visitor-000011")
        created = MarketingEvent.objects.get(event_id=f"order-{order['id']}-created")
        with patch("apps.marketing.services.requests.post", return_value=MagicMock(status_code=200)) as mocked:
            event = services.send_event(created.id)
        self.assertEqual(event.status, "sent")
        self.assertEqual(mocked.call_count, 3)
        ga4_call = [c for c in mocked.call_args_list if "google-analytics.com/mp/collect" in c.args[0]][0]
        self.assertEqual(ga4_call.kwargs["params"], {"measurement_id": "G-TEST123", "api_secret": "ga-secret"})
        ga4_json = ga4_call.kwargs["json"]
        self.assertEqual(ga4_json["client_id"], "visitor-000011")
        self.assertEqual(ga4_json["events"][0]["name"], "order_created")
        self.assertEqual(ga4_json["events"][0]["params"]["transaction_id"], order["number"])
        self.assertEqual(ga4_json["events"][0]["params"]["value"], float(order["total"]))
        meta_call = [c for c in mocked.call_args_list if "graph.facebook.com/v19.0/META123/events" in c.args[0]][0]
        meta_json = meta_call.kwargs["json"]
        self.assertNotIn("meta-secret", meta_call.args[0])
        self.assertEqual(meta_json["access_token"], "meta-secret")
        meta_event = meta_json["data"][0]
        self.assertEqual(meta_event["event_name"], "OrderCreated")
        self.assertEqual(meta_event["event_id"], f"order-{order['id']}-created")
        self.assertEqual(meta_event["action_source"], "website")
        self.assertIsInstance(meta_event["event_time"], int)
        self.assertEqual(meta_event["custom_data"]["order_id"], order["number"])
        self.assertEqual(meta_event["custom_data"]["currency"], "DZD")
        tiktok_call = [c for c in mocked.call_args_list if "business-api.tiktok.com" in c.args[0]][0]
        self.assertEqual(tiktok_call.kwargs["headers"], {"Access-Token": "tt-secret"})
        tiktok_json = tiktok_call.kwargs["json"]
        self.assertEqual(tiktok_json["event_source"], "web")
        self.assertEqual(tiktok_json["event_source_id"], "TT123")
        self.assertEqual(tiktok_json["data"][0]["event"], "PlaceAnOrder")
        self.assertEqual(tiktok_json["data"][0]["event_id"], f"order-{order['id']}-created")

        self._deliver(order)
        purchase = MarketingEvent.objects.get(event_name="Purchase")
        with patch("apps.marketing.services.requests.post", return_value=MagicMock(status_code=200)) as mocked:
            services.send_event(purchase.id)
        names = []
        for c in mocked.call_args_list:
            if "graph.facebook.com" in c.args[0]:
                names.append(c.kwargs["json"]["data"][0]["event_name"])
            elif "tiktok" in c.args[0]:
                names.append(c.kwargs["json"]["data"][0]["event"])
            else:
                names.append(c.kwargs["json"]["events"][0]["name"])
        self.assertEqual(sorted(names), ["CompletePayment", "Purchase", "purchase"])

    def test_funnel_and_storefront_expose_tracking_config(self):
        self._integration("gtm", public_id="GTM-ABC1234", secret="")
        self._integration("ga4")
        from apps.funnels.models import Funnel
        from apps.funnels.serializers import PublicFunnelSerializer

        product = self.create_product(self.token, self.store_id)
        funnel = Funnel.objects.create(
            store_id=self.store_id, product_id=product["id"], title="Offer", slug="offer-track",
            status="published", page_config={"meta_pixel": {"id": "OVERRIDE1"}}, blocks=[], thank_you_blocks=[],
        )
        data = PublicFunnelSerializer(funnel).data
        self.assertEqual(data["tracking"]["meta_pixel"]["id"], "OVERRIDE1")
        self.assertEqual(data["tracking"]["gtm"]["id"], "GTM-ABC1234")
        self.assertEqual(data["page_config"]["gtm"]["id"], "GTM-ABC1234")
        self.assertTrue(data["tracking"]["consent_required"])
        r = self.client.get(f"/api/v1/storefront/{self.slug}")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["store"]["tracking"]["gtm"]["id"], "GTM-ABC1234")
