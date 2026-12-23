from django.urls import path

from apps.storefront import views

storefront_urlpatterns = [
    path("design", views.StoreDesignView.as_view()),
    path("pages", views.StorePageListCreateView.as_view()),
    path("pages/<int:page_id>", views.StorePageDetailView.as_view()),
    path("pages/<int:page_id>/publish", views.StorePagePublishView.as_view()),
    path("pages/<int:page_id>/approve-publish", views.StorePageApprovePublishView.as_view()),
    path("pages/<int:page_id>/unpublish", views.StorePageUnpublishView.as_view()),
    path("pages/<int:page_id>/versions", views.StorePageVersionsView.as_view()),
    path("pages/<int:page_id>/rollback", views.StorePageRollbackView.as_view()),
    path("domains", views.StoreDomainListCreateView.as_view()),
    path("domains/<int:domain_id>", views.StoreDomainDetailView.as_view()),
]

public_urlpatterns = [
    path("current", views.PublicCurrentStoreView.as_view()),
    path("<slug:slug>/pages/<slug:page_slug>", views.PublicPageView.as_view()),
    path("<slug:slug>/pages/<slug:page_slug>/html", views.PublicPageHtmlView.as_view()),
]
