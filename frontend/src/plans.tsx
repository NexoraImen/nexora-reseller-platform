import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import {
  Check,
  History,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Tags,
  Users,
} from "lucide-react";
import {
  api,
  digits,
  normalizeDigits,
  type Me,
  type PlanPolicyRow,
  type PlanPriceHistoryItem,
  type Reseller,
} from "./api";
import { AnimatedSelect } from "./animated-select";
import { AnimatedTabs, MotionButton } from "./motion-ui";
import { errorText, Field, Modal } from "./shared-ui";
import {
  EmptyState,
  FormSection,
  MoneyInput,
  SkeletonRows,
  StatusBanner,
  ToggleSwitch,
} from "./ui-primitives";

type AdminPlansOverviewPayload = {
  plans: PlanPolicyRow[];
  categories: string[];
  upstream_options: {
    groups?: { id: string; name: string; fa_name?: string | null }[];
    credit_times?: {
      id: number;
      title?: string;
      period?: number;
      period_unit?: string;
      has_unlimited_traffic?: boolean;
    }[];
  } | null;
};

const dateFmt = new Intl.DateTimeFormat("fa-IR", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});

function AdminPlanRuleModal({
  plan,
  resellers,
  saved,
  close,
}: {
  plan: PlanPolicyRow;
  resellers: Reseller[];
  saved: (overview: AdminPlansOverviewPayload, msg: string) => void;
  close: () => void;
}) {
  const [categoryName, setCategoryName] = useState(plan.category_name || "عمومی");
  const [customTitle, setCustomTitle] = useState(plan.custom_title || "");
  const [enabled, setEnabled] = useState(plan.global_enabled);
  const [restricted, setRestricted] = useState(plan.restricted_to_assigned);
  const [allowBelow, setAllowBelow] = useState(plan.allow_below_wholesale);
  const [defaultWholesale, setDefaultWholesale] = useState(
    plan.default_wholesale_price_toman !== null && plan.default_wholesale_price_toman !== undefined
      ? String(plan.default_wholesale_price_toman)
      : "",
  );
  const [assignedIds, setAssignedIds] = useState<string[]>(plan.assigned_reseller_ids ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggleReseller(id: string) {
    setAssignedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const parsedDefault = defaultWholesale.trim()
        ? Number(normalizeDigits(defaultWholesale).replace(/\D/g, ""))
        : null;
      const res = await api<{ data: AdminPlansOverviewPayload }>(
        `/admin/plans/${plan.id}/rule`,
        "PUT",
        {
          category_name: categoryName.trim(),
          custom_title: customTitle.trim(),
          enabled,
          restricted_to_assigned: restricted,
          allow_below_wholesale: allowBelow,
          default_wholesale_price_toman: parsedDefault,
          ...(restricted ? { assigned_reseller_ids: assignedIds } : {}),
        },
      );
      saved(res.data, `تنظیمات طرح «${customTitle || plan.upstream_title}» ذخیره شد.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`تنظیمات و دسترسی طرح · ${plan.title}`}
      wide
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="دسته‌بندی / گروه طرح">
            <input
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              maxLength={80}
              placeholder="مثلاً اقتصادی، حرفه‌ای، نامحدود"
            />
          </Field>
          <Field label="عنوان نمایشی فارسی (اختیاری)">
            <input
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              maxLength={160}
              placeholder={plan.upstream_title}
            />
          </Field>
        </div>

        <MoneyInput
          label="نرخ همکاری پیش‌فرض پایه (تومان — اختیاری)"
          value={defaultWholesale}
          onValueChange={setDefaultWholesale}
          placeholder={String(plan.upstream_price_toman)}
          suffix="تومان"
        />

        <FormSection
          title="تنظیمات دسترسی و قیمت‌گذاری طرح"
          description="کنترل انتشار عمومی، اختصاصی‌سازی برای نمایندگان و کف نرخ فروش"
        >
          <div className="grid gap-2">
            <ToggleSwitch
              label="طرح در کل سامانه فعال باشد"
              description="در صورت غیرفعال بودن، این طرح برای هیچ نماینده‌ای نمایش داده نمی‌شود."
              checked={enabled}
              onChange={setEnabled}
            />
            <ToggleSwitch
              label="اختصاصی: فقط برای نمایندگان انتخاب‌شدهٔ زیر قابل مشاهده و خرید باشد"
              description="محدودکردن نمایش طرح به فهرست نمایندگان مجاز."
              checked={restricted}
              onChange={setRestricted}
            />
            <ToggleSwitch
              label="اجازهٔ تعیین قیمت فروش کمتر از نرخ همکاری (فروش با تخفیف ویژه)"
              description="نماینده می‌تواند با ضرر حسابداری روی این طرح قیمت‌گذاری کند."
              checked={allowBelow}
              onChange={setAllowBelow}
            />
          </div>
        </FormSection>

        {restricted && (
          <fieldset className="rounded-control border border-border-strong bg-surface-secondary/55 p-3.5">
            <legend className="px-1.5 text-xs font-semibold text-muted">
              نمایندگان دارای دسترسی ({digits(assignedIds.length)} از {digits(resellers.length)})
            </legend>
            {resellers.length ? (
              <div className="grid max-h-[180px] gap-2 overflow-auto sm:grid-cols-2">
                {resellers.map((r) => {
                  const checked = assignedIds.includes(r.id);
                  return (
                    <label
                      key={r.id}
                      className="check-tile min-h-10 text-xs"
                      data-checked={checked ? "true" : "false"}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleReseller(r.id)}
                        />
                        <span className="truncate font-medium text-foreground">{r.name}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="m-0 text-xs text-muted">نماینده‌ای ثبت نشده است.</p>
            )}
          </fieldset>
        )}

        {error && (
          <StatusBanner tone="error" className="mb-1 text-[13px]">
            {error}
          </StatusBanner>
        )}

        <footer className="mt-2 flex flex-wrap gap-2 border-t border-border pt-4">
          <button className="primary" type="submit" disabled={busy}>
            <Save size={15} aria-hidden="true" />
            {busy ? "در حال ذخیره…" : "ذخیرهٔ تنظیمات طرح"}
          </button>
          <button className="secondary" type="button" disabled={busy} onClick={close}>
            انصراف
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function CreatePlanModal({
  options,
  resellers,
  created,
  close,
}: {
  options: AdminPlansOverviewPayload["upstream_options"];
  resellers: Reseller[];
  created: (overview: AdminPlansOverviewPayload, msg: string) => void;
  close: () => void;
}) {
  const groups = options?.groups ?? [];
  const creditTimes = options?.credit_times ?? [];
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const [creditTimeId, setCreditTimeId] = useState(String(creditTimes[0]?.id ?? ""));
  const [devices, setDevices] = useState("1");
  const [traffic, setTraffic] = useState("30");
  const [isUnlimited, setIsUnlimited] = useState(false);
  const [sellPrice, setSellPrice] = useState("120000");
  const [netProfit, setNetProfit] = useState("20000");
  const [persianTitle, setPersianTitle] = useState("");
  const [categoryName, setCategoryName] = useState("عمومی");
  const [restricted, setRestricted] = useState(false);
  const [assignedIds, setAssignedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!groupId || !creditTimeId) {
      setError("گروه و بازهٔ زمانی معتبر از سرور مرکزی در دسترس نیست.");
      return;
    }
    const devicesNum = Number(normalizeDigits(devices).replace(/[,٬_\s]/g, ""));
    if (!Number.isSafeInteger(devicesNum) || devicesNum < 1 || devicesNum > 4) {
      setError("تعداد کاربر هم‌زمان باید عدد صحیح بین ۱ تا ۴ باشد.");
      return;
    }
    const trafficNum = isUnlimited
      ? null
      : Number(normalizeDigits(traffic).replace(/[,٬_\s]/g, ""));
    if (!isUnlimited && (!Number.isSafeInteger(trafficNum) || (trafficNum ?? -1) < 0)) {
      setError("حجم طرح باید عدد صحیح نامنفی (به گیگابایت) باشد.");
      return;
    }
    const sellPriceNum = Number(normalizeDigits(sellPrice).replace(/[,٬_\s]/g, ""));
    if (!Number.isSafeInteger(sellPriceNum) || sellPriceNum < 1) {
      setError("قیمت فروش پایه باید عدد صحیح بزرگ‌تر از صفر باشد.");
      return;
    }
    const netProfitNum = Number(normalizeDigits(netProfit).replace(/[,٬_\s]/g, ""));
    if (!Number.isSafeInteger(netProfitNum) || netProfitNum < 1) {
      setError("سود خالص پایه باید عدد صحیح بزرگ‌تر از صفر باشد.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await api<{ data: { overview: AdminPlansOverviewPayload } }>(
        "/admin/plans",
        "POST",
        {
          group_id: groupId,
          count_of_devices: devicesNum,
          credit_time_id: Number(creditTimeId),
          is_unlimited: isUnlimited,
          traffic_amount: trafficNum,
          net_profit: netProfitNum,
          sell_price: sellPriceNum,
          seller_persian_title: persianTitle.trim(),
          category_name: categoryName.trim(),
          restricted_to_assigned: restricted,
          ...(restricted ? { assigned_reseller_ids: assignedIds } : {}),
        },
      );
      created(res.data.overview, "طرح جدید در سامانه ثبت و همگام‌سازی شد.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="ساخت طرح جدید"
      wide
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit} className="grid gap-3">
        {!groups.length || !creditTimes.length ? (
          <p className="m-0 rounded-control border border-dashed border-border-strong bg-surface-tertiary p-4 text-xs text-muted">
            گزینه‌های ساخت طرح از سرور مرکزی دریافت نشد. پس از اتصال فعال سرور مرکزی، این بخش فعال می‌شود.
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="گروه سرور مرکزی">
                <AnimatedSelect
                  name="group_id"
                  label="گروه"
                  value={groupId}
                  onChange={setGroupId}
                  options={groups.map((g) => ({ value: g.id, label: g.fa_name || g.name }))}
                  className="w-full"
                />
              </Field>
              <Field label="مدت اعتبار">
                <AnimatedSelect
                  name="credit_time"
                  label="مدت"
                  value={creditTimeId}
                  onChange={setCreditTimeId}
                  options={creditTimes.map((ct) => ({
                    value: String(ct.id),
                    label: ct.title || `${digits(ct.period ?? 1)} ${ct.period_unit ?? ""}`,
                  }))}
                  className="w-full"
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="تعداد کاربر هم‌زمان (۱ تا ۴)">
                <input dir="ltr" inputMode="numeric" value={devices} onChange={(e) => setDevices(e.target.value)} />
              </Field>
              <Field label="حجم (گیگابایت)">
                <input
                  dir="ltr"
                  inputMode="numeric"
                  disabled={isUnlimited}
                  value={isUnlimited ? "نامحدود" : traffic}
                  onChange={(e) => setTraffic(e.target.value)}
                />
              </Field>
              <div className="flex items-end pb-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={isUnlimited}
                    onChange={(e) => setIsUnlimited(e.target.checked)}
                  />
                  حجم نامحدود
                </label>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="عنوان فارسی طرح">
                <input value={persianTitle} onChange={(e) => setPersianTitle(e.target.value)} maxLength={50} />
              </Field>
              <Field label="دسته‌بندی در نکسورا">
                <input value={categoryName} onChange={(e) => setCategoryName(e.target.value)} maxLength={80} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="قیمت فروش پایه (تومان)">
                <MoneyInput value={sellPrice} onValueChange={setSellPrice} />
              </Field>
              <Field label="سود خالص پایه (تومان)">
                <MoneyInput value={netProfit} onValueChange={setNetProfit} />
              </Field>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={restricted}
                onChange={(e) => setRestricted(e.target.checked)}
              />
              فقط در اختیار نمایندگان منتخب قرار گیرد
            </label>
            {restricted && (
              <div className="grid max-h-[120px] gap-2 overflow-auto sm:grid-cols-2">
                {resellers.map((r) => (
                  <label key={r.id} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={assignedIds.includes(r.id)}
                      onChange={() =>
                        setAssignedIds((prev) =>
                          prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id],
                        )
                      }
                    />
                    {r.name}
                  </label>
                ))}
              </div>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="error mb-1 text-[13px]">
            {error}
          </p>
        )}

        <footer className="mt-2 flex flex-wrap gap-2 border-t border-border pt-4">
          {groups.length > 0 && creditTimes.length > 0 && (
            <button className="primary" type="submit" disabled={busy}>
              <Plus size={15} aria-hidden="true" />
              {busy ? "در حال ساخت…" : "ایجاد طرح"}
            </button>
          )}
          <button className="secondary" type="button" disabled={busy} onClick={close}>
            بستن
          </button>
        </footer>
      </form>
    </Modal>
  );
}

export default function PlansPage({ me }: { me: Me }) {
  const admin = me.role === "admin";
  const [adminTab, setAdminTab] = useState<"reseller" | "catalog" | "history">("reseller");
  const [resellerTab, setResellerTab] = useState<"catalog" | "history">("catalog");
  const [resellers, setResellers] = useState<Reseller[]>([]);
  const [selectedReseller, setSelectedReseller] = useState("");
  const [plans, setPlans] = useState<PlanPolicyRow[]>([]);
  const [adminOverview, setAdminOverview] = useState<AdminPlansOverviewPayload | null>(null);
  const [history, setHistory] = useState<PlanPriceHistoryItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [editingRule, setEditingRule] = useState<PlanPolicyRow | null>(null);
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [policiesLoading, setPoliciesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [historyRevision, setHistoryRevision] = useState(0);

  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    api<{ data: Reseller[] }>("/admin/resellers?per_page=100", "GET", undefined, controller.signal)
      .then((res) => {
        setResellers(res.data);
        setSelectedReseller((prev) =>
          prev && res.data.some((r) => r.id === prev) ? prev : (res.data[0]?.id ?? ""),
        );
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      });
    return () => controller.abort();
  }, [admin, revision]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    if (admin) {
      Promise.all([
        api<{ data: AdminPlansOverviewPayload; meta: { available: boolean } }>(
          "/admin/plans",
          "GET",
          undefined,
          controller.signal,
        ),
        api<{ data: PlanPriceHistoryItem[] }>("/admin/plan-history", "GET", undefined, controller.signal),
      ])
        .then(([ovRes, histRes]) => {
          setAdminOverview(ovRes.data);
          setHistory(histRes.data);
          setAvailable(ovRes.meta.available);
        })
        .catch((err) => {
          if (err.name !== "AbortError") setError(errorText(err));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else {
      Promise.all([
        api<{ data: PlanPolicyRow[]; meta: { available: boolean } }>(
          "/plans",
          "GET",
          undefined,
          controller.signal,
        ),
        api<{ data: PlanPriceHistoryItem[] }>("/plans/history", "GET", undefined, controller.signal),
      ])
        .then(([planRes, histRes]) => {
          setPlans(planRes.data);
          setHistory(histRes.data);
          setAvailable(planRes.meta.available);
        })
        .catch((err) => {
          if (err.name !== "AbortError") setError(errorText(err));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    return () => controller.abort();
  }, [admin, revision]);

  useEffect(() => {
    if (!admin) return;
    if (!selectedReseller) {
      setPlans([]);
      setPoliciesLoading(false);
      return;
    }
    const controller = new AbortController();
    setPoliciesLoading(true);
    api<{ data: PlanPolicyRow[]; meta: { available: boolean } }>(
      `/admin/resellers/${selectedReseller}/plan-policies`,
      "GET",
      undefined,
      controller.signal,
    )
      .then((polRes) => {
        setPlans(polRes.data);
        if (polRes.meta.available) setAvailable(true);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setPoliciesLoading(false);
      });
    return () => controller.abort();
  }, [admin, selectedReseller, revision]);

  useEffect(() => {
    if (!admin || historyRevision === 0) return;
    const controller = new AbortController();
    api<{ data: PlanPriceHistoryItem[] }>("/admin/plan-history", "GET", undefined, controller.signal)
      .then((histRes) => setHistory(histRes.data))
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      });
    return () => controller.abort();
  }, [admin, historyRevision]);

  const categories = useMemo(() => {
    const src = admin && adminTab === "catalog" ? (adminOverview?.plans ?? []) : plans;
    return ["all", ...Array.from(new Set(src.map((p) => p.category_name || "عمومی")))];
  }, [admin, adminTab, adminOverview, plans]);

  const filteredPlans = useMemo(
    () =>
      plans.filter(
        (p) => categoryFilter === "all" || (p.category_name || "عمومی") === categoryFilter,
      ),
    [plans, categoryFilter],
  );

  const filteredCatalog = useMemo(
    () =>
      (adminOverview?.plans ?? []).filter(
        (p) => categoryFilter === "all" || (p.category_name || "عمومی") === categoryFilter,
      ),
    [adminOverview, categoryFilter],
  );

  async function saveAdminPolicies(event: FormEvent) {
    event.preventDefault();
    if (!admin || !selectedReseller) return;
    const invalid = plans.find(
      (p) => p.enabled && p.retail_price_toman < p.reseller_price_toman && !p.allow_below_wholesale,
    );
    if (invalid) {
      setError(
        `قیمت فروش طرح «${invalid.title}» نمی‌تواند کمتر از نرخ همکاری (${digits(invalid.reseller_price_toman)} تومان) باشد؛ ابتدا قیمت را اصلاح کنید یا مجوز فروش زیر نرخ همکاری را فعال نمایید.`,
      );
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const payload = {
        plans: plans.map((p) => ({
          plan_id: p.id,
          enabled: p.enabled,
          reseller_price_toman: p.reseller_price_toman,
          retail_price_toman: p.retail_price_toman,
          allow_below_wholesale: p.allow_below_wholesale,
          custom_title: p.custom_title,
        })),
      };
      const res = await api<{ data: PlanPolicyRow[] }>(
        `/admin/resellers/${selectedReseller}/plan-policies`,
        "PUT",
        payload,
      );
      setPlans(res.data);
      setMessage("سیاست طرح‌ها و قیمت‌گذاری نماینده ذخیره شد.");
      setHistoryRevision((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function saveResellerRetail(event: FormEvent) {
    event.preventDefault();
    if (admin) return;
    const invalid = plans.find((p) => p.retail_price_toman < p.reseller_price_toman && !p.allow_below_wholesale);
    if (invalid) {
      setError(
        `قیمت فروش طرح «${invalid.title}» نمی‌تواند کمتر از نرخ همکاری (${digits(invalid.reseller_price_toman)} تومان) باشد.`,
      );
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const res = await api<{ data: PlanPolicyRow[] }>("/plans/retail-pricing", "PUT", {
        plans: plans.map((p) => ({
          plan_id: p.id,
          retail_price_toman: p.retail_price_toman,
        })),
      });
      setPlans(res.data);
      setMessage("قیمت‌های فروش و حاشیهٔ سود شما با موفقیت ذخیره شد.");
      setRevision((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  function updateRow(id: string, patch: Partial<PlanPolicyRow>) {
    setPlans((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        next.profit_toman = next.retail_price_toman - next.reseller_price_toman;
        next.profit_percent =
          next.reseller_price_toman > 0
            ? Math.round((next.profit_toman / next.reseller_price_toman) * 1000) / 10
            : 0;
        return next;
      }),
    );
  }

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="طرح‌ها و قیمت‌گذاری">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            طرح‌ها و سیاست قیمت‌گذاری
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {admin
              ? "مدیریت گروه‌ها، اختصاص طرح به نمایندگان منتخب، نرخ همکاری و پایش سود"
              : "تعیین قیمت فروش به مشتریان، مشاهدهٔ نرخ همکاری و محاسبهٔ سود خالص هر فروش"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {admin && adminTab === "reseller" && resellers.length > 0 && (
            <AnimatedSelect
              name="reseller_plan_scope"
              label="انتخاب نماینده"
              value={selectedReseller}
              onChange={(val) => {
                setMessage("");
                setSelectedReseller(val);
              }}
              options={resellers.map((r) => ({ value: r.id, label: r.name }))}
              className="min-w-[200px]"
            />
          )}
          {admin && available && adminTab === "catalog" && (
            <MotionButton className="primary" onClick={() => setCreatingPlan(true)}>
              <Plus size={16} aria-hidden="true" />
              ساخت طرح جدید
            </MotionButton>
          )}
          <MotionButton
            className="secondary px-3.5"
            disabled={loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={16} aria-hidden="true" />
            تازه‌سازی
          </MotionButton>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {admin ? (
          <AnimatedTabs
            layoutPrefix="admin-plans-tabs"
            label="بخش‌های مدیریت طرح‌ها"
            value={adminTab}
            onChange={(val) => {
              setCategoryFilter("all");
              setAdminTab(val);
            }}
            items={[
              { id: "reseller", label: "تعرفه و دسترسی نماینده", icon: <Users size={14} /> },
              { id: "catalog", label: "کل طرح‌ها و دسته‌بندی", icon: <Layers size={14} /> },
              { id: "history", label: "تاریخچهٔ تغییرات قیمت", icon: <History size={14} /> },
            ]}
          />
        ) : (
          <AnimatedTabs
            layoutPrefix="reseller-plans-tabs"
            label="بخش‌های طرح نماینده"
            value={resellerTab}
            onChange={setResellerTab}
            items={[
              { id: "catalog", label: "طرح‌ها و سود شما", icon: <Tags size={14} /> },
              { id: "history", label: "تاریخچهٔ تغییرات قیمت", icon: <History size={14} /> },
            ]}
          />
        )}

        {categories.length > 2 &&
          ((admin && adminTab !== "history") || (!admin && resellerTab === "catalog")) && (
            <AnimatedTabs
              layoutPrefix="plans-category-filter"
              label="فیلتر گروه طرح‌ها"
              value={categoryFilter}
              onChange={setCategoryFilter}
              items={categories.map((cat) => ({
                id: cat,
                label: cat === "all" ? "همهٔ گروه‌ها" : cat,
              }))}
            />
          )}
      </div>

      {message && (
        <StatusBanner
          tone="success"
          className="mb-4"
          action={
            <button className="text-button text-xs" type="button" onClick={() => setMessage("")}>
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

      {(admin ? adminTab === "history" : resellerTab === "history") ? (
        <section className="panel" aria-label="تاریخچهٔ تغییرات قیمت">
          {loading ? (
            <SkeletonRows rows={4} />
          ) : history.length ? (
            <div className="table-scroll overflow-x-auto">
              <table className="w-full border-collapse text-start text-[13px]">
                <thead>
                  <tr>
                    <th>طرح</th>
                    {admin && <th>نماینده</th>}
                    <th>تغییر نرخ همکاری</th>
                    <th>تغییر قیمت فروش</th>
                    <th>توضیح</th>
                    <th>زمان</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="font-medium text-foreground">
                        <span className="mobile-label" aria-hidden="true">طرح</span>
                        {item.plan_title || "—"}
                      </td>
                      {admin && (
                        <td className="text-muted">
                          <span className="mobile-label" aria-hidden="true">نماینده</span>
                          {item.reseller_name}
                        </td>
                      )}
                      <td className="tabular-nums text-muted">
                        <span className="mobile-label" aria-hidden="true">نرخ همکاری</span>
                        <span>
                          {item.old_reseller_price_toman !== null
                            ? `${digits(item.old_reseller_price_toman)} ← `
                            : ""}
                          {item.new_reseller_price_toman !== null
                            ? `${digits(item.new_reseller_price_toman)} تومان`
                            : "—"}
                        </span>
                      </td>
                      <td className="tabular-nums text-foreground">
                        <span className="mobile-label" aria-hidden="true">قیمت فروش</span>
                        <span>
                          {item.old_retail_price_toman !== null
                            ? `${digits(item.old_retail_price_toman)} ← `
                            : ""}
                          {item.new_retail_price_toman !== null
                            ? `${digits(item.new_retail_price_toman)} تومان`
                            : "—"}
                        </span>
                      </td>
                      <td className="text-xs text-muted">
                        <span className="mobile-label" aria-hidden="true">توضیح</span>
                        {item.note || item.change_source}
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
            <p className="m-0 py-6 text-center text-sm text-muted">
              هنوز تغییری در قیمت طرح‌ها ثبت نشده است.
            </p>
          )}
        </section>
      ) : (
        <section className="panel">
          {loading || (admin && adminTab === "reseller" && policiesLoading) ? (
            <SkeletonRows rows={5} />
          ) : !available ? (
            <div className="flex flex-col items-center rounded-control border border-dashed border-border-strong bg-surface-tertiary px-4 py-10 text-center">
              <ShieldAlert size={28} className="mb-3 text-warning" aria-hidden="true" />
              <h2 className="m-0 text-base font-semibold text-foreground">
                اتصال سرور مرکزی در دسترس نیست
              </h2>
              <p className="mt-1.5 mb-0 text-xs text-muted">
                برای مدیریت طرح‌ها و قیمت‌گذاری، ابتدا کلید اتصال سرور مرکزی باید در بک‌اند تنظیم شود.
              </p>
            </div>
          ) : admin && adminTab === "catalog" ? (
            filteredCatalog.length ? (
              <div className="table-scroll overflow-x-auto">
                <table className="w-full border-collapse text-start text-[13px]">
                  <thead>
                    <tr>
                      <th>طرح و گروه</th>
                      <th>حجم / مدت</th>
                      <th>هزینهٔ پایه</th>
                      <th>دسترسی نمایندگان</th>
                      <th>وضعیت</th>
                      <th className="text-end">مدیریت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCatalog.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <span className="mobile-label" aria-hidden="true">طرح</span>
                          <div className="min-w-0 text-end md:text-start">
                            <strong className="block text-foreground">{row.title}</strong>
                            <span className="text-[11.5px] text-muted">
                              دسته: {row.category_name || "عمومی"}
                            </span>
                          </div>
                        </td>
                        <td className="text-xs text-muted">
                          <span className="mobile-label" aria-hidden="true">حجم / مدت</span>
                          <span>
                            {row.traffic_amount === "Unlimited" || row.traffic_amount === null
                              ? "نامحدود"
                              : `${digits(Number(row.traffic_amount))} گیگابایت`}{" "}
                            · {row.full_period_text}
                          </span>
                        </td>
                        <td className="tabular-nums text-foreground">
                          <span className="mobile-label" aria-hidden="true">هزینهٔ پایه</span>
                          {digits(row.default_wholesale_price_toman ?? row.upstream_price_toman)} تومان
                        </td>
                        <td>
                          <span className="mobile-label" aria-hidden="true">دسترسی نمایندگان</span>
                          {row.restricted_to_assigned ? (
                            <span className="inline-flex items-center gap-1 rounded bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning">
                              <Lock size={12} aria-hidden="true" />
                              اختصاصی ({digits(row.assigned_resellers?.length ?? 0)} نماینده)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success">
                              <Check size={12} aria-hidden="true" />
                              همهٔ نمایندگان (مگر مسدود)
                            </span>
                          )}
                        </td>
                        <td>
                          <span className="mobile-label" aria-hidden="true">وضعیت</span>
                          <span className={`badge ${row.global_enabled ? "active" : "inactive"}`}>
                            {row.global_enabled ? "فعال" : "غیرفعال"}
                          </span>
                        </td>
                        <td>
                          <span className="mobile-label" aria-hidden="true">مدیریت</span>
                          <div className="row-actions flex justify-end">
                            <MotionButton
                              className="secondary px-3 py-1.5 text-xs"
                              onClick={() => setEditingRule(row)}
                            >
                              تنظیم دسترسی و نرخ
                            </MotionButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="m-0 py-6 text-center text-sm text-muted">طرحی یافت نشد.</p>
            )
          ) : admin && !resellers.length ? (
            <EmptyState
              icon={<Tags size={26} aria-hidden="true" />}
              title="هنوز نماینده‌ای ثبت نشده"
              description="ابتدا از بخش نمایندگان یک حساب نماینده ایجاد کنید."
            />
          ) : filteredPlans.length ? (
            <form onSubmit={admin ? saveAdminPolicies : saveResellerRetail}>
              <div className="table-scroll overflow-x-auto">
                <table className="w-full border-collapse text-start text-[13px]">
                  <thead>
                    <tr>
                      {admin && <th>مجاز</th>}
                      <th>طرح و گروه</th>
                      <th>حجم / مدت</th>
                      {admin && <th>نرخ پایه سرور</th>}
                      <th>{admin ? "نرخ همکاری نماینده (تومان)" : "نرخ همکاری شما (کسر کیف پول)"}</th>
                      <th>{admin ? "قیمت فروش نماینده (تومان)" : "قیمت فروش به مشتری (تومان)"}</th>
                      <th>{admin ? "سود نماینده / مجوز" : "سود شما از هر فروش"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPlans.map((row) => {
                      const profit = row.retail_price_toman - row.reseller_price_toman;
                      const lossBlocked = profit < 0 && !row.allow_below_wholesale;
                      return (
                        <tr key={row.id}>
                          {admin && (
                            <td>
                              <span className="mobile-label" aria-hidden="true">مجاز</span>
                              <input
                                type="checkbox"
                                checked={row.enabled}
                                aria-label={`فعال‌سازی ${row.upstream_title}`}
                                onChange={(e) => updateRow(row.id, { enabled: e.target.checked })}
                              />
                            </td>
                          )}
                          <td className="font-medium text-foreground">
                            <span className="mobile-label" aria-hidden="true">طرح</span>
                            {admin ? (
                              <div className="grid min-w-0 gap-1 text-end md:text-start">
                                <span className="text-xs text-muted">
                                  {row.upstream_title} · {row.category_name || "عمومی"}
                                </span>
                                <input
                                  value={row.custom_title}
                                  placeholder="عنوان اختصاصی (اختیاری)"
                                  maxLength={160}
                                  onChange={(e) => updateRow(row.id, { custom_title: e.target.value })}
                                  className="min-h-9 max-w-[220px] py-1 text-xs"
                                />
                              </div>
                            ) : (
                              <div className="min-w-0 text-end md:text-start">
                                <span className="block">{row.title}</span>
                                <span className="text-[11px] text-muted">{row.category_name || "عمومی"}</span>
                              </div>
                            )}
                          </td>
                          <td className="text-xs text-muted">
                            <span className="mobile-label" aria-hidden="true">مشخصات</span>
                            {row.traffic_amount === "Unlimited" || row.traffic_amount === null
                              ? "نامحدود"
                              : `${digits(Number(row.traffic_amount))} گیگابایت`}{" "}
                            · {row.full_period_text}
                          </td>
                          {admin && (
                            <td className="text-muted tabular-nums">
                              <span className="mobile-label" aria-hidden="true">نرخ پایه</span>
                              {digits(row.upstream_price_toman)} تومان
                            </td>
                          )}
                          <td className="tabular-nums">
                            <span className="mobile-label" aria-hidden="true">نرخ همکاری</span>
                            {admin ? (
                              <MoneyInput
                                aria-label={"نرخ همکاری " + row.title}
                                className="min-h-9 w-36 px-2.5"
                                inputClassName="min-h-8 text-xs"
                                value={row.reseller_price_toman}
                                onValueChange={(digitsValue) =>
                                  updateRow(row.id, { reseller_price_toman: Number(digitsValue || "0") })
                                }
                                suffix={<span className="text-[10.5px]">تومان</span>}
                              />
                            ) : (
                              <strong className="text-foreground">
                                {digits(row.reseller_price_toman)} تومان
                              </strong>
                            )}
                          </td>
                          <td className="tabular-nums">
                            <span className="mobile-label" aria-hidden="true">قیمت فروش</span>
                            <MoneyInput
                              aria-label={"قیمت فروش " + row.title}
                              className="min-h-9 w-36 px-2.5"
                              inputClassName="min-h-8 text-xs"
                              value={row.retail_price_toman}
                              onValueChange={(digitsValue) =>
                                updateRow(row.id, { retail_price_toman: Number(digitsValue || "0") })
                              }
                              disabled={!admin && !me.reseller?.permissions.includes("plans.price")}
                              invalid={lossBlocked}
                              suffix={<span className="text-[10.5px]">تومان</span>}
                            />
                          </td>
                          <td className="tabular-nums">
                            <span className="mobile-label" aria-hidden="true">سود</span>
                            <div className="grid gap-1">
                              <span
                                className={`inline-flex w-fit items-center rounded-md px-2 py-0.5 text-xs font-semibold ${
                                  profit > 0
                                    ? "bg-success-soft text-success"
                                    : lossBlocked
                                      ? "bg-danger-soft text-danger"
                                      : "bg-surface-secondary text-muted"
                                }`}
                              >
                                {digits(profit)} تومان ({digits(row.profit_percent)}٪)
                              </span>
                              {lossBlocked && (
                                <span className="text-[11px] font-medium text-danger">
                                  کمتر از نرخ همکاری مجاز نیست
                                </span>
                              )}
                              {admin && (
                                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
                                  <input
                                    type="checkbox"
                                    checked={row.allow_below_wholesale}
                                    onChange={(e) =>
                                      updateRow(row.id, { allow_below_wholesale: e.target.checked })
                                    }
                                  />
                                  اجازهٔ زیر نرخ همکاری
                                </label>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="sticky-save-bar">
                <span className="text-xs text-muted">
                  تغییرات پس از تأیید، بلافاصله در خرید و ربات تلگرام اعمال می‌شوند.
                </span>
                <button className="primary" type="submit" disabled={saving || (!admin && !me.reseller?.permissions.includes("plans.price"))}>
                  <Save size={16} aria-hidden="true" />
                  {saving
                    ? "در حال ذخیره…"
                    : admin
                      ? "ذخیرهٔ سیاست قیمت‌گذاری"
                      : "ذخیرهٔ قیمت‌های فروش"}
                </button>
              </div>
            </form>
          ) : (
            <EmptyState
              icon={<Tags size={24} aria-hidden="true" />}
              title="طرحی برای نمایش یافت نشد"
              description="گروه یا فیلتر دیگری را انتخاب کنید."
            />
          )}
        </section>
      )}

      <AnimatePresence initial={false}>
        {editingRule && (
          <AdminPlanRuleModal
            plan={editingRule}
            resellers={resellers}
            saved={(ov, msg) => {
              setEditingRule(null);
              setAdminOverview(ov);
              setMessage(msg);
              setRevision((v) => v + 1);
            }}
            close={() => setEditingRule(null)}
          />
        )}
        {creatingPlan && adminOverview && (
          <CreatePlanModal
            options={adminOverview.upstream_options}
            resellers={resellers}
            created={(ov, msg) => {
              setCreatingPlan(false);
              setAdminOverview(ov);
              setMessage(msg);
              setRevision((v) => v + 1);
            }}
            close={() => setCreatingPlan(false)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
