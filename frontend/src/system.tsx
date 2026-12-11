import { useEffect, useState, type FormEvent } from "react";
import {
  Archive,
  CheckCircle2,
  CloudDownload,
  Database,
  ExternalLink,
  Plus,
  RefreshCw,
  Settings,
  Sliders,
  Tag,
  Trash2,
} from "lucide-react";
import { api, digits } from "./api";
import { AnimatedTabs, MotionButton } from "./motion-ui";
import { errorText, Field } from "./shared-ui";
import {
  CopyValueField,
  EmptyState,
  FormSection,
  SkeletonRows,
  StatusBanner,
} from "./ui-primitives";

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
  };
  commands: {
    update: string;
    backup: string;
    restore: string;
    doctor: string;
    token: string;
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

  // New coupon form
  const [couponCode, setCouponCode] = useState("");
  const [couponMode, setCouponMode] = useState<"percent" | "amount">("percent");
  const [couponValue, setCouponValue] = useState("");
  const [couponLimit, setCouponLimit] = useState("");

  async function loadAll(forceRelease = false) {
    setLoading(true);
    setError("");
    try {
      const [sysRes, plansRes, coupRes] = await Promise.all([
        api<{ data: SystemStatusPayload }>(
          `/admin/system/status${forceRelease ? "?refresh=1" : ""}`,
        ),
        api<{ data: { plans?: UpstreamPlanItem[] } }>("/admin/plans").catch(() => null),
        api<{ data: CouponItem[]; meta: { available: boolean } }>(
          "/admin/connectix/coupons",
        ).catch(() => null),
      ]);
      setStatus(sysRes.data);
      setPlans(plansRes?.data?.plans ?? []);
      setCoupons(coupRes?.data ?? []);
      setCouponsAvailable(Boolean(coupRes?.meta?.available));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll(false);
  }, [revision]);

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
      URL.revokeObjectURL(url);
      setNotice(
        `نسخهٔ پشتیبان منطقی (JSON) با اثرانگشت SHA-256 ${res.meta.sha256.slice(0, 12)}… دانلود شد.`,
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
    const numericVal = Number(couponValue);
    if (!couponCode.trim() || !numericVal || numericVal <= 0) {
      setError("کد تخفیف و مقدار معتبر وارد کنید.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/admin/connectix/coupons", "POST", {
        coupon_code: couponCode.trim(),
        is_applied_to_all_plans: true,
        ...(couponMode === "percent" ? { per_cent: numericVal } : { amount: numericVal }),
        ...(couponLimit ? { using_count: Number(couponLimit) } : {}),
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
    try {
      await api(`/admin/connectix/coupons/${coupon.id}/delete`, "POST", {});
      setNotice(`کد تخفیف «${coupon.coupon_code}» حذف شد.`);
      setRevision((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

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
      ) : tab === "updates" && status ? (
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
                    : "bg-success-soft text-success"
                }`}
              >
                <CheckCircle2 size={14} aria-hidden="true" />
                {status.release.update_available
                  ? `نسخهٔ جدید ${status.release.latest_tag} آماده است`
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

          <section className="panel">
            <h2 className="m-0 mb-3 text-base font-bold text-foreground">خلاصهٔ داده‌های عملیاتی</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                { label: "نمایندگان", value: status.counts.resellers },
                { label: "مشتریان فعال", value: status.counts.customers },
                { label: "کل سفارش‌ها", value: status.counts.orders },
                { label: "اسناد دفترکل", value: status.counts.journals },
                { label: "شارژ در انتظار", value: status.counts.pending_recharges },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-control border border-border bg-surface-tertiary p-3 text-center"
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
      ) : tab === "backup" && status ? (
        <div className="grid gap-4">
          <section className="panel grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="m-0 text-base font-bold text-foreground">
                  دانلود پشتیبان فوری (خروجی JSON)
                </h2>
                <p className="mt-1 mb-0 text-xs text-muted">
                  نسخهٔ پشتیبان خوانا و دارای اثرانگشت SHA-256 از نمایندگان، مشتریان، طرح‌ها، سفارش‌ها و گردش مالی (بدون افشای رمزها و کلیدهای امنیتی).
                </p>
              </div>
              <MotionButton
                type="button"
                className="primary text-xs"
                disabled={exporting}
                onClick={downloadJsonBackup}
              >
                <CloudDownload size={15} aria-hidden="true" />
                {exporting ? "در حال آماده‌سازی…" : "دانلود پشتیبان JSON"}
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
        <div className="grid gap-4">
          <div className="rounded-control border border-accent-border bg-accent-soft/60 px-4 py-3 text-xs leading-6 text-foreground">
            امکانات زیر مستقیماً به API رسمی تأییدشدهٔ پنل اصلی Connectix (نسخهٔ v1.2.0) متصل هستند. در صورت افزوده‌شدن تنظیمات جدیدتر در پنل اصلی، با خروجی‌گرفتن فایل OpenAPI جدید از بخش API Token قابل افزودن است.
          </div>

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
                        <td className="font-medium text-foreground">{plan.title}</td>
                        <td>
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
                className="grid gap-3 rounded-control border border-border bg-surface-tertiary p-3.5 sm:grid-cols-4"
              >
                <Field label="کد تخفیف" required>
                  <input
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    dir="ltr"
                    required
                    placeholder="NEXORA20"
                  />
                </Field>
                <Field label="نوع تخفیف">
                  <select
                    value={couponMode}
                    onChange={(e) => setCouponMode(e.target.value as "percent" | "amount")}
                    className="min-h-10 rounded-control border border-border bg-surface px-3 text-xs text-foreground"
                  >
                    <option value="percent">درصدی (٪)</option>
                    <option value="amount">مبلغ ثابت (تومان)</option>
                  </select>
                </Field>
                <Field label={couponMode === "percent" ? "درصد (۱ تا ۱۰۰)" : "مبلغ (تومان)"} required>
                  <input
                    type="number"
                    min={1}
                    max={couponMode === "percent" ? 100 : undefined}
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
                      type="number"
                      min={1}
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
                        <td className="font-semibold text-foreground" dir="ltr">
                          {c.coupon_code}
                        </td>
                        <td className="tabular-nums">
                          {c.per_cent
                            ? `${digits(c.per_cent)}٪`
                            : c.amount
                              ? `${digits(c.amount)} تومان`
                              : "—"}
                        </td>
                        <td className="tabular-nums text-muted">
                          {digits(c.used_count ?? 0)}
                          {c.using_count ? ` / ${digits(c.using_count)}` : " / نامحدود"}
                        </td>
                        <td>
                          <span className={`badge ${c.is_active ? "active" : "inactive"}`}>
                            {c.is_active ? "فعال" : "غیرفعال"}
                          </span>
                        </td>
                        <td className="text-end">
                          <div className="flex justify-end gap-1.5">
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
                              onClick={() => removeCoupon(c)}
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
    </section>
  );
}
