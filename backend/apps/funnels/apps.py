from django.apps import AppConfig


class FunnelsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.funnels"

    def ready(self):
        from apps.funnels import signals  # noqa: F401
