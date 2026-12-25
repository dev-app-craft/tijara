"""Shipping provider adapters.

Only the official ZR Express contract (docs.zrexpress.app, X-Tenant + X-Api-Key) is implemented
against a real provider. Yalidine and Ecotrack remain blocked until official documentation and
accounts are supplied. MockAdapter is explicitly test-only and never selected implicitly.
"""
import hashlib
import hmac
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone as dt_timezone

import requests
from django.conf import settings
from rest_framework import exceptions


class AdapterError(exceptions.APIException):
    status_code = 502
    default_code = "shipping_adapter_error"
    default_detail = "Shipping provider request failed."


class AdapterBlocked(exceptions.APIException):
    status_code = 424
    default_code = "shipping_provider_blocked"
    default_detail = "Shipping provider is blocked pending official documentation and credentials."


class AdapterBlockedOfficial(AdapterBlocked):
    default_detail = "Official documentation and production credentials are required for this provider."


class AdapterNotSupported(exceptions.APIException):
    status_code = 424
    default_code = "shipping_capability_not_verified"
    default_detail = "This capability is not verified in the official provider documentation."


class AdapterTimeout(AdapterError):
    status_code = 504
    default_code = "shipping_provider_timeout"
    default_detail = "Shipping provider timed out."


@dataclass
class ShipmentResult:
    tracking_number: str
    status: str = "created"
    external_id: str = ""
    raw: dict = field(default_factory=dict)


@dataclass
class TrackingResult:
    status: str
    occurred_at: datetime | None = None
    raw: dict = field(default_factory=dict)


class BaseShippingAdapter:
    code = ""
    status = ""
    supports_cancel = False
    supports_webhooks = False

    def __init__(self, integration=None):
        self.integration = integration

    def create_shipment(self, order, request=None):
        raise AdapterBlockedOfficial()

    def cancel_shipment(self, shipment):
        raise AdapterNotSupported()

    def get_tracking(self, tracking_number):
        raise AdapterBlockedOfficial()

    def get_rates(self, wilaya_code, commune_code=""):
        raise AdapterNotSupported()

    def verify_webhook(self, raw_body, headers):
        raise AdapterNotSupported()


class ZRExpressAdapter(BaseShippingAdapter):
    """Official ZR Express API — https://docs.zrexpress.app (fetched 2026-12-22).

    Verified operations: create parcel (POST /api/v1/parcels), tracking
    (GET /api/v1/parcels/{trackingNumber}), delivery pricing (GET /api/v1/delivery-pricing/rates).
    No cancel endpoint or webhook signature is defined in the fetched official documentation.
    """

    code = "zr_express"
    status = "VERIFIED_OFFICIAL"
    BASE_URL = "https://api.zrexpress.app/api/v1"
    supports_cancel = False
    supports_webhooks = False

    def _credentials(self):
        from .crypto import decrypt_credentials

        creds = decrypt_credentials((self.integration.credentials if self.integration else {}) or {})
        tenant = creds.get("tenant")
        api_key = creds.get("api_key")
        if not tenant or not api_key:
            raise AdapterBlocked("ZR Express requires X-Tenant and X-Api-Key credentials.")
        return creds

    def _headers(self):
        creds = self._credentials()
        return {
            "X-Tenant": creds["tenant"],
            "X-Api-Key": creds["api_key"],
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

    def _request(self, method, path, **kwargs):
        url = f"{self.BASE_URL}{path}"
        try:
            response = requests.request(method, url, headers=self._headers(), timeout=settings.SHIPPING_TIMEOUT_SECONDS, **kwargs)
        except requests.Timeout as exc:
            raise AdapterTimeout() from exc
        except requests.RequestException as exc:
            raise AdapterError("Could not reach ZR Express.") from exc
        if response.status_code in (401, 403):
            raise AdapterError("ZR Express rejected the credentials.")
        if response.status_code >= 400:
            raise AdapterError(f"ZR Express returned HTTP {response.status_code}.")
        try:
            return response.json()
        except ValueError as exc:
            raise AdapterError("ZR Express returned a non-JSON response.") from exc

    def build_create_payload(self, order):
        creds = self._credentials()
        required = ["customer_id", "city_territory_id", "district_territory_id"]
        missing = [key for key in required if not creds.get(key)]
        if missing:
            raise AdapterBlocked("ZR Express requires territory and supplier customer mapping: " + ", ".join(missing))
        phone = "".join(ch for ch in order.phone if ch.isdigit())
        if phone.startswith("0"):
            phone = "+213" + phone[1:]
        delivery_type = "pickup-point" if order.delivery_method == "stopdesk" else "home"
        payload = {
            "customer": {
                "customerId": creds["customer_id"],
                "name": order.customer_name[:100],
                "phone": {"number1": phone},
            },
            "orderedProducts": [
                {
                    "productName": item.name_snapshot[:120],
                    "unitPrice": float(item.unit_price),
                    "quantity": item.quantity,
                    "stockType": creds.get("stock_type", "none"),
                }
                for item in order.items.all()
                if not item.kind == "digital"
            ],
            "deliveryType": delivery_type,
            "description": f"Order {order.number}"[:250],
            "amount": float(order.total),
            "deliveryAddress": {
                "cityTerritoryId": creds["city_territory_id"],
                "districtTerritoryId": creds["district_territory_id"],
                "street": (order.address or "")[:200],
            },
        }
        if delivery_type == "pickup-point":
            if not creds.get("hub_id"):
                raise AdapterBlocked("ZR Express pickup-point requires hub_id mapping.")
            payload["hubId"] = creds["hub_id"]
        if creds.get("external_id_prefix"):
            payload["ExternalId"] = f"{creds['external_id_prefix']}-{order.number}"[:100]
        return payload

    def create_shipment(self, order, request=None):
        payload = self.build_create_payload(order)
        data = self._request("POST", "/parcels", json=payload)
        body = data.get("data", data) if isinstance(data, dict) else {}
        tracking = body.get("trackingNumber") or body.get("tracking_number")
        external_id = str(body.get("id") or body.get("_id") or "")
        if not tracking:
            raise AdapterError("ZR Express response did not contain a tracking number.")
        return ShipmentResult(tracking_number=str(tracking), status="created", external_id=external_id, raw=data)

    def get_tracking(self, tracking_number):
        data = self._request("GET", f"/parcels/{tracking_number}")
        body = data.get("data", data) if isinstance(data, dict) else {}
        return TrackingResult(status=str(body.get("status", "in_transit")), raw=data)

    def get_rates(self, wilaya_code, commune_code=""):
        return self._request("GET", "/delivery-pricing/rates")


class YalidineAdapter(BaseShippingAdapter):
    code = "yalidine"
    status = "BLOCKED_NEEDS_OFFICIAL_DOCS"
    supports_cancel = False
    supports_webhooks = False

    def _blocked(self):
        raise AdapterBlockedOfficial(
            "Yalidine is BLOCKED_NEEDS_OFFICIAL_DOCS: official documentation and production credentials "
            "have not been supplied. Only the mock adapter may be used in tests."
        )

    create_shipment = get_tracking = get_rates = cancel_shipment = verify_webhook = lambda self, *a, **k: self._blocked()


class EcotrackAdapter(BaseShippingAdapter):
    code = "ecotrack"
    status = "BLOCKED_NEEDS_OFFICIAL_DOCS"
    supports_cancel = False
    supports_webhooks = False

    def _blocked(self):
        raise AdapterBlockedOfficial(
            "Ecotrack is BLOCKED_NEEDS_OFFICIAL_DOCS: per-tenant official documentation has not been supplied."
        )

    create_shipment = get_tracking = get_rates = cancel_shipment = verify_webhook = lambda self, *a, **k: self._blocked()


class MockAdapter(BaseShippingAdapter):
    """Explicit test-only mock. Selected only by provider code `mock`."""

    code = "mock"
    status = "TEST_ONLY_MOCK"
    supports_cancel = True
    supports_webhooks = True

    def create_shipment(self, order, request=None):
        return ShipmentResult(
            tracking_number=f"MOCK-{order.number}", status="created",
            external_id=f"mock-{order.id}", raw={"mock": True, "trackingNumber": f"MOCK-{order.number}"},
        )

    def cancel_shipment(self, shipment):
        return {"status": "cancelled", "mock": True}

    def get_tracking(self, tracking_number):
        return TrackingResult(status="in_transit", raw={"mock": True, "status": "in_transit"})

    def get_rates(self, wilaya_code, commune_code=""):
        return {"wilaya_code": wilaya_code, "commune_code": commune_code, "home": "500.00", "stopdesk": "350.00", "mock": True}

    def verify_webhook(self, raw_body, headers):
        from .crypto import decrypt_value

        secret = decrypt_value((self.integration.webhook_secret if self.integration else "") or "")
        if not secret:
            raise AdapterNotSupported("Mock webhook secret is not configured.")
        signature = headers.get("X-Tijara-Signature", "")
        expected = "sha256=" + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            raise exceptions.AuthenticationFailed("Invalid webhook signature.")
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise exceptions.ValidationError({"body": ["Invalid JSON."]}) from exc
        for key in ("event_id", "tracking_number", "status", "occurred_at"):
            if not payload.get(key):
                raise exceptions.ValidationError({key: ["This field is required."]})
        try:
            payload["occurred_at"] = datetime.fromisoformat(str(payload["occurred_at"]).replace("Z", "+00:00"))
        except ValueError as exc:
            raise exceptions.ValidationError({"occurred_at": ["Invalid ISO timestamp."]}) from exc
        if payload["occurred_at"].tzinfo is None:
            payload["occurred_at"] = payload["occurred_at"].replace(tzinfo=dt_timezone.utc)
        return payload


ADAPTERS = {
    "zr_express": ZRExpressAdapter,
    "yalidine": YalidineAdapter,
    "ecotrack": EcotrackAdapter,
    "mock": MockAdapter,
}


def mock_allowed():
    return bool(getattr(settings, "SHIPPING_ALLOW_MOCK", False))


def get_adapter(provider, integration=None):
    if provider == "mock" and not mock_allowed():
        raise AdapterNotSupported("Mock shipping provider is disabled in production.")
    cls = ADAPTERS.get(provider)
    if cls is None:
        raise AdapterNotSupported("Unknown shipping provider.")
    return cls(integration)


def adapter_for(provider, integration=None):
    """Selects the adapter for a provider, honouring an integration's explicit mock mode."""
    if integration is not None and (integration.settings or {}).get("mode") == "mock":
        if not mock_allowed():
            raise AdapterNotSupported("Mock shipping mode is disabled in production.")
        return MockAdapter(integration)
    return get_adapter(provider, integration)
