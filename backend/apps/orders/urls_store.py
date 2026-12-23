from django.urls import path

from apps.orders import views

urlpatterns = [
    path("<int:store_id>/orders", views.StoreOrderListView.as_view()),
    path("<int:store_id>/orders/<int:order_id>", views.StoreOrderDetailView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/approve-payment", views.ApprovePaymentView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/reject-payment", views.RejectPaymentView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/reissue-download", views.ReissueDownloadView.as_view()),
]
