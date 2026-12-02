import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import { ArrowDownLeft, ArrowUpRight, Plus, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import {
  api,
  digits,
  normalizeDigits,
  statusLabel,
  walletEventLabels,
  type AdminWalletReseller,
  type Me,
  type WalletJournalItem,
  type WalletSummary,
} from "./api";
import { AnimatedTabs, MotionButton, NumberTicker } from "./motion-ui";
import { errorText, Field, Modal } from "./shared-ui";
import RechargePanel from "./recharge";
import {
  AdornedInput,
  EmptyState,
  FormSection,
  MoneyInput,
  SkeletonRows,
  StatusBanner,
} from "./ui-primitives";

type AdminWalletPayload = {
  summary: WalletSummary;
  resellers: AdminWalletReseller[];
  journals: WalletJournalItem[];
};

type ResellerWalletPayload = {
  summary: WalletSummary;
  journals: WalletJournalItem[];
};

const dateFmt = new Intl.DateTimeFormat("fa-IR", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});

function AdjustModal({
  reseller,
  saved,
  close,
}: {
  reseller: AdminWalletReseller;
  saved: (message: string) => void;
  close: () => void;
}) {
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("100000");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState(
    `TX-${Date.now().toString(36).toUpperCase()}`,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const numeric = Number(normalizeDigits(amount).replace(/[,_\s]/g, ""));
    if (!Number.isInteger(numeric) || numeric < 1) {
      setError("مبلغ باید یک عدد صحیح مثبت به تومان باشد.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/admin/resellers/${reseller.reseller_id}/wallet/adjust`, "POST", {
        direction,
        amount: numeric,
        reason: reason.trim(),
        reference: reference.trim(),
      });
      saved(
        direction === "credit"
          ? `کیف پول «${reseller.name}» به مبلغ ${digits(numeric)} تومان شارژ شد.`
          : `مبلغ ${digits(numeric)} تومان از کیف پول «${reseller.name}» کسر شد.`,
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`تعدیل کیف پول · ${reseller.name}`}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <div className="mb-4 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs text-muted">
          موجودی فعلی:{" "}
          <strong className="font-semibold text-foreground tabular-nums">
            {digits(reseller.available)} تومان
          </strong>
        </div>

        <div className="mb-4">
          <span className="mb-1.5 block text-[12.5px] font-medium text-muted">
            نوع سند
          </span>
          <AnimatedTabs
            layoutPrefix="wallet-adjust-dir"
            label="نوع عملیات مالی"
            value={direction}
            onChange={setDirection}
            items={[
              { id: "credit", label: "افزایش اعتبار (شارژ)" },
              { id: "debit", label: "کسر دستی" },
            ]}
          />
        </div>

        <FormSection
          title="جزئیات سند مالی"
          description="تمامی مبالغ بر حسب تومان و با ثبت مرجع یکتا در دفترکل درج می‌شوند."
        >
          <MoneyInput
            label="مبلغ (تومان)"
            value={amount}
            onValueChange={setAmount}
            required
            placeholder="۱۰۰٬۰۰۰"
            suffix="تومان"
          />
          <Field label="شرح سند (الزامی)" required>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              minLength={2}
              maxLength={255}
              placeholder="مثلاً واریز کارت‌به‌کارت تأییدشده"
            />
          </Field>
          <Field
            label="شناسهٔ مرجع یکتا (جلوگیری از ثبت تکراری)"
            required
            hint="برای جلوگیری از تراکنش تکراری، این شناسه یکتا باشد."
          >
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              required
              minLength={2}
              maxLength={120}
              dir="ltr"
            />
          </Field>
        </FormSection>

        {error && (
          <StatusBanner tone="error" className="mt-3 text-[13px]">
            {error}
          </StatusBanner>
        )}

        <footer className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
          <button
            className={direction === "credit" ? "primary" : "danger"}
            disabled={busy}
            type="submit"
          >
            {direction === "credit" ? "ثبت شارژ" : "ثبت کسر"}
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

export default function WalletPage({ me }: { me: Me }) {
  const admin = me.role === "admin";
  const [adminData, setAdminData] = useState<AdminWalletPayload | null>(null);
  const [resellerData, setResellerData] = useState<ResellerWalletPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [adjusting, setAdjusting] = useState<AdminWalletReseller | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    if (admin) {
      api<{ data: AdminWalletPayload }>("/admin/wallets", "GET", undefined, controller.signal)
        .then((res) => setAdminData(res.data))
        .catch((err) => {
          if (err.name !== "AbortError") setError(errorText(err));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else {
      api<{ data: ResellerWalletPayload }>("/wallet", "GET", undefined, controller.signal)
        .then((res) => setResellerData(res.data))
        .catch((err) => {
          if (err.name !== "AbortError") setError(errorText(err));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    return () => controller.abort();
  }, [admin, revision]);

  const summary = admin ? adminData?.summary : resellerData?.summary;
  const availableAmount = admin ? (summary?.total_available ?? 0) : (summary?.available ?? 0);
  const heldAmount = admin ? (summary?.total_held ?? 0) : (summary?.held ?? 0);
  const journals = admin ? (adminData?.journals ?? []) : (resellerData?.journals ?? []);

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="کیف پول و دفترکل">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            کیف پول و دفترکل
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {admin
              ? "موجودی نمایندگان و ثبت اسناد دوطرفه به تومان"
              : "موجودی قابل استفاده، مبالغ رزروشده و گردش حساب شما به تومان"}
          </p>
        </div>
        <MotionButton
          className="secondary px-3.5"
          disabled={loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          <RefreshCw size={16} aria-hidden="true" />
          تازه‌سازی
        </MotionButton>
      </header>

      {message && (
        <StatusBanner
          tone="success"
          className="mb-4"
          action={
            <button
              className="text-button text-xs"
              type="button"
              onClick={() => setMessage("")}
            >
              بستن
            </button>
          }
        >
          <span>{message}</span>
        </StatusBanner>
      )}

      {error && (
        <StatusBanner
          tone="error"
          className="mb-4"
          action={
            <MotionButton className="secondary" onClick={() => setRevision((v) => v + 1)}>
              تلاش دوباره
            </MotionButton>
          }
        >
          <p className="m-0 text-sm">{error}</p>
        </StatusBanner>
      )}

      <div className="mb-5 grid gap-4 sm:grid-cols-2">
        <article className="panel stat-surface flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-medium text-muted">
            <span>{admin ? "مجموع موجودی قابل استفاده نمایندگان" : "موجودی قابل استفاده"}</span>
            <span className="grid size-8 place-items-center rounded-control border border-accent-border bg-accent-soft text-accent-ink shadow-2xs">
              <Wallet size={17} aria-hidden="true" />
            </span>
          </div>
          <strong className="text-[28px] font-bold text-foreground tabular-nums">
            <NumberTicker value={availableAmount} />{" "}
            <small className="text-sm font-normal text-muted">تومان</small>
          </strong>
          <span className="text-xs text-muted">محاسبه‌شده از دفترکل تغییرناپذیر</span>
        </article>

        <article className="panel stat-surface flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-medium text-muted">
            <span>{admin ? "مجموع مبالغ رزروشده" : "موجودی رزروشده"}</span>
            <span className="grid size-8 place-items-center rounded-control border border-border bg-surface-secondary text-muted">
              <ShieldCheck size={17} aria-hidden="true" />
            </span>
          </div>
          <strong className="text-[28px] font-bold text-foreground tabular-nums">
            <NumberTicker value={heldAmount} />{" "}
            <small className="text-sm font-normal text-muted">تومان</small>
          </strong>
          <span className="text-xs text-muted">مبلغ مسدودشده برای سفارش‌های در جریان</span>
        </article>
      </div>

      {admin && (
        <section className="panel mb-5" aria-label="کیف پول نمایندگان">
          <header className="mb-4 flex items-center justify-between gap-3">
            <h2 className="m-0 text-base font-semibold text-foreground">
              موجودی نمایندگان
            </h2>
          </header>
          {loading ? (
            <SkeletonRows rows={4} />
          ) : adminData?.resellers.length ? (
            <div className="table-scroll overflow-x-auto">
              <table className="w-full border-collapse text-start text-[13px]">
                <thead>
                  <tr>
                    <th>نماینده</th>
                    <th>وضعیت</th>
                    <th>موجودی قابل استفاده</th>
                    <th>رزروشده</th>
                    <th className="text-end">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {adminData.resellers.map((row) => (
                    <tr key={row.reseller_id}>
                      <td className="font-medium text-foreground">
                        <span className="mobile-label" aria-hidden="true">نماینده</span>
                        {row.name}
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">وضعیت</span>
                        <span className={`badge ${row.status}`}>
                          {statusLabel[row.status] ?? row.status}
                        </span>
                      </td>
                      <td className="font-semibold text-foreground tabular-nums">
                        <span className="mobile-label" aria-hidden="true">موجودی</span>
                        {digits(row.available)} تومان
                      </td>
                      <td className="text-muted tabular-nums">
                        <span className="mobile-label" aria-hidden="true">رزرو</span>
                        {digits(row.held)} تومان
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">عملیات</span>
                        <div className="row-actions flex justify-end">
                          <MotionButton
                            className="secondary px-3 py-1.5 text-xs"
                            onClick={() => setAdjusting(row)}
                          >
                            <Plus size={14} aria-hidden="true" />
                            شارژ / تعدیل
                          </MotionButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="m-0 text-xs text-muted">هنوز نماینده‌ای ثبت نشده است.</p>
          )}
        </section>
      )}

      <RechargePanel admin={admin} canRequest={me.reseller?.permissions.includes("wallet.recharge") ?? false} onChange={() => setRevision((v) => v + 1)} />

      <section className="panel" aria-label="دفترکل تراکنش‌ها">
        <header className="mb-4">
          <h2 className="m-0 text-base font-semibold text-foreground">
            تاریخچهٔ اسناد دفترکل
          </h2>
          <p className="mt-1 mb-0 text-xs text-muted">
            ثبت قطعی دوطرفه — غیرقابل ویرایش و حذف
          </p>
        </header>

        {loading ? (
          <p className="m-0 py-4 text-sm text-muted">در حال دریافت…</p>
        ) : journals.length ? (
          <div className="table-scroll overflow-x-auto">
            <table className="w-full border-collapse text-start text-[13px]">
              <thead>
                <tr>
                  <th>نوع سند</th>
                  <th>مبلغ</th>
                  <th>شناسهٔ مرجع</th>
                  <th>شرح</th>
                  <th>زمان</th>
                </tr>
              </thead>
              <tbody>
                {journals.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <span className="mobile-label" aria-hidden="true">نوع</span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ${
                          item.direction === "credit"
                            ? "bg-success-soft text-success"
                            : "bg-danger-soft text-danger"
                        }`}
                      >
                        {item.direction === "credit" ? (
                          <ArrowDownLeft size={13} aria-hidden="true" />
                        ) : (
                          <ArrowUpRight size={13} aria-hidden="true" />
                        )}
                        {walletEventLabels[item.event_type] ?? item.event_type}
                      </span>
                    </td>
                    <td className="font-semibold text-foreground tabular-nums">
                      <span className="mobile-label" aria-hidden="true">مبلغ</span>
                      {item.direction === "credit" ? "+" : "-"}
                      {digits(item.amount)} تومان
                    </td>
                    <td className="text-muted">
                      <span className="mobile-label" aria-hidden="true">مرجع</span>
                      <code className="text-xs" dir="ltr">{item.reference}</code>
                    </td>
                    <td className="text-muted">
                      <span className="mobile-label" aria-hidden="true">شرح</span>
                      {item.reason}
                    </td>
                    <td className="text-xs text-muted tabular-nums">
                      <span className="mobile-label" aria-hidden="true">زمان</span>
                      {dateFmt.format(new Date(item.created_at))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="m-0 py-4 text-xs text-muted">هنوز سندی در دفترکل ثبت نشده است.</p>
        )}
      </section>

      <AnimatePresence initial={false}>
        {adjusting && (
          <AdjustModal
            reseller={adjusting}
            saved={(msg) => {
              setAdjusting(null);
              setMessage(msg);
              setRevision((v) => v + 1);
            }}
            close={() => setAdjusting(null)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
