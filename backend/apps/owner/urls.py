from django.urls import path

from apps.owner import billing_views, views

owner_urlpatterns = [
    path("auth/login", views.OwnerLoginView.as_view()),
    path("auth/mfa", views.OwnerMfaView.as_view()),
    path("auth/logout", views.OwnerLogoutView.as_view()),
    path("me", views.OwnerMeView.as_view()),
    path("plans", views.PlanListCreateView.as_view()),
    path("plans/<int:plan_id>", views.PlanDetailView.as_view()),
    path("merchants", views.MerchantListView.as_view()),
    path("merchants/<int:merchant_id>", views.MerchantDetailView.as_view()),
    path("merchants/<int:merchant_id>/revoke-sessions", views.MerchantRevokeSessionsView.as_view()),
    path("subscriptions", views.SubscriptionListCreateView.as_view()),
    path("subscriptions/<int:subscription_id>", views.SubscriptionDetailView.as_view()),
    path("payment-requests", views.PaymentRequestListView.as_view()),
    path("payment-requests/<int:payment_id>/approve", views.PaymentRequestApproveView.as_view()),
    path("payment-requests/<int:payment_id>/reject", views.PaymentRequestRejectView.as_view()),
    path("activation-codes", views.ActivationCodeListView.as_view()),
    path("activation-codes/<int:code_id>/cancel", views.ActivationCodeCancelView.as_view()),
    path("security/events", views.SecurityEventListView.as_view()),
    path("security/incidents", views.IncidentListCreateView.as_view()),
    path("security/incidents/<int:incident_id>", views.IncidentDetailView.as_view()),
    path("security/incidents/<int:incident_id>/attach-events", views.IncidentAttachEventsView.as_view()),
    path("analytics/merchants", views.OwnerAnalyticsView.as_view()),
]

billing_urlpatterns = [
    path("subscription", billing_views.BillingSubscriptionView.as_view()),
    path("payment-requests", billing_views.BillingPaymentRequestListCreateView.as_view()),
    path("payment-requests/<int:payment_id>", billing_views.BillingPaymentRequestDetailView.as_view()),
    path("payment-requests/<int:payment_id>/receipt", billing_views.PaymentReceiptDownloadView.as_view()),
    path("payment-requests/<int:payment_id>/whatsapp", billing_views.BillingPaymentRequestWhatsappView.as_view()),
    path("redeem-code", billing_views.BillingRedeemCodeView.as_view()),
]

owner_console_urlpatterns = [
    path("payment-requests", billing_views.OwnerConsolePaymentListView.as_view()),
    path("payment-requests/<int:payment_id>/approve", billing_views.OwnerConsoleApproveView.as_view()),
    path("payment-requests/<int:payment_id>/reject", billing_views.OwnerConsoleRejectView.as_view()),
]
