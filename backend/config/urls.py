from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.catalog import urls as catalog_urls
from apps.orders import urls_public as orders_public_urls
from apps.crm import urls as crm_urls
from apps.finance import urls as finance_urls
from apps.marketing import urls as marketing_urls
from apps.mcp import urls as mcp_urls
from apps.owner import urls as owner_urls
from apps.storefront import urls as storefront_urls
from apps.funnels import urls as funnels_urls
from apps.orders import urls_store as orders_store_urls
from apps.returns import urls as returns_urls
from apps.webhooks import urls as webhooks_urls
from common.views import healthz, readyz

store_patterns = (
    catalog_urls.urlpatterns + orders_store_urls.urlpatterns
    + returns_urls.urlpatterns + crm_urls.urlpatterns + finance_urls.urlpatterns
    + webhooks_urls.urlpatterns + mcp_urls.urlpatterns + marketing_urls.urlpatterns
    + funnels_urls.urlpatterns
)
public_patterns = storefront_urls.public_urlpatterns + catalog_urls.public_urlpatterns + orders_public_urls.urlpatterns + marketing_urls.public_urlpatterns + funnels_urls.public_urlpatterns

urlpatterns = [
    path("admin/", admin.site.urls),
    path("healthz", healthz, name="healthz"),
    path("readyz", readyz, name="readyz"),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs"),
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/stores/<int:store_id>/storefront/", include(storefront_urls.storefront_urlpatterns)),
    path("api/v1/billing/", include(owner_urls.billing_urlpatterns)),
    path("api/owner/v1/", include(owner_urls.owner_urlpatterns)),
    path("api/v1/owner-console/", include(owner_urls.owner_console_urlpatterns)),
    path("api/v1/stores/", include(store_patterns)),
    path("api/v1/storefront/", include(public_patterns)),
    path("api/v1/downloads/<str:token>", __import__("apps.orders.views", fromlist=["DownloadView"]).DownloadView.as_view()),
    path("api/mcp/", __import__("apps.mcp.views", fromlist=["McpRpcView"]).McpRpcView.as_view()),
    path("api/v1/shipping/webhooks/<str:provider>", __import__("apps.orders.views", fromlist=["ShippingWebhookView"]).ShippingWebhookView.as_view()),
]
if settings.DEBUG:
    from django.http import Http404

    def _deny_private_media(request, path):
        raise Http404

    urlpatterns.insert(0, path("media/payment_receipts/<path:path>", _deny_private_media))
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
