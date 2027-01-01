import json
import threading
import time as _time
from datetime import datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth import login, logout
from django.core.exceptions import RequestDataTooBig
from django.db import transaction
from django.db.models import Count, Prefetch, Q, Sum
from django.db.models.functions import TruncDate
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt, csrf_protect
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import GenericAPIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from . import connectix as cx
from . import services, sub_filter, sub_guard, sub_proxy
from . import telegram as tg
from .api import Conflict
from .models import (
    AuditLog,
    Customer,
    CustomerSubDevice,
    PlanPriceHistory,
    PlanRule,
    PurchaseOrder,
    Reseller,
    TelegramBot,
    TelegramUpdateLog,
    WalletAccount,
    WalletEntry,
    WalletJournal,
)
from .policy import PERMISSIONS, PROFILES
from .serializers import (
    AdminCustomerCreateInput,
    AdminPlanCheckPriceInput,
    AdminPlanCreateInput,
    AdminPlanRuleInput,
    AuditOutput,
    BotConfigInput,
    BotStatusInput,
    ConnectixLinkInput,
    ConnectixUnlinkInput,
    CustomerConnectixDeletePlanInput,
    CustomerConnectixExtendInput,
    CustomerConnectixToggleInput,
    CustomerInput,
    CustomerOutput,
    CustomerServiceUpdateInput,
    CustomerSubGuardUpdateInput,
    DashboardOutput,
    LoginInput,
    MeOutput,
    OrderResolveInput,
    PasswordInput,
    PlanPolicyBatchInput,
    ProvisionOrderInput,
    PurchaseOrderOutput,
    ResellerInput,
    ResellerOutput,
    ResellerRetailPriceBatchInput,
    SubscriptionBrandingInput,
    SubscriptionNodeScanInput,
    VersionInput,
    WalletAdjustmentInput,
    WalletJournalOutput,
)


def envelope(name, serializer):
    return inline_serializer(name=name, fields={"data": serializer})


RESELLER_RESPONSE = envelope("ResellerResponse", ResellerOutput())
CUSTOMER_RESPONSE = envelope("CustomerResponse", CustomerOutput())


@extend_schema(
    responses=envelope(
        "CsrfResponse", inline_serializer(name="CsrfToken", fields={"csrf_token": serializers.CharField()})
    ),
    auth=[],
)
@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def csrf(request):
    return JsonResponse({"data": {"csrf_token": get_token(request)}})


def validated(serializer_class, request, *, partial=False):
    serializer = serializer_class(data=request.data, partial=partial)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def _parse_uuid_param(raw: str, field_name: str = "reseller_id") -> UUID:
    try:
        return UUID(str(raw).strip())
    except (ValueError, TypeError, AttributeError):
        raise ValidationError({field_name: "شناسهٔ نماینده معتبر نیست."}) from None


def _attach_live_service(rows: list[dict]) -> None:
    client_ids = [str(row["connectix_client_id"]) for row in rows if row.get("connectix_client_id")]
    try:
        live_map = cx.get_live_clients_map(client_ids) if client_ids else {}
    except Exception:
        live_map = {}
    for row in rows:
        cid = str(row["connectix_client_id"]) if row.get("connectix_client_id") else ""
        row["live_service"] = live_map.get(cid) if cid else None


@method_decorator(csrf_protect, name="dispatch")
class Login(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get_authenticate_header(self, request):
        return "Session"

    @extend_schema(
        request=LoginInput,
        responses=envelope(
            "LoginResponse",
            inline_serializer(name="Authenticated", fields={"authenticated": serializers.BooleanField()}),
        ),
    )
    def post(self, request):
        user = services.authenticate_user(request, **validated(LoginInput, request))
        login(request, user)
        return Response({"data": {"authenticated": True}})


class Logout(APIView):
    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        logout(request)
        return Response(status=204)


class Me(APIView):
    @extend_schema(responses=envelope("MeResponse", MeOutput()))
    def get(self, request):
        user = request.user
        tenant = Reseller.objects.filter(pk=user.reseller_id).first() if user.reseller_id else None
        return Response(
            {
                "data": {
                    "username": user.username,
                    "role": "admin" if user.is_superuser else "reseller",
                    "reseller": ResellerOutput(tenant).data if tenant else None,
                    "permission_registry": PERMISSIONS if user.is_superuser else {},
                    "profiles": PROFILES if user.is_superuser else {},
                }
            }
        )


class Dashboard(APIView):
    @extend_schema(
        responses=envelope("DashboardResponse", DashboardOutput()),
        parameters=[OpenApiParameter("days", int, enum=[7, 30, 90], default=30)],
    )
    def get(self, request):
        if request.user.is_superuser:
            services.require_admin(request.user)
            resellers = Reseller.objects.using("control").filter(is_direct_admin=False)
            customers = Customer.objects.using("control")
            counts = {
                "resellers": resellers.count(),
                "active_resellers": resellers.filter(status=Reseller.Status.ACTIVE).count(),
                "recent_records": ResellerOutput(resellers.order_by("-created_at", "id")[:5], many=True).data,
                "recent_activities": AuditOutput(
                    AuditLog.objects.using("control").order_by("-created_at", "id")[:5], many=True
                ).data,
            }
        else:
            services.require_permission(request.user, "customers.read")
            customers = Customer.objects.filter(reseller_id=request.user.reseller_id)
            counts = {
                "recent_records": CustomerOutput(customers.order_by("-created_at", "id")[:5], many=True).data
            }
        if set(request.query_params) - {"days"} or len(request.query_params.getlist("days")) > 1:
            raise ValidationError("پارامتر بازهٔ زمانی مجاز نیست.")
        raw_days = request.query_params.get("days", "30")
        if raw_days not in {"7", "30", "90"}:
            raise ValidationError({"days": "بازهٔ زمانی باید ۷، ۳۰ یا ۹۰ روز باشد."})
        days = int(raw_days)
        reporting_tz = ZoneInfo("Asia/Tehran")
        today = timezone.localdate(timezone.now(), reporting_tz)
        first_day = today - timedelta(days=days - 1)
        start = datetime.combine(first_day, time.min, reporting_tz)
        end = datetime.combine(today + timedelta(days=1), time.min, reporting_tz)
        growth = [
            {"date": (first_day + timedelta(days=day)).isoformat(), "customers": 0} for day in range(days)
        ]
        series = {"customers": customers}
        if request.user.is_superuser:
            series["resellers"] = resellers
            for point in growth:
                point["resellers"] = 0
        for key, query in series.items():
            daily = (
                query.filter(created_at__gte=start, created_at__lt=end)
                .annotate(day=TruncDate("created_at", tzinfo=reporting_tz))
                .values("day")
                .annotate(count=Count("id"))
            )
            for row in daily:
                growth[(row["day"] - first_day).days][key] = row["count"]
        connectix_info = cx.build_dashboard_info(request.user.is_superuser)
        if (
            request.user.is_superuser
            and connectix_info.get("available")
            and connectix_info.get("enabled_plans")
        ):
            rules_map = {str(r.plan_id): r for r in PlanRule.objects.using("control").all()}
            for plan_item in connectix_info["enabled_plans"]:
                rule = rules_map.get(str(plan_item.get("id") or ""))
                extra_unit = int(rule.extra_user_wholesale_price_toman or 0) if rule else 0
                plan_item["extra_user_wholesale_price_toman"] = extra_unit
                plan_item["extra_user_retail_price_toman"] = extra_unit
        if not request.user.is_superuser and connectix_info.get("available"):
            catalog = services.get_reseller_plans_catalog(request.user.reseller_id, using="default")
            connectix_info["enabled_plans"] = [
                {
                    "id": p["id"],
                    "title": p["title"],
                    "category_name": p["category_name"],
                    "sell_price": p["reseller_price_toman"],
                    "reseller_price_toman": p["reseller_price_toman"],
                    "retail_price_toman": p["retail_price_toman"],
                    "extra_user_wholesale_price_toman": p["extra_user_wholesale_price_toman"],
                    "extra_user_retail_price_toman": p["extra_user_retail_price_toman"],
                    "profit_toman": p["profit_toman"],
                    "profit_percent": p["profit_percent"],
                    "traffic_amount": p["traffic_amount"],
                    "full_period_text": p["full_period_text"],
                    "type": p["type"],
                    "count_of_devices": p["count_of_devices"],
                }
                for p in catalog
            ]
            connectix_info["enabled_plans_count"] = len(catalog)
        wallet_info = (
            services.get_platform_wallet_summary(using="control")
            if request.user.is_superuser
            else services.get_reseller_wallet_summary(request.user.reseller_id, using="default")
        )
        alerts_info = None
        if not request.user.is_superuser and wallet_info is not None:
            tenant = Reseller.objects.filter(pk=request.user.reseller_id).first()
            threshold = int(tenant.low_balance_threshold_toman) if tenant else 200000
            alerts_info = {
                "low_balance": wallet_info.get("available", 0) < threshold,
                "low_balance_threshold_toman": threshold,
            }
        orders_qs = (
            PurchaseOrder.objects.using("control")
            if request.user.is_superuser
            else PurchaseOrder.objects.filter(reseller_id=request.user.reseller_id)
        )
        succeeded_qs = orders_qs.filter(status=PurchaseOrder.Status.SUCCEEDED)
        sales_agg = succeeded_qs.aggregate(
            total=Sum("amount_toman"),
            retail=Sum("retail_price_toman"),
            profit=Sum("profit_toman"),
        )
        subscriptions_info = {
            "linked_customers": customers.filter(connectix_client_id__isnull=False)
            .exclude(status=Customer.Status.ARCHIVED)
            .count(),
            "succeeded_orders": succeeded_qs.count(),
            "unknown_orders": orders_qs.filter(status=PurchaseOrder.Status.UNKNOWN).count(),
            "total_sales_toman": int(sales_agg["total"] or 0),
            "currency": "IRT",
        }
        financial_summary = {
            "failed_orders": orders_qs.filter(status=PurchaseOrder.Status.FAILED).count(),
            "total_retail_toman": int(sales_agg["retail"] or 0),
            "total_profit_toman": int(sales_agg["profit"] or 0),
            "currency": "IRT",
        }
        if request.user.is_superuser:
            telegram_info = {
                "configured": TelegramBot.objects.using("control")
                .exclude(status=TelegramBot.Status.UNCONFIGURED)
                .count(),
                "active": TelegramBot.objects.using("control")
                .filter(status=TelegramBot.Status.ACTIVE)
                .count(),
            }
        else:
            bot = TelegramBot.objects.filter(reseller_id=request.user.reseller_id).first()
            telegram_info = {
                "status": bot.status if bot else TelegramBot.Status.UNCONFIGURED,
                "bot_username": bot.bot_username if bot else "",
            }
        if not request.user.is_superuser:
            granted = set(request.user.reseller.permissions)
            # The overview must not bypass module-specific financial permissions.
            if "wallet.read" not in granted:
                wallet_info = None
                alerts_info = None
            if "orders.read" not in granted:
                subscriptions_info = None
            if "reports.read" not in granted:
                financial_summary = None
            if "bot.manage" not in granted:
                telegram_info = None
            if "plans.read" not in granted:
                connectix_info = {"available": False, "reason": "permission_denied"}
        return Response(
            {
                "data": {
                    **counts,
                    "customers": customers.exclude(status=Customer.Status.ARCHIVED).count(),
                    "customers_active": customers.filter(status=Customer.Status.ACTIVE).count(),
                    "period": {
                        "days": days,
                        "start_date": first_day.isoformat(),
                        "end_date": today.isoformat(),
                        "timezone": reporting_tz.key,
                    },
                    "growth": growth,
                    "connectix": connectix_info,
                    "wallet": wallet_info,
                    "subscriptions": subscriptions_info,
                    "financial_summary": financial_summary,
                    "alerts": alerts_info,
                    "telegram": telegram_info,
                }
            }
        )


class Collection(GenericAPIView):
    def listing(self, request, query, serializer_class, statuses, *, extra_filters=()):
        allowed = {"q", "status", "sort", "page", "per_page", *extra_filters}
        if set(request.query_params) - allowed:
            raise ValidationError("پارامتر فیلتر مجاز نیست.")
        for key in ("page", "per_page"):
            if key in request.query_params:
                raw = request.query_params[key]
                if (
                    not raw.isascii()
                    or not raw.isdecimal()
                    or len(raw) > 9
                    or int(raw) < 1
                    or (key == "per_page" and int(raw) > 100)
                ):
                    raise ValidationError({key: "عدد مثبت در محدودهٔ مجاز وارد کنید."})
        status = request.query_params.get("status")
        if status:
            if status not in statuses:
                raise ValidationError({"status": "وضعیت معتبر نیست."})
            query = query.filter(status=status)
        if "linked" in request.query_params:
            lv = request.query_params.get("linked")
            if lv not in {"", "true", "false"}:
                raise ValidationError({"linked": "مقدار فیلتر اتصال نامعتبر است."})
            if lv == "true":
                query = query.filter(connectix_client_id__isnull=False)
            elif lv == "false":
                query = query.filter(connectix_client_id__isnull=True)
        if "reseller_id" in request.query_params and request.query_params.get("reseller_id"):
            query = query.filter(reseller_id=_parse_uuid_param(request.query_params["reseller_id"]))
        search = request.query_params.get("q", "").strip()
        if len(search) > 120:
            raise ValidationError({"q": "حداکثر ۱۲۰ نویسه."})
        if search:
            if query.model is Customer:
                query = query.filter(
                    Q(name__icontains=search)
                    | Q(connectix_username__icontains=search)
                    | Q(phone__icontains=search)
                    | Q(telegram_id__icontains=search)
                )
            else:
                query = query.filter(name__icontains=search)
        sort = request.query_params.get("sort", "-created_at")
        if sort not in {"name", "-name", "created_at", "-created_at"}:
            raise ValidationError({"sort": "ترتیب مجاز نیست."})
        page = self.paginate_queryset(query.order_by(sort, "id"))
        return self.get_paginated_response(serializer_class(page, many=True).data)


class Resellers(Collection):
    serializer_class = ResellerOutput

    @extend_schema(
        operation_id="admin_resellers_list",
        responses=ResellerOutput(many=True),
        parameters=[
            OpenApiParameter("q"),
            OpenApiParameter("status"),
            OpenApiParameter("sort"),
            OpenApiParameter("include_direct"),
        ],
    )
    def get(self, request):
        services.require_admin(request.user)
        include_direct = request.query_params.get("include_direct", "")
        if include_direct not in {"", "0", "1", "true", "false"}:
            raise ValidationError({"include_direct": "مقدار پارامتر معتبر نیست."})
        qs = Reseller.objects.using("control")
        if include_direct not in {"1", "true"}:
            qs = qs.filter(is_direct_admin=False)
        return self.listing(
            request,
            qs,
            ResellerOutput,
            Reseller.Status.values,
            extra_filters=("include_direct",),
        )

    @extend_schema(request=ResellerInput, responses={201: RESELLER_RESPONSE})
    def post(self, request):
        services.require_admin(request.user)
        tenant = services.create_reseller(request.user, validated(ResellerInput, request))
        return Response({"data": ResellerOutput(tenant).data}, status=201)


class ResellerDetail(APIView):
    @extend_schema(responses=RESELLER_RESPONSE)
    def get(self, request, pk):
        services.require_admin(request.user)
        return Response({"data": ResellerOutput(Reseller.objects.using("control").get(pk=pk)).data})

    @extend_schema(request=ResellerInput, responses=RESELLER_RESPONSE)
    def patch(self, request, pk):
        services.require_admin(request.user)
        tenant = services.update_reseller(request.user, pk, validated(ResellerInput, request, partial=True))
        return Response({"data": ResellerOutput(tenant).data})


class PasswordReset(APIView):
    @extend_schema(request=PasswordInput, responses={204: None})
    def post(self, request, pk):
        services.require_admin(request.user)
        services.reset_password(request.user, pk, validated(PasswordInput, request))
        return Response(status=204)


class Customers(Collection):
    serializer_class = CustomerOutput

    @extend_schema(
        operation_id="customers_list",
        responses=CustomerOutput(many=True),
        parameters=[OpenApiParameter("q"), OpenApiParameter("status"), OpenApiParameter("sort")],
    )
    def get(self, request):
        services.require_permission(request.user, "customers.read")
        res = self.listing(
            request,
            Customer.objects.filter(reseller_id=request.user.reseller_id),
            CustomerOutput,
            Customer.Status.values,
            extra_filters=("linked",),
        )
        _attach_live_service(res.data["data"])
        return res

    @extend_schema(request=CustomerInput, responses={201: CUSTOMER_RESPONSE})
    def post(self, request):
        customer = services.create_customer(request.user, validated(CustomerInput, request))
        return Response({"data": CustomerOutput(customer).data}, status=201)


class CustomerDetail(APIView):
    @extend_schema(responses=CUSTOMER_RESPONSE)
    def get(self, request, pk):
        services.require_permission(request.user, "customers.read")
        return Response(
            {"data": CustomerOutput(Customer.objects.get(pk=pk, reseller_id=request.user.reseller_id)).data}
        )

    @extend_schema(request=CustomerInput, responses=CUSTOMER_RESPONSE)
    def patch(self, request, pk):
        customer = services.update_customer(request.user, pk, validated(CustomerInput, request, partial=True))
        return Response({"data": CustomerOutput(customer).data})


class Archive(APIView):
    @extend_schema(request=VersionInput, responses=CUSTOMER_RESPONSE)
    def post(self, request, pk):
        customer = services.update_customer(request.user, pk, validated(VersionInput, request), archive=True)
        return Response({"data": CustomerOutput(customer).data})


class Audit(GenericAPIView):
    serializer_class = AuditOutput

    @extend_schema(responses=AuditOutput(many=True))
    def get(self, request):
        services.require_admin(request.user)
        page = self.paginate_queryset(AuditLog.objects.using("control").order_by("-created_at", "id"))
        return self.get_paginated_response(AuditOutput(page, many=True).data)


class ResellerWallet(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_permission(request.user, "wallet.read")
        summary = services.get_reseller_wallet_summary(request.user.reseller_id, using="default")
        journals = (
            WalletJournal.objects.filter(reseller_id=request.user.reseller_id)
            .prefetch_related("entries")
            .order_by("-created_at", "id")[:50]
        )
        return Response(
            {"data": {"summary": summary, "journals": WalletJournalOutput(journals, many=True).data}}
        )


class AdminWallets(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        resellers = list(
            Reseller.objects.using("control").filter(is_direct_admin=False).order_by("name", "id")
        )
        accounts = WalletAccount.objects.using("control").filter(
            currency="IRT",
            account_type__in=[WalletAccount.AccountType.AVAILABLE, WalletAccount.AccountType.HELD],
        )
        balances = {}
        for account in accounts:
            bucket = balances.setdefault(account.reseller_id, {"available": 0, "held": 0})
            bucket[account.account_type] = int(account.balance)
        reseller_rows = [
            {
                "reseller_id": str(reseller.id),
                "name": reseller.name,
                "status": reseller.status,
                "available": balances.get(reseller.id, {}).get("available", 0),
                "held": balances.get(reseller.id, {}).get("held", 0),
                "currency": "IRT",
            }
            for reseller in resellers
        ]
        journals = (
            WalletJournal.objects.using("control")
            .prefetch_related(Prefetch("entries", queryset=WalletEntry.objects.using("control")))
            .order_by("-created_at", "id")[:30]
        )
        return Response(
            {
                "data": {
                    "summary": services.get_platform_wallet_summary(using="control"),
                    "resellers": reseller_rows,
                    "journals": WalletJournalOutput(journals, many=True).data,
                }
            }
        )


class AdminWalletAdjust(APIView):
    @extend_schema(request=WalletAdjustmentInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        data = validated(WalletAdjustmentInput, request)
        journal, wallet = services.post_wallet_adjustment(request.user, pk, **data)
        prefetched = (
            WalletJournal.objects.using("control")
            .prefetch_related(Prefetch("entries", queryset=WalletEntry.objects.using("control")))
            .get(pk=journal.id)
        )
        return Response(
            {"data": {"journal": WalletJournalOutput(prefetched).data, "wallet": wallet}},
            status=201,
        )


class AdminConnectixClients(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        if set(request.query_params) - {"page", "per_page", "q", "by"}:
            raise ValidationError("پارامتر فیلتر مجاز نیست.")
        raw_page = request.query_params.get("page", "1")
        raw_per_page = request.query_params.get("per_page", "20")
        for key, raw, upper in [("page", raw_page, 10000), ("per_page", raw_per_page, 100)]:
            if not raw.isascii() or not raw.isdecimal() or len(raw) > 9 or int(raw) < 1 or int(raw) > upper:
                raise ValidationError({key: "عدد معتبر وارد کنید."})
        search = request.query_params.get("q", "").strip()
        if len(search) > 120:
            raise ValidationError({"q": "حداکثر ۱۲۰ نویسه."})
        search_by = request.query_params.get("by", "username")
        if search_by not in {"username", "name"}:
            raise ValidationError({"by": "فیلد جست‌وجو معتبر نیست."})

        if not cx.is_configured():
            return Response(
                {
                    "data": [],
                    "meta": {
                        "available": False,
                        "reason": "not_configured",
                        "page": 1,
                        "per_page": 20,
                        "total": 0,
                        "total_pages": 1,
                    },
                }
            )
        result = cx.list_clients(
            page=int(raw_page),
            per_page=int(raw_per_page),
            query=search,
            search_by=search_by,
        )
        if result is None:
            return Response(
                {
                    "data": [],
                    "meta": {
                        "available": False,
                        "reason": "connection_failed",
                        "page": 1,
                        "per_page": 20,
                        "total": 0,
                        "total_pages": 1,
                    },
                }
            )
        client_ids = []
        for row in result["data"]:
            raw_cid = str(row.get("id") or "").strip()
            if not raw_cid:
                continue
            try:
                client_ids.append(str(UUID(raw_cid)))
            except (ValueError, AttributeError):
                continue
        linked = {
            str(customer.connectix_client_id): {
                "customer_id": str(customer.id),
                "customer_name": customer.name,
                "reseller_id": str(customer.reseller_id),
                "reseller_name": customer.reseller.name,
                "version": customer.version,
            }
            for customer in Customer.objects.using("control")
            .select_related("reseller")
            .filter(connectix_client_id__in=client_ids)
        }
        enriched = [{**row, "mapping": linked.get(row["id"])} for row in result["data"]]
        return Response({"data": enriched, "meta": {"available": True, **result["meta"]}})


class AdminConnectixLink(APIView):
    @extend_schema(request=ConnectixLinkInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        services.require_admin(request.user)
        customer = services.link_connectix_customer(request.user, **validated(ConnectixLinkInput, request))
        return Response({"data": CustomerOutput(customer).data}, status=201)


class AdminConnectixUnlink(APIView):
    @extend_schema(request=ConnectixUnlinkInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        services.require_admin(request.user)
        data = validated(ConnectixUnlinkInput, request)
        customer = services.unlink_connectix_customer(
            request.user, data["customer_id"], data["expected_version"]
        )
        return Response({"data": CustomerOutput(customer).data})


class CustomerConnectixDetail(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, pk):
        tenant = services.require_permission(request.user, "subscriptions.read")
        customer = Customer.objects.get(pk=pk, reseller_id=request.user.reseller_id)
        payload = services.enrich_customer_service_details(customer, using="default")
        if "orders.read" not in tenant.permissions:
            payload["orders"] = []
        return Response({"data": payload})


class CustomerConnectixToggle(APIView):
    @extend_schema(request=CustomerConnectixToggleInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        tenant = services.require_permission(request.user, "subscriptions.manage")
        customer = Customer.objects.get(pk=pk, reseller_id=request.user.reseller_id)
        if customer.status == Customer.Status.ARCHIVED:
            raise Conflict("مشتری بایگانی شده است.")
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        data = validated(CustomerConnectixToggleInput, request)
        result = cx.set_client_active(
            client_id=str(customer.connectix_client_id), is_active=data["is_active"]
        )
        if result["outcome"] != "succeeded":
            raise ValidationError({"service": result["message"] or "تغییر وضعیت انجام نشد."})
        services.audit(
            request.user,
            tenant,
            "customer.connectix_toggled",
            customer=customer,
            fields=["is_active"],
        )
        return Response({"data": {"is_active": data["is_active"]}})


def _assert_client_plan_owned(customer: Customer, client_plan_id: str) -> None:
    """Verify upstream client_plan_id actually belongs to this customer's Connectix account."""
    details = cx.show_client(str(customer.connectix_client_id))
    if not isinstance(details, dict):
        raise ValidationError({"service": "دریافت اطلاعات اشتراک از سرور مرکزی ممکن نشد."})
    owned_ids: set[str] = set()
    active_plan = details.get("active_plan")
    if isinstance(active_plan, dict) and active_plan.get("id"):
        owned_ids.add(str(active_plan["id"]))
    for plan in details.get("plans") or []:
        if isinstance(plan, dict) and plan.get("id"):
            owned_ids.add(str(plan["id"]))
    if str(client_plan_id) not in owned_ids:
        raise ValidationError({"client_plan_id": "طرح انتخاب‌شده متعلق به این مشتری نیست."})


class CustomerConnectixExtend(APIView):
    @extend_schema(request=CustomerConnectixExtendInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        tenant = services.require_permission(request.user, "subscriptions.renew")
        customer = Customer.objects.get(pk=pk, reseller_id=request.user.reseller_id)
        if customer.status == Customer.Status.ARCHIVED:
            raise Conflict("مشتری بایگانی شده است.")
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        data = validated(CustomerConnectixExtendInput, request)
        _assert_client_plan_owned(customer, str(data["client_plan_id"]))
        result = cx.extend_client_plan(
            client_id=str(customer.connectix_client_id),
            client_plan_id=str(data["client_plan_id"]),
            extend_days=data["extend_days"],
        )
        if result["outcome"] != "succeeded":
            raise ValidationError({"service": result["message"] or "تمدید زمانی انجام نشد."})
        services.audit(
            request.user,
            tenant,
            "customer.connectix_extended",
            customer=customer,
            fields=["extend_days"],
        )
        return Response({"data": result["data"]})


class CustomerConnectixUpdate(APIView):
    @extend_schema(request=CustomerServiceUpdateInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        data = validated(CustomerServiceUpdateInput, request)
        updated = services.update_customer_service(request.user, pk, data)
        return Response({"data": updated})


class CustomerConnectixDeletePlan(APIView):
    @extend_schema(request=CustomerConnectixDeletePlanInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        tenant = services.require_permission(request.user, "subscriptions.manage")
        customer = Customer.objects.get(pk=pk, reseller_id=request.user.reseller_id)
        if customer.status == Customer.Status.ARCHIVED:
            raise Conflict("مشتری بایگانی شده است.")
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        data = validated(CustomerConnectixDeletePlanInput, request)
        _assert_client_plan_owned(customer, str(data["client_plan_id"]))
        result = cx.delete_client_plan(str(customer.connectix_client_id), str(data["client_plan_id"]))
        if result["outcome"] != "succeeded":
            raise ValidationError({"service": result.get("message") or "حذف طرح سرویس انجام نشد."})
        services.audit(
            request.user,
            tenant,
            "customer.connectix_plan_deleted",
            customer=customer,
            fields=["client_plan_id"],
        )
        return Response(
            {
                "data": {
                    "ok": True,
                    "message": result.get("message") or "طرح سرویس با موفقیت حذف شد.",
                    "refund_message": result.get("refund_message") or "",
                }
            }
        )


def _clear_deleted_connectix_customer_atomic(actor, tenant, customer_id, reseller_id, expected_client_id):
    with transaction.atomic(using="control"):
        locked = (
            Customer.objects.using("control").select_for_update().get(pk=customer_id, reseller_id=reseller_id)
        )
        if str(locked.connectix_client_id or "") != str(expected_client_id):
            raise Conflict("اتصال سرویس این مشتری در حین عملیات تغییر کرده است.")
        locked.connectix_client_id = None
        locked.connectix_username = ""
        locked.upstream_subscription_url = ""
        locked.subscription_token = None
        locked.sub_guard_locked = False
        locked.version += 1
        locked.save(
            using="control",
            update_fields=[
                "connectix_client_id",
                "connectix_username",
                "upstream_subscription_url",
                "subscription_token",
                "sub_guard_locked",
                "version",
                "updated_at",
            ],
        )
        CustomerSubDevice.objects.using("control").filter(
            reseller_id=locked.reseller_id, customer_id=locked.id
        ).delete()
        services.audit(
            actor,
            tenant,
            "customer.connectix_deleted",
            customer=locked,
            fields=["connectix_client_id", "subscription_token"],
            using="control",
        )


class CustomerConnectixDelete(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        tenant = services.require_permission(request.user, "subscriptions.manage")
        customer = Customer.objects.get(pk=pk, reseller_id=request.user.reseller_id)
        if customer.status == Customer.Status.ARCHIVED:
            raise Conflict("مشتری بایگانی شده است.")
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        deleted_client_id = str(customer.connectix_client_id)
        result = cx.delete_client(deleted_client_id)
        if result["outcome"] != "succeeded":
            raise ValidationError({"service": result.get("message") or "حذف اکانت سرویس انجام نشد."})
        _clear_deleted_connectix_customer_atomic(
            request.user, tenant, customer.id, request.user.reseller_id, deleted_client_id
        )
        return Response(
            {
                "data": {
                    "ok": True,
                    "message": result.get("message") or "اکانت سرویس با موفقیت حذف شد.",
                    "refund_message": result.get("refund_message") or "",
                }
            }
        )


def _build_order_response(order, upstream_data, replayed: bool) -> Response:
    hydrated = PurchaseOrder.objects.using("control").select_related("customer", "reseller").get(pk=order.id)
    serialized = PurchaseOrderOutput(hydrated).data
    if hydrated.status == PurchaseOrder.Status.FAILED:
        return Response(
            {
                "error": {
                    "code": "upstream_rejected",
                    "message_fa": hydrated.error_message
                    or "سفارش توسط سرور مرکزی رد شد و مبلغ رزروشده آزاد گردید.",
                    "fields": {"order": serialized},
                }
            },
            status=422,
        )
    payload: dict[str, object] = {"order": serialized, "replayed": replayed}
    if hydrated.status == PurchaseOrder.Status.SUCCEEDED:
        prov: dict[str, object] = {}
        client_id = str((upstream_data or {}).get("client_id") or hydrated.connectix_client_id or "").strip()
        if client_id:
            prov["client_id"] = client_id
        if hydrated.customer_id:
            prov["customer_id"] = str(hydrated.customer_id)
            prov["customer_name"] = hydrated.customer.name
        if upstream_data and upstream_data.get("text_to_copy"):
            prov["text_to_copy"] = upstream_data.get("text_to_copy")
        if client_id:
            live = cx.show_client(client_id)
            if live:
                if live.get("username"):
                    prov["username"] = live["username"]
                    if hydrated.customer and not hydrated.customer.connectix_username:
                        hydrated.customer.connectix_username = str(live["username"])[:120]
                        hydrated.customer.save(
                            using="control", update_fields=["connectix_username", "updated_at"]
                        )
                raw_sub_link = str(live.get("subscription_link") or "").strip()
                if raw_sub_link:
                    sub_link = (
                        sub_proxy.resolve_public_subscription_link(hydrated.customer, raw_sub_link)
                        if hydrated.customer
                        else raw_sub_link
                    )
                    prov["subscription_link"] = sub_link
                    prov["qr_svg_data_uri"] = tg.build_qr_svg_data_uri(sub_link)
                if live.get("expire_date"):
                    prov["expire_date"] = live["expire_date"]
                if live.get("count_of_devices") is not None:
                    prov["count_of_devices"] = live["count_of_devices"]
                if live.get("active_plan"):
                    prov["active_plan"] = live["active_plan"]
        if prov:
            payload["provisioning"] = prov
    http_status = 202 if hydrated.status == PurchaseOrder.Status.UNKNOWN else (200 if replayed else 201)
    return Response({"data": payload}, status=http_status)


class ResellerOrders(APIView):
    @extend_schema(responses=envelope("ResellerOrdersListResponse", PurchaseOrderOutput(many=True)))
    def get(self, request):
        services.require_permission(request.user, "orders.read")
        orders = (
            PurchaseOrder.objects.filter(reseller_id=request.user.reseller_id)
            .select_related("customer", "reseller")
            .order_by("-created_at", "id")[:50]
        )
        return Response({"data": PurchaseOrderOutput(orders, many=True).data})

    @extend_schema(request=ProvisionOrderInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        order, upstream_data, replayed = services.provision_connectix_subscription(
            request.user, **validated(ProvisionOrderInput, request)
        )
        return _build_order_response(order, upstream_data, replayed)


class AdminOrders(APIView):
    @extend_schema(responses=envelope("AdminOrdersListResponse", PurchaseOrderOutput(many=True)))
    def get(self, request):
        services.require_admin(request.user)
        orders = (
            PurchaseOrder.objects.using("control")
            .select_related("customer", "reseller")
            .order_by("-created_at", "id")[:50]
        )
        return Response({"data": PurchaseOrderOutput(orders, many=True).data})

    @extend_schema(request=ProvisionOrderInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        services.require_admin(request.user)
        order, upstream_data, replayed = services.provision_admin_direct_subscription(
            request.user, **validated(ProvisionOrderInput, request)
        )
        return _build_order_response(order, upstream_data, replayed)


class AdminOrderResolve(APIView):
    @extend_schema(request=OrderResolveInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        order = services.resolve_unknown_order(request.user, pk, **validated(OrderResolveInput, request))
        hydrated = (
            PurchaseOrder.objects.using("control").select_related("customer", "reseller").get(pk=order.id)
        )
        return Response({"data": PurchaseOrderOutput(hydrated).data})


class ResellerPlans(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_permission(request.user, "plans.read")
        catalog = services.get_reseller_plans_catalog(request.user.reseller_id, using="default")
        categories = sorted({p["category_name"] for p in catalog if p.get("category_name")})
        return Response(
            {"data": catalog, "meta": {"available": cx.is_configured(), "categories": categories}}
        )


class ResellerRetailPricing(APIView):
    @extend_schema(request=ResellerRetailPriceBatchInput, responses=OpenApiTypes.OBJECT)
    def put(self, request):
        data = validated(ResellerRetailPriceBatchInput, request)
        updated = services.update_reseller_retail_prices(request.user, data["plans"])
        categories = sorted({p["category_name"] for p in updated if p.get("category_name")})
        return Response(
            {"data": updated, "meta": {"available": cx.is_configured(), "categories": categories}}
        )


class ResellerPlanHistory(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_permission(request.user, "plans.read")
        rows = (
            PlanPriceHistory.objects.select_related("reseller")
            .filter(reseller_id=request.user.reseller_id)
            .order_by("-created_at")[:50]
        )
        return Response({"data": _serialize_plan_history(rows)})


def _serialize_plan_history(rows):
    return [
        {
            "id": str(r.id),
            "reseller_id": str(r.reseller_id) if r.reseller_id else None,
            "reseller_name": r.reseller.name if r.reseller_id and r.reseller else "کل سامانه",
            "plan_id": str(r.plan_id),
            "plan_title": r.plan_title,
            "change_source": r.change_source,
            "old_reseller_price_toman": r.old_reseller_price_toman,
            "new_reseller_price_toman": r.new_reseller_price_toman,
            "old_retail_price_toman": r.old_retail_price_toman,
            "new_retail_price_toman": r.new_retail_price_toman,
            "old_enabled": r.old_enabled,
            "new_enabled": r.new_enabled,
            "note": r.note,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


class AdminPlans(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        overview = services.get_admin_plans_overview()
        return Response({"data": overview, "meta": {"available": cx.is_configured()}})

    @extend_schema(request=AdminPlanCreateInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        services.require_admin(request.user)
        data = validated(AdminPlanCreateInput, request)
        created = services.create_admin_plan(request.user, data)
        return Response({"data": created}, status=201)


class AdminPlanCheckPrice(APIView):
    @extend_schema(request=AdminPlanCheckPriceInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        services.require_admin(request.user)
        data = validated(AdminPlanCheckPriceInput, request)
        result = services.check_admin_plan_price(request.user, data)
        return Response({"data": result})


class AdminPlanRuleDetail(APIView):
    @extend_schema(request=AdminPlanRuleInput, responses=OpenApiTypes.OBJECT)
    def put(self, request, pk):
        services.require_admin(request.user)
        data = validated(AdminPlanRuleInput, request)
        overview = services.save_admin_plan_rule(request.user, pk, data)
        return Response({"data": overview})


class AdminPlanHistory(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        qs = PlanPriceHistory.objects.using("control").select_related("reseller").order_by("-created_at")
        rid = request.query_params.get("reseller_id")
        if rid:
            qs = qs.filter(reseller_id=_parse_uuid_param(rid))
        return Response({"data": _serialize_plan_history(qs[:80])})


class AdminResellerPlanPolicies(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, pk):
        services.require_admin(request.user)
        Reseller.objects.using("control").get(pk=pk)
        catalog = services.get_reseller_plans_catalog(pk, using="control", include_disabled=True)
        return Response({"data": catalog, "meta": {"available": cx.is_configured()}})

    @extend_schema(request=PlanPolicyBatchInput, responses=OpenApiTypes.OBJECT)
    def put(self, request, pk):
        services.require_admin(request.user)
        data = validated(PlanPolicyBatchInput, request)
        updated = services.save_reseller_plan_policies(request.user, pk, data["plans"])
        return Response({"data": updated})


class AdminCustomers(Collection):
    serializer_class = CustomerOutput

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        scope = request.query_params.get("scope", "")
        if scope not in {"", "all", "direct", "resellers"}:
            raise ValidationError({"scope": "مقدار فیلتر دامنه نامعتبر است."})
        qs = Customer.objects.using("control").select_related("reseller")
        if scope == "direct":
            qs = qs.filter(reseller__is_direct_admin=True)
        elif scope == "resellers":
            qs = qs.filter(reseller__is_direct_admin=False)
        res = self.listing(
            request,
            qs,
            CustomerOutput,
            Customer.Status.values,
            extra_filters=("reseller_id", "linked", "scope"),
        )
        resellers_by_id = {str(r.id): r for r in Reseller.objects.using("control").all()}
        # Attach reseller_name & is_direct_admin without breaking existing serializer output
        by_id = {
            str(row.id): str(row.reseller_id) for row in qs.filter(id__in=[d["id"] for d in res.data["data"]])
        }
        for row in res.data["data"]:
            rid = by_id.get(row["id"])
            reseller_obj = resellers_by_id.get(rid or "")
            row["reseller_id"] = rid
            row["reseller_name"] = reseller_obj.name if reseller_obj else ""
            row["is_direct_admin"] = bool(reseller_obj.is_direct_admin) if reseller_obj else False
        _attach_live_service(res.data["data"])
        return res

    @extend_schema(request=AdminCustomerCreateInput, responses={201: OpenApiTypes.OBJECT})
    def post(self, request):
        services.require_admin(request.user)
        customer, tenant = services.create_admin_customer(
            request.user, validated(AdminCustomerCreateInput, request)
        )
        return Response(
            {
                "data": {
                    **CustomerOutput(customer).data,
                    "reseller_id": str(tenant.id),
                    "reseller_name": tenant.name,
                    "is_direct_admin": bool(tenant.is_direct_admin),
                    "live_service": None,
                }
            },
            status=201,
        )


class AdminCustomerDetail(APIView):
    @extend_schema(request=CustomerInput, responses=CUSTOMER_RESPONSE)
    def patch(self, request, pk):
        services.require_admin(request.user)
        data = validated(CustomerInput, request, partial=True)
        with services.transaction.atomic(using="control"):
            customer = Customer.objects.using("control").select_for_update().get(pk=pk)
            if data.pop("expected_version", None) != customer.version:
                raise services.Conflict()
            if customer.status == "archived":
                raise services.Conflict("مشتری بایگانی شده است.")
            for key, value in data.items():
                setattr(customer, key, value)
            customer.version += 1
            customer.save(using="control")
            tenant = Reseller.objects.using("control").get(pk=customer.reseller_id)
            services.audit(
                request.user,
                tenant,
                "customer.updated",
                customer=customer,
                fields=data,
                using="control",
            )
            return Response({"data": CustomerOutput(customer).data})


class AdminCustomerOverview(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, pk):
        services.require_admin(request.user)
        customer = Customer.objects.using("control").get(pk=pk)
        return Response({"data": services.enrich_customer_service_details(customer, using="control")})


class AdminCustomerConnectixToggle(APIView):
    @extend_schema(request=CustomerConnectixToggleInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        customer = Customer.objects.using("control").select_related("reseller").get(pk=pk)
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        data = validated(CustomerConnectixToggleInput, request)
        result = cx.set_client_active(
            client_id=str(customer.connectix_client_id), is_active=data["is_active"]
        )
        if result["outcome"] != "succeeded":
            raise ValidationError({"service": result["message"] or "تغییر وضعیت انجام نشد."})
        services.audit(
            request.user,
            customer.reseller,
            "customer.connectix_toggled",
            customer=customer,
            fields=["is_active"],
            using="control",
        )
        return Response({"data": {"is_active": data["is_active"]}})


class AdminCustomerConnectixExtend(APIView):
    @extend_schema(request=CustomerConnectixExtendInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        customer = Customer.objects.using("control").select_related("reseller").get(pk=pk)
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        data = validated(CustomerConnectixExtendInput, request)
        _assert_client_plan_owned(customer, str(data["client_plan_id"]))
        result = cx.extend_client_plan(
            client_id=str(customer.connectix_client_id),
            client_plan_id=str(data["client_plan_id"]),
            extend_days=data["extend_days"],
        )
        if result["outcome"] != "succeeded":
            raise ValidationError({"service": result["message"] or "تمدید زمانی انجام نشد."})
        services.audit(
            request.user,
            customer.reseller,
            "customer.connectix_extended",
            customer=customer,
            fields=["extend_days"],
            using="control",
        )
        return Response({"data": result["data"]})


class AdminCustomerConnectixUpdate(APIView):
    @extend_schema(request=CustomerServiceUpdateInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        data = validated(CustomerServiceUpdateInput, request)
        updated = services.admin_update_customer_service(request.user, pk, data)
        return Response({"data": updated})


class AdminCustomerConnectixDeletePlan(APIView):
    @extend_schema(request=CustomerConnectixDeletePlanInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        customer = Customer.objects.using("control").select_related("reseller").get(pk=pk)
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        data = validated(CustomerConnectixDeletePlanInput, request)
        _assert_client_plan_owned(customer, str(data["client_plan_id"]))
        result = cx.delete_client_plan(str(customer.connectix_client_id), str(data["client_plan_id"]))
        if result["outcome"] != "succeeded":
            raise ValidationError({"service": result.get("message") or "حذف طرح سرویس انجام نشد."})
        services.audit(
            request.user,
            customer.reseller,
            "customer.connectix_plan_deleted",
            customer=customer,
            fields=["client_plan_id"],
            using="control",
        )
        return Response(
            {
                "data": {
                    "ok": True,
                    "message": result.get("message") or "طرح سرویس با موفقیت حذف شد.",
                    "refund_message": result.get("refund_message") or "",
                }
            }
        )


class AdminCustomerConnectixDelete(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        customer = Customer.objects.using("control").select_related("reseller").get(pk=pk)
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        deleted_client_id = str(customer.connectix_client_id)
        result = cx.delete_client(deleted_client_id)
        if result["outcome"] != "succeeded":
            raise ValidationError({"service": result.get("message") or "حذف اکانت سرویس انجام نشد."})
        _clear_deleted_connectix_customer_atomic(
            request.user, customer.reseller, customer.id, customer.reseller_id, deleted_client_id
        )
        return Response(
            {
                "data": {
                    "ok": True,
                    "message": result.get("message") or "اکانت سرویس با موفقیت حذف شد.",
                    "refund_message": result.get("refund_message") or "",
                }
            }
        )


class ReportsSummary(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        raw_days = request.query_params.get("days", "30")
        if raw_days not in {"7", "30", "90", "365"}:
            raise ValidationError({"days": "بازهٔ زمانی باید ۷، ۳۰، ۹۰ یا ۳۶۵ روز باشد."})
        return Response({"data": services.get_reports_summary(request.user, days=int(raw_days))})


class ResellerBot(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_permission(request.user, "bot.manage")
        bot = TelegramBot.objects.filter(reseller_id=request.user.reseller_id).first()
        updates = TelegramUpdateLog.objects.filter(reseller_id=request.user.reseller_id).count()
        return Response(
            {
                "data": {
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_path": f"/api/v1/telegram/webhook/{bot.id}" if bot else None,
                }
            }
        )

    @extend_schema(request=BotConfigInput, responses=OpenApiTypes.OBJECT)
    def put(self, request):
        data = validated(BotConfigInput, request)
        bot, plain_secret, updates = services.configure_reseller_bot(
            request.user,
            bot_token=data.get("bot_token", ""),
            welcome_message=data.get("welcome_message"),
            support_username=data.get("support_username"),
            owner_telegram_id=data["owner_telegram_id"] if "owner_telegram_id" in data else ...,
            ui_config=data["ui_config"] if "ui_config" in data else ...,
        )
        return Response(
            {
                "data": {
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_path": f"/api/v1/telegram/webhook/{bot.id}",
                    **({"webhook_secret": plain_secret} if plain_secret else {}),
                }
            }
        )


class ResellerBotPairingCode(APIView):
    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        code, expires = services.generate_bot_pairing_code(request.user)
        return Response({"data": {"code": code, "expires_at": expires.isoformat()}})


class ResellerBotTest(APIView):
    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        bot, ok, err, updates = services.test_reseller_bot(request.user)
        return Response(
            {
                "data": {
                    "ok": ok,
                    "message": "اتصال با تلگرام برقرار است." if ok else (err or "خطای اتصال به تلگرام"),
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_info": getattr(bot, "_last_webhook_info", None),
                }
            }
        )


class AdminBots(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        resellers = list(Reseller.objects.using("control").order_by("-is_direct_admin", "name", "id"))
        bots = {b.reseller_id: b for b in TelegramBot.objects.using("control").all()}
        counts = {
            row["reseller_id"]: row["c"]
            for row in TelegramUpdateLog.objects.using("control")
            .values("reseller_id")
            .annotate(c=Count("id"))
        }
        rows = [
            {
                "reseller_id": str(r.id),
                "reseller_name": r.name,
                "reseller_status": r.status,
                "is_direct_admin": bool(r.is_direct_admin),
                "bot": services.sanitize_bot(bots.get(r.id), counts.get(r.id, 0)),
            }
            for r in resellers
        ]
        return Response({"data": rows})


class AdminResellerBot(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, pk):
        services.require_admin(request.user)
        tenant = Reseller.objects.using("control").get(pk=pk)
        bot = TelegramBot.objects.using("control").filter(reseller_id=tenant.id).first()
        updates = TelegramUpdateLog.objects.using("control").filter(reseller_id=tenant.id).count()
        return Response(
            {
                "data": {
                    "reseller_id": str(tenant.id),
                    "reseller_name": tenant.name,
                    "is_direct_admin": bool(tenant.is_direct_admin),
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_path": f"/api/v1/telegram/webhook/{bot.id}" if bot else None,
                }
            }
        )

    @extend_schema(request=BotConfigInput, responses=OpenApiTypes.OBJECT)
    def put(self, request, pk):
        services.require_admin(request.user)
        data = validated(BotConfigInput, request)
        bot, plain_secret, updates = services.admin_configure_bot(
            request.user,
            pk,
            bot_token=data.get("bot_token", ""),
            welcome_message=data.get("welcome_message"),
            support_username=data.get("support_username"),
            owner_telegram_id=data["owner_telegram_id"] if "owner_telegram_id" in data else ...,
            ui_config=data["ui_config"] if "ui_config" in data else ...,
        )
        return Response(
            {
                "data": {
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_path": f"/api/v1/telegram/webhook/{bot.id}",
                    **({"webhook_secret": plain_secret} if plain_secret else {}),
                }
            }
        )


class AdminDirectBot(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        tenant = services.get_or_create_admin_direct_reseller(request.user)
        bot = TelegramBot.objects.using("control").filter(reseller_id=tenant.id).first()
        updates = TelegramUpdateLog.objects.using("control").filter(reseller_id=tenant.id).count()
        return Response(
            {
                "data": {
                    "reseller_id": str(tenant.id),
                    "reseller_name": tenant.name,
                    "is_direct_admin": True,
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_path": f"/api/v1/telegram/webhook/{bot.id}" if bot else None,
                }
            }
        )

    @extend_schema(request=BotConfigInput, responses=OpenApiTypes.OBJECT)
    def put(self, request):
        tenant = services.get_or_create_admin_direct_reseller(request.user)
        data = validated(BotConfigInput, request)
        bot, plain_secret, updates = services.admin_configure_bot(
            request.user,
            tenant.id,
            bot_token=data.get("bot_token", ""),
            welcome_message=data.get("welcome_message"),
            support_username=data.get("support_username"),
            owner_telegram_id=data["owner_telegram_id"] if "owner_telegram_id" in data else ...,
            ui_config=data["ui_config"] if "ui_config" in data else ...,
        )
        return Response(
            {
                "data": {
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_path": f"/api/v1/telegram/webhook/{bot.id}",
                    **({"webhook_secret": plain_secret} if plain_secret else {}),
                }
            }
        )


class AdminDirectBotPairingCode(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        tenant = services.get_or_create_admin_direct_reseller(request.user)
        code, expires = services.admin_generate_bot_pairing_code(request.user, tenant.id)
        return Response({"data": {"code": code, "expires_at": expires.isoformat()}})


class AdminDirectBotTest(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        tenant = services.get_or_create_admin_direct_reseller(request.user)
        bot, ok, err, updates = services.admin_test_bot(request.user, tenant.id)
        return Response(
            {
                "data": {
                    "ok": ok,
                    "message": "اتصال با تلگرام برقرار است." if ok else (err or "خطای اتصال به تلگرام"),
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_info": getattr(bot, "_last_webhook_info", None),
                }
            }
        )


class AdminResellerBotTest(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        bot, ok, err, updates = services.admin_test_bot(request.user, pk)
        return Response(
            {
                "data": {
                    "ok": ok,
                    "message": "اتصال با تلگرام برقرار است." if ok else (err or "خطای اتصال به تلگرام"),
                    "bot": services.sanitize_bot(bot, updates),
                    "webhook_info": getattr(bot, "_last_webhook_info", None),
                }
            }
        )


class AdminResellerBotPairingCode(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        code, expires = services.admin_generate_bot_pairing_code(request.user, pk)
        return Response({"data": {"code": code, "expires_at": expires.isoformat()}})


class AdminBotStatus(APIView):
    @extend_schema(request=BotStatusInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        data = validated(BotStatusInput, request)
        bot, updates = services.admin_set_bot_status(request.user, pk, data["status"])
        return Response({"data": services.sanitize_bot(bot, updates)})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT, auth=[])
@csrf_exempt
@api_view(["POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def telegram_webhook(request, bot_id):
    # Enforce a tight 64KB payload ceiling before parsing JSON to resist webhook floods
    try:
        content_length = int(request.META.get("CONTENT_LENGTH") or 0)
    except (TypeError, ValueError):
        content_length = 0
    if content_length > 65536:
        return Response({"ok": False}, status=413)
    try:
        raw_body = request.body
    except RequestDataTooBig:
        return Response({"ok": False}, status=413)
    if len(raw_body) > 65536:
        return Response({"ok": False}, status=413)
    # Authenticate webhook secret BEFORE parsing JSON so unauthenticated broken bodies get uniform 403
    secret_header = request.headers.get("X-Telegram-Bot-Api-Secret-Token", "")
    bot_hash = (
        TelegramBot.objects.using("control")
        .filter(pk=bot_id)
        .values_list("webhook_secret_hash", flat=True)
        .first()
    )
    if not bot_hash or not tg.verify_webhook_secret(secret_header, bot_hash):
        return Response({"ok": False}, status=403)
    try:
        parsed = json.loads(raw_body.decode("utf-8")) if raw_body else {}
    except (ValueError, UnicodeDecodeError):
        return Response({"ok": False}, status=400)
    payload = parsed if isinstance(parsed, dict) else {}
    code, body = services.process_telegram_webhook(bot_id, secret_header, payload)
    return Response(body, status=code)


def _branding_payload(tenant: Reseller) -> dict[str, object]:
    sub_domain = str(getattr(settings, "NEXORA_SUB_DOMAIN", "") or "").strip()
    panel_domain = str(getattr(settings, "NEXORA_DOMAIN", "") or "").strip()
    template = sub_proxy.resolve_subscription_template(getattr(tenant, "subscription_template", ""))
    is_admin_tenant = bool(getattr(tenant, "is_direct_admin", False))
    tenant_filter = sub_filter.normalize_subscription_filter(
        getattr(tenant, "subscription_filter", None), allow_lock=is_admin_tenant
    )
    global_filter = tenant_filter if is_admin_tenant else sub_proxy._lookup_global_subscription_filter()
    effective_filter, effective_source = sub_filter.resolve_effective_filter(tenant_filter, global_filter)
    effective_sub_base = sub_proxy.get_white_label_base_url(tenant)
    effective_domain = (
        effective_sub_base.replace("https://", "", 1) if effective_sub_base else (sub_domain or panel_domain)
    )
    return {
        "subscription_brand": tenant.subscription_brand,
        "effective_brand": sub_proxy.effective_brand_for_reseller(tenant),
        "subscription_template": template,
        "available_templates": list(sub_proxy.SUBSCRIPTION_TEMPLATES),
        "subscription_domain": effective_domain,
        "white_label_enabled": bool(effective_sub_base),
        "subscription_filter": tenant_filter,
        "global_subscription_filter": global_filter,
        "effective_subscription_filter": effective_filter,
        "global_filter_locked": bool(
            sub_filter.is_policy_configured(global_filter) and global_filter["lock_resellers"]
        ),
        "effective_filter_source": effective_source,
        "country_catalog": sub_filter.country_catalog_payload(),
        "supported_protocols": list(sub_filter.SUPPORTED_PROTOCOLS),
    }


def _resolve_branding_tenant(user, *, permission: str | None = None) -> Reseller:
    if user.is_superuser:
        services.require_admin(user)
        return services.get_or_create_admin_direct_reseller(user)
    if permission:
        return services.require_permission(user, permission)
    if not user.is_authenticated or not getattr(user, "is_active", True) or not user.reseller_id:
        raise PermissionDenied()
    tenant = Reseller.objects.get(pk=user.reseller_id)
    if tenant.status != Reseller.Status.ACTIVE:
        raise PermissionDenied()
    return tenant


class SubscriptionBranding(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        tenant = _resolve_branding_tenant(request.user, permission="subscriptions.read")
        return Response({"data": _branding_payload(tenant)})

    @extend_schema(request=SubscriptionBrandingInput, responses=OpenApiTypes.OBJECT)
    def put(self, request):
        tenant_ref = _resolve_branding_tenant(request.user, permission="subscriptions.manage")
        data = validated(SubscriptionBrandingInput, request)
        if not any(k in data for k in ("subscription_brand", "subscription_template", "subscription_filter")):
            raise ValidationError({"branding": "حداقل یک فیلد برای به‌روزرسانی ارسال کنید."})
        with transaction.atomic(using="control"):
            tenant = Reseller.objects.using("control").select_for_update().get(pk=tenant_ref.id)
            update_fields: list[str] = []
            if "subscription_brand" in data:
                tenant.subscription_brand = str(data.get("subscription_brand") or "").strip()[:64]
                update_fields.append("subscription_brand")
            if "subscription_template" in data and data["subscription_template"]:
                tenant.subscription_template = sub_proxy.resolve_subscription_template(
                    data["subscription_template"]
                )
                update_fields.append("subscription_template")
            if "subscription_filter" in data:
                if not request.user.is_superuser:
                    global_filter = sub_proxy._lookup_global_subscription_filter()
                    if sub_filter.is_policy_configured(global_filter) and global_filter["lock_resellers"]:
                        raise ValidationError(
                            {
                                "subscription_filter": (
                                    "تنظیمات فیلتر سابسکریپشن توسط مدیر سامانه قفل شده است "
                                    "و امکان تغییر آن توسط نماینده وجود ندارد."
                                )
                            }
                        )
                tenant.subscription_filter = sub_filter.normalize_subscription_filter(
                    data["subscription_filter"], allow_lock=bool(request.user.is_superuser)
                )
                update_fields.append("subscription_filter")
            tenant.save(using="control", update_fields=update_fields)
            services.audit(
                request.user,
                tenant,
                "reseller.branding_updated",
                fields=update_fields,
                using="control",
            )
        return Response({"data": _branding_payload(tenant)})


def _empty_scan_payload(reason: str, message: str) -> dict[str, object]:
    return {
        "has_sample": False,
        "reason": reason,
        "message": message,
        "total_nodes": 0,
        "healthy_nodes": None,
        "health_checked": False,
        "countries": [],
        "protocols": [],
        "nodes": [],
    }


_SCAN_REFRESH_LOCK = threading.Lock()
_SCAN_REFRESH_LAST: dict[str, float] = {}
_SCAN_REFRESH_COOLDOWN_SECONDS = 30.0


class SubscriptionNodeScan(APIView):
    """Read-only inspector returning sanitized country/protocol/node availability from a sample active customer."""

    @extend_schema(request=SubscriptionNodeScanInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        tenant = _resolve_branding_tenant(request.user, permission="subscriptions.read")
        data = validated(SubscriptionNodeScanInput, request)
        if data.get("force_refresh") and not request.user.is_superuser:
            now_mono = _time.monotonic()
            tkey = str(tenant.id)
            with _SCAN_REFRESH_LOCK:
                last_at = _SCAN_REFRESH_LAST.get(tkey, 0.0)
                if now_mono - last_at < _SCAN_REFRESH_COOLDOWN_SECONDS:
                    data = {**data, "force_refresh": False}
                else:
                    if len(_SCAN_REFRESH_LAST) > 256:
                        _SCAN_REFRESH_LAST.clear()
                    _SCAN_REFRESH_LAST[tkey] = now_mono

        qs = (
            Customer.objects.using("control")
            .select_related("reseller")
            .filter(status=Customer.Status.ACTIVE, connectix_client_id__isnull=False)
        )
        if not request.user.is_superuser:
            qs = qs.filter(reseller_id=tenant.id)

        sample = None
        if data.get("customer_id"):
            sample = qs.filter(pk=data["customer_id"]).first()
            if sample is None:
                raise ValidationError({"customer_id": "مشتری متصل معتبری برای اسکن یافت نشد."})
        else:
            sample = (
                qs.filter(reseller_id=tenant.id)
                .exclude(upstream_subscription_url="")
                .order_by("-updated_at")
                .first()
                or qs.exclude(upstream_subscription_url="").order_by("-updated_at").first()
                or qs.filter(reseller_id=tenant.id).order_by("-updated_at").first()
                or qs.order_by("-updated_at").first()
            )

        upstream_url = ""
        sample_username = ""
        if sample is not None:
            upstream_url = str(sample.upstream_subscription_url or "").strip()
            sample_username = str(sample.connectix_username or "")
            if not upstream_url:
                details = cx.show_client(str(sample.connectix_client_id))
                upstream_url = str((details or {}).get("subscription_link") or "").strip()
                if upstream_url:
                    changed = ["upstream_subscription_url"]
                    sample.upstream_subscription_url = upstream_url
                    if not sample.connectix_username and details and details.get("username"):
                        sample.connectix_username = str(details["username"])[:150]
                        sample_username = sample.connectix_username
                        changed.append("connectix_username")
                    sample.save(using="control", update_fields=changed)
        elif request.user.is_superuser:
            # Allow Admin to scan real upstream Connectix node inventory even before
            # creating or linking local customers in this panel (read-only).
            upstream_list = cx.list_clients(page=1, per_page=10)
            candidates = (upstream_list or {}).get("data") or []
            picked = next(
                (c for c in candidates if c.get("is_active") and not c.get("is_expired") and c.get("id")),
                None,
            ) or next((c for c in candidates if c.get("id")), None)
            if picked is not None:
                details = cx.show_client(str(picked["id"]))
                upstream_url = str((details or {}).get("subscription_link") or "").strip()
                sample_username = str((details or {}).get("username") or picked.get("username") or "")
            else:
                return Response(
                    {
                        "data": _empty_scan_payload(
                            "no_linked_customer",
                            "هنوز هیچ اکانت فعالی در پنل یا سرویس بالادستی ثبت نشده است. می‌توانید لوکیشن‌ها را دستی انتخاب کنید.",
                        )
                    }
                )
        else:
            return Response(
                {
                    "data": _empty_scan_payload(
                        "no_linked_customer",
                        "هنوز مشتری متصل به سرویس بالادستی ثبت نشده است. می‌توانید لوکیشن‌ها را دستی انتخاب کنید.",
                    )
                }
            )

        if not upstream_url or not sub_proxy.is_safe_upstream_url(upstream_url):
            return Response(
                {
                    "data": _empty_scan_payload(
                        "upstream_unavailable",
                        "لینک سرویس بالادستی برای مشتری نمونه در دسترس یا معتبر نیست.",
                    )
                }
            )

        try:
            upstream_resp = sub_proxy._fetch_upstream_subscription(
                upstream_url, {"User-Agent": "v2rayNG/1.8.23"}
            )
        except Exception:
            return Response(
                {
                    "data": _empty_scan_payload(
                        "upstream_fetch_failed",
                        "دریافت فهرست سرورها از سرویس بالادستی ناموفق بود؛ کمی بعد دوباره تلاش کنید.",
                    )
                }
            )

        if upstream_resp.status_code != 200 or len(upstream_resp.content) > sub_proxy._MAX_UPSTREAM_BYTES:
            return Response(
                {
                    "data": _empty_scan_payload(
                        "upstream_fetch_failed",
                        "پاسخ سرویس بالادستی قابل بررسی نبود.",
                    )
                }
            )

        brand = sub_proxy.effective_brand_for_reseller(tenant)
        strip_terms = sub_proxy.build_strip_terms(sample_username)
        summary = sub_filter.inspect_subscription_payload(
            upstream_resp.content,
            probe_health=bool(data.get("probe_health", True)),
            force_refresh=bool(data.get("force_refresh", False)),
            clean_remark_fn=lambda remark: sub_proxy.clean_remark(
                remark, brand=brand, strip_terms=strip_terms
            ),
        )
        return Response(
            {
                "data": {
                    "has_sample": True,
                    "reason": None,
                    "message": "",
                    **summary,
                }
            }
        )


def _rotate_customer_subscription_link(customer: Customer) -> tuple[str, str]:
    upstream_url = str(customer.upstream_subscription_url or "").strip()
    if not upstream_url:
        details = cx.show_client(str(customer.connectix_client_id))
        upstream_url = str((details or {}).get("subscription_link") or "").strip()
    token = sub_proxy.ensure_customer_subscription_token(customer, upstream_url=upstream_url, rotate=True)
    base = sub_proxy.get_white_label_base_url(getattr(customer, "reseller", None))
    sub_link = f"{base}/sub/{token}" if base else upstream_url
    qr_svg = tg.build_qr_svg_data_uri(sub_link) if sub_link else ""
    return sub_link, qr_svg


class CustomerRotateSubLink(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        tenant = services.require_permission(request.user, "subscriptions.manage")
        customer = Customer.objects.get(pk=pk, reseller_id=request.user.reseller_id)
        if customer.status == Customer.Status.ARCHIVED:
            raise Conflict("مشتری بایگانی شده است.")
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        sub_link, qr_svg = _rotate_customer_subscription_link(customer)
        services.audit(
            request.user,
            tenant,
            "customer.sub_link_rotated",
            customer=customer,
            fields=["subscription_token"],
        )
        return Response({"data": {"subscription_link": sub_link, "qr_svg_data_uri": qr_svg}})


class AdminCustomerRotateSubLink(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        customer = Customer.objects.using("control").select_related("reseller").get(pk=pk)
        if not customer.connectix_client_id:
            raise ValidationError({"service": "این مشتری به اکانت سرویس متصل نیست."})
        sub_link, qr_svg = _rotate_customer_subscription_link(customer)
        services.audit(
            request.user,
            customer.reseller,
            "customer.sub_link_rotated",
            customer=customer,
            fields=["subscription_token"],
            using="control",
        )
        return Response({"data": {"subscription_link": sub_link, "qr_svg_data_uri": qr_svg}})


def _effective_policy_for_customer(customer: Customer) -> dict[str, object]:
    reseller_raw = getattr(customer.reseller, "subscription_filter", None)
    global_filter = (
        sub_filter.normalize_subscription_filter(reseller_raw, allow_lock=True)
        if getattr(customer.reseller, "is_direct_admin", False)
        else sub_proxy._lookup_global_subscription_filter()
    )
    effective, _ = sub_filter.resolve_effective_filter(reseller_raw, global_filter)
    return effective


def _apply_customer_sub_guard_action(
    actor, customer: Customer, data: dict, *, is_admin: bool = False
) -> dict[str, object]:
    action = data["action"]
    changed_fields: list[str] = []
    if not is_admin and action in {"set_limit", "update_config", "inherit_default"}:
        global_filter = sub_proxy._lookup_global_subscription_filter()
        if sub_filter.is_policy_configured(global_filter) and global_filter.get("lock_resellers"):
            if action in {"update_config", "inherit_default"}:
                raise ValidationError(
                    {
                        "sub_guard_config": (
                            "سیاست ضد اشتراک‌گذاری توسط مدیر سامانه قفل شده است و امکان تغییر آن توسط نماینده نیست."
                        )
                    }
                )
            global_max = int(global_filter.get("guard_default_max_devices") or 1)
            requested = data.get("max_sub_devices")
            if requested is None or int(requested) > global_max:
                raise ValidationError(
                    {
                        "max_sub_devices": (
                            f"سیاست ضد اشتراک‌گذاری توسط مدیر قفل شده است؛ سقف مجاز حداکثر {global_max} دستگاه است."
                        )
                    }
                )

    with transaction.atomic(using="control"):
        locked = (
            Customer.objects.using("control")
            .select_related("reseller")
            .select_for_update()
            .get(pk=customer.id)
        )
        if not is_admin and locked.status == Customer.Status.ARCHIVED:
            raise Conflict("مشتری بایگانی شده است.")
        if action == "reset_all":
            CustomerSubDevice.objects.using("control").filter(
                reseller_id=locked.reseller_id, customer_id=locked.id
            ).delete()
            if locked.sub_guard_locked:
                locked.sub_guard_locked = False
                locked.save(using="control", update_fields=["sub_guard_locked"])
            changed_fields = ["sub_devices", "sub_guard_locked"]
        elif action == "unlock":
            locked.sub_guard_locked = False
            locked.save(using="control", update_fields=["sub_guard_locked"])
            changed_fields = ["sub_guard_locked"]
        elif action == "lock":
            locked.sub_guard_locked = True
            locked.save(using="control", update_fields=["sub_guard_locked"])
            changed_fields = ["sub_guard_locked"]
        elif action == "set_limit":
            locked.max_sub_devices = data.get("max_sub_devices")
            locked.save(using="control", update_fields=["max_sub_devices"])
            changed_fields = ["max_sub_devices"]
        elif action == "update_config":
            raw_cfg = data.get("sub_guard_config")
            if not isinstance(raw_cfg, dict):
                raise ValidationError({"sub_guard_config": "تنظیمات محافظت اشتراک الزامی است."})
            norm_cfg = sub_guard.normalize_customer_guard_config(raw_cfg, allow_admin_override=False)
            if is_admin and norm_cfg:
                norm_cfg["admin_override"] = True
            locked.sub_guard_config = norm_cfg
            update_fields = ["sub_guard_config", "updated_at"]
            changed_fields = ["sub_guard_config"]
            if "max_sub_devices" in data:
                locked.max_sub_devices = data.get("max_sub_devices")
                update_fields.append("max_sub_devices")
                changed_fields.append("max_sub_devices")
            locked.save(using="control", update_fields=update_fields)
        elif action == "inherit_default":
            locked.sub_guard_config = {}
            locked.max_sub_devices = None
            locked.save(using="control", update_fields=["sub_guard_config", "max_sub_devices", "updated_at"])
            changed_fields = ["sub_guard_config", "max_sub_devices"]
        elif action == "remove_device":
            dev_id = data.get("device_id")
            if not dev_id:
                raise ValidationError({"device_id": "انتخاب دستگاه یا IP برای حذف الزامی است."})
            deleted, _ = (
                CustomerSubDevice.objects.using("control")
                .filter(pk=dev_id, reseller_id=locked.reseller_id, customer_id=locked.id)
                .delete()
            )
            if not deleted:
                raise ValidationError({"device_id": "دستگاه یا IP مورد نظر یافت نشد."})
            changed_fields = ["sub_devices"]
        elif action == "toggle_device_block":
            dev_id = data.get("device_id")
            if not dev_id:
                raise ValidationError({"device_id": "انتخاب دستگاه یا IP الزامی است."})
            dev = (
                CustomerSubDevice.objects.using("control")
                .select_for_update()
                .filter(pk=dev_id, reseller_id=locked.reseller_id, customer_id=locked.id)
                .first()
            )
            if dev is None:
                raise ValidationError({"device_id": "دستگاه یا IP مورد نظر یافت نشد."})
            dev.is_blocked = not dev.is_blocked
            dev.save(using="control", update_fields=["is_blocked"])
            changed_fields = ["sub_devices"]

        services.audit(
            actor,
            locked.reseller,
            f"customer.sub_guard_{action}",
            customer=locked,
            fields=changed_fields,
            using="control",
        )
        return sub_guard.serialize_customer_guard_state(locked, _effective_policy_for_customer(locked))


class CustomerSubGuardView(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, pk):
        services.require_permission(request.user, "subscriptions.read")
        customer = Customer.objects.select_related("reseller").get(
            pk=pk, reseller_id=request.user.reseller_id
        )
        return Response(
            {
                "data": sub_guard.serialize_customer_guard_state(
                    customer, _effective_policy_for_customer(customer), using="default"
                )
            }
        )

    @extend_schema(request=CustomerSubGuardUpdateInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_permission(request.user, "subscriptions.manage")
        customer = Customer.objects.select_related("reseller").get(
            pk=pk, reseller_id=request.user.reseller_id
        )
        data = validated(CustomerSubGuardUpdateInput, request)
        return Response(
            {"data": _apply_customer_sub_guard_action(request.user, customer, data, is_admin=False)}
        )


class AdminCustomerSubGuardView(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, pk):
        services.require_admin(request.user)
        customer = Customer.objects.using("control").select_related("reseller").get(pk=pk)
        return Response(
            {
                "data": sub_guard.serialize_customer_guard_state(
                    customer, _effective_policy_for_customer(customer)
                )
            }
        )

    @extend_schema(request=CustomerSubGuardUpdateInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        services.require_admin(request.user)
        customer = Customer.objects.using("control").select_related("reseller").get(pk=pk)
        data = validated(CustomerSubGuardUpdateInput, request)
        return Response(
            {"data": _apply_customer_sub_guard_action(request.user, customer, data, is_admin=True)}
        )
