import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings

PREFIX = "enc:v1:"


def _fernet():
    raw = getattr(settings, "SHIPPING_ENCRYPTION_KEY", "") or settings.SECRET_KEY
    key = base64.urlsafe_b64encode(hashlib.sha256(str(raw).encode()).digest())
    return Fernet(key)


def encrypt_value(value):
    if value is None or value == "":
        return value
    text = str(value)
    if text.startswith(PREFIX):
        return text
    return PREFIX + _fernet().encrypt(text.encode()).decode()


def decrypt_value(value):
    if not isinstance(value, str) or not value.startswith(PREFIX):
        return value
    try:
        return _fernet().decrypt(value[len(PREFIX):].encode()).decode()
    except InvalidToken as exc:
        raise ValueError("Stored shipping secret could not be decrypted.") from exc


def encrypt_credentials(credentials):
    return {str(k): encrypt_value(v) for k, v in (credentials or {}).items()}


def decrypt_credentials(credentials):
    return {str(k): decrypt_value(v) for k, v in (credentials or {}).items()}


def is_encrypted(value):
    return isinstance(value, str) and value.startswith(PREFIX)
