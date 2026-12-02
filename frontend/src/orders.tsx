import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Plus,
  RefreshCw,
  ShoppingBag,
  XCircle,
} from "lucide-react";
import {
  api,
  digits,
  orderStatusLabels,
  type ConnectixPlan,
  type Customer,
  type DashboardData,
  type Me,
  type PurchaseOrderItem,
} from "./api";
import { AnimatedSelect } from "./animated-select";
import { AnimatedTabs, MotionButton } from "./motion-ui";
import { errorText, Field, Modal } from "./shared-ui";
import {
  CopyValueField,
  EmptyState,
  FormSection,
  PasswordInput,
  SkeletonRows,
  StatusBanner,
} from "./ui-primitives";

const dateFmt = new Intl.DateTimeFormat("fa-IR", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});

type ProvisionResponse = {
  data: {
    order: PurchaseOrderItem;
    replayed: boolean;
    provisioning?: { client_id?: string; text_to_copy?: string };
  };
};

function PurchaseModal({
  plans,
  customers,
  walletAvailable,
  canCreate,
  canRenew,
  lowBalanceThreshold = 200000,
  completed,
  close,
}: {
  plans: ConnectixPlan[];
  customers: Customer[];
  walletAvailable: number;
  canCreate: boolean;
  canRenew: boolean;
  lowBalanceThreshold?: number;
  completed: (msg: string, textToCopy?: string) => void;
  close: () => void;
}) {
  const linkedCustomers = customers.filter(
    (c) => c.connectix_client_id && c.status !== "archived",
  );
  const [operation, setOperation] = useState<"create_client" | "add_plan">(
    canCreate ? "create_client" : "add_plan",
  );
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [customerId, setCustomerId] = useState(linkedCustomers[0]?.id ?? "");
  const [customerName, setCustomerName] = useState("");
  const [vpnPassword, setVpnPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [idempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selectedPlan = plans.find((p) => p.id === planId);
  const price = selectedPlan?.reseller_price_toman ?? selectedPlan?.sell_price ?? 0;
  const retail = selectedPlan?.retail_price_toman ?? price;
  const expectedProfit = retail - price;
  const remainingAfter = walletAvailable - price;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!planId) {
      setError("یک طرح فعال انتخاب کنید.");
      return;
    }
    if (operation === "add_plan" && !customerId) {
      setError("مشتری دارای اشتراک متصل را انتخاب کنید.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload =
        operation === "create_client"
          ? {
              operation,
              plan_id: planId,
              idempotency_key: idempotencyKey,
              customer_name: customerName.trim(),
              vpn_password: vpnPassword,
              ...(phone.trim() ? { phone: phone.trim() } : {}),
            }
          : {
              operation,
              plan_id: planId,
              idempotency_key: idempotencyKey,
              customer_id: customerId,
            };
      const res = await api<ProvisionResponse>("/orders", "POST", payload);
      const order = res.data.order;
      if (order.status === "unknown") {
        completed(
          operation === "create_client"
            ? "سفارش ثبت شد اما نتیجهٔ صدور قطعی نیست؛ اشتراک هنوز تحویل نشده و مبلغ تا بررسی مدیر رزرو می‌ماند."
            : "نتیجهٔ سفارش قطعی نیست؛ مبلغ تا بررسی مدیر رزرو می‌ماند.",
        );
      } else {
        completed(
          operation === "create_client"
            ? "مشتری ساخته شد و اشتراک «" + order.plan_title + "» آمادهٔ تحویل است."
            : "سفارش «" + order.plan_title + "» با موفقیت انجام شد.",
          res.data.provisioning?.text_to_copy,
        );
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={operation === "create_client" ? "ساخت مشتری و تحویل اشتراک" : "خرید / صدور اشتراک سرویس"}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <div className="mb-4 flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs">
          <span className="text-muted">موجودی کیف پول شما:</span>
          <strong className="font-bold text-foreground tabular-nums">
            {digits(walletAvailable)} تومان
          </strong>
        </div>

        <div className="mb-4">
          <span className="mb-1.5 block text-[12.5px] font-medium text-muted">
            نوع سفارش
          </span>
          <AnimatedTabs
            layoutPrefix="purchase-op-tabs"
            label="نوع عملیات خرید"
            value={operation}
            onChange={setOperation}
            items={[
              { id: "create_client" as const, label: "ساخت کاربر جدید" },
              { id: "add_plan" as const, label: "افزودن پلن به مشتری" },
            ].filter((item) => item.id === "create_client" ? canCreate : canRenew)}
          />
        </div>

        <FormSection
          title="انتخاب طرح و مشخصات سرویس"
          description="طرح اشتراک و اطلاعات مشتری دریافت‌کننده را مشخص کنید."
        >
          <Field label="طرح اشتراک">
            <AnimatedSelect
              name="plan"
              label="طرح اشتراک"
              value={planId}
              onChange={setPlanId}
              options={plans.map((p) => ({
                value: p.id,
                label: `${p.title} (${digits(p.reseller_price_toman ?? p.sell_price)} تومان)`,
              }))}
              className="w-full"
            />
          </Field>

          {operation === "create_client" ? (
            <>
              <Field label="نام مشتری در نکسورا (الزامی)" required>
                <input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="مثلاً علی احمدی"
                />
              </Field>
              <div className="grid gap-3">
                <PasswordInput
                  label="گذرواژهٔ سرویس (۵ تا ۸ نویسه)"
                  value={vpnPassword}
                  onChange={setVpnPassword}
                  required
                  minLength={5}
                  placeholder="12345"
                  hint="۵ تا ۸ نویسه؛ فقط حروف و اعداد"
                />
                <Field label="تلفن (اختیاری)">
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={32}
                    dir="ltr"
                    placeholder="09123456789"
                  />
                </Field>
              </div>
            </>
          ) : (
            <Field label="مشتری هدف (دارای اشتراک متصل)">
              {linkedCustomers.length ? (
                <AnimatedSelect
                  name="customer"
                  label="مشتری هدف"
                  value={customerId}
                  onChange={setCustomerId}
                  options={linkedCustomers.map((c) => ({
                    value: c.id,
                    label: `${c.name}${c.connectix_username ? ` (${c.connectix_username})` : ""}`,
                  }))}
                  className="w-full"
                />
              ) : (
                <p className="m-0 text-xs text-muted">
                  هیچ مشتری دارای اشتراک متصل ندارید؛ از «ساخت کاربر جدید» استفاده کنید.
                </p>
              )}
            </Field>
          )}
        </FormSection>

        {selectedPlan && (
          <div className="my-3 grid gap-2 rounded-[12px] border border-border-strong bg-surface-secondary/75 px-4 py-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted">کسر از کیف پول (نرخ همکاری):</span>
              <strong className="font-bold text-foreground tabular-nums">
                {digits(price)} تومان
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">قیمت فروش به مشتری:</span>
              <span className="font-medium text-foreground tabular-nums">
                {digits(retail)} تومان
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-border pt-2">
              <span className="text-muted">سود خالص شما:</span>
              <strong
                className={`font-bold tabular-nums ${expectedProfit >= 0 ? "text-success" : "text-danger"}`}
              >
                {digits(expectedProfit)} تومان
              </strong>
            </div>
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-muted">موجودی پس از خرید:</span>
              <span className="text-muted tabular-nums">
                {remainingAfter >= 0 ? `${digits(remainingAfter)} تومان` : "کسری موجودی"}
              </span>
            </div>
            {price > walletAvailable && (
              <StatusBanner tone="error" className="mt-1 py-2 text-xs">
                موجودی کیف پول برای این طرح کافی نیست.
              </StatusBanner>
            )}
            {price <= walletAvailable && remainingAfter < lowBalanceThreshold && (
              <span className="mt-1 block text-warning">
                پس از این خرید موجودی شما به کمتر از حد آستانه ({digits(lowBalanceThreshold)} تومان) می‌رسد.
              </span>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="error mb-3 text-[13px]">
            {error}
          </p>
        )}

        <footer className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
          <button
            className="primary"
            type="submit"
            disabled={
              busy ||
              !plans.length ||
              price > walletAvailable ||
              (operation === "add_plan" && !linkedCustomers.length)
            }
          >
            {busy ? "در حال ثبت…" : "تأیید و پرداخت از کیف پول"}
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

function ResolveOrderModal({
  order,
  resolved,
  close,
}: {
  order: PurchaseOrderItem;
  resolved: (msg: string) => void;
  close: () => void;
}) {
  const [outcome, setOutcome] = useState<"succeeded" | "failed">("failed");
  const [clientId, setClientId] = useState(order.connectix_client_id ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/admin/orders/${order.id}/resolve`, "POST", {
        outcome,
        ...(clientId.trim() ? { connectix_client_id: clientId.trim() } : {}),
        reason: reason.trim(),
      });
      resolved(
        outcome === "succeeded"
          ? `سفارش «${order.plan_title}» تأیید و مبلغ رزروشده تسویه شد.`
          : `سفارش «${order.plan_title}» ناموفق ثبت شد و مبلغ ${digits(order.amount_toman)} تومان به نماینده برگشت.`,
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="تعیین تکلیف دستی سفارش نامشخص"
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <div className="mb-4 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs text-muted">
          مبلغ رزروشده:{" "}
          <strong className="font-semibold text-foreground tabular-nums">
            {digits(order.amount_toman)} تومان
          </strong>{" "}
          · طرح: {order.plan_title}
        </div>

        <div className="mb-4">
          <AnimatedTabs
            layoutPrefix="resolve-outcome-tabs"
            label="تصمیم ادمین"
            value={outcome}
            onChange={setOutcome}
            items={[
              { id: "failed", label: "لغو و بازگشت به کیف پول" },
              { id: "succeeded", label: "تأیید موفقیت در سرور مرکزی" },
            ]}
          />
        </div>

        {outcome === "succeeded" && order.operation === "create_client" && (
          <Field label="شناسهٔ یکتای کاربر در سرور مرکزی (الزامی)">
            <input
              required
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              dir="ltr"
              placeholder="شناسهٔ یکتا (UUID)"
            />
          </Field>
        )}

        <Field label="توضیح بررسی">
          <input
            required
            minLength={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={255}
            placeholder="نتیجهٔ بررسی در پنل سرور مرکزی"
          />
        </Field>

        {error && (
          <p role="alert" className="error mb-3 text-[13px]">
            {error}
          </p>
        )}

        <footer className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
          <button
            className={outcome === "succeeded" ? "primary" : "danger"}
            disabled={busy}
            type="submit"
          >
            ثبت تصمیم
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

export default function OrdersPage({
  me,
  createCustomerIntent = 0,
}: {
  me: Me;
  createCustomerIntent?: number;
}) {
  const admin = me.role === "admin";
  const canCreate = Boolean(me.reseller?.permissions.includes("subscriptions.create") && me.reseller.permissions.includes("customers.create"));
  const canRenew = Boolean(me.reseller?.permissions.includes("subscriptions.renew"));
  const [orders, setOrders] = useState<PurchaseOrderItem[]>([]);
  const [plans, setPlans] = useState<ConnectixPlan[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [walletAvailable, setWalletAvailable] = useState(0);
  const [lowBalanceThreshold, setLowBalanceThreshold] = useState(200000);
  const [lowBalance, setLowBalance] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "succeeded" | "unknown" | "failed">("all");
  const [connectixReady, setConnectixReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [credentialsText, setCredentialsText] = useState("");
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [buying, setBuying] = useState(false);
  const [resolving, setResolving] = useState<PurchaseOrderItem | null>(null);
  const [revision, setRevision] = useState(0);
  const [handledCustomerIntent, setHandledCustomerIntent] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const ordersPath = admin ? "/admin/orders" : "/orders";
    Promise.all([
      api<{ data: PurchaseOrderItem[] }>(ordersPath, "GET", undefined, controller.signal),
      api<{ data: DashboardData }>("/dashboard?days=30", "GET", undefined, controller.signal),
      ...(admin
        ? []
        : [
            api<{ data: Customer[] }>("/customers?per_page=100", "GET", undefined, controller.signal),
          ]),
    ])
      .then(([ordRes, dashRes, custRes]) => {
        setOrders(ordRes.data);
        setConnectixReady(dashRes.data.connectix.available);
        setPlans(dashRes.data.connectix.enabled_plans ?? []);
        setWalletAvailable(dashRes.data.wallet?.available ?? 0);
        setLowBalance(Boolean(dashRes.data.alerts?.low_balance));
        setLowBalanceThreshold(dashRes.data.alerts?.low_balance_threshold_toman ?? 200000);
        if (custRes) setCustomers(custRes.data as Customer[]);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [admin, revision]);

  useEffect(() => {
    if (admin || createCustomerIntent <= handledCustomerIntent || loading) return;
    setHandledCustomerIntent(createCustomerIntent);
    if (!canCreate || !connectixReady || !plans.length) {
      setError("صدور اشتراک فعلاً در دسترس نیست؛ تنظیم سرویس یا دسترسی حساب را با مدیر بررسی کنید.");
      return;
    }
    setError("");
    setCredentialsText("");
    setBuying(true);
  }, [
    admin,
    canCreate,
    connectixReady,
    createCustomerIntent,
    handledCustomerIntent,
    loading,
    plans.length,
  ]);

  async function copyCreds() {
    try {
      await navigator.clipboard.writeText(credentialsText);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2000);
    } catch {
      setError("کپی خودکار انجام نشد؛ متن را دستی انتخاب کنید.");
    }
  }

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="سفارش‌ها و خرید">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            سفارش‌ها و صدور اشتراک
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {admin
              ? "نظارت بر تمام خریدهای نمایندگان و تعیین تکلیف سفارش‌های نامشخص"
              : "ساخت کاربر جدید، افزودن پلن و پیگیری سود و کسر از کیف پول"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MotionButton
            className="secondary px-3.5"
            disabled={loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={16} aria-hidden="true" />
            تازه‌سازی
          </MotionButton>
          {!admin && (canCreate || canRenew) && (
            <MotionButton
              className="primary"
              disabled={!connectixReady || !plans.length}
              onClick={() => {
                setCredentialsText("");
                setBuying(true);
              }}
            >
              <Plus size={18} aria-hidden="true" />
              خرید / صدور اشتراک
            </MotionButton>
          )}
        </div>
      </header>

      {message && (
        <StatusBanner
          tone="success"
          className="mb-4"
          action={
            <button
              className="text-button text-xs"
              type="button"
              onClick={() => {
                setMessage("");
                setCredentialsText("");
              }}
            >
              بستن
            </button>
          }
        >
          <div className="grid gap-2">
            <span>{message}</span>
            {credentialsText && (
              <div className="grid gap-2 rounded-control border border-border bg-surface p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">اطلاعات تحویلی اشتراک:</span>
                  <button
                    type="button"
                    className="secondary min-h-8 px-2.5 py-1 text-xs"
                    onClick={copyCreds}
                  >
                    {copiedCreds ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                    {copiedCreds ? "کپی شد" : "کپی متن"}
                  </button>
                </div>
                <pre dir="ltr" className="m-0 whitespace-pre-wrap text-xs text-foreground">
                  {credentialsText}
                </pre>
              </div>
            )}
          </div>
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

      {!admin && lowBalance && (
        <StatusBanner tone="warning" className="mb-4 text-xs">
          موجودی کیف پول شما ({digits(walletAvailable)} تومان) کمتر از حد آستانه ({digits(lowBalanceThreshold)} تومان) است.
        </StatusBanner>
      )}

      <section className="panel">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <AnimatedTabs
            layoutPrefix="orders-status-filter"
            label="فیلتر وضعیت سفارش‌ها"
            value={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: "all", label: "همه" },
              { id: "succeeded", label: "تکمیل‌شده" },
              { id: "unknown", label: "نیازمند بررسی" },
              { id: "failed", label: "ناموفق" },
            ]}
          />
        </div>
        {loading ? (
          <div role="status">
            <span className="sr-only">در حال دریافت سفارش‌ها…</span>
            <SkeletonRows rows={4} />
          </div>
        ) : orders.filter((o) => statusFilter === "all" || o.status === statusFilter).length ? (
          <div className="table-scroll overflow-x-auto">
            <table className="w-full border-collapse text-start text-[13px]">
              <thead>
                <tr>
                  {admin && <th>نماینده</th>}
                  <th>مشتری</th>
                  <th>طرح و عملیات</th>
                  <th>کسر کیف پول / سود</th>
                  <th>وضعیت</th>
                  <th>زمان</th>
                  {admin && <th className="text-end">بررسی</th>}
                </tr>
              </thead>
              <tbody>
                {orders
                  .filter((o) => statusFilter === "all" || o.status === statusFilter)
                  .map((order) => (
                  <tr key={order.id}>
                    {admin && (
                      <td className="font-medium text-foreground">
                        <span className="mobile-label" aria-hidden="true">نماینده</span>
                        {order.reseller_name ?? "—"}
                      </td>
                    )}
                    <td>
                      <span className="mobile-label" aria-hidden="true">مشتری</span>
                      {order.customer_name ?? "—"}
                    </td>
                    <td>
                      <span className="mobile-label" aria-hidden="true">طرح</span>
                      <span className="block font-medium text-foreground">{order.plan_title}</span>
                      <span className="text-xs text-muted">
                        {order.operation === "create_client" ? "ساخت کاربر جدید" : "افزودن پلن"}
                      </span>
                    </td>
                    <td className="tabular-nums">
                      <span className="mobile-label" aria-hidden="true">مبلغ</span>
                      <strong className="block font-semibold text-foreground">
                        {digits(order.wholesale_price_toman || order.amount_toman)} تومان
                      </strong>
                      <span className="text-[11px] text-success">
                        فروش {digits(order.retail_price_toman || order.amount_toman)} · سود {digits(order.profit_toman ?? 0)}
                      </span>
                    </td>
                    <td>
                      <span className="mobile-label" aria-hidden="true">وضعیت</span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ${
                          order.status === "succeeded"
                            ? "bg-success-soft text-success"
                            : order.status === "failed"
                              ? "bg-danger-soft text-danger"
                              : "bg-warning-soft text-warning"
                        }`}
                      >
                        {order.status === "succeeded" ? (
                          <CheckCircle2 size={13} aria-hidden="true" />
                        ) : order.status === "failed" ? (
                          <XCircle size={13} aria-hidden="true" />
                        ) : (
                          <AlertTriangle size={13} aria-hidden="true" />
                        )}
                        {orderStatusLabels[order.status] ?? order.status}
                      </span>
                      {order.error_message && order.status !== "succeeded" && (
                        <span className="mt-1 block max-w-[240px] truncate text-[11px] text-muted" title={order.error_message}>
                          {order.error_message}
                        </span>
                      )}
                    </td>
                    <td className="text-xs text-muted tabular-nums">
                      <span className="mobile-label" aria-hidden="true">زمان</span>
                      {dateFmt.format(new Date(order.created_at))}
                    </td>
                    {admin && (
                      <td>
                        <span className="mobile-label" aria-hidden="true">بررسی</span>
                        <div className="row-actions flex justify-end">
                          {order.status === "unknown" ? (
                            <MotionButton
                              className="secondary px-3 py-1.5 text-xs"
                              onClick={() => setResolving(order)}
                            >
                              تعیین تکلیف
                            </MotionButton>
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<ShoppingBag size={24} aria-hidden="true" />}
            title="هنوز سفارشی ثبت نشده است"
            description={
              admin
                ? "سفارش‌های ثبت‌شده توسط نمایندگان اینجا فهرست می‌شوند."
                : connectixReady
                  ? "با داشتن موجودی کیف پول می‌توانید از دکمهٔ «خرید / صدور اشتراک» استفاده کنید."
                  : "برای خرید اشتراک، ابتدا اتصال سرور مرکزی باید برقرار شود."
            }
          />
        )}
      </section>

      <AnimatePresence initial={false}>
        {buying && (
          <PurchaseModal
            plans={plans}
            customers={customers}
            walletAvailable={walletAvailable}
            canCreate={canCreate}
            canRenew={canRenew}
            lowBalanceThreshold={lowBalanceThreshold}
            completed={(msg, creds) => {
              setBuying(false);
              setMessage(msg);
              if (creds) setCredentialsText(creds);
              setRevision((v) => v + 1);
            }}
            close={() => setBuying(false)}
          />
        )}
        {resolving && (
          <ResolveOrderModal
            order={resolving}
            resolved={(msg) => {
              setResolving(null);
              setMessage(msg);
              setRevision((v) => v + 1);
            }}
            close={() => setResolving(null)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
