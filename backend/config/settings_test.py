from .settings import *  # noqa

CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "tijara-tests"}}
CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
MEDIA_ROOT = BASE_DIR / "test_media"
PRIVATE_MEDIA_ROOT = BASE_DIR / "test_private_media"
SHIPPING_MODE = "mock"
SHIPPING_ALLOW_MOCK = True
SHIPPING_ENCRYPTION_KEY = "test-shipping-encryption-key"
