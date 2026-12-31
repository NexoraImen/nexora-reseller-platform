from django.http import JsonResponse

from .db import tenant_context
from .models import Reseller


class PrivateApiHeadersMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/"):
            response["X-Robots-Tag"] = "noindex, nofollow, noarchive"
        return response


class TenantMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if (
            request.path in {"/health/live", "/health/ready", "/api/v1/auth/csrf"}
            or request.path.startswith("/sub/")
            or request.path.startswith("/sub-assets/")
            or request.path.startswith("/api/v1/telegram/webhook/")
        ):
            response = self.get_response(request)
            if request.path.startswith("/api/"):
                response["Cache-Control"] = "no-store"
            return response
        user = request.user
        tenant_id = user.reseller_id if user.is_authenticated else None
        with tenant_context(tenant_id):
            if tenant_id and request.path != "/api/v1/auth/logout":
                if not Reseller.objects.filter(pk=tenant_id, status=Reseller.Status.ACTIVE).exists():
                    return JsonResponse(
                        {
                            "error": {
                                "code": "account_suspended",
                                "message_fa": "حساب نمایندگی فعال نیست. با پشتیبانی تماس بگیرید.",
                            }
                        },
                        status=403,
                    )
            response = self.get_response(request)
            response["Cache-Control"] = "no-store"
            return response
