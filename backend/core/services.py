import hashlib
import json
import re
import secrets
import uuid
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth import authenticate
from django.db import IntegrityError, transaction
from django.db.models import Count, F, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, Throttled, ValidationError

from . import connectix as cx
from . import sub_proxy
from . import telegram as tg
from .api import Conflict
from .db import tenant_context
from .models import (
    AuditLog,
    Customer,
    CustomerSubDevice,
    LoginAttempt,
    PlanPriceHistory,
    PlanRule,
    PurchaseOrder,
    Reseller,
    ResellerPlanPolicy,
    TelegramBot,
    TelegramUpdateLog,
    User,
    WalletAccount,
    WalletEntry,
    WalletJournal,
)
from .policy import PERMISSIONS, PROFILES


def require_admin(user):
    if (
        not user.is_authenticated
        or not getattr(user, "is_active", True)
        or not user.is_superuser
        or user.reseller_id
    ):
        raise PermissionDenied()


def get_or_create_admin_direct_reseller(admin_user=None) -> Reseller:
    """Return the singleton direct-admin Reseller portfolio used for Admin's own customers & direct sales."""
    if admin_user is not None:
        require_admin(admin_user)
    try:
        with transaction.atomic(using="control"):
            tenant = (
                Reseller.objects.using("control").filter(is_direct_admin=True).order_by("created_at").first()
            )
            if tenant is None:
                tenant = Reseller.objects.using("control").create(
                    name="فروش مستقیم مدیر",
                    status=Reseller.Status.ACTIVE,
                    permissions=list(PERMISSIONS),
                    max_customers=100000,
                    low_balance_threshold_toman=0,
                    is_direct_admin=True,
                )
                ensure_wallet_accounts(tenant, using="control")
            return tenant
    except IntegrityError:
        return Reseller.objects.using("control").filter(is_direct_admin=True).order_by("created_at").first()


def create_admin_customer(actor, data):
    """Create a customer on behalf of Admin (defaults to direct-admin personal portfolio)."""
    require_admin(actor)
    clean = dict(data)
    clean.pop("expected_version", None)
    reseller_id = clean.pop("reseller_id", None)
    if reseller_id is None:
        direct_tenant = get_or_create_admin_direct_reseller(actor)
        target_reseller_id = direct_tenant.id
    else:
        target_reseller_id = reseller_id

    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=target_reseller_id)
        if not tenant.is_direct_admin:
            pending_customers = (
                PurchaseOrder.objects.using("control")
                .filter(
                    reseller=tenant,
                    customer__isnull=True,
                    operation=PurchaseOrder.Operation.CREATE_CLIENT,
                    status__in=[
                        PurchaseOrder.Status.RESERVED,
                        PurchaseOrder.Status.DISPATCHING,
                        PurchaseOrder.Status.UNKNOWN,
                    ],
                )
                .count()
            )
            if (
                Customer.objects.using("control").filter(reseller=tenant).exclude(status="archived").count()
                + pending_customers
                >= tenant.max_customers
            ):
                raise Conflict("سقف مشتریان مجاز نماینده تکمیل شده است.")
        customer = Customer.objects.using("control").create(reseller=tenant, **clean)
        audit(actor, tenant, "customer.created", customer=customer, using="control")
        return customer, tenant


def require_permission(user, permission, *, lock=False):
    if not user.is_authenticated or not getattr(user, "is_active", True) or not user.reseller_id:
        raise PermissionDenied()
    query = Reseller.objects
    if lock:
        query = query.select_for_update()
    tenant = query.get(pk=user.reseller_id)
    if tenant.status != Reseller.Status.ACTIVE or permission not in tenant.permissions:
        raise PermissionDenied()
    return tenant


def audit(actor, tenant, action, *, customer=None, fields=(), using="default"):
    AuditLog.objects.using(using).create(
        actor=actor, reseller=tenant, action=action, customer=customer, changed_fields=sorted(fields)
    )


def consume_login_attempt(username, ip):
    now = timezone.now()
    for scope, value, limit in [
        ("username", username.casefold(), settings.LOGIN_ATTEMPT_LIMITS["username"]),
        ("ip", ip, settings.LOGIN_ATTEMPT_LIMITS["ip"]),
    ]:
        key = salted_hmac(f"login-{scope}", value, algorithm="sha256").hexdigest()
        with transaction.atomic():
            attempt, _ = LoginAttempt.objects.select_for_update().get_or_create(
                key=key, defaults={"window_start": now}
            )
            if attempt.window_start < now - timedelta(minutes=10):
                attempt.count, attempt.window_start = 0, now
            if attempt.count >= limit:
                raise Throttled(wait=600)
            attempt.count += 1
            attempt.save(update_fields=["count", "window_start"])


def authenticate_user(request, username, password):
    from . import sub_guard

    client_ip = sub_guard.extract_client_ip(request) or request.META.get("REMOTE_ADDR", "unknown")
    consume_login_attempt(username, client_ip)
    user = authenticate(request, username=username.lower(), password=password)
    if not user:
        raise AuthenticationFailed()
    if user.reseller_id:
        with tenant_context(user.reseller_id):
            if not Reseller.objects.filter(pk=user.reseller_id, status="active").exists():
                raise AuthenticationFailed()
    return user


def create_reseller(actor, data):
    require_admin(actor)
    data = dict(data)
    if not data.get("username") or not data.get("password"):
        raise ValidationError({"username": "نام کاربری و گذرواژه الزامی است."})
    username, password = data.pop("username").lower(), data.pop("password")
    data.pop("expected_version", None)
    profile = data.pop("profile", "basic")
    if profile != "custom":
        data["permissions"] = PROFILES[profile]
    try:
        with transaction.atomic(using="control"):
            tenant = Reseller.objects.using("control").create(**data)
            user = User(username=username, reseller=tenant)
            user.set_password(password)
            user.save(using="control")
            ensure_wallet_accounts(tenant, using="control")
            audit(actor, tenant, "reseller.created", using="control")
            return tenant
    except IntegrityError as exc:
        raise Conflict("نام کاربری قبلاً استفاده شده است.") from exc


def update_reseller(actor, tenant_id, data):
    require_admin(actor)
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=tenant_id)
        data = dict(data)
        version = data.pop("expected_version", None)
        if version != tenant.version:
            raise Conflict()
        if "username" in data or "password" in data:
            raise ValidationError("برای تغییر گذرواژه از عملیات مخصوص استفاده کنید.")
        profile = data.pop("profile", None)
        if profile and profile != "custom":
            data["permissions"] = PROFILES[profile]
        if (
            "max_customers" in data
            and data["max_customers"]
            < Customer.objects.using("control").filter(reseller=tenant).exclude(status="archived").count()
        ):
            raise ValidationError({"max_customers": "سقف از تعداد مشتریان موجود کمتر است."})
        for key, value in data.items():
            setattr(tenant, key, value)
        if "status" in data and data["status"] != Reseller.Status.ACTIVE:
            User.objects.using("control").filter(reseller=tenant).update(
                session_version=F("session_version") + 1
            )
        tenant.version += 1
        tenant.save(using="control")
        audit(actor, tenant, "reseller.updated", fields=data, using="control")
        return tenant


def reset_password(actor, tenant_id, data):
    require_admin(actor)
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=tenant_id)
        if data["expected_version"] != tenant.version:
            raise Conflict()
        user = User.objects.using("control").filter(reseller=tenant).order_by("date_joined").first()
        if user is None:
            raise ValidationError({"reseller": "حساب کاربری برای این نماینده یافت نشد."})
        from .serializers import validate_new_password

        validate_new_password(data["password"], user.username)
        user.set_password(data["password"])
        user.session_version = F("session_version") + 1
        user.save(using="control", update_fields=["password", "session_version"])
        tenant.version += 1
        tenant.save(using="control", update_fields=["version"])
        audit(actor, tenant, "reseller.password_reset", using="control")


def create_customer(user, data):
    with transaction.atomic():
        tenant = require_permission(user, "customers.create", lock=True)
        pending_customers = PurchaseOrder.objects.filter(
            reseller=tenant,
            customer__isnull=True,
            operation=PurchaseOrder.Operation.CREATE_CLIENT,
            status__in=[
                PurchaseOrder.Status.RESERVED,
                PurchaseOrder.Status.DISPATCHING,
                PurchaseOrder.Status.UNKNOWN,
            ],
        ).count()
        if (
            Customer.objects.filter(reseller=tenant).exclude(status="archived").count() + pending_customers
            >= tenant.max_customers
        ):
            raise Conflict("سقف مشتریان مجاز تکمیل شده است.")
        data = dict(data)
        data.pop("expected_version", None)
        customer = Customer.objects.create(reseller=tenant, **data)
        audit(user, tenant, "customer.created", customer=customer)
        return customer


def update_customer(user, customer_id, data, *, archive=False):
    with transaction.atomic():
        tenant = require_permission(user, "customers.archive" if archive else "customers.update", lock=True)
        customer = Customer.objects.select_for_update().get(pk=customer_id, reseller=tenant)
        data = dict(data)
        if data.pop("expected_version", None) != customer.version:
            raise Conflict()
        if customer.status == "archived":
            raise Conflict("مشتری بایگانی شده است.")
        if archive:
            data.update(status="archived", archived_at=timezone.now())
        for key, value in data.items():
            setattr(customer, key, value)
        customer.version += 1
        customer.save()
        audit(
            user,
            tenant,
            "customer.archived" if archive else "customer.updated",
            customer=customer,
            fields=data,
        )
        return customer


def ensure_wallet_accounts(tenant, *, currency="IRT", using="control"):
    accounts = {}
    for account_type in WalletAccount.AccountType.values:
        account, _ = WalletAccount.objects.using(using).get_or_create(
            reseller=tenant,
            account_type=account_type,
            currency=currency,
        )
        accounts[account_type] = account
    return accounts


def get_reseller_wallet_summary(reseller_id, *, currency="IRT", using="default"):
    rows = {
        row.account_type: row.balance
        for row in WalletAccount.objects.using(using).filter(reseller_id=reseller_id, currency=currency)
    }
    return {
        "available": int(rows.get(WalletAccount.AccountType.AVAILABLE, 0)),
        "held": int(rows.get(WalletAccount.AccountType.HELD, 0)),
        "currency": currency,
    }


def get_platform_wallet_summary(*, currency="IRT", using="control"):
    from django.db.models import Sum

    totals = {
        row["account_type"]: int(row["total"] or 0)
        for row in WalletAccount.objects.using(using)
        .filter(
            currency=currency,
            account_type__in=[WalletAccount.AccountType.AVAILABLE, WalletAccount.AccountType.HELD],
        )
        .values("account_type")
        .annotate(total=Sum("balance"))
    }
    return {
        "total_available": totals.get(WalletAccount.AccountType.AVAILABLE, 0),
        "total_held": totals.get(WalletAccount.AccountType.HELD, 0),
        "currency": currency,
    }


def post_wallet_adjustment(actor, reseller_id, *, direction, amount, reason, reference, currency="IRT"):
    require_admin(actor)
    clean_reason = reason.strip()
    clean_ref = reference.strip()
    if direction not in {"credit", "debit"}:
        raise ValidationError({"direction": "نوع عملیات نامعتبر است."})
    if amount <= 0:
        raise ValidationError({"amount": "مبلغ باید بزرگ‌تر از صفر باشد."})
    if not clean_reason or not clean_ref:
        raise ValidationError("دلیل و شناسهٔ مرجع الزامی هستند.")

    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=reseller_id)
        ensure_wallet_accounts(tenant, currency=currency, using="control")
        locked = {
            acc.account_type: acc
            for acc in WalletAccount.objects.using("control")
            .select_for_update()
            .filter(
                reseller=tenant,
                currency=currency,
                account_type__in=[
                    WalletAccount.AccountType.AVAILABLE,
                    WalletAccount.AccountType.FUNDING_CONTROL,
                ],
            )
            .order_by("id")
        }
        available = locked[WalletAccount.AccountType.AVAILABLE]
        funding = locked[WalletAccount.AccountType.FUNDING_CONTROL]

        if WalletJournal.objects.using("control").filter(reseller=tenant, reference=clean_ref).exists():
            raise Conflict("این شناسهٔ مرجع قبلاً ثبت شده است.")
        if direction == "debit" and available.balance < amount:
            raise Conflict("موجودی قابل استفاده کافی نیست.")

        is_credit = direction == "credit"
        journal = WalletJournal.objects.using("control").create(
            reseller=tenant,
            actor=actor,
            event_type=(
                WalletJournal.EventType.ADMIN_CREDIT if is_credit else WalletJournal.EventType.MANUAL_DEBIT
            ),
            currency=currency,
            reference=clean_ref,
            reason=clean_reason,
        )
        WalletEntry.objects.using("control").bulk_create(
            [
                WalletEntry(
                    journal=journal,
                    reseller=tenant,
                    account=funding if is_credit else available,
                    direction=WalletEntry.Direction.DEBIT,
                    amount=amount,
                ),
                WalletEntry(
                    journal=journal,
                    reseller=tenant,
                    account=available if is_credit else funding,
                    direction=WalletEntry.Direction.CREDIT,
                    amount=amount,
                ),
            ]
        )
        delta = amount if is_credit else -amount
        available.balance += delta
        funding.balance -= delta
        available.save(using="control", update_fields=["balance", "updated_at"])
        funding.save(using="control", update_fields=["balance", "updated_at"])
        audit(
            actor,
            tenant,
            "wallet.credited" if is_credit else "wallet.debited",
            fields=["balance", "reference"],
            using="control",
        )
        return journal, {
            "available": available.balance,
            "held": WalletAccount.objects.using("control")
            .get(reseller=tenant, account_type=WalletAccount.AccountType.HELD, currency=currency)
            .balance,
            "currency": currency,
        }


def link_connectix_customer(
    actor,
    *,
    connectix_client_id,
    connectix_username="",
    reseller_id=None,
    customer_id=None,
    name="",
):
    require_admin(actor)
    if not customer_id and not reseller_id:
        raise ValidationError("شناسهٔ نماینده یا مشتری محلی لازم است.")

    try:
        with transaction.atomic(using="control"):
            existing = (
                Customer.objects.using("control").filter(connectix_client_id=connectix_client_id).first()
            )
            if existing and (not customer_id or str(existing.id) != str(customer_id)):
                raise Conflict("این اکانت سرویس قبلاً به مشتری دیگری متصل شده است.")

            if customer_id:
                customer = Customer.objects.using("control").select_for_update().get(pk=customer_id)
                if reseller_id and str(customer.reseller_id) != str(reseller_id):
                    raise ValidationError({"reseller_id": "مشتری متعلق به نمایندهٔ انتخاب‌شده نیست."})
                tenant = Reseller.objects.using("control").get(pk=customer.reseller_id)
                customer.connectix_client_id = connectix_client_id
                customer.connectix_username = (connectix_username or customer.connectix_username)[:150]
                customer.version += 1
                customer.save(
                    using="control",
                    update_fields=["connectix_client_id", "connectix_username", "version", "updated_at"],
                )
            else:
                tenant = Reseller.objects.using("control").select_for_update().get(pk=reseller_id)
                if (
                    Customer.objects.using("control")
                    .filter(reseller=tenant)
                    .exclude(status="archived")
                    .count()
                    >= tenant.max_customers
                ):
                    raise Conflict("سقف مشتریان مجاز نماینده تکمیل شده است.")
                label = (name or connectix_username or "مشتری سرویس").strip()[:120]
                customer = Customer.objects.using("control").create(
                    reseller=tenant,
                    name=label,
                    connectix_client_id=connectix_client_id,
                    connectix_username=connectix_username[:150],
                )
            audit(
                actor,
                tenant,
                "customer.connectix_linked",
                customer=customer,
                fields=["connectix_client_id", "connectix_username"],
                using="control",
            )
            return customer
    except IntegrityError as exc:
        raise Conflict("این اکانت سرویس قبلاً به مشتری دیگری متصل شده است.") from exc


def unlink_connectix_customer(actor, customer_id, expected_version):
    from .models import CustomerSubDevice

    require_admin(actor)
    with transaction.atomic(using="control"):
        customer = Customer.objects.using("control").select_for_update().get(pk=customer_id)
        if expected_version != customer.version:
            raise Conflict()
        tenant = Reseller.objects.using("control").get(pk=customer.reseller_id)
        customer.connectix_client_id = None
        customer.connectix_username = ""
        customer.upstream_subscription_url = ""
        customer.subscription_token = None
        customer.sub_guard_locked = False
        customer.version += 1
        customer.save(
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
            reseller_id=customer.reseller_id, customer_id=customer.id
        ).delete()
        audit(
            actor,
            tenant,
            "customer.connectix_unlinked",
            customer=customer,
            fields=["connectix_client_id", "subscription_token"],
            using="control",
        )
        return customer


def _post_hold_settlement_journal(
    actor,
    tenant,
    *,
    amount,
    capture: bool,
    reference: str,
    reason: str,
    currency="IRT",
):
    """Consume held balance to service_clearing (capture=True) or release back to available."""
    ensure_wallet_accounts(tenant, currency=currency, using="control")
    target_type = (
        WalletAccount.AccountType.SERVICE_CLEARING if capture else WalletAccount.AccountType.AVAILABLE
    )
    locked = {
        acc.account_type: acc
        for acc in WalletAccount.objects.using("control")
        .select_for_update()
        .filter(
            reseller=tenant,
            currency=currency,
            account_type__in=[WalletAccount.AccountType.HELD, target_type],
        )
        .order_by("id")
    }
    held = locked[WalletAccount.AccountType.HELD]
    target = locked[target_type]
    if held.balance < amount:
        raise Conflict("موجودی رزروشده برای تسویه کافی نیست.")
    journal = WalletJournal.objects.using("control").create(
        reseller=tenant,
        actor=actor,
        event_type=(
            WalletJournal.EventType.PURCHASE_CAPTURE if capture else WalletJournal.EventType.PURCHASE_RELEASE
        ),
        currency=currency,
        reference=reference[:120],
        reason=reason[:255],
    )
    WalletEntry.objects.using("control").bulk_create(
        [
            WalletEntry(
                journal=journal,
                reseller=tenant,
                account=held,
                direction=WalletEntry.Direction.DEBIT,
                amount=amount,
            ),
            WalletEntry(
                journal=journal,
                reseller=tenant,
                account=target,
                direction=WalletEntry.Direction.CREDIT,
                amount=amount,
            ),
        ]
    )
    held.balance -= amount
    target.balance += amount
    held.save(using="control", update_fields=["balance", "updated_at"])
    target.save(using="control", update_fields=["balance", "updated_at"])
    return journal


def provision_connectix_subscription(
    user,
    *,
    operation,
    plan_id,
    idempotency_key,
    customer_id=None,
    customer_name="",
    vpn_password="",
    phone="",
    email="",
    telegram_id="",
    enable_plan_after_first_login=None,
    is_child_protection_enabled=None,
    extra_users_count=0,
    max_sub_devices=None,
    sub_guard_config=None,
    replace_existing=False,
):
    from . import sub_filter, sub_guard, sub_proxy

    required_perm = (
        "subscriptions.create"
        if operation == PurchaseOrder.Operation.CREATE_CLIENT
        else "subscriptions.renew"
    )
    if not user.is_authenticated or not getattr(user, "is_active", True) or not user.reseller_id:
        raise PermissionDenied()
    with tenant_context(user.reseller_id):
        require_permission(user, required_perm)
        if replace_existing:
            require_permission(user, "subscriptions.manage")

    custom_guard_cfg = sub_guard.normalize_customer_guard_config(sub_guard_config)
    requested_max_devices = max(1, min(20, int(max_sub_devices))) if max_sub_devices is not None else None
    if custom_guard_cfg or requested_max_devices is not None:
        global_filter = sub_proxy._lookup_global_subscription_filter()
        if sub_filter.is_policy_configured(global_filter) and global_filter.get("lock_resellers"):
            if custom_guard_cfg:
                raise ValidationError(
                    {"sub_guard_config": "سیاست ضد اشتراک‌گذاری توسط مدیر سامانه قفل شده است."}
                )
            global_max = int(global_filter.get("guard_default_max_devices") or 1)
            if requested_max_devices is not None and requested_max_devices > global_max:
                raise ValidationError(
                    {
                        "max_sub_devices": (
                            f"سیاست ضد اشتراک‌گذاری توسط مدیر قفل شده است؛ سقف مجاز حداکثر {global_max} دستگاه است."
                        )
                    }
                )

    extra_users = int(extra_users_count or 0)
    clean_key = idempotency_key.strip()
    legacy_fingerprint = hashlib.sha256(
        f"{operation}|{customer_id or ''}|{plan_id}|{customer_name.strip()}".encode("utf-8")
    ).hexdigest()
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "operation": operation,
                "customer_id": str(customer_id or ""),
                "plan_id": str(plan_id),
                "customer_name": customer_name.strip(),
                "vpn_password": vpn_password,
                "phone": phone,
                "email": email,
                "telegram_id": telegram_id,
                "enable_plan_after_first_login": enable_plan_after_first_login,
                "is_child_protection_enabled": is_child_protection_enabled,
                "extra_users_count": extra_users,
                "max_sub_devices": requested_max_devices,
                "sub_guard_config": custom_guard_cfg,
                "replace_existing": bool(replace_existing),
            },
            sort_keys=True,
            ensure_ascii=False,
            separators=(",", ":"),
        ).encode("utf-8")
    ).hexdigest()

    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=user.reseller_id)
        existing = (
            PurchaseOrder.objects.using("control")
            .select_for_update()
            .filter(reseller=tenant, idempotency_key=clean_key)
            .first()
        )
        if existing:
            if existing.request_fingerprint not in {fingerprint, legacy_fingerprint}:
                raise Conflict("این کلید یکتا قبلاً با مشخصات متفاوتی استفاده شده است.")
            return existing, None, True

    if not cx.is_configured():
        raise ValidationError({"service": "اتصال سرور مرکزی در تنظیمات سامانه پیکربندی نشده است."})
    plans = cx.get_enabled_plans()
    if plans is None:
        raise ValidationError({"service": "دریافت فهرست طرح‌های فعال از سرور مرکزی ممکن نشد."})
    selected_plan = next((p for p in plans if str(p.get("id")) == str(plan_id)), None)
    if selected_plan is None:
        raise ValidationError({"plan_id": "طرح انتخاب‌شده در فهرست طرح‌های فعال وجود ندارد."})

    rule = PlanRule.objects.using("control").filter(plan_id=plan_id).first()
    if rule and not rule.enabled:
        raise ValidationError({"plan_id": "این طرح توسط مدیر سامانه غیرفعال شده است."})

    policy = (
        ResellerPlanPolicy.objects.using("control")
        .filter(reseller_id=user.reseller_id, plan_id=plan_id)
        .first()
    )
    if rule and rule.restricted_to_assigned and (not policy or not policy.enabled):
        raise ValidationError({"plan_id": "این طرح برای نمایندگی شما مجاز نشده است."})
    if policy and not policy.enabled:
        raise ValidationError({"plan_id": "این طرح توسط مدیر سامانه برای نمایندگی شما غیرفعال شده است."})

    upstream_base = max(0, cx._as_int(selected_plan.get("sell_price")))
    wholesale_toman = (
        int(policy.reseller_price_toman)
        if policy
        else (
            int(rule.default_wholesale_price_toman)
            if (rule and rule.default_wholesale_price_toman is not None)
            else upstream_base
        )
    )
    retail_toman = int(policy.retail_price_toman) if policy else wholesale_toman
    extra_wholesale_unit = int(rule.extra_user_wholesale_price_toman or 0) if rule else 0
    extra_retail_unit = (
        int(policy.extra_user_retail_price_toman)
        if (policy and policy.extra_user_retail_price_toman > 0)
        else extra_wholesale_unit
    )
    wholesale_surcharge = extra_users * extra_wholesale_unit
    retail_surcharge = extra_users * extra_retail_unit
    if extra_users > 0:
        wholesale_toman += wholesale_surcharge
        retail_toman += retail_surcharge
    profit_toman = retail_toman - wholesale_toman
    amount_toman = wholesale_toman
    plan_title = (
        (
            policy.custom_title
            or (rule.custom_title if rule and rule.custom_title else str(selected_plan.get("title") or ""))
        )
        if policy
        else (rule.custom_title if rule and rule.custom_title else str(selected_plan.get("title") or ""))
    )[:160]

    upstream_balance = cx.get_balance()
    if upstream_balance is not None and upstream_balance.get("is_blocked_by_unpaid_invoice"):
        raise Conflict("حساب اصلی سرور مرکزی به‌علت فاکتور پرداخت‌نشده موقتاً مسدود است.")
    base_plan_devices = max(1, min(20, cx._as_int(selected_plan.get("count_of_devices"), 1)))

    # Step 1: Reserve funds + create RESERVED order (commit before HTTP dispatch)
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=user.reseller_id)
        if tenant.status != Reseller.Status.ACTIVE or required_perm not in tenant.permissions:
            raise PermissionDenied()
        if (
            operation == PurchaseOrder.Operation.CREATE_CLIENT
            and not customer_id
            and "customers.create" not in tenant.permissions
        ):
            raise PermissionDenied()
        # Re-read pricing & enablement rules inside the atomic transaction to prevent TOCTOU races
        rule = PlanRule.objects.using("control").filter(plan_id=plan_id).first()
        if rule and not rule.enabled:
            raise ValidationError({"plan_id": "این طرح توسط مدیر سامانه غیرفعال شده است."})
        policy = (
            ResellerPlanPolicy.objects.using("control").filter(reseller_id=tenant.id, plan_id=plan_id).first()
        )
        if rule and rule.restricted_to_assigned and (not policy or not policy.enabled):
            raise ValidationError({"plan_id": "این طرح برای نمایندگی شما مجاز نشده است."})
        if policy and not policy.enabled:
            raise ValidationError({"plan_id": "این طرح توسط مدیر سامانه برای نمایندگی شما غیرفعال شده است."})
        wholesale_toman = (
            int(policy.reseller_price_toman)
            if policy
            else (
                int(rule.default_wholesale_price_toman)
                if (rule and rule.default_wholesale_price_toman is not None)
                else upstream_base
            )
        )
        retail_toman = int(policy.retail_price_toman) if policy else wholesale_toman
        extra_wholesale_unit = int(rule.extra_user_wholesale_price_toman or 0) if rule else 0
        extra_retail_unit = (
            int(policy.extra_user_retail_price_toman)
            if (policy and policy.extra_user_retail_price_toman > 0)
            else extra_wholesale_unit
        )
        wholesale_surcharge = extra_users * extra_wholesale_unit
        retail_surcharge = extra_users * extra_retail_unit
        if extra_users > 0:
            wholesale_toman += wholesale_surcharge
            retail_toman += retail_surcharge
        profit_toman = retail_toman - wholesale_toman
        amount_toman = wholesale_toman
        plan_title = (
            (
                policy.custom_title
                or (
                    rule.custom_title if rule and rule.custom_title else str(selected_plan.get("title") or "")
                )
            )
            if policy
            else (rule.custom_title if rule and rule.custom_title else str(selected_plan.get("title") or ""))
        )[:160]
        existing = (
            PurchaseOrder.objects.using("control")
            .select_for_update()
            .filter(reseller=tenant, idempotency_key=clean_key)
            .first()
        )
        if existing:
            if existing.request_fingerprint not in {fingerprint, legacy_fingerprint}:
                raise Conflict("این کلید یکتا قبلاً با مشخصات متفاوتی استفاده شده است.")
            return existing, None, True

        customer = None
        if customer_id:
            customer = (
                Customer.objects.using("control").select_for_update().get(pk=customer_id, reseller=tenant)
            )
            if customer.status == Customer.Status.ARCHIVED:
                raise Conflict("مشتری بایگانی شده است.")
            if (
                operation == PurchaseOrder.Operation.CREATE_CLIENT
                and customer.connectix_client_id
                and not replace_existing
            ):
                raise Conflict("این مشتری قبلاً به یک اکانت سرویس متصل است.")
            if (
                operation == PurchaseOrder.Operation.CREATE_CLIENT
                and PurchaseOrder.objects.using("control")
                .filter(
                    customer=customer,
                    operation=PurchaseOrder.Operation.CREATE_CLIENT,
                    status__in=[
                        PurchaseOrder.Status.RESERVED,
                        PurchaseOrder.Status.DISPATCHING,
                        PurchaseOrder.Status.UNKNOWN,
                    ],
                )
                .exists()
            ):
                raise Conflict("ساخت اکانت این مشتری در جریان یا نیازمند بررسی است.")
            if operation == PurchaseOrder.Operation.ADD_PLAN and not customer.connectix_client_id:
                raise ValidationError({"customer_id": "این مشتری هنوز اکانت سرویس متصل ندارد."})
        else:
            if operation == PurchaseOrder.Operation.ADD_PLAN:
                raise ValidationError({"customer_id": "انتخاب مشتری برای افزودن پلن الزامی است."})
            customer_count = (
                Customer.objects.using("control").filter(reseller=tenant).exclude(status="archived").count()
            )
            pending_customers = (
                PurchaseOrder.objects.using("control")
                .filter(
                    reseller=tenant,
                    customer__isnull=True,
                    operation=PurchaseOrder.Operation.CREATE_CLIENT,
                    status__in=[
                        PurchaseOrder.Status.RESERVED,
                        PurchaseOrder.Status.DISPATCHING,
                        PurchaseOrder.Status.UNKNOWN,
                    ],
                )
                .count()
            )
            if customer_count + pending_customers >= tenant.max_customers:
                raise Conflict("سقف مشتریان مجاز تکمیل شده است.")

        reserve_journal = None
        if amount_toman > 0:
            ensure_wallet_accounts(tenant, using="control")
            locked = {
                acc.account_type: acc
                for acc in WalletAccount.objects.using("control")
                .select_for_update()
                .filter(
                    reseller=tenant,
                    currency="IRT",
                    account_type__in=[WalletAccount.AccountType.AVAILABLE, WalletAccount.AccountType.HELD],
                )
                .order_by("id")
            }
            available = locked[WalletAccount.AccountType.AVAILABLE]
            held = locked[WalletAccount.AccountType.HELD]
            if available.balance < amount_toman:
                raise Conflict("موجودی قابل استفادهٔ کیف پول کافی نیست.")
            reserve_ref = (
                f"reserve:{clean_key}"
                if len(clean_key) <= 100
                else f"reserve:sha256:{hashlib.sha256(clean_key.encode('utf-8')).hexdigest()[:40]}"
            )
            reserve_journal = WalletJournal.objects.using("control").create(
                reseller=tenant,
                actor=user,
                event_type=WalletJournal.EventType.PURCHASE_RESERVE,
                currency="IRT",
                reference=reserve_ref,
                reason=f"رزرو برای {plan_title}"[:255],
            )
            WalletEntry.objects.using("control").bulk_create(
                [
                    WalletEntry(
                        journal=reserve_journal,
                        reseller=tenant,
                        account=available,
                        direction=WalletEntry.Direction.DEBIT,
                        amount=amount_toman,
                    ),
                    WalletEntry(
                        journal=reserve_journal,
                        reseller=tenant,
                        account=held,
                        direction=WalletEntry.Direction.CREDIT,
                        amount=amount_toman,
                    ),
                ]
            )
            available.balance -= amount_toman
            held.balance += amount_toman
            available.save(using="control", update_fields=["balance", "updated_at"])
            held.save(using="control", update_fields=["balance", "updated_at"])

        order = PurchaseOrder.objects.using("control").create(
            reseller=tenant,
            actor=user,
            customer=customer,
            operation=operation,
            status=PurchaseOrder.Status.RESERVED,
            plan_id=plan_id,
            plan_title=plan_title,
            amount_toman=amount_toman,
            wholesale_price_toman=wholesale_toman,
            retail_price_toman=retail_toman,
            profit_toman=profit_toman,
            extra_users_count=extra_users,
            extra_user_surcharge_toman=retail_surcharge,
            idempotency_key=clean_key,
            request_fingerprint=fingerprint,
            connectix_client_id=customer.connectix_client_id if customer else None,
            reserve_journal=reserve_journal,
        )

    # Step 2: Atomic single-dispatch claim
    claimed = (
        PurchaseOrder.objects.using("control")
        .filter(pk=order.id, status=PurchaseOrder.Status.RESERVED)
        .update(status=PurchaseOrder.Status.DISPATCHING, dispatched_at=timezone.now())
    )
    if claimed != 1:
        return PurchaseOrder.objects.using("control").get(pk=order.id), None, True

    # Step 3: Upstream HTTP call outside any database lock (no retry!)
    if operation == PurchaseOrder.Operation.CREATE_CLIENT:
        result = cx.create_client(
            password=vpn_password,
            plan_id=str(plan_id),
            name=customer_name or (customer.name if customer else ""),
            phone=phone or (customer.phone if customer else ""),
            email=email or (customer.email if customer else ""),
            telegram_id=telegram_id,
            enable_plan_after_first_login=enable_plan_after_first_login,
            is_child_protection_enabled=is_child_protection_enabled,
        )
    else:
        result = cx.add_plan_to_client(
            client_id=str(order.connectix_client_id),
            plan_id=str(plan_id),
        )

    # Step 4: Settle locally in short transaction (lock Reseller -> PurchaseOrder -> WalletAccount)
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=order.reseller_id)
        order = PurchaseOrder.objects.using("control").select_for_update().get(pk=order.id)
        if order.status != PurchaseOrder.Status.DISPATCHING:
            return order, None, False
        outcome = result["outcome"]
        order.upstream_status_code = result["status_code"]

        if outcome == "succeeded":
            target_max_devices = (
                requested_max_devices
                if requested_max_devices is not None
                else (
                    min(20, base_plan_devices + int(order.extra_users_count))
                    if int(order.extra_users_count or 0) > 0
                    else None
                )
            )
            if operation == PurchaseOrder.Operation.CREATE_CLIENT:
                upstream_client_id = result["data"]["client_id"]
                if (
                    Customer.objects.using("control")
                    .filter(connectix_client_id=upstream_client_id)
                    .exclude(pk=order.customer_id)
                    .exists()
                ):
                    order.status = PurchaseOrder.Status.UNKNOWN
                    order.error_message = "شناسهٔ اکانت برگشتی از سرور مرکزی تکراری است؛ نیازمند بررسی دستی."
                    order.save(using="control")
                    return order, None, False
            settle_journal = None
            if order.amount_toman > 0:
                settle_journal = _post_hold_settlement_journal(
                    user,
                    tenant,
                    amount=order.amount_toman,
                    capture=True,
                    reference=f"capture:{order.id}",
                    reason=f"تسویه خرید {order.plan_title}",
                )
            if operation == PurchaseOrder.Operation.CREATE_CLIENT:
                upstream_client_id = result["data"]["client_id"]
                order.connectix_client_id = upstream_client_id
                if order.customer_id:
                    cust = Customer.objects.using("control").select_for_update().get(pk=order.customer_id)
                    was_linked = bool(cust.connectix_client_id)
                    cust.connectix_client_id = upstream_client_id
                    update_fields = ["connectix_client_id", "version", "updated_at"]
                    if replace_existing and was_linked:
                        cust.connectix_username = ""
                        cust.upstream_subscription_url = ""
                        cust.subscription_token = secrets.token_urlsafe(24)
                        cust.sub_guard_locked = False
                        update_fields.extend(
                            [
                                "connectix_username",
                                "upstream_subscription_url",
                                "subscription_token",
                                "sub_guard_locked",
                            ]
                        )
                        CustomerSubDevice.objects.using("control").filter(
                            reseller_id=cust.reseller_id, customer_id=cust.id
                        ).delete()
                    if target_max_devices is not None:
                        cust.max_sub_devices = target_max_devices
                        update_fields.append("max_sub_devices")
                    if custom_guard_cfg:
                        cust.sub_guard_config = custom_guard_cfg
                        update_fields.append("sub_guard_config")
                    cust.version += 1
                    cust.save(using="control", update_fields=update_fields)
                else:
                    cust = Customer.objects.using("control").create(
                        reseller=tenant,
                        name=(customer_name or "مشتری جدید").strip()[:120],
                        phone=phone.strip()[:32],
                        email=email.strip(),
                        telegram_id=telegram_id.strip()[:64],
                        connectix_client_id=upstream_client_id,
                        max_sub_devices=target_max_devices,
                        sub_guard_config=custom_guard_cfg,
                    )
                    order.customer = cust
            elif order.customer_id and (target_max_devices is not None or custom_guard_cfg):
                cust = Customer.objects.using("control").select_for_update().get(pk=order.customer_id)
                update_fields = ["updated_at"]
                if target_max_devices is not None:
                    cust.max_sub_devices = target_max_devices
                    update_fields.append("max_sub_devices")
                if custom_guard_cfg:
                    cust.sub_guard_config = custom_guard_cfg
                    update_fields.append("sub_guard_config")
                cust.save(using="control", update_fields=update_fields)
            order.settlement_journal = settle_journal
            order.status = PurchaseOrder.Status.SUCCEEDED
            order.resolved_at = timezone.now()
            order.save(using="control")
            audit(
                user,
                tenant,
                "subscription.purchased",
                customer=order.customer,
                fields=["operation", "plan_id", "amount_toman"],
                using="control",
            )
            return order, result.get("data"), False

        if outcome == "rejected":
            settle_journal = None
            if order.amount_toman > 0:
                settle_journal = _post_hold_settlement_journal(
                    user,
                    tenant,
                    amount=order.amount_toman,
                    capture=False,
                    reference=f"release:{order.id}",
                    reason=f"آزادسازی رزرو به‌علت رد درخواست: {order.plan_title}",
                )
            order.settlement_journal = settle_journal
            order.status = PurchaseOrder.Status.FAILED
            order.error_message = (result.get("message") or "درخواست توسط سرور مرکزی رد شد.")[:255]
            order.resolved_at = timezone.now()
            order.save(using="control")
            audit(
                user,
                tenant,
                "subscription.purchase_failed",
                customer=order.customer,
                fields=["operation", "plan_id"],
                using="control",
            )
            return order, None, False

        # Ambiguous: KEEP funds held and mark UNKNOWN for admin verification
        order.status = PurchaseOrder.Status.UNKNOWN
        order.error_message = (
            result.get("message") or "پاسخ قطعی دریافت نشد؛ سفارش نیازمند بررسی دستی است."
        )[:255]
        order.save(using="control")
        audit(
            user,
            tenant,
            "subscription.purchase_unknown",
            customer=order.customer,
            fields=["operation", "plan_id"],
            using="control",
        )
        return order, None, False


def provision_admin_direct_subscription(
    actor,
    *,
    operation,
    plan_id,
    idempotency_key,
    customer_id=None,
    customer_name="",
    vpn_password="",
    phone="",
    email="",
    telegram_id="",
    enable_plan_after_first_login=None,
    is_child_protection_enabled=None,
    extra_users_count=0,
    max_sub_devices=None,
    sub_guard_config=None,
    replace_existing=False,
):
    """Provision or renew a Connectix subscription directly as Admin (no reseller wallet deduction)."""
    from . import sub_guard

    require_admin(actor)
    custom_guard_cfg = sub_guard.normalize_customer_guard_config(sub_guard_config, allow_admin_override=False)
    if custom_guard_cfg:
        custom_guard_cfg["admin_override"] = True
    requested_max_devices = max(1, min(20, int(max_sub_devices))) if max_sub_devices is not None else None
    extra_users = int(extra_users_count or 0)
    clean_key = idempotency_key.strip()
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "admin_direct": True,
                "operation": operation,
                "customer_id": str(customer_id or ""),
                "plan_id": str(plan_id),
                "customer_name": customer_name.strip(),
                "vpn_password": vpn_password,
                "phone": phone,
                "email": email,
                "telegram_id": telegram_id,
                "enable_plan_after_first_login": enable_plan_after_first_login,
                "is_child_protection_enabled": is_child_protection_enabled,
                "extra_users_count": extra_users,
                "max_sub_devices": requested_max_devices,
                "sub_guard_config": custom_guard_cfg,
                "replace_existing": bool(replace_existing),
            },
            sort_keys=True,
            ensure_ascii=False,
            separators=(",", ":"),
        ).encode("utf-8")
    ).hexdigest()

    if customer_id:
        customer_ref = Customer.objects.using("control").select_related("reseller").get(pk=customer_id)
        target_reseller_id = customer_ref.reseller_id
    else:
        direct_tenant = get_or_create_admin_direct_reseller(actor)
        target_reseller_id = direct_tenant.id

    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=target_reseller_id)
        existing = (
            PurchaseOrder.objects.using("control")
            .select_for_update()
            .filter(reseller=tenant, idempotency_key=clean_key)
            .first()
        )
        if existing:
            if existing.request_fingerprint != fingerprint:
                raise Conflict("این کلید یکتا قبلاً با مشخصات متفاوتی استفاده شده است.")
            return existing, None, True

    if not cx.is_configured():
        raise ValidationError({"service": "اتصال سرور مرکزی در تنظیمات سامانه پیکربندی نشده است."})
    plans = cx.get_enabled_plans()
    if plans is None:
        raise ValidationError({"service": "دریافت فهرست طرح‌های فعال از سرور مرکزی ممکن نشد."})
    selected_plan = next((p for p in plans if str(p.get("id")) == str(plan_id)), None)
    if selected_plan is None:
        raise ValidationError({"plan_id": "طرح انتخاب‌شده در فهرست طرح‌های فعال وجود ندارد."})

    rule = PlanRule.objects.using("control").filter(plan_id=plan_id).first()
    meta_map = _upstream_plan_metadata_map()
    meta = meta_map.get(str(plan_id)) or {}
    upstream_sell_price = max(0, cx._as_int(selected_plan.get("sell_price")))
    upstream_price = max(0, cx._as_int(meta.get("price"))) or upstream_sell_price
    extra_unit = int(rule.extra_user_wholesale_price_toman or 0) if rule else 0
    extra_surcharge = extra_users * extra_unit
    base_plan_devices = max(1, cx._as_int(selected_plan.get("count_of_devices")) or 1)
    retail_toman = upstream_sell_price + extra_surcharge
    profit_toman = retail_toman - upstream_price
    plan_title = str(selected_plan.get("seller_persian_title") or selected_plan.get("title") or "")[:160]

    upstream_balance = cx.get_balance()
    if upstream_balance is not None and upstream_balance.get("is_blocked_by_unpaid_invoice"):
        raise Conflict("حساب اصلی سرور مرکزی به‌علت فاکتور پرداخت‌نشده موقتاً مسدود است.")
    base_plan_devices = max(1, min(20, cx._as_int(selected_plan.get("count_of_devices"), 1)))

    # Step 1: Create RESERVED order with amount_toman=0 (no reseller wallet deduction)
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=target_reseller_id)
        existing = (
            PurchaseOrder.objects.using("control")
            .select_for_update()
            .filter(reseller=tenant, idempotency_key=clean_key)
            .first()
        )
        if existing:
            if existing.request_fingerprint != fingerprint:
                raise Conflict("این کلید یکتا قبلاً با مشخصات متفاوتی استفاده شده است.")
            return existing, None, True

        customer = None
        if customer_id:
            customer = Customer.objects.using("control").select_for_update().get(pk=customer_id)
            if customer.status == Customer.Status.ARCHIVED:
                raise Conflict("مشتری بایگانی شده است.")
            if (
                operation == PurchaseOrder.Operation.CREATE_CLIENT
                and customer.connectix_client_id
                and not replace_existing
            ):
                raise Conflict("این مشتری قبلاً به یک اکانت سرویس متصل است.")
            if operation == PurchaseOrder.Operation.CREATE_CLIENT and (
                PurchaseOrder.objects.using("control")
                .filter(
                    customer=customer,
                    operation=PurchaseOrder.Operation.CREATE_CLIENT,
                    status__in=[
                        PurchaseOrder.Status.RESERVED,
                        PurchaseOrder.Status.DISPATCHING,
                        PurchaseOrder.Status.UNKNOWN,
                    ],
                )
                .exists()
            ):
                raise Conflict("یک سفارش ساخت اشتراک در حال انجام برای این مشتری وجود دارد.")
            if operation == PurchaseOrder.Operation.ADD_PLAN and not customer.connectix_client_id:
                raise ValidationError({"customer_id": "این مشتری هنوز اکانت سرویس متصل ندارد."})
        elif operation == PurchaseOrder.Operation.ADD_PLAN:
            raise ValidationError({"customer_id": "انتخاب مشتری برای افزودن پلن الزامی است."})

        order = PurchaseOrder.objects.using("control").create(
            reseller=tenant,
            actor=actor,
            customer=customer,
            operation=operation,
            status=PurchaseOrder.Status.RESERVED,
            plan_id=plan_id,
            plan_title=plan_title,
            amount_toman=0,
            wholesale_price_toman=upstream_price,
            retail_price_toman=retail_toman,
            profit_toman=profit_toman,
            extra_users_count=extra_users,
            extra_user_surcharge_toman=extra_surcharge,
            idempotency_key=clean_key,
            request_fingerprint=fingerprint,
            connectix_client_id=customer.connectix_client_id if customer else None,
            reserve_journal=None,
        )

    # Step 2: Atomic single-dispatch claim
    claimed = (
        PurchaseOrder.objects.using("control")
        .filter(pk=order.id, status=PurchaseOrder.Status.RESERVED)
        .update(status=PurchaseOrder.Status.DISPATCHING, dispatched_at=timezone.now())
    )
    if claimed != 1:
        return PurchaseOrder.objects.using("control").get(pk=order.id), None, True

    # Step 3: Upstream HTTP call outside any database lock
    if operation == PurchaseOrder.Operation.CREATE_CLIENT:
        result = cx.create_client(
            password=vpn_password,
            plan_id=str(plan_id),
            name=customer_name or (customer.name if customer else ""),
            phone=phone or (customer.phone if customer else ""),
            email=email or (customer.email if customer else ""),
            telegram_id=telegram_id,
            enable_plan_after_first_login=enable_plan_after_first_login,
            is_child_protection_enabled=is_child_protection_enabled,
        )
    else:
        result = cx.add_plan_to_client(
            client_id=str(order.connectix_client_id),
            plan_id=str(plan_id),
        )

    # Step 4: Settle locally
    with transaction.atomic(using="control"):
        order = PurchaseOrder.objects.using("control").select_for_update().get(pk=order.id)
        if order.status != PurchaseOrder.Status.DISPATCHING:
            return order, None, False
        tenant = Reseller.objects.using("control").get(pk=order.reseller_id)
        outcome = result["outcome"]
        order.upstream_status_code = result["status_code"]

        if outcome == "succeeded":
            target_max_devices = (
                requested_max_devices
                if requested_max_devices is not None
                else (
                    min(20, base_plan_devices + int(order.extra_users_count))
                    if int(order.extra_users_count or 0) > 0
                    else None
                )
            )
            if operation == PurchaseOrder.Operation.CREATE_CLIENT:
                upstream_client_id = result["data"]["client_id"]
                if (
                    Customer.objects.using("control")
                    .filter(connectix_client_id=upstream_client_id)
                    .exclude(pk=order.customer_id)
                    .exists()
                ):
                    order.status = PurchaseOrder.Status.UNKNOWN
                    order.error_message = "شناسهٔ اکانت برگشتی از سرور مرکزی تکراری است؛ نیازمند بررسی دستی."
                    order.save(using="control")
                    return order, None, False
                order.connectix_client_id = upstream_client_id
                if order.customer_id:
                    cust = Customer.objects.using("control").select_for_update().get(pk=order.customer_id)
                    was_linked = bool(cust.connectix_client_id)
                    cust.connectix_client_id = upstream_client_id
                    update_fields = ["connectix_client_id", "version", "updated_at"]
                    if replace_existing and was_linked:
                        cust.connectix_username = ""
                        cust.upstream_subscription_url = ""
                        cust.subscription_token = secrets.token_urlsafe(24)
                        cust.sub_guard_locked = False
                        update_fields.extend(
                            [
                                "connectix_username",
                                "upstream_subscription_url",
                                "subscription_token",
                                "sub_guard_locked",
                            ]
                        )
                        CustomerSubDevice.objects.using("control").filter(
                            reseller_id=cust.reseller_id, customer_id=cust.id
                        ).delete()
                    if target_max_devices is not None:
                        cust.max_sub_devices = target_max_devices
                        update_fields.append("max_sub_devices")
                    if custom_guard_cfg:
                        cust.sub_guard_config = custom_guard_cfg
                        update_fields.append("sub_guard_config")
                    cust.version += 1
                    cust.save(using="control", update_fields=update_fields)
                else:
                    cust = Customer.objects.using("control").create(
                        reseller=tenant,
                        name=(customer_name or "مشتری مستقیم").strip()[:120],
                        phone=phone.strip()[:32],
                        email=email.strip(),
                        telegram_id=telegram_id.strip()[:64],
                        connectix_client_id=upstream_client_id,
                        max_sub_devices=target_max_devices,
                        sub_guard_config=custom_guard_cfg,
                    )
                    order.customer = cust
            elif order.customer_id and (target_max_devices is not None or custom_guard_cfg):
                cust = Customer.objects.using("control").select_for_update().get(pk=order.customer_id)
                update_fields = ["updated_at"]
                if target_max_devices is not None:
                    cust.max_sub_devices = target_max_devices
                    update_fields.append("max_sub_devices")
                if custom_guard_cfg:
                    cust.sub_guard_config = custom_guard_cfg
                    update_fields.append("sub_guard_config")
                cust.save(using="control", update_fields=update_fields)
            order.status = PurchaseOrder.Status.SUCCEEDED
            order.resolved_at = timezone.now()
            order.save(using="control")
            audit(
                actor,
                tenant,
                "subscription.admin_direct_purchased",
                customer=order.customer,
                fields=["operation", "plan_id"],
                using="control",
            )
            return order, result.get("data"), False

        if outcome == "rejected":
            order.status = PurchaseOrder.Status.FAILED
            order.error_message = (result.get("message") or "درخواست توسط سرور مرکزی رد شد.")[:255]
            order.resolved_at = timezone.now()
            order.save(using="control")
            audit(
                actor,
                tenant,
                "subscription.purchase_failed",
                customer=order.customer,
                fields=["operation", "plan_id"],
                using="control",
            )
            return order, None, False

        order.status = PurchaseOrder.Status.UNKNOWN
        order.error_message = (
            result.get("message") or "پاسخ قطعی دریافت نشد؛ سفارش نیازمند بررسی دستی است."
        )[:255]
        order.save(using="control")
        audit(
            actor,
            tenant,
            "subscription.purchase_unknown",
            customer=order.customer,
            fields=["operation", "plan_id"],
            using="control",
        )
        return order, None, False


def resolve_unknown_order(actor, order_id, *, outcome, connectix_client_id=None, reason=""):
    require_admin(actor)
    if outcome not in {"succeeded", "failed"}:
        raise ValidationError({"outcome": "نتیجه باید succeeded یا failed باشد."})

    # Pre-fetch order meta and check resolvability BEFORE checking reason or calling upstream
    probe = PurchaseOrder.objects.using("control").get(pk=order_id)
    now_probe = timezone.now()
    probe_stale_dispatch = (
        probe.status == PurchaseOrder.Status.DISPATCHING
        and probe.dispatched_at is not None
        and (now_probe - probe.dispatched_at) > timedelta(minutes=2)
    )
    probe_stale_reserved = probe.status == PurchaseOrder.Status.RESERVED and (
        now_probe - probe.created_at
    ) > timedelta(minutes=5)
    if probe.status != PurchaseOrder.Status.UNKNOWN and not probe_stale_dispatch and not probe_stale_reserved:
        raise Conflict("فقط سفارش‌های در وضعیت «نیازمند بررسی دستی» قابل تعیین تکلیف هستند.")
    if len(reason.strip()) < 4:
        raise ValidationError({"reason": "نتیجهٔ بررسی مستقل در سرور مرکزی را ثبت کنید."})

    is_success = outcome == "succeeded"
    if probe.operation != PurchaseOrder.Operation.CREATE_CLIENT and connectix_client_id:
        raise ValidationError({"connectix_client_id": "تغییر شناسهٔ اکانت در سفارش افزودن پلن مجاز نیست."})
    details = None
    if is_success and probe.operation == PurchaseOrder.Operation.CREATE_CLIENT:
        if not connectix_client_id:
            raise ValidationError(
                {"connectix_client_id": "شناسهٔ تأییدشدهٔ اکانت برای بازیابی مشتری الزامی است."}
            )
        details = cx.show_client(str(connectix_client_id))
        if not details or str(details.get("id")) != str(connectix_client_id):
            raise ValidationError(
                {"connectix_client_id": "وجود اکانت در سرور مرکزی تأیید نشد؛ سفارش نامشخص باقی ماند."}
            )

    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=probe.reseller_id)
        order = PurchaseOrder.objects.using("control").select_for_update().get(pk=order_id)
        now = timezone.now()
        is_stale_dispatch = (
            order.status == PurchaseOrder.Status.DISPATCHING
            and order.dispatched_at is not None
            and (now - order.dispatched_at) > timedelta(minutes=2)
        )
        is_stale_reserved = order.status == PurchaseOrder.Status.RESERVED and (
            now - order.created_at
        ) > timedelta(minutes=5)
        if order.status != PurchaseOrder.Status.UNKNOWN and not is_stale_dispatch and not is_stale_reserved:
            raise Conflict("فقط سفارش‌های در وضعیت «نیازمند بررسی دستی» قابل تعیین تکلیف هستند.")
        if is_success and order.operation == PurchaseOrder.Operation.CREATE_CLIENT:
            if (
                Customer.objects.using("control")
                .filter(connectix_client_id=connectix_client_id)
                .exclude(pk=order.customer_id)
                .exists()
            ):
                raise Conflict("این اکانت قبلاً به مشتری دیگری متصل شده است.")
            if not order.customer_id and details is not None:
                order.customer = Customer.objects.using("control").create(
                    reseller=tenant,
                    name=(details.get("name") or details.get("username") or "مشتری بازیابی‌شده")[:120],
                    connectix_client_id=connectix_client_id,
                    connectix_username=str(details.get("username") or "")[:150],
                )
        settle_journal = None
        if order.amount_toman > 0:
            settle_journal = _post_hold_settlement_journal(
                actor,
                tenant,
                amount=order.amount_toman,
                capture=is_success,
                reference=f"resolve:{order.id}",
                reason=(
                    reason.strip()
                    or ("تأیید دستی سفارش نامشخص" if is_success else "لغو و بازگشت رزرو سفارش نامشخص")
                ),
            )
        if is_success and order.operation == PurchaseOrder.Operation.CREATE_CLIENT and connectix_client_id:
            order.connectix_client_id = connectix_client_id
            if order.customer_id:
                cust = Customer.objects.using("control").select_for_update().get(pk=order.customer_id)
                cust.connectix_client_id = connectix_client_id
                cust.version += 1
                cust.save(using="control", update_fields=["connectix_client_id", "version", "updated_at"])
        order.settlement_journal = settle_journal
        order.status = PurchaseOrder.Status.SUCCEEDED if is_success else PurchaseOrder.Status.FAILED
        order.error_message = reason.strip()[:255] if reason.strip() else order.error_message
        order.resolved_at = timezone.now()
        order.save(using="control")
        audit(
            actor,
            tenant,
            "subscription.resolved_succeeded" if is_success else "subscription.resolved_failed",
            customer=order.customer,
            fields=["status", "connectix_client_id"],
            using="control",
        )
        return order


def _upstream_plan_metadata_map():
    all_plans = cx.list_all_plans() or []
    meta = {}
    for item in all_plans:
        pid = str(item.get("id") or "")
        if pid:
            meta[pid] = item
    return meta


def _compute_plan_row(
    raw, *, rule: PlanRule | None, pol: ResellerPlanPolicy | None, meta: dict | None = None
):
    upstream_price = max(0, cx._as_int(raw.get("sell_price")))
    upstream_cost = max(0, cx._as_int((meta or {}).get("price")))
    group_info = (meta or {}).get("group") or raw.get("group") or {}
    upstream_group = (
        str(group_info.get("fa_name") or group_info.get("name") or "") if isinstance(group_info, dict) else ""
    )
    wholesale = (
        int(pol.reseller_price_toman)
        if pol
        else (
            int(rule.default_wholesale_price_toman)
            if (rule and rule.default_wholesale_price_toman is not None)
            else upstream_price
        )
    )
    retail = int(pol.retail_price_toman) if pol else wholesale
    profit = retail - wholesale
    margin_pct = round((profit / wholesale) * 100, 1) if wholesale > 0 else 0.0
    extra_wholesale = int(rule.extra_user_wholesale_price_toman or 0) if rule else 0
    extra_retail = (
        int(pol.extra_user_retail_price_toman)
        if (pol and pol.extra_user_retail_price_toman > 0)
        else extra_wholesale
    )
    allow_below = bool(pol.allow_below_wholesale if pol else (rule.allow_below_wholesale if rule else False))
    restricted = bool(rule.restricted_to_assigned) if rule else False
    global_enabled = rule.enabled if rule else True
    reseller_enabled = pol.enabled if pol else (not restricted)
    effective_enabled = bool(global_enabled and reseller_enabled)
    title = (
        (pol.custom_title if pol and pol.custom_title else None)
        or (rule.custom_title if rule and rule.custom_title else None)
        or str(raw.get("seller_persian_title") or raw.get("title") or "")
    )
    return {
        "id": str(raw.get("id") or ""),
        "title": title,
        "upstream_title": str(raw.get("title") or ""),
        "category_name": (rule.category_name if rule and rule.category_name else (upstream_group or "عمومی")),
        "upstream_price_toman": upstream_price,
        "upstream_cost_toman": upstream_cost,
        "reseller_price_toman": wholesale,
        "retail_price_toman": retail,
        "extra_user_wholesale_price_toman": extra_wholesale,
        "extra_user_retail_price_toman": extra_retail,
        "profit_toman": profit,
        "profit_percent": margin_pct,
        "allow_below_wholesale": allow_below,
        "restricted_to_assigned": restricted,
        "global_enabled": global_enabled,
        "enabled": effective_enabled,
        "reseller_policy_enabled": pol.enabled if pol else None,
        "custom_title": pol.custom_title if pol else (rule.custom_title if rule else ""),
        "traffic_amount": raw.get("traffic_amount"),
        "full_period_text": str(raw.get("full_period_text") or ""),
        "type": str(raw.get("type") or ""),
        "count_of_devices": cx._as_int(raw.get("count_of_devices")),
    }


def get_reseller_plans_catalog(reseller_id, *, using="default", include_disabled=False):
    upstream = cx.get_enabled_plans() or []
    meta_map = _upstream_plan_metadata_map()
    rules = {str(r.plan_id): r for r in PlanRule.objects.using(using).all()}
    policies = {
        str(p.plan_id): p for p in ResellerPlanPolicy.objects.using(using).filter(reseller_id=reseller_id)
    }
    catalog = []
    for raw in upstream:
        pid = str(raw.get("id") or "")
        if not pid:
            continue
        row = _compute_plan_row(raw, rule=rules.get(pid), pol=policies.get(pid), meta=meta_map.get(pid))
        if not include_disabled and not row["enabled"]:
            continue
        catalog.append(row)
    return catalog


def _log_plan_history(
    *,
    reseller,
    actor,
    plan_id,
    plan_title,
    change_source,
    old_reseller_price=None,
    new_reseller_price=None,
    old_retail_price=None,
    new_retail_price=None,
    old_enabled=None,
    new_enabled=None,
    note="",
):
    if (
        old_reseller_price == new_reseller_price
        and old_retail_price == new_retail_price
        and old_enabled == new_enabled
    ):
        return
    PlanPriceHistory.objects.using("control").create(
        reseller=reseller,
        actor=actor,
        plan_id=plan_id,
        plan_title=str(plan_title or "")[:160],
        change_source=change_source,
        old_reseller_price_toman=old_reseller_price,
        new_reseller_price_toman=new_reseller_price,
        old_retail_price_toman=old_retail_price,
        new_retail_price_toman=new_retail_price,
        old_enabled=old_enabled,
        new_enabled=new_enabled,
        note=note[:255],
    )


def save_reseller_plan_policies(actor, reseller_id, items):
    require_admin(actor)
    seen = set()
    for item in items:
        pid = str(item["plan_id"])
        if pid in seen:
            raise ValidationError({"plans": "شناسهٔ طرح تکراری ارسال شده است."})
        seen.add(pid)
    upstream_titles = {str(p.get("id")): str(p.get("title") or "") for p in (cx.get_enabled_plans() or [])}
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=reseller_id)
        existing_map = {
            str(p.plan_id): p for p in ResellerPlanPolicy.objects.using("control").filter(reseller=tenant)
        }
        for item in items:
            pid = str(item["plan_id"])
            old = existing_map.get(pid)
            new_enabled = bool(item["enabled"])
            new_wholesale = int(item["reseller_price_toman"])
            new_retail = int(item["retail_price_toman"])
            new_extra_retail = (
                int(item["extra_user_retail_price_toman"])
                if "extra_user_retail_price_toman" in item
                else (int(old.extra_user_retail_price_toman) if old else 0)
            )
            new_title = str(item.get("custom_title") or "").strip()[:160]
            allow_below = bool(item.get("allow_below_wholesale", False))
            ResellerPlanPolicy.objects.using("control").update_or_create(
                reseller=tenant,
                plan_id=item["plan_id"],
                defaults={
                    "enabled": new_enabled,
                    "reseller_price_toman": new_wholesale,
                    "retail_price_toman": new_retail,
                    "extra_user_retail_price_toman": new_extra_retail,
                    "allow_below_wholesale": allow_below,
                    "custom_title": new_title,
                },
            )
            _log_plan_history(
                reseller=tenant,
                actor=actor,
                plan_id=item["plan_id"],
                plan_title=new_title or upstream_titles.get(pid, ""),
                change_source="admin_policy",
                old_reseller_price=old.reseller_price_toman if old else None,
                new_reseller_price=new_wholesale,
                old_retail_price=old.retail_price_toman if old else None,
                new_retail_price=new_retail,
                old_enabled=old.enabled if old else None,
                new_enabled=new_enabled,
                note="به‌روزرسانی سیاست طرح نماینده توسط مدیر",
            )
        audit(
            actor,
            tenant,
            "reseller.plan_policies_updated",
            fields=["plan_policies"],
            using="control",
        )
    return get_reseller_plans_catalog(reseller_id, using="control", include_disabled=True)


def update_reseller_retail_prices(user, items):
    """Allow a reseller to update ONLY retail prices for their authorized plans."""
    require_permission(user, "plans.price")
    seen = set()
    for item in items:
        pid = str(item["plan_id"])
        if pid in seen:
            raise ValidationError({"plans": "شناسهٔ طرح تکراری ارسال شده است."})
        seen.add(pid)

    upstream = cx.get_enabled_plans()
    if upstream is None:
        raise ValidationError({"plans": "دریافت فهرست طرح‌ها از سرور مرکزی ممکن نشد."})
    upstream_map = {str(p.get("id")): p for p in upstream if p.get("id")}

    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=user.reseller_id)
        if tenant.status != Reseller.Status.ACTIVE or "plans.price" not in tenant.permissions:
            raise PermissionDenied()
        rules = {str(r.plan_id): r for r in PlanRule.objects.using("control").all()}
        policies = {
            str(p.plan_id): p for p in ResellerPlanPolicy.objects.using("control").filter(reseller=tenant)
        }
        for item in items:
            pid = str(item["plan_id"])
            raw = upstream_map.get(pid)
            if not raw:
                raise ValidationError({"plan_id": "طرح انتخاب‌شده در فهرست طرح‌های فعال وجود ندارد."})
            rule = rules.get(pid)
            pol = policies.get(pid)
            if rule and not rule.enabled:
                raise ValidationError({"plan_id": "این طرح توسط مدیر غیرفعال شده است."})
            if rule and rule.restricted_to_assigned and (not pol or not pol.enabled):
                raise ValidationError({"plan_id": "این طرح برای نمایندگی شما مجاز نیست."})
            if pol and not pol.enabled:
                raise ValidationError({"plan_id": "این طرح برای نمایندگی شما غیرفعال است."})

            upstream_base = max(0, cx._as_int(raw.get("sell_price")))
            wholesale = (
                int(pol.reseller_price_toman)
                if pol
                else (
                    int(rule.default_wholesale_price_toman)
                    if (rule and rule.default_wholesale_price_toman is not None)
                    else upstream_base
                )
            )
            allow_below = bool(
                pol.allow_below_wholesale if pol else (rule.allow_below_wholesale if rule else False)
            )
            new_retail = int(item["retail_price_toman"])
            if new_retail < wholesale and not allow_below:
                raise ValidationError(
                    {
                        "retail_price_toman": f"قیمت فروش ({new_retail:,} تومان) نمی‌تواند کمتر از نرخ همکاری شما ({wholesale:,} تومان) باشد."
                    }
                )
            extra_wholesale = int(rule.extra_user_wholesale_price_toman or 0) if rule else 0
            new_extra_retail = (
                int(item["extra_user_retail_price_toman"])
                if "extra_user_retail_price_toman" in item
                else (int(pol.extra_user_retail_price_toman) if pol else 0)
            )
            if (
                "extra_user_retail_price_toman" in item
                and new_extra_retail > 0
                and extra_wholesale > 0
                and new_extra_retail < extra_wholesale
                and not allow_below
            ):
                raise ValidationError(
                    {
                        "extra_user_retail_price_toman": f"تعرفهٔ فروش هر کاربر اضافه ({new_extra_retail:,} تومان) نمی‌تواند کمتر از نرخ همکاری ({extra_wholesale:,} تومان) باشد."
                    }
                )
            old_retail = int(pol.retail_price_toman) if pol else wholesale
            title = (pol.custom_title if pol else (rule.custom_title if rule else "")) or str(
                raw.get("title") or ""
            )
            ResellerPlanPolicy.objects.using("control").update_or_create(
                reseller=tenant,
                plan_id=item["plan_id"],
                defaults={
                    "enabled": True,
                    "reseller_price_toman": wholesale,
                    "retail_price_toman": new_retail,
                    "extra_user_retail_price_toman": new_extra_retail,
                    "allow_below_wholesale": allow_below,
                    "custom_title": pol.custom_title if pol else "",
                },
            )
            _log_plan_history(
                reseller=tenant,
                actor=user,
                plan_id=item["plan_id"],
                plan_title=title,
                change_source="reseller_retail",
                old_reseller_price=wholesale,
                new_reseller_price=wholesale,
                old_retail_price=old_retail,
                new_retail_price=new_retail,
                note="به‌روزرسانی قیمت فروش توسط نماینده",
            )
        audit(
            user,
            tenant,
            "reseller.plan_policies_updated",
            fields=["retail_price_toman"],
            using="control",
        )
    return get_reseller_plans_catalog(user.reseller_id, using="control")


def get_admin_plans_overview():
    upstream = cx.get_enabled_plans() or []
    meta_map = _upstream_plan_metadata_map()
    rules = {str(r.plan_id): r for r in PlanRule.objects.using("control").all()}
    resellers = {str(r.id): r for r in Reseller.objects.using("control").all()}
    policies = list(ResellerPlanPolicy.objects.using("control").all())

    assigned_by_plan: dict[str, list[dict]] = {}
    for pol in policies:
        pid = str(pol.plan_id)
        r = resellers.get(str(pol.reseller_id))
        if r and pol.enabled:
            assigned_by_plan.setdefault(pid, []).append(
                {
                    "reseller_id": str(r.id),
                    "reseller_name": r.name,
                    "reseller_price_toman": int(pol.reseller_price_toman),
                    "retail_price_toman": int(pol.retail_price_toman),
                    "allow_below_wholesale": bool(pol.allow_below_wholesale),
                }
            )

    seen_ids = set()
    rows = []
    # Merge enabled plans + any archived/hidden plans from /plans
    combined = list(upstream)
    for pid, meta in meta_map.items():
        if pid not in {str(u.get("id")) for u in upstream}:
            combined.append(meta)

    for raw in combined:
        pid = str(raw.get("id") or "")
        if not pid or pid in seen_ids:
            continue
        seen_ids.add(pid)
        rule = rules.get(pid)
        meta = meta_map.get(pid)
        row = _compute_plan_row(raw, rule=rule, pol=None, meta=meta)
        assigned = assigned_by_plan.get(pid, [])
        row["assigned_resellers"] = assigned
        row["assigned_reseller_ids"] = [a["reseller_id"] for a in assigned]
        row["default_wholesale_price_toman"] = rule.default_wholesale_price_toman if rule else None
        row["is_archived"] = bool((meta or {}).get("is_archived", False))
        row["is_displayed_in_panel"] = bool((meta or raw).get("is_displayed_in_panel", True))
        row["is_displayed_in_robot"] = bool((meta or raw).get("is_displayed_in_robot", True))
        row["clients_count"] = cx._as_int((meta or {}).get("clients_count"))
        rows.append(row)

    categories = sorted({r["category_name"] for r in rows if r["category_name"]})
    options = cx.get_plan_options()
    return {
        "plans": rows,
        "categories": categories,
        "upstream_options": options,
    }


def save_admin_plan_rule(actor, plan_id, data):
    require_admin(actor)
    upstream_plans = cx.get_enabled_plans() or []
    meta_map = _upstream_plan_metadata_map()
    raw = next((p for p in upstream_plans if str(p.get("id")) == str(plan_id)), None) or meta_map.get(
        str(plan_id)
    )

    if "upstream_sell_price" in data and "upstream_net_profit" in data and cx.is_configured():
        up_res = cx.update_upstream_plan(
            plan_id=str(plan_id),
            net_profit=data["upstream_net_profit"],
            sell_price=data["upstream_sell_price"],
            seller_persian_title=data.get("custom_title"),
        )
        if up_res["outcome"] != "succeeded":
            raise ValidationError(
                {"plan_id": up_res.get("message") or "به‌روزرسانی طرح در سرور مرکزی انجام نشد."}
            )

    with transaction.atomic(using="control"):
        old_rule = PlanRule.objects.using("control").filter(plan_id=plan_id).first()
        defaults = {
            "category_name": data.get("category_name", old_rule.category_name if old_rule else "").strip()[
                :80
            ],
            "custom_title": data.get("custom_title", old_rule.custom_title if old_rule else "").strip()[:160],
            "enabled": data.get("enabled", old_rule.enabled if old_rule else True),
            "restricted_to_assigned": data.get(
                "restricted_to_assigned", old_rule.restricted_to_assigned if old_rule else False
            ),
            "allow_below_wholesale": data.get(
                "allow_below_wholesale", old_rule.allow_below_wholesale if old_rule else False
            ),
            "default_wholesale_price_toman": data.get(
                "default_wholesale_price_toman",
                old_rule.default_wholesale_price_toman if old_rule else None,
            ),
            "extra_user_wholesale_price_toman": int(
                data.get(
                    "extra_user_wholesale_price_toman",
                    old_rule.extra_user_wholesale_price_toman if old_rule else 0,
                )
                or 0
            ),
        }
        rule, _ = PlanRule.objects.using("control").update_or_create(plan_id=plan_id, defaults=defaults)

        _log_plan_history(
            reseller=None,
            actor=actor,
            plan_id=plan_id,
            plan_title=rule.custom_title or (raw.get("title") if raw else ""),
            change_source="admin_plan_rule",
            old_reseller_price=old_rule.default_wholesale_price_toman if old_rule else None,
            new_reseller_price=rule.default_wholesale_price_toman,
            old_enabled=old_rule.enabled if old_rule else None,
            new_enabled=rule.enabled,
            note=f"به‌روزرسانی قانون طرح ({rule.category_name or 'عمومی'})",
        )

        if "assigned_reseller_ids" in data and rule.restricted_to_assigned:
            target_ids = {str(uid) for uid in data["assigned_reseller_ids"]}
            base_wholesale = (
                rule.default_wholesale_price_toman
                if rule.default_wholesale_price_toman is not None
                else max(0, cx._as_int((raw or {}).get("sell_price")))
            )
            all_resellers = list(Reseller.objects.using("control").filter(is_direct_admin=False))
            for tenant in all_resellers:
                tid = str(tenant.id)
                pol = (
                    ResellerPlanPolicy.objects.using("control")
                    .filter(reseller=tenant, plan_id=plan_id)
                    .first()
                )
                should_enable = tid in target_ids
                if should_enable:
                    ResellerPlanPolicy.objects.using("control").update_or_create(
                        reseller=tenant,
                        plan_id=plan_id,
                        defaults={
                            "enabled": True,
                            "reseller_price_toman": pol.reseller_price_toman if pol else base_wholesale,
                            "retail_price_toman": pol.retail_price_toman if pol else base_wholesale,
                            "allow_below_wholesale": pol.allow_below_wholesale
                            if pol
                            else rule.allow_below_wholesale,
                            "custom_title": pol.custom_title if pol else "",
                        },
                    )
                elif pol and pol.enabled:
                    pol.enabled = False
                    pol.save(using="control", update_fields=["enabled", "updated_at"])
        direct_tenant = get_or_create_admin_direct_reseller(actor)
        audit(actor, direct_tenant, "reseller.plan_policies_updated", fields=["plan_rule"], using="control")
    return get_admin_plans_overview()


def check_admin_plan_price(actor, data):
    require_admin(actor)
    if not cx.is_configured():
        raise ValidationError({"service": "اتصال سرور مرکزی پیکربندی نشده است."})
    res = cx.check_plan_price(**data)
    if res["outcome"] != "succeeded":
        raise ValidationError({"plan": res.get("message") or "استعلام قیمت طرح ممکن نشد."})
    return res["data"]


def create_admin_plan(actor, data):
    require_admin(actor)
    if not cx.is_configured():
        raise ValidationError({"service": "اتصال سرور مرکزی پیکربندی نشده است."})
    category_name = data.pop("category_name", "").strip()[:80]
    restricted_to_assigned = bool(data.pop("restricted_to_assigned", False))
    allow_below_wholesale = bool(data.pop("allow_below_wholesale", False))
    assigned_reseller_ids = data.pop("assigned_reseller_ids", None)

    res = cx.create_upstream_plan(**data)
    if res["outcome"] != "succeeded":
        raise ValidationError({"plan": res.get("message") or "ساخت طرح جدید در سرور مرکزی انجام نشد."})

    raw_data = res.get("data") if isinstance(res.get("data"), dict) else {}
    nested_plan = raw_data.get("plan")
    created_plan = nested_plan if isinstance(nested_plan, dict) else raw_data
    raw_created_id = created_plan.get("id")
    created_id = None
    if raw_created_id:
        try:
            created_id = str(uuid.UUID(str(raw_created_id)))
        except (ValueError, TypeError, AttributeError):
            created_id = None
    if created_id:
        rule_payload = {
            "category_name": category_name,
            "custom_title": data.get("seller_persian_title") or "",
            "enabled": True,
            "restricted_to_assigned": restricted_to_assigned,
            "allow_below_wholesale": allow_below_wholesale,
            "default_wholesale_price_toman": int(data["sell_price"]),
        }
        if assigned_reseller_ids is not None:
            rule_payload["assigned_reseller_ids"] = assigned_reseller_ids
        save_admin_plan_rule(actor, created_id, rule_payload)
    return {"plan": created_plan, "overview": get_admin_plans_overview()}


def enrich_customer_service_details(customer: Customer, *, using="default"):
    """Build complete verified customer detail payload with QR SVG, real usage/remaining traffic, orders, and activity history."""
    details = None
    available = cx.is_configured()
    reason = None if available else "not_configured"
    if customer.connectix_client_id and available:
        details = cx.show_client(str(customer.connectix_client_id))
        if details is None:
            reason = "connection_failed"
        else:

            def _attach_remaining(plan):
                if not isinstance(plan, dict):
                    return None
                used = round(float(plan.get("used_traffic") or 0), 2)
                total = plan.get("traffic_amount")
                if total in (None, "Unlimited"):
                    rem = "Unlimited" if total == "Unlimited" else None
                else:
                    rem = round(max(0.0, float(total) - used), 2)
                return {**plan, "remaining_traffic": rem}

            if details.get("active_plan"):
                details["active_plan"] = _attach_remaining(details["active_plan"])
            details["plans"] = [
                p for p in (_attach_remaining(item) for item in (details.get("plans") or [])) if p is not None
            ]
            raw_sub_link = str(details.get("subscription_link") or "").strip()
            sub_link = (
                sub_proxy.resolve_public_subscription_link(customer, raw_sub_link) if raw_sub_link else ""
            )
            details["subscription_link"] = sub_link
            details["qr_svg_data_uri"] = tg.build_qr_svg_data_uri(sub_link) if sub_link else ""
            details.setdefault("is_child_protection_enabled", False)
            details.setdefault("notes", "")
            details["provider_capabilities"] = {
                "online_status": False,
                "last_connection_at": False,
                "config_links": bool(sub_link),
            }

    from .serializers import AuditOutput, CustomerOutput, PurchaseOrderOutput

    orders = list(
        PurchaseOrder.objects.using(using)
        .filter(customer_id=customer.id)
        .select_related("customer", "reseller")
        .order_by("-created_at", "id")[:30]
    )
    activities = list(
        AuditLog.objects.using(using).filter(customer_id=customer.id).order_by("-created_at", "id")[:30]
    )
    return {
        "linked": bool(customer.connectix_client_id),
        "available": available and (not customer.connectix_client_id or details is not None),
        "reason": reason,
        "customer": CustomerOutput(customer).data,
        "connectix": details,
        "orders": PurchaseOrderOutput(orders, many=True).data,
        "activities": AuditOutput(activities, many=True).data,
    }


def update_customer_service(user, customer_id, data):
    tenant = require_permission(user, "subscriptions.manage", lock=False)
    customer = Customer.objects.get(pk=customer_id, reseller=tenant)
    if customer.status == Customer.Status.ARCHIVED:
        raise Conflict("مشتری بایگانی شده است.")
    if not customer.connectix_client_id:
        raise ValidationError({"service": "این مشتری هنوز به اکانت سرویس متصل نیست."})
    res = cx.update_upstream_client(
        client_id=str(customer.connectix_client_id),
        name=customer.name,
        password=data.get("password") or None,
        notes=data.get("notes"),
        is_child_protection_enabled=data.get("is_child_protection_enabled"),
    )
    if res["outcome"] != "succeeded":
        raise ValidationError({"service": res.get("message") or "به‌روزرسانی اطلاعات سرویس انجام نشد."})
    audit(
        user,
        tenant,
        "customer.connectix_updated",
        customer=customer,
        fields=[k for k in data if data.get(k) is not None],
    )
    return res["data"]


def admin_update_customer_service(actor, customer_id, data):
    require_admin(actor)
    customer = Customer.objects.using("control").select_related("reseller").get(pk=customer_id)
    if not customer.connectix_client_id:
        raise ValidationError({"service": "این مشتری هنوز به اکانت سرویس متصل نیست."})
    res = cx.update_upstream_client(
        client_id=str(customer.connectix_client_id),
        name=customer.name,
        password=data.get("password") or None,
        notes=data.get("notes"),
        is_child_protection_enabled=data.get("is_child_protection_enabled"),
    )
    if res["outcome"] != "succeeded":
        raise ValidationError({"service": res.get("message") or "به‌روزرسانی اطلاعات سرویس انجام نشد."})
    audit(
        actor,
        customer.reseller,
        "customer.connectix_updated",
        customer=customer,
        fields=[k for k in data if data.get(k) is not None],
        using="control",
    )
    return res["data"]


DEFAULT_BOT_MENU_BUTTONS: list[dict] = [
    {"key": "account", "label": "👤 وضعیت حساب", "enabled": True},
    {"key": "wallet", "label": "💰 کیف پول", "enabled": True},
    {"key": "plans", "label": "🏷️ طرح‌ها و سود", "enabled": True},
    {"key": "buy", "label": "🛒 ساخت مشتری و خرید", "enabled": True},
    {"key": "customers", "label": "👥 فهرست مشتریان", "enabled": True},
    {"key": "search", "label": "🔍 جست‌وجوی مشتری", "enabled": True},
    {"key": "orders", "label": "📦 تاریخچهٔ سفارش‌ها", "enabled": True},
    {"key": "support", "label": "🆘 پشتیبانی", "enabled": True},
]
_VALID_MENU_KEYS = {item["key"]: item for item in DEFAULT_BOT_MENU_BUTTONS}
_ALLOWED_URL_PREFIXES = ("https://", "http://", "tg://")


def default_bot_ui_config() -> dict:
    return {
        "menu_buttons": [dict(item) for item in DEFAULT_BOT_MENU_BUTTONS],
        "custom_buttons": [],
        "support_text": "",
        "channel_url": "",
        "show_qr_on_delivery": True,
        "show_link_on_delivery": True,
    }


def normalize_bot_ui_config(raw: dict | None, *, strict: bool = False) -> dict:
    defaults = default_bot_ui_config()
    if raw is None or raw == {}:
        return defaults
    if not isinstance(raw, dict):
        if strict:
            raise ValidationError({"ui_config": "پیکربندی رابط ربات باید یک شیء معتبر باشد."})
        return defaults

    # 1. menu_buttons
    menu_out: list[dict] = []
    seen_keys: set[str] = set()
    raw_menu = raw.get("menu_buttons")
    if raw_menu is not None:
        if not isinstance(raw_menu, list):
            if strict:
                raise ValidationError({"ui_config": "فهرست دکمه‌های منو باید آرایه باشد."})
        else:
            for item in raw_menu:
                if not isinstance(item, dict):
                    if strict:
                        raise ValidationError({"ui_config": "ساختار دکمهٔ منو نامعتبر است."})
                    continue
                key = str(item.get("key") or "").strip()
                if key not in _VALID_MENU_KEYS:
                    if strict:
                        raise ValidationError({"ui_config": f"کلید دکمهٔ منو نامعتبر است: {key}"})
                    continue
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                raw_label = str(item.get("label") or "").strip()
                if not raw_label or len(raw_label) > 36:
                    if strict:
                        raise ValidationError({"ui_config": "عنوان هر دکمهٔ منو باید بین ۱ تا ۳۶ نویسه باشد."})
                    raw_label = (raw_label or _VALID_MENU_KEYS[key]["label"])[:36]
                menu_out.append(
                    {
                        "key": key,
                        "label": raw_label,
                        "enabled": bool(item.get("enabled", True)),
                    }
                )
    for item in DEFAULT_BOT_MENU_BUTTONS:
        if item["key"] not in seen_keys:
            menu_out.append(dict(item))

    # 2. custom_buttons (max 4)
    custom_out: list[dict] = []
    seen_custom_ids: set[str] = set()
    raw_custom = raw.get("custom_buttons")
    if raw_custom is not None:
        if not isinstance(raw_custom, list):
            if strict:
                raise ValidationError({"ui_config": "فهرست دکمه‌های سفارشی باید آرایه باشد."})
        else:
            if strict and len(raw_custom) > 4:
                raise ValidationError({"ui_config": "حداکثر ۴ دکمهٔ سفارشی مجاز است."})
            for idx, item in enumerate(raw_custom[:4]):
                if not isinstance(item, dict):
                    if strict:
                        raise ValidationError({"ui_config": "ساختار دکمهٔ سفارشی نامعتبر است."})
                    continue
                raw_id = "".join(
                    ch
                    for ch in str(item.get("id") or f"custom_{idx + 1}").strip()
                    if ch.isascii() and (ch.isalnum() or ch in "_-")
                )[:24]
                if not raw_id:
                    raw_id = f"custom_{idx + 1}"
                base_id = raw_id[:18] or f"custom_{idx + 1}"
                suffix = 2
                while raw_id in seen_custom_ids:
                    raw_id = f"{base_id}_{suffix}"
                    suffix += 1
                seen_custom_ids.add(raw_id)

                label = str(item.get("label") or "").strip()
                btype = str(item.get("type") or "").strip().lower()
                value = str(item.get("value") or "").strip()
                if not label or len(label) > 36:
                    if strict:
                        raise ValidationError({"ui_config": "عنوان دکمهٔ سفارشی باید بین ۱ تا ۳۶ نویسه باشد."})
                    continue
                if btype not in {"url", "text"}:
                    if strict:
                        raise ValidationError({"ui_config": "نوع دکمهٔ سفارشی باید url یا text باشد."})
                    continue
                if not value or len(value) > 500:
                    if strict:
                        raise ValidationError(
                            {"ui_config": "مقدار دکمهٔ سفارشی باید بین ۱ تا ۵۰۰ نویسه باشد."}
                        )
                    continue
                if btype == "url" and not _is_valid_telegram_button_url(value):
                    if strict:
                        raise ValidationError(
                            {"ui_config": "نشانی دکمهٔ لینکی باید یک نشانی معتبر https:// یا tg:// باشد."}
                        )
                    continue
                custom_out.append({"id": raw_id, "label": label, "type": btype, "value": value})

    # 3. support_text & channel_url
    support_text = str(raw.get("support_text") or "").strip()
    if strict and len(support_text) > 500:
        raise ValidationError({"ui_config": "متن پشتیبانی سفارشی حداکثر ۵۰۰ نویسه می‌تواند باشد."})
    support_text = support_text[:500]

    channel_url = str(raw.get("channel_url") or "").strip()
    if strict and len(channel_url) > 250:
        raise ValidationError({"ui_config": "نشانی کانال حداکثر ۲۵۰ نویسه می‌تواند باشد."})
    if channel_url and not _is_valid_telegram_button_url(channel_url):
        if strict:
            raise ValidationError({"ui_config": "نشانی کانال باید یک نشانی معتبر https:// یا tg:// باشد."})
        channel_url = ""
    channel_url = channel_url[:250]

    return {
        "menu_buttons": menu_out,
        "custom_buttons": custom_out,
        "support_text": support_text,
        "channel_url": channel_url,
        "show_qr_on_delivery": bool(raw.get("show_qr_on_delivery", True)),
        "show_link_on_delivery": bool(raw.get("show_link_on_delivery", True)),
    }


def sanitize_bot(bot: TelegramBot | None, updates_count: int = 0) -> dict:
    if not bot:
        return {
            "id": None,
            "status": TelegramBot.Status.UNCONFIGURED,
            "has_token": False,
            "token_hint": "",
            "bot_username": "",
            "bot_first_name": "",
            "owner_telegram_id": None,
            "welcome_message": TelegramBot._meta.get_field("welcome_message").default,
            "support_username": "",
            "ui_config": default_bot_ui_config(),
            "last_checked_at": None,
            "last_error": "",
            "updates_count": 0,
        }
    return {
        "id": str(bot.id),
        "status": bot.status,
        "has_token": bool(bot.encrypted_token),
        "token_hint": bot.token_hint,
        "bot_username": bot.bot_username,
        "bot_first_name": bot.bot_first_name,
        "owner_telegram_id": bot.owner_telegram_id,
        "welcome_message": bot.welcome_message,
        "support_username": bot.support_username,
        "ui_config": normalize_bot_ui_config(bot.ui_config),
        "last_checked_at": bot.last_checked_at.isoformat() if bot.last_checked_at else None,
        "last_error": bot.last_error,
        "updates_count": updates_count,
    }


def _is_valid_telegram_button_url(raw: str) -> bool:
    from urllib.parse import urlparse

    val = str(raw or "").strip()
    if not val or any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in val):
        return False
    try:
        parsed = urlparse(val)
    except ValueError:
        return False
    if parsed.scheme == "tg":
        return bool(parsed.netloc or parsed.path)
    if parsed.scheme == "https":
        host = (parsed.hostname or "").strip().lower()
        return bool(host and "." in host and host != "localhost")
    return False


def _public_webhook_url(bot_id) -> str:
    domain = str(getattr(settings, "NEXORA_DOMAIN", "") or "").strip().lower()
    if not domain or domain in {"localhost", "127.0.0.1", "testserver"} or "." not in domain:
        return ""
    return f"https://{domain}/api/v1/telegram/webhook/{bot_id}"


def _configure_bot_for_tenant(
    actor,
    tenant_id,
    *,
    is_admin: bool = False,
    bot_token="",
    welcome_message=None,
    support_username=None,
    owner_telegram_id=...,
    ui_config=...,
):
    clean_token = str(bot_token or "").strip()
    if clean_token and not tg.is_valid_bot_token(clean_token):
        raise ValidationError({"bot_token": "فرمت توکن ربات تلگرام نامعتبر است."})
    normalized_ui = normalize_bot_ui_config(ui_config, strict=True) if ui_config is not ... else None

    # Prevent non-admin resellers from bypassing an Admin DISABLED kill-switch
    if not is_admin:
        existing_bot = TelegramBot.objects.using("control").filter(reseller_id=tenant_id).first()
        if existing_bot and existing_bot.status == TelegramBot.Status.DISABLED and clean_token:
            raise PermissionDenied("این ربات توسط مدیر سامانه غیرفعال شده است.")

    bot_info = None
    plain_secret = None
    secret_hash = None
    if clean_token:
        ok, bot_info, err = tg.get_me(clean_token, retry_transient=False, timeout=5.0)
        if not ok or not isinstance(bot_info, dict):
            raise ValidationError({"bot_token": f"توکن توسط تلگرام تأیید نشد: {err or 'نامعتبر'}"})
        new_bot_id = bot_info.get("id")
        if new_bot_id is not None:
            conflict_bot = (
                TelegramBot.objects.using("control")
                .filter(bot_id=new_bot_id)
                .exclude(reseller_id=tenant_id)
                .exists()
            )
            if conflict_bot:
                raise Conflict("این ربات تلگرام قبلاً برای نمایندگی دیگری ثبت شده است.")
        plain_secret, secret_hash = tg.generate_webhook_secret()

    try:
        with transaction.atomic(using="control"):
            tenant = Reseller.objects.using("control").select_for_update().get(pk=tenant_id)
            bot = TelegramBot.objects.using("control").select_for_update().filter(reseller=tenant).first()
            if bot is None:
                bot = TelegramBot.objects.using("control").create(reseller=tenant)
            if not is_admin and bot.status == TelegramBot.Status.DISABLED and clean_token:
                raise PermissionDenied("این ربات توسط مدیر سامانه غیرفعال شده است.")
            changed: list[str] = []
            db_fields: list[str] = ["updated_at"]
            if clean_token:
                bot.encrypted_token = tg.encrypt_token(clean_token)
                bot.token_hint = tg.token_hint(clean_token)
                bot.webhook_secret_hash = secret_hash
                bot.bot_id = bot_info.get("id")
                bot.bot_username = str(bot_info.get("username") or "")[:64]
                bot.bot_first_name = str(bot_info.get("first_name") or "")[:120]
                bot.status = TelegramBot.Status.ACTIVE
                bot.last_checked_at = timezone.now()
                bot.last_error = ""
                changed.extend(["bot_username", "status"])
                db_fields.extend(
                    [
                        "encrypted_token",
                        "token_hint",
                        "webhook_secret_hash",
                        "bot_id",
                        "bot_username",
                        "bot_first_name",
                        "status",
                        "last_checked_at",
                        "last_error",
                    ]
                )
            if welcome_message is not None:
                bot.welcome_message = welcome_message.strip()[:1000]
                changed.append("welcome_message")
                db_fields.append("welcome_message")
            if support_username is not None:
                clean_sup = support_username.strip().lstrip("@")[:64]
                if clean_sup and not re.fullmatch(r"[A-Za-z0-9_]{3,64}", clean_sup):
                    raise ValidationError(
                        {
                            "support_username": "شناسهٔ پشتیبانی باید ۳ تا ۶۴ نویسه شامل حروف انگلیسی، عدد یا _ باشد."
                        }
                    )
                bot.support_username = clean_sup
                changed.append("support_username")
                db_fields.append("support_username")
            if owner_telegram_id is not ...:
                bot.owner_telegram_id = owner_telegram_id
                changed.append("owner_telegram_id")
                db_fields.append("owner_telegram_id")
            if normalized_ui is not None:
                bot.ui_config = normalized_ui
                changed.append("ui_config")
                db_fields.append("ui_config")
            bot.save(using="control", update_fields=list(dict.fromkeys(db_fields)))
            audit(actor, tenant, "bot.configured", fields=changed or ["settings"], using="control")
            updates_count = TelegramUpdateLog.objects.using("control").filter(bot=bot).count()
    except IntegrityError as exc:
        raise Conflict("این ربات تلگرام قبلاً برای نمایندگی دیگری ثبت شده است.") from exc

    # Best-effort automatic webhook & command registration when a public HTTPS domain is configured
    if clean_token and plain_secret:
        webhook_url = _public_webhook_url(bot.id)
        if webhook_url:
            wh_ok, _, wh_err = tg.set_webhook(
                clean_token, webhook_url, secret_token=plain_secret, retry_transient=False, timeout=5.0
            )
            if not wh_ok and wh_err:
                TelegramBot.objects.using("control").filter(pk=bot.id).update(
                    last_error=f"ثبت خودکار وب‌هوک ناموفق بود: {wh_err}"[:255]
                )
                bot.last_error = f"ثبت خودکار وب‌هوک ناموفق بود: {wh_err}"[:255]
            else:
                tg.set_my_commands(
                    clean_token,
                    [
                        {"command": "start", "description": "منوی اصلی"},
                        {"command": "plans", "description": "مشاهدهٔ طرح‌ها"},
                        {"command": "status", "description": "وضعیت اشتراک"},
                        {"command": "support", "description": "پشتیبانی"},
                    ],
                )
    return bot, plain_secret, updates_count


def configure_reseller_bot(
    user,
    *,
    bot_token="",
    welcome_message=None,
    support_username=None,
    owner_telegram_id=...,
    ui_config=...,
):
    require_permission(user, "bot.manage")
    return _configure_bot_for_tenant(
        user,
        user.reseller_id,
        is_admin=False,
        bot_token=bot_token,
        welcome_message=welcome_message,
        support_username=support_username,
        owner_telegram_id=owner_telegram_id,
        ui_config=ui_config,
    )


def admin_configure_bot(
    actor,
    reseller_id,
    *,
    bot_token="",
    welcome_message=None,
    support_username=None,
    owner_telegram_id=...,
    ui_config=...,
):
    require_admin(actor)
    return _configure_bot_for_tenant(
        actor,
        reseller_id,
        is_admin=True,
        bot_token=bot_token,
        welcome_message=welcome_message,
        support_username=support_username,
        owner_telegram_id=owner_telegram_id,
        ui_config=ui_config,
    )


def _generate_bot_pairing_code_for_tenant(tenant_id, *, is_admin: bool = False):
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=tenant_id)
        bot, _ = TelegramBot.objects.using("control").get_or_create(reseller=tenant)
        if not is_admin and bot.status == TelegramBot.Status.DISABLED:
            raise PermissionDenied("ربات توسط مدیر سامانه غیرفعال شده است.")
        if not bot.encrypted_token:
            raise Conflict("ابتدا توکن ربات تلگرام را ثبت کنید.")
        code, code_hash = tg.generate_pairing_code()
        expires = timezone.now() + timedelta(minutes=15)
        bot.pairing_code_hash = code_hash
        bot.pairing_code_expires_at = expires
        bot.pairing_failed_attempts = 0
        bot.save(
            using="control",
            update_fields=[
                "pairing_code_hash",
                "pairing_code_expires_at",
                "pairing_failed_attempts",
                "updated_at",
            ],
        )
        return code, expires


def generate_bot_pairing_code(user):
    require_permission(user, "bot.manage")
    return _generate_bot_pairing_code_for_tenant(user.reseller_id, is_admin=False)


def admin_generate_bot_pairing_code(actor, reseller_id):
    require_admin(actor)
    return _generate_bot_pairing_code_for_tenant(reseller_id, is_admin=True)


def _test_bot_for_tenant(tenant_id, *, is_admin: bool = False):
    bot = TelegramBot.objects.using("control").filter(reseller_id=tenant_id).first()
    if not bot or not bot.encrypted_token:
        raise ValidationError({"bot": "ابتدا توکن ربات را ثبت کنید."})
    if not is_admin and bot.status == TelegramBot.Status.DISABLED:
        raise PermissionDenied("ربات توسط مدیر سامانه غیرفعال شده است.")
    raw_token = tg.decrypt_token(bot.encrypted_token)
    if not raw_token:
        raise ValidationError({"bot": "رمزگشایی توکن ناموفق بود؛ توکن را مجدداً ثبت کنید."})
    ok, info, err = tg.get_me(raw_token)
    webhook_info = None
    rehook_secret_hash = ""
    if ok and isinstance(info, dict):
        expected_url = _public_webhook_url(bot.id)
        expected_ip = tg.get_webhook_ip()
        wh_ok, wh_raw, _ = tg.get_webhook_info(raw_token)
        if wh_ok and isinstance(wh_raw, dict):
            actual_url = str(wh_raw.get("url") or "")
            actual_ip = str(wh_raw.get("ip_address") or "")
            # Self-heal webhook if domain or configured TELEGRAM_WEBHOOK_IP drifted
            if (
                expected_url
                and bot.status != TelegramBot.Status.DISABLED
                and (actual_url != expected_url or (expected_ip and actual_ip != expected_ip))
            ):
                cand_plain, cand_hash = tg.generate_webhook_secret()
                set_ok, _, _ = tg.set_webhook(raw_token, expected_url, secret_token=cand_plain)
                if set_ok:
                    rehook_secret_hash = cand_hash
                    wh_ok2, wh_raw2, _ = tg.get_webhook_info(raw_token)
                    if wh_ok2 and isinstance(wh_raw2, dict):
                        wh_raw = wh_raw2
                        actual_url = str(wh_raw.get("url") or "")
                        actual_ip = str(wh_raw.get("ip_address") or "")
            webhook_info = {
                "url_set": bool(actual_url),
                "url_matches": bool(expected_url and actual_url == expected_url) if expected_url else None,
                "ip_address": actual_ip,
                "pending_update_count": int(wh_raw.get("pending_update_count") or 0),
                "last_error_message": str(wh_raw.get("last_error_message") or "")[:240],
            }
    with transaction.atomic(using="control"):
        bot = TelegramBot.objects.using("control").select_for_update().get(pk=bot.id)
        bot.last_checked_at = timezone.now()
        if rehook_secret_hash:
            bot.webhook_secret_hash = rehook_secret_hash
        if ok and isinstance(info, dict):
            bot.bot_username = str(info.get("username") or bot.bot_username)[:64]
            bot.bot_first_name = str(info.get("first_name") or bot.bot_first_name)[:120]
            if bot.status == TelegramBot.Status.ERROR:
                bot.status = TelegramBot.Status.ACTIVE
            bot.last_error = ""
        else:
            if bot.status != TelegramBot.Status.DISABLED:
                bot.status = TelegramBot.Status.ERROR
            bot.last_error = (err or "خطای اتصال به تلگرام")[:255]
        bot.save(using="control")
    updates_count = TelegramUpdateLog.objects.using("control").filter(bot=bot).count()
    bot._last_webhook_info = webhook_info
    return bot, ok, err, updates_count


def sync_all_telegram_webhooks() -> list[dict]:
    """Re-register Telegram webhooks for all active bots using current NEXORA_DOMAIN and TELEGRAM_WEBHOOK_IP."""
    results: list[dict] = []
    bots = list(
        TelegramBot.objects.using("control")
        .exclude(status=TelegramBot.Status.DISABLED)
        .exclude(encrypted_token="")
    )
    for b in bots:
        webhook_url = _public_webhook_url(b.id)
        if not webhook_url:
            results.append(
                {"bot_id": str(b.id), "username": b.bot_username, "ok": False, "error": "no_domain"}
            )
            continue
        raw_token = tg.decrypt_token(b.encrypted_token)
        if not raw_token:
            results.append(
                {"bot_id": str(b.id), "username": b.bot_username, "ok": False, "error": "decrypt_failed"}
            )
            continue
        plain_secret, secret_hash = tg.generate_webhook_secret()
        ok, _, err = tg.set_webhook(raw_token, webhook_url, secret_token=plain_secret)
        if ok:
            with transaction.atomic(using="control"):
                locked = TelegramBot.objects.using("control").select_for_update().get(pk=b.id)
                locked.webhook_secret_hash = secret_hash
                locked.last_error = ""
                if locked.status == TelegramBot.Status.ERROR:
                    locked.status = TelegramBot.Status.ACTIVE
                locked.save(
                    using="control",
                    update_fields=["webhook_secret_hash", "last_error", "status", "updated_at"],
                )
        results.append(
            {
                "bot_id": str(b.id),
                "username": b.bot_username,
                "ok": bool(ok),
                "ip_address": tg.get_webhook_ip(),
                "error": "" if ok else err,
            }
        )
    return results


def test_reseller_bot(user):
    require_permission(user, "bot.manage")
    return _test_bot_for_tenant(user.reseller_id, is_admin=False)


def admin_test_bot(actor, reseller_id):
    require_admin(actor)
    return _test_bot_for_tenant(reseller_id, is_admin=True)


def admin_set_bot_status(actor, reseller_id, status_value):
    require_admin(actor)
    if status_value not in {TelegramBot.Status.ACTIVE, TelegramBot.Status.DISABLED}:
        raise ValidationError({"status": "وضعیت نامعتبر است."})
    # Pre-register webhook with fresh secret BEFORE rotating webhook_secret_hash in DB so a failed
    # setWebhook call or unset NEXORA_DOMAIN never breaks an existing webhook secret.
    probe_bot = TelegramBot.objects.using("control").filter(reseller_id=reseller_id).first()
    if probe_bot is None:
        raise TelegramBot.DoesNotExist("TelegramBot matching query does not exist.")
    if status_value == TelegramBot.Status.ACTIVE and not probe_bot.encrypted_token:
        raise Conflict("ابتدا توکن ربات باید توسط نماینده ثبت شود.")

    new_secret_hash = ""
    rehook_error = ""
    raw_token_to_unhook = ""
    webhook_url = _public_webhook_url(probe_bot.id)
    if status_value == TelegramBot.Status.ACTIVE and probe_bot.encrypted_token and webhook_url:
        raw_token_to_hook = tg.decrypt_token(probe_bot.encrypted_token)
        if raw_token_to_hook:
            cand_plain, cand_hash = tg.generate_webhook_secret()
            wh_ok, _, wh_err = tg.set_webhook(raw_token_to_hook, webhook_url, secret_token=cand_plain)
            if wh_ok:
                new_secret_hash = cand_hash
            else:
                rehook_error = f"خطای ثبت وب‌هوک هنگام فعال‌سازی مجدد: {wh_err}"[:255]

    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").get(pk=reseller_id)
        bot = TelegramBot.objects.using("control").select_for_update().get(reseller=tenant)
        if status_value == TelegramBot.Status.ACTIVE and not bot.encrypted_token:
            raise Conflict("ابتدا توکن ربات باید توسط نماینده ثبت شود.")
        bot.status = status_value
        update_fields = ["status", "updated_at"]
        if status_value == TelegramBot.Status.ACTIVE:
            if new_secret_hash:
                bot.webhook_secret_hash = new_secret_hash
                bot.last_error = ""
                update_fields.extend(["webhook_secret_hash", "last_error"])
            elif rehook_error:
                bot.last_error = rehook_error
                update_fields.append("last_error")
        elif status_value == TelegramBot.Status.DISABLED and bot.encrypted_token:
            raw_token_to_unhook = tg.decrypt_token(bot.encrypted_token)
        bot.save(using="control", update_fields=update_fields)
        audit(actor, tenant, "bot.status_updated", fields=["status"], using="control")
        updates_count = TelegramUpdateLog.objects.using("control").filter(bot=bot).count()
    if raw_token_to_unhook and webhook_url:
        tg.delete_webhook(raw_token_to_unhook, drop_pending_updates=False)
    return bot, updates_count


def process_telegram_webhook(bot_id, secret_header, payload):
    from . import bot_handlers

    return bot_handlers.handle_webhook_update(bot_id, secret_header, payload)


def get_reports_summary(user, *, days: int = 30):
    reporting_tz = ZoneInfo("Asia/Tehran")
    today = timezone.localdate(timezone.now(), reporting_tz)
    first_day = today - timedelta(days=days - 1)
    start = datetime.combine(first_day, time.min, reporting_tz)
    end = datetime.combine(today + timedelta(days=1), time.min, reporting_tz)

    if user.is_superuser:
        require_admin(user)
        base_orders = PurchaseOrder.objects.using("control").select_related("reseller", "customer")
    else:
        require_permission(user, "reports.read")
        base_orders = PurchaseOrder.objects.filter(reseller_id=user.reseller_id).select_related(
            "reseller", "customer"
        )

    period_orders = base_orders.filter(created_at__gte=start, created_at__lt=end)
    succeeded = period_orders.filter(status=PurchaseOrder.Status.SUCCEEDED)
    failed = period_orders.filter(status=PurchaseOrder.Status.FAILED)
    unknown = period_orders.filter(status=PurchaseOrder.Status.UNKNOWN)

    agg = succeeded.aggregate(
        wholesale=Sum("wholesale_price_toman"),
        retail=Sum("retail_price_toman"),
        profit=Sum("profit_toman"),
    )
    total_wholesale = int(agg["wholesale"] or 0)
    total_retail = int(agg["retail"] or 0)
    total_profit = int(agg["profit"] or 0)
    margin_pct = round((total_profit / total_wholesale) * 100, 1) if total_wholesale > 0 else 0.0

    day_map = {
        (first_day + timedelta(days=i)).isoformat(): {
            "date": (first_day + timedelta(days=i)).isoformat(),
            "orders": 0,
            "wholesale_toman": 0,
            "retail_toman": 0,
            "profit_toman": 0,
        }
        for i in range(days)
    }
    daily_rows = (
        succeeded.annotate(day=TruncDate("created_at", tzinfo=reporting_tz))
        .values("day")
        .annotate(
            orders=Count("id"),
            wholesale_toman=Sum("wholesale_price_toman"),
            retail_toman=Sum("retail_price_toman"),
            profit_toman=Sum("profit_toman"),
        )
    )
    for row in daily_rows:
        key = row["day"].isoformat()
        if key in day_map:
            day_map[key].update(
                {
                    "orders": int(row["orders"] or 0),
                    "wholesale_toman": int(row["wholesale_toman"] or 0),
                    "retail_toman": int(row["retail_toman"] or 0),
                    "profit_toman": int(row["profit_toman"] or 0),
                }
            )

    per_plan = [
        {
            "plan_id": str(r["plan_id"]),
            "plan_title": r["plan_title"],
            "orders": int(r["orders"] or 0),
            "wholesale_toman": int(r["wholesale_toman"] or 0),
            "retail_toman": int(r["retail_toman"] or 0),
            "profit_toman": int(r["profit_toman"] or 0),
        }
        for r in (
            succeeded.values("plan_id", "plan_title")
            .annotate(
                orders=Count("id"),
                wholesale_toman=Sum("wholesale_price_toman"),
                retail_toman=Sum("retail_price_toman"),
                profit_toman=Sum("profit_toman"),
            )
            .order_by("-orders", "plan_title")[:15]
        )
    ]

    operational_errors = [
        {
            "id": str(o.id),
            "type": "order",
            "status": o.status,
            "title": o.plan_title,
            "reseller_name": o.reseller.name if o.reseller else "",
            "message": o.error_message
            or ("در انتظار بررسی دستی" if o.status == "unknown" else "خطای اجرای سفارش"),
            "created_at": o.created_at.isoformat(),
        }
        for o in period_orders.filter(
            status__in=[PurchaseOrder.Status.FAILED, PurchaseOrder.Status.UNKNOWN]
        ).order_by("-created_at")[:15]
    ]

    payload = {
        "period": {
            "days": days,
            "start_date": first_day.isoformat(),
            "end_date": today.isoformat(),
            "timezone": reporting_tz.key,
        },
        "orders": {
            "total": period_orders.count(),
            "succeeded": succeeded.count(),
            "failed": failed.count(),
            "unknown": unknown.count(),
        },
        "financial": {
            "wholesale_toman": total_wholesale,
            "retail_toman": total_retail,
            "profit_toman": total_profit,
            "profit_margin_percent": margin_pct,
            "currency": "IRT",
        },
        "daily_series": list(day_map.values()),
        "per_plan": per_plan,
        "operational_errors": operational_errors,
    }

    if user.is_superuser:
        resellers = list(Reseller.objects.using("control").filter(is_direct_admin=False).order_by("name"))
        balances = {
            acc.reseller_id: int(acc.balance)
            for acc in WalletAccount.objects.using("control").filter(
                currency="IRT", account_type=WalletAccount.AccountType.AVAILABLE
            )
        }
        per_reseller_agg = {
            row["reseller_id"]: row
            for row in succeeded.values("reseller_id").annotate(
                orders=Count("id"),
                wholesale_toman=Sum("wholesale_price_toman"),
                retail_toman=Sum("retail_price_toman"),
                profit_toman=Sum("profit_toman"),
            )
        }
        payload["per_reseller"] = [
            {
                "reseller_id": str(r.id),
                "reseller_name": r.name,
                "status": r.status,
                "wallet_available_toman": balances.get(r.id, 0),
                "low_balance_threshold_toman": int(r.low_balance_threshold_toman),
                "is_low_balance": balances.get(r.id, 0) < int(r.low_balance_threshold_toman),
                "orders": int((per_reseller_agg.get(r.id) or {}).get("orders") or 0),
                "wholesale_toman": int((per_reseller_agg.get(r.id) or {}).get("wholesale_toman") or 0),
                "retail_toman": int((per_reseller_agg.get(r.id) or {}).get("retail_toman") or 0),
                "profit_toman": int((per_reseller_agg.get(r.id) or {}).get("profit_toman") or 0),
            }
            for r in resellers
        ]
        payload["low_balance_alerts"] = [row for row in payload["per_reseller"] if row["is_low_balance"]]
        for bot in TelegramBot.objects.using("control").select_related("reseller").exclude(last_error=""):
            operational_errors.append(
                {
                    "id": str(bot.id),
                    "type": "telegram_bot",
                    "status": bot.status,
                    "title": f"ربات @{bot.bot_username or 'تنظیم‌نشده'}",
                    "reseller_name": bot.reseller.name,
                    "message": bot.last_error,
                    "created_at": bot.updated_at.isoformat(),
                }
            )
    else:
        tenant = Reseller.objects.get(pk=user.reseller_id)
        can_read_wallet = "wallet.read" in (tenant.permissions or [])
        wallet = get_reseller_wallet_summary(user.reseller_id, using="default") if can_read_wallet else None
        bot = TelegramBot.objects.filter(reseller_id=user.reseller_id).first()
        if bot and bot.last_error:
            operational_errors.append(
                {
                    "id": str(bot.id),
                    "type": "telegram_bot",
                    "status": bot.status,
                    "title": f"ربات @{bot.bot_username or 'تنظیم‌نشده'}",
                    "reseller_name": tenant.name,
                    "message": bot.last_error,
                    "created_at": bot.updated_at.isoformat(),
                }
            )
        payload["low_balance_alert"] = (
            {
                "is_low": wallet["available"] < int(tenant.low_balance_threshold_toman),
                "available_toman": wallet["available"],
                "threshold_toman": int(tenant.low_balance_threshold_toman),
            }
            if wallet is not None
            else None
        )

    return payload
