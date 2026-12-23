from django.db import models

from common.models import TimeStampedModel


class McpConnection(TimeStampedModel):
    LEVEL_CHOICES = [
        ("read_only", "Read only"),
        ("operate_with_approval", "Operate with approval"),
        ("restricted_automation", "Restricted automation"),
        ("advanced_authorized_control", "Advanced authorized control"),
    ]
    merchant = models.ForeignKey("accounts.Merchant", on_delete=models.CASCADE, related_name="mcp_connections")
    store = models.ForeignKey("accounts.Store", null=True, blank=True, on_delete=models.SET_NULL, related_name="mcp_connections")
    name = models.CharField(max_length=120)
    token_hash = models.CharField(max_length=64, unique=True)
    token_hint = models.CharField(max_length=12, blank=True)
    level = models.CharField(max_length=40, choices=LEVEL_CHOICES, default="read_only")
    scopes = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    rate_limit_per_minute = models.PositiveIntegerField(default=60)
    last_used_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-id"]


class McpApproval(TimeStampedModel):
    STATUS_CHOICES = [
        ("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected"),
        ("expired", "Expired"), ("consumed", "Consumed"),
    ]
    connection = models.ForeignKey(McpConnection, on_delete=models.CASCADE, related_name="approvals")
    tool = models.CharField(max_length=80)
    arguments_hash = models.CharField(max_length=64)
    arguments_preview = models.JSONField(default=dict, blank=True)
    resource_id = models.CharField(max_length=120, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    token_hash = models.CharField(max_length=64, blank=True, db_index=True)
    expires_at = models.DateTimeField()
    decided_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    decided_at = models.DateTimeField(null=True, blank=True)
    consumed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["connection", "status"])]


class McpAuditLog(models.Model):
    connection = models.ForeignKey(McpConnection, null=True, blank=True, on_delete=models.SET_NULL, related_name="audit_logs")
    merchant = models.ForeignKey("accounts.Merchant", null=True, blank=True, on_delete=models.SET_NULL, related_name="mcp_audit_logs")
    store = models.ForeignKey("accounts.Store", null=True, blank=True, on_delete=models.SET_NULL, related_name="mcp_audit_logs")
    tool = models.CharField(max_length=80, blank=True)
    level = models.CharField(max_length=40, blank=True)
    allowed = models.BooleanField(default=False)
    reason = models.CharField(max_length=200, blank=True)
    arguments_hash = models.CharField(max_length=64, blank=True)
    resource_id = models.CharField(max_length=120, blank=True)
    ip = models.CharField(max_length=64, blank=True)
    request_id = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["merchant", "created_at"])]
