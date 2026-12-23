from django.urls import path

from apps.accounts import views

urlpatterns = [
    path("auth/register", views.RegisterView.as_view()),
    path("auth/login", views.LoginView.as_view()),
    path("auth/logout", views.LogoutView.as_view()),
    path("auth/me", views.MeView.as_view()),
    path("stores", views.StoreListCreateView.as_view()),
    path("stores/<int:store_id>", views.StoreDetailView.as_view()),
    path("stores/<int:store_id>/members", views.StoreMembersView.as_view()),
    path("stores/<int:store_id>/members/<int:member_id>", views.StoreMemberDetailView.as_view()),
    path("stores/<int:store_id>/audit", views.StoreAuditView.as_view()),
]
