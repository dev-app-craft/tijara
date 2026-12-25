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

    def test_private_and_credentialed_endpoint_urls_are_rejected(self):
        bad_urls = [
            "http://127.0.0.1/hook", "http://localhost:8000/hook", "http://169.254.169.254/latest/meta-data",
            "http://[::1]/hook", "http://10.0.0.5/hook", "http://192.168.1.10/hook",
            "http://user:pass@merchant.example.com/hook", "http://metadata.google.internal/hook",
        ]
        for bad in bad_urls:
            r = self.client.post(
                f"/api/v1/stores/{self.store_id}/webhooks",
                {"url": bad, "secret": "0123456789abcdef-secret", "events": ["order.created"]},
                format="json", **self.auth(self.token),
            )
            self.assertEqual(r.status_code, 400, (bad, r.data))
        ep = self._endpoint()
        r = self.client.patch(
            f"/api/v1/stores/{self.store_id}/webhooks/{ep['id']}",
            {"url": "http://127.0.0.1:8000/internal"}, format="json", **self.auth(self.token),
        )
        self.assertEqual(r.status_code, 400, r.data)
        self.assertEqual(
            MerchantWebhookEndpoint.objects.get(pk=ep["id"]).url, "https://merchant.example.com/hook"
        )

    def test_delivery_blocks_private_target_and_private_dns_resolution(self):
        from common.outbound import UnsafeOutboundURL, validate_outbound_url

        self._endpoint()
        MerchantWebhookEndpoint.objects.filter(store_id=self.store_id).update(url="http://127.0.0.1:8000/internal")
        self._order()
        event = OutboxEvent.objects.get(event_type="order.created")
        services.process_outbox_event(event.id)
        delivery = WebhookDelivery.objects.get()
        with patch("apps.webhooks.services.requests.post") as mocked:
            result = services.deliver_delivery(delivery.id)
        mocked.assert_not_called()
        self.assertEqual(result.status, "failed")
        self.assertIn("Blocked URL", result.last_error)

        fake = [(2, 1, 6, "", ("10.0.0.7", 443))]
        with patch("common.outbound.socket.getaddrinfo", return_value=fake):
            with self.assertRaises(UnsafeOutboundURL):
                validate_outbound_url("https://rebind.example.com/hook", resolve=True)

    def test_two_merchants_outbox_deliveries_and_retry_are_isolated(self):
        from apps.webhooks.tasks import process_outbox_event as process_task

        alpha_ep = self._endpoint(events=["*"])
        other = self.register("owner2@example.com", "Beta", "Beta Store")
        other_store = other["store"]["id"]
        r = self.client.post(
            f"/api/v1/stores/{other_store}/webhooks",
            {"url": "https://beta.example.com/hook", "secret": "fedcba9876543210-secret", "events": ["*"]},
            format="json", **self.auth(other["token"]),
        )
        self.assertEqual(r.status_code, 201, r.data)
        beta_ep = r.data

        self._order()
        event = OutboxEvent.objects.get(store_id=self.store_id, event_type="order.created")
        result = process_task.apply(args=[event.id])
        self.assertEqual(result.get(), 1)
        delivery = WebhookDelivery.objects.get()
        self.assertEqual(delivery.endpoint_id, alpha_ep["id"])
        self.assertEqual(WebhookDelivery.objects.filter(endpoint_id=beta_ep["id"]).count(), 0)

        r = self.client.get(f"/api/v1/stores/{other_store}/webhooks/deliveries", **self.auth(other["token"]))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["results"], [])
        r = self.client.get(f"/api/v1/stores/{other_store}/webhooks/outbox", **self.auth(other["token"]))
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data, [])
        r = self.client.post(
            f"/api/v1/stores/{other_store}/webhooks/deliveries/{delivery.id}/retry", {}, format="json",
            **self.auth(other["token"]),
        )
        self.assertEqual(r.status_code, 404)
        r = self.client.patch(
            f"/api/v1/stores/{other_store}/webhooks/{alpha_ep['id']}", {"is_active": False},
            format="json", **self.auth(other["token"]),
        )
        self.assertEqual(r.status_code, 404)
        self.assertTrue(MerchantWebhookEndpoint.objects.get(pk=alpha_ep["id"]).is_active)
