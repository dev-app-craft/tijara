from django.urls import path

from apps.crm import views

urlpatterns = [
    path("<int:store_id>/customers", views.CustomerListCreateView.as_view()),
    path("<int:store_id>/customers/<int:customer_id>", views.CustomerDetailView.as_view()),
    path("<int:store_id>/customers/<int:customer_id>/merge", views.CustomerMergeView.as_view()),
    path("<int:store_id>/reviews", views.ReviewListCreateView.as_view()),
    path("<int:store_id>/reviews/<int:review_id>/moderate", views.ReviewModerateView.as_view()),
]
