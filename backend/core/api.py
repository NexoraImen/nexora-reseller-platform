import uuid

from django.core.exceptions import ObjectDoesNotExist
from django.http import Http404, JsonResponse
from drf_spectacular.authentication import SessionScheme
from rest_framework.authentication import SessionAuthentication as DRFSessionAuthentication
from rest_framework.exceptions import APIException
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response


class SessionSchema(SessionScheme):
    target_class = "core.api.SessionAuthentication"


class SessionAuthentication(DRFSessionAuthentication):
    def authenticate_header(self, request):
        return "Session"


class Conflict(APIException):
    status_code = 409
    default_code = "version_conflict"
    default_detail = "اطلاعات تغییر کرده است؛ فهرست را تازه کنید و دوباره تلاش کنید."


class Pagination(PageNumberPagination):
    page_size_query_param = "per_page"
    max_page_size = 100

    def get_paginated_response_schema(self, schema):
        return {
            "type": "object",
            "required": ["data", "meta"],
            "properties": {
                "data": schema,
                "meta": {
                    "type": "object",
                    "required": ["page", "per_page", "total", "total_pages"],
                    "properties": {
                        key: {"type": "integer"} for key in ("page", "per_page", "total", "total_pages")
                    },
                },
            },
        }

    def get_paginated_response(self, data):
        return Response(
            {
                "data": data,
                "meta": {
                    "page": self.page.number,
                    "per_page": self.page.paginator.per_page,
                    "total": self.page.paginator.count,
                    "total_pages": self.page.paginator.num_pages,
                },
            }
        )


def exception_handler(exc, context):
    from rest_framework.views import exception_handler as drf_exception_handler

    if isinstance(exc, ObjectDoesNotExist):
        exc = Http404()
    response = drf_exception_handler(exc, context)
    if response is None:
        return response
    messages = {
        400: "اطلاعات واردشده معتبر نیست؛ فیلدها را بررسی کنید.",
        401: "برای ادامه وارد حساب خود شوید.",
        403: "اجازهٔ انجام این کار را ندارید.",
        404: "رکورد موردنظر پیدا نشد.",
        409: str(getattr(exc, "detail", "اطلاعات تغییر کرده است.")),
        429: "تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.",
    }
    response.data = {
        "error": {
            "code": getattr(exc, "default_code", "request_error"),
            "message_fa": messages.get(response.status_code, "درخواست انجام نشد."),
            "fields": response.data,
        },
        "request_id": str(uuid.uuid4()),
    }
    return response


def csrf_failure(request, reason=""):
    return JsonResponse(
        {"error": {"code": "csrf_failed", "message_fa": "نشست فرم معتبر نیست؛ صفحه را تازه کنید."}},
        status=403,
    )
