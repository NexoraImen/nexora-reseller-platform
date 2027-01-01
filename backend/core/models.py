import uuid

from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models.functions import Lower
from django.utils.crypto import salted_hmac


class Reseller(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active", "فعال"
        SUSPENDED = "suspended", "تعلیق‌شده"
        INACTIVE = "inactive", "غیرفعال"

    class SubscriptionTemplate(models.TextChoices):
        OBSIDIAN_ORB = "obsidian-orb", "گوی ابسیدین"
        AURORA_RIBBON = "aurora-ribbon", "شفق قطبی"
        CYBER_TUNNEL = "cyber-tunnel", "تونل نوری"
        PORCELAIN_PRISM = "porcelain-prism", "منشور روشن"
        SOLAR_RING = "solar-ring", "مدار طلایی"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120)
    status = models.CharField(max_length=16, choices=Status, default=Status.ACTIVE)
    permissions = models.JSONField(default=list)
    max_customers = models.PositiveIntegerField(default=100)
    low_balance_threshold_toman = models.BigIntegerField(default=200000)
    subscription_brand = models.CharField(max_length=64, blank=True, default="")
    subscription_template = models.CharField(
        max_length=32,
        choices=SubscriptionTemplate,
        default=SubscriptionTemplate.OBSIDIAN_ORB,
    )
    subscription_filter = models.JSONField(default=dict, blank=True)
    is_direct_admin = models.BooleanField(default=False)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(max_customers__lte=100000), name="reseller_customer_limit_bound"
            ),
            models.CheckConstraint(
                condition=models.Q(low_balance_threshold_toman__gte=0),
                name="reseller_low_balance_nonnegative",
            ),
            models.UniqueConstraint(
                fields=["is_direct_admin"],
                condition=models.Q(is_direct_admin=True),
                name="reseller_single_direct_admin",
            ),
        ]
        indexes = [models.Index(fields=["is_direct_admin"])]


class User(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, null=True, blank=True, on_delete=models.PROTECT)
    session_version = models.PositiveIntegerField(default=1)

    def _get_session_auth_hash(self, secret=None):
        return salted_hmac(
            "core.User.session", f"{self.password}:{self.session_version}", secret=secret, algorithm="sha256"
        ).hexdigest()

    class Meta:
        constraints = [
            models.UniqueConstraint(Lower("username"), name="user_username_case_insensitive"),
            models.CheckConstraint(
                condition=(
                    models.Q(is_superuser=True, reseller__isnull=True)
                    | models.Q(is_superuser=False, reseller__isnull=False)
                ),
                name="user_role_matches_tenant",
            ),
        ]


class Customer(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active", "فعال"
        SUSPENDED = "suspended", "تعلیق‌شده"
        ARCHIVED = "archived", "بایگانی‌شده"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    name = models.CharField(max_length=120)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=32, blank=True)
    telegram_id = models.CharField(max_length=64, blank=True)
    connectix_client_id = models.UUIDField(null=True, blank=True, unique=True)
    connectix_username = models.CharField(max_length=150, blank=True)
    subscription_token = models.CharField(max_length=64, unique=True, null=True, blank=True)
    upstream_subscription_url = models.TextField(blank=True, default="")
    max_sub_devices = models.PositiveSmallIntegerField(null=True, blank=True)
    sub_guard_locked = models.BooleanField(default=False)
    sub_guard_config = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=16, choices=Status, default=Status.ACTIVE)
    version = models.PositiveIntegerField(default=1)
    archived_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["reseller", "id"], name="customer_tenant_identity"),
            models.CheckConstraint(
                condition=(
                    models.Q(max_sub_devices__isnull=True)
                    | models.Q(max_sub_devices__gte=1, max_sub_devices__lte=20)
                ),
                name="customer_max_sub_devices_bound",
            ),
        ]
        indexes = [
            models.Index(fields=["reseller", "status", "-created_at"]),
            models.Index(fields=["reseller", "telegram_id"]),
            models.Index(fields=["-created_at"]),
        ]


class AuditLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.PROTECT)
    actor = models.ForeignKey(User, on_delete=models.PROTECT)
    action = models.CharField(max_length=60)
    changed_fields = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["reseller", "-created_at"]),
            models.Index(fields=["-created_at"]),
            models.Index(fields=["customer", "-created_at"]),
        ]


class LoginAttempt(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    count = models.PositiveIntegerField(default=0)
    window_start = models.DateTimeField()


class WalletAccount(models.Model):
    class AccountType(models.TextChoices):
        AVAILABLE = "available", "موجودی قابل استفاده"
        HELD = "held", "موجودی رزروشده"
        FUNDING_CONTROL = "funding_control", "کنترل واریز و تعدیل"
        SERVICE_CLEARING = "service_clearing", "تسویه سرویس"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    account_type = models.CharField(max_length=24, choices=AccountType)
    currency = models.CharField(max_length=8, default="IRT")
    balance = models.BigIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["reseller", "account_type", "currency"],
                name="wallet_account_unique_scope",
            ),
            models.UniqueConstraint(
                fields=["reseller", "id"],
                name="wallet_account_tenant_identity",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(account_type__in=["funding_control", "service_clearing"])
                    | models.Q(balance__gte=0)
                ),
                name="wallet_liability_nonnegative",
            ),
        ]


class WalletJournal(models.Model):
    class EventType(models.TextChoices):
        ADMIN_CREDIT = "admin_credit", "شارژ توسط مدیر"
        MANUAL_DEBIT = "manual_debit", "کسر دستی توسط مدیر"
        PURCHASE_RESERVE = "purchase_reserve", "رزرو خرید"
        PURCHASE_CAPTURE = "purchase_capture", "تسویه قطعی خرید"
        PURCHASE_RELEASE = "purchase_release", "آزادسازی رزرو"
        REFUND_CREDIT = "refund_credit", "بازگشت وجه"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    actor = models.ForeignKey(User, on_delete=models.PROTECT)
    event_type = models.CharField(max_length=32, choices=EventType)
    currency = models.CharField(max_length=8, default="IRT")
    reference = models.CharField(max_length=120)
    reason = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["reseller", "reference"],
                name="wallet_journal_unique_reference",
            ),
            models.UniqueConstraint(
                fields=["reseller", "id"],
                name="wallet_journal_tenant_identity",
            ),
        ]
        indexes = [
            models.Index(fields=["reseller", "-created_at"]),
            models.Index(fields=["-created_at"]),
        ]


class WalletEntry(models.Model):
    class Direction(models.TextChoices):
        DEBIT = "debit", "بدهکار"
        CREDIT = "credit", "بستانکار"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    journal = models.ForeignKey(WalletJournal, on_delete=models.PROTECT, related_name="entries")
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    account = models.ForeignKey(WalletAccount, on_delete=models.PROTECT)
    direction = models.CharField(max_length=8, choices=Direction)
    amount = models.BigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="wallet_entry_positive_amount")
        ]
        indexes = [models.Index(fields=["reseller", "-created_at"])]


class PurchaseOrder(models.Model):
    class Operation(models.TextChoices):
        CREATE_CLIENT = "create_client", "ساخت کاربر و پلن"
        ADD_PLAN = "add_plan", "افزودن پلن"

    class Status(models.TextChoices):
        RESERVED = "reserved", "رزروشده"
        DISPATCHING = "dispatching", "در حال ارسال"
        SUCCEEDED = "succeeded", "تکمیل‌شده"
        FAILED = "failed", "ناموفق"
        UNKNOWN = "unknown", "نیازمند بررسی دستی"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    actor = models.ForeignKey(User, on_delete=models.PROTECT)
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.PROTECT)
    operation = models.CharField(max_length=24, choices=Operation)
    status = models.CharField(max_length=16, choices=Status, default=Status.RESERVED)
    plan_id = models.UUIDField()
    plan_title = models.CharField(max_length=160)
    amount_toman = models.BigIntegerField()
    wholesale_price_toman = models.BigIntegerField(default=0)
    retail_price_toman = models.BigIntegerField(default=0)
    profit_toman = models.BigIntegerField(default=0)
    extra_users_count = models.PositiveSmallIntegerField(default=0)
    extra_user_surcharge_toman = models.BigIntegerField(default=0)
    currency = models.CharField(max_length=8, default="IRT")
    idempotency_key = models.CharField(max_length=120)
    request_fingerprint = models.CharField(max_length=64)
    connectix_client_id = models.UUIDField(null=True, blank=True)
    reserve_journal = models.ForeignKey(
        WalletJournal, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    settlement_journal = models.ForeignKey(
        WalletJournal, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    upstream_status_code = models.IntegerField(null=True, blank=True)
    error_message = models.CharField(max_length=255, blank=True)
    dispatched_at = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["reseller", "idempotency_key"], name="purchase_order_idempotency"
            ),
            models.CheckConstraint(
                condition=models.Q(amount_toman__gte=0), name="purchase_order_nonnegative"
            ),
            models.CheckConstraint(
                condition=models.Q(wholesale_price_toman__gte=0), name="purchase_order_wholesale_nonnegative"
            ),
            models.CheckConstraint(
                condition=models.Q(retail_price_toman__gte=0), name="purchase_order_retail_nonnegative"
            ),
            models.CheckConstraint(
                condition=models.Q(extra_users_count__lte=20), name="purchase_order_extra_users_bound"
            ),
            models.CheckConstraint(
                condition=models.Q(extra_user_surcharge_toman__gte=0),
                name="purchase_order_extra_surcharge_nonnegative",
            ),
        ]
        indexes = [
            models.Index(fields=["reseller", "-created_at"]),
            models.Index(fields=["status", "-created_at"]),
            models.Index(fields=["reseller", "status", "-created_at"]),
            models.Index(fields=["customer", "-created_at"]),
            models.Index(fields=["connectix_client_id"]),
        ]


class PlanRule(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    plan_id = models.UUIDField(unique=True)
    category_name = models.CharField(max_length=80, blank=True)
    custom_title = models.CharField(max_length=160, blank=True)
    enabled = models.BooleanField(default=True)
    restricted_to_assigned = models.BooleanField(default=False)
    allow_below_wholesale = models.BooleanField(default=False)
    default_wholesale_price_toman = models.BigIntegerField(null=True, blank=True)
    extra_user_wholesale_price_toman = models.BigIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(default_wholesale_price_toman__isnull=True)
                    | models.Q(default_wholesale_price_toman__gte=0)
                ),
                name="plan_rule_wholesale_nonnegative",
            ),
            models.CheckConstraint(
                condition=models.Q(extra_user_wholesale_price_toman__gte=0),
                name="plan_rule_extra_user_nonnegative",
            ),
        ]


class ResellerPlanPolicy(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    plan_id = models.UUIDField()
    enabled = models.BooleanField(default=True)
    reseller_price_toman = models.BigIntegerField()
    retail_price_toman = models.BigIntegerField()
    extra_user_retail_price_toman = models.BigIntegerField(default=0)
    allow_below_wholesale = models.BooleanField(default=False)
    custom_title = models.CharField(max_length=160, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["reseller", "plan_id"], name="reseller_plan_policy_unique"),
            models.CheckConstraint(
                condition=models.Q(reseller_price_toman__gte=0, retail_price_toman__gte=0),
                name="plan_policy_nonnegative_prices",
            ),
            models.CheckConstraint(
                condition=models.Q(extra_user_retail_price_toman__gte=0),
                name="plan_policy_extra_user_nonnegative",
            ),
        ]
        indexes = [models.Index(fields=["reseller", "enabled"])]


class PlanPriceHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, null=True, blank=True, on_delete=models.PROTECT)
    actor = models.ForeignKey(User, on_delete=models.PROTECT)
    plan_id = models.UUIDField()
    plan_title = models.CharField(max_length=160, blank=True)
    change_source = models.CharField(max_length=32)
    old_reseller_price_toman = models.BigIntegerField(null=True, blank=True)
    new_reseller_price_toman = models.BigIntegerField(null=True, blank=True)
    old_retail_price_toman = models.BigIntegerField(null=True, blank=True)
    new_retail_price_toman = models.BigIntegerField(null=True, blank=True)
    old_enabled = models.BooleanField(null=True, blank=True)
    new_enabled = models.BooleanField(null=True, blank=True)
    note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["plan_id", "-created_at"]),
            models.Index(fields=["reseller", "-created_at"]),
        ]


class TelegramBot(models.Model):
    class Status(models.TextChoices):
        UNCONFIGURED = "unconfigured", "تنظیم‌نشده"
        ACTIVE = "active", "فعال"
        DISABLED = "disabled", "غیرفعال"
        ERROR = "error", "خطا"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.OneToOneField(Reseller, on_delete=models.PROTECT, related_name="telegram_bot")
    status = models.CharField(max_length=16, choices=Status, default=Status.UNCONFIGURED)
    encrypted_token = models.TextField(blank=True)
    token_hint = models.CharField(max_length=16, blank=True)
    webhook_secret_hash = models.CharField(max_length=64, blank=True)
    bot_id = models.BigIntegerField(null=True, blank=True)
    bot_username = models.CharField(max_length=64, blank=True)
    bot_first_name = models.CharField(max_length=120, blank=True)
    owner_telegram_id = models.BigIntegerField(null=True, blank=True)
    pairing_code_hash = models.CharField(max_length=64, blank=True)
    pairing_code_expires_at = models.DateTimeField(null=True, blank=True)
    pairing_failed_attempts = models.PositiveSmallIntegerField(default=0)
    welcome_message = models.TextField(
        blank=True,
        default="به ربات فروش خوش آمدید! برای مشاهدهٔ طرح‌ها /plans و برای پشتیبانی /support را ارسال کنید.",
    )
    support_username = models.CharField(max_length=64, blank=True)
    ui_config = models.JSONField(default=dict, blank=True)
    last_checked_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["reseller", "id"], name="telegram_bot_tenant_identity"),
            models.UniqueConstraint(
                fields=["bot_id"],
                condition=models.Q(bot_id__isnull=False),
                name="telegram_bot_unique_bot_id",
            ),
        ]


class TelegramUpdateLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    bot = models.ForeignKey(TelegramBot, on_delete=models.PROTECT)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    update_id = models.BigIntegerField()
    chat_id = models.BigIntegerField(null=True, blank=True)
    command = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["bot", "update_id"], name="telegram_unique_update_id"),
        ]
        indexes = [models.Index(fields=["reseller", "-created_at"])]


class TelegramConversationState(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    bot = models.ForeignKey(TelegramBot, on_delete=models.CASCADE)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    chat_id = models.BigIntegerField()
    step = models.CharField(max_length=48, blank=True)
    payload = models.JSONField(default=dict)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["bot", "chat_id"], name="telegram_unique_chat_state"),
        ]
        indexes = [models.Index(fields=["reseller", "chat_id"])]


class WalletRechargeRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار بررسی"
        APPROVED = "approved", "تأییدشده"
        REJECTED = "rejected", "ردشده"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    requested_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="recharge_requests")
    amount_toman = models.BigIntegerField()
    reference = models.CharField(max_length=100)
    note = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=16, choices=Status, default=Status.PENDING)
    reviewed_by = models.ForeignKey(
        User, null=True, on_delete=models.PROTECT, related_name="reviewed_recharges"
    )
    review_note = models.CharField(max_length=255, blank=True)
    journal = models.OneToOneField(WalletJournal, null=True, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["reseller", "reference"], name="recharge_unique_reference"),
            models.CheckConstraint(
                condition=models.Q(amount_toman__gt=0, amount_toman__lte=10_000_000_000),
                name="recharge_amount_bound",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(
                        status="pending",
                        reviewed_by__isnull=True,
                        reviewed_at__isnull=True,
                        journal__isnull=True,
                    )
                    | models.Q(
                        status="approved",
                        reviewed_by__isnull=False,
                        reviewed_at__isnull=False,
                        journal__isnull=False,
                    )
                    | models.Q(
                        status="rejected",
                        reviewed_by__isnull=False,
                        reviewed_at__isnull=False,
                        journal__isnull=True,
                    )
                ),
                name="recharge_review_consistent",
            ),
        ]
        indexes = [
            models.Index(fields=["reseller", "status", "-created_at"]),
            models.Index(fields=["status", "-created_at"]),
        ]


class CustomerSubDevice(models.Model):
    class LockType(models.TextChoices):
        HWID = "hwid", "شناسه سخت‌افزاری (HWID)"
        IP = "ip", "نشانی IP"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="sub_devices")
    lock_type = models.CharField(max_length=8, choices=LockType)
    identifier = models.CharField(max_length=128)
    last_ip = models.CharField(max_length=64, blank=True, default="")
    app_name = models.CharField(max_length=64, blank=True, default="")
    device_os = models.CharField(max_length=64, blank=True, default="")
    device_model = models.CharField(max_length=96, blank=True, default="")
    user_agent = models.CharField(max_length=160, blank=True, default="")
    hit_count = models.PositiveIntegerField(default=1)
    is_blocked = models.BooleanField(default=False)
    first_seen_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["customer", "lock_type", "identifier"],
                name="customer_sub_device_unique_id",
            )
        ]
        indexes = [
            models.Index(fields=["reseller", "customer", "-last_seen_at"]),
            models.Index(fields=["customer", "-last_seen_at"]),
        ]


class CustomerSubAccessLog(models.Model):
    class Action(models.TextChoices):
        REGISTERED = "registered", "ثبت دستگاه/IP جدید"
        ALLOWED = "allowed", "دسترسی مجاز"
        BLOCKED_LOCKED = "blocked_locked", "مسدود (اشتراک قفل‌شده)"
        BLOCKED_HWID_LIMIT = "blocked_hwid_limit", "مسدود (سقف دستگاه HWID)"
        BLOCKED_IP_LIMIT = "blocked_ip_limit", "مسدود (ورود با IP غیرمجاز)"
        BLOCKED_HAPP_ONLY = "blocked_happ_only", "مسدود (الزام اپلیکیشن Happ)"
        BLOCKED_MANUAL = "blocked_manual", "مسدود دستی"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reseller = models.ForeignKey(Reseller, on_delete=models.PROTECT)
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="sub_access_logs")
    client_ip = models.CharField(max_length=64, blank=True, default="")
    hwid = models.CharField(max_length=128, blank=True, default="")
    app_name = models.CharField(max_length=64, blank=True, default="")
    device_os = models.CharField(max_length=64, blank=True, default="")
    device_model = models.CharField(max_length=96, blank=True, default="")
    action = models.CharField(max_length=32, choices=Action)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["reseller", "customer", "-created_at"]),
            models.Index(fields=["customer", "-created_at"]),
        ]
