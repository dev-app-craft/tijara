from django.urls import path

from apps.returns import views

urlpatterns = [
    path("<int:store_id>/returns", views.ReturnListCreateView.as_view()),
    path("<int:store_id>/returns/<int:return_id>", views.ReturnDetailView.as_view()),
    path("<int:store_id>/returns/<int:return_id>/receive", views.ReturnReceiveView.as_view()),
    path("<int:store_id>/returns/<int:return_id>/inspect", views.ReturnInspectView.as_view()),
    path("<int:store_id>/returns/<int:return_id>/approve", views.ReturnApproveView.as_view()),
    path("<int:store_id>/returns/<int:return_id>/reject", views.ReturnRejectView.as_view()),
    path("<int:store_id>/returns/<int:return_id>/complete", views.ReturnCompleteView.as_view()),
    path("<int:store_id>/returns/<int:return_id>/exchange", views.ReturnExchangeView.as_view()),
    path("<int:store_id>/returns/<int:return_id>/refunds", views.ReturnRefundView.as_view()),
]
