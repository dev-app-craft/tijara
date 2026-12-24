from django.urls import path

from apps.orders import views

urlpatterns = [
    path("<int:store_id>/orders", views.StoreOrderListView.as_view()),
    path("<int:store_id>/orders/overview", views.StoreOrderOverviewView.as_view()),
    path("<int:store_id>/orders/<int:order_id>", views.StoreOrderDetailView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/approve-payment", views.ApprovePaymentView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/reject-payment", views.RejectPaymentView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/reissue-download", views.ReissueDownloadView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/confirm", views.StoreOrderConfirmView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/assemble", views.StoreOrderAssembleView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/shipment", views.StoreOrderShipmentView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/cancel", views.StoreOrderCancelView.as_view()),
    path("<int:store_id>/orders/<int:order_id>/edit", views.StoreOrderEditView.as_view()),
    path("<int:store_id>/warehouses", views.StoreWarehouseListCreateView.as_view()),
    path("<int:store_id>/warehouses/<int:warehouse_id>/adjust", views.StoreWarehouseAdjustView.as_view()),
    path("<int:store_id>/inventory", views.StoreInventoryListView.as_view()),
    path("<int:store_id>/shipping/providers", views.ShippingProvidersView.as_view()),
    path("<int:store_id>/shipping/integrations/<str:provider>", views.ShippingIntegrationView.as_view()),
]
