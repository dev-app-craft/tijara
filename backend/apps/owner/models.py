from decimal import Decimal

from django.db import models

from common.models import TimeStampedModel


class OwnerMembership(TimeStampedModel):
    ROLE_CHOICES = [
        ("super_admin", "Super admin"), ("finance_admin", "Finance admin"),
        ("support_admin", "Support admin"), ("security_admin", "Security admin"),
        ("analytics_admin", "Analytics admin"),
    ]
    user = models.OneToOneField("accounts.User", on_delete=models.CASCADE, related_name="owner_membership")
    role = models.CharField(max_length=30, choices=ROLE_CHOICES)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["id"]


class OwnerTotp(models.Model):
    user = models.OneToOneField("accounts.User", on_delete=models.CASCADE, related_name="owner_totp")
    secret = models.CharField(max_length=64)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class OwnerSession(models.Model):
    user = models.ForeignKey("accounts.User", on_delete=models.CASCADE, related_name="owner_sessions")
    token_hash = models.CharField(max_length=64, unique=True)
    mfa_verified = models.BooleanField(default=False)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    ip = models.CharField(max_length=64, blank=True)
    user_agent = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]


class SecurityEvent(models.Model):
    TYPE_CHOICES = [
        ("login_failed", "Login failed"), ("rate_limit", "Rate limit"), ("suspicious_session", "Suspicious session"),
        ("cross_tenant", "Cross tenant access"), ("privilege_escalation", "Privilege escalation"),
        ("mcp", "MCP anomaly"), ("webhook_abuse", "Webhook abuse"), ("api_anomaly", "API anomaly"),
        ("admin_action", "Admin action"),
    ]
    SEVERITY_CHOICES = [("info", "Info"), ("warning", "Warning"), ("high", "High"), ("critical", "Critical")]
    event_type = models.CharField(max_length=30, choices=TYPE_CHOICES)
    severity = models.CharField(max_length=10, choices=SEVERITY_CHOICES, default="info")
    merchant = models.ForeignKey("accounts.Merchant", null=True, blank=True, on_delete=models.SET_NULL, related_name="security_events")
    user = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="security_events")
    ip = models.CharField(max_length=64, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    incident = models.ForeignKey("owner.SecurityIncident", null=True, blank=True, on_delete=models.SET_NULL, related_name="events")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["event_type", "created_at"]), models.Index(fields=["merchant", "created_at"])]


class SecurityIncident(TimeStampedModel):
    STATUS_CHOICES = [("open", "Open"), ("investigating", "Investigating"), ("resolved", "Resolved")]
    SEVERITY_CHOICES = [("low", "Low"), ("medium", "Medium"), ("high", "High"), ("critical", "Critical")]
    title = models.CharField(max_length=200)
    summary = models.TextField(blank=True)
    severity = models.CharField(max_length=10, choices=SEVERITY_CHOICES, default="medium")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="open")
    merchant = models.ForeignKey("accounts.Merchant", null=True, blank=True, on_delete=models.SET_NULL, related_name="security_incidents")
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    assigned_to = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    resolution_note = models.TextField(blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]


class Plan(TimeStampedModel):
    code = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=120)
    price_monthly = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    limits = models.JSONField(default=dict, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["price_monthly", "id"]


class Subscription(TimeStampedModel):
    STATUS_CHOICES = [
        ("trialing", "Trialing"), ("active", "Active"), ("past_due", "Past due"),
        ("expired", "Expired"), ("cancelled", "Cancelled"),
    ]
    merchant = models.ForeignKey("accounts.Merchant", on_delete=models.CASCADE, related_name="subscriptions")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="subscriptions")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="active")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    cancel_at_period_end = models.BooleanField(default=False)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["merchant", "status"])]


class SubscriptionHistory(models.Model):
    subscription = models.ForeignKey(Subscription, on_delete=models.CASCADE, related_name="history")
    action = models.CharField(max_length=40)
    from_status = models.CharField(max_length=20, blank=True)
    to_status = models.CharField(max_length=20, blank=True)
    from_plan = models.CharField(max_length=40, blank=True)
    to_plan = models.CharField(max_length=40, blank=True)
    months = models.PositiveIntegerField(default=0)
    note = models.CharField(max_length=255, blank=True)
    actor = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]


def receipt_upload_path(instance, filename):
    return f"payment_receipts/{instance.merchant_id}/{filename}"


class PaymentRequest(TimeStampedModel):
    STATUS_CHOICES = [
        ("pending_verification", "Pending verification"), ("approved", "Approved"), ("rejected", "Rejected"),
    ]
    merchant = models.ForeignKey("accounts.Merchant", on_delete=models.CASCADE, related_name="payment_requests")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="payment_requests")
    duration_months = models.PositiveSmallIntegerField(default=1)
    reference = models.CharField(max_length=80, unique=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default="pending_verification")
    receipt_file = models.FileField(upload_to=receipt_upload_path, blank=True)
    receipt_sha256 = models.CharField(max_length=64, blank=True)
    whatsapp_sent_at = models.DateTimeField(null=True, blank=True)
    submitted_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["merchant", "status"])]


class ActivationCode(TimeStampedModel):
    merchant = models.ForeignKey("accounts.Merchant", on_delete=models.CASCADE, related_name="activation_codes")
    payment = models.ForeignKey(PaymentRequest, null=True, blank=True, on_delete=models.SET_NULL, related_name="activation_codes")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="activation_codes")
    duration_months = models.PositiveSmallIntegerField(default=1)
    code_hash = models.CharField(max_length=64, unique=True)
    code_hint = models.CharField(max_length=12, blank=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-id"]
