from unittest.mock import MagicMock, patch

from apps.orders.models import Order
from apps.webhooks import services
from apps.webhooks.models import MerchantWebhookEndpoint, OutboxEvent, WebhookDelivery
from common.testutils import TijaraAPITestCase


class MerchantWebhookTests(TijaraAPITestCase):
    def setUp(self):
        self.owner = self.register("owner@example.com", "Alpha", "Alpha Store")
        self.store_id = self.owner["store"]["id"]
        self.slug = self.owner["store"]["slug"]
        self.token = self.owner["token"]

    def _endpoint(self, events=None):
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/webhooks",
            {"url": "https://merchant.example.com/hook", "secret": "0123456789abcdef-secret", "events": events or ["order.created"]},
            format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def _order(self):
        product = self.create_product(self.token, self.store_id)
        cart = self.new_cart(self.slug)
        self.add_to_cart(self.slug, cart, product["id"], 1)
        r = self.client.post(f"/api/v1/storefront/{self.slug}/checkout", self.physical_checkout_payload(cart), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def test_endpoint_validation_and_secret_not_exposed(self):
        r = self.client.post(
            f"/api/v1/stores/{self.store_id}/webhooks",
            {"url": "ftp://bad", "secret": "short"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 400)
        ep = self._endpoint(events=["order.created", "order.*"])
        self.assertNotIn("secret", ep)
        self.assertTrue(ep["secret_set"])
        r = self.client.get(f"/api/v1/stores/{self.store_id}/webhooks", **self.auth(self.token))
        self.assertNotIn("0123456789abcdef-secret", str(r.data))

    def test_outbox_signed_delivery_success_and_filtering(self):
        self._endpoint(events=["order.created"])
        order = self._order()
        event = OutboxEvent.objects.get(store_id=self.store_id, event_type="order.created")
        self.assertEqual(str(event.aggregate_id), str(order["id"]))
        self.assertEqual(services.process_outbox_event(event.id), 1)
        delivery = WebhookDelivery.objects.get()
        self.assertEqual(delivery.status, "pending")
        self.assertEqual(delivery.event_uid, f"evt_{event.id}")

        fake_response = MagicMock(status_code=200)
        with patch("apps.webhooks.services.requests.post", return_value=fake_response) as mocked:
            result = services.deliver_delivery(delivery.id)
        self.assertEqual(result.status, "delivered")
        self.assertEqual(result.attempts, 1)
        self.assertEqual(result.response_code, 200)
        url = mocked.call_args.args[0]
        headers = mocked.call_args.kwargs["headers"]
        body = mocked.call_args.kwargs["data"]
        self.assertEqual(url, "https://merchant.example.com/hook")
        self.assertEqual(headers["X-Tijara-Event-Id"], f"evt_{event.id}")
        self.assertEqual(headers["X-Tijara-Event-Type"], "order.created")
        expected = services.sign_payload("0123456789abcdef-secret", headers["X-Tijara-Timestamp"], body)
        self.assertEqual(headers["X-Tijara-Signature"], expected)
        self.assertTrue(services.verify_tijara_signature("0123456789abcdef-secret", headers, body))
        self.assertFalse(services.verify_tijara_signature("wrong-secret", headers, body))

        # Non-matching event type must not create a delivery
        from apps.webhooks.services import emit_event

        emit_event(order_store := Order.objects.get(pk=order["id"]).store, "order.cancelled", "order", order["id"], {})
        ev2 = OutboxEvent.objects.get(event_type="order.cancelled")
        self.assertEqual(services.process_outbox_event(ev2.id), 0)
        self.assertEqual(WebhookDelivery.objects.count(), 1)

    def test_failure_backoff_dead_letter_and_manual_retry(self):
        self._endpoint()
        self._order()
        event = OutboxEvent.objects.get(event_type="order.created")
        services.process_outbox_event(event.id)
        delivery = WebhookDelivery.objects.get()
        with patch("apps.webhooks.services.requests.post", side_effect=services.requests.ConnectionError("boom")):
            for _ in range(delivery.max_attempts):
                delivery = WebhookDelivery.objects.get(pk=delivery.id)
                delivery.next_attempt_at = None
                delivery.save(update_fields=["next_attempt_at"])
                services.deliver_delivery(delivery.id)
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, "dead_letter")
        self.assertEqual(delivery.attempts, delivery.max_attempts)
        self.assertIn("boom", delivery.last_error)

        with patch("apps.webhooks.services.requests.post", return_value=MagicMock(status_code=204)):
            r = self.client.post(f"/api/v1/stores/{self.store_id}/webhooks/deliveries/{delivery.id}/retry", {}, format="json", **self.auth(self.token))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["attempts"], delivery.max_attempts + 1)
        self.assertEqual(r.data["status"], "delivered")
        r = self.client.get(f"/api/v1/stores/{self.store_id}/webhooks/deliveries", **self.auth(self.token))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["results"][0]["attempts"], delivery.max_attempts + 1)
