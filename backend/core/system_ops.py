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
from .models import (
    AuditLog,
    Customer,
    PlanRule,
    PurchaseOrder,
    RechargeRequest,
    Reseller,
    ResellerPlanPolicy,
    WalletAccount,
    WalletEntry,
    WalletJournal,
)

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
    return "0.3.0"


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
            "resellers": Reseller.objects.using("control").count(),
            "customers": Customer.objects.using("control").exclude(status="archived").count(),
            "orders": PurchaseOrder.objects.using("control").count(),
            "journals": WalletJournal.objects.using("control").count(),
            "pending_recharges": RechargeRequest.objects.using("control").filter(status="pending").count(),
        }

        return Response(
            {
                "data": {
                    "version": current_version,
                    "release": {**release, "update_available": update_available},
                    "counts": counts,
                    "connectix": {
                        "configured": cx.is_configured(),
                        "base_url": getattr(settings, "CONNECTIX_API_BASE_URL", ""),
                        "spec_version": "1.2.0",
                    },
                    "commands": {
                        "update": "sudo nexora-reseller update",
                        "backup": "sudo nexora-reseller backup",
                        "restore": "sudo nexora-reseller restore /var/backups/nexora-reseller-platform/<file>.dump",
                        "doctor": "sudo nexora-reseller doctor",
                        "token": "sudo nexora-reseller token",
                    },
                }
            }
        )


class AdminSystemBackupExport(APIView):
    """Export a sanitized operational JSON snapshot (excludes secrets & password hashes)."""

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        services.require_admin(request.user)
        snapshot_data = {
            "resellers": [
                {
                    "id": str(r.id),
                    "name": r.name,
                    "status": r.status,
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
                    "connectix_client_id": c.connectix_client_id,
                    "connectix_username": c.connectix_username,
                    "created_at": c.created_at.isoformat(),
                }
                for c in Customer.objects.using("control").order_by("created_at")
            ],
            "plan_rules": [
                {
                    "id": str(pr.id),
                    "upstream_plan_id": pr.upstream_plan_id,
                    "category_name": pr.category_name,
                    "default_wholesale_toman": pr.default_wholesale_toman,
                    "default_retail_toman": pr.default_retail_toman,
                    "is_enabled": pr.is_enabled,
                }
                for pr in PlanRule.objects.using("control").order_by("upstream_plan_id")
            ],
            "reseller_plan_policies": [
                {
                    "reseller_id": str(p.reseller_id),
                    "upstream_plan_id": p.upstream_plan_id,
                    "is_enabled": p.is_enabled,
                    "wholesale_price_toman": p.wholesale_price_toman,
                    "retail_price_toman": p.retail_price_toman,
                }
                for p in ResellerPlanPolicy.objects.using("control").order_by(
                    "reseller_id", "upstream_plan_id"
                )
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
                    "plan_id": o.plan_id,
                    "plan_title": o.plan_title,
                    "amount_toman": o.amount_toman,
                    "wholesale_price_toman": o.wholesale_price_toman,
                    "retail_price_toman": o.retail_price_toman,
                    "status": o.status,
                    "connectix_client_id": o.connectix_client_id,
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
                for rr in RechargeRequest.objects.using("control").order_by("-created_at")[:1000]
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
        AuditLog.objects.using("control").create(
            actor=request.user,
            action="system.backup_exported",
            changed_fields=["sha256"],
        )
        return Response(
            {
                "meta": {
                    "format": "nexora-reseller-logical-backup-v1",
                    "version": read_installed_version(),
                    "exported_at": timezone.now().isoformat(),
                    "sha256": digest,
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


class UpstreamPlanVisibilityInput(serializers.Serializer):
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
        AuditLog.objects.using("control").create(
            actor=request.user,
            action="upstream.plan_visibility_updated",
            changed_fields=[ser.validated_data["target"]],
        )
        return Response({"data": {"ok": True, "message": result.get("message") or "ذخیره شد."}})


class CouponCreateInput(serializers.Serializer):
    coupon_code = serializers.CharField(min_length=2, max_length=64)
    is_applied_to_all_plans = serializers.BooleanField(default=True)
    seller_plans_ids = serializers.ListField(
        child=serializers.CharField(max_length=64), required=False, default=list
    )
    amount = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    per_cent = serializers.IntegerField(min_value=0, max_value=100, required=False, allow_null=True)
    using_count = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    start_date = serializers.CharField(max_length=32, required=False, allow_blank=True, default="")
    end_date = serializers.CharField(max_length=32, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if not attrs.get("amount") and not attrs.get("per_cent"):
            raise ValidationError("مبلغ تخفیف یا درصد تخفیف باید مشخص شود.")
        return attrs


class CouponStatusInput(serializers.Serializer):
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
        AuditLog.objects.using("control").create(
            actor=request.user,
            action="upstream.coupon_created",
            changed_fields=["coupon_code"],
        )
        return Response({"data": result.get("data") or {"ok": True}}, status=201)


class AdminConnectixCouponStatus(APIView):
    @extend_schema(request=CouponStatusInput, responses=OpenApiTypes.OBJECT)
    def post(self, request, coupon_id: str):
        services.require_admin(request.user)
        ser = CouponStatusInput(data=request.data)
        ser.is_valid(raise_exception=True)
        result = cx.update_coupon_status(coupon_id=coupon_id, is_active=ser.validated_data["is_active"])
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "تغییر وضعیت کد تخفیف ناموفق بود.")
        AuditLog.objects.using("control").create(
            actor=request.user,
            action="upstream.coupon_status_updated",
            changed_fields=["is_active"],
        )
        return Response({"data": {"ok": True}})


class AdminConnectixCouponDelete(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def post(self, request, coupon_id: str):
        services.require_admin(request.user)
        result = cx.delete_coupon(coupon_id=coupon_id)
        if result["outcome"] != "succeeded":
            raise ValidationError(result.get("message") or "حذف کد تخفیف ناموفق بود.")
        AuditLog.objects.using("control").create(
            actor=request.user,
            action="upstream.coupon_deleted",
            changed_fields=["coupon_id"],
        )
        return Response({"data": {"ok": True}})
