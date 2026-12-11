import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import {
  Activity,
  Check,
  Copy,
  Download,
  History,
  KeyRound,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserCheck,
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
  type Customer,
  type CustomerConnectixDetail,
  type DashboardData,
  type Me,
  type Page,
  type RecordItem,
  type Reseller,
} from "./api";
import { AnimatedSelect } from "./animated-select";
import { AnimatedTabs, MotionButton } from "./motion-ui";
import { copyToClipboard, errorText, Field, Modal } from "./shared-ui";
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
} from "./ui-primitives";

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
        body.low_balance_threshold_toman = Number(
          normalizeDigits(String(body.low_balance_threshold_toman)).replace(/\D/g, "") || "200000",
        );
      }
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
      <form className="grid gap-4" onSubmit={submit}>
        <FormSection
          title="هویت و اطلاعات ورود"
          description={
            isResellerForm
              ? "نام نمایشی نمایندگی، شناسهٔ ورود به پنل و گذرواژهٔ امن اولیه"
              : "نام پرونده و وضعیت فعالیت مشتری در نکسورا"
          }
          icon={<UserCheck className="h-4 w-4" />}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="نام (الزامی)" required>
              <input
                name="name"
                defaultValue={item?.name ?? ""}
                required
                maxLength={120}
                placeholder={isResellerForm ? "مثلاً نمایندگی پارس نت" : "مثلاً علی رضایی"}
              />
            </Field>
            <div className="field mb-3 grid gap-1.5">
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
            <div className="grid gap-3 sm:grid-cols-2">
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
              <div className="grid gap-1.5">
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
  const [linkedFilter, setLinkedFilter] = useState("");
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
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const permissions = me.reseller?.permissions ?? [];
  const canRead = admin || permissions.includes("customers.read");
  const canCreateCustomerWithService =
    permissions.includes("customers.create") &&
    permissions.includes("subscriptions.create");
  const hasFilters = Boolean(query || status || linkedFilter || resellerFilter);
  const path = isResellerList
    ? "/admin/resellers"
    : admin
      ? "/admin/customers"
      : "/customers";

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
    if (admin && adminScope === "customers" && resellerFilter) params.set("reseller_id", resellerFilter);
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
  }, [page, query, status, sort, linkedFilter, resellerFilter, revision, path, canRead, admin, adminScope, isCustomerList]);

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
          {(isResellerList || (!admin && canCreateCustomerWithService)) && (
            <MotionButton
              className="primary w-full sm:w-auto"
              onClick={() => {
                if (admin) setEditing(null);
                else onCreateCustomer?.();
              }}
            >
              <Plus size={18} aria-hidden="true" />
              {isResellerList ? "افزودن نماینده" : "افزودن مشتری و تحویل اشتراک"}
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
                      <th>وضعیت</th>
                      <th>{isResellerList ? "سقف مشتریان" : "تماس / شناسه"}</th>
                      <th>تاریخ ایجاد</th>
                      <th className="text-end">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.data.map((item) => (
                      <tr key={item.id}>
                        <td className="font-medium text-foreground">
                          <span className="mobile-label" aria-hidden="true">
                            نام
                          </span>
                          <div className="min-w-0 flex flex-col items-end gap-0.5 text-end md:items-start md:text-start">
                            <span className="inline-flex max-w-full flex-wrap items-center justify-end gap-1.5 md:justify-start">
                              <span>{item.name}</span>
                              {!isResellerList && (item as Customer).connectix_client_id && (
                                <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-accent-ink">
                                  متصل
                                </span>
                              )}
                            </span>
                            {!isResellerList && (item as Customer).connectix_username && (
                              <bdi dir="ltr" className="max-w-full truncate text-[11px] font-normal text-muted">
                                {(item as Customer).connectix_username}
                              </bdi>
                            )}
                          </div>
                        </td>
                        {admin && !isResellerList && (
                          <td className="text-xs text-muted">
                            <span className="mobile-label" aria-hidden="true">نماینده</span>
                            <span className="min-w-0 truncate">{(item as Customer).reseller_name || "—"}</span>
                          </td>
                        )}
                        <td>
                          <span className="mobile-label" aria-hidden="true">
                            وضعیت
                          </span>
                          <span className={`badge ${item.status}`}>
                            {statusLabel[item.status]}
                          </span>
                        </td>
                        <td className="tabular-nums">
                          <span className="mobile-label" aria-hidden="true">
                            {isResellerList ? "سقف مشتریان" : "تماس"}
                          </span>
                          {isResellerList ? (
                            digits((item as Reseller).max_customers)
                          ) : (
                            <bdi className="min-w-0 truncate text-muted">
                              {(item as Customer).phone ||
                                (item as Customer).telegram_id ||
                                (item as Customer).email ||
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
                            {!admin &&
                              !isResellerList &&
                              item.status !== "archived" &&
                              Boolean((item as Customer).connectix_client_id) &&
                              permissions.includes("subscriptions.renew") && (
                                <MotionButton
                                  className="primary px-3 py-1.5 text-xs"
                                  onClick={() => setRenewingCustomer(item as Customer)}
                                >
                                  <Zap size={14} aria-hidden="true" />
                                  تمدید سریع
                                </MotionButton>
                              )}
                            {!isResellerList && (admin || permissions.includes("subscriptions.read")) && (
                              <MotionButton
                                className="secondary px-3 py-1.5 text-xs"
                                onClick={() => setInspecting(item as Customer)}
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
                    ))}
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
            canUpdate={!admin && permissions.includes("subscriptions.manage")}
            canRenew={!admin && permissions.includes("subscriptions.renew")}
            onOrderCompleted={() => setRevision((v) => v + 1)}
            close={() => setInspecting(null)}
          />
        )}
        {renewingCustomer && (
          <QuickRenewModal
            customer={renewingCustomer}
            onRenewed={() => setRevision((v) => v + 1)}
            completed={(msg) => {
              setRenewingCustomer(null);
              saved(msg);
            }}
            close={() => setRenewingCustomer(null)}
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
  const [tab, setTab] = useState<"status" | "connect" | "history">("status");
  const [detail, setDetail] = useState<CustomerConnectixDetail | null>(null);
  const [plans, setPlans] = useState<ConnectixPlan[]>([]);
  const [walletAvailable, setWalletAvailable] = useState<number | null>(null);
  const [renewPlanId, setRenewPlanId] = useState("");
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
    const detailPath = admin
      ? `/admin/customers/${customer.id}/overview`
      : `/customers/${customer.id}/connectix`;
    Promise.all([
      api<{ data: CustomerConnectixDetail }>(detailPath, "GET", undefined, controller.signal),
      ...(admin
        ? []
        : [api<{ data: DashboardData }>("/dashboard?days=30", "GET", undefined, controller.signal)]),
    ])
      .then(([res, dash]) => {
        setDetail(res.data);
        setNotes(res.data.connectix?.notes ?? "");
        setChildProtection(Boolean(res.data.connectix?.is_child_protection_enabled));
        if (dash) {
          const enabled = dash.data.connectix.enabled_plans ?? [];
          setPlans(enabled);
          setRenewPlanId((prev) =>
            prev && enabled.some((p) => p.id === prev) ? prev : (enabled[0]?.id ?? ""),
          );
          setWalletAvailable(dash.data.wallet?.available ?? null);
        }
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
      await api(`/customers/${customer.id}/connectix/toggle-active`, "POST", {
        is_active: nextState,
      });
      setNotice(nextState ? "اشتراک فعال شد." : "اشتراک موقتاً غیرفعال شد.");
      setRevision((v) => v + 1);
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
      await api(`/customers/${customer.id}/connectix/extend`, "POST", {
        client_plan_id: clientPlanId,
        extend_days: daysNum,
      });
      setNotice(`اشتراک به مدت ${digits(daysNum)} روز تمدید شد.`);
      setRevision((v) => v + 1);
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
      await api(`/customers/${customer.id}/connectix/update`, "POST", {
        ...(trimmedPassword ? { password: trimmedPassword } : {}),
        notes,
        is_child_protection_enabled: childProtection,
      });
      setNewPassword("");
      setNotice("تنظیمات سرویس مشتری ذخیره شد.");
      setRevision((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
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
        "/orders",
        "POST",
        {
          operation: "add_plan",
          customer_id: customer.id,
          plan_id: renewPlanId,
          idempotency_key: renewKey,
        },
      );
      setRenewKey(newIdempotencyKey());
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
  const renewCost = selectedRenewPlan?.reseller_price_toman ?? selectedRenewPlan?.sell_price ?? 0;
  const renewRetail = selectedRenewPlan?.retail_price_toman ?? renewCost;
  const renewProfit = renewRetail - renewCost;
  const renewInsufficient = walletAvailable !== null && renewCost > walletAvailable;
  const canExtend = Boolean(canRenew && plan?.id && plan.traffic_amount !== "Unlimited");

  return (
    <Modal
      title={`مدیریت سرویس مشتری · ${customer.name}`}
      wide
      close={() => {
        if (!busy) close();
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
            { id: "history", label: "طرح‌ها، سفارش‌ها و رویدادها", icon: <History size={14} /> },
          ]}
        />
      </div>

      {notice && (
        <p role="status" className="success mb-3 text-xs">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="error mb-3 text-[13px]">
          {error}
        </p>
      )}

      {loading ? (
        <p className="m-0 py-6 text-sm text-muted">در حال دریافت اطلاعات سرویس…</p>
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
                    <span className={`badge ${p.is_active ? "active" : p.is_in_queue ? "suspended" : "inactive"}`}>
                      {p.is_active ? "فعال" : p.is_in_queue ? "در صف" : "پایان‌یافته"}
                    </span>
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
                    <div>
                      <strong className="text-foreground">{ord.plan_title}</strong>
                      <span className="ms-2 text-muted">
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
        <div className="rounded-control border border-dashed border-border-strong bg-surface-tertiary p-6 text-center text-sm text-muted">
          {admin
            ? "این مشتری هنوز به اکانت سرویس متصل نشده است. از بخش «اکانت‌های سرویس» می‌توانید اکانت را به این پرونده متصل کنید."
            : "این مشتری هنوز به اکانت سرویس متصل نشده است. از صفحهٔ «سفارش‌ها» می‌توانید اشتراک جدید صادر کنید."}
        </div>
      ) : !cx ? (
        <div className="rounded-control border border-dashed border-border-strong bg-surface-tertiary p-6 text-center text-sm text-muted">
          اطلاعات اشتراک از سرور مرکزی دریافت نشد ({detail.reason === "not_configured" ? "کلید اتصال تنظیم نشده" : "خطای ارتباط"}).
        </div>
      ) : tab === "connect" ? (
        <div className="grid gap-4 text-[13px]">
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
                </div>
              </div>
              <CopyValueField
                label="نشانی اشتراک"
                value={cx.subscription_link}
              />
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
            <div className="flex items-center justify-between rounded-control border border-dashed border-border-strong bg-surface-tertiary px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1 text-muted">
                <Lock size={12} aria-hidden="true" /> وضعیت آنلاین/آفلاین
              </span>
              <span className="text-muted">در سرور مرکزی ارائه نشده</span>
            </div>
            <div className="flex items-center justify-between rounded-control border border-dashed border-border-strong bg-surface-tertiary px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1 text-muted">
                <Lock size={12} aria-hidden="true" /> آخرین زمان اتصال
              </span>
              <span className="text-muted">در سرور مرکزی ارائه نشده</span>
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
                  description="کسر هزینهٔ همکاری از کیف پول و اعمال فوری روی اشتراک"
                >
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
                      {busy ? "در حال ثبت…" : "ثبت و پرداخت از کیف پول"}
                    </MotionButton>
                  </div>
                  {selectedRenewPlan && (
                    <span className="mt-1.5 inline-block text-[11.5px] text-muted tabular-nums">
                      هزینهٔ کیف پول: {digits(renewCost)} تومان · سود شما:{" "}
                      <strong className={renewProfit >= 0 ? "text-success" : "text-danger"}>
                        {digits(renewProfit)} تومان
                      </strong>
                    </span>
                  )}
                  {renewInsufficient && (
                    <StatusBanner tone="error" className="mt-2 py-2 text-xs">
                      موجودی کیف پول برای خرید این طرح کافی نیست.
                    </StatusBanner>
                  )}
                </FormSection>
              )}

              {canUpdate && <form onSubmit={saveServiceSettings} className="form-section grid gap-2.5">
                <span className="text-xs font-semibold text-foreground">ویرایش تنظیمات سرویس مشتری</span>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="گذرواژهٔ جدید (اختیاری، ۵ تا ۱۲ نویسه)"
                    dir="ltr"
                    minLength={5}
                    maxLength={12}
                    className="py-1.5 text-xs"
                  />
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="یادداشت سرویس (اختیاری)"
                    maxLength={500}
                    className="py-1.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label
                    className="check-tile min-h-10 py-1.5 text-xs text-foreground"
                    data-checked={childProtection ? "true" : "false"}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={childProtection}
                        onChange={(e) => setChildProtection(e.target.checked)}
                      />
                      <span className="font-medium">حالت محافظت کودک</span>
                    </span>
                  </label>
                  <button className="secondary px-3 py-1.5 text-xs" type="submit" disabled={busy}>
                    ذخیرهٔ تنظیمات سرویس
                  </button>
                </div>
              </form>}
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
  onRenewed,
  completed,
  close,
}: {
  customer: Customer;
  onRenewed?: () => void;
  completed: (msg: string) => void;
  close: () => void;
}) {
  const [plans, setPlans] = useState<ConnectixPlan[]>([]);
  const [walletAvailable, setWalletAvailable] = useState<number | null>(null);
  const [connectixReason, setConnectixReason] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [renewedResult, setRenewedResult] = useState<{
    planTitle: string;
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
    api<{ data: DashboardData }>("/dashboard?days=30", "GET", undefined, controller.signal)
      .then((res) => {
        const enabled = res.data.connectix.enabled_plans ?? [];
        setPlans(enabled);
        setConnectixReason(res.data.connectix.reason ?? "");
        setWalletAvailable(res.data.wallet?.available ?? null);
        setSelectedId((prev) =>
          prev && enabled.some((p) => p.id === prev) ? prev : (enabled[0]?.id ?? ""),
        );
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
  }, [revision]);

  const selectedPlan = plans.find((p) => p.id === selectedId);
  const cost = selectedPlan?.reseller_price_toman ?? selectedPlan?.sell_price ?? 0;
  const retail = selectedPlan?.retail_price_toman ?? cost;
  const profit = retail - cost;
  const insufficientBalance = walletAvailable !== null && cost > walletAvailable;

  async function confirmRenew() {
    if (busy || !selectedId) return;
    setBusy(true);
    setError("");
    try {
      const res = await api<{
        data: {
          order: { status: string; plan_title: string };
          provisioning?: QuickRenewProvision;
        };
      }>("/orders", "POST", {
        operation: "add_plan",
        customer_id: customer.id,
        plan_id: selectedId,
        idempotency_key: idempotencyKey,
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
            {renewedResult.message}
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
            {walletAvailable === null ? (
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
          <div className="grid max-h-[42dvh] gap-2 overflow-auto pe-1" role="radiogroup" aria-label="انتخاب طرح تمدید">
            {plans.map((plan) => {
              const pCost = plan.reseller_price_toman ?? plan.sell_price;
              const pRetail = plan.retail_price_toman ?? pCost;
              const pProfit = pRetail - pCost;
              const active = plan.id === selectedId;
              const affordable = walletAvailable === null || pCost <= walletAvailable;
              return (
                <button
                  key={plan.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    if (plan.id !== selectedId) {
                      setSelectedId(plan.id);
                      setIdempotencyKey(newIdempotencyKey());
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-control border px-3.5 py-3 text-start transition-colors ${
                    active
                      ? "border-accent bg-accent-soft/70"
                      : "border-border bg-surface hover:border-border-strong hover:bg-surface-secondary"
                  }`}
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
                    <span className={`block text-[11px] ${pProfit >= 0 ? "text-success" : "text-danger"}`}>
                      سود: {digits(pProfit)}
                    </span>
                  </div>
                </button>
              );
            })}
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
              <>
                کسر از کیف پول: {digits(cost)} تومان (سود{" "}
                <span className={profit >= 0 ? "text-success" : "text-danger"}>
                  {digits(profit)}
                </span>
                )
              </>
            ) : (
              ""
            )}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="primary text-xs"
              disabled={busy || loading || !selectedPlan || insufficientBalance}
              onClick={confirmRenew}
            >
              {busy ? "در حال تمدید…" : "تأیید و تمدید اشتراک"}
            </button>
            <button type="button" className="secondary text-xs" disabled={busy} onClick={close}>
              انصراف
            </button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
