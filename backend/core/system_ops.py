"""Admin system status, GitHub release check, sanitized logical backup export,
and verified Connectix v1.2.0 upstream settings views."""

from __future__ import annotations

import hashlib
import json
import os
import threading
import time
from pathlib import Path
from typing import Any

import httpx
from django.conf import settings
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from . import connectix as cx
from . import services
from . import telegram as tg
from .models import (
    AuditLog,
    Customer,
    PlanRule,
    PurchaseOrder,
    Reseller,
    ResellerPlanPolicy,
    WalletAccount,
    WalletEntry,
    WalletJournal,
    WalletRechargeRequest,
)
from .serializers import StrictSerializer

GITHUB_REPO = "NexoraImen/nexora-reseller-platform"
_RELEASE_CACHE_TTL = 300.0
_release_lock = threading.Lock()
_release_cache: tuple[float, dict[str, Any]] | None = None


def read_installed_version() -> str:
    candidates = [
        Path(settings.BASE_DIR).parent / "VERSION",
        Path("/app/VERSION"),
        Path(settings.BASE_DIR) / "VERSION",
    ]
    for path in candidates:
        if path.is_file():
            val = path.read_text(encoding="utf-8").strip()
            if val:
                return val
    return "0.5.0"


def _parse_semver(version_text: str) -> tuple[int, ...]:
    cleaned = version_text.strip().lstrip("v").split("-", 1)[0]
    parts: list[int] = []
    for piece in cleaned.split("."):
        try:
            parts.append(int(piece))
        except ValueError:
            parts.append(0)
    return tuple(parts)


def check_latest_github_release(*, force: bool = False) -> dict[str, Any]:
    global _release_cache
    now = time.monotonic()
    with _release_lock:
        if not force and _release_cache and (now - _release_cache[0]) < _RELEASE_CACHE_TTL:
            return dict(_release_cache[1])

    result: dict[str, Any] = {
        "checked": False,
        "latest_tag": None,
        "latest_version": None,
        "release_url": f"https://github.com/{GITHUB_REPO}/releases",
        "published_at": None,
        "error": None,
    }
    if os.environ.get("NEXORA_DISABLE_RELEASE_CHECK") == "1":
        result["error"] = "disabled"
        return result

    try:
        with httpx.Client(timeout=5.0) as client:
            resp = client.get(
                f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest",
                headers={"Accept": "application/vnd.github+json", "User-Agent": "nexora-reseller-panel"},
            )
            if resp.status_code == 200:
                payload = resp.json()
                tag = str(payload.get("tag_name") or "").strip()
                result.update(
                    {
                        "checked": True,
                        "latest_tag": tag or None,
                        "latest_version": tag.lstrip("v") if tag else None,
                        "release_url": str(payload.get("html_url") or result["release_url"]),
                        "published_at": payload.get("published_at"),
                        "error": None,
                    }
                )
            else:
                result["error"] = f"HTTP {resp.status_code}"
    except Exception:
        result["error"] = "network_unavailable"

    with _release_lock:
        _release_cache = (now, dict(result))
    return result


def _audit_admin_op(actor, action: str, fields: list[str] | tuple[str, ...] = ()) -> None:
    tenant = services.get_or_create_admin_direct_reseller(actor)
    services.audit(actor, tenant, action, fields=fields, using="control")


class AdminSystemStatus(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        force = request.query_params.get("refresh") == "1"
        current_version = read_installed_version()
        release = check_latest_github_release(force=force)
        latest_ver = release.get("latest_version")
        update_available = bool(latest_ver and _parse_semver(latest_ver) > _parse_semver(current_version))

        counts = {
            "resellers": Reseller.objects.using("control").filter(is_direct_admin=False).count(),
            "customers": Customer.objects.using("control").exclude(status="archived").count(),
            "orders": PurchaseOrder.objects.using("control").count(),
            "journals": WalletJournal.objects.using("control").count(),
            "pending_recharges": WalletRechargeRequest.objects.using("control")
            .filter(status="pending")
            .count(),
        }
        configured = cx.is_configured()
        balance = cx.get_balance() if configured else None
        sub_domain = str(getattr(settings, "NEXORA_SUB_DOMAIN", "") or "").strip()
        panel_domain = str(getattr(settings, "NEXORA_DOMAIN", "") or "").strip()
        webhook_ip = tg.get_webhook_ip()
        relay_domain = panel_domain or sub_domain or request.get_host().split(":", 1)[0]
        origin_arg = webhook_ip or "<FOREIGN_VPS_IP>"
        relay_script_url = f"https://raw.githubusercontent.com/{GITHUB_REPO}/main/scripts/iran-relay.sh"

        return Response(
            {
                "data": {
                    "version": current_version,
                    "release": {**release, "update_available": update_available},
                    "counts": counts,
                    "connectix": {
                        "configured": configured,
                        "base_url": getattr(settings, "CONNECTIX_API_BASE_URL", ""),
                        "spec_version": "1.2.0",
                        "balance": balance,
                    },
                    "subscription": {
                        "domain": sub_domain or panel_domain,
                        "custom_sub_domain": sub_domain,
                        "white_label_enabled": bool(sub_domain or panel_domain),
                        "command_set_sub_domain": "sudo nexora-reseller sub-domain sub.yourdomain.com",
                    },
                    "relay": {
                        "domain": relay_domain,
                        "telegram_webhook_ip": webhook_ip,
                        "telegram_webhook_pinned": bool(webhook_ip),
                        "agent_script_url": relay_script_url,
                        "command_iran_agent": (
                            f"curl --proto '=https' --tlsv1.2 -fsSL {relay_script_url} "
                            f"| sudo bash -s -- --origin {origin_arg} --domain {relay_domain or 'panel.yourdomain.com'}"
                        ),
                        "command_foreign_enable": "sudo nexora-reseller relay enable",
                        "command_foreign_disable": "sudo nexora-reseller relay disable",
                    },
                    "commands": {
                        "update": "sudo nexora-reseller update",
                        "backup": "sudo nexora-reseller backup",
                        "restore": "sudo nexora-reseller restore /var/backups/nexora-reseller-platform/<file>.dump",
                        "doctor": "sudo nexora-reseller doctor",
                        "token": "sudo nexora-reseller token",
                        "sub_domain": "sudo nexora-reseller sub-domain sub.yourdomain.com",
                        "relay": "sudo nexora-reseller relay enable",
                    },
                }
            }
        )


class AdminSyncTelegramWebhooks(APIView):
    """Re-register Telegram webhooks for all active bots using current NEXORA_DOMAIN and TELEGRAM_WEBHOOK_IP."""

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        services.require_admin(request.user)
        results = services.sync_all_telegram_webhooks()
        ok_count = sum(1 for r in results if r.get("ok"))
        fail_count = len(results) - ok_count
        _audit_admin_op(
            request.user,
            "system.webhooks_synced",
            fields=("synced", "failed"),
        )
        return Response(
            {
                "data": {
                    "synced": ok_count,
                    "failed": fail_count,
                    "telegram_webhook_ip": tg.get_webhook_ip(),
                    "results": results,
                }
            }
        )


class AdminSystemBackupExport(APIView):
    """Export a sanitized operational JSON snapshot (excludes secrets & password hashes)."""

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        journals_total = WalletJournal.objects.using("control").count()
        orders_total = PurchaseOrder.objects.using("control").count()
        recharges_total = WalletRechargeRequest.objects.using("control").count()
        audits_total = AuditLog.objects.using("control").count()

        snapshot_data = {
            "resellers": [
                {
                    "id": str(r.id),
                    "name": r.name,
                    "status": r.status,
                    "is_direct_admin": bool(r.is_direct_admin),
                    "max_customers": r.max_customers,
                    "low_balance_threshold_toman": r.low_balance_threshold_toman,
                    "permissions": list(r.permissions),
                    "created_at": r.created_at.isoformat(),
                }
                for r in Reseller.objects.using("control").order_by("created_at")
            ],
            "customers": [
                {
                    "id": str(c.id),
                    "reseller_id": str(c.reseller_id),
                    "name": c.name,
                    "email": c.email,
                    "phone": c.phone,
                    "telegram_id": c.telegram_id,
                    "status": c.status,
                    "connectix_client_id": str(c.connectix_client_id) if c.connectix_client_id else None,
                    "connectix_username": c.connectix_username,
                    "created_at": c.created_at.isoformat(),
                }
                for c in Customer.objects.using("control").order_by("created_at")
            ],
            "plan_rules": [
                {
                    "id": str(pr.id),
                    "plan_id": str(pr.plan_id),
                    "category_name": pr.category_name,
                    "custom_title": pr.custom_title,
                    "default_wholesale_price_toman": pr.default_wholesale_price_toman,
                    "enabled": pr.enabled,
                }
                for pr in PlanRule.objects.using("control").order_by("plan_id")
            ],
            "reseller_plan_policies": [
                {
                    "reseller_id": str(p.reseller_id),
                    "plan_id": str(p.plan_id),
                    "enabled": p.enabled,
                    "reseller_price_toman": p.reseller_price_toman,
                    "retail_price_toman": p.retail_price_toman,
                }
                for p in ResellerPlanPolicy.objects.using("control").order_by("reseller_id", "plan_id")
            ],
            "wallet_accounts": [
                {
                    "reseller_id": str(a.reseller_id),
                    "account_type": a.account_type,
                    "currency": a.currency,
                    "balance": a.balance,
                }
                for a in WalletAccount.objects.using("control").order_by("reseller_id", "account_type")
            ],
            "wallet_journals": [
                {
                    "id": str(j.id),
                    "reseller_id": str(j.reseller_id),
                    "event_type": j.event_type,
                    "currency": j.currency,
                    "reference": j.reference,
                    "reason": j.reason,
                    "created_at": j.created_at.isoformat(),
                }
                for j in WalletJournal.objects.using("control").order_by("-created_at")[:2000]
            ],
            "wallet_entries_count": WalletEntry.objects.using("control").count(),
            "purchase_orders": [
                {
                    "id": str(o.id),
                    "reseller_id": str(o.reseller_id),
                    "customer_id": str(o.customer_id) if o.customer_id else None,
                    "operation": o.operation,
                    "plan_id": str(o.plan_id),
                    "plan_title": o.plan_title,
                    "amount_toman": o.amount_toman,
                    "wholesale_price_toman": o.wholesale_price_toman,
                    "retail_price_toman": o.retail_price_toman,
                    "status": o.status,
                    "connectix_client_id": str(o.connectix_client_id) if o.connectix_client_id else None,
                    "created_at": o.created_at.isoformat(),
                }
                for o in PurchaseOrder.objects.using("control").order_by("-created_at")[:2000]
            ],
            "recharge_requests": [
                {
                    "id": str(rr.id),
                    "reseller_id": str(rr.reseller_id),
                    "amount_toman": rr.amount_toman,
                    "status": rr.status,
                    "reference": rr.reference,
                    "created_at": rr.created_at.isoformat(),
                }
                for rr in WalletRechargeRequest.objects.using("control").order_by("-created_at")[:1000]
            ],
            "audit_logs_recent": [
                {
                    "id": str(al.id),
                    "action": al.action,
                    "reseller_id": str(al.reseller_id) if al.reseller_id else None,
                    "created_at": al.created_at.isoformat(),
                }
                for al in AuditLog.objects.using("control").order_by("-created_at")[:500]
            ],
        }
        canonical = json.dumps(snapshot_data, ensure_ascii=False, sort_keys=True).encode("utf-8")
        digest = hashlib.sha256(canonical).hexdigest()
        _audit_admin_op(request.user, "system.backup_exported", ["sha256"])
        return Response(
            {
                "meta": {
                    "format": "nexora-reseller-logical-backup-v1",
                    "version": read_installed_version(),
                    "exported_at": timezone.now().isoformat(),
                    "sha256": digest,
                    "truncated": {
                        "wallet_journals": journals_total > 2000,
                        "purchase_orders": orders_total > 2000,
                        "recharge_requests": recharges_total > 1000,
                        "audit_logs_recent": audits_total > 500,
                    },
                    "totals": {
                        "wallet_journals": journals_total,
                        "purchase_orders": orders_total,
                        "recharge_requests": recharges_total,
                        "audit_logs": audits_total,
                    },
                    "excludes": [
                        "password_hashes",
                        "django_secret_key",
                        "connectix_token",
                        "telegram_tokens",
                    ],
                },
                "data": snapshot_data,
            }
        )


class UpstreamPlanVisibilityInput(StrictSerializer):
    target = serializers.ChoiceField(choices=["panel", "robot", "archive"])
    value = serializers.BooleanField()


class AdminUpstreamPlanVisibility(APIView):
    @extend_schema(request=UpstreamPlanVisibilityInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, plan_id: str):
        services.require_admin(request.user)
        ser = UpstreamPlanVisibilityInput(data=request.data)
        ser.is_valid(raise_exception=True)
        result = cx.set_upstream_plan_visibility(
            plan_id=plan_id,
            target=ser.validated_data["target"],
            value=ser.validated_data["value"],
        )
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "اعمال تنظیم در سرور مرکزی ناموفق بود.")
        _audit_admin_op(request.user, "upstream.plan_visibility_updated", [ser.validated_data["target"]])
        return Response({"data": {"ok": True, "message": result.get("message") or "ذخیره شد."}})


class UpstreamPlanUpdateInput(StrictSerializer):
    net_profit = serializers.IntegerField(min_value=1, max_value=10_000_000_000)
    sell_price = serializers.IntegerField(min_value=1, max_value=10_000_000_000)
    seller_persian_title = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=50
    )
    seller_english_title = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=50
    )


class AdminUpstreamPlanUpdate(APIView):
    @extend_schema(request=UpstreamPlanUpdateInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, plan_id: str):
        services.require_admin(request.user)
        ser = UpstreamPlanUpdateInput(data=request.data)
        ser.is_valid(raise_exception=True)
        result = cx.update_plan(plan_id, **ser.validated_data)
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "به‌روزرسانی طرح در سرور مرکزی ناموفق بود.")
        _audit_admin_op(request.user, "upstream.plan_updated", ["net_profit", "sell_price"])
        return Response(
            {
                "data": {
                    "ok": True,
                    "message": result.get("message") or "طرح با موفقیت به‌روزرسانی شد.",
                    "plan": result.get("data"),
                }
            }
        )


class AdminUpstreamPlanDelete(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, plan_id: str):
        services.require_admin(request.user)
        result = cx.delete_plan(plan_id)
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "حذف طرح از سرور مرکزی ناموفق بود.")
        _audit_admin_op(request.user, "upstream.plan_deleted", ["plan_id"])
        return Response({"data": {"ok": True, "message": result.get("message") or "طرح با موفقیت حذف شد."}})


class PlanReorderItemInput(StrictSerializer):
    id = serializers.CharField(max_length=64)
    index = serializers.IntegerField(min_value=0, max_value=10000)


class PlanReorderInput(StrictSerializer):
    plans = PlanReorderItemInput(many=True, min_length=1, max_length=200)


class AdminUpstreamPlanReorder(APIView):
    @extend_schema(request=PlanReorderInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        services.require_admin(request.user)
        ser = PlanReorderInput(data=request.data)
        ser.is_valid(raise_exception=True)
        result = cx.update_plan_indexes(ser.validated_data["plans"])
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "ذخیرهٔ ترتیب طرح‌ها در سرور مرکزی ناموفق بود.")
        _audit_admin_op(request.user, "upstream.plans_reordered", ["plans"])
        return Response(
            {"data": {"ok": True, "message": result.get("message") or "ترتیب طرح‌ها با موفقیت ذخیره شد."}}
        )


class CouponCreateInput(StrictSerializer):
    coupon_code = serializers.CharField(min_length=2, max_length=64)
    is_applied_to_all_plans = serializers.BooleanField(default=True)
    seller_plans_ids = serializers.ListField(
        child=serializers.CharField(max_length=64), required=False, default=list, max_length=200
    )
    amount = serializers.IntegerField(min_value=0, max_value=10_000_000_000, required=False, allow_null=True)
    per_cent = serializers.IntegerField(min_value=0, max_value=100, required=False, allow_null=True)
    using_count = serializers.IntegerField(min_value=1, max_value=1_000_000, required=False, allow_null=True)
    start_date = serializers.CharField(max_length=32, required=False, allow_blank=True, default="")
    end_date = serializers.CharField(max_length=32, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if not attrs.get("amount") and not attrs.get("per_cent"):
            raise ValidationError("مبلغ تخفیف یا درصد تخفیف باید مشخص شود.")
        return attrs


class CouponUpdateInput(StrictSerializer):
    coupon_code = serializers.CharField(min_length=2, max_length=64, required=False)
    is_applied_to_all_plans = serializers.BooleanField(required=False)
    seller_plans_ids = serializers.ListField(
        child=serializers.CharField(max_length=64), required=False, max_length=200
    )
    amount = serializers.IntegerField(min_value=0, max_value=10_000_000_000, required=False, allow_null=True)
    per_cent = serializers.IntegerField(min_value=0, max_value=100, required=False, allow_null=True)
    using_count = serializers.IntegerField(min_value=1, max_value=1_000_000, required=False, allow_null=True)
    start_date = serializers.CharField(max_length=32, required=False, allow_blank=True, allow_null=True)
    end_date = serializers.CharField(max_length=32, required=False, allow_blank=True, allow_null=True)
    is_active = serializers.BooleanField(required=False)


class CouponStatusInput(StrictSerializer):
    is_active = serializers.BooleanField()


class AdminConnectixCoupons(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        coupons = cx.list_coupons()
        return Response({"data": coupons or [], "meta": {"available": coupons is not None}})

    @extend_schema(request=CouponCreateInput, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        services.require_admin(request.user)
        ser = CouponCreateInput(data=request.data)
        ser.is_valid(raise_exception=True)
        result = cx.create_coupon(**ser.validated_data)
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "ثبت کد تخفیف در سرور مرکزی ناموفق بود.")
        _audit_admin_op(request.user, "upstream.coupon_created", ["coupon_code"])
        return Response({"data": result.get("data") or {"ok": True}}, status=201)


class AdminConnectixCouponUpdate(APIView):
    @extend_schema(request=CouponUpdateInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, coupon_id: str):
        services.require_admin(request.user)
        ser = CouponUpdateInput(data=request.data)
        ser.is_valid(raise_exception=True)
        result = cx.update_coupon(coupon_id, **ser.validated_data)
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "ویرایش کد تخفیف در سرور مرکزی ناموفق بود.")
        _audit_admin_op(request.user, "upstream.coupon_updated", list(ser.validated_data.keys()))
        return Response({"data": result.get("data") or {"ok": True}})


class AdminConnectixCouponStatus(APIView):
    @extend_schema(request=CouponStatusInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, coupon_id: str):
        services.require_admin(request.user)
        ser = CouponStatusInput(data=request.data)
        ser.is_valid(raise_exception=True)
        result = cx.update_coupon_status(coupon_id=coupon_id, is_active=ser.validated_data["is_active"])
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "تغییر وضعیت کد تخفیف ناموفق بود.")
        _audit_admin_op(request.user, "upstream.coupon_status_updated", ["is_active"])
        return Response({"data": {"ok": True}})


class AdminConnectixCouponDelete(APIView):
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, coupon_id: str):
        services.require_admin(request.user)
        result = cx.delete_coupon(coupon_id=coupon_id)
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "حذف کد تخفیف ناموفق بود.")
        _audit_admin_op(request.user, "upstream.coupon_deleted", ["coupon_id"])
        return Response({"data": {"ok": True}})
