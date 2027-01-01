import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CloudDownload,
  CreditCard,
  Database,
  ExternalLink,
  Globe,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Sliders,
  Tag,
  Trash2,
} from "lucide-react";
import {
  api,
  digits,
  normalizeDigits,
  type SubscriptionBrandingInfo,
  type SubscriptionFilterConfig,
} from "./api";
import { AnimatedSelect } from "./animated-select";
import { AnimatedTabs, MotionButton } from "./motion-ui";
import { errorText, Field, Modal } from "./shared-ui";
import {
  DEFAULT_SUBSCRIPTION_FILTER,
  normalizeFilterState,
  SubscriptionFilterEditor,
} from "./sub-filter-editor";
import { TemplatePickerGrid } from "./template-picker";
import { resolveTemplateId } from "./subscription/templates/registry";
import type { SubscriptionTemplateId } from "./subscription/types";
import {
  ConfirmDialog,
  CopyValueField,
  EmptyState,
  FormSection,
  SkeletonRows,
  StatusBanner,
} from "./ui-primitives";

type ConnectixBalanceInfo = {
  wallet_balance: number;
  currency: string;
  debt_amount?: number | null;
  current_invoice_amount?: number | null;
  unpaid_invoices_amount?: number | null;
  credit_limit?: number | null;
  available_credit: number | null;
  is_blocked?: boolean;
  is_blocked_by_unpaid_invoice?: boolean;
};

type SystemStatusPayload = {
  version: string;
  release: {
    checked: boolean;
    latest_tag: string | null;
    latest_version: string | null;
    release_url: string;
    published_at: string | null;
    update_available: boolean;
    error: string | null;
  };
  counts: {
    resellers: number;
    customers: number;
    orders: number;
    journals: number;
    pending_recharges: number;
  };
  connectix: {
    configured: boolean;
    base_url: string;
    spec_version: string;
    balance?: ConnectixBalanceInfo | null;
  };
  subscription?: {
    domain: string;
    custom_sub_domain: string;
    white_label_enabled: boolean;
    command_set_sub_domain: string;
  };
  relay?: {
    domain: string;
    telegram_webhook_ip: string;
    telegram_webhook_pinned: boolean;
    agent_script_url: string;
    command_iran_agent: string;
    command_foreign_enable: string;
    command_foreign_disable: string;
  };
  commands: {
    update: string;
    backup: string;
    restore: string;
    doctor: string;
    token: string;
    relay?: string;
  };
};

type UpstreamPlanItem = {
  id: string;
  title: string;
  is_displayed_in_panel?: boolean;
  is_displayed_in_robot?: boolean;
  is_archived?: boolean;
  sell_price?: number;
};

type CouponItem = {
  id: string;
  coupon_code: string;
  is_active?: boolean;
  per_cent?: number | null;
  amount?: number | null;
  using_count?: number | null;
  used_count?: number | null;
  end_date?: string | null;
};

function formatTomanOrDash(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return `${digits(Math.round(Number(value)))} تومان`;
}

function ConnectixBillingCard({ balance }: { balance: ConnectixBalanceInfo }) {
  const unpaidAmount = balance.unpaid_invoices_amount ?? 0;
  const debtAmount = balance.debt_amount ?? 0;
  const items = [
    {
      label: "موجودی کیف پول",
      value: formatTomanOrDash(balance.wallet_balance),
      tone: "text-foreground",
    },
    {
      label: "اعتبار قابل استفاده",
      value: formatTomanOrDash(balance.available_credit),
      tone: "text-success",
    },
    {
      label: "بدهی فعلی",
      value: formatTomanOrDash(balance.debt_amount),
      tone: debtAmount > 0 ? "text-warning" : "text-foreground",
    },
    {
      label: "فاکتور جاری",
      value: formatTomanOrDash(balance.current_invoice_amount),
      tone: "text-foreground",
    },
    {
      label: "فاکتورهای پرداخت‌نشده",
      value: formatTomanOrDash(balance.unpaid_invoices_amount),
      tone: unpaidAmount > 0 ? "text-danger" : "text-foreground",
    },
    {
      label: "سقف اعتبار",
      value: formatTomanOrDash(balance.credit_limit),
      tone: "text-foreground",
    },
  ];

  return (
    <section className="panel grid gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="m-0 flex items-center gap-2 text-base font-bold text-foreground">
            <CreditCard size={17} aria-hidden="true" />
            وضعیت حساب و صورتحساب سرور مرکزی Connectix
          </h2>
          <p className="mt-1 mb-0 text-xs text-muted">
            موجودی، اعتبار مصرفی و وضعیت فاکتورهای فروشنده در سرور مرکزی
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
            balance.is_blocked_by_unpaid_invoice
              ? "bg-danger-soft text-danger"
              : unpaidAmount > 0
                ? "bg-warning-soft text-warning"
                : "bg-success-soft text-success"
          }`}
        >
          {balance.is_blocked_by_unpaid_invoice
            ? "مسدود به‌دلیل فاکتور پرداخت‌نشده"
            : unpaidAmount > 0
              ? "دارای فاکتور پرداخت‌نشده"
              : "وضعیت مالی سالم"}
        </span>
      </div>

      {balance.is_blocked_by_unpaid_invoice && (
        <StatusBanner tone="error" className="text-xs">
          <span>
            <strong>خرید از سرور مرکزی مسدود شده است:</strong> تا زمان تسویهٔ فاکتور پرداخت‌نشده در پنل
            اصلی Connectix، صدور اشتراک و تمدید سرویس برای نمایندگان انجام نخواهد شد.
          </span>
        </StatusBanner>
      )}

      <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 sm:grid-cols-3">
        {items.map((item) => (
          <div
            key={item.label}
            className="min-w-0 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5"
          >
            <span className="block text-[11.5px] text-muted">{item.label}</span>
            <strong className={`mt-1 block text-sm font-bold tabular-nums ${item.tone}`}>
              {item.value}
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function EditCouponModal({
  coupon,
  saved,
  close,
}: {
  coupon: CouponItem;
  saved: (msg: string) => void;
  close: () => void;
}) {
  const initialMode: "percent" | "amount" =
    coupon.per_cent && coupon.per_cent > 0 ? "percent" : "amount";
  const [code, setCode] = useState(coupon.coupon_code);
  const [mode, setMode] = useState<"percent" | "amount">(initialMode);
  const [value, setValue] = useState(
    initialMode === "percent"
      ? String(coupon.per_cent ?? "")
      : String(coupon.amount ?? ""),
  );
  const [limit, setLimit] = useState(
    coupon.using_count !== null && coupon.using_count !== undefined
      ? String(coupon.using_count)
      : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmedCode = code.trim();
    if (trimmedCode.length < 2 || trimmedCode.length > 64) {
      setError("کد تخفیف باید بین ۲ تا ۶۴ نویسه باشد.");
      return;
    }
    const cleanVal = normalizeDigits(value).replace(/[,٬_\s]/g, "");
    const numericVal = Number(cleanVal);
    if (!cleanVal || !Number.isSafeInteger(numericVal) || numericVal < 1) {
      setError("مقدار تخفیف باید یک عدد صحیح بزرگ‌تر از صفر باشد.");
      return;
    }
    if (mode === "percent" && numericVal > 100) {
      setError("درصد تخفیف باید بین ۱ تا ۱۰۰ باشد.");
      return;
    }
    let parsedLimit: number | null = null;
    if (limit.trim()) {
      const cleanLimit = normalizeDigits(limit).replace(/[,٬_\s]/g, "");
      const numericLimit = Number(cleanLimit);
      if (!cleanLimit || !Number.isSafeInteger(numericLimit) || numericLimit < 1) {
        setError("سقف دفعات استفاده باید عدد صحیح بزرگ‌تر از صفر باشد.");
        return;
      }
      parsedLimit = numericLimit;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/admin/connectix/coupons/${coupon.id}/update`, "POST", {
        coupon_code: trimmedCode,
        ...(mode === "percent"
          ? { per_cent: numericVal, amount: null }
          : { amount: numericVal, per_cent: null }),
        using_count: parsedLimit,
      });
      saved(`کد تخفیف «${trimmedCode}» با موفقیت ویرایش شد.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`ویرایش کد تخفیف · ${coupon.coupon_code}`}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit} className="grid gap-3">
        <Field label="کد تخفیف" required>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            dir="ltr"
            minLength={2}
            maxLength={64}
            required
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="نوع تخفیف">
            <AnimatedSelect
              name="edit_coupon_mode"
              label="نوع تخفیف"
              value={mode}
              onChange={(val) => {
                setMode(val as "percent" | "amount");
                setValue("");
              }}
              options={[
                { value: "percent", label: "درصدی (٪)" },
                { value: "amount", label: "مبلغ ثابت (تومان)" },
              ]}
              className="w-full"
            />
          </Field>
          <Field label={mode === "percent" ? "درصد (۱ تا ۱۰۰)" : "مبلغ (تومان)"} required>
            <input
              type="text"
              inputMode="numeric"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              dir="ltr"
              required
              placeholder={mode === "percent" ? "15" : "50000"}
            />
          </Field>
        </div>
        <Field label="سقف دفعات استفاده (اختیاری — خالی = نامحدود)">
          <input
            type="text"
            inputMode="numeric"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            dir="ltr"
            placeholder="مثلاً 50"
          />
        </Field>

        {error && (
          <StatusBanner tone="error" className="text-xs">
            {error}
          </StatusBanner>
        )}

        <footer className="mt-2 flex flex-wrap gap-2 border-t border-border pt-4">
          <button className="primary" type="submit" disabled={busy}>
            <Save size={15} aria-hidden="true" />
            {busy ? "در حال ذخیره…" : "ذخیرهٔ تغییرات"}
          </button>
          <button className="secondary" type="button" disabled={busy} onClick={close}>
            انصراف
          </button>
        </footer>
      </form>
    </Modal>
  );
}

export default function SystemPage() {
  const [tab, setTab] = useState<"updates" | "backup" | "connectix">("updates");
  const [status, setStatus] = useState<SystemStatusPayload | null>(null);
  const [plans, setPlans] = useState<UpstreamPlanItem[]>([]);
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [couponsAvailable, setCouponsAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [editingCoupon, setEditingCoupon] = useState<CouponItem | null>(null);
  const [deletingCoupon, setDeletingCoupon] = useState<CouponItem | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [branding, setBranding] = useState<SubscriptionBrandingInfo | null>(null);
  const [adminBrand, setAdminBrand] = useState("");
  const [adminTemplate, setAdminTemplate] = useState<SubscriptionTemplateId>("obsidian-orb");
  const [adminFilter, setAdminFilter] = useState<SubscriptionFilterConfig>(() => ({
    ...DEFAULT_SUBSCRIPTION_FILTER,
  }));
  const [brandBusy, setBrandBusy] = useState(false);
  const [relayOriginDraft, setRelayOriginDraft] = useState("");
  const [syncingWebhooks, setSyncingWebhooks] = useState(false);
  const loadControllerRef = useRef<AbortController | null>(null);

  // New coupon form
  const [couponCode, setCouponCode] = useState("");
  const [couponMode, setCouponMode] = useState<"percent" | "amount">("percent");
  const [couponValue, setCouponValue] = useState("");
  const [couponLimit, setCouponLimit] = useState("");

  const loadAll = useCallback(async (forceRelease = false) => {
    loadControllerRef.current?.abort();
    const controller = new AbortController();
    loadControllerRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const [sysRes, plansRes, coupRes, brandRes] = await Promise.all([
        api<{ data: SystemStatusPayload }>(
          `/admin/system/status${forceRelease ? "?refresh=1" : ""}`,
          "GET",
          undefined,
          controller.signal,
        ),
        api<{ data: { plans?: UpstreamPlanItem[] } }>(
          "/admin/plans",
          "GET",
          undefined,
          controller.signal,
        ).catch(() => null),
        api<{ data: CouponItem[]; meta: { available: boolean } }>(
          "/admin/connectix/coupons",
          "GET",
          undefined,
          controller.signal,
        ).catch(() => null),
        api<{ data: SubscriptionBrandingInfo }>(
          "/branding",
          "GET",
          undefined,
          controller.signal,
        ).catch(() => null),
      ]);
      if (controller.signal.aborted) return;
      setStatus(sysRes.data);
      if (sysRes.data.relay?.telegram_webhook_ip) {
        setRelayOriginDraft((prev) => prev || sysRes.data.relay?.telegram_webhook_ip || "");
      }
      setPlans(plansRes?.data?.plans ?? []);
      setCoupons(coupRes?.data ?? []);
      setCouponsAvailable(Boolean(coupRes?.meta?.available));
      if (brandRes?.data) {
        setBranding(brandRes.data);
        setAdminBrand(brandRes.data.subscription_brand ?? "");
        setAdminTemplate(resolveTemplateId(brandRes.data.subscription_template));
        setAdminFilter(normalizeFilterState(brandRes.data.subscription_filter));
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setError(errorText(err));
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
    return () => {
      loadControllerRef.current?.abort();
    };
  }, [revision, loadAll]);

  async function saveAdminBrand(event: FormEvent) {
    event.preventDefault();
    if (brandBusy) return;
    setBrandBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{ data: SubscriptionBrandingInfo }>("/branding", "PUT", {
        subscription_brand: adminBrand.trim(),
        subscription_template: adminTemplate,
        subscription_filter: adminFilter,
      });
      setBranding(res.data);
      setAdminBrand(res.data.subscription_brand ?? "");
      setAdminTemplate(resolveTemplateId(res.data.subscription_template));
      setAdminFilter(normalizeFilterState(res.data.subscription_filter));
      setNotice("برند، قالب صفحه و فیلتر سرورهای سابسکریپشن V2Ray با موفقیت ذخیره شد.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBrandBusy(false);
    }
  }

  async function downloadJsonBackup() {
    setExporting(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{
        meta: { exported_at: string; sha256: string; version: string };
        data: unknown;
      }>("/admin/system/backup-export");
      const blob = new Blob([JSON.stringify(res, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const link = document.createElement("a");
      link.href = url;
      link.download = `nexora-reseller-backup-${stamp}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setNotice(
        `نمای عملیاتی (JSON Snapshot) با اثرانگشت SHA-256 ${res.meta.sha256.slice(0, 12)}… دانلود شد.`,
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setExporting(false);
    }
  }

  async function toggleUpstreamPlan(
    planId: string,
    target: "panel" | "robot" | "archive",
    nextVal: boolean,
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/admin/connectix/plans/${planId}/visibility`, "POST", {
        target,
        value: nextVal,
      });
      setNotice("تنظیم طرح در پنل اصلی Connectix ذخیره شد.");
      setRevision((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function createCouponSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedCode = couponCode.trim();
    if (trimmedCode.length < 2 || trimmedCode.length > 64) {
      setError("کد تخفیف باید بین ۲ تا ۶۴ نویسه باشد.");
      return;
    }
    const cleanVal = normalizeDigits(couponValue).replace(/[,٬_\s]/g, "");
    const numericVal = Number(cleanVal);
    if (!cleanVal || !Number.isSafeInteger(numericVal) || numericVal < 1) {
      setError("مقدار تخفیف باید یک عدد صحیح بزرگ‌تر از صفر باشد.");
      return;
    }
    if (couponMode === "percent" && numericVal > 100) {
      setError("درصد تخفیف باید بین ۱ تا ۱۰۰ باشد.");
      return;
    }
    let parsedLimit: number | undefined;
    if (couponLimit.trim()) {
      const cleanLimit = normalizeDigits(couponLimit).replace(/[,٬_\s]/g, "");
      const numericLimit = Number(cleanLimit);
      if (!cleanLimit || !Number.isSafeInteger(numericLimit) || numericLimit < 1) {
        setError("سقف دفعات استفاده باید عدد صحیح بزرگ‌تر از صفر باشد.");
        return;
      }
      parsedLimit = numericLimit;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/admin/connectix/coupons", "POST", {
        coupon_code: trimmedCode,
        is_applied_to_all_plans: true,
        ...(couponMode === "percent" ? { per_cent: numericVal } : { amount: numericVal }),
        ...(parsedLimit !== undefined ? { using_count: parsedLimit } : {}),
      });
      setCouponCode("");
      setCouponValue("");
      setCouponLimit("");
      setNotice("کد تخفیف در پنل اصلی ثبت شد.");
      setRevision((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCoupon(coupon: CouponItem) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/admin/connectix/coupons/${coupon.id}/status`, "POST", {
        is_active: !coupon.is_active,
      });
      setNotice("وضعیت کد تخفیف به‌روزرسانی شد.");
      setRevision((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeCoupon(coupon: CouponItem) {
    setBusy(true);
    setError("");
    setDeleteError("");
    setNotice("");
    try {
      await api(`/admin/connectix/coupons/${coupon.id}/delete`, "POST", {});
      setDeletingCoupon(null);
      setNotice(`کد تخفیف «${coupon.coupon_code}» حذف شد.`);
      setRevision((v) => v + 1);
    } catch (err) {
      setDeleteError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function syncAllWebhooks() {
    if (syncingWebhooks) return;
    setSyncingWebhooks(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{
        data: { synced: number; failed: number; telegram_webhook_ip: string };
      }>("/admin/system/sync-webhooks", "POST", {});
      const { synced, failed, telegram_webhook_ip } = res.data;
      if (synced === 0 && failed === 0) {
        setNotice("هیچ ربات تلگرام فعالی برای همگام‌سازی یافت نشد.");
      } else if (failed === 0) {
        setNotice(
          `وب‌هوک ${digits(synced)} ربات تلگرام با موفقیت همگام‌سازی شد${
            telegram_webhook_ip ? ` (IP مستقیم: ${telegram_webhook_ip})` : ""
          }.`,
        );
      } else {
        setError(
          `همگام‌سازی برای ${digits(synced)} ربات موفق و برای ${digits(failed)} ربات ناموفق بود.`,
        );
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSyncingWebhooks(false);
    }
  }

  const releaseCheckFailed = Boolean(status && (!status.release.checked || status.release.error));

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="سیستم، به‌روزرسانی و تنظیمات">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            سیستم، به‌روزرسانی و تنظیمات
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            بررسی انتشارهای جدید، پشتیبان‌گیری و بازیابی، و تنظیمات مستقیم پنل اصلی Connectix
          </p>
        </div>
        <MotionButton
          className="secondary px-3.5"
          disabled={loading}
          onClick={() => void loadAll(true)}
        >
          <RefreshCw size={16} aria-hidden="true" />
          بررسی مجدد
        </MotionButton>
      </header>

      <div className="mb-5">
        <AnimatedTabs
          layoutPrefix="system-admin-tabs"
          label="بخش‌های مدیریت سیستم"
          value={tab}
          onChange={setTab}
          items={[
            { id: "updates", label: "به‌روزرسانی و وضعیت", icon: <CloudDownload size={15} /> },
            { id: "backup", label: "پشتیبان‌گیری و بازیابی", icon: <Database size={15} /> },
            { id: "connectix", label: "تنظیمات پنل اصلی", icon: <Sliders size={15} /> },
          ]}
        />
      </div>

      {notice && (
        <StatusBanner tone="success" className="mb-4 text-[13px]">
          {notice}
        </StatusBanner>
      )}
      {error && (
        <StatusBanner tone="error" className="mb-4 text-[13px]">
          {error}
        </StatusBanner>
      )}

      {loading && !status ? (
        <div className="panel">
          <SkeletonRows rows={5} />
        </div>
      ) : tab === "updates" ? (
        status ? (
          <div className="grid gap-4">
            <section className="panel grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="m-0 text-base font-bold text-foreground">وضعیت نسخه و به‌روزرسانی</h2>
                  <p className="mt-1 mb-0 text-xs text-muted">
                    نسخهٔ نصب‌شده روی سرور با آخرین انتشار رسمی در GitHub مقایسه می‌شود.
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                    status.release.update_available
                      ? "bg-warning-soft text-warning"
                      : releaseCheckFailed
                        ? "bg-warning-soft text-warning"
                        : "bg-success-soft text-success"
                  }`}
                >
                  {status.release.update_available || releaseCheckFailed ? (
                    <AlertTriangle size={14} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={14} aria-hidden="true" />
                  )}
                  {status.release.update_available
                    ? `نسخهٔ جدید ${status.release.latest_tag} آماده است`
                    : releaseCheckFailed
                      ? "بررسی نسخه ناموفق"
                      : `به‌روز است (v${status.version})`}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-control border border-border bg-surface-tertiary p-3.5">
                  <span className="block text-xs text-muted">نسخهٔ فعلی نصب‌شده</span>
                  <strong className="mt-1 block text-lg font-bold text-foreground" dir="ltr">
                    v{status.version}
                  </strong>
                </div>
                <div className="rounded-control border border-border bg-surface-tertiary p-3.5">
                  <span className="block text-xs text-muted">آخرین انتشار رسمی GitHub</span>
                  <strong className="mt-1 block text-lg font-bold text-foreground" dir="ltr">
                    {status.release.latest_tag || "نامشخص"}
                  </strong>
                </div>
                <div className="rounded-control border border-border bg-surface-tertiary p-3.5">
                  <span className="block text-xs text-muted">اتصال سرویس بالادستی</span>
                  <strong className="mt-1 block text-sm font-semibold text-foreground">
                    {status.connectix.configured ? "متصل و پیکربندی‌شده" : "توکن تنظیم نشده"}
                  </strong>
                </div>
              </div>

              <FormSection
                title="به‌روزرسانی خودکار با یک دستور (ایمن + پشتیبان خودکار)"
                description="این دستور به‌صورت خودکار قبل از ارتقا از پایگاه‌داده بکاپ می‌گیرد، SHA-256 انتشار جدید را تأیید می‌کند، فایل .env را حفظ می‌کند، کانتینرها را می‌سازد و HTTPS را بررسی می‌نماید."
              >
                <CopyValueField label="دستور به‌روزرسانی در سرور" value={status.commands.update} />
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={status.release.release_url}
                    target="_blank"
                    rel="noreferrer"
                    className="secondary inline-flex min-h-9 items-center gap-1.5 rounded-control border border-border px-3 text-xs font-medium text-foreground no-underline"
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    مشاهدهٔ تغییرات در GitHub Releases
                  </a>
                </div>
              </FormSection>
            </section>

            {status.connectix.balance && (
              <ConnectixBillingCard balance={status.connectix.balance} />
            )}

            <section className="panel grid min-w-0 grid-cols-1 gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="m-0 flex items-center gap-2 text-base font-bold text-foreground">
                    <Globe size={17} aria-hidden="true" />
                    لینک اشتراک اختصاصی V2Ray (White-Label)
                  </h2>
                  <p className="mt-1 mb-0 text-xs text-muted">
                    دامنهٔ فعال تحویل لینک اشتراک و نام برند فروش مستقیم مدیر در اپلیکیشن V2Ray
                  </p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-xs font-semibold ${
                    status.subscription?.custom_sub_domain
                      ? "bg-success-soft text-success"
                      : "bg-accent-soft text-accent-ink"
                  }`}
                >
                  {status.subscription?.custom_sub_domain
                    ? "دامنهٔ خنثی فعال"
                    : "فعال روی دامنهٔ پنل"}
                </span>
              </div>

              <form
                onSubmit={saveAdminBrand}
                className="grid min-w-0 grid-cols-1 gap-3.5 rounded-control border border-border bg-surface-tertiary p-3.5 [&_.field]:mb-0"
              >
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0 rounded-control border border-border bg-surface p-3">
                    <span className="block text-xs text-muted">دامنهٔ فعال لینک اشتراک</span>
                    <strong
                      className="mt-1 block truncate font-mono text-sm font-bold text-foreground"
                      dir="ltr"
                    >
                      {status.subscription?.domain ||
                        branding?.subscription_domain ||
                        (typeof window !== "undefined" ? window.location.host : "—")}
                    </strong>
                  </div>

                  <Field label="برند V2Ray فروش مستقیم مدیر">
                    <div className="flex min-w-0 gap-2">
                      <input
                        value={adminBrand}
                        onChange={(e) => setAdminBrand(e.target.value)}
                        maxLength={64}
                        placeholder="مثلاً SkyNet VIP"
                        className="min-w-0 flex-1"
                      />
                      <button
                        type="submit"
                        className="primary shrink-0 px-3 text-xs"
                        disabled={brandBusy}
                      >
                        <Save size={14} aria-hidden="true" />
                        {brandBusy ? "ذخیره…" : "ذخیره"}
                      </button>
                    </div>
                  </Field>
                </div>

                <Field
                  group
                  label="قالب سه‌بعدی صفحهٔ اشتراک مشتریان مستقیم مدیر"
                  hint="پس از انتخاب قالب، روی دکمهٔ ذخیره کلیک کنید."
                >
                  <TemplatePickerGrid
                    value={adminTemplate}
                    onChange={setAdminTemplate}
                    brandLabel={adminBrand.trim() || branding?.effective_brand || "VIP"}
                  />
                </Field>

                <div className="border-t border-border pt-3.5">
                  <SubscriptionFilterEditor
                    value={adminFilter}
                    onChange={setAdminFilter}
                    isAdmin
                    brandLabel={adminBrand.trim() || branding?.effective_brand || "VIP"}
                    countryCatalog={branding?.country_catalog}
                    supportedProtocols={branding?.supported_protocols}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
                  <button type="submit" className="primary px-4 text-xs" disabled={brandBusy}>
                    <Save size={14} aria-hidden="true" />
                    {brandBusy ? "در حال ذخیره…" : "ذخیرهٔ برند، قالب و فیلتر ساب"}
                  </button>
                </div>
              </form>

              <CopyValueField
                label="تنظیم زیردامنهٔ خنثی روی سرور"
                value={
                  status.subscription?.command_set_sub_domain ||
                  "sudo nexora-reseller sub-domain sub.yourdomain.com"
                }
                hint="با تنظیم یک زیردامنهٔ خنثی (رکورد A به IP سرور) و اجرای دستور بالا، نام دامنهٔ پنل مدیریت حتی داخل نشانی لینک اشتراک نیز دیده نخواهد شد."
              />
            </section>

            <section className="panel grid min-w-0 grid-cols-1 gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="m-0 flex items-center gap-2 text-base font-bold text-foreground">
                    <Network size={17} aria-hidden="true" />
                    تانل یک‌خطی سرور ایران (Iran Relay Agent — HAProxy)
                  </h2>
                  <p className="mt-1 mb-0 text-xs text-muted">
                    باز شدن سریع پنل و آپدیت لینک ساب روی همراه اول، ایرانسل و رایتل بدون تغییر لینک‌های
                    قبلی و بدون قطع شدن ربات تلگرام
                  </p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                    status.relay?.telegram_webhook_pinned
                      ? "bg-success-soft text-success"
                      : "bg-accent-soft text-accent-ink"
                  }`}
                >
                  {status.relay?.telegram_webhook_pinned
                    ? `وب‌هوک تلگرام متصل به ${status.relay.telegram_webhook_ip}`
                    : "حالت مستقیم (بدون تانل ایران)"}
                </span>
              </div>

              {(() => {
                const relayDom =
                  status.relay?.domain ||
                  status.subscription?.domain ||
                  (typeof window !== "undefined" ? window.location.hostname : "panel.yourdomain.com");
                const cleanOrigin = relayOriginDraft.trim().replace(/\s+/g, "");
                const effectiveOrigin =
                  cleanOrigin || status.relay?.telegram_webhook_ip || "<FOREIGN_VPS_IP>";
                const scriptUrl =
                  status.relay?.agent_script_url ||
                  "https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/scripts/iran-relay.sh";
                const iranCmd = `curl --proto '=https' --tlsv1.2 -fsSL ${scriptUrl} | sudo bash -s -- --origin ${effectiveOrigin} --domain ${relayDom}`;
                return (
                  <div className="grid min-w-0 grid-cols-1 gap-3.5 rounded-control border border-border bg-surface-tertiary p-3.5 [&_.field]:mb-0">
                    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field
                        label="آی‌پی عمومی سرور خارج (Origin IPv4)"
                        hint="اگر قبلاً دستور قدم ۱ را اجرا کرده باشید خودکار پر می‌شود."
                      >
                        <input
                          dir="ltr"
                          value={relayOriginDraft}
                          onChange={(e) => setRelayOriginDraft(normalizeDigits(e.target.value))}
                          placeholder="مثلاً 65.109.177.83"
                          className="font-mono"
                        />
                      </Field>
                      <div className="min-w-0 rounded-control border border-border bg-surface p-3">
                        <span className="block text-xs text-muted">دامنهٔ مقصد تانل (بدون تغییر ساب)</span>
                        <strong
                          className="mt-1 block truncate font-mono text-sm font-bold text-foreground"
                          dir="ltr"
                        >
                          {relayDom}
                        </strong>
                      </div>
                    </div>

                    <CopyValueField
                      label="قدم ۱ — اجرا روی سرور خارج (قفل وب‌هوک تلگرام روی IP خارج + ساخت دستور ایران)"
                      value={status.relay?.command_foreign_enable || "sudo nexora-reseller relay enable"}
                      hint="این دستور IP سرور خارج را در TELEGRAM_WEBHOOK_IP ثبت و وب‌هوک تمام ربات‌ها را همگام‌سازی می‌کند تا بعد از انتقال DNS به ایران، ربات‌های تلگرام قطع نشوند."
                    />

                    <CopyValueField
                      label="قدم ۲ — دستور Agent یک‌خطی برای اجرا روی سرور ایران (نصب خودکار HAProxy 80/443)"
                      value={iranCmd}
                      hint="تست اتصال، رفع تداخل پورت ۸۰/۴۴۳، نصب HAProxy، باز کردن فایروال UFW و بررسی سلامت HTTPS را تماماً خودکار انجام می‌دهد."
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface px-3 py-2.5 text-xs text-muted">
                      <span>
                        <strong className="text-foreground">قدم ۳:</strong> رکورد{" "}
                        <bdi dir="ltr" className="font-mono text-foreground">
                          A
                        </bdi>{" "}
                        دامنهٔ{" "}
                        <bdi dir="ltr" className="font-mono text-foreground">
                          {relayDom}
                        </bdi>{" "}
                        را در DNS روی IP سرور ایران با <strong className="text-foreground">ابر خاکستری (DNS Only)</strong> بگذارید (رکورد AAAA حذف شود).
                      </span>
                      <button
                        type="button"
                        className="secondary shrink-0 px-3 text-xs"
                        disabled={syncingWebhooks}
                        onClick={() => void syncAllWebhooks()}
                      >
                        <RefreshCw
                          size={13}
                          className={syncingWebhooks ? "animate-spin" : ""}
                          aria-hidden="true"
                        />
                        {syncingWebhooks ? "در حال همگام‌سازی…" : "همگام‌سازی وب‌هوک ربات‌ها"}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </section>

            <section className="panel">
              <h2 className="m-0 mb-3 text-base font-bold text-foreground">خلاصهٔ داده‌های عملیاتی</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {[
                  { label: "نمایندگان", value: status.counts.resellers },
                  { label: "مشتریان فعال", value: status.counts.customers },
                  { label: "کل سفارش‌ها", value: status.counts.orders },
                  { label: "اسناد دفترکل", value: status.counts.journals },
                  { label: "شارژ در انتظار", value: status.counts.pending_recharges },
                ].map((stat, idx) => (
                  <div
                    key={stat.label}
                    className={`min-w-0 rounded-control border border-border bg-surface-tertiary p-3 text-center ${
                      idx === 4 ? "col-span-2 sm:col-span-1" : ""
                    }`}
                  >
                    <span className="block text-xs text-muted">{stat.label}</span>
                    <strong className="mt-1 block text-xl font-bold text-foreground tabular-nums">
                      {digits(stat.value)}
                    </strong>
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : (
          <div className="panel">
            <EmptyState
              icon={<CloudDownload size={22} />}
              title="اطلاعات وضعیت سامانه دریافت نشد"
              description={error || "اتصال به سرور برای دریافت وضعیت نسخه ناموفق بود."}
              action={
                <MotionButton className="secondary" onClick={() => void loadAll(true)}>
                  تلاش دوباره
                </MotionButton>
              }
            />
          </div>
        )
      ) : tab === "backup" ? (
        status ? (
          <div className="grid gap-4">
            <section className="panel grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="m-0 text-base font-bold text-foreground">
                    دانلود نمای عملیاتی اخیر (خروجی JSON)
                  </h2>
                  <p className="mt-1 mb-0 text-xs text-muted">
                    این فایل یک نمای عملیاتی اخیر (Snapshot) خوانا و دارای اثرانگشت SHA-256 از رکوردهای اخیر نمایندگان، مشتریان، طرح‌ها، سفارش‌ها و گردش مالی است (بدون افشای رمزها و کلیدهای امنیتی) و جایگزین پشتیبان کامل پایگاه‌داده (PostgreSQL dump) نیست.
                  </p>
                </div>
                <MotionButton
                  type="button"
                  className="primary shrink-0 text-xs"
                  disabled={exporting}
                  onClick={downloadJsonBackup}
                >
                  <CloudDownload size={15} aria-hidden="true" />
                  {exporting ? "در حال آماده‌سازی…" : "دانلود نمای JSON"}
                </MotionButton>
              </div>
            </section>

            <section className="panel grid gap-4">
              <div>
                <h2 className="m-0 text-base font-bold text-foreground">
                  پشتیبان کامل پایگاه‌داده (PostgreSQL) و بازیابی ایمن
                </h2>
                <p className="mt-1 mb-0 text-xs text-muted">
                  برای بازیابی کامل ۱۰۰٪ سرور، علاوه بر فایل <code>.dump</code> حتماً نسخهٔ رمزگذاری‌شدهٔ فایل <code>.env</code> را خارج از سرور نگه دارید.
                </p>
              </div>
              <CopyValueField label="گرفتن پشتیبان کامل و اعتبارسنجی‌شده" value={status.commands.backup} />
              <CopyValueField
                label="بازیابی امن (همراه با پشتیبان ایمنی خودکار پیش از بازگردانی)"
                value={status.commands.restore}
              />
              <CopyValueField label="تعویض امن توکن API بالادستی" value={status.commands.token} />
            </section>
          </div>
        ) : (
          <div className="panel">
            <EmptyState
              icon={<Database size={22} />}
              title="اطلاعات پشتیبان‌گیری دریافت نشد"
              description={error || "اتصال به سرور برای دریافت دستورات پشتیبان‌گیری ناموفق بود."}
              action={
                <MotionButton className="secondary" onClick={() => void loadAll(true)}>
                  تلاش دوباره
                </MotionButton>
              }
            />
          </div>
        )
      ) : (
        <div className="grid gap-4">
          <div className="rounded-control border border-accent-border bg-accent-soft/60 px-4 py-3 text-xs leading-6 text-foreground">
            امکانات زیر مستقیماً به API رسمی تأییدشدهٔ پنل اصلی Connectix (نسخهٔ v
            {(status?.connectix.spec_version || "1.2.0").replace(/^v/i, "")}) متصل هستند. در صورت افزوده‌شدن تنظیمات جدیدتر در پنل اصلی، با خروجی‌گرفتن فایل OpenAPI جدید از بخش API Token قابل افزودن است.
          </div>

          {status?.connectix?.balance && (
            <ConnectixBillingCard balance={status.connectix.balance} />
          )}

          <section className="panel grid gap-4">
            <div>
              <h2 className="m-0 flex items-center gap-2 text-base font-bold text-foreground">
                <Settings size={17} aria-hidden="true" />
                کنترل نمایش طرح‌ها در پنل و ربات اصلی Connectix
              </h2>
              <p className="mt-1 mb-0 text-xs text-muted">
                نمایش یا مخفی‌سازی هر طرح در پنل فروشنده، ربات اصلی یا بایگانی بالادستی
              </p>
            </div>
            {plans.length ? (
              <div className="table-scroll overflow-x-auto">
                <table className="w-full border-collapse text-start text-[13px]">
                  <thead>
                    <tr>
                      <th>عنوان طرح</th>
                      <th>پنل اصلی</th>
                      <th>ربات اصلی</th>
                      <th className="text-end">بایگانی</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plans.map((plan) => (
                      <tr key={plan.id}>
                        <td className="font-medium text-foreground">
                          <span className="mobile-label" aria-hidden="true">طرح</span>
                          <div className="min-w-0 text-end md:text-start">
                            {plan.title}
                          </div>
                        </td>
                        <td>
                          <span className="mobile-label" aria-hidden="true">پنل اصلی</span>
                          <button
                            type="button"
                            className="secondary min-h-8 px-2.5 py-1 text-xs"
                            disabled={busy}
                            onClick={() =>
                              toggleUpstreamPlan(
                                plan.id,
                                "panel",
                                !(plan.is_displayed_in_panel ?? true),
                              )
                            }
                          >
                            {plan.is_displayed_in_panel === false ? "مخفی (نمایش بده)" : "نمایش داده می‌شود"}
                          </button>
                        </td>
                        <td>
                          <span className="mobile-label" aria-hidden="true">ربات اصلی</span>
                          <button
                            type="button"
                            className="secondary min-h-8 px-2.5 py-1 text-xs"
                            disabled={busy}
                            onClick={() =>
                              toggleUpstreamPlan(
                                plan.id,
                                "robot",
                                !(plan.is_displayed_in_robot ?? true),
                              )
                            }
                          >
                            {plan.is_displayed_in_robot === false ? "مخفی (نمایش بده)" : "نمایش داده می‌شود"}
                          </button>
                        </td>
                        <td className="text-end">
                          <span className="mobile-label" aria-hidden="true">بایگانی</span>
                          <button
                            type="button"
                            className="secondary min-h-8 px-2.5 py-1 text-xs"
                            disabled={busy}
                            onClick={() =>
                              toggleUpstreamPlan(plan.id, "archive", !plan.is_archived)
                            }
                          >
                            <Archive size={13} aria-hidden="true" />
                            {plan.is_archived ? "خروج از بایگانی" : "بایگانی"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={<Settings size={22} />}
                title="طرحی از سرور مرکزی دریافت نشد"
                description="اتصال API بالادستی را بررسی کنید."
              />
            )}
          </section>

          <section className="panel grid gap-4">
            <div>
              <h2 className="m-0 flex items-center gap-2 text-base font-bold text-foreground">
                <Tag size={17} aria-hidden="true" />
                مدیریت کدهای تخفیف (Coupons) پنل اصلی
              </h2>
              <p className="mt-1 mb-0 text-xs text-muted">
                ساخت، فعال/غیرفعال‌سازی و حذف کدهای تخفیف فروشنده در Connectix
              </p>
            </div>

            {couponsAvailable && (
              <form
                onSubmit={createCouponSubmit}
                className="grid gap-3 rounded-control border border-border bg-surface-tertiary p-3.5 sm:grid-cols-2 lg:grid-cols-4 [&_.field]:mb-0"
              >
                <Field label="کد تخفیف" required>
                  <input
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    dir="ltr"
                    minLength={2}
                    maxLength={64}
                    required
                    placeholder="NEXORA20"
                  />
                </Field>
                <Field label="نوع تخفیف">
                  <AnimatedSelect
                    name="coupon_mode"
                    label="نوع تخفیف"
                    value={couponMode}
                    onChange={(val) => {
                      setCouponMode(val as "percent" | "amount");
                      setCouponValue("");
                    }}
                    options={[
                      { value: "percent", label: "درصدی (٪)" },
                      { value: "amount", label: "مبلغ ثابت (تومان)" },
                    ]}
                    className="w-full"
                  />
                </Field>
                <Field label={couponMode === "percent" ? "درصد (۱ تا ۱۰۰)" : "مبلغ (تومان)"} required>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={couponValue}
                    onChange={(e) => setCouponValue(e.target.value)}
                    dir="ltr"
                    required
                    placeholder={couponMode === "percent" ? "15" : "50000"}
                  />
                </Field>
                <Field label="سقف دفعات استفاده (اختیاری)">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={couponLimit}
                      onChange={(e) => setCouponLimit(e.target.value)}
                      dir="ltr"
                      placeholder="50"
                      className="min-w-0 flex-1"
                    />
                    <button type="submit" className="primary shrink-0 px-3 text-xs" disabled={busy}>
                      <Plus size={14} aria-hidden="true" />
                      ثبت
                    </button>
                  </div>
                </Field>
              </form>
            )}

            {coupons.length ? (
              <div className="table-scroll overflow-x-auto">
                <table className="w-full border-collapse text-start text-[13px]">
                  <thead>
                    <tr>
                      <th>کد</th>
                      <th>تخفیف</th>
                      <th>مصرف</th>
                      <th>وضعیت</th>
                      <th className="text-end">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {coupons.map((c) => (
                      <tr key={c.id}>
                        <td className="font-semibold text-foreground">
                          <span className="mobile-label" aria-hidden="true">کد تخفیف</span>
                          <div className="min-w-0 text-end md:text-start">
                            <bdi dir="ltr">{c.coupon_code}</bdi>
                          </div>
                        </td>
                        <td className="tabular-nums">
                          <span className="mobile-label" aria-hidden="true">مقدار تخفیف</span>
                          <span>
                            {c.per_cent
                              ? `${digits(c.per_cent)}٪`
                              : c.amount
                                ? `${digits(c.amount)} تومان`
                                : "—"}
                          </span>
                        </td>
                        <td className="tabular-nums text-muted">
                          <span className="mobile-label" aria-hidden="true">سقف مصرف</span>
                          <span>
                            {digits(c.used_count ?? 0)}
                            {c.using_count ? ` / ${digits(c.using_count)}` : " / نامحدود"}
                          </span>
                        </td>
                        <td>
                          <span className="mobile-label" aria-hidden="true">وضعیت</span>
                          <span className={`badge ${c.is_active ? "active" : "inactive"}`}>
                            {c.is_active ? "فعال" : "غیرفعال"}
                          </span>
                        </td>
                        <td className="text-end">
                          <span className="mobile-label" aria-hidden="true">عملیات</span>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              className="secondary min-h-8 px-2.5 py-1 text-xs"
                              disabled={busy}
                              onClick={() => setEditingCoupon(c)}
                            >
                              <Pencil size={13} aria-hidden="true" />
                              ویرایش
                            </button>
                            <button
                              type="button"
                              className="secondary min-h-8 px-2.5 py-1 text-xs"
                              disabled={busy}
                              onClick={() => toggleCoupon(c)}
                            >
                              {c.is_active ? "غیرفعال" : "فعال"}
                            </button>
                            <button
                              type="button"
                              className="danger min-h-8 px-2.5 py-1 text-xs"
                              disabled={busy}
                              onClick={() => {
                                setDeleteError("");
                                setDeletingCoupon(c);
                              }}
                              aria-label={`حذف ${c.coupon_code}`}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={<Tag size={22} />}
                title={couponsAvailable ? "کد تخفیفی ثبت نشده است" : "لیست کدهای تخفیف در دسترس نیست"}
                description={
                  couponsAvailable
                    ? "از فرم بالا می‌توانید کد تخفیف جدید بسازید."
                    : "اتصال به API بالادستی برقرار نیست."
                }
              />
            )}
          </section>
        </div>
      )}

      <AnimatePresence initial={false}>
        {editingCoupon && (
          <EditCouponModal
            coupon={editingCoupon}
            saved={(msg) => {
              setEditingCoupon(null);
              setNotice(msg);
              setRevision((v) => v + 1);
            }}
            close={() => setEditingCoupon(null)}
          />
        )}
        {deletingCoupon && (
          <ConfirmDialog
            title="حذف کد تخفیف"
            description={`آیا از حذف کد تخفیف «${deletingCoupon.coupon_code}» از پنل اصلی اطمینان دارید؟`}
            details="این عملیات غیرقابل بازگشت است و کد تخفیف بلافاصله در سرور مرکزی غیرقابل استفاده خواهد شد."
            confirmLabel="حذف کد تخفیف"
            busyLabel="در حال حذف…"
            tone="danger"
            busy={busy}
            error={deleteError}
            onConfirm={() => removeCoupon(deletingCoupon)}
            onClose={() => {
              if (!busy) {
                setDeletingCoupon(null);
                setDeleteError("");
              }
            }}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
