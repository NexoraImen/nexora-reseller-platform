import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
  XCircle,
} from "lucide-react";
import {
  api,
  ApiError,
  digits,
  orderStatusLabels,
  type ConnectixPlan,
  type Customer,
  type CustomerConnectixDetail,
  type DashboardData,
  type Me,
  type PlanPolicyRow,
  type PurchaseOrderItem,
  type WalletSummary,
} from "./api";
import { AnimatedSelect } from "./animated-select";
import { AnimatedTabs, MotionButton } from "./motion-ui";
import { copyToClipboard, errorText, Field, Modal } from "./shared-ui";
import {
  CopyValueField,
  EmptyState,
  FormSection,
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

function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isDefinitiveClientError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 400 || err.status === 409 || err.status === 422)
  );
}

function generateVpnPassword(length = 6): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

const dateFmt = new Intl.DateTimeFormat("fa-IR", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});

type ProvisionPayload = {
  client_id?: string;
  customer_id?: string;
  customer_name?: string;
  username?: string;
  subscription_link?: string;
  qr_svg_data_uri?: string;
  expire_date?: string | null;
  count_of_devices?: number;
  active_plan?: {
    title?: string;
    traffic_amount?: number | string | null;
    used_traffic?: number;
    expire_date?: string | null;
  } | null;
  text_to_copy?: string;
};

type ProvisionResponse = {
  data: {
    order: PurchaseOrderItem;
    replayed: boolean;
    provisioning?: ProvisionPayload;
  };
};

function InstantDeliveryModal({
  order,
  provisioning,
  admin = false,
  onNewOrder,
  close,
}: {
  order: PurchaseOrderItem;
  provisioning: ProvisionPayload;
  admin?: boolean;
  onNewOrder?: () => void;
  close: () => void;
}) {
  const [prov, setProv] = useState<ProvisionPayload>(provisioning);
  const [copiedKey, setCopiedKey] = useState<"" | "link" | "msg" | "raw">("");
  const [copyErr, setCopyErr] = useState("");
  const [showReadyText, setShowReadyText] = useState(false);
  const [hydrating, setHydrating] = useState(false);
  const [hydrateErr, setHydrateErr] = useState("");
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setProv(provisioning);
  }, [provisioning]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const subLink = prov.subscription_link || "";
  const hasDeliveryPayload = Boolean(subLink || prov.text_to_copy);
  const targetCustomerId = prov.customer_id || order.customer_id || "";
  const customerLabel = prov.customer_name || order.customer_name || "مشتری";
  const serviceUsername = prov.username || "";
  const planTitle = prov.active_plan?.title || order.plan_title;
  const expireText = prov.expire_date
    ? new Date(prov.expire_date).toLocaleDateString("fa-IR")
    : "";
  const trafficRaw = prov.active_plan?.traffic_amount;
  const trafficText =
    trafficRaw === "Unlimited" || trafficRaw === null
      ? "نامحدود"
      : typeof trafficRaw === "number"
        ? `${digits(trafficRaw)} گیگابایت`
        : "";

  const extraUsers = order.extra_users_count ?? 0;
  const readyMessage = [
    `اشتراک شما آماده شد ✅`,
    `طرح: ${planTitle}`,
    serviceUsername ? `نام کاربری: ${serviceUsername}` : "",
    trafficText ? `حجم: ${trafficText}` : "",
    prov.count_of_devices
      ? extraUsers > 0
        ? `تعداد کاربر: ${digits(prov.count_of_devices + extraUsers)} (${digits(prov.count_of_devices)} پایه + ${digits(extraUsers)} اضافه)`
        : `تعداد دستگاه: ${digits(prov.count_of_devices)}`
      : extraUsers > 0
        ? `کاربر اضافه: +${digits(extraUsers)}`
        : "",
    expireText ? `تاریخ انقضا: ${expireText}` : "",
    subLink ? `\nلینک اتصال (ساب):\n${subLink}` : "",
    !subLink && prov.text_to_copy ? `\n${prov.text_to_copy}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  async function copyText(text: string, key: "link" | "msg" | "raw") {
    setCopyErr("");
    const ok = await copyToClipboard(text);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    if (ok) {
      setCopiedKey(key);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(""), 2200);
    } else {
      setCopiedKey("");
      setCopyErr("مرورگر اجازهٔ کپی خودکار را نداد؛ متن زیر را دستی انتخاب و کپی کنید.");
      if (key === "msg") setShowReadyText(true);
    }
  }

  async function retryHydrate() {
    if (!targetCustomerId || hydrating) return;
    setHydrating(true);
    setHydrateErr("");
    try {
      const res = await api<{ data: CustomerConnectixDetail }>(
        admin
          ? `/admin/customers/${targetCustomerId}/overview`
          : `/customers/${targetCustomerId}/connectix`,
      );
      const cx = res.data.connectix;
      if (cx && (cx.subscription_link || cx.qr_svg_data_uri)) {
        setProv((prev) => ({
          ...prev,
          username: cx.username || prev.username,
          subscription_link: cx.subscription_link || prev.subscription_link,
          qr_svg_data_uri: cx.qr_svg_data_uri || prev.qr_svg_data_uri,
          expire_date: cx.expire_date ?? prev.expire_date,
          count_of_devices: cx.count_of_devices || prev.count_of_devices,
          active_plan: cx.active_plan
            ? {
                title: cx.active_plan.title,
                traffic_amount: cx.active_plan.traffic_amount,
                used_traffic: cx.active_plan.used_traffic,
                expire_date: cx.active_plan.expire_date,
              }
            : prev.active_plan,
        }));
      } else {
        setHydrateErr("لینک اشتراک هنوز از سرور مرکزی دریافت نشد؛ چند لحظه دیگر دوباره تلاش کنید.");
      }
    } catch (err) {
      setHydrateErr(errorText(err));
    } finally {
      setHydrating(false);
    }
  }

  return (
    <Modal title="تحویل فوری اشتراک" wide close={close}>
      <div className="grid gap-4">
        <StatusBanner tone="success" className="text-[13px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              اشتراک <strong>«{planTitle}»</strong> برای <strong>{customerLabel}</strong> با موفقیت صادر شد و همین الان آمادهٔ ارسال است.
            </span>
            {extraUsers > 0 && (
              <span className="inline-flex items-center rounded-full border border-accent-border bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-ink tabular-nums">
                +{digits(extraUsers)} کاربر اضافه
              </span>
            )}
          </div>
        </StatusBanner>

        {!hasDeliveryPayload && (
          <StatusBanner
            tone="warning"
            className="text-xs"
            action={
              targetCustomerId ? (
                <MotionButton
                  type="button"
                  className="secondary min-h-8 px-2.5 py-1 text-xs"
                  disabled={hydrating}
                  onClick={() => {
                    void retryHydrate();
                  }}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  {hydrating ? "در حال دریافت…" : "تلاش مجدد برای دریافت لینک و QR"}
                </MotionButton>
              ) : undefined
            }
          >
            اطلاعات اتصال (لینک و QR) بلافاصله از سرور مرکزی دریافت نشد. اشتراک ثبت شده است؛ می‌توانید دریافت مجدد را امتحان کنید یا از پروندهٔ مشتری مشاهده نمایید.
          </StatusBanner>
        )}

        {hydrateErr && (
          <p role="alert" className="error m-0 text-xs">
            {hydrateErr}
          </p>
        )}

        {copyErr && (
          <p role="alert" className="error m-0 text-xs">
            {copyErr}
          </p>
        )}

        <div className="grid gap-4 md:grid-cols-[210px_minmax(0,1fr)]">
          <div className="flex flex-col items-center justify-center gap-3 rounded-control border border-border bg-surface-tertiary p-4">
            {prov.qr_svg_data_uri ? (
              <img
                src={prov.qr_svg_data_uri}
                alt={`کد QR اشتراک ${serviceUsername || customerLabel}`}
                className="size-44 rounded-control border border-border bg-white p-2"
              />
            ) : (
              <div className="grid size-44 place-items-center rounded-control border border-dashed border-border-strong bg-surface text-center text-xs text-muted">
                <span className="grid place-items-center gap-1.5">
                  <QrCode size={26} aria-hidden="true" />
                  QR در دسترس نیست
                </span>
              </div>
            )}
            {prov.qr_svg_data_uri && (
              <a
                href={prov.qr_svg_data_uri}
                download={`${serviceUsername || "subscription"}-qr.svg`}
                className="secondary inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-control border border-border px-3 text-xs font-medium text-foreground no-underline"
              >
                <Download size={14} aria-hidden="true" />
                ذخیرهٔ تصویر QR
              </a>
            )}
          </div>

          <div className="grid content-start gap-3">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
                <span className="block text-[11px] text-muted">مشتری</span>
                <strong className="mt-0.5 block truncate text-foreground">{customerLabel}</strong>
              </div>
              <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
                <span className="block text-[11px] text-muted">نام کاربری سرویس</span>
                <strong className="mt-0.5 block truncate text-foreground" dir="ltr">
                  {serviceUsername || "—"}
                </strong>
              </div>
              <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
                <span className="block text-[11px] text-muted">حجم و دستگاه</span>
                <strong className="mt-0.5 block text-foreground tabular-nums">
                  {trafficText || "مطابق طرح"}
                  {prov.count_of_devices ? ` · ${digits(prov.count_of_devices)} دستگاه` : ""}
                </strong>
              </div>
              <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
                <span className="block text-[11px] text-muted">تاریخ انقضا</span>
                <strong className="mt-0.5 block text-foreground tabular-nums">
                  {expireText || "پس از اولین اتصال"}
                </strong>
              </div>
            </div>

            {subLink && <CopyValueField label="لینک اشتراک (Subscription Link)" value={subLink} />}

            <div className="flex flex-wrap gap-2">
              <MotionButton
                type="button"
                className="primary flex-1 text-xs"
                disabled={!hasDeliveryPayload}
                onClick={() => copyText(readyMessage, "msg")}
              >
                {copiedKey === "msg" ? (
                  <Check size={15} aria-hidden="true" />
                ) : (
                  <Send size={15} aria-hidden="true" />
                )}
                {copiedKey === "msg" ? "پیام آماده کپی شد" : "کپی پیام آماده برای ارسال به مشتری"}
              </MotionButton>
              {subLink && (
                <MotionButton
                  type="button"
                  className="secondary text-xs"
                  onClick={() => copyText(subLink, "link")}
                >
                  {copiedKey === "link" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copiedKey === "link" ? "لینک کپی شد" : "کپی لینک ساب"}
                </MotionButton>
              )}
            </div>

            {hasDeliveryPayload && (
              <div className="grid gap-1.5">
                <button
                  type="button"
                  className="text-button inline-flex items-center gap-1 self-start text-xs text-muted hover:text-foreground"
                  aria-expanded={showReadyText}
                  onClick={() => setShowReadyText((v) => !v)}
                >
                  {showReadyText ? (
                    <ChevronUp size={14} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={14} aria-hidden="true" />
                  )}
                  {showReadyText ? "بستن متن پیام آماده" : "مشاهده و کپی دستی پیام آماده"}
                </button>
                {showReadyText && (
                  <textarea
                    readOnly
                    rows={5}
                    aria-label="متن پیام آماده برای ارسال به مشتری"
                    value={readyMessage}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full resize-none rounded-control border border-border bg-surface-tertiary p-2.5 text-xs leading-5 text-foreground"
                  />
                )}
              </div>
            )}

            {prov.text_to_copy && (
              <div className="grid gap-1.5 rounded-control border border-border bg-surface-tertiary p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">متن تحویلی سرور مرکزی:</span>
                  <button
                    type="button"
                    className="secondary min-h-8 px-2.5 py-1 text-xs"
                    onClick={() => copyText(prov.text_to_copy!, "raw")}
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
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          {onNewOrder ? (
            <MotionButton type="button" className="secondary text-xs" onClick={onNewOrder}>
              <Plus size={15} aria-hidden="true" />
              ثبت مشتری / اشتراک بعدی
            </MotionButton>
          ) : (
            <span />
          )}
          <button type="button" className="primary text-xs" onClick={close}>
            بستن
          </button>
        </footer>
      </div>
    </Modal>
  );
}

function PurchaseModal({
  plans,
  customers,
  walletAvailable,
  admin = false,
  canCreate,
  canRenew,
  lowBalanceThreshold = 200000,
  completed,
  close,
}: {
  plans: ConnectixPlan[];
  customers: Customer[];
  walletAvailable: number | null;
  admin?: boolean;
  canCreate: boolean;
  canRenew: boolean;
  lowBalanceThreshold?: number;
  completed: (msg: string, order?: PurchaseOrderItem, provisioning?: ProvisionPayload) => void;
  close: () => void;
}) {
  const linkedCustomers = customers.filter(
    (c) => c.connectix_client_id && c.status !== "archived",
  );
  const [operation, setOperation] = useState<"create_client" | "add_plan">(
    canCreate ? "create_client" : "add_plan",
  );
  const [pinnedIds, setPinnedIds] = useState<string[]>(loadPinnedPlanIds);
  const [planQuery, setPlanQuery] = useState("");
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
  const pinnedPlans = useMemo(() => {
    const pinnedSet = new Set(pinnedIds);
    return filteredPlans.filter((p) => pinnedSet.has(p.id));
  }, [filteredPlans, pinnedIds]);

  const [planId, setPlanId] = useState(sortedPlans[0]?.id ?? "");
  const [extraUsersCount, setExtraUsersCount] = useState(0);
  const [customerId, setCustomerId] = useState(linkedCustomers[0]?.id ?? "");
  const [customerName, setCustomerName] = useState("");
  const [vpnPassword, setVpnPassword] = useState("");
  const [vpnPasswordRevealed, setVpnPasswordRevealed] = useState(false);
  const [phone, setPhone] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [enableAfterFirstLogin, setEnableAfterFirstLogin] = useState(false);
  const [childProtection, setChildProtection] = useState(false);
  const [customGuardEnabled, setCustomGuardEnabled] = useState(false);
  const [guardIpLock, setGuardIpLock] = useState(true);
  const [guardHwidLock, setGuardHwidLock] = useState(true);
  const [guardAutoSuspend, setGuardAutoSuspend] = useState(true);
  const [guardHappOnly, setGuardHappOnly] = useState(false);
  const [guardIpMode, setGuardIpMode] = useState<"exact" | "subnet24">("exact");
  const [guardMaxDevices, setGuardMaxDevices] = useState(1);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [hadError, setHadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (filteredPlans.length && (!planId || !filteredPlans.some((p) => p.id === planId))) {
      setPlanId(filteredPlans[0].id);
    }
  }, [filteredPlans, planId]);

  useEffect(() => {
    const linked = customers.filter(
      (c) => c.connectix_client_id && c.status !== "archived",
    );
    if (linked.length && (!customerId || !linked.some((c) => c.id === customerId))) {
      setCustomerId(linked[0].id);
    }
  }, [customers, customerId]);

  function togglePinPlan(id: string) {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [id, ...prev];
      savePinnedPlanIds(next);
      return next;
    });
  }

  function rotateIfErrored() {
    if (hadError) {
      setIdempotencyKey(newIdempotencyKey());
      setHadError(false);
    }
  }

  function fillVpnPassword() {
    rotateIfErrored();
    setVpnPassword(generateVpnPassword(6));
    setVpnPasswordRevealed(true);
  }

  const selectedPlan = plans.find((p) => p.id === planId);
  const isSelectedPinned = Boolean(planId && pinnedIds.includes(planId));
  const baseWholesale = selectedPlan?.reseller_price_toman ?? selectedPlan?.sell_price ?? 0;
  const baseRetail = selectedPlan?.retail_price_toman ?? baseWholesale;
  const extraWholesaleUnit = selectedPlan?.extra_user_wholesale_price_toman ?? 0;
  const extraRetailUnit =
    selectedPlan?.extra_user_retail_price_toman && selectedPlan.extra_user_retail_price_toman > 0
      ? selectedPlan.extra_user_retail_price_toman
      : extraWholesaleUnit;
  const extraPricingEnabled = extraWholesaleUnit > 0 || extraRetailUnit > 0;
  const effectiveExtraUsers = extraPricingEnabled ? extraUsersCount : 0;
  const baseDevices = Math.max(1, selectedPlan?.count_of_devices || 1);
  const wholesaleSurcharge = effectiveExtraUsers * extraWholesaleUnit;
  const retailSurcharge = effectiveExtraUsers * extraRetailUnit;
  const price = admin ? baseWholesale : baseWholesale + wholesaleSurcharge;
  const retail = admin
    ? baseRetail + effectiveExtraUsers * extraWholesaleUnit
    : baseRetail + retailSurcharge;
  const expectedProfit = retail - price;
  const remainingAfter = !admin && walletAvailable !== null ? walletAvailable - price : null;
  const insufficientBalance = !admin && walletAvailable !== null && price > walletAvailable;
  const activeAdvancedCount =
    (enableAfterFirstLogin ? 1 : 0) + (childProtection ? 1 : 0);

  useEffect(() => {
    if (!extraPricingEnabled && extraUsersCount !== 0) {
      setExtraUsersCount(0);
    }
  }, [extraPricingEnabled, extraUsersCount]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!planId) {
      setError("یک طرح فعال انتخاب کنید.");
      return;
    }
    if (operation === "create_client" && !customerName.trim()) {
      setError("نام مشتری را وارد کنید.");
      return;
    }
    if (operation === "add_plan" && !customerId) {
      setError("مشتری دارای اشتراک متصل را انتخاب کنید.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const guardPayload = customGuardEnabled
        ? {
            max_sub_devices: Math.max(1, Math.min(20, guardMaxDevices)),
            sub_guard_config: {
              guard_enabled: true,
              guard_hwid_enabled: guardHwidLock,
              guard_ip_lock_enabled: guardIpLock,
              guard_ip_match_mode: guardIpMode,
              guard_auto_suspend_on_violation: guardAutoSuspend,
              guard_happ_only: guardHappOnly,
            },
          }
        : {};
      const payload =
        operation === "create_client"
          ? {
              operation,
              plan_id: planId,
              idempotency_key: idempotencyKey,
              customer_name: customerName.trim(),
              vpn_password: vpnPassword,
              enable_plan_after_first_login: enableAfterFirstLogin,
              is_child_protection_enabled: childProtection,
              ...(phone.trim() ? { phone: phone.trim() } : {}),
              ...(effectiveExtraUsers > 0 ? { extra_users_count: effectiveExtraUsers } : {}),
              ...guardPayload,
            }
          : {
              operation,
              plan_id: planId,
              idempotency_key: idempotencyKey,
              customer_id: customerId,
              ...(effectiveExtraUsers > 0 ? { extra_users_count: effectiveExtraUsers } : {}),
              ...guardPayload,
            };
      const res = await api<ProvisionResponse>(
        admin ? "/admin/orders" : "/orders",
        "POST",
        payload,
      );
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
          order,
          res.data.provisioning,
        );
      }
    } catch (err) {
      setError(errorText(err));
      if (isDefinitiveClientError(err)) {
        setIdempotencyKey(newIdempotencyKey());
        setHadError(false);
      } else {
        setHadError(true);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={
        admin
          ? operation === "create_client"
            ? "فروش مستقیم و ساخت مشتری شخصی"
            : "صدور مستقیم پلن برای مشتری"
          : operation === "create_client"
            ? "ساخت مشتری و تحویل اشتراک"
            : "خرید / صدور اشتراک سرویس"
      }
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        {admin ? (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-control border border-accent-border bg-accent-soft px-3.5 py-2.5 text-xs text-accent-ink">
            <span className="font-semibold">فروش مستقیم مدیر (کسر از اعتبار پنل اصلی)</span>
          </div>
        ) : (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs">
            <span className="text-muted">موجودی کیف پول شما:</span>
            {walletAvailable === null ? (
              <span className="font-medium text-muted">
                موجودی: دسترسی مشاهده غیرفعال است
              </span>
            ) : (
              <strong className="font-bold text-foreground tabular-nums">
                {digits(walletAvailable)} تومان
              </strong>
            )}
          </div>
        )}

        <div className="mb-4">
          <span className="mb-1.5 block text-[12.5px] font-medium text-muted">
            نوع سفارش
          </span>
          <AnimatedTabs
            layoutPrefix="purchase-op-tabs"
            label="نوع عملیات خرید"
            value={operation}
            onChange={(next) => {
              if (next !== operation) rotateIfErrored();
              setOperation(next);
            }}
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
          {plans.length > 4 && (
            <div className="mb-2">
              <div className="input-shell min-h-9">
                <span className="input-adornment" aria-hidden="true">
                  <Search size={14} className="text-muted" />
                </span>
                <input
                  type="search"
                  value={planQuery}
                  onChange={(e) => setPlanQuery(e.target.value)}
                  placeholder="جست‌وجوی طرح…"
                  aria-label="جست‌وجوی طرح اشتراک"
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
            </div>
          )}

          <Field label="طرح اشتراک">
            <div className="flex min-w-0 max-w-full items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <AnimatedSelect
                  name="plan"
                  label="طرح اشتراک"
                  value={planId}
                  onChange={(next) => {
                    if (next !== planId) rotateIfErrored();
                    setPlanId(next);
                  }}
                  options={filteredPlans.map((p) => ({
                    value: p.id,
                    label: `${pinnedIds.includes(p.id) ? "★ " : ""}${p.title} (${digits(p.reseller_price_toman ?? p.sell_price)} تومان)`,
                  }))}
                  className="w-full"
                />
              </div>
              {plans.length > 1 && planId && (
                <button
                  type="button"
                  className={`secondary min-h-11 shrink-0 px-2.5 ${
                    isSelectedPinned ? "border-amber-400/60 bg-amber-500/10 text-amber-600 dark:text-amber-400" : ""
                  }`}
                  aria-label={isSelectedPinned ? "حذف از طرح‌های سنجاق‌شده" : "سنجاق کردن طرح به علاقه‌مندی‌ها"}
                  title={isSelectedPinned ? "حذف سنجاق" : "سنجاق کردن به بالای فهرست"}
                  aria-pressed={isSelectedPinned}
                  onClick={() => togglePinPlan(planId)}
                >
                  <Star size={15} className={isSelectedPinned ? "fill-current" : ""} aria-hidden="true" />
                </button>
              )}
            </div>
            {planQuery.trim() && filteredPlans.length === 0 && (
              <p className="mt-1 mb-0 text-[11.5px] text-muted">
                طرحی با این عبارت پیدا نشد.
              </p>
            )}
            {pinnedPlans.length > 0 && plans.length > 1 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {pinnedPlans.slice(0, 5).map((p) => {
                  const active = p.id === planId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`min-h-7 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                        active
                          ? "border-accent bg-accent-soft text-accent-ink"
                          : "border-border bg-surface text-muted hover:border-border-strong hover:text-foreground"
                      }`}
                      onClick={() => {
                        if (p.id !== planId) rotateIfErrored();
                        setPlanId(p.id);
                      }}
                    >
                      ★ {p.title}
                    </button>
                  );
                })}
              </div>
            )}
          </Field>

          {extraPricingEnabled && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3 py-2.5 text-xs">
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
                    rotateIfErrored();
                    setExtraUsersCount((c) => Math.max(0, c - 1));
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
                    rotateIfErrored();
                    setExtraUsersCount((c) => Math.min(10, c + 1));
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {operation === "create_client" ? (
            <>
              <Field label="نام مشتری در نکسورا (الزامی)" required>
                <input
                  value={customerName}
                  onChange={(e) => {
                    rotateIfErrored();
                    setCustomerName(e.target.value);
                  }}
                  required
                  maxLength={120}
                  placeholder="مثلاً علی احمدی"
                />
              </Field>
              <div className="grid min-w-0 grid-cols-1 gap-3 [&>*]:min-w-0">
                <div className="grid min-w-0 grid-cols-1 gap-1.5">
                  <PasswordInput
                    label="گذرواژهٔ سرویس (۵ تا ۸ نویسه)"
                    value={vpnPassword}
                    onChange={(next) => {
                      rotateIfErrored();
                      setVpnPassword(next);
                    }}
                    required
                    minLength={5}
                    maxLength={8}
                    pattern="[a-zA-Z0-9]{5,8}"
                    autoComplete="new-password"
                    revealed={vpnPasswordRevealed}
                    onRevealedChange={setVpnPasswordRevealed}
                    placeholder="12345"
                    hint="۵ تا ۸ نویسه؛ فقط حروف انگلیسی و اعداد"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className="secondary min-h-8 px-2.5 py-1 text-xs"
                      onClick={fillVpnPassword}
                    >
                      <Sparkles size={13} aria-hidden="true" />
                      تولید گذرواژهٔ تصادفی
                    </button>
                  </div>
                </div>
                <Field label="تلفن (اختیاری)">
                  <input
                    value={phone}
                    onChange={(e) => {
                      rotateIfErrored();
                      setPhone(e.target.value);
                    }}
                    maxLength={32}
                    dir="ltr"
                    placeholder="09123456789"
                  />
                </Field>
                <div className="min-w-0 max-w-full overflow-hidden rounded-control border border-border bg-surface/70">
                  <button
                    type="button"
                    className="flex min-h-10 w-full items-center justify-between gap-2 rounded-control border-0 bg-transparent px-3 py-2 text-xs font-medium text-muted hover:text-foreground"
                    aria-expanded={showAdvanced}
                    onClick={() => setShowAdvanced((v) => !v)}
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <SlidersHorizontal size={13} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">تنظیمات اختیاری اشتراک</span>
                      {activeAdvancedCount > 0 && (
                        <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-accent-ink tabular-nums">
                          {digits(activeAdvancedCount)} فعال
                        </span>
                      )}
                    </span>
                    {showAdvanced ? (
                      <ChevronUp size={14} className="shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown size={14} className="shrink-0" aria-hidden="true" />
                    )}
                  </button>
                  {showAdvanced && (
                    <div className="grid min-w-0 grid-cols-1 gap-2 border-t border-border p-2.5 sm:p-3 [&>*]:min-w-0">
                      <ToggleSwitch
                        label="شروع اعتبار پس از اولین اتصال"
                        description="زمان انقضای اشتراک از لحظهٔ اولین اتصال کاربر محاسبه شود"
                        checked={enableAfterFirstLogin}
                        onChange={(next) => {
                          rotateIfErrored();
                          setEnableAfterFirstLogin(next);
                        }}
                      />
                      <ToggleSwitch
                        label="محافظت کودک (فیلتر محتوای بزرگسال)"
                        description="مسدودسازی محتوای غیراخلاقی روی این اشتراک"
                        checked={childProtection}
                        onChange={(next) => {
                          rotateIfErrored();
                          setChildProtection(next);
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <Field label="مشتری هدف (دارای اشتراک متصل)">
              {linkedCustomers.length ? (
                <AnimatedSelect
                  name="customer"
                  label="مشتری هدف"
                  value={customerId}
                  onChange={(next) => {
                    if (next !== customerId) rotateIfErrored();
                    setCustomerId(next);
                  }}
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

          <div className="mt-3 grid min-w-0 gap-2.5 rounded-control border border-border bg-surface-tertiary p-3">
            <ToggleSwitch
              label="محدودیت IP و دستگاه اختصاصی برای این مشتری"
              description="تنظیم قفل IP (V2Ray/V2Box)، قفل Happ HWID و قطع خودکار هنگام تخلف فقط برای همین اشتراک"
              checked={customGuardEnabled}
              onChange={(next) => {
                rotateIfErrored();
                setCustomGuardEnabled(next);
              }}
            />
            {customGuardEnabled && (
              <div className="grid min-w-0 gap-2.5 border-t border-border pt-2.5">
                <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                  <ToggleSwitch
                    label="قفل IP (V2Ray / V2Box)"
                    checked={guardIpLock}
                    onChange={(next) => {
                      rotateIfErrored();
                      setGuardIpLock(next);
                    }}
                  />
                  <ToggleSwitch
                    label="قفل HWID (اپلیکیشن Happ)"
                    checked={guardHwidLock}
                    onChange={(next) => {
                      rotateIfErrored();
                      setGuardHwidLock(next);
                    }}
                  />
                  <ToggleSwitch
                    label="قطع خودکار هنگام تخلف"
                    checked={guardAutoSuspend}
                    onChange={(next) => {
                      rotateIfErrored();
                      setGuardAutoSuspend(next);
                    }}
                  />
                  <ToggleSwitch
                    label="فقط اپلیکیشن Happ"
                    checked={guardHappOnly}
                    onChange={(next) => {
                      rotateIfErrored();
                      setGuardHappOnly(next);
                    }}
                  />
                </div>
                <div className="grid min-w-0 grid-cols-1 items-start gap-2.5 sm:grid-cols-2">
                  <Field group label="سقف دستگاه / IP مجاز">
                    <div className="flex flex-wrap gap-1.5">
                      {[1, 2, 3, 5].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => {
                            rotateIfErrored();
                            setGuardMaxDevices(num);
                          }}
                          className={`min-h-8 rounded-control border px-2.5 py-1 text-[11px] font-semibold ${
                            guardMaxDevices === num
                              ? "border-accent bg-accent-soft text-accent-ink"
                              : "border-border bg-surface text-muted"
                          }`}
                        >
                          {digits(num)} کاربره
                        </button>
                      ))}
                    </div>
                  </Field>
                  <Field group label="دقت تطابق IP">
                    <div className="grid grid-cols-2 gap-1 rounded-control border border-border bg-surface p-1">
                      {[
                        { id: "exact" as const, label: "IP دقیق" },
                        { id: "subnet24" as const, label: "رنج /24" },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={!guardIpLock}
                          onClick={() => {
                            rotateIfErrored();
                            setGuardIpMode(opt.id);
                          }}
                          className={`min-h-7 rounded px-2 py-0.5 text-[11px] font-semibold ${
                            guardIpMode === opt.id
                              ? "bg-accent text-white"
                              : "bg-transparent text-muted"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </Field>
                </div>
              </div>
            )}
          </div>
        </FormSection>

        {selectedPlan && (
          admin ? (
            <div className="my-3 grid gap-2 rounded-[12px] border border-border-strong bg-surface-secondary/75 px-4 py-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted">هزینهٔ کسر از پنل اصلی:</span>
                <strong className="font-bold text-foreground tabular-nums">
                  {digits(price)} تومان
                </strong>
              </div>
              {effectiveExtraUsers > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11.5px] text-accent-ink tabular-nums">
                  <span>
                    {digits(baseDevices)} کاربر پایه + {digits(effectiveExtraUsers)} کاربر اضافه (جمع{" "}
                    {digits(baseDevices + effectiveExtraUsers)} کاربر)
                  </span>
                  <span>
                    {digits(baseRetail)} + ({digits(effectiveExtraUsers)} × {digits(extraWholesaleUnit)}) ={" "}
                    <strong>{digits(retail)} تومان</strong>
                  </span>
                </div>
              )}
              {(retail !== price || effectiveExtraUsers > 0) && (
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="text-muted">قیمت فروش نهایی:</span>
                  <strong className="font-bold text-foreground tabular-nums">
                    {digits(retail)} تومان
                  </strong>
                </div>
              )}
            </div>
          ) : (
            <div className="my-3 grid gap-2 rounded-[12px] border border-border-strong bg-surface-secondary/75 px-4 py-3 text-xs">
              {effectiveExtraUsers > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-1 rounded-md bg-accent-soft px-2.5 py-1.5 text-[11.5px] text-accent-ink tabular-nums">
                  <span className="font-medium">
                    {digits(baseDevices)} کاربر پایه + {digits(effectiveExtraUsers)} کاربر اضافه (جمع{" "}
                    {digits(baseDevices + effectiveExtraUsers)} کاربر)
                  </span>
                  <span>
                    {digits(baseRetail)} + ({digits(effectiveExtraUsers)} × {digits(extraRetailUnit)}) ={" "}
                    <strong>{digits(retail)} تومان</strong>
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-muted">کسر از کیف پول (نرخ همکاری):</span>
                <strong className="font-bold text-foreground tabular-nums">
                  {digits(price)} تومان
                </strong>
              </div>
              {effectiveExtraUsers > 0 && extraWholesaleUnit > 0 && (
                <div className="flex items-center justify-between text-[11px] text-muted tabular-nums">
                  <span>جزئیات کسر کیف پول:</span>
                  <span>
                    {digits(baseWholesale)} + ({digits(effectiveExtraUsers)} × {digits(extraWholesaleUnit)})
                  </span>
                </div>
              )}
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
              {remainingAfter !== null && (
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-muted">موجودی پس از خرید:</span>
                  <span className="text-muted tabular-nums">
                    {remainingAfter >= 0 ? `${digits(remainingAfter)} تومان` : "کسری موجودی"}
                  </span>
                </div>
              )}
              {insufficientBalance && (
                <StatusBanner tone="error" className="mt-1 py-2 text-xs">
                  موجودی کیف پول برای این طرح کافی نیست.
                </StatusBanner>
              )}
              {remainingAfter !== null && !insufficientBalance && remainingAfter < lowBalanceThreshold && (
                <span className="mt-1 block text-warning">
                  پس از این خرید موجودی شما به کمتر از حد آستانه ({digits(lowBalanceThreshold)} تومان) می‌رسد.
                </span>
              )}
            </div>
          )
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
              !filteredPlans.length ||
              insufficientBalance ||
              (operation === "add_plan" && !linkedCustomers.length)
            }
          >
            {busy
              ? "در حال ثبت…"
              : admin
                ? "تأیید و صدور اشتراک مستقیم"
                : "تأیید و پرداخت از کیف پول"}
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
  onCustomerIntentHandled,
}: {
  me: Me;
  createCustomerIntent?: number;
  onCustomerIntentHandled?: () => void;
}) {
  const admin = me.role === "admin";
  const permissions = me.reseller?.permissions ?? [];
  const canReadOrders = admin || permissions.includes("orders.read");
  const canReadCustomers = !admin && permissions.includes("customers.read");
  const canReadPlans = !admin && permissions.includes("plans.read");
  const canReadWallet = !admin && permissions.includes("wallet.read");
  const canCreate =
    admin ||
    Boolean(
      permissions.includes("subscriptions.create") &&
        permissions.includes("customers.create"),
    );
  const canRenew = admin || Boolean(permissions.includes("subscriptions.renew"));
  const [orders, setOrders] = useState<PurchaseOrderItem[]>([]);
  const [plans, setPlans] = useState<ConnectixPlan[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [walletAvailable, setWalletAvailable] = useState<number | null>(null);
  const [lowBalanceThreshold, setLowBalanceThreshold] = useState(200000);
  const [lowBalance, setLowBalance] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "succeeded" | "unknown" | "failed">("all");
  const [connectixReady, setConnectixReady] = useState(false);
  const [connectixReason, setConnectixReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [credentialsText, setCredentialsText] = useState("");
  const [delivered, setDelivered] = useState<{
    order: PurchaseOrderItem;
    provisioning: ProvisionPayload;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [buying, setBuying] = useState(false);
  const [resolving, setResolving] = useState<PurchaseOrderItem | null>(null);
  const [revision, setRevision] = useState(0);
  const copyCredsTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyCredsTimerRef.current) window.clearTimeout(copyCredsTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const ordersPath = admin ? "/admin/orders" : "/orders";
    const ordersPromise = canReadOrders
      ? api<{ data: PurchaseOrderItem[] }>(ordersPath, "GET", undefined, controller.signal)
      : null;

    if (admin) {
      const plansPromise = api<{
        data: { plans?: PlanPolicyRow[] };
        meta?: { available?: boolean };
      }>("/admin/plans", "GET", undefined, controller.signal);
      const custPromise = api<{ data: Customer[] }>(
        "/admin/customers?per_page=100",
        "GET",
        undefined,
        controller.signal,
      );
      Promise.allSettled([ordersPromise, plansPromise, custPromise])
        .then(([ordResult, plansResult, custResult]) => {
          if (controller.signal.aborted) return;
          if (ordResult.status === "fulfilled" && ordResult.value) {
            setOrders(ordResult.value.data);
          } else if (ordResult.status === "rejected" && ordResult.reason?.name !== "AbortError") {
            setError(errorText(ordResult.reason));
          }
          if (plansResult.status === "fulfilled") {
            const rawPlans = plansResult.value.data?.plans ?? [];
            const enabled: ConnectixPlan[] = rawPlans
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
            setConnectixReady(Boolean(plansResult.value.meta?.available));
            setConnectixReason("");
            setPlans(enabled);
          } else {
            setConnectixReady(false);
            setPlans([]);
          }
          if (custResult.status === "fulfilled") {
            setCustomers(custResult.value.data);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else if (canReadCustomers) {
      const dashPromise = api<{ data: DashboardData }>(
        "/dashboard?days=30",
        "GET",
        undefined,
        controller.signal,
      );
      const custPromise = api<{ data: Customer[] }>(
        "/customers?per_page=100",
        "GET",
        undefined,
        controller.signal,
      );
      Promise.allSettled([ordersPromise, dashPromise, custPromise])
        .then(([ordResult, dashResult, custResult]) => {
          if (controller.signal.aborted) return;
          if (ordResult.status === "fulfilled" && ordResult.value) {
            setOrders(ordResult.value.data);
          } else if (ordResult.status === "rejected" && ordResult.reason?.name !== "AbortError") {
            setError(errorText(ordResult.reason));
          }
          if (dashResult.status === "fulfilled") {
            setConnectixReady(dashResult.value.data.connectix.available);
            setConnectixReason(dashResult.value.data.connectix.reason ?? "");
            setPlans(dashResult.value.data.connectix.enabled_plans ?? []);
            setWalletAvailable(dashResult.value.data.wallet?.available ?? null);
            setLowBalance(Boolean(dashResult.value.data.alerts?.low_balance));
            setLowBalanceThreshold(
              dashResult.value.data.alerts?.low_balance_threshold_toman ?? 200000,
            );
          } else if (dashResult.status === "rejected" && dashResult.reason?.name !== "AbortError") {
            if (dashResult.reason instanceof ApiError && dashResult.reason.status === 403) {
              setConnectixReason("permission_denied");
            } else if (!canReadOrders) {
              setError(errorText(dashResult.reason));
            }
          }
          if (custResult.status === "fulfilled") {
            setCustomers(custResult.value.data);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else {
      const plansPromise = canReadPlans
        ? api<{ data: PlanPolicyRow[]; meta?: { available?: boolean } }>(
            "/plans",
            "GET",
            undefined,
            controller.signal,
          )
        : null;
      const walletPromise = canReadWallet
        ? api<{ data: { summary?: WalletSummary } }>(
            "/wallet",
            "GET",
            undefined,
            controller.signal,
          )
        : null;
      Promise.allSettled([ordersPromise, plansPromise, walletPromise])
        .then(([ordResult, plansResult, walletResult]) => {
          if (controller.signal.aborted) return;
          if (ordResult.status === "fulfilled" && ordResult.value) {
            setOrders(ordResult.value.data);
          } else if (ordResult.status === "rejected" && ordResult.reason?.name !== "AbortError") {
            setError(errorText(ordResult.reason));
          }

          if (!canReadPlans) {
            setConnectixReady(false);
            setConnectixReason("permission_denied");
            setPlans([]);
          } else if (plansResult.status === "fulfilled" && plansResult.value) {
            const enabled: ConnectixPlan[] = plansResult.value.data
              .filter((p) => p.enabled)
              .map((p) => ({
                ...p,
                sell_price: p.reseller_price_toman,
              }));
            setConnectixReady(Boolean(plansResult.value.meta?.available));
            setConnectixReason("");
            setPlans(enabled);
          } else if (plansResult.status === "rejected" && plansResult.reason?.name !== "AbortError") {
            setConnectixReady(false);
            setPlans([]);
            if (plansResult.reason instanceof ApiError && plansResult.reason.status === 403) {
              setConnectixReason("permission_denied");
            }
          }

          if (!canReadWallet) {
            setWalletAvailable(null);
            setLowBalance(false);
          } else if (walletResult.status === "fulfilled" && walletResult.value) {
            const summary = walletResult.value.data.summary;
            setWalletAvailable(summary?.available ?? null);
            setLowBalance(Boolean(summary?.low_balance));
            setLowBalanceThreshold(summary?.low_balance_threshold_toman ?? 200000);
          } else {
            setWalletAvailable(null);
            setLowBalance(false);
          }
          setCustomers([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    return () => controller.abort();
  }, [admin, canReadOrders, canReadCustomers, canReadPlans, canReadWallet, revision]);

  useEffect(() => {
    if (!createCustomerIntent || loading) return;
    onCustomerIntentHandled?.();
    if (!canCreate || !connectixReady || !plans.length) {
      setError(
        connectixReason === "permission_denied"
          ? "دسترسی مشاهدهٔ طرح‌ها یا صدور اشتراک برای حساب شما فعال نیست."
          : admin
            ? "صدور اشتراک مستقیم فعلاً در دسترس نیست؛ اتصال سرور مرکزی و فعال بودن طرح‌ها را بررسی کنید."
            : "صدور اشتراک فعلاً در دسترس نیست؛ تنظیم سرویس یا دسترسی حساب را با مدیر بررسی کنید.",
      );
      return;
    }
    setError("");
    setCredentialsText("");
    setBuying(true);
  }, [
    admin,
    canCreate,
    connectixReady,
    connectixReason,
    createCustomerIntent,
    loading,
    onCustomerIntentHandled,
    plans.length,
  ]);

  async function copyCreds() {
    const ok = await copyToClipboard(credentialsText);
    if (copyCredsTimerRef.current) window.clearTimeout(copyCredsTimerRef.current);
    if (ok) {
      setCopiedCreds(true);
      copyCredsTimerRef.current = window.setTimeout(() => setCopiedCreds(false), 2000);
    } else {
      setError("کپی خودکار انجام نشد؛ متن را دستی انتخاب کنید.");
    }
  }

  const filteredOrders = orders.filter(
    (o) => statusFilter === "all" || o.status === statusFilter,
  );

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="سفارش‌ها و خرید">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            سفارش‌ها و صدور اشتراک
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {admin
              ? "فروش مستقیم اشتراک، نظارت بر خریدهای نمایندگان و تعیین تکلیف سفارش‌های نامشخص"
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
          {(admin || canCreate || canRenew) && (
            <MotionButton
              className="primary"
              disabled={!connectixReady || !plans.length}
              onClick={() => {
                setCredentialsText("");
                setBuying(true);
              }}
            >
              <Plus size={18} aria-hidden="true" />
              {admin ? "خرید / صدور اشتراک مستقیم" : "خرید / صدور اشتراک"}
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
            {credentialsText && !delivered && (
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

      {!admin && lowBalance && walletAvailable !== null && (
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
        ) : !canReadOrders ? (
          <EmptyState
            icon={<ShoppingBag size={24} aria-hidden="true" />}
            title="دسترسی مشاهدهٔ سفارش‌ها فعال نیست"
            description="برای مشاهدهٔ تاریخچهٔ سفارش‌ها، مجوز مربوطه باید از مدیر سامانه فعال شود."
          />
        ) : filteredOrders.length ? (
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
                {filteredOrders.map((order) => {
                  const wholesale = order.wholesale_price_toman ?? order.amount_toman;
                  const retail = order.retail_price_toman ?? order.amount_toman;
                  const profit = order.profit_toman ?? 0;
                  return (
                    <tr key={order.id}>
                      {admin && (
                        <td className="font-medium text-foreground">
                          <span className="mobile-label" aria-hidden="true">نماینده</span>
                          <span className="min-w-0 truncate">{order.reseller_name ?? "—"}</span>
                        </td>
                      )}
                      <td>
                        <span className="mobile-label" aria-hidden="true">مشتری</span>
                        <span className="min-w-0 truncate">{order.customer_name ?? "—"}</span>
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">طرح</span>
                        <div className="min-w-0 flex flex-col items-end gap-0.5 text-end md:items-start md:text-start">
                          <span className="inline-flex max-w-full flex-wrap items-center justify-end gap-1.5 md:justify-start">
                            <span className="truncate font-medium text-foreground">
                              {order.plan_title}
                            </span>
                            {(order.extra_users_count ?? 0) > 0 && (
                              <span className="inline-flex items-center rounded-full border border-accent-border bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-accent-ink tabular-nums">
                                +{digits(order.extra_users_count)} کاربر اضافه
                              </span>
                            )}
                          </span>
                          <span className="text-xs text-muted">
                            {order.operation === "create_client" ? "ساخت کاربر جدید" : "افزودن پلن"}
                          </span>
                        </div>
                      </td>
                      <td className="tabular-nums">
                        <span className="mobile-label" aria-hidden="true">مبلغ</span>
                        <div className="min-w-0 flex flex-col items-end gap-0.5 text-end md:items-start md:text-start">
                          <strong className="font-semibold text-foreground">
                            {digits(wholesale)} تومان
                          </strong>
                          {order.status !== "failed" ? (
                            <span className="text-[11px] text-muted">
                              فروش {digits(retail)} · سود{" "}
                              <span
                                className={
                                  profit >= 0
                                    ? "font-medium text-success"
                                    : "font-medium text-danger"
                                }
                              >
                                {digits(profit)}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[11px] text-muted">سفارش ناموفق</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">وضعیت</span>
                        <div className="min-w-0 flex flex-col items-end gap-0.5 text-end md:items-start md:text-start">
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
                            <span
                              className="mt-0.5 max-w-[220px] truncate text-[11px] text-muted sm:max-w-[240px]"
                              title={order.error_message}
                            >
                              {order.error_message}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-xs text-muted tabular-nums">
                        <span className="mobile-label" aria-hidden="true">زمان</span>
                        <span>{dateFmt.format(new Date(order.created_at))}</span>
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
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : orders.length > 0 ? (
          <EmptyState
            icon={<ShoppingBag size={24} aria-hidden="true" />}
            title="سفارشی با این وضعیت پیدا نشد"
            description="هیچ سفارشی با فیلتر انتخاب‌شده وجود ندارد."
            action={
              <button
                type="button"
                className="secondary text-xs"
                onClick={() => setStatusFilter("all")}
              >
                نمایش همه
              </button>
            }
          />
        ) : (
          <EmptyState
            icon={<ShoppingBag size={24} aria-hidden="true" />}
            title="هنوز سفارشی ثبت نشده است"
            description={
              admin
                ? "سفارش‌های ثبت‌شده توسط نمایندگان اینجا فهرست می‌شوند."
                : !(canCreate || canRenew)
                  ? "سفارش‌های ثبت‌شده در حساب شما اینجا فهرست می‌شوند."
                  : connectixReason === "permission_denied"
                    ? "دسترسی مشاهدهٔ طرح‌ها یا ثبت سفارش برای حساب شما فعال نیست؛ از مدیر سامانه درخواست دسترسی کنید."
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
            admin={admin}
            canCreate={canCreate}
            canRenew={canRenew}
            lowBalanceThreshold={lowBalanceThreshold}
            completed={(msg, order, prov) => {
              setBuying(false);
              setMessage(msg);
              if (prov?.text_to_copy) setCredentialsText(prov.text_to_copy);
              if (order && prov) {
                setDelivered({ order, provisioning: prov });
              }
              setRevision((v) => v + 1);
            }}
            close={() => setBuying(false)}
          />
        )}
        {delivered && (
          <InstantDeliveryModal
            order={delivered.order}
            provisioning={delivered.provisioning}
            admin={admin}
            onNewOrder={() => {
              setDelivered(null);
              setCredentialsText("");
              setBuying(true);
            }}
            close={() => setDelivered(null)}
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
