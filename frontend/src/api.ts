export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields: unknown = null,
  ) {
    super(message);
  }
}

let csrfToken = "";
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  if (method !== "GET") {
    const csrfResponse = await fetch("/api/v1/auth/csrf", {
      credentials: "same-origin",
      signal,
    });
    if (!csrfResponse.ok)
      throw new ApiError(
        csrfResponse.status,
        "نشست فرم دریافت نشد؛ دوباره تلاش کنید.",
      );
    let csrfPayload: { data?: { csrf_token?: string } } | null = null;
    try {
      csrfPayload = (await csrfResponse.json()) as {
        data?: { csrf_token?: string };
      };
    } catch {
      throw new ApiError(
        csrfResponse.status,
        "پاسخ سرور برای نشست فرم معتبر نیست؛ دوباره تلاش کنید.",
      );
    }
    csrfToken = csrfPayload?.data?.csrf_token ?? "";
  }
  const response = await fetch(`/api/v1${path}`, {
    method,
    credentials: "same-origin",
    signal,
    headers: {
      "Content-Type": "application/json",
      ...(method !== "GET" ? { "X-CSRFToken": csrfToken } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let payload: {
    error?: { message_fa?: string; fields?: unknown };
  } | null = null;
  if (response.status !== 204) {
    try {
      payload = await response.json();
    } catch {
      throw new ApiError(
        response.status,
        response.status >= 500
          ? "سرور موقتاً در دسترس نیست؛ کمی بعد دوباره تلاش کنید."
          : "پاسخ سرور قابل خواندن نیست؛ دوباره تلاش کنید.",
      );
    }
  }
  if (!response.ok)
    throw new ApiError(
      response.status,
      payload?.error?.message_fa || "درخواست انجام نشد؛ دوباره تلاش کنید.",
      payload?.error?.fields,
    );
  return payload as T;
}

export type Reseller = {
  id: string;
  name: string;
  status: string;
  permissions: string[];
  max_customers: number;
  low_balance_threshold_toman?: number;
  subscription_brand?: string;
  subscription_template?: string;
  version: number;
  created_at: string;
};
export type SubscriptionFilterConfig = {
  enabled: boolean;
  mode: "all" | "allow" | "block";
  countries: string[];
  country_order: string[];
  protocols: string[];
  include_keywords: string[];
  exclude_keywords: string[];
  only_healthy: boolean;
  max_nodes: number;
  lock_resellers?: boolean;
  remark_template?: string;
  country_names?: Record<string, string>;
  guard_enabled?: boolean;
  guard_hwid_enabled?: boolean;
  guard_ip_lock_enabled?: boolean;
  guard_ip_match_mode?: "exact" | "subnet24";
  guard_auto_suspend_on_violation?: boolean;
  guard_default_max_devices?: number;
  guard_happ_only?: boolean;
  happ_hide_settings?: boolean;
  happ_announce?: string;
  public_sub_base_url?: string;
};
export type CustomerSubDeviceItem = {
  id: string;
  lock_type: "hwid" | "ip";
  identifier: string;
  last_ip: string;
  app_name: string;
  device_os: string;
  device_model: string;
  hit_count: number;
  is_blocked: boolean;
  first_seen_at: string;
  last_seen_at: string;
};
export type CustomerSubAccessLogItem = {
  id: string;
  client_ip: string;
  hwid: string;
  app_name: string;
  device_os: string;
  device_model: string;
  action:
    | "registered"
    | "allowed"
    | "blocked_locked"
    | "blocked_hwid_limit"
    | "blocked_ip_limit"
    | "blocked_happ_only"
    | "blocked_manual";
  created_at: string;
};
export type CustomerSubGuardConfig = {
  guard_enabled: boolean;
  guard_hwid_enabled: boolean;
  guard_ip_lock_enabled: boolean;
  guard_ip_match_mode: "exact" | "subnet24";
  guard_auto_suspend_on_violation: boolean;
  guard_happ_only: boolean;
};
export type CustomerSubGuardState = {
  guard_enabled: boolean;
  guard_hwid_enabled: boolean;
  guard_ip_lock_enabled: boolean;
  guard_ip_match_mode: "exact" | "subnet24";
  guard_auto_suspend_on_violation: boolean;
  guard_happ_only: boolean;
  guard_policy_source?: "customer" | "panel_default" | "global_locked";
  has_custom_config?: boolean;
  locked_by_admin?: boolean;
  sub_guard_locked: boolean;
  max_sub_devices: number | null;
  effective_max_devices: number;
  registered_count: number;
  devices: CustomerSubDeviceItem[];
  recent_logs: CustomerSubAccessLogItem[];
};
export type CountryCatalogItem = {
  code: string;
  name_fa: string;
  name_en?: string;
  flag: string;
};
export type ScannedCountryStat = {
  code: string;
  name_fa: string;
  flag: string;
  total: number;
  healthy: number;
};
export type ScannedNodeItem = {
  clean_remark: string;
  country: string;
  country_fa: string;
  flag: string;
  protocol: string;
  healthy: boolean | null;
  latency_ms: number | null;
};
export type ScannedNodesPayload = {
  has_sample: boolean;
  reason: string | null;
  message: string;
  total_nodes: number;
  healthy_nodes: number | null;
  health_checked: boolean;
  countries: ScannedCountryStat[];
  protocols: { id: string; count: number }[];
  nodes: ScannedNodeItem[];
};
export type SubscriptionBrandingInfo = {
  subscription_brand: string;
  effective_brand: string;
  subscription_template: string;
  subscription_domain: string;
  white_label_enabled: boolean;
  subscription_filter?: SubscriptionFilterConfig;
  global_subscription_filter?: SubscriptionFilterConfig;
  effective_subscription_filter?: SubscriptionFilterConfig;
  global_filter_locked?: boolean;
  effective_filter_source?: "global_locked" | "reseller" | "global_default" | "none";
  country_catalog?: CountryCatalogItem[];
  supported_protocols?: string[];
};
export type CustomerLiveService = {
  username: string;
  is_active: boolean;
  is_activated: boolean;
  is_expired: boolean;
  expire_date: string | null;
  days_remaining: number | null;
  count_of_devices: number;
  plan_title: string | null;
  used_traffic: number;
  traffic_amount: number | "Unlimited" | null;
  remaining_traffic: number | "Unlimited" | null;
  remaining_percent: number | null;
  status_tone: "active" | "ready" | "warning" | "expired" | "disabled";
  status_label: string;
};
export type Customer = {
  id: string;
  name: string;
  email: string;
  phone: string;
  telegram_id?: string;
  connectix_client_id?: string | null;
  connectix_username?: string;
  reseller_id?: string;
  reseller_name?: string;
  is_direct_admin?: boolean;
  live_service?: CustomerLiveService | null;
  status: string;
  version: number;
  created_at: string;
};
export type RecordItem = Reseller | Customer;
export type AuditItem = {
  id: string;
  action: string;
  created_at: string;
  reseller_id: string | null;
  customer_id?: string | null;
  changed_fields?: string[];
};
export type ConnectixPlan = {
  id: string;
  title: string;
  category_name?: string;
  sell_price: number;
  reseller_price_toman?: number;
  retail_price_toman?: number;
  extra_user_wholesale_price_toman?: number;
  extra_user_retail_price_toman?: number;
  profit_toman?: number;
  profit_percent?: number;
  traffic_amount: number | string | null;
  full_period_text: string;
  type: string;
  count_of_devices: number;
};
export type WalletSummary = {
  available?: number;
  held?: number;
  total_available?: number;
  total_held?: number;
  low_balance?: boolean;
  low_balance_threshold_toman?: number;
  currency: string;
};
export type WalletJournalItem = {
  id: string;
  reseller_id: string;
  event_type: string;
  direction: "credit" | "debit";
  amount: number;
  currency: string;
  reference: string;
  reason: string;
  created_at: string;
};
export type AdminWalletReseller = {
  reseller_id: string;
  name: string;
  status: string;
  available: number;
  held: number;
  currency: string;
};
export type ConnectixPlanSnapshot = {
  id: string;
  plan_id: string;
  title: string;
  is_active: boolean;
  is_in_queue: boolean;
  used_traffic: number;
  traffic_amount: number | "Unlimited" | null;
  remaining_traffic?: number | "Unlimited" | null;
  activated_at: string | null;
  expire_date: string | null;
  expired_at: string | null;
};
export type ConnectixUpstreamClient = {
  id: string;
  username: string;
  name: string;
  is_active: boolean;
  is_activated: boolean;
  is_expired: boolean;
  count_of_devices: number;
  created_at: string | null;
  expire_date: string | null;
  active_plan: ConnectixPlanSnapshot | null;
  mapping: {
    customer_id: string;
    customer_name: string;
    reseller_id: string;
    reseller_name: string;
    version: number;
  } | null;
};
export type CustomerConnectixDetail = {
  linked: boolean;
  available: boolean;
  reason: string | null;
  customer: Customer;
  orders?: PurchaseOrderItem[];
  activities?: AuditItem[];
  connectix: (ConnectixUpstreamClient & {
    subscription_link?: string;
    qr_svg_data_uri?: string;
    notes?: string;
    is_child_protection_enabled?: boolean;
    online_status?: boolean | null;
    last_connection_at?: string | null;
    provider_capabilities?: {
      online_status: boolean;
      last_connection_at: boolean;
      config_links: boolean;
    };
    plans?: ConnectixPlanSnapshot[];
  }) | null;
};
export type PurchaseOrderItem = {
  id: string;
  reseller_id: string;
  reseller_name: string | null;
  customer_id: string | null;
  customer_name: string | null;
  operation: "create_client" | "add_plan";
  status: "reserved" | "dispatching" | "succeeded" | "failed" | "unknown";
  plan_id: string;
  plan_title: string;
  amount_toman: number;
  wholesale_price_toman: number;
  retail_price_toman: number;
  profit_toman: number;
  extra_users_count?: number;
  extra_user_surcharge_toman?: number;
  currency: string;
  idempotency_key: string;
  connectix_client_id: string | null;
  upstream_status_code: number | null;
  error_message: string;
  dispatched_at: string | null;
  resolved_at: string | null;
  created_at: string;
};
export type SubscriptionsSummary = {
  linked_customers: number;
  succeeded_orders: number;
  failed_orders?: number;
  unknown_orders: number;
  total_sales_toman: number;
  total_retail_toman?: number;
  total_profit_toman?: number;
  currency: string;
};
export type BotMenuButton = {
  key: string;
  label: string;
  enabled: boolean;
};
export type BotCustomButton = {
  id: string;
  label: string;
  type: "url" | "text";
  value: string;
};
export type BotUiConfig = {
  menu_buttons: BotMenuButton[];
  custom_buttons: BotCustomButton[];
  support_text: string;
  channel_url: string;
  show_qr_on_delivery: boolean;
  show_link_on_delivery: boolean;
};
export type TelegramBotItem = {
  id: string | null;
  status: "unconfigured" | "active" | "disabled" | "error";
  has_token: boolean;
  token_hint: string;
  bot_username: string;
  bot_first_name: string;
  owner_telegram_id?: number | null;
  welcome_message: string;
  support_username: string;
  ui_config?: BotUiConfig;
  last_checked_at: string | null;
  last_error: string;
  updates_count: number;
};
export type AdminBotRow = {
  reseller_id: string;
  reseller_name: string;
  reseller_status: string;
  is_direct_admin?: boolean;
  bot: TelegramBotItem;
};
export type PlanPolicyRow = {
  id: string;
  title: string;
  upstream_title: string;
  category_name: string;
  upstream_price_toman: number;
  upstream_cost_toman?: number;
  reseller_price_toman: number;
  retail_price_toman: number;
  extra_user_wholesale_price_toman?: number;
  extra_user_retail_price_toman?: number;
  profit_toman: number;
  profit_percent: number;
  allow_below_wholesale: boolean;
  restricted_to_assigned: boolean;
  global_enabled: boolean;
  custom_title: string;
  enabled: boolean;
  traffic_amount: number | "Unlimited" | null;
  full_period_text: string;
  type: string;
  count_of_devices: number;
  default_wholesale_price_toman?: number | null;
  assigned_resellers?: {
    reseller_id: string;
    reseller_name: string;
    reseller_price_toman: number;
    retail_price_toman: number;
    allow_below_wholesale: boolean;
  }[];
  assigned_reseller_ids?: string[];
  clients_count?: number;
  is_archived?: boolean;
  is_displayed_in_panel?: boolean;
  is_displayed_in_robot?: boolean;
};
export type PlanPriceHistoryItem = {
  id: string;
  reseller_id: string | null;
  reseller_name: string;
  plan_id: string;
  plan_title: string;
  change_source: string;
  old_reseller_price_toman: number | null;
  new_reseller_price_toman: number | null;
  old_retail_price_toman: number | null;
  new_retail_price_toman: number | null;
  old_enabled: boolean | null;
  new_enabled: boolean | null;
  note: string;
  created_at: string;
};
export type ReportsSummaryData = {
  period: { days: number; start_date: string; end_date: string; timezone: string };
  orders: { total: number; succeeded: number; failed: number; unknown: number };
  financial: {
    wholesale_toman: number;
    retail_toman: number;
    profit_toman: number;
    profit_margin_percent: number;
    currency: string;
  };
  daily_series: {
    date: string;
    orders: number;
    wholesale_toman: number;
    retail_toman: number;
    profit_toman: number;
  }[];
  per_plan: {
    plan_id: string;
    plan_title: string;
    orders: number;
    wholesale_toman: number;
    retail_toman: number;
    profit_toman: number;
  }[];
  operational_errors: {
    id: string;
    type: string;
    status: string;
    title: string;
    reseller_name: string;
    message: string;
    created_at: string;
  }[];
  per_reseller?: {
    reseller_id: string;
    reseller_name: string;
    status: string;
    wallet_available_toman: number;
    low_balance_threshold_toman: number;
    is_low_balance: boolean;
    orders: number;
    wholesale_toman: number;
    retail_toman: number;
    profit_toman: number;
  }[];
  low_balance_alerts?: {
    reseller_id: string;
    reseller_name: string;
    wallet_available_toman: number;
    low_balance_threshold_toman: number;
  }[];
  low_balance_alert?: {
    is_low: boolean;
    available_toman: number;
    threshold_toman: number;
  };
};
export type DashboardData = {
  resellers?: number;
  active_resellers?: number;
  customers: number;
  customers_active: number;
  period: {
    days: 7 | 30 | 90;
    start_date: string;
    end_date: string;
    timezone: string;
  };
  growth: { date: string; customers: number; resellers?: number }[];
  recent_records: RecordItem[];
  recent_activities?: AuditItem[];
  connectix: {
    available: boolean;
    reason?: string;
    enabled_plans_count?: number;
    balance?: {
      wallet_balance: number;
      currency: string;
      debt_amount?: number;
      current_invoice_amount?: number | null;
      unpaid_invoices_amount?: number;
      credit_limit?: number | null;
      available_credit: number | null;
      is_blocked: boolean;
      is_blocked_by_unpaid_invoice?: boolean;
    };
    enabled_plans?: ConnectixPlan[];
  };
  wallet: WalletSummary | null;
  subscriptions: SubscriptionsSummary | null;
  financial_summary?: {
    failed_orders: number;
    total_retail_toman: number;
    total_profit_toman: number;
    currency: string;
  };
  alerts?: {
    low_balance: boolean;
    low_balance_threshold_toman: number;
  } | null;
  telegram?: {
    configured?: number;
    active?: number;
    status?: string;
    bot_username?: string;
  };
};
export const orderStatusLabels: Record<string, string> = {
  reserved: "رزروشده",
  dispatching: "در حال ارسال",
  succeeded: "تکمیل‌شده",
  failed: "ناموفق",
  unknown: "نیازمند بررسی دستی",
};
export const walletEventLabels: Record<string, string> = {
  admin_credit: "شارژ توسط مدیر",
  manual_debit: "کسر دستی",
  purchase_reserve: "رزرو خرید",
  purchase_capture: "تسویه خرید",
  purchase_release: "آزادسازی رزرو",
  refund_credit: "بازگشت وجه",
};
export const auditLabels: Record<string, string> = {
  "reseller.created": "ایجاد نماینده",
  "reseller.updated": "ویرایش نماینده",
  "reseller.password_reset": "تغییر گذرواژه",
  "customer.created": "ایجاد مشتری",
  "customer.updated": "ویرایش مشتری",
  "customer.archived": "بایگانی مشتری",
  "customer.connectix_linked": "اتصال اکانت سرویس",
  "customer.connectix_unlinked": "قطع اتصال اکانت سرویس",
  "customer.connectix_updated": "ویرایش مشخصات سرویس مشتری",
  "customer.connectix_toggled": "تغییر وضعیت اشتراک",
  "customer.connectix_extended": "تمدید زمانی اشتراک",
  "customer.connectix_plan_deleted": "حذف پلن اشتراک",
  "customer.connectix_deleted": "حذف اکانت سرویس بالادستی",
  "customer.sub_link_rotated": "تعویض لینک اشتراک اختصاصی",
  "customer.sub_guard_reset_all": "ریست دستگاه‌ها و IPهای مجاز ساب",
  "customer.sub_guard_unlock": "بازکردن قفل امنیتی ساب",
  "customer.sub_guard_lock": "قفل دستی لینک ساب",
  "customer.sub_guard_set_limit": "تغییر سقف دستگاه/IP مجاز مشتری",
  "customer.sub_guard_update_config": "تنظیم اختصاصی محدودیت IP و تخلف مشتری",
  "customer.sub_guard_inherit_default": "بازگشت محدودیت IP مشتری به پیش‌فرض پنل",
  "customer.sub_guard_remove_device": "حذف دستگاه/IP ثبت‌شده مشتری",
  "customer.sub_guard_toggle_device_block": "تغییر وضعیت مسدودی دستگاه/IP",
  "upstream.plan_updated": "ویرایش طرح در سرور مرکزی",
  "upstream.plan_deleted": "حذف طرح از سرور مرکزی",
  "upstream.plans_reordered": "مرتب‌سازی طرح‌های سرور مرکزی",
  "upstream.coupon_updated": "ویرایش کد تخفیف سرور مرکزی",
  "wallet.credited": "شارژ کیف پول",
  "wallet.debited": "کسر از کیف پول",
  "wallet.recharge_requested": "ثبت درخواست شارژ کیف پول",
  "wallet.recharge_approved": "تأیید درخواست شارژ کیف پول",
  "wallet.recharge_rejected": "رد درخواست شارژ کیف پول",
  "subscription.purchased": "خرید اشتراک سرویس",
  "subscription.purchase_failed": "رد خرید سرویس",
  "subscription.purchase_unknown": "سفارش نیازمند بررسی دستی",
  "subscription.resolved_succeeded": "تأیید دستی سفارش",
  "subscription.resolved_failed": "لغو و بازگشت رزرو سفارش",
  "reseller.plan_policies_updated": "تنظیم طرح‌ها و قیمت‌گذاری نماینده",
  "reseller.branding_updated": "ویرایش برند سابسکریپشن V2Ray",
  "bot.configured": "پیکربندی ربات تلگرام",
  "bot.status_updated": "تغییر وضعیت ربات تلگرام",
  "system.backup_exported": "خروجی پشتیبان منطقی",
  "upstream.plan_visibility_updated": "تغییر نمایش طرح در سرور مرکزی",
  "upstream.coupon_created": "ایجاد کد تخفیف سرور مرکزی",
  "upstream.coupon_status_updated": "تغییر وضعیت کد تخفیف",
  "upstream.coupon_deleted": "حذف کد تخفیف سرور مرکزی",
};
export type Me = {
  username: string;
  role: "admin" | "reseller";
  reseller: Reseller | null;
  permission_registry: Record<string, string>;
  profiles: Record<string, string[]>;
};
export type Page = {
  data: RecordItem[];
  meta: { page: number; total: number; per_page: number; total_pages: number };
};
export const statusLabel: Record<string, string> = {
  active: "فعال",
  suspended: "تعلیق‌شده",
  inactive: "غیرفعال",
  archived: "بایگانی‌شده",
};
export const digits = (value: number | string | null | undefined) => {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("fa-IR") : "—";
};
export const normalizeDigits = (value: string) =>
  value.replace(/[۰-۹٠-٩]/g, (char) =>
    String(
      "۰۱۲۳۴۵۶۷۸۹".includes(char)
        ? "۰۱۲۳۴۵۶۷۸۹".indexOf(char)
        : "٠١٢٣٤٥٦٧٨٩".indexOf(char),
    ),
  );
export const formatIntegerInput = (value: string | number | undefined) => {
  const normalized = normalizeDigits(String(value ?? "")).replace(/\D/g, "");
  return normalized
    .replace(/\B(?=(\d{3})+(?!\d))/g, "٬")
    .replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
};
