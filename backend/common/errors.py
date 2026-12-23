from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler

from common.middleware import get_request_id

CODE_BY_STATUS = {
    400: "bad_request",
    401: "authentication_failed",
    403: "permission_denied",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    424: "dependency_failed",
    429: "rate_limited",
    500: "server_error",
}


def api_exception_handler(exc, context):
    response = exception_handler(exc, context)
    request = context.get("request")
    if response is None:
        return None

    details = None
    if isinstance(exc, exceptions.ValidationError):
        code = "validation_error"
        message = "Validation failed."
        details = response.data
        response.data = None
    elif isinstance(exc, exceptions.APIException):
        code = getattr(exc, "default_code", None) or CODE_BY_STATUS.get(response.status_code, "error")
        if code == "invalid":
            code = CODE_BY_STATUS.get(response.status_code, "error")
        message = str(exc.detail)
        if isinstance(exc, exceptions.NotFound):
            message = "Not found."
        if response.status_code == status.HTTP_401_UNAUTHORIZED:
            code = "authentication_failed"
            message = "Authentication credentials were not provided or are invalid."
        if response.status_code == status.HTTP_403_FORBIDDEN and code in ("permission_denied", "forbidden", "error"):
            code = "permission_denied"
            message = "You do not have permission to perform this action."
        response.data = None
    else:
        code = CODE_BY_STATUS.get(response.status_code, "error")
        message = "Request failed."
        response.data = None

    response.data = {
        "error": {
            "code": code,
            "message": message,
            "details": details,
            "request_id": get_request_id() or (getattr(request, "request_id", None) if request else None),
        }
    }
    return response


def error_response(code, message, status_code=400, details=None):
    return Response(
        {"error": {"code": code, "message": message, "details": details, "request_id": get_request_id()}},
        status=status_code,
    )
