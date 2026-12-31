"""Subscription Device (HWID) & IP Guard for `/sub/<token>` white-label endpoints.

Supports:
- Real hardware device locking (`x-hwid`) for Happ and HWID-capable clients.
- Client IP registration and locking for v2rayNG, V2Box, Streisand, Shadowrocket, Hiddify, etc.
- Optional strict auto-cutoff (`guard_auto_suspend_on_violation`) locking the subscription
  immediately when an unauthorized IP or device attempts access, with full audit log visibility.
"""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from .models import Customer, CustomerSubAccessLog, CustomerSubDevice

_APP_PATTERNS: tuple[tuple[str, str], ...] = (
    ("happ", "Happ"),
    ("v2box", "V2Box"),
    ("v2rayng", "v2rayNG"),
    ("v2rayn", "v2rayN"),
    ("hiddify", "Hiddify"),
    ("streisand", "Streisand"),
    ("shadowrocket", "Shadowrocket"),
    ("nekobox", "NekoBox"),
    ("nekoray", "NekoRay"),
    ("sing-box", "Sing-box"),
    ("clash", "Clash"),
    ("mihomo", "Clash"),
    ("karing", "Karing"),
    ("foxray", "FoXray"),
    ("v2raytun", "v2RayTun"),
    ("curl", "curl"),
)

_MAX_ACCESS_LOGS_PER_CUSTOMER = 40
_BLOCKED_LOG_DEDUP_WINDOW = timedelta(seconds=60)
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")
_BRACKETED_IPV6_RE = re.compile(r"^\[([^\]]+)\](?::\d+)?$")


def _clean_text(value: Any, max_len: int) -> str:
    return _CONTROL_CHARS_RE.sub(" ", str(value or "")).strip()[:max_len]


def _parse_ip(raw: str) -> str:
    candidate = str(raw or "").strip()
    if not candidate:
        return ""
    m = _BRACKETED_IPV6_RE.match(candidate)
    if m:
        candidate = m.group(1)
    elif candidate.count(":") == 1 and "." in candidate:
        candidate = candidate.split(":", 1)[0]
    try:
        ip_obj = ipaddress.ip_address(candidate)
    except ValueError:
        return ""
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        return str(ip_obj.ipv4_mapped)
    return str(ip_obj)


def _trusted_proxy_networks() -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
    raw = getattr(
        settings,
        "NEXORA_TRUSTED_PROXIES",
        ("127.0.0.1/32", "::1/128", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"),
    )
    nets: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
    for item in raw:
        try:
            nets.append(ipaddress.ip_network(str(item).strip(), strict=False))
        except ValueError:
            continue
    return tuple(nets)


def _is_trusted_proxy(ip_str: str) -> bool:
    if not ip_str:
        return False
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return any(ip_obj in net for net in _trusted_proxy_networks())


def extract_client_ip(request) -> str:
    """Extract the real client IP safely behind trusted reverse proxies.

    Spoofing protection:
    - Forwarding headers are ONLY trusted when REMOTE_ADDR is in NEXORA_TRUSTED_PROXIES.
    - X-Forwarded-For is walked RIGHT-TO-LEFT so client-prepended spoofed IPs are ignored.
    - CF-Connecting-IP is ONLY trusted when NEXORA_TRUST_CF_HEADER=True and REMOTE_ADDR is trusted.
    """
    headers = getattr(request, "headers", {}) or {}
    meta = getattr(request, "META", {}) or {}

    remote_ip = _parse_ip(meta.get("REMOTE_ADDR") or "")
    if not _is_trusted_proxy(remote_ip):
        return remote_ip

    if getattr(settings, "NEXORA_TRUST_CF_HEADER", False):
        cf_ip = _parse_ip(headers.get("CF-Connecting-IP") or meta.get("HTTP_CF_CONNECTING_IP") or "")
        if cf_ip:
            return cf_ip

    xff = str(headers.get("X-Forwarded-For") or meta.get("HTTP_X_FORWARDED_FOR") or "")
    if xff:
        parts = [_parse_ip(part) for part in xff.split(",")]
        valid = [p for p in parts if p]
        for candidate in reversed(valid):
            if not _is_trusted_proxy(candidate):
                return candidate
        if valid:
            return valid[0]

    x_real = _parse_ip(headers.get("X-Real-IP") or meta.get("HTTP_X_REAL_IP") or "")
    if x_real and not _is_trusted_proxy(x_real):
        return x_real

    return remote_ip


def normalize_ip_identifier(ip_str: str, match_mode: str = "exact") -> str:
    """Return exact canonical IP or /24 (IPv4) / /48 (IPv6) subnet identifier."""
    parsed = _parse_ip(ip_str)
    if not parsed:
        return ""
    if str(match_mode or "exact").lower() == "subnet24":
        ip_obj = ipaddress.ip_address(parsed)
        if isinstance(ip_obj, ipaddress.IPv4Address):
            return str(ipaddress.ip_network(f"{parsed}/24", strict=False))
        return str(ipaddress.ip_network(f"{parsed}/48", strict=False))
    return parsed


def detect_client_app(user_agent: str) -> str:
    ua_low = str(user_agent or "").lower()
    for needle, label in _APP_PATTERNS:
        if needle in ua_low:
            return label
    if not ua_low:
        return "نامشخص"
    return _clean_text(user_agent.split("/", 1)[0].split(" ", 1)[0], 32) or "سایر"


def extract_client_telemetry(request) -> dict[str, str]:
    headers = getattr(request, "headers", {}) or {}
    ua = _clean_text(headers.get("User-Agent") or "", 160)
    hwid = _clean_text(headers.get("x-hwid") or headers.get("X-HWID") or "", 128)
    os_name = _clean_text(headers.get("x-device-os") or headers.get("X-Device-OS") or "", 40)
    os_ver = _clean_text(headers.get("x-ver-os") or headers.get("X-Ver-OS") or "", 20)
    device_os = f"{os_name} {os_ver}".strip()[:64]
    device_model = _clean_text(headers.get("x-device-model") or headers.get("X-Device-Model") or "", 96)
    return {
        "ip": extract_client_ip(request),
        "hwid": hwid,
        "app_name": detect_client_app(ua),
        "device_os": device_os,
        "device_model": device_model,
        "user_agent": ua,
    }


@dataclass(frozen=True)
class GuardDecision:
    allowed: bool
    action: str
    reason_fa: str
    max_devices: int
    telemetry: dict[str, str]


def _log_access(customer: Customer, telemetry: dict[str, str], action: str) -> None:
    if action == CustomerSubAccessLog.Action.BLOCKED_LOCKED:
        # Throttle repeated blocked-locked log writes to prevent DB write amplification
        recent_dup = (
            CustomerSubAccessLog.objects.using("control")
            .filter(
                reseller_id=customer.reseller_id,
                customer_id=customer.id,
                client_ip=telemetry["ip"],
                action=action,
                created_at__gte=timezone.now() - _BLOCKED_LOG_DEDUP_WINDOW,
            )
            .exists()
        )
        if recent_dup:
            return

    CustomerSubAccessLog.objects.using("control").create(
        reseller_id=customer.reseller_id,
        customer_id=customer.id,
        client_ip=telemetry["ip"],
        hwid=telemetry["hwid"],
        app_name=telemetry["app_name"],
        device_os=telemetry["device_os"],
        device_model=telemetry["device_model"],
        action=action,
    )
    stale_ids = list(
        CustomerSubAccessLog.objects.using("control")
        .filter(reseller_id=customer.reseller_id, customer_id=customer.id)
        .order_by("-created_at")
        .values_list("id", flat=True)[_MAX_ACCESS_LOGS_PER_CUSTOMER:]
    )
    if stale_ids:
        CustomerSubAccessLog.objects.using("control").filter(id__in=stale_ids).delete()


def resolve_customer_max_devices(customer: Any, policy: dict[str, Any]) -> int:
    override = getattr(customer, "max_sub_devices", None)
    if override is not None:
        try:
            return max(1, min(20, int(override)))
        except (TypeError, ValueError):
            pass
    try:
        return max(1, min(20, int(policy.get("guard_default_max_devices") or 1)))
    except (TypeError, ValueError):
        return 1


def evaluate_subscription_access(
    customer: Any,
    request,
    policy: dict[str, Any],
) -> GuardDecision:
    """Enforce Happ HWID and/or IP lock on a raw `/sub/<token>` request and log access."""
    telemetry = extract_client_telemetry(request)
    if not policy.get("guard_enabled"):
        return GuardDecision(
            allowed=True,
            action="bypass",
            reason_fa="",
            max_devices=resolve_customer_max_devices(customer, policy),
            telemetry=telemetry,
        )

    max_devices = resolve_customer_max_devices(customer, policy)
    hwid_enabled = bool(policy.get("guard_hwid_enabled", True))
    ip_lock_enabled = bool(policy.get("guard_ip_lock_enabled", True))
    happ_only = bool(policy.get("guard_happ_only", False))
    ip_match_mode = str(policy.get("guard_ip_match_mode") or "exact")
    auto_suspend = bool(policy.get("guard_auto_suspend_on_violation", False))

    with transaction.atomic(using="control"):
        # Lock customer row to avoid race conditions when 2 devices hit simultaneously
        locked_customer = Customer.objects.using("control").select_for_update().filter(pk=customer.id).first()
        if locked_customer is None:
            return GuardDecision(
                allowed=False,
                action="blocked_locked",
                reason_fa="اشتراک یافت نشد.",
                max_devices=max_devices,
                telemetry=telemetry,
            )

        if locked_customer.sub_guard_locked:
            _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.BLOCKED_LOCKED)
            return GuardDecision(
                allowed=False,
                action=CustomerSubAccessLog.Action.BLOCKED_LOCKED,
                reason_fa="این اشتراک به‌دلیل ورود از دستگاه یا IP غیرمجاز قفل شده است. لطفاً به پشتیبانی پیام دهید.",
                max_devices=max_devices,
                telemetry=telemetry,
            )

        hwid = telemetry["hwid"]
        client_ip = telemetry["ip"]
        now = timezone.now()

        # Branch 1: Client sent hardware ID (Happ / Hiddify) and HWID lock is enabled
        if hwid and hwid_enabled:
            existing = (
                CustomerSubDevice.objects.using("control")
                .filter(
                    reseller_id=locked_customer.reseller_id,
                    customer_id=locked_customer.id,
                    lock_type=CustomerSubDevice.LockType.HWID,
                    identifier=hwid,
                )
                .first()
            )
            if existing is not None:
                if existing.is_blocked:
                    _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.BLOCKED_MANUAL)
                    return GuardDecision(
                        allowed=False,
                        action=CustomerSubAccessLog.Action.BLOCKED_MANUAL,
                        reason_fa="دسترسی این دستگاه توسط پشتیبانی مسدود شده است.",
                        max_devices=max_devices,
                        telemetry=telemetry,
                    )
                CustomerSubDevice.objects.using("control").filter(pk=existing.pk).update(
                    last_ip=client_ip or existing.last_ip,
                    app_name=telemetry["app_name"] or existing.app_name,
                    device_os=telemetry["device_os"] or existing.device_os,
                    device_model=telemetry["device_model"] or existing.device_model,
                    user_agent=telemetry["user_agent"] or existing.user_agent,
                    hit_count=F("hit_count") + 1,
                    last_seen_at=now,
                )
                _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.ALLOWED)
                return GuardDecision(
                    allowed=True,
                    action=CustomerSubAccessLog.Action.ALLOWED,
                    reason_fa="",
                    max_devices=max_devices,
                    telemetry=telemetry,
                )

            current_count = (
                CustomerSubDevice.objects.using("control")
                .filter(
                    reseller_id=locked_customer.reseller_id,
                    customer_id=locked_customer.id,
                    is_blocked=False,
                )
                .count()
            )
            if current_count < max_devices:
                CustomerSubDevice.objects.using("control").create(
                    reseller_id=locked_customer.reseller_id,
                    customer_id=locked_customer.id,
                    lock_type=CustomerSubDevice.LockType.HWID,
                    identifier=hwid,
                    last_ip=client_ip,
                    app_name=telemetry["app_name"],
                    device_os=telemetry["device_os"],
                    device_model=telemetry["device_model"],
                    user_agent=telemetry["user_agent"],
                )
                _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.REGISTERED)
                return GuardDecision(
                    allowed=True,
                    action=CustomerSubAccessLog.Action.REGISTERED,
                    reason_fa="",
                    max_devices=max_devices,
                    telemetry=telemetry,
                )

            if auto_suspend:
                locked_customer.sub_guard_locked = True
                locked_customer.save(using="control", update_fields=["sub_guard_locked"])
            _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.BLOCKED_HWID_LIMIT)
            return GuardDecision(
                allowed=False,
                action=CustomerSubAccessLog.Action.BLOCKED_HWID_LIMIT,
                reason_fa=f"سقف مجاز دستگاه برای این اشتراک ({max_devices} دستگاه) تکمیل شده است.",
                max_devices=max_devices,
                telemetry=telemetry,
            )

        # Branch 2: Client did NOT send HWID (v2rayNG, V2Box, Streisand, Shadowrocket, etc.)
        if happ_only:
            _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.BLOCKED_HAPP_ONLY)
            return GuardDecision(
                allowed=False,
                action=CustomerSubAccessLog.Action.BLOCKED_HAPP_ONLY,
                reason_fa="این اشتراک فقط از طریق اپلیکیشن Happ (با شناسهٔ دستگاه) قابل دریافت است.",
                max_devices=max_devices,
                telemetry=telemetry,
            )

        if ip_lock_enabled:
            if not client_ip:
                _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.BLOCKED_IP_LIMIT)
                return GuardDecision(
                    allowed=False,
                    action=CustomerSubAccessLog.Action.BLOCKED_IP_LIMIT,
                    reason_fa="نشانی IP معتبر برای تأیید دسترسی اشتراک قابل تشخیص نیست.",
                    max_devices=max_devices,
                    telemetry=telemetry,
                )
            ip_id = normalize_ip_identifier(client_ip, ip_match_mode)
            existing_ip = (
                CustomerSubDevice.objects.using("control")
                .filter(
                    reseller_id=locked_customer.reseller_id,
                    customer_id=locked_customer.id,
                    lock_type=CustomerSubDevice.LockType.IP,
                    identifier=ip_id,
                )
                .first()
            )
            if existing_ip is not None:
                if existing_ip.is_blocked:
                    _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.BLOCKED_MANUAL)
                    return GuardDecision(
                        allowed=False,
                        action=CustomerSubAccessLog.Action.BLOCKED_MANUAL,
                        reason_fa="دسترسی این IP توسط پشتیبانی مسدود شده است.",
                        max_devices=max_devices,
                        telemetry=telemetry,
                    )
                CustomerSubDevice.objects.using("control").filter(pk=existing_ip.pk).update(
                    last_ip=client_ip,
                    app_name=telemetry["app_name"] or existing_ip.app_name,
                    user_agent=telemetry["user_agent"] or existing_ip.user_agent,
                    hit_count=F("hit_count") + 1,
                    last_seen_at=now,
                )
                _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.ALLOWED)
                return GuardDecision(
                    allowed=True,
                    action=CustomerSubAccessLog.Action.ALLOWED,
                    reason_fa="",
                    max_devices=max_devices,
                    telemetry=telemetry,
                )

            current_count = (
                CustomerSubDevice.objects.using("control")
                .filter(
                    reseller_id=locked_customer.reseller_id,
                    customer_id=locked_customer.id,
                    is_blocked=False,
                )
                .count()
            )
            if current_count < max_devices:
                CustomerSubDevice.objects.using("control").create(
                    reseller_id=locked_customer.reseller_id,
                    customer_id=locked_customer.id,
                    lock_type=CustomerSubDevice.LockType.IP,
                    identifier=ip_id,
                    last_ip=client_ip,
                    app_name=telemetry["app_name"],
                    device_os=telemetry["device_os"],
                    device_model=telemetry["device_model"],
                    user_agent=telemetry["user_agent"],
                )
                _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.REGISTERED)
                return GuardDecision(
                    allowed=True,
                    action=CustomerSubAccessLog.Action.REGISTERED,
                    reason_fa="",
                    max_devices=max_devices,
                    telemetry=telemetry,
                )

            if auto_suspend:
                locked_customer.sub_guard_locked = True
                locked_customer.save(using="control", update_fields=["sub_guard_locked"])
            _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.BLOCKED_IP_LIMIT)
            return GuardDecision(
                allowed=False,
                action=CustomerSubAccessLog.Action.BLOCKED_IP_LIMIT,
                reason_fa=f"ورود با IP غیرمجاز ({client_ip}) شناسایی شد؛ سقف مجاز ({max_devices}) تکمیل است.",
                max_devices=max_devices,
                telemetry=telemetry,
            )

        _log_access(locked_customer, telemetry, CustomerSubAccessLog.Action.ALLOWED)
        return GuardDecision(
            allowed=True,
            action=CustomerSubAccessLog.Action.ALLOWED,
            reason_fa="",
            max_devices=max_devices,
            telemetry=telemetry,
        )


def serialize_customer_guard_state(
    customer: Customer,
    effective_policy: dict[str, Any],
    *,
    using: str = "control",
) -> dict[str, Any]:
    devices = list(
        CustomerSubDevice.objects.using(using)
        .filter(reseller_id=customer.reseller_id, customer_id=customer.id)
        .order_by("-last_seen_at")[:50]
    )
    logs = list(
        CustomerSubAccessLog.objects.using(using)
        .filter(reseller_id=customer.reseller_id, customer_id=customer.id)
        .order_by("-created_at")[:25]
    )
    return {
        "guard_enabled": bool(effective_policy.get("guard_enabled")),
        "guard_hwid_enabled": bool(effective_policy.get("guard_hwid_enabled", True)),
        "guard_ip_lock_enabled": bool(effective_policy.get("guard_ip_lock_enabled", True)),
        "guard_ip_match_mode": str(effective_policy.get("guard_ip_match_mode") or "exact"),
        "guard_auto_suspend_on_violation": bool(
            effective_policy.get("guard_auto_suspend_on_violation", False)
        ),
        "guard_happ_only": bool(effective_policy.get("guard_happ_only", False)),
        "sub_guard_locked": bool(customer.sub_guard_locked),
        "max_sub_devices": customer.max_sub_devices,
        "effective_max_devices": resolve_customer_max_devices(customer, effective_policy),
        "registered_count": sum(1 for d in devices if not d.is_blocked),
        "devices": [
            {
                "id": str(d.id),
                "lock_type": d.lock_type,
                "identifier": d.identifier,
                "last_ip": d.last_ip,
                "app_name": d.app_name,
                "device_os": d.device_os,
                "device_model": d.device_model,
                "hit_count": d.hit_count,
                "is_blocked": d.is_blocked,
                "first_seen_at": d.first_seen_at.isoformat(),
                "last_seen_at": d.last_seen_at.isoformat(),
            }
            for d in devices
        ],
        "recent_logs": [
            {
                "id": str(log.id),
                "client_ip": log.client_ip,
                "hwid": log.hwid,
                "app_name": log.app_name,
                "device_os": log.device_os,
                "device_model": log.device_model,
                "action": log.action,
                "created_at": log.created_at.isoformat(),
            }
            for log in logs
        ],
    }
