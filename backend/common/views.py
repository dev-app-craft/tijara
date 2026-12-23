from django.core.cache import cache
from django.db import connection
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


@api_view(["GET"])
@permission_classes([AllowAny])
def healthz(request):
    return Response({"status": "ok", "service": "tijara-api"})


@api_view(["GET"])
@permission_classes([AllowAny])
def readyz(request):
    checks = {"database": False, "cache": False}
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        checks["database"] = True
    except Exception:
        checks["database"] = False
    try:
        key = "readyz:probe"
        cache.set(key, "ok", 10)
        checks["cache"] = cache.get(key) == "ok"
    except Exception:
        checks["cache"] = False
    ok = all(checks.values())
    return Response({"status": "ok" if ok else "degraded", "checks": checks}, status=200 if ok else 503)
