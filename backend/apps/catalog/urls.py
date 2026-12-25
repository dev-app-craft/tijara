from django.urls import path

from apps.catalog import views

urlpatterns = [
    path("<int:store_id>/categories", views.CategoryListCreateView.as_view()),
    path("<int:store_id>/categories/<int:category_id>", views.CategoryDetailView.as_view()),
    path("<int:store_id>/products", views.ProductListCreateView.as_view()),
    path("<int:store_id>/products/<int:product_id>", views.ProductDetailView.as_view()),
    path("<int:store_id>/products/<int:product_id>/variants", views.ProductVariantCreateView.as_view()),
    path("<int:store_id>/products/<int:product_id>/variants/<int:variant_id>", views.VariantDetailView.as_view()),
    path("<int:store_id>/products/<int:product_id>/media", views.ProductMediaUploadView.as_view()),
    path("<int:store_id>/products/<int:product_id>/media/<int:media_id>", views.ProductMediaDeleteView.as_view()),
    path("<int:store_id>/products/<int:product_id>/digital-asset", views.DigitalAssetUploadView.as_view()),
    path("<int:store_id>/coupons", views.CouponListCreateView.as_view()),
    path("<int:store_id>/coupons/<int:coupon_id>", views.CouponDetailView.as_view()),
]

public_urlpatterns = [
    path("<slug:slug>", views.PublicStorefrontView.as_view()),
    path("<slug:slug>/products/<slug:product_slug>", views.PublicProductDetailView.as_view()),
    path("<slug:slug>/carts", views.PublicCartCreateView.as_view()),
    path("<slug:slug>/carts/<uuid:token>", views.PublicCartDetailView.as_view()),
    path("<slug:slug>/carts/<uuid:token>/items", views.PublicCartItemsView.as_view()),
    path("<slug:slug>/carts/<uuid:token>/items/<int:item_id>", views.PublicCartItemDetailView.as_view()),
    path("<slug:slug>/carts/<uuid:token>/coupon", views.PublicCartCouponView.as_view()),
]
