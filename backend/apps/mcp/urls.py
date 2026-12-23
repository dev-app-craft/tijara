from django.urls import path

from apps.mcp import views

urlpatterns = [
    path("<int:store_id>/mcp/connections", views.McpConnectionListCreateView.as_view()),
    path("<int:store_id>/mcp/connections/<int:connection_id>", views.McpConnectionDetailView.as_view()),
    path("<int:store_id>/mcp/connections/<int:connection_id>/revoke", views.McpConnectionRevokeView.as_view()),
    path("<int:store_id>/mcp/connections/<int:connection_id>/audit-logs", views.McpConnectionAuditView.as_view()),
    path("<int:store_id>/mcp/approvals", views.McpApprovalListCreateView.as_view()),
    path("<int:store_id>/mcp/approvals/<int:approval_id>/approve", views.McpApprovalApproveView.as_view()),
    path("<int:store_id>/mcp/approvals/<int:approval_id>/reject", views.McpApprovalRejectView.as_view()),
]
