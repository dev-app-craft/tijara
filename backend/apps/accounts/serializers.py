from rest_framework import serializers

from apps.accounts.models import AuditLog, Membership, Store, User
from common.access import ROLE_CHOICES


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "full_name", "is_superuser"]
        read_only_fields = ["id", "email", "is_superuser"]


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    full_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    merchant_name = serializers.CharField(max_length=150)
    store_name = serializers.CharField(max_length=150)


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)


class StoreSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=80, required=False, allow_blank=True)

    class Meta:
        model = Store
        fields = ["id", "merchant", "name", "slug", "is_active", "currency", "settings", "created_at", "updated_at"]
        read_only_fields = ["id", "merchant", "created_at", "updated_at"]

    def validate_settings(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Settings must be an object.")
        return value


class MemberSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    email = serializers.EmailField(write_only=True)
    role = serializers.ChoiceField(choices=[c[0] for c in ROLE_CHOICES])
    is_active = serializers.BooleanField(default=True)

    class Meta:
        model = Membership
        fields = ["id", "user", "email", "role", "is_active", "created_at"]
        read_only_fields = ["id", "user", "created_at"]


class MemberUpdateSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=[c[0] for c in ROLE_CHOICES], required=False)
    is_active = serializers.BooleanField(required=False)


class AuditLogSerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = [
            "id", "actor_email", "action", "object_type", "object_id", "before", "after",
            "reason", "ip", "created_at",
        ]
