from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from apps.accounts.models import AuditLog, Membership, Merchant, Store, User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    ordering = ("email",)
    list_display = ("email", "full_name", "is_active", "is_platform_staff")
    fieldsets = ((None, {"fields": ("email", "password", "full_name", "is_active", "is_platform_staff")}),)
    add_fieldsets = ((None, {"fields": ("email", "password1", "password2")}),)


admin.site.register([Merchant, Store, Membership, AuditLog])
