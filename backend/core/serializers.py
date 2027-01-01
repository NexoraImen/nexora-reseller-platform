from collections.abc import Mapping

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from drf_spectacular.utils import PolymorphicProxySerializer
from rest_framework import serializers

from .models import AuditLog, Customer, PurchaseOrder, Reseller, User, WalletJournal
from .policy import PERMISSIONS, PROFILES


class StrictSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if not isinstance(data, Mapping):
            return super().to_internal_value(data)
        unknown = set(data) - set(self.fields)
        if unknown:
            raise serializers.ValidationError({key: "فیلد مجاز نیست." for key in sorted(unknown)})
        return super().to_internal_value(data)


class CustomerInput(StrictSerializer):
    name = serializers.CharField(max_length=120)
    email = serializers.EmailField(required=False, allow_blank=True)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True)
    telegram_id = serializers.CharField(max_length=64, required=False, allow_blank=True)
    status = serializers.ChoiceField(choices=["active", "suspended"], required=False)
    expected_version = serializers.IntegerField(min_value=1, required=False, write_only=True)


class AdminCustomerCreateInput(StrictSerializer):
    name = serializers.CharField(max_length=120)
    email = serializers.EmailField(required=False, allow_blank=True)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True)
    telegram_id = serializers.CharField(max_length=64, required=False, allow_blank=True)
    status = serializers.CharField(required=False)
    reseller_id = serializers.UUIDField(required=False, allow_null=True)

    def validate_status(self, value):
        if value not in {"active", "suspended"}:
            raise serializers.ValidationError("وضعیت معتبر نیست.")
        return value


class CustomerOutput(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = [
            "id",
            "name",
            "email",
            "phone",
            "telegram_id",
            "status",
            "connectix_client_id",
            "connectix_username",
            "version",
            "created_at",
            "updated_at",
            "archived_at",
        ]


class ResellerInput(StrictSerializer):
    name = serializers.CharField(max_length=120)
    username = serializers.RegexField(r"^[a-zA-Z0-9_.-]{3,64}$", required=False)
    password = serializers.CharField(write_only=True, required=False, max_length=128, trim_whitespace=False)
    status = serializers.ChoiceField(choices=Reseller.Status, required=False)
    profile = serializers.ChoiceField(choices=[*PROFILES, "custom"], required=False)
    permissions = serializers.ListField(
        child=serializers.ChoiceField(choices=list(PERMISSIONS)), required=False, max_length=len(PERMISSIONS)
    )
    max_customers = serializers.IntegerField(min_value=0, max_value=100000, required=False)
    low_balance_threshold_toman = serializers.IntegerField(
        min_value=0, max_value=10_000_000_000, required=False
    )
    subscription_brand = serializers.CharField(max_length=64, required=False, allow_blank=True)
    subscription_template = serializers.ChoiceField(
        choices=Reseller.SubscriptionTemplate.choices, required=False
    )
    expected_version = serializers.IntegerField(min_value=1, required=False, write_only=True)

    def validate(self, attrs):
        if "password" in attrs:
            validate_new_password(attrs["password"], attrs.get("username", ""))
        if attrs.get("profile") == "custom" and "permissions" not in attrs:
            raise serializers.ValidationError({"permissions": "مجوزهای سفارشی را مشخص کنید."})
        return attrs


def validate_new_password(password, username=""):
    try:
        validate_password(password, User(username=username))
    except DjangoValidationError as exc:
        raise serializers.ValidationError({"password": list(exc.messages)}) from exc


class ResellerOutput(serializers.ModelSerializer):
    class Meta:
        model = Reseller
        fields = [
            "id",
            "name",
            "status",
            "permissions",
            "max_customers",
            "low_balance_threshold_toman",
            "subscription_brand",
            "subscription_template",
            "version",
            "created_at",
        ]


class SubscriptionFilterInput(StrictSerializer):
    enabled = serializers.BooleanField(required=False, default=False)
    mode = serializers.ChoiceField(choices=["all", "allow", "block"], required=False, default="all")
    countries = serializers.ListField(
        child=serializers.CharField(max_length=32), required=False, max_length=40, default=list
    )
    country_order = serializers.ListField(
        child=serializers.CharField(max_length=32), required=False, max_length=40, default=list
    )
    protocols = serializers.ListField(
        child=serializers.CharField(max_length=24), required=False, max_length=16, default=list
    )
    include_keywords = serializers.ListField(
        child=serializers.CharField(max_length=48), required=False, max_length=20, default=list
    )
    exclude_keywords = serializers.ListField(
        child=serializers.CharField(max_length=48), required=False, max_length=20, default=list
    )
    only_healthy = serializers.BooleanField(required=False, default=False)
    max_nodes = serializers.IntegerField(min_value=0, max_value=50, required=False, default=0)
    lock_resellers = serializers.BooleanField(required=False, default=False)
    remark_template = serializers.CharField(required=False, allow_blank=True, max_length=80, default="")
    country_names = serializers.DictField(
        child=serializers.CharField(max_length=64, allow_blank=True), required=False, default=dict
    )
    guard_enabled = serializers.BooleanField(required=False, default=False)
    guard_hwid_enabled = serializers.BooleanField(required=False, default=True)
    guard_ip_lock_enabled = serializers.BooleanField(required=False, default=True)
    guard_ip_match_mode = serializers.ChoiceField(
        choices=["exact", "subnet24"], required=False, default="exact"
    )
    guard_auto_suspend_on_violation = serializers.BooleanField(required=False, default=False)
    guard_default_max_devices = serializers.IntegerField(min_value=1, max_value=20, required=False, default=1)
    guard_happ_only = serializers.BooleanField(required=False, default=False)
    happ_hide_settings = serializers.BooleanField(required=False, default=True)
    happ_announce = serializers.CharField(required=False, allow_blank=True, max_length=180, default="")
    public_sub_base_url = serializers.CharField(required=False, allow_blank=True, max_length=180, default="")


class CustomerSubGuardConfigInput(StrictSerializer):
    guard_enabled = serializers.BooleanField()
    guard_hwid_enabled = serializers.BooleanField(required=False, default=True)
    guard_ip_lock_enabled = serializers.BooleanField(required=False, default=True)
    guard_ip_match_mode = serializers.ChoiceField(
        choices=["exact", "subnet24"], required=False, default="exact"
    )
    guard_auto_suspend_on_violation = serializers.BooleanField(required=False, default=False)
    guard_happ_only = serializers.BooleanField(required=False, default=False)


class CustomerSubGuardUpdateInput(StrictSerializer):
    action = serializers.ChoiceField(
        choices=[
            "reset_all",
            "unlock",
            "lock",
            "set_limit",
            "update_config",
            "inherit_default",
            "remove_device",
            "toggle_device_block",
        ]
    )
    max_sub_devices = serializers.IntegerField(min_value=1, max_value=20, required=False, allow_null=True)
    device_id = serializers.UUIDField(required=False, allow_null=True)
    sub_guard_config = CustomerSubGuardConfigInput(required=False)


class SubscriptionBrandingInput(StrictSerializer):
    subscription_brand = serializers.CharField(max_length=64, required=False, allow_blank=True)
    subscription_template = serializers.ChoiceField(
        choices=Reseller.SubscriptionTemplate.choices, required=False
    )
    subscription_filter = SubscriptionFilterInput(required=False)


class SubscriptionNodeScanInput(StrictSerializer):
    probe_health = serializers.BooleanField(required=False, default=True)
    force_refresh = serializers.BooleanField(required=False, default=False)
    customer_id = serializers.UUIDField(required=False, allow_null=True)


class LoginInput(StrictSerializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(max_length=128, trim_whitespace=False)


class VersionInput(StrictSerializer):
    expected_version = serializers.IntegerField(min_value=1)


class PasswordInput(VersionInput):
    password = serializers.CharField(max_length=128, trim_whitespace=False, write_only=True)


class AuditOutput(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = ["id", "reseller_id", "customer_id", "action", "changed_fields", "created_at"]


class MeOutput(serializers.Serializer):
    username = serializers.CharField()
    role = serializers.ChoiceField(choices=["admin", "reseller"])
    reseller = ResellerOutput(allow_null=True)
    permission_registry = serializers.DictField(child=serializers.CharField())
    profiles = serializers.DictField(child=serializers.ListField(child=serializers.CharField()))


class DashboardPeriod(serializers.Serializer):
    days = serializers.ChoiceField(choices=[7, 30, 90])
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    timezone = serializers.CharField()


class DashboardGrowthPoint(serializers.Serializer):
    date = serializers.DateField()
    customers = serializers.IntegerField()
    resellers = serializers.IntegerField(required=False)


class DashboardOutput(serializers.Serializer):
    resellers = serializers.IntegerField(required=False)
    active_resellers = serializers.IntegerField(required=False)
    customers = serializers.IntegerField()
    customers_active = serializers.IntegerField()
    period = DashboardPeriod()
    growth = DashboardGrowthPoint(many=True)
    recent_records = PolymorphicProxySerializer(
        component_name="DashboardRecord",
        serializers=[ResellerOutput, CustomerOutput],
        resource_type_field_name=None,
        many=True,
    )
    recent_activities = AuditOutput(many=True, required=False)
    connectix = serializers.DictField()
    wallet = serializers.JSONField(allow_null=True)
    subscriptions = serializers.JSONField(allow_null=True)


class WalletAdjustmentInput(StrictSerializer):
    direction = serializers.ChoiceField(choices=["credit", "debit"])
    amount = serializers.IntegerField(min_value=1, max_value=10_000_000_000)
    reason = serializers.CharField(min_length=2, max_length=255)
    reference = serializers.CharField(min_length=2, max_length=120)


class WalletJournalOutput(serializers.ModelSerializer):
    amount = serializers.SerializerMethodField()
    direction = serializers.SerializerMethodField()

    class Meta:
        model = WalletJournal
        fields = [
            "id",
            "reseller_id",
            "event_type",
            "direction",
            "amount",
            "currency",
            "reference",
            "reason",
            "created_at",
        ]

    def get_amount(self, obj) -> int:
        entries = list(obj.entries.all())
        return int(entries[0].amount) if entries else 0

    def get_direction(self, obj) -> str:
        return (
            "credit"
            if obj.event_type
            in {
                WalletJournal.EventType.ADMIN_CREDIT,
                WalletJournal.EventType.PURCHASE_RELEASE,
                WalletJournal.EventType.REFUND_CREDIT,
            }
            else "debit"
        )


class ConnectixLinkInput(StrictSerializer):
    reseller_id = serializers.UUIDField(required=False)
    customer_id = serializers.UUIDField(required=False)
    connectix_client_id = serializers.UUIDField()
    connectix_username = serializers.CharField(required=False, allow_blank=True, max_length=150)
    name = serializers.CharField(required=False, allow_blank=True, max_length=120)


class ConnectixUnlinkInput(VersionInput):
    customer_id = serializers.UUIDField()


class ProvisionOrderInput(StrictSerializer):
    operation = serializers.ChoiceField(choices=["create_client", "add_plan"])
    plan_id = serializers.UUIDField()
    idempotency_key = serializers.CharField(min_length=4, max_length=120)
    customer_id = serializers.UUIDField(required=False)
    customer_name = serializers.CharField(required=False, allow_blank=True, max_length=120)
    vpn_password = serializers.CharField(
        required=False, allow_blank=True, max_length=8, trim_whitespace=False
    )
    phone = serializers.CharField(required=False, allow_blank=True, max_length=32)
    email = serializers.EmailField(required=False, allow_blank=True)
    telegram_id = serializers.CharField(required=False, allow_blank=True, max_length=64)
    enable_plan_after_first_login = serializers.BooleanField(required=False)
    is_child_protection_enabled = serializers.BooleanField(required=False)
    extra_users_count = serializers.IntegerField(min_value=0, max_value=10, required=False, default=0)
    max_sub_devices = serializers.IntegerField(min_value=1, max_value=20, required=False, allow_null=True)
    sub_guard_config = CustomerSubGuardConfigInput(required=False)
    replace_existing = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if attrs.get("replace_existing"):
            if attrs["operation"] != "create_client" or not attrs.get("customer_id"):
                raise serializers.ValidationError(
                    {
                        "replace_existing": "جایگزینی اشتراک فقط برای ساخت ساب جدید روی یک مشتری موجود مجاز است."
                    }
                )
        if attrs["operation"] == "create_client":
            pwd = attrs.get("vpn_password", "")
            if len(pwd) < 5 or len(pwd) > 8:
                raise serializers.ValidationError(
                    {"vpn_password": "گذرواژهٔ اشتراک باید بین ۵ تا ۸ نویسه باشد."}
                )
        elif not attrs.get("customer_id"):
            raise serializers.ValidationError({"customer_id": "انتخاب مشتری برای افزودن پلن الزامی است."})
        return attrs


class OrderResolveInput(StrictSerializer):
    outcome = serializers.ChoiceField(choices=["succeeded", "failed"])
    connectix_client_id = serializers.UUIDField(required=False)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=255)


class CustomerConnectixToggleInput(StrictSerializer):
    is_active = serializers.BooleanField()


class CustomerConnectixExtendInput(StrictSerializer):
    client_plan_id = serializers.UUIDField()
    extend_days = serializers.IntegerField(min_value=1, max_value=100)


class CustomerConnectixDeletePlanInput(StrictSerializer):
    client_plan_id = serializers.UUIDField()


class CustomerServiceUpdateInput(StrictSerializer):
    password = serializers.CharField(required=False, allow_blank=True, max_length=12, trim_whitespace=False)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)
    is_child_protection_enabled = serializers.BooleanField(required=False)

    def validate_password(self, value):
        if value and len(value) < 5:
            raise serializers.ValidationError("گذرواژهٔ اشتراک باید حداقل ۵ نویسه باشد.")
        return value


class PurchaseOrderOutput(serializers.ModelSerializer):
    customer_name = serializers.SerializerMethodField()
    reseller_name = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseOrder
        fields = [
            "id",
            "reseller_id",
            "reseller_name",
            "customer_id",
            "customer_name",
            "operation",
            "status",
            "plan_id",
            "plan_title",
            "amount_toman",
            "wholesale_price_toman",
            "retail_price_toman",
            "profit_toman",
            "extra_users_count",
            "extra_user_surcharge_toman",
            "currency",
            "idempotency_key",
            "connectix_client_id",
            "upstream_status_code",
            "error_message",
            "dispatched_at",
            "resolved_at",
            "created_at",
        ]

    def get_customer_name(self, obj) -> str | None:
        return obj.customer.name if obj.customer_id and obj.customer else None

    def get_reseller_name(self, obj) -> str | None:
        return obj.reseller.name if obj.reseller_id and obj.reseller else None


class PlanPolicyItemInput(StrictSerializer):
    plan_id = serializers.UUIDField()
    enabled = serializers.BooleanField()
    reseller_price_toman = serializers.IntegerField(min_value=0, max_value=10_000_000_000)
    retail_price_toman = serializers.IntegerField(min_value=0, max_value=10_000_000_000)
    extra_user_retail_price_toman = serializers.IntegerField(
        min_value=0, max_value=10_000_000_000, required=False
    )
    allow_below_wholesale = serializers.BooleanField(required=False, default=False)
    custom_title = serializers.CharField(required=False, allow_blank=True, max_length=160)


class PlanPolicyBatchInput(StrictSerializer):
    plans = PlanPolicyItemInput(many=True, max_length=100)


class ResellerRetailPriceItemInput(StrictSerializer):
    plan_id = serializers.UUIDField()
    retail_price_toman = serializers.IntegerField(min_value=0, max_value=10_000_000_000)
    extra_user_retail_price_toman = serializers.IntegerField(
        min_value=0, max_value=10_000_000_000, required=False
    )


class ResellerRetailPriceBatchInput(StrictSerializer):
    plans = ResellerRetailPriceItemInput(many=True, max_length=100)


class AdminPlanRuleInput(StrictSerializer):
    category_name = serializers.CharField(required=False, allow_blank=True, max_length=80)
    custom_title = serializers.CharField(required=False, allow_blank=True, max_length=160)
    enabled = serializers.BooleanField(required=False)
    restricted_to_assigned = serializers.BooleanField(required=False)
    allow_below_wholesale = serializers.BooleanField(required=False)
    default_wholesale_price_toman = serializers.IntegerField(
        min_value=0, max_value=10_000_000_000, required=False, allow_null=True
    )
    extra_user_wholesale_price_toman = serializers.IntegerField(
        min_value=0, max_value=10_000_000_000, required=False
    )
    assigned_reseller_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, max_length=200
    )
    upstream_sell_price = serializers.IntegerField(min_value=1, max_value=10_000_000_000, required=False)
    upstream_net_profit = serializers.IntegerField(min_value=1, max_value=10_000_000_000, required=False)


class AdminPlanCreateInput(StrictSerializer):
    group_id = serializers.UUIDField()
    count_of_devices = serializers.IntegerField(min_value=1, max_value=4)
    credit_time_id = serializers.IntegerField(min_value=1)
    is_unlimited = serializers.BooleanField(required=False, default=False)
    traffic_amount = serializers.FloatField(min_value=0, required=False, allow_null=True)
    include_gift_days = serializers.BooleanField(required=False, default=False)
    net_profit = serializers.IntegerField(min_value=1, max_value=10_000_000_000)
    sell_price = serializers.IntegerField(min_value=1, max_value=10_000_000_000)
    seller_persian_title = serializers.CharField(required=False, allow_blank=True, max_length=50)
    seller_english_title = serializers.CharField(required=False, allow_blank=True, max_length=50)
    category_name = serializers.CharField(required=False, allow_blank=True, max_length=80)
    restricted_to_assigned = serializers.BooleanField(required=False, default=False)
    allow_below_wholesale = serializers.BooleanField(required=False, default=False)
    assigned_reseller_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, max_length=200
    )


class AdminPlanCheckPriceInput(StrictSerializer):
    group_id = serializers.UUIDField()
    count_of_devices = serializers.IntegerField(min_value=1, max_value=4)
    credit_time_id = serializers.IntegerField(min_value=1)
    is_unlimited = serializers.BooleanField(required=False, default=False)
    traffic_amount = serializers.FloatField(min_value=0, required=False, allow_null=True)
    include_gift_days = serializers.BooleanField(required=False, default=False)


class BotConfigInput(StrictSerializer):
    bot_token = serializers.CharField(required=False, allow_blank=True, max_length=128, trim_whitespace=True)
    welcome_message = serializers.CharField(required=False, allow_blank=True, max_length=1000)
    support_username = serializers.CharField(required=False, allow_blank=True, max_length=64)
    owner_telegram_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    ui_config = serializers.JSONField(required=False)

    def validate_bot_token(self, value: str) -> str:
        from . import telegram as tg

        clean = str(value or "").strip()
        if clean and not tg.is_valid_bot_token(clean):
            raise serializers.ValidationError("فرمت توکن ربات تلگرام نامعتبر است.")
        return clean

    def validate_support_username(self, value: str) -> str:
        import re

        clean = str(value or "").strip().lstrip("@")
        if not clean:
            return ""
        if not re.fullmatch(r"[A-Za-z0-9_]{3,64}", clean):
            raise serializers.ValidationError(
                "شناسهٔ پشتیبانی باید ۳ تا ۶۴ نویسه شامل حروف انگلیسی، عدد یا _ باشد."
            )
        return clean


class BotStatusInput(StrictSerializer):
    status = serializers.ChoiceField(choices=["active", "disabled"])
