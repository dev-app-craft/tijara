from django.urls import path

from apps.orders import views

urlpatterns = [
    path("<slug:slug>/checkout", views.PublicCheckoutView.as_view()),
]
