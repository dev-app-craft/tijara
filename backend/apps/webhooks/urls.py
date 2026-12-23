from django.urls import path

from apps.webhooks import views

urlpatterns = [
    path("<int:store_id>/webhooks", views.WebhookEndpointListCreateView.as_view()),
    path("<int:store_id>/webhooks/<int:endpoint_id>", views.WebhookEndpointDetailView.as_view()),
    path("<int:store_id>/webhooks/deliveries", views.WebhookDeliveryListView.as_view()),
    path("<int:store_id>/webhooks/deliveries/<int:delivery_id>/retry", views.WebhookDeliveryRetryView.as_view()),
    path("<int:store_id>/webhooks/outbox", views.OutboxEventListView.as_view()),
]
