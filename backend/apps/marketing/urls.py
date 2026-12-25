from django.urls import path

from apps.marketing import views

urlpatterns = [
    path("<int:store_id>/marketing/integrations", views.TrackingIntegrationListView.as_view()),
    path("<int:store_id>/marketing/integrations/<str:provider>", views.TrackingIntegrationDetailView.as_view()),
    path("<int:store_id>/marketing/events", views.MarketingEventListCreateView.as_view()),
]

public_urlpatterns = [
    path("<str:slug>/tracking", views.PublicTrackingConfigView.as_view()),
    path("<str:slug>/tracking/events", views.PublicTrackingEventView.as_view()),
    path("<str:slug>/tracking/consent", views.PublicTrackingConsentView.as_view()),
]
