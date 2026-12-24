from django.urls import path

from apps.funnels import views

urlpatterns = [
    path("<int:store_id>/funnels", views.FunnelListCreateView.as_view()),
    path("<int:store_id>/funnels/<int:funnel_id>", views.FunnelDetailView.as_view()),
    path("<int:store_id>/funnels/<int:funnel_id>/publish", views.FunnelPublishView.as_view()),
    path("<int:store_id>/funnels/<int:funnel_id>/unpublish", views.FunnelUnpublishView.as_view()),
]

public_urlpatterns = [
    path("<slug:slug>/funnels/<slug:funnel_slug>", views.PublicFunnelView.as_view()),
    path("<slug:slug>/funnels/<slug:funnel_slug>/visit", views.PublicFunnelVisitView.as_view()),
    path("<slug:slug>/funnels/<slug:funnel_slug>/order", views.PublicFunnelOrderView.as_view()),
]
