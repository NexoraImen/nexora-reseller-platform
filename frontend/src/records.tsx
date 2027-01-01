import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import {
  Activity,
  Check,
  Copy,
  Download,
  Filter,
  History,
  KeyRound,
  Lock,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  api,
  ApiError,
  auditLabels,
  digits,
  normalizeDigits,
  orderStatusLabels,
  statusLabel,
  type ConnectixPlan,
  type ConnectixPlanSnapshot,
  type Customer,
  type CustomerConnectixDetail,
  type CustomerLiveService,
  type DashboardData,
  type Me,
  type Page,
  type PlanPolicyRow,
  type RecordItem,
  type Reseller,
  type SubscriptionBrandingInfo,
  type SubscriptionFilterConfig,
} from "./api";
import { AnimatedSelect } from "./animated-select";
import { AnimatedTabs, MotionButton } from "./motion-ui";
import { copyToClipboard, errorText, Field, Modal } from "./shared-ui";
import { CustomerSubGuardPanel } from "./customer-sub-guard";
import {
  DEFAULT_SUBSCRIPTION_FILTER,
  normalizeFilterState,
  SubscriptionFilterEditor,
} from "./sub-filter-editor";
import { TemplatePickerGrid } from "./template-picker";
import { resolveTemplateId } from "./subscription/templates/registry";
import type { SubscriptionTemplateId } from "./subscription/types";
import {
  AdornedInput,
  ConfirmDialog,
  CopyValueField,
  EmptyState,
  FormSection,
  MoneyInput,
  PaginationBar,
  PasswordInput,
  SkeletonRows,
  StatusBanner,
  ToggleSwitch,
} from "./ui-primitives";

const PINNED_PLANS_KEY = "nexora-pinned-plans";

function loadPinnedPlanIds(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_PLANS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function savePinnedPlanIds(ids: string[]): void {
  try {
    localStorage.setItem(PINNED_PLANS_KEY, JSON.stringify(ids));
  } catch {
    // Storage unavailable in restricted browser modes
  }
}

const LIVE_STATUS_DOT_META: Record<
  CustomerLiveService["status_tone"],
  { dotClass: string; title: string }
> = {
  active: { dotClass: "bg-emerald-500", title: "فعال و متصل‌شده" },
  ready: { dotClass: "bg-sky-500", title: "آمادهٔ اولین اتصال" },
  warning: { dotClass: "bg-amber-500", title: "نزدیک انقضا یا حجم کم" },
  expired: { dotClass: "bg-rose-500", title: "منقضی / اتمام حجم" },
  disabled: { dotClass: "bg-slate-400", title: "غیرفعال" },
};

function formatTrafficGb(value: number): string {
  return digits(Math.round(value * 100) / 100);
}

function mapAdminPlans(rows: PlanPolicyRow[]): ConnectixPlan[] {
  return rows
    .filter((p) => p.enabled && !p.is_archived)
    .map((p) => ({
      id: p.id,
      title: p.title,
      category_name: p.category_name,
      sell_price: p.reseller_price_toman ?? p.upstream_price_toman,
      reseller_price_toman: p.reseller_price_toman ?? p.upstream_price_toman,
      retail_price_toman: p.retail_price_toman ?? p.reseller_price_toman ?? p.upstream_price_toman,
      extra_user_wholesale_price_toman: p.extra_user_wholesale_price_toman ?? 0,
      extra_user_retail_price_toman:
        p.extra_user_retail_price_toman ?? p.extra_user_wholesale_price_toman ?? 0,
      profit_toman: p.profit_toman,
      profit_percent: p.profit_percent,
      traffic_amount: p.traffic_amount,
      full_period_text: p.full_period_text,
      type: p.type,
      count_of_devices: p.count_of_devices,
    }));
}

const DEFAULT_FULL_SALES_PERMISSIONS = [
  "customers.read",
  "customers.create",
  "customers.update",
  "subscriptions.read",
  "subscriptions.create",
  "subscriptions.renew",
  "subscriptions.manage",
  "plans.read",
  "plans.price",
  "wallet.read",
  "wallet.recharge",
  "orders.read",
  "reports.read",
  "bot.manage",
];

const PERMISSION_PRESETS: { id: string; label: string; perms: string[] }[] = [
  {
    id: "full_sales",
    label: "فروش کامل (پیشنهادی)",
    perms: DEFAULT_FULL_SALES_PERMISSIONS,
  },
  {
    id: "sales_no_bot",
    label: "فروش بدون ربات",
    perms: DEFAULT_FULL_SALES_PERMISSIONS.filter((p) => p !== "bot.manage"),
  },
  {
    id: "readonly",
    label: "فقط مشاهده",
    perms: ["customers.read", "subscriptions.read", "plans.read", "wallet.read", "orders.read", "reports.read"],
  },
];

const PERMISSION_GROUPS: { title: string; prefixes: string[] }[] = [
  { title: "مشتریان", prefixes: ["customers."] },
  { title: "اشتراک و سرویس", prefixes: ["subscriptions."] },
  { title: "طرح‌ها و قیمت‌گذاری", prefixes: ["plans."] },
  { title: "مالی، سفارش، گزارش و ربات", prefixes: ["wallet.", "orders.", "reports.", "bot."] },
];

function generateStrongPassword(length = 14): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `renew-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isDefinitiveClientError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 400 || err.status === 409 || err.status === 422)
  );
}

function samePermissionSet(a: string[], b: string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

const RECORD_FIELD_LABELS: Record<string, string> = {
  password: "گذرواژه",
  username: "نام کاربری",
  max_customers: "سقف مشتریان",
  permissions: "مجوزها",
  name: "نام",
  email: "ایمیل",
  phone: "شماره تماس",
  telegram_id: "شناسهٔ تلگرام",
  low_balance_threshold_toman: "آستانهٔ هشدار کمبود موجودی",
  subscription_brand: "نام برند سابسکریپشن",
  subscription_template: "قالب صفحهٔ اشتراک سه‌بعدی",
  status: "وضعیت",
};

function RecordForm({
  item,
  admin,
  adminCustomerMode = false,
  me,
  saved,
  close,
}: {
  item: RecordItem | null;
  admin: boolean;
  adminCustomerMode?: boolean;
  me: Me;
  saved: (message: string) => void;
  close: () => void;
}) {
  const isResellerForm = admin && !adminCustomerMode;
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const tenant = item as Reseller | null;
  const customer = item as Customer | null;
  const [statusValue, setStatusValue] = useState(item?.status ?? "active");
  const [resellerTemplate, setResellerTemplate] = useState<SubscriptionTemplateId>(
    resolveTemplateId(tenant?.subscription_template),
  );
  const [resellerBrandPreview, setResellerBrandPreview] = useState(
    tenant?.subscription_brand ?? tenant?.name ?? "",
  );
  const [resellerPassword, setResellerPassword] = useState("");
  const [passwordRevealed, setPasswordRevealed] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<"" | "copied" | "error">("");
  const copyTimerRef = useRef<number | null>(null);
  const allPermissionKeys = Object.keys(me.permission_registry);
  const [permissions, setPermissions] = useState<string[]>(
    isResellerForm
      ? (tenant?.permissions ??
          DEFAULT_FULL_SALES_PERMISSIONS.filter((key) => key in me.permission_registry))
      : [],
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  function fillStrongPassword() {
    setResellerPassword(generateStrongPassword(14));
    setPasswordRevealed(true);
    setCopyFeedback("");
  }

  async function copyPassword() {
    if (!resellerPassword) return;
    const ok = await copyToClipboard(resellerPassword);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    if (ok) {
      setCopyFeedback("copied");
      copyTimerRef.current = window.setTimeout(() => setCopyFeedback(""), 2000);
    } else {
      setCopyFeedback("error");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setFields({});
    const form = new FormData(event.currentTarget);
    const body: Record<string, unknown> = Object.fromEntries(form);
    if (isResellerForm) {
      if (!item) {
        body.password = resellerPassword;
      }
      body.max_customers = Number(normalizeDigits(String(body.max_customers)));
      if (body.low_balance_threshold_toman !== undefined) {
        const cleanedThreshold = normalizeDigits(String(body.low_balance_threshold_toman)).replace(/\D/g, "");
        body.low_balance_threshold_toman = cleanedThreshold === "" ? 0 : Number(cleanedThreshold);
      }
      body.subscription_brand = String(body.subscription_brand ?? "").trim();
      body.subscription_template = resellerTemplate;
      body.profile = "custom";
      body.permissions = permissions;
    }
    if (item) body.expected_version = item.version;
    const basePath = adminCustomerMode
      ? "/admin/customers"
      : admin
        ? "/admin/resellers"
        : "/customers";
    try {
      await api(
        `${basePath}${item ? `/${item.id}` : ""}`,
        item ? "PATCH" : "POST",
        body,
      );
      saved(item ? "تغییرات ذخیره شد." : "رکورد ایجاد شد.");
    } catch (error) {
      setError(errorText(error));
      if (
        error instanceof ApiError &&
        error.fields &&
        typeof error.fields === "object"
      )
        setFields(error.fields as Record<string, unknown>);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`${item ? "ویرایش" : "تعریف"} ${isResellerForm ? "نمایندگی" : "مشتری"}`}
      wide={isResellerForm}
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="grid min-w-0 grid-cols-1 gap-4" onSubmit={submit}>
        <FormSection
          title="هویت و اطلاعات ورود"
          description={
            isResellerForm
              ? "نام نمایشی نمایندگی، شناسهٔ ورود به پنل و گذرواژهٔ امن اولیه"
              : "نام پرونده و وضعیت فعالیت مشتری در نکسورا"
          }
          icon={<UserCheck className="h-4 w-4" />}
        >
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="نام (الزامی)" required>
              <input
                name="name"
                defaultValue={item?.name ?? ""}
                required
                maxLength={120}
                placeholder={isResellerForm ? "مثلاً نمایندگی پارس نت" : "مثلاً علی رضایی"}
              />
            </Field>
            <div className="field mb-3 grid min-w-0 grid-cols-1 gap-1.5">
              <span className="text-[12.5px] font-medium text-muted">وضعیت حساب</span>
              <AnimatedSelect
                name="status"
                label="وضعیت"
                value={statusValue}
                onChange={setStatusValue}
                options={(isResellerForm
                  ? ["active", "suspended", "inactive"]
                  : ["active", "suspended"]
                ).map((value) => ({ label: statusLabel[value], value }))}
              />
            </div>
          </div>
          {isResellerForm && !item && (
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="نام کاربری (الزامی)"
                required
                hint="حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط"
              >
                <input
                  name="username"
                  required
                  dir="ltr"
                  pattern="[a-zA-Z0-9_.\-]{3,64}"
                  autoComplete="off"
                  placeholder="partner_pars"
                />
              </Field>
              <div className="grid min-w-0 grid-cols-1 gap-1.5">
                <PasswordInput
                  label="گذرواژهٔ اولیه (حداقل ۱۲ نویسه)"
                  value={resellerPassword}
                  onChange={setResellerPassword}
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  revealed={passwordRevealed}
                  onRevealedChange={setPasswordRevealed}
                  placeholder="حداقل ۱۲ کاراکتر امن"
                  hint="می‌توانید با دکمهٔ زیر گذرواژهٔ تصادفی امن بسازید"
                />
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className="secondary min-h-8 px-2.5 py-1 text-xs"
                    onClick={fillStrongPassword}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    تولید گذرواژهٔ امن
                  </button>
                  {resellerPassword && (
                    <button
                      type="button"
                      className="secondary min-h-8 px-2.5 py-1 text-xs"
                      onClick={copyPassword}
                    >
                      {copyFeedback === "copied" ? (
                        <Check size={13} aria-hidden="true" />
                      ) : (
                        <Copy size={13} aria-hidden="true" />
                      )}
                      {copyFeedback === "copied" ? "کپی شد" : "کپی گذرواژه"}
                    </button>
                  )}
                </div>
                {copyFeedback === "error" && (
                  <p role="alert" className="m-0 text-[11.5px] text-danger">
                    کپی خودکار انجام نشد؛ گذرواژه را دستی انتخاب و کپی کنید.
                  </p>
                )}
              </div>
            </div>
          )}
          {isResellerForm && (
            <>
              <Field
                label="نام برند سابسکریپشن در V2Ray (اختیاری)"
                hint="این نام به‌جای نام پنل اصلی در عنوان پروفایل، کانفیگ‌ها و صفحهٔ وب اشتراک مشتریان این نماینده نمایش داده می‌شود."
              >
                <input
                  name="subscription_brand"
                  defaultValue={tenant?.subscription_brand ?? ""}
                  onChange={(e) => setResellerBrandPreview(e.target.value)}
                  maxLength={64}
                  placeholder="مثلاً ParsNet VIP"
                />
              </Field>
              <Field
                group
                label="قالب صفحهٔ سه‌بعدی اشتراک مشتریان"
                hint="هر نماینده می‌تواند ظاهر اختصاصی صفحهٔ لینک اشتراک مشتریان خود را داشته باشد."
              >
                <TemplatePickerGrid
                  value={resellerTemplate}
                  onChange={setResellerTemplate}
                  brandLabel={resellerBrandPreview.trim() || tenant?.name || "ParsNet VIP"}
                  compact
                />
              </Field>
            </>
          )}
        </FormSection>
        {isResellerForm ? (
          <>
            <FormSection
              title="سهمیه و هشدار مالی"
              description="تعیین سقف تعداد مشتریان فعال و آستانهٔ هشدار کمبود موجودی کیف پول"
              icon={<ShieldCheck className="h-4 w-4" />}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <AdornedInput
                  label="سقف مشتریان فعال"
                  name="max_customers"
                  defaultValue={tenant?.max_customers ?? 100}
                  required
                  inputMode="numeric"
                  pattern="[0-9۰-۹٠-٩]+"
                  suffix="نفر"
                />
                <MoneyInput
                  label="آستانهٔ هشدار کمبود موجودی (تومان)"
                  name="low_balance_threshold_toman"
                  defaultValue={tenant?.low_balance_threshold_toman ?? 200000}
                  suffix="تومان"
                />
              </div>
            </FormSection>

            <FormSection
              title="دسترسی‌ها و مجوزهای نماینده"
              description="یک الگوی آماده انتخاب کنید یا هر مجوز را جداگانه فعال/غیرفعال نمایید"
              icon={<Lock className="h-4 w-4" />}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <div className="flex flex-wrap gap-1.5">
                  {PERMISSION_PRESETS.map((preset) => {
                    const presetKeys = preset.perms.filter(
                      (k) => k in me.permission_registry,
                    );
                    const active =
                      presetKeys.length > 0 &&
                      samePermissionSet(permissions, presetKeys);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={active}
                        className={`min-h-8 px-2.5 py-1 text-xs ${
                          active
                            ? "border border-accent bg-accent-soft font-semibold text-accent-ink"
                            : "secondary"
                        }`}
                        onClick={() => setPermissions(presetKeys)}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    aria-pressed={
                      allPermissionKeys.length > 0 &&
                      samePermissionSet(permissions, allPermissionKeys)
                    }
                    className={`min-h-8 px-2.5 py-1 text-xs ${
                      allPermissionKeys.length > 0 &&
                      samePermissionSet(permissions, allPermissionKeys)
                        ? "border border-accent bg-accent-soft font-semibold text-accent-ink"
                        : "secondary"
                    }`}
                    onClick={() => setPermissions(allPermissionKeys)}
                  >
                    همه
                  </button>
                  <button
                    type="button"
                    aria-pressed={permissions.length === 0}
                    className={`min-h-8 px-2.5 py-1 text-xs ${
                      permissions.length === 0
                        ? "border border-accent bg-accent-soft font-semibold text-accent-ink"
                        : "secondary"
                    }`}
                    onClick={() => setPermissions([])}
                  >
                    پاک‌کردن
                  </button>
                </div>
                <span className="rounded-full border border-accent-border bg-accent-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-accent-ink tabular-nums">
                  {digits(permissions.length)} از {digits(allPermissionKeys.length)} مجوز فعال
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {PERMISSION_GROUPS.map((group) => {
                  const entries = Object.entries(me.permission_registry).filter(([key]) =>
                    group.prefixes.some((prefix) => key.startsWith(prefix)),
                  );
                  if (!entries.length) return null;
                  return (
                    <fieldset
                      key={group.title}
                      className="m-0 grid content-start gap-2 rounded-control border border-border bg-surface p-3"
                    >
                      <legend className="px-1.5 text-xs font-semibold text-muted">
                        {group.title}
                      </legend>
                      {entries.map(([key, label]) => {
                        const checked = permissions.includes(key);
                        return (
                          <label
                            className="check-tile permission-tile text-[12.5px]"
                            data-checked={checked ? "true" : "false"}
                            key={key}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(event) =>
                                setPermissions((current) =>
                                  event.target.checked
                                    ? [...current, key]
                                    : current.filter((item) => item !== key),
                                )
                              }
                            />
                            <span className="min-w-0 text-start font-medium leading-5 text-foreground">
                              {label}
                            </span>
                          </label>
                        );
                      })}
                    </fieldset>
                  );
                })}
              </div>
            </FormSection>
          </>
        ) : (
          <FormSection
            title="اطلاعات تماس و شناسایی"
            description="اختیاری — برای پیگیری مشتری و تطبیق خودکار ربات تلگرام"
          >
            <Field label="ایمیل (اختیاری)">
              <input
                name="email"
                type="email"
                dir="ltr"
                maxLength={254}
                defaultValue={customer?.email ?? ""}
                placeholder="name@example.com"
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="شماره تماس (اختیاری)">
                <input
                  name="phone"
                  dir="ltr"
                  maxLength={32}
                  defaultValue={customer?.phone ?? ""}
                  placeholder="09123456789"
                />
              </Field>
              <Field label="شناسهٔ عددی تلگرام (اختیاری)">
                <input
                  name="telegram_id"
                  dir="ltr"
                  maxLength={64}
                  defaultValue={customer?.telegram_id ?? ""}
                  placeholder="123456789"
                />
              </Field>
            </div>
          </FormSection>
        )}

        {error && (
          <StatusBanner tone="error" className="text-[13px]">
            <p className="mt-0 mb-1">{error}</p>
            {Object.entries(fields)
              .filter(([field, messages]) => {
                const formatted = Array.isArray(messages)
                  ? messages.join("، ")
                  : String(messages);
                return !(field === "detail" && formatted.trim() === error.trim());
              })
              .map(([field, messages]) => (
                <p key={field} className="my-0.5 text-xs">
                  {RECORD_FIELD_LABELS[field] ?? field}:{" "}
                  {Array.isArray(messages)
                    ? messages.join("، ")
                    : String(messages)}
                </p>
              ))}
          </StatusBanner>
        )}

        <footer className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
          <button className="primary" disabled={busy}>
            {busy ? "در حال ذخیره…" : "ذخیره"}
          </button>
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={close}
          >
            انصراف
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function ResetForm({
  tenant,
  close,
  saved,
}: {
  tenant: Reseller;
  close: () => void;
  saved: (message: string) => void;
}) {
  const [password, setPassword] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<"" | "copied" | "error">("");
  const copyTimerRef = useRef<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  function fillStrongPassword() {
    setPassword(generateStrongPassword(14));
    setRevealed(true);
    setCopyFeedback("");
  }

  async function copyPassword() {
    if (!password) return;
    const ok = await copyToClipboard(password);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    if (ok) {
      setCopyFeedback("copied");
      copyTimerRef.current = window.setTimeout(() => setCopyFeedback(""), 2000);
    } else {
      setCopyFeedback("error");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/admin/resellers/${tenant.id}/password-reset`, "POST", {
        password,
        expected_version: tenant.version,
      });
      saved("گذرواژه تغییر کرد؛ نشست‌های قبلی باطل شدند.");
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="تغییر گذرواژه نماینده"
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="grid gap-3" onSubmit={submit}>
        <div className="flex items-center gap-2.5 rounded-control border border-border bg-surface-secondary/75 px-3.5 py-2.5 text-[13px] font-medium text-foreground">
          <KeyRound className="h-4 w-4 text-accent" aria-hidden="true" />
          <span>{tenant.name}</span>
        </div>
        <div className="grid gap-1.5">
          <PasswordInput
            label="گذرواژهٔ جدید (حداقل ۱۲ نویسه)"
            value={password}
            onChange={setPassword}
            minLength={12}
            maxLength={128}
            required
            autoComplete="new-password"
            revealed={revealed}
            onRevealedChange={setRevealed}
            placeholder="••••••••••••"
            hint="با ثبت گذرواژهٔ جدید، همهٔ نشست‌های فعال این نماینده خارج می‌شوند."
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className="secondary min-h-8 px-2.5 py-1 text-xs"
              onClick={fillStrongPassword}
            >
              <Sparkles size={13} aria-hidden="true" />
              تولید گذرواژهٔ امن
            </button>
            {password && (
              <button
                type="button"
                className="secondary min-h-8 px-2.5 py-1 text-xs"
                onClick={copyPassword}
              >
                {copyFeedback === "copied" ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                {copyFeedback === "copied" ? "کپی شد" : "کپی گذرواژه"}
              </button>
            )}
          </div>
          {copyFeedback === "error" && (
            <p role="alert" className="m-0 text-[11.5px] text-danger">
              کپی خودکار انجام نشد؛ گذرواژه را دستی انتخاب و کپی کنید.
            </p>
          )}
        </div>
        {error && (
          <StatusBanner tone="error" className="text-[13px]">
            {error}
          </StatusBanner>
        )}
        <footer className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
          <button className="primary" disabled={busy}>
            تغییر گذرواژه
          </button>
          <button
            type="button"
            className="secondary"
            onClick={close}
            disabled={busy}
          >
            انصراف
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function BrandingModal({
  fallbackBrand,
  saved,
  close,
}: {
  fallbackBrand: string;
  saved: (message: string) => void;
  close: () => void;
}) {
  const [modalTab, setModalTab] = useState<"brand" | "filter">("brand");
  const [brand, setBrand] = useState("");
  const [template, setTemplate] = useState<SubscriptionTemplateId>("obsidian-orb");
  const [subFilter, setSubFilter] = useState<SubscriptionFilterConfig>(() => ({
    ...DEFAULT_SUBSCRIPTION_FILTER,
  }));
  const [info, setInfo] = useState<SubscriptionBrandingInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<{ data: SubscriptionBrandingInfo }>(
      "/branding",
      "GET",
      undefined,
      controller.signal,
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        setInfo(res.data);
        setBrand(res.data.subscription_brand ?? "");
        setTemplate(resolveTemplateId(res.data.subscription_template));
        setSubFilter(normalizeFilterState(res.data.subscription_filter));
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const payload: Record<string, unknown> = {
        subscription_brand: brand.trim(),
        subscription_template: template,
      };
      if (!info?.global_filter_locked) {
        payload.subscription_filter = {
          enabled: subFilter.enabled,
          mode: subFilter.mode,
          countries: subFilter.countries,
          country_order: subFilter.country_order,
          protocols: subFilter.protocols,
          include_keywords: subFilter.include_keywords,
          exclude_keywords: subFilter.exclude_keywords,
          only_healthy: subFilter.only_healthy,
          max_nodes: subFilter.max_nodes,
          remark_template: subFilter.remark_template ?? "",
          country_names: subFilter.country_names ?? {},
          guard_enabled: Boolean(subFilter.guard_enabled),
          guard_hwid_enabled: subFilter.guard_hwid_enabled !== false,
          guard_ip_lock_enabled: subFilter.guard_ip_lock_enabled !== false,
          guard_ip_match_mode: subFilter.guard_ip_match_mode ?? "exact",
          guard_auto_suspend_on_violation: Boolean(subFilter.guard_auto_suspend_on_violation),
          guard_default_max_devices: subFilter.guard_default_max_devices ?? 1,
          guard_happ_only: Boolean(subFilter.guard_happ_only),
          happ_hide_settings: subFilter.happ_hide_settings !== false,
          happ_announce: subFilter.happ_announce ?? "",
          public_sub_base_url: (subFilter.public_sub_base_url ?? "").trim(),
        };
      }
      await api<{ data: SubscriptionBrandingInfo }>("/branding", "PUT", payload);
      saved("برند، قالب و تنظیمات فیلتر سابسکریپشن V2Ray ذخیره شد.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const previewBrand =
    brand.trim() ||
    (info && !info.subscription_brand ? info.effective_brand : "") ||
    fallbackBrand ||
    "ParsNet VIP";

  return (
    <Modal
      title="برند و کاستومایز سابسکریپشن V2Ray"
      wide
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="grid min-w-0 grid-cols-1 gap-3.5" onSubmit={submit}>
        {loading ? (
          <SkeletonRows rows={3} />
        ) : (
          <>
            <AnimatedTabs
              layoutPrefix="reseller-branding-tabs"
              label="بخش‌های تنظیم سابسکریپشن"
              value={modalTab}
              onChange={(val) => setModalTab(val as "brand" | "filter")}
              items={[
                { id: "brand", label: "برند و قالب سه‌بعدی", icon: <Tag size={14} /> },
                { id: "filter", label: "فیلتر و کاستومایز سرورها", icon: <Filter size={14} /> },
              ]}
            />

            {modalTab === "brand" ? (
              <>
                <Field
                  label="نام برند در اپلیکیشن V2Ray و صفحهٔ وب اشتراک"
                  hint="این نام در عنوان پروفایل، نام کانفیگ‌ها و صفحهٔ وضعیت اشتراک مشتریان شما نمایش داده می‌شود. اگر خالی باشد، نام نمایندگی شما استفاده می‌شود."
                >
                  <input
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    maxLength={64}
                    placeholder="مثلاً ParsNet VIP"
                  />
                </Field>
                <div className="min-w-0 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs leading-6 text-muted">
                  <span className="block text-[11px] font-medium text-muted">
                    پیش‌نمایش در V2Ray
                  </span>
                  <p className="m-0 mt-0.5 break-words font-medium text-foreground">
                    عنوان پروفایل:{" "}
                    <strong className="text-accent-ink">{previewBrand}</strong>{" "}
                    <span className="text-muted">·</span> نام کانفیگ:{" "}
                    <bdi dir="ltr" className="font-mono text-[11.5px] text-foreground">
                      {previewBrand} | Germany
                    </bdi>
                  </p>
                </div>
                <Field
                  group
                  label="قالب سه‌بعدی صفحهٔ لینک اشتراک"
                  hint="وقتی مشتری لینک اشتراک را در مرورگر باز می‌کند، وضعیت حجم، تاریخ و دکمه‌های اتصال با این قالب نمایش داده می‌شود."
                >
                  <TemplatePickerGrid
                    value={template}
                    onChange={setTemplate}
                    brandLabel={previewBrand}
                    compact
                  />
                </Field>
              </>
            ) : (
              <SubscriptionFilterEditor
                value={subFilter}
                onChange={setSubFilter}
                isAdmin={false}
                globalFilterLocked={Boolean(info?.global_filter_locked)}
                globalFilter={info?.global_subscription_filter}
                effectiveSource={info?.effective_filter_source}
                countryCatalog={info?.country_catalog}
                supportedProtocols={info?.supported_protocols}
                brandLabel={previewBrand}
                compact
              />
            )}
          </>
        )}
        {error && (
          <StatusBanner tone="error" className="text-xs">
            {error}
          </StatusBanner>
        )}
        <footer className="actions border-t border-border pt-4">
          <button className="primary" type="submit" disabled={busy || loading}>
            {busy ? "در حال ذخیره…" : "ذخیرهٔ تنظیمات"}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={close}
            disabled={busy}
          >
            انصراف
          </button>
        </footer>
      </form>
    </Modal>
  );
}

export default function Records({
  me,
  onCreateCustomer,
}: {
  me: Me;
  onCreateCustomer?: () => void;
}) {
  const admin = me.role === "admin";
  const [adminScope, setAdminScope] = useState<"resellers" | "customers">("resellers");
  const isResellerList = admin && adminScope === "resellers";
  const isCustomerList = !admin || adminScope === "customers";
  const [resellers, setResellers] = useState<Reseller[]>([]);
  const [resellerFilter, setResellerFilter] = useState("");
  const [customerScopeFilter, setCustomerScopeFilter] = useState<"" | "direct">("");
  const [linkedFilter, setLinkedFilter] = useState("");
  const [copiedUsernameId, setCopiedUsernameId] = useState("");
  const copyUsernameTimerRef = useRef<number | null>(null);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("-created_at");
  const [result, setResult] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [archiveError, setArchiveError] = useState("");
  const [editing, setEditing] = useState<RecordItem | null | undefined>(
    undefined,
  );
  const [reset, setReset] = useState<Reseller | null>(null);
  const [archiving, setArchiving] = useState<RecordItem | null>(null);
  const [inspecting, setInspecting] = useState<Customer | null>(null);
  const [renewingCustomer, setRenewingCustomer] = useState<Customer | null>(null);
  const [brandingOpen, setBrandingOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const permissions = me.reseller?.permissions ?? [];
  const canRead = admin || permissions.includes("customers.read");
  const canCreateCustomerWithService =
    permissions.includes("customers.create") &&
    permissions.includes("subscriptions.create");
  const hasFilters = Boolean(
    query || status || linkedFilter || resellerFilter || customerScopeFilter,
  );
  const path = isResellerList
    ? "/admin/resellers"
    : admin
      ? "/admin/customers"
      : "/customers";

  useEffect(() => {
    return () => {
      if (copyUsernameTimerRef.current) window.clearTimeout(copyUsernameTimerRef.current);
    };
  }, []);

  async function copyServiceUsername(customerId: string, username: string) {
    const ok = await copyToClipboard(username);
    if (!ok) return;
    if (copyUsernameTimerRef.current) window.clearTimeout(copyUsernameTimerRef.current);
    setCopiedUsernameId(customerId);
    copyUsernameTimerRef.current = window.setTimeout(() => setCopiedUsernameId(""), 1800);
  }

  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    api<{ data: Reseller[] }>("/admin/resellers?per_page=100", "GET", undefined, controller.signal)
      .then((res) => setResellers(res.data))
      .catch(() => {});
    return () => controller.abort();
  }, [admin, revision]);

  useEffect(() => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      page: String(page),
      per_page: "25",
      q: query,
      status,
      sort,
    });
    if (isCustomerList && linkedFilter) params.set("linked", linkedFilter);
    if (admin && adminScope === "customers" && customerScopeFilter) {
      params.set("scope", customerScopeFilter);
    }
    if (admin && adminScope === "customers" && resellerFilter) {
      params.set("reseller_id", resellerFilter);
    }
    api<Page>(
      `${path}?${params}`,
      "GET",
      undefined,
      controller.signal,
    )
      .then(setResult)
      .catch((error) => {
        if (error.name !== "AbortError") setError(errorText(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, query, status, sort, linkedFilter, resellerFilter, customerScopeFilter, revision, path, canRead, admin, adminScope, isCustomerList]);

  function saved(message: string) {
    setEditing(undefined);
    setReset(null);
    setNotice(message);
    setRevision((value) => value + 1);
  }

  async function archive() {
    if (!archiving || busy) return;
    setBusy(true);
    setArchiveError("");
    try {
      await api(`/customers/${archiving.id}/archive`, "POST", {
        expected_version: archiving.version,
      });
      setArchiving(null);
      setArchiveError("");
      saved("مشتری بایگانی شد.");
    } catch (error) {
      setArchiveError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="section-head mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            {isResellerList ? "نمایندگان" : "مشتریان"}
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {isResellerList
              ? "حساب‌ها، دسترسی‌ها، آستانهٔ هشدار و سقف مشتریان"
              : "پرونده‌ها، وضعیت اشتراک، مصرف ترافیک، تمدید و کد QR"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {admin && (
            <AnimatedTabs
              layoutPrefix="admin-records-scope"
              label="نمای مدیریت"
              value={adminScope}
              onChange={(next) => {
                setAdminScope(next);
                setStatus("");
                setLinkedFilter("");
                setResellerFilter("");
                setCustomerScopeFilter("");
                setPage(1);
                setQuery("");
                setDraft("");
              }}
              items={[
                { id: "resellers", label: "نمایندگان" },
                { id: "customers", label: "مشتریان نمایندگان" },
              ]}
            />
          )}
          {isResellerList && (
            <MotionButton
              className="primary w-full sm:w-auto"
              onClick={() => setEditing(null)}
            >
              <Plus size={18} aria-hidden="true" />
              افزودن نماینده
            </MotionButton>
          )}
          {admin && adminScope === "customers" && (
            <>
              <MotionButton
                className="primary w-full sm:w-auto"
                onClick={() => onCreateCustomer?.()}
              >
                <Plus size={18} aria-hidden="true" />
                افزودن مشتری شخصی و تحویل اشتراک
              </MotionButton>
              <MotionButton
                className="secondary w-full sm:w-auto"
                onClick={() => setEditing(null)}
              >
                <UserPlus size={16} aria-hidden="true" />
                ثبت پروندهٔ مشتری
              </MotionButton>
            </>
          )}
          {!admin && canCreateCustomerWithService && (
            <MotionButton
              className="primary w-full sm:w-auto"
              onClick={() => onCreateCustomer?.()}
            >
              <Plus size={18} aria-hidden="true" />
              افزودن مشتری و تحویل اشتراک
            </MotionButton>
          )}
          {!admin && (
            <MotionButton
              type="button"
              className="secondary w-full sm:w-auto"
              onClick={() => setBrandingOpen(true)}
            >
              <Tag size={16} aria-hidden="true" />
              برند و فیلتر ساب V2Ray
            </MotionButton>
          )}
        </div>
      </div>

      {notice && (
        <StatusBanner tone="success" className="mb-4 text-[13px]">
          {notice}
        </StatusBanner>
      )}
      {!admin &&
        canRead &&
        permissions.includes("customers.create") &&
        !permissions.includes("subscriptions.create") && (
          <StatusBanner tone="warning" className="mb-4 text-[13px]">
            برای افزودن مشتری و تحویل اشتراک، دسترسی «صدور اشتراک» باید از مدیر سامانه فعال شود.
          </StatusBanner>
        )}

      {!canRead ? (
        <div className="panel text-sm text-muted">
          دسترسی مشاهدهٔ فهرست برای حساب شما فعال نیست.
        </div>
      ) : (
        <section className="panel" aria-label="فهرست رکوردها">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <AnimatedTabs
              layoutPrefix="records-status-tabs"
              label="فیلتر سریع وضعیت"
              value={status}
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              items={[
                { id: "", label: "همه" },
                ...(isResellerList
                  ? (["active", "suspended", "inactive"] as const)
                  : (["active", "suspended", "archived"] as const)
                ).map((code) => ({ id: code, label: statusLabel[code] })),
              ]}
            />
            {admin && adminScope === "customers" && (
              <button
                type="button"
                aria-pressed={customerScopeFilter === "direct"}
                className={`min-h-9 rounded-control border px-3 py-1.5 text-xs font-medium transition-colors ${
                  customerScopeFilter === "direct"
                    ? "border-accent bg-accent-soft font-semibold text-accent-ink"
                    : "border-border bg-surface text-muted hover:border-border-strong hover:text-foreground"
                }`}
                onClick={() => {
                  const next = customerScopeFilter === "direct" ? "" : "direct";
                  setCustomerScopeFilter(next);
                  if (next === "direct") setResellerFilter("");
                  setPage(1);
                }}
              >
                مشتریان مستقیم من
              </button>
            )}
          </div>

          <form
            className="filters mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(draft);
              setPage(1);
            }}
          >
            <div className="col-span-2 flex min-w-0 items-center gap-2 sm:contents">
              <div className="input-shell min-w-0 flex-1 sm:min-w-[220px]">
                <span className="input-adornment" aria-hidden="true">
                  <Search size={16} className="text-muted" />
                </span>
                <input
                  type="search"
                  aria-label="جست‌وجوی نام"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={isResellerList ? "جست‌وجوی نام…" : "جست‌وجوی نام، نام کاربری، تلفن یا تلگرام…"}
                  maxLength={120}
                />
                {draft && (
                  <button
                    type="button"
                    className="input-icon-btn"
                    aria-label="پاک‌کردن عبارت جست‌وجو"
                    onClick={() => {
                      setDraft("");
                      setQuery("");
                      setPage(1);
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
              <MotionButton className="secondary shrink-0 px-3.5 text-[13px]">
                جست‌وجو
              </MotionButton>
            </div>

            <AnimatedSelect
              name="status-filter"
              label="فیلتر وضعیت"
              value={status}
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={[
                { value: "", label: "همهٔ وضعیت‌ها" },
                ...(isResellerList
                  ? ["active", "suspended", "inactive"]
                  : ["active", "suspended", "archived"]
                ).map((value) => ({ value, label: statusLabel[value] })),
              ]}
              className="col-span-1 min-w-0 sm:min-w-[148px]"
            />

            {isCustomerList && (
              <AnimatedSelect
                name="linked-filter"
                label="وضعیت اتصال سرویس"
                value={linkedFilter}
                onChange={(val) => {
                  setLinkedFilter(val);
                  setPage(1);
                }}
                options={[
                  { value: "", label: "همه (متصل و آزاد)" },
                  { value: "true", label: "دارای سرویس متصل" },
                  { value: "false", label: "بدون سرویس متصل" },
                ]}
                className="col-span-1 min-w-0 sm:min-w-[155px]"
              />
            )}

            {admin && adminScope === "customers" && resellers.length > 0 && (
              <AnimatedSelect
                name="reseller-filter"
                label="فیلتر نماینده"
                value={resellerFilter}
                onChange={(val) => {
                  setResellerFilter(val);
                  if (val) setCustomerScopeFilter("");
                  setPage(1);
                }}
                options={[
                  { value: "", label: "همهٔ نمایندگان" },
                  ...resellers.map((r) => ({ value: r.id, label: r.name })),
                ]}
                className="col-span-2 min-w-0 sm:min-w-[160px]"
              />
            )}

            <AnimatedSelect
              name="sort"
              label="مرتب‌سازی"
              value={sort}
              onChange={(value) => {
                setSort(value);
                setPage(1);
              }}
              options={[
                { value: "-created_at", label: "جدیدترین" },
                { value: "created_at", label: "قدیمی‌ترین" },
                { value: "name", label: "نام صعودی" },
                { value: "-name", label: "نام نزولی" },
              ]}
              className="col-span-1 min-w-0 sm:min-w-[136px]"
            />

            <MotionButton
              type="button"
              className="icon secondary col-span-2 w-full sm:col-span-1 sm:w-11"
              aria-label="تازه‌سازی"
              onClick={() => setRevision((value) => value + 1)}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span className="text-xs sm:hidden">تازه‌سازی فهرست</span>
            </MotionButton>
          </form>

          {loading ? (
            <div role="status">
              <span className="sr-only">در حال دریافت فهرست…</span>
              <SkeletonRows rows={5} />
            </div>
          ) : error ? (
            <StatusBanner
              tone="error"
              action={
                <MotionButton
                  className="secondary"
                  onClick={() => setRevision((value) => value + 1)}
                >
                  تلاش دوباره
                </MotionButton>
              }
            >
              <p className="m-0 text-sm">{error}</p>
            </StatusBanner>
          ) : result?.data.length ? (
            <>
              <div
                className="table-scroll max-w-full overflow-x-auto"
                role="region"
                aria-label="جدول قابل پیمایش"
                tabIndex={0}
              >
                <table
                  role="table"
                  className="w-full border-collapse text-start text-[13px]"
                >
                  <thead>
                    <tr>
                      <th>نام</th>
                      {admin && !isResellerList && <th>نماینده</th>}
                      <th>{isResellerList ? "وضعیت" : "وضعیت / مصرف"}</th>
                      <th>{isResellerList ? "سقف مشتریان" : "تماس / شناسه"}</th>
                      <th>تاریخ ایجاد</th>
                      <th className="text-end">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.data.map((item) => {
                      const cust = !isResellerList ? (item as Customer) : null;
                      const ls = cust?.live_service ?? null;
                      const serviceUsername = ls?.username || cust?.connectix_username || "";
                      const dotMeta = ls ? LIVE_STATUS_DOT_META[ls.status_tone] : null;
                      const isUnlimited = ls
                        ? ls.traffic_amount === "Unlimited" || ls.traffic_amount === null
                        : false;
                      const totalTraffic =
                        ls && typeof ls.traffic_amount === "number" ? ls.traffic_amount : null;
                      const remTraffic =
                        ls && typeof ls.remaining_traffic === "number"
                          ? ls.remaining_traffic
                          : totalTraffic !== null
                            ? Math.max(0, totalTraffic - (ls?.used_traffic ?? 0))
                            : null;
                      const remPct =
                        ls && typeof ls.remaining_percent === "number"
                          ? Math.max(0, Math.min(100, ls.remaining_percent))
                          : totalTraffic && totalTraffic > 0 && remTraffic !== null
                            ? Math.max(0, Math.min(100, Math.round((remTraffic / totalTraffic) * 100)))
                            : 0;
                      const barColor =
                        remPct > 50
                          ? "bg-emerald-500"
                          : remPct >= 20
                            ? "bg-amber-500"
                            : "bg-rose-500";
                      const expireDateText = ls?.expire_date
                        ? new Date(ls.expire_date).toLocaleDateString("fa-IR")
                        : "";
                      return (
                      <tr key={item.id}>
                        <td className="font-medium text-foreground">
                          <span className="mobile-label" aria-hidden="true">
                            نام
                          </span>
                          <div className="min-w-0 flex flex-col items-end gap-0.5 text-end md:items-start md:text-start">
                            <span className="inline-flex max-w-full flex-wrap items-center justify-end gap-1.5 md:justify-start">
                              <span>{item.name}</span>
                              {cust?.connectix_client_id && !ls && (
                                <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-accent-ink">
                                  متصل
                                </span>
                              )}
                            </span>
                            {cust && serviceUsername && (
                              <span className="inline-flex max-w-full items-center gap-1.5 text-[11px] font-normal text-muted">
                                {dotMeta && (
                                  <span
                                    className={`inline-block size-2 shrink-0 rounded-full ${dotMeta.dotClass}`}
                                    title={dotMeta.title}
                                    aria-label={dotMeta.title}
                                  />
                                )}
                                <bdi dir="ltr" className="max-w-[165px] truncate">
                                  {serviceUsername}
                                </bdi>
                                <button
                                  type="button"
                                  className="inline-flex size-8 min-h-8 shrink-0 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted transition-colors hover:bg-surface-secondary hover:text-foreground"
                                  title="کپی نام کاربری"
                                  aria-label={`کپی نام کاربری ${serviceUsername}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void copyServiceUsername(cust.id, serviceUsername);
                                  }}
                                >
                                  {copiedUsernameId === cust.id ? (
                                    <Check size={12} className="text-emerald-500" aria-hidden="true" />
                                  ) : (
                                    <Copy size={11} aria-hidden="true" />
                                  )}
                                </button>
                              </span>
                            )}
                          </div>
                        </td>
                        {admin && !isResellerList && (
                          <td className="text-xs text-muted">
                            <span className="mobile-label" aria-hidden="true">نماینده</span>
                            {cust?.is_direct_admin ? (
                              <span className="inline-flex items-center rounded-full border border-accent-border bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-accent-ink">
                                فروش مستقیم
                              </span>
                            ) : (
                              <span className="min-w-0 truncate">{cust?.reseller_name || "—"}</span>
                            )}
                          </td>
                        )}
                        <td>
                          <span className="mobile-label" aria-hidden="true">
                            {isResellerList ? "وضعیت" : "وضعیت / مصرف"}
                          </span>
                          {ls ? (
                            <div className="grid w-full min-w-[155px] max-w-[215px] gap-1 text-[11px] tabular-nums">
                              <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-between">
                                {isUnlimited ? (
                                  <span className="inline-flex items-center gap-1 text-muted">
                                    <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-ink">
                                      ∞ نامحدود
                                    </span>
                                    <span>مصرف: {formatTrafficGb(ls.used_traffic)} گیگ</span>
                                  </span>
                                ) : totalTraffic !== null && remTraffic !== null ? (
                                  <span className="font-medium text-foreground">
                                    باقیمانده {formatTrafficGb(remTraffic)} / کل {formatTrafficGb(totalTraffic)} گیگ
                                  </span>
                                ) : (
                                  <span className="text-muted">{ls.status_label}</span>
                                )}
                                {ls.is_expired || (ls.days_remaining !== null && ls.days_remaining <= 0) ? (
                                  <span
                                    className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400"
                                    title={expireDateText ? `تاریخ انقضا: ${expireDateText}` : "منقضی"}
                                  >
                                    منقضی
                                  </span>
                                ) : ls.days_remaining !== null ? (
                                  <span
                                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                      ls.days_remaining <= 3
                                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                                        : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                                    }`}
                                    title={expireDateText ? `تاریخ انقضا: ${expireDateText}` : undefined}
                                  >
                                    {digits(ls.days_remaining)} روز مانده
                                  </span>
                                ) : !ls.is_activated ? (
                                  <span
                                    className="rounded-full bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-400"
                                    title="آمادهٔ اولین اتصال"
                                  >
                                    آمادهٔ اتصال
                                  </span>
                                ) : !ls.is_active ? (
                                  <span className="rounded-full bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted">
                                    غیرفعال
                                  </span>
                                ) : null}
                              </div>
                              {!isUnlimited && totalTraffic !== null && (
                                <div
                                  className="h-[5px] w-full overflow-hidden rounded-full bg-surface-secondary"
                                  title={`${digits(remPct)}٪ حجم باقیمانده`}
                                >
                                  <div
                                    className={`h-full rounded-full transition-all ${barColor}`}
                                    style={{ width: `${remPct}%` }}
                                  />
                                </div>
                              )}
                              {expireDateText && (
                                <span className="text-[10px] text-muted">
                                  انقضا: {expireDateText}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className={`badge ${item.status}`}>
                              {statusLabel[item.status]}
                            </span>
                          )}
                        </td>
                        <td className="tabular-nums">
                          <span className="mobile-label" aria-hidden="true">
                            {isResellerList ? "سقف مشتریان" : "تماس"}
                          </span>
                          {isResellerList ? (
                            digits((item as Reseller).max_customers)
                          ) : (
                            <bdi className="min-w-0 truncate text-muted">
                              {cust?.phone ||
                                cust?.telegram_id ||
                                cust?.email ||
                                "—"}
                            </bdi>
                          )}
                        </td>
                        <td className="text-muted tabular-nums">
                          <span className="mobile-label" aria-hidden="true">
                            تاریخ ایجاد
                          </span>
                          {new Date(item.created_at).toLocaleDateString(
                            "fa-IR",
                          )}
                        </td>
                        <td>
                          <span className="mobile-label" aria-hidden="true">
                            عملیات
                          </span>
                          <div className="row-actions flex flex-wrap justify-end gap-2">
                            {!isResellerList &&
                              item.status !== "archived" &&
                              Boolean(cust?.connectix_client_id) &&
                              (admin || permissions.includes("subscriptions.renew")) && (
                                <MotionButton
                                  className="primary px-3 py-1.5 text-xs"
                                  onClick={() => setRenewingCustomer(cust!)}
                                >
                                  <Zap size={14} aria-hidden="true" />
                                  تمدید سریع
                                </MotionButton>
                              )}
                            {!isResellerList && (admin || permissions.includes("subscriptions.read")) && (
                              <MotionButton
                                className="secondary px-3 py-1.5 text-xs"
                                onClick={() => setInspecting(cust!)}
                              >
                                <ShieldCheck size={14} aria-hidden="true" />
                                مدیریت سرویس
                              </MotionButton>
                            )}
                            {item.status !== "archived" &&
                              (admin ||
                                permissions.includes("customers.update")) && (
                                <MotionButton
                                  className="secondary px-3 py-1.5 text-xs"
                                  onClick={() => setEditing(item)}
                                >
                                  ویرایش
                                </MotionButton>
                              )}
                            {isResellerList && (
                              <MotionButton
                                className="secondary px-3 py-1.5 text-xs"
                                onClick={() => setReset(item as Reseller)}
                              >
                                گذرواژه
                              </MotionButton>
                            )}
                            {!admin &&
                              item.status !== "archived" &&
                              permissions.includes("customers.archive") && (
                                <MotionButton
                                  className="danger px-3 py-1.5 text-xs"
                                  onClick={() => {
                                    setArchiveError("");
                                    setArchiving(item);
                                  }}
                                >
                                  بایگانی
                                </MotionButton>
                              )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={page}
                totalPages={result.meta.total_pages}
                totalCount={result.meta.total}
                onPrev={() => setPage(page - 1)}
                onNext={() => setPage(page + 1)}
                unit="رکورد"
              />
            </>
          ) : (
            <EmptyState
              icon={<Users size={24} aria-hidden="true" />}
              title={hasFilters ? "نتیجه‌ای پیدا نشد" : "هنوز رکوردی ثبت نشده"}
              description={
                hasFilters
                  ? "فیلترها را تغییر دهید یا پاک کنید."
                  : "برای شروع از دکمهٔ افزودن استفاده کنید."
              }
              action={
                hasFilters ? (
                  <button
                    type="button"
                    className="secondary text-xs"
                    onClick={() => {
                      setQuery("");
                      setDraft("");
                      setStatus("");
                      setLinkedFilter("");
                      setResellerFilter("");
                      setCustomerScopeFilter("");
                      setPage(1);
                    }}
                  >
                    پاک‌کردن فیلترها
                  </button>
                ) : undefined
              }
            />
          )}
        </section>
      )}

      <AnimatePresence initial={false}>
        {editing !== undefined && (
          <RecordForm
            item={editing}
            admin={admin}
            adminCustomerMode={admin && adminScope === "customers"}
            me={me}
            saved={saved}
            close={() => setEditing(undefined)}
          />
        )}
        {reset && (
          <ResetForm
            tenant={reset}
            close={() => setReset(null)}
            saved={saved}
          />
        )}
        {archiving && (
          <ConfirmDialog
            title="بایگانی مشتری"
            description={`مشتری «${archiving.name}» بایگانی شود؟`}
            details="پرونده حفظ می‌شود. این کار سرویس اشتراک را به‌طور خودکار غیرفعال نمی‌کند."
            confirmLabel="بایگانی مشتری"
            busyLabel="در حال بایگانی…"
            busy={busy}
            error={archiveError}
            onConfirm={archive}
            onClose={() => {
              if (!busy) {
                setArchiving(null);
                setArchiveError("");
              }
            }}
          />
        )}
        {inspecting && (
          <CustomerServiceModal
            customer={inspecting}
            admin={admin}
            canUpdate={admin || permissions.includes("subscriptions.manage")}
            canRenew={admin || permissions.includes("subscriptions.renew")}
            onOrderCompleted={() => setRevision((v) => v + 1)}
            close={() => setInspecting(null)}
          />
        )}
        {renewingCustomer && (
          <QuickRenewModal
            customer={renewingCustomer}
            admin={admin}
            onRenewed={() => setRevision((v) => v + 1)}
            completed={(msg) => {
              setRenewingCustomer(null);
              saved(msg);
            }}
            close={() => setRenewingCustomer(null)}
          />
        )}
        {brandingOpen && (
          <BrandingModal
            fallbackBrand={me.reseller?.name ?? ""}
            saved={(msg) => {
              setBrandingOpen(false);
              setNotice(msg);
            }}
            close={() => setBrandingOpen(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

function CustomerServiceModal({
  customer,
  admin,
  canUpdate,
  canRenew,
  onOrderCompleted,
  close,
}: {
  customer: Customer;
  admin: boolean;
  canUpdate: boolean;
  canRenew: boolean;
  onOrderCompleted: () => void;
  close: () => void;
}) {
  const [tab, setTab] = useState<"status" | "connect" | "guard" | "history">("status");
  const [detail, setDetail] = useState<CustomerConnectixDetail | null>(null);
  const [plans, setPlans] = useState<ConnectixPlan[]>([]);
  const [walletAvailable, setWalletAvailable] = useState<number | null>(null);
  const [renewPlanId, setRenewPlanId] = useState("");
  const [renewExtraUsersCount, setRenewExtraUsersCount] = useState(0);
  const [renewKey, setRenewKey] = useState(newIdempotencyKey);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [extendDays, setExtendDays] = useState("3");
  const [newPassword, setNewPassword] = useState("");
  const [notes, setNotes] = useState("");
  const [childProtection, setChildProtection] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [revision, setRevision] = useState(0);
  const [deletingPlan, setDeletingPlan] = useState<ConnectixPlanSnapshot | null>(null);
  const [confirmDeleteClient, setConfirmDeleteClient] = useState(false);
  const [confirmRotateSub, setConfirmRotateSub] = useState(false);
  const [confirmReplaceSub, setConfirmReplaceSub] = useState(false);
  const [replaceKey, setReplaceKey] = useState(newIdempotencyKey);
  const [deleteError, setDeleteError] = useState("");
  const [rotateError, setRotateError] = useState("");
  const [replaceError, setReplaceError] = useState("");
  const copyTimerRef = useRef<number | null>(null);

  const cxBasePath = admin
    ? `/admin/customers/${customer.id}/connectix`
    : `/customers/${customer.id}/connectix`;
  const ordersEndpoint = admin ? "/admin/orders" : "/orders";

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const detailPath = admin
      ? `/admin/customers/${customer.id}/overview`
      : `/customers/${customer.id}/connectix`;
    const detailPromise = api<{ data: CustomerConnectixDetail }>(
      detailPath,
      "GET",
      undefined,
      controller.signal,
    );
    const plansPromise = admin
      ? api<{ data: { plans?: PlanPolicyRow[] } }>("/admin/plans", "GET", undefined, controller.signal)
          .then((res) => ({ plans: mapAdminPlans(res.data?.plans ?? []), wallet: null as number | null }))
          .catch(() => ({ plans: [] as ConnectixPlan[], wallet: null as number | null }))
      : api<{ data: DashboardData }>("/dashboard?days=30", "GET", undefined, controller.signal)
          .then((res) => ({
            plans: res.data.connectix.enabled_plans ?? [],
            wallet: res.data.wallet?.available ?? null,
          }))
          .catch(() => ({ plans: [] as ConnectixPlan[], wallet: null as number | null }));

    Promise.all([detailPromise, plansPromise])
      .then(([res, extra]) => {
        if (controller.signal.aborted) return;
        setDetail(res.data);
        setNotes(res.data.connectix?.notes ?? "");
        setChildProtection(Boolean(res.data.connectix?.is_child_protection_enabled));
        setPlans(extra.plans);
        setRenewPlanId((prev) =>
          prev && extra.plans.some((p) => p.id === prev) ? prev : (extra.plans[0]?.id ?? ""),
        );
        setWalletAvailable(extra.wallet);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [customer.id, admin, revision]);

  async function toggleActive(nextState: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`${cxBasePath}/toggle-active`, "POST", {
        is_active: nextState,
      });
      setNotice(nextState ? "اشتراک فعال شد." : "اشتراک موقتاً غیرفعال شد.");
      setRevision((v) => v + 1);
      onOrderCompleted();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function extendPlan(clientPlanId: string) {
    if (busy) return;
    const daysNum = Number(normalizeDigits(extendDays));
    if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 100) {
      setError("تعداد روز تمدید باید بین ۱ تا ۱۰۰ باشد.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`${cxBasePath}/extend`, "POST", {
        client_plan_id: clientPlanId,
        extend_days: daysNum,
      });
      setNotice(`اشتراک به مدت ${digits(daysNum)} روز تمدید شد.`);
      setRevision((v) => v + 1);
      onOrderCompleted();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveServiceSettings(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmedPassword = newPassword.trim();
    if (trimmedPassword && (trimmedPassword.length < 5 || trimmedPassword.length > 12)) {
      setError("گذرواژهٔ جدید سرویس باید بین ۵ تا ۱۲ نویسه باشد.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`${cxBasePath}/update`, "POST", {
        ...(trimmedPassword ? { password: trimmedPassword } : {}),
        notes,
        is_child_protection_enabled: childProtection,
      });
      setNewPassword("");
      setNotice("تنظیمات سرویس مشتری ذخیره شد.");
      setRevision((v) => v + 1);
      onOrderCompleted();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function deletePlan() {
    if (busy || !deletingPlan) return;
    setBusy(true);
    setDeleteError("");
    setError("");
    setNotice("");
    try {
      const res = await api<{
        data: { ok: boolean; message?: string; refund_message?: string };
      }>(`${cxBasePath}/delete-plan`, "POST", {
        client_plan_id: deletingPlan.id,
      });
      const baseMsg = res.data?.message || `طرح «${deletingPlan.title}» حذف شد.`;
      const refundMsg = res.data?.refund_message?.trim();
      setDeletingPlan(null);
      setNotice(refundMsg ? `${baseMsg} — ${refundMsg}` : baseMsg);
      setRevision((v) => v + 1);
      onOrderCompleted();
    } catch (err) {
      setDeleteError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteClient() {
    if (busy) return;
    setBusy(true);
    setDeleteError("");
    setError("");
    setNotice("");
    try {
      const res = await api<{
        data: { ok: boolean; message?: string; refund_message?: string };
      }>(`${cxBasePath}/delete`, "POST");
      const baseMsg = res.data?.message || "اکانت سرویس از سرور مرکزی حذف شد.";
      const refundMsg = res.data?.refund_message?.trim();
      setConfirmDeleteClient(false);
      setNotice(refundMsg ? `${baseMsg} — ${refundMsg}` : baseMsg);
      setRevision((v) => v + 1);
      onOrderCompleted();
    } catch (err) {
      setDeleteError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function renewWithPlan() {
    if (busy || !renewPlanId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{ data: { order: { status: string; plan_title: string } } }>(
        ordersEndpoint,
        "POST",
        {
          operation: "add_plan",
          customer_id: customer.id,
          plan_id: renewPlanId,
          idempotency_key: renewKey,
          ...(effectiveRenewExtraUsers > 0 ? { extra_users_count: effectiveRenewExtraUsers } : {}),
        },
      );
      setRenewKey(newIdempotencyKey());
      setRenewExtraUsersCount(0);
      if (res.data.order.status === "unknown") {
        setNotice("پاسخ قطعی دریافت نشد؛ سفارش با وضعیت «نیازمند بررسی دستی» ثبت و مبلغ رزرو ماند.");
      } else {
        setNotice(`طرح «${res.data.order.plan_title}» برای مشتری ثبت شد.`);
      }
      setRevision((v) => v + 1);
      onOrderCompleted();
    } catch (err) {
      setError(errorText(err));
      if (isDefinitiveClientError(err)) {
        setRenewKey(newIdempotencyKey());
      }
    } finally {
      setBusy(false);
    }
  }

  async function replaceSubWithPlan() {
    if (busy || !renewPlanId) return;
    setBusy(true);
    setReplaceError("");
    setError("");
    setNotice("");
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    const rnd = new Uint8Array(6);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(rnd);
    } else {
      for (let i = 0; i < rnd.length; i += 1) rnd[i] = Math.floor(Math.random() * 256);
    }
    const autoPwd = Array.from(rnd, (b) => alphabet[b % alphabet.length]).join("");
    try {
      const res = await api<{
        data: { order: { status: string; plan_title: string } };
      }>(ordersEndpoint, "POST", {
        operation: "create_client",
        customer_id: customer.id,
        customer_name: customer.name,
        plan_id: renewPlanId,
        vpn_password: autoPwd,
        idempotency_key: replaceKey,
        replace_existing: true,
        ...(effectiveRenewExtraUsers > 0 ? { extra_users_count: effectiveRenewExtraUsers } : {}),
      });
      setReplaceKey(newIdempotencyKey());
      setConfirmReplaceSub(false);
      if (res.data.order.status === "unknown") {
        setNotice("پاسخ قطعی دریافت نشد؛ سفارش جایگزینی با وضعیت «نیازمند بررسی دستی» ثبت شد.");
      } else {
        setNotice(
          `ساب کاملاً جدید با طرح «${res.data.order.plan_title}» روی همین مشتری ساخته شد (مشتری حذف نشد و لینک قبلی باطل گردید).`,
        );
        setTab("connect");
      }
      setRevision((v) => v + 1);
      onOrderCompleted();
    } catch (err) {
      setReplaceError(errorText(err));
      if (isDefinitiveClientError(err)) {
        setReplaceKey(newIdempotencyKey());
      }
    } finally {
      setBusy(false);
    }
  }

  async function rotateSubLink() {
    if (busy) return;
    setBusy(true);
    setRotateError("");
    setError("");
    setNotice("");
    try {
      const res = await api<{
        data: { subscription_link: string; qr_svg_data_uri: string };
      }>(`${cxBasePath}/rotate-sub-link`, "POST", {});
      setDetail((prev) =>
        prev && prev.connectix
          ? {
              ...prev,
              connectix: {
                ...prev.connectix,
                subscription_link: res.data.subscription_link,
                qr_svg_data_uri: res.data.qr_svg_data_uri,
              },
            }
          : prev,
      );
      setConfirmRotateSub(false);
      setCopied(false);
      setNotice("لینک اشتراک جدید ساخته شد و لینک قبلی غیرفعال گردید.");
    } catch (err) {
      setRotateError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function copyLink(url: string) {
    setError("");
    const ok = await copyToClipboard(url);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    if (ok) {
      setCopied(true);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } else {
      setError("مرورگر اجازهٔ کپی خودکار را نداد؛ نشانی را دستی کپی کنید.");
    }
  }

  const cx = detail?.connectix;
  const plan = cx?.active_plan;
  const used = plan?.used_traffic ?? 0;
  const quota = typeof plan?.traffic_amount === "number" ? plan.traffic_amount : null;
  const remaining =
    plan?.remaining_traffic !== undefined
      ? plan.remaining_traffic
      : quota !== null
        ? Math.max(0, Math.round((quota - used) * 100) / 100)
        : plan?.traffic_amount === "Unlimited"
          ? "Unlimited"
          : null;
  const pct = quota && quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;
  const selectedRenewPlan = plans.find((p) => p.id === renewPlanId);
  const renewBaseCost = selectedRenewPlan?.reseller_price_toman ?? selectedRenewPlan?.sell_price ?? 0;
  const renewBaseRetail = selectedRenewPlan?.retail_price_toman ?? renewBaseCost;
  const renewExtraWholesaleUnit = selectedRenewPlan?.extra_user_wholesale_price_toman ?? 0;
  const renewExtraRetailUnit =
    selectedRenewPlan?.extra_user_retail_price_toman &&
    selectedRenewPlan.extra_user_retail_price_toman > 0
      ? selectedRenewPlan.extra_user_retail_price_toman
      : renewExtraWholesaleUnit;
  const renewExtraEnabled = renewExtraWholesaleUnit > 0 || renewExtraRetailUnit > 0;
  const effectiveRenewExtraUsers = renewExtraEnabled ? renewExtraUsersCount : 0;
  const renewBaseDevices = Math.max(1, selectedRenewPlan?.count_of_devices || 1);
  const renewCost = admin
    ? renewBaseCost
    : renewBaseCost + effectiveRenewExtraUsers * renewExtraWholesaleUnit;
  const renewRetail = admin
    ? renewBaseRetail + effectiveRenewExtraUsers * renewExtraWholesaleUnit
    : renewBaseRetail + effectiveRenewExtraUsers * renewExtraRetailUnit;
  const renewProfit = renewRetail - renewCost;
  const renewInsufficient = !admin && walletAvailable !== null && renewCost > walletAvailable;
  const canExtend = Boolean(canRenew && plan?.id && plan.traffic_amount !== "Unlimited");

  useEffect(() => {
    if (!renewExtraEnabled && renewExtraUsersCount !== 0) {
      setRenewExtraUsersCount(0);
    }
  }, [renewExtraEnabled, renewExtraUsersCount]);

  return (
    <>
      <Modal
        title={`مدیریت سرویس مشتری · ${customer.name}`}
        wide
        close={() => {
          if (!busy && !deletingPlan && !confirmDeleteClient && !confirmRotateSub && !confirmReplaceSub) close();
        }}
      >
        <div className="mb-4">
          <AnimatedTabs
            layoutPrefix="customer-detail-tabs"
            label="بخش‌های پرونده مشتری"
            value={tab}
            onChange={setTab}
            items={[
              { id: "status", label: "وضعیت و مصرف", icon: <Activity size={14} /> },
              { id: "connect", label: "لینک اتصال و QR کد", icon: <QrCode size={14} /> },
              { id: "guard", label: "دستگاه‌ها و قفل IP", icon: <ShieldCheck size={14} /> },
              { id: "history", label: "طرح‌ها، سفارش‌ها و رویدادها", icon: <History size={14} /> },
            ]}
          />
        </div>

        {notice && (
          <StatusBanner tone="success" className="mb-3 text-xs">
            {notice}
          </StatusBanner>
        )}
        {error && (
          <StatusBanner tone="error" className="mb-3 text-[13px]">
            {error}
          </StatusBanner>
        )}

        {loading ? (
          <p className="m-0 py-6 text-sm text-muted">در حال دریافت اطلاعات سرویس…</p>
        ) : tab === "guard" ? (
          <CustomerSubGuardPanel
            customerId={customer.id}
            admin={admin}
            canManage={canUpdate}
          />
        ) : tab === "history" ? (
          <div className="grid gap-4 text-[13px]">
            {cx?.plans && cx.plans.length > 0 && (
              <div>
                <h3 className="m-0 mb-2 text-xs font-semibold text-muted">فهرست بسته‌های سرویس</h3>
                <ul className="m-0 grid list-none gap-2 p-0">
                  {cx.plans.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs"
                    >
                      <strong className="text-foreground">{p.title}</strong>
                      <span className="text-muted tabular-nums">
                        مصرف: {digits(Number(p.used_traffic.toFixed(2)))} از{" "}
                        {p.traffic_amount === "Unlimited" || p.traffic_amount === null
                          ? "نامحدود"
                          : `${digits(Number(p.traffic_amount))} گیگ`}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`badge ${p.is_active ? "active" : p.is_in_queue ? "suspended" : "inactive"}`}>
                          {p.is_active ? "فعال" : p.is_in_queue ? "در صف" : "پایان‌یافته"}
                        </span>
                        {canUpdate && (p.is_active || p.is_in_queue) && (
                          <button
                            type="button"
                            className="danger min-h-8 px-2.5 py-1 text-[11.5px]"
                            disabled={busy}
                            onClick={() => {
                              setDeleteError("");
                              setDeletingPlan(p);
                            }}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                            لغو / حذف پلن
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <h3 className="m-0 mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted">
                <ShoppingBag size={13} aria-hidden="true" />
                تاریخچهٔ سفارش‌های مشتری ({digits(detail?.orders?.length ?? 0)})
              </h3>
              {detail?.orders?.length ? (
                <ul className="m-0 grid list-none gap-2 p-0">
                  {detail.orders.map((ord) => (
                    <li
                      key={ord.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="text-foreground">{ord.plan_title}</strong>
                        {(ord.extra_users_count ?? 0) > 0 && (
                          <span className="inline-flex items-center rounded-full border border-accent-border bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-accent-ink tabular-nums">
                            +{digits(ord.extra_users_count)} کاربر اضافه
                          </span>
                        )}
                        <span className="text-muted">
                          ({orderStatusLabels[ord.status] ?? ord.status})
                        </span>
                      </div>
                      <span className="tabular-nums text-muted">
                        همکاری: {digits(ord.wholesale_price_toman ?? ord.amount_toman)} · فروش:{" "}
                        {digits(ord.retail_price_toman ?? ord.amount_toman)} تومان
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-xs text-muted">هنوز سفارشی برای این مشتری ثبت نشده است.</p>
              )}
            </div>

            <div>
              <h3 className="m-0 mb-2 text-xs font-semibold text-muted">
                رویدادهای فعالیت مشتری ({digits(detail?.activities?.length ?? 0)})
              </h3>
              {detail?.activities?.length ? (
                <ul className="m-0 grid list-none gap-1.5 p-0">
                  {detail.activities.map((act) => (
                    <li
                      key={act.id}
                      className="flex items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs"
                    >
                      <span className="text-foreground">{auditLabels[act.action] ?? act.action}</span>
                      <span className="tabular-nums text-muted">
                        {new Date(act.created_at).toLocaleString("fa-IR")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-xs text-muted">رویدادی ثبت نشده است.</p>
              )}
            </div>
          </div>
        ) : !detail?.linked ? (
          <div className="grid gap-3 rounded-control border border-dashed border-border-strong bg-surface-tertiary p-5 text-center text-sm text-muted">
            <p className="m-0">
              این مشتری هنوز به اشتراک فعال متصل نیست. می‌توانید مستقیماً روی همین پروندهٔ مشتری اشتراک جدید صادر کنید (بدون نیاز به حذف مشتری):
            </p>
            {(admin || canUpdate) && plans.length > 0 && (
              <div className="mx-auto flex w-full max-w-md flex-wrap items-center justify-center gap-2 pt-1">
                <AnimatedSelect
                  name="initial_link_plan_select"
                  label="طرح اشتراک جدید"
                  value={renewPlanId}
                  onChange={(next) => {
                    setRenewPlanId(next);
                    setReplaceKey(newIdempotencyKey());
                  }}
                  options={plans.map((p) => ({
                    value: p.id,
                    label: `${p.title} (${digits(p.reseller_price_toman ?? p.sell_price)} تومان)`,
                  }))}
                  className="min-w-[200px] flex-1 text-right"
                />
                <MotionButton
                  type="button"
                  className="primary px-3.5 py-2 text-xs"
                  disabled={busy || renewInsufficient}
                  onClick={() => {
                    setReplaceError("");
                    setConfirmReplaceSub(true);
                  }}
                >
                  صدور اشتراک جدید روی این مشتری
                </MotionButton>
              </div>
            )}
          </div>
        ) : !cx ? (
          <div className="rounded-control border border-dashed border-border-strong bg-surface-tertiary p-6 text-center text-sm text-muted">
            اطلاعات اشتراک از سرور مرکزی دریافت نشد ({detail.reason === "not_configured" ? "کلید اتصال تنظیم نشده" : "خطای ارتباط"}).
          </div>
        ) : tab === "connect" ? (
          <div className="grid min-w-0 grid-cols-1 gap-4 text-[13px]">
            {cx.subscription_link ? (
              <>
                <div className="flex flex-col items-center gap-3 rounded-control border border-border bg-surface-tertiary p-5">
                  {cx.qr_svg_data_uri ? (
                    <img
                      src={cx.qr_svg_data_uri}
                      alt={`کد QR اشتراک ${cx.username}`}
                      className="size-48 rounded-control border border-border bg-white p-2"
                    />
                  ) : (
                    <p className="m-0 text-xs text-muted">تولید تصویر QR ممکن نشد.</p>
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {cx.qr_svg_data_uri && (
                      <a
                        href={cx.qr_svg_data_uri}
                        download={`${cx.username || "subscription"}-qr.svg`}
                        className="secondary inline-flex min-h-10 items-center gap-1.5 rounded-control border border-border px-3 text-xs font-medium text-foreground no-underline"
                      >
                        <Download size={14} aria-hidden="true" />
                        ذخیرهٔ کد QR
                      </a>
                    )}
                    <MotionButton
                      type="button"
                      className="secondary px-3 text-xs"
                      onClick={() => copyLink(cx.subscription_link!)}
                    >
                      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      {copied ? "لینک کپی شد" : "کپی لینک اتصال"}
                    </MotionButton>
                    {(admin || canUpdate) && (
                      <MotionButton
                        type="button"
                        className="secondary px-3 text-xs"
                        disabled={busy}
                        onClick={() => {
                          setRotateError("");
                          setConfirmRotateSub(true);
                        }}
                      >
                        <RefreshCw size={14} aria-hidden="true" />
                        تعویض لینک ساب
                      </MotionButton>
                    )}
                  </div>
                </div>
                <CopyValueField
                  label="نشانی اشتراک"
                  value={cx.subscription_link}
                />
                {(admin || canUpdate) && plans.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-accent-border/70 bg-accent-soft/25 px-3.5 py-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <strong className="block text-foreground">
                        لینک ساب مشتری مشکل خورده؟ ساب جایگزین بسازید (بدون حذف مشتری)
                      </strong>
                      <span className="mt-0.5 block text-[11.5px] text-muted">
                        یک اکانت و لینک ساب کاملاً جدید روی همین پروندهٔ مشتری ساخته می‌شود و تاریخچهٔ مشتری حفظ می‌گردد.
                      </span>
                    </div>
                    <MotionButton
                      type="button"
                      className="secondary min-h-9 shrink-0 px-3 text-xs"
                      disabled={busy}
                      onClick={() => {
                        setReplaceError("");
                        setConfirmReplaceSub(true);
                      }}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      ساخت ساب جایگزین
                    </MotionButton>
                  </div>
                )}
              </>
            ) : (
              <p className="m-0 rounded-control border border-dashed border-border-strong bg-surface-tertiary p-5 text-center text-xs text-muted">
                لینک اتصال از سرور مرکزی ارائه نشده است.
              </p>
            )}
          </div>
        ) : (
          <div className="grid gap-3 text-[13px]">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3 py-2">
                <span className="text-muted">نام کاربری سرویس</span>
                <strong className="text-foreground" dir="ltr">{cx.username}</strong>
              </div>
              <div className="flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3 py-2">
                <span className="text-muted">وضعیت سرویس</span>
                <span className={`badge ${cx.is_expired ? "suspended" : cx.is_active ? "active" : "inactive"}`}>
                  {cx.is_expired ? "منقضی" : cx.is_active ? "فعال" : "غیرفعال"}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs">
                <span className="text-muted">سقف دستگاه اشتراک</span>
                <strong className="text-foreground tabular-nums">
                  {digits(cx.count_of_devices || 1)} دستگاه
                </strong>
              </div>
              <div className="flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs">
                <span className="text-muted">سفارش‌های ثبت‌شده</span>
                <strong className="text-foreground tabular-nums">
                  {digits(detail?.orders?.length ?? 0)} سفارش
                </strong>
              </div>
            </div>

            {plan && (
              <div className="grid gap-2 rounded-control border border-border bg-surface-tertiary px-3.5 py-3">
                <div className="flex items-center justify-between">
                  <span className="text-muted">طرح فعال ({digits(cx.count_of_devices)} دستگاه)</span>
                  <strong className="text-foreground">{plan.title}</strong>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
                  <div className="rounded border border-border bg-surface px-2 py-1.5">
                    <span className="block text-[11px] text-muted">مصرف‌شده</span>
                    <strong className="text-foreground">{digits(Number(used.toFixed(2)))} گیگ</strong>
                  </div>
                  <div className="rounded border border-border bg-surface px-2 py-1.5">
                    <span className="block text-[11px] text-muted">حجم کل</span>
                    <strong className="text-foreground">
                      {quota === null ? "نامحدود" : `${digits(quota)} گیگ`}
                    </strong>
                  </div>
                  <div className="rounded border border-border bg-surface px-2 py-1.5">
                    <span className="block text-[11px] text-muted">باقیمانده</span>
                    <strong className="text-success">
                      {remaining === "Unlimited"
                        ? "نامحدود"
                        : remaining !== null
                          ? `${digits(Number(remaining))} گیگ`
                          : "ناموجود"}
                    </strong>
                  </div>
                </div>
                {quota !== null && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary">
                    <div className="h-full rounded-full bg-accent-ink" style={{ width: `${pct}%` }} />
                  </div>
                )}
                <div className="flex flex-wrap justify-between gap-2 text-[11.5px] text-muted tabular-nums">
                  <span>شروع: {plan.activated_at ? new Date(plan.activated_at).toLocaleDateString("fa-IR") : "نامشخص"}</span>
                  <span>انقضا: {cx.expire_date ? new Date(cx.expire_date).toLocaleDateString("fa-IR") : "نامشخص"}</span>
                </div>
              </div>
            )}

            {(canUpdate || canRenew) && (
              <>
                {(canUpdate || canExtend) && (
                  <FormSection
                    title="کنترل وضعیت و تمدید زمانی"
                    description="فعال‌سازی یا توقف لحظه‌ای سرویس و افزودن روزهای اعتبار"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {canUpdate && (
                        <MotionButton
                          type="button"
                          className={cx.is_active ? "danger px-3 py-1.5 text-xs" : "primary px-3 py-1.5 text-xs"}
                          disabled={busy}
                          onClick={() => toggleActive(!cx.is_active)}
                        >
                          {cx.is_active ? "غیرفعال‌سازی موقت" : "فعال‌سازی اشتراک"}
                        </MotionButton>
                      )}
                      {canExtend && plan?.id && (
                        <div className="flex items-center gap-1.5">
                          <div className="input-shell min-h-9 w-28 px-2">
                            <input
                              value={extendDays}
                              onChange={(e) => setExtendDays(e.target.value)}
                              dir="ltr"
                              inputMode="numeric"
                              aria-label="تعداد روز تمدید"
                              className="min-h-8 text-center text-xs"
                            />
                            <span className="input-adornment text-[11px]">روز</span>
                          </div>
                          <MotionButton
                            type="button"
                            className="secondary px-3 py-1.5 text-xs"
                            disabled={busy}
                            onClick={() => extendPlan(plan.id)}
                          >
                            تمدید روز
                          </MotionButton>
                        </div>
                      )}
                    </div>
                  </FormSection>
                )}

                {canRenew && plans.length > 0 && (
                  <FormSection
                    title="تمدید یا تغییر با خرید طرح جدید"
                    description={
                      admin
                        ? "کسر از اعتبار پنل اصلی و اعمال فوری روی اشتراک"
                        : "کسر هزینهٔ همکاری از کیف پول و اعمال فوری روی اشتراک"
                    }
                  >
                    {admin ? (
                      <div className="mb-2 rounded-control border border-accent-border bg-accent-soft px-3 py-2 text-xs font-medium text-accent-ink">
                        فروش مستقیم مدیر (کسر از اعتبار پنل اصلی)
                      </div>
                    ) : (
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface px-3 py-2 text-xs">
                        <span className="text-muted">موجودی کیف پول شما:</span>
                        {walletAvailable === null ? (
                          <span className="text-muted">موجودی: دسترسی مشاهده غیرفعال است</span>
                        ) : (
                          <strong className="font-semibold text-foreground tabular-nums">
                            {digits(walletAvailable)} تومان
                          </strong>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <AnimatedSelect
                        name="renew_plan_select"
                        label="طرح تمدید"
                        value={renewPlanId}
                        onChange={(next) => {
                          if (next !== renewPlanId) {
                            setRenewPlanId(next);
                            setRenewKey(newIdempotencyKey());
                          }
                        }}
                        options={plans.map((p) => ({
                          value: p.id,
                          label: `${p.title} (${digits(p.reseller_price_toman ?? p.sell_price)} تومان)`,
                        }))}
                        className="min-w-[220px] flex-1"
                      />
                      <MotionButton
                        type="button"
                        className="primary px-3 py-1.5 text-xs"
                        disabled={busy || renewInsufficient}
                        onClick={renewWithPlan}
                      >
                        {busy
                          ? "در حال ثبت…"
                          : admin
                            ? "ثبت تمدید مستقیم"
                            : "ثبت و پرداخت از کیف پول"}
                      </MotionButton>
                    </div>
                    {renewExtraEnabled && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <span className="block font-medium text-foreground">تعداد کاربر اضافه</span>
                          <span className="mt-0.5 block text-[11px] text-muted tabular-nums">
                            {effectiveRenewExtraUsers > 0
                              ? `${digits(renewBaseDevices)} کاربر پایه + ${digits(effectiveRenewExtraUsers)} کاربر اضافه (جمع ${digits(renewBaseDevices + effectiveRenewExtraUsers)} کاربر)`
                              : `هر کاربر اضافه: +${digits(admin ? renewExtraWholesaleUnit : renewExtraRetailUnit)} تومان (۰ تا ۱۰)`}
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1.5" role="group" aria-label="تعداد کاربر اضافه">
                          <button
                            type="button"
                            className="secondary min-h-8 w-8 px-0 py-0 text-xs"
                            aria-label="کاهش تعداد کاربر اضافه"
                            disabled={renewExtraUsersCount <= 0}
                            onClick={() => {
                              setRenewExtraUsersCount((c) => Math.max(0, c - 1));
                              setRenewKey(newIdempotencyKey());
                            }}
                          >
                            <Minus size={14} aria-hidden="true" />
                          </button>
                          <span className="min-w-7 text-center text-sm font-bold text-foreground tabular-nums">
                            {digits(renewExtraUsersCount)}
                          </span>
                          <button
                            type="button"
                            className="secondary min-h-8 w-8 px-0 py-0 text-xs"
                            aria-label="افزایش تعداد کاربر اضافه"
                            disabled={renewExtraUsersCount >= 10}
                            onClick={() => {
                              setRenewExtraUsersCount((c) => Math.min(10, c + 1));
                              setRenewKey(newIdempotencyKey());
                            }}
                          >
                            <Plus size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                    {selectedRenewPlan && (
                      <div className="mt-1.5 grid gap-1 text-[11.5px] text-muted tabular-nums">
                        {effectiveRenewExtraUsers > 0 && (
                          <span className="text-accent-ink">
                            جمع نهایی فروش: {digits(renewBaseRetail)} + ({digits(effectiveRenewExtraUsers)} ×{" "}
                            {digits(admin ? renewExtraWholesaleUnit : renewExtraRetailUnit)}) ={" "}
                            <strong>{digits(renewRetail)} تومان</strong>
                          </span>
                        )}
                        {!admin && (
                          <span>
                            هزینهٔ کیف پول: {digits(renewCost)} تومان · سود شما:{" "}
                            <strong className={renewProfit >= 0 ? "text-success" : "text-danger"}>
                              {digits(renewProfit)} تومان
                            </strong>
                          </span>
                        )}
                      </div>
                    )}
                    {renewInsufficient && (
                      <StatusBanner tone="error" className="mt-2 py-2 text-xs">
                        موجودی کیف پول برای خرید این طرح کافی نیست.
                      </StatusBanner>
                    )}
                  </FormSection>
                )}

                {canUpdate && (
                  <form onSubmit={saveServiceSettings} className="form-section grid gap-3">
                    <span className="text-xs font-semibold text-foreground">
                      ویرایش تنظیمات سرویس مشتری
                    </span>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <Field label="گذرواژهٔ جدید سرویس (اختیاری)">
                        <input
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="۵ تا ۱۲ نویسه"
                          dir="ltr"
                          minLength={5}
                          maxLength={12}
                          className="py-1.5 text-xs"
                        />
                      </Field>
                      <Field label="یادداشت سرویس">
                        <textarea
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="یادداشت داخلی سرویس (اختیاری)"
                          maxLength={500}
                          rows={2}
                          className="min-h-10 resize-y py-1.5 text-xs"
                        />
                      </Field>
                    </div>
                    <ToggleSwitch
                      label="محافظت کودک"
                      description="فیلتر محتوای بزرگسال روی این اکانت سرویس"
                      checked={childProtection}
                      disabled={busy}
                      onChange={setChildProtection}
                    />
                    <div className="flex justify-end">
                      <button className="secondary px-3 py-1.5 text-xs" type="submit" disabled={busy}>
                        ذخیرهٔ تنظیمات سرویس
                      </button>
                    </div>
                  </form>
                )}

                {canUpdate && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-danger/30 bg-danger-soft/40 px-3.5 py-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <strong className="block text-foreground">حذف اکانت از سرور مرکزی</strong>
                      <span className="text-[11.5px] text-muted">
                        اکانت سرویس به‌طور کامل از سرور مرکزی حذف می‌شود؛ پروندهٔ مشتری در نکسورا باقی می‌ماند.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="danger min-h-9 shrink-0 px-3 py-1.5 text-xs"
                      disabled={busy}
                      onClick={() => {
                        setDeleteError("");
                        setConfirmDeleteClient(true);
                      }}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      حذف کامل اکانت از سرور مرکزی
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <footer className="mt-5 flex justify-end border-t border-border pt-4">
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => {
              if (!busy) close();
            }}
          >
            بستن
          </button>
        </footer>
      </Modal>

      <AnimatePresence initial={false}>
        {deletingPlan && (
          <ConfirmDialog
            title="لغو / حذف پلن سرویس"
            description={`طرح «${deletingPlan.title}» از اکانت مشتری «${customer.name}» حذف شود؟`}
            details="در صورت واجد شرایط بودن طبق قوانین سرور مرکزی، پیام بازگشت وجه پس از حذف نمایش داده می‌شود."
            confirmLabel="تأیید حذف پلن"
            busyLabel="در حال حذف…"
            busy={busy}
            error={deleteError}
            onConfirm={deletePlan}
            onClose={() => {
              if (!busy) {
                setDeletingPlan(null);
                setDeleteError("");
              }
            }}
          />
        )}
        {confirmDeleteClient && (
          <ConfirmDialog
            title="حذف کامل اکانت از سرور مرکزی"
            description={`اکانت سرویس «${cx?.username || customer.name}» برای همیشه از سرور مرکزی حذف شود؟`}
            details="این عملیات غیرقابل بازگشت است و اتصال مشتری در نکسورا قطع می‌شود. در صورت وجود بازگشت وجه، پیام رسمی سرور مرکزی نمایش داده خواهد شد."
            confirmLabel="حذف کامل اکانت"
            busyLabel="در حال حذف…"
            busy={busy}
            error={deleteError}
            onConfirm={deleteClient}
            onClose={() => {
              if (!busy) {
                setConfirmDeleteClient(false);
                setDeleteError("");
              }
            }}
          />
        )}
        {confirmReplaceSub && (
          <Modal
            title={`ساخت ساب جایگزین · ${customer.name}`}
            close={() => {
              if (!busy) {
                setConfirmReplaceSub(false);
                setReplaceError("");
              }
            }}
          >
            <div className="grid gap-3 text-xs">
              <p className="m-0 leading-6 text-muted">
                یک اکانت و لینک ساب کاملاً جدید روی همین پروندهٔ مشتری ساخته می‌شود؛ پروندهٔ مشتری حذف نمی‌شود، لینک قبلی باطل می‌گردد و دستگاه‌های ثبت‌شدهٔ قبلی پاک‌سازی می‌شوند.
              </p>
              {replaceError && <StatusBanner tone="error">{replaceError}</StatusBanner>}
              <AnimatedSelect
                name="replace_sub_plan_select"
                label="انتخاب طرح برای ساب جدید"
                value={renewPlanId}
                onChange={(next) => {
                  setRenewPlanId(next);
                  setReplaceKey(newIdempotencyKey());
                }}
                options={plans.map((p) => ({
                  value: p.id,
                  label: `${p.title} (${digits(p.reseller_price_toman ?? p.sell_price)} تومان)`,
                }))}
              />
              <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2 text-[11.5px] text-muted tabular-nums">
                {admin ? (
                  <span>فروش مستقیم مدیر — کسر از اعتبار پنل اصلی ({digits(renewCost)} تومان)</span>
                ) : (
                  <span>
                    کسر از کیف پول: <strong className="text-foreground">{digits(renewCost)} تومان</strong>
                    {walletAvailable !== null ? ` · موجودی فعلی: ${digits(walletAvailable)} تومان` : ""}
                  </span>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setConfirmReplaceSub(false);
                    setReplaceError("");
                  }}
                >
                  انصراف
                </button>
                <MotionButton
                  type="button"
                  className="primary"
                  disabled={busy || !renewPlanId || renewInsufficient}
                  onClick={replaceSubWithPlan}
                >
                  {busy ? "در حال صدور ساب جدید…" : "تأیید و ساخت ساب جایگزین"}
                </MotionButton>
              </div>
            </div>
          </Modal>
        )}
        {confirmRotateSub && (
          <ConfirmDialog
            title="تعویض لینک اشتراک اختصاصی"
            description={`لینک اشتراک جدید برای مشتری «${customer.name}» ساخته شود؟`}
            details="با ساخت لینک جدید، لینک اشتراک قبلی بلافاصله از کار می‌افتد و مشتری باید لینک جدید را در اپلیکیشن V2Ray خود وارد کند."
            confirmLabel="ساخت لینک جدید"
            busyLabel="در حال تعویض…"
            tone="primary"
            busy={busy}
            error={rotateError}
            onConfirm={rotateSubLink}
            onClose={() => {
              if (!busy) {
                setConfirmRotateSub(false);
                setRotateError("");
              }
            }}
          />
        )}
      </AnimatePresence>
    </>
  );
}

type QuickRenewProvision = {
  customer_name?: string;
  username?: string;
  subscription_link?: string;
  qr_svg_data_uri?: string;
  expire_date?: string | null;
  active_plan?: {
    title?: string;
    expire_date?: string | null;
  } | null;
  text_to_copy?: string;
};

function QuickRenewModal({
  customer,
  admin = false,
  onRenewed,
  completed,
  close,
}: {
  customer: Customer;
  admin?: boolean;
  onRenewed?: () => void;
  completed: (msg: string) => void;
  close: () => void;
}) {
  const [plans, setPlans] = useState<ConnectixPlan[]>([]);
  const [walletAvailable, setWalletAvailable] = useState<number | null>(null);
  const [connectixReason, setConnectixReason] = useState("");
  const [pinnedIds, setPinnedIds] = useState<string[]>(loadPinnedPlanIds);
  const [planQuery, setPlanQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [extraUsersCount, setExtraUsersCount] = useState(0);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [renewedResult, setRenewedResult] = useState<{
    planTitle: string;
    extraUsersCount: number;
    message: string;
    provisioning: QuickRenewProvision;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<"" | "msg" | "raw">("");
  const [copyErr, setCopyErr] = useState("");
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setConnectixReason("");
    const request = admin
      ? api<{ data: { plans?: PlanPolicyRow[] }; meta?: { available?: boolean } }>(
          "/admin/plans",
          "GET",
          undefined,
          controller.signal,
        ).then((res) => ({
          enabled: mapAdminPlans(res.data?.plans ?? []),
          reason: res.meta?.available ? "" : "not_configured",
          wallet: null as number | null,
        }))
      : api<{ data: DashboardData }>(
          "/dashboard?days=30",
          "GET",
          undefined,
          controller.signal,
        ).then((res) => ({
          enabled: res.data.connectix.enabled_plans ?? [],
          reason: res.data.connectix.reason ?? "",
          wallet: res.data.wallet?.available ?? null,
        }));

    request
      .then(({ enabled, reason, wallet }) => {
        if (controller.signal.aborted) return;
        setPlans(enabled);
        setConnectixReason(reason);
        setWalletAvailable(wallet);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(errorText(err));
          if (err instanceof ApiError && err.status === 403) {
            setConnectixReason("permission_denied");
          }
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [admin, revision]);

  const sortedPlans = useMemo(() => {
    const pinnedSet = new Set(pinnedIds);
    return [...plans].sort((a, b) => {
      const aPinned = pinnedSet.has(a.id) ? 0 : 1;
      const bPinned = pinnedSet.has(b.id) ? 0 : 1;
      return aPinned - bPinned;
    });
  }, [plans, pinnedIds]);

  const filteredPlans = useMemo(() => {
    const q = planQuery.trim().toLowerCase();
    if (!q) return sortedPlans;
    return sortedPlans.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.category_name ?? "").toLowerCase().includes(q) ||
        (p.full_period_text ?? "").toLowerCase().includes(q),
    );
  }, [sortedPlans, planQuery]);

  useEffect(() => {
    if (filteredPlans.length && (!selectedId || !filteredPlans.some((p) => p.id === selectedId))) {
      setSelectedId(filteredPlans[0].id);
    }
  }, [filteredPlans, selectedId]);

  function togglePinPlan(id: string) {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [id, ...prev];
      savePinnedPlanIds(next);
      return next;
    });
  }

  const selectedPlan = plans.find((p) => p.id === selectedId);
  const baseCost = selectedPlan?.reseller_price_toman ?? selectedPlan?.sell_price ?? 0;
  const baseRetail = selectedPlan?.retail_price_toman ?? baseCost;
  const extraWholesaleUnit = selectedPlan?.extra_user_wholesale_price_toman ?? 0;
  const extraRetailUnit =
    selectedPlan?.extra_user_retail_price_toman && selectedPlan.extra_user_retail_price_toman > 0
      ? selectedPlan.extra_user_retail_price_toman
      : extraWholesaleUnit;
  const extraPricingEnabled = extraWholesaleUnit > 0 || extraRetailUnit > 0;
  const effectiveExtraUsers = extraPricingEnabled ? extraUsersCount : 0;
  const baseDevices = Math.max(1, selectedPlan?.count_of_devices || 1);
  const cost = admin ? baseCost : baseCost + effectiveExtraUsers * extraWholesaleUnit;
  const retail = admin
    ? baseRetail + effectiveExtraUsers * extraWholesaleUnit
    : baseRetail + effectiveExtraUsers * extraRetailUnit;
  const profit = retail - cost;
  const insufficientBalance = !admin && walletAvailable !== null && cost > walletAvailable;

  useEffect(() => {
    if (!extraPricingEnabled && extraUsersCount !== 0) {
      setExtraUsersCount(0);
    }
  }, [extraPricingEnabled, extraUsersCount]);

  async function confirmRenew() {
    if (busy || !selectedId) return;
    setBusy(true);
    setError("");
    try {
      const res = await api<{
        data: {
          order: { status: string; plan_title: string; extra_users_count?: number };
          provisioning?: QuickRenewProvision;
        };
      }>(admin ? "/admin/orders" : "/orders", "POST", {
        operation: "add_plan",
        customer_id: customer.id,
        plan_id: selectedId,
        idempotency_key: idempotencyKey,
        ...(effectiveExtraUsers > 0 ? { extra_users_count: effectiveExtraUsers } : {}),
      });
      const doneMessage =
        res.data.order.status === "unknown"
          ? "درخواست تمدید ثبت شد اما نتیجه قطعی نیست؛ مبلغ تا بررسی مدیر رزرو می‌ماند."
          : `اشتراک مشتری «${customer.name}» با طرح «${res.data.order.plan_title}» تمدید شد.`;
      const prov = res.data.provisioning;
      const hasProvisionDetails = Boolean(
        prov &&
          (prov.subscription_link ||
            prov.qr_svg_data_uri ||
            prov.text_to_copy ||
            prov.expire_date ||
            prov.active_plan?.expire_date),
      );
      if (res.data.order.status !== "unknown" && prov && hasProvisionDetails) {
        onRenewed?.();
        setRenewedResult({
          planTitle: res.data.order.plan_title,
          extraUsersCount: res.data.order.extra_users_count ?? effectiveExtraUsers,
          message: doneMessage,
          provisioning: prov,
        });
      } else {
        completed(doneMessage);
      }
    } catch (err) {
      setError(errorText(err));
      if (isDefinitiveClientError(err)) {
        setIdempotencyKey(newIdempotencyKey());
      }
    } finally {
      setBusy(false);
    }
  }

  async function copyQuickText(text: string, key: "msg" | "raw") {
    setCopyErr("");
    const ok = await copyToClipboard(text);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    if (ok) {
      setCopiedKey(key);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(""), 2000);
    } else {
      setCopyErr("مرورگر اجازهٔ کپی خودکار را نداد؛ متن را دستی کپی کنید.");
    }
  }

  if (renewedResult) {
    const prov = renewedResult.provisioning;
    const expireRaw = prov.expire_date ?? prov.active_plan?.expire_date ?? null;
    const expireText = expireRaw ? new Date(expireRaw).toLocaleDateString("fa-IR") : "";
    const subLink = prov.subscription_link || "";
    const readyMessage = [
      `اشتراک شما با موفقیت تمدید شد ✅`,
      `طرح: ${prov.active_plan?.title || renewedResult.planTitle}`,
      prov.username || customer.connectix_username
        ? `نام کاربری: ${prov.username || customer.connectix_username}`
        : "",
      expireText ? `تاریخ انقضای جدید: ${expireText}` : "",
      subLink ? `\nلینک اتصال (ساب):\n${subLink}` : "",
      !subLink && prov.text_to_copy ? `\n${prov.text_to_copy}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return (
      <Modal
        title={`تمدید انجام شد · ${customer.name}`}
        close={() => completed(renewedResult.message)}
      >
        <div className="grid gap-4">
          <StatusBanner tone="success" className="text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{renewedResult.message}</span>
              {renewedResult.extraUsersCount > 0 && (
                <span className="inline-flex items-center rounded-full border border-accent-border bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-accent-ink tabular-nums">
                  +{digits(renewedResult.extraUsersCount)} کاربر اضافه
                </span>
              )}
            </div>
          </StatusBanner>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
              <span className="block text-[11px] text-muted">طرح فعال</span>
              <strong className="mt-0.5 block truncate text-foreground">
                {prov.active_plan?.title || renewedResult.planTitle}
              </strong>
            </div>
            <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
              <span className="block text-[11px] text-muted">تاریخ انقضای جدید</span>
              <strong className="mt-0.5 block text-foreground tabular-nums">
                {expireText || "به‌روزرسانی شد"}
              </strong>
            </div>
          </div>

          {prov.qr_svg_data_uri && (
            <div className="flex flex-col items-center gap-2 rounded-control border border-border bg-surface-tertiary p-3">
              <img
                src={prov.qr_svg_data_uri}
                alt={`کد QR اشتراک ${prov.username || customer.name}`}
                className="size-36 rounded-control border border-border bg-white p-1.5"
              />
            </div>
          )}

          {subLink && <CopyValueField label="لینک اشتراک" value={subLink} />}

          {prov.text_to_copy && !subLink && (
            <div className="grid gap-1.5 rounded-control border border-border bg-surface-tertiary p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">جزئیات تحویلی:</span>
                <button
                  type="button"
                  className="secondary min-h-8 px-2.5 py-1 text-xs"
                  onClick={() => copyQuickText(prov.text_to_copy!, "raw")}
                >
                  {copiedKey === "raw" ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  {copiedKey === "raw" ? "کپی شد" : "کپی"}
                </button>
              </div>
              <pre dir="ltr" className="m-0 max-h-28 overflow-auto whitespace-pre-wrap text-[11.5px] text-foreground">
                {prov.text_to_copy}
              </pre>
            </div>
          )}

          {copyErr && (
            <p role="alert" className="error m-0 text-xs">
              {copyErr}
            </p>
          )}

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <MotionButton
              type="button"
              className="primary text-xs"
              onClick={() => copyQuickText(readyMessage, "msg")}
            >
              {copiedKey === "msg" ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Send size={14} aria-hidden="true" />
              )}
              {copiedKey === "msg" ? "پیام تمدید کپی شد" : "کپی پیام تأیید تمدید"}
            </MotionButton>
            <button
              type="button"
              className="secondary text-xs"
              onClick={() => completed(renewedResult.message)}
            >
              بستن
            </button>
          </footer>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={`تمدید سریع اشتراک · ${customer.name}`}
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs">
          <span className="text-muted">
            مشتری: <strong className="text-foreground">{customer.name}</strong>
            {customer.connectix_username ? (
              <bdi dir="ltr" className="ms-1.5 text-muted">
                ({customer.connectix_username})
              </bdi>
            ) : null}
          </span>
          <span className="text-muted tabular-nums">
            {admin ? (
              <strong className="text-accent-ink">کسر از اعتبار پنل اصلی</strong>
            ) : walletAvailable === null ? (
              "موجودی: دسترسی مشاهده غیرفعال است"
            ) : (
              <>
                موجودی کیف پول: <strong className="text-foreground">{digits(walletAvailable)} تومان</strong>
              </>
            )}
          </span>
        </div>

        {loading ? (
          <SkeletonRows rows={3} />
        ) : plans.length === 0 ? (
          error ? (
            <StatusBanner
              tone="error"
              className="text-xs"
              action={
                <button
                  type="button"
                  className="secondary min-h-8 px-2.5 py-1 text-xs"
                  onClick={() => setRevision((v) => v + 1)}
                >
                  تلاش مجدد
                </button>
              }
            >
              {error}
            </StatusBanner>
          ) : (
            <StatusBanner
              tone="warning"
              className="text-xs"
              action={
                <button
                  type="button"
                  className="secondary min-h-8 px-2.5 py-1 text-xs"
                  onClick={() => setRevision((v) => v + 1)}
                >
                  تلاش مجدد
                </button>
              }
            >
              {connectixReason === "permission_denied"
                ? "دسترسی مشاهدهٔ طرح‌ها برای حساب شما فعال نیست؛ از مدیر سامانه درخواست دسترسی کنید."
                : "هیچ طرح فعالی برای تمدید در دسترس نیست."}
            </StatusBanner>
          )
        ) : (
          <div className="grid gap-2.5">
            {plans.length > 3 && (
              <div className="input-shell min-h-9">
                <span className="input-adornment" aria-hidden="true">
                  <Search size={14} className="text-muted" />
                </span>
                <input
                  type="search"
                  value={planQuery}
                  onChange={(e) => setPlanQuery(e.target.value)}
                  placeholder="جست‌وجوی طرح تمدید…"
                  aria-label="جست‌وجوی طرح تمدید"
                  className="text-xs"
                />
                {planQuery && (
                  <button
                    type="button"
                    className="input-icon-btn"
                    aria-label="پاک‌کردن جست‌وجوی طرح"
                    onClick={() => setPlanQuery("")}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {filteredPlans.length === 0 ? (
              <p className="m-0 rounded-control border border-dashed border-border-strong bg-surface-tertiary p-4 text-center text-xs text-muted">
                طرحی با عبارت «{planQuery}» پیدا نشد.
              </p>
            ) : (
              <div className="grid max-h-[42dvh] gap-2 overflow-auto pe-1" role="radiogroup" aria-label="انتخاب طرح تمدید">
                {filteredPlans.map((plan) => {
                  const pCost = plan.reseller_price_toman ?? plan.sell_price;
                  const pRetail = plan.retail_price_toman ?? pCost;
                  const pProfit = pRetail - pCost;
                  const active = plan.id === selectedId;
                  const isPinned = pinnedIds.includes(plan.id);
                  const affordable = admin || walletAvailable === null || pCost <= walletAvailable;
                  return (
                    <div
                      key={plan.id}
                      className={`flex items-stretch gap-1 rounded-control border transition-colors ${
                        active
                          ? "border-accent bg-accent-soft/70"
                          : "border-border bg-surface hover:border-border-strong hover:bg-surface-secondary"
                      }`}
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          if (plan.id !== selectedId) {
                            setSelectedId(plan.id);
                            setIdempotencyKey(newIdempotencyKey());
                          }
                        }}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-control border-0 bg-transparent px-3.5 py-2.5 text-start"
                      >
                        <div className="min-w-0">
                          <strong className="block truncate text-[13.5px] font-semibold text-foreground">
                            {plan.title}
                          </strong>
                          <span className="mt-0.5 block text-[11.5px] text-muted tabular-nums">
                            {plan.full_period_text || "دورهٔ استاندارد"}
                            {plan.count_of_devices ? ` · ${digits(plan.count_of_devices)} دستگاه` : ""}
                            {plan.traffic_amount === null || plan.traffic_amount === "Unlimited"
                              ? " · نامحدود"
                              : plan.traffic_amount
                                ? ` · ${digits(Number(plan.traffic_amount))} گیگ`
                                : ""}
                          </span>
                        </div>
                        <div className="shrink-0 text-end tabular-nums">
                          <strong className={`block text-[13px] font-bold ${affordable ? "text-foreground" : "text-danger"}`}>
                            {digits(pCost)} تومان
                          </strong>
                          {!admin && (
                            <span className={`block text-[11px] ${pProfit >= 0 ? "text-success" : "text-danger"}`}>
                              سود: {digits(pProfit)}
                            </span>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-pressed={isPinned}
                        aria-label={isPinned ? `حذف سنجاق ${plan.title}` : `سنجاق کردن ${plan.title}`}
                        title={isPinned ? "حذف از علاقه‌مندی‌ها" : "سنجاق به بالای فهرست"}
                        onClick={() => togglePinPlan(plan.id)}
                        className={`inline-flex min-h-0 shrink-0 items-center justify-center rounded-e-control border-0 border-s border-border/60 bg-transparent px-2.5 transition-colors hover:bg-surface-tertiary ${
                          isPinned ? "text-amber-500" : "text-muted hover:text-foreground"
                        }`}
                      >
                        <Star size={14} className={isPinned ? "fill-current" : ""} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {selectedPlan && extraPricingEnabled && (
              <div className="grid gap-2 rounded-control border border-border bg-surface-tertiary px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="block font-medium text-foreground">تعداد کاربر اضافه</span>
                    <span className="mt-0.5 block text-[11px] text-muted tabular-nums">
                      {effectiveExtraUsers > 0
                        ? `${digits(baseDevices)} کاربر پایه + ${digits(effectiveExtraUsers)} کاربر اضافه (جمع ${digits(baseDevices + effectiveExtraUsers)} کاربر)`
                        : `هر کاربر اضافه: +${digits(admin ? extraWholesaleUnit : extraRetailUnit)} تومان (۰ تا ۱۰)`}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5" role="group" aria-label="تعداد کاربر اضافه">
                    <button
                      type="button"
                      className="secondary min-h-8 w-8 px-0 py-0 text-xs"
                      aria-label="کاهش تعداد کاربر اضافه"
                      disabled={extraUsersCount <= 0}
                      onClick={() => {
                        setExtraUsersCount((c) => Math.max(0, c - 1));
                        setIdempotencyKey(newIdempotencyKey());
                      }}
                    >
                      <Minus size={14} aria-hidden="true" />
                    </button>
                    <span className="min-w-7 text-center text-sm font-bold text-foreground tabular-nums">
                      {digits(extraUsersCount)}
                    </span>
                    <button
                      type="button"
                      className="secondary min-h-8 w-8 px-0 py-0 text-xs"
                      aria-label="افزایش تعداد کاربر اضافه"
                      disabled={extraUsersCount >= 10}
                      onClick={() => {
                        setExtraUsersCount((c) => Math.min(10, c + 1));
                        setIdempotencyKey(newIdempotencyKey());
                      }}
                    >
                      <Plus size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {effectiveExtraUsers > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border pt-1.5 text-[11px] text-accent-ink tabular-nums">
                    <span>جمع نهایی فروش:</span>
                    <span>
                      {digits(baseRetail)} + ({digits(effectiveExtraUsers)} ×{" "}
                      {digits(admin ? extraWholesaleUnit : extraRetailUnit)}) ={" "}
                      <strong>{digits(retail)} تومان</strong>
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {selectedPlan && insufficientBalance && (
          <StatusBanner tone="error" className="py-2 text-xs">
            موجودی کیف پول برای تمدید با این طرح کافی نیست.
          </StatusBanner>
        )}

        {error && plans.length > 0 && (
          <p role="alert" className="error m-0 text-xs">
            {error}
          </p>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <span className="text-xs text-muted tabular-nums">
            {selectedPlan ? (
              admin ? (
                <>کسر از اعتبار پنل اصلی: {digits(cost)} تومان</>
              ) : (
                <>
                  کسر از کیف پول: {digits(cost)} تومان (سود{" "}
                  <span className={profit >= 0 ? "text-success" : "text-danger"}>
                    {digits(profit)}
                  </span>
                  )
                </>
              )
            ) : (
              ""
            )}
          </span>
          <div className="flex w-full gap-2 sm:w-auto">
            <button
              type="button"
              className="primary flex-1 text-xs sm:flex-initial"
              disabled={busy || loading || !selectedPlan || !filteredPlans.length || insufficientBalance}
              onClick={confirmRenew}
            >
              {busy ? "در حال تمدید…" : "تأیید و تمدید اشتراک"}
            </button>
            <button
              type="button"
              className="secondary flex-1 text-xs sm:flex-initial"
              disabled={busy}
              onClick={close}
            >
              انصراف
            </button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
