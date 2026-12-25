from django.urls import path

from apps.finance import views

urlpatterns = [
    path("<int:store_id>/finance/kpis", views.KpiView.as_view()),
    path("<int:store_id>/finance/report.pdf", views.FinanceReportPdfView.as_view()),
    path("<int:store_id>/reports/<str:report>", views.ReportView.as_view()),
    path("<int:store_id>/cod-settlements", views.CodSettlementListCreateView.as_view()),
    path("<int:store_id>/cod-settlements/<int:settlement_id>/transfer", views.CodSettlementTransferView.as_view()),
    path("<int:store_id>/cod-settlements/<int:settlement_id>/reconcile", views.CodSettlementReconcileView.as_view()),
    path("<int:store_id>/product-costs", views.ProductCostListCreateView.as_view()),
    path("<int:store_id>/expenses", views.ExpenseListCreateView.as_view()),
    path("<int:store_id>/documents", views.DocumentListCreateView.as_view()),
    path("<int:store_id>/documents/<int:document_id>/pdf", views.DocumentPdfView.as_view()),
]
