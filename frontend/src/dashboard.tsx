import { useEffect, useId, useState, type ReactNode } from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import {
  Activity,
  Archive,
  ArrowUpLeft,
  Bot,
  CircleDollarSign,
  Clock3,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import {
  api,
  ApiError,
  auditLabels,
  digits,
  statusLabel,
  type DashboardData,
  type Me,
  type Reseller,
} from "./api";
import { AnimatedSelect } from "./animated-select";
import { AnimatedTabs, MotionButton, NumberTicker, StatusPulse } from "./motion-ui";
import { StatusBanner } from "./ui-primitives";

const shortDate = new Intl.DateTimeFormat("fa-IR", {
  month: "short",
  day: "numeric",
  timeZone: "Asia/Tehran",
});
const fullDate = new Intl.DateTimeFormat("fa-IR", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "Asia/Tehran",
});
const eventDate = new Intl.DateTimeFormat("fa-IR", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});
const asDate = (date: string) =>
  new Date(date.length === 10 ? `${date}T12:00:00Z` : date);
const toman = (n: number) => `${digits(Math.round(n))} تومان`;

function auditVisual(action: string) {
  switch (action) {
    case "reseller.created":
    case "customer.created":
      return {
        icon: <UserPlus size={15} aria-hidden="true" />,
        tone: "border-success-border bg-success-soft text-success",
      };
    case "reseller.password_reset":
      return {
        icon: <KeyRound size={15} aria-hidden="true" />,
        tone: "border-warning-border bg-warning-soft text-warning",
      };
    case "customer.archived":
      return {
        icon: <Archive size={15} aria-hidden="true" />,
        tone: "border-danger-border bg-danger-soft text-danger",
      };
    case "reseller.updated":
    case "customer.updated":
      return {
        icon: <SlidersHorizontal size={15} aria-hidden="true" />,
        tone: "border-accent-border bg-accent-soft text-accent-ink",
      };
    default:
      return {
        icon: <Activity size={15} aria-hidden="true" />,
        tone: "border-border-strong bg-surface-secondary text-muted",
      };
  }
}

function StatCard({
  label,
  value,
  note,
  icon,
  unavailable = false,
  ratio,
  index = 0,
}: {
  label: string;
  value: ReactNode;
  note: string;
  icon: ReactNode;
  unavailable?: boolean;
  ratio?: number;
  index?: number;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <m.article
      className={`metric-card stat-surface flex h-full min-h-[144px] min-w-0 overflow-hidden flex-col gap-2 rounded-panel border p-4 transition-colors duration-150 hover:border-border-strong sm:p-4.5 ${
        unavailable
          ? "unavailable border-dashed border-border-strong bg-surface-tertiary"
          : "border-border bg-surface"
      }`}
      data-motion-card={index}
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reducedMotion ? 0 : 0.28,
        delay: reducedMotion ? 0 : index * 0.055,
        ease: [0.16, 1, 0.3, 1],
      }}
      whileHover={reducedMotion ? undefined : { y: -3, scale: 1.012 }}
      whileTap={reducedMotion ? undefined : { scale: 0.99 }}
    >
      <div className="metric-label flex items-center justify-between gap-2 text-xs font-medium text-muted sm:text-[13px]">
        <span className="truncate">{label}</span>
        <span
          className={`hidden size-8 shrink-0 place-items-center rounded-control border sm:grid ${
            unavailable
              ? "border-border bg-surface-secondary text-muted"
              : "border-accent-border bg-accent-soft text-accent-ink shadow-2xs"
          }`}
          aria-hidden="true"
        >
          {icon}
        </span>
      </div>

      {unavailable ? (
        <div className="my-1 flex items-center gap-2">
          <Lock size={14} className="shrink-0 text-muted" aria-hidden="true" />
          <strong className="metric-unavailable text-base font-semibold text-muted sm:text-lg">
            {value}
          </strong>
        </div>
      ) : (
        <strong className="max-w-full truncate text-[20px] leading-tight font-bold tracking-tight text-foreground tabular-nums sm:text-[26px] xl:text-[30px]">
          {typeof value === "number" ? <NumberTicker value={value} /> : value}
        </strong>
      )}

      {ratio !== undefined && !unavailable && (
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary"
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full bg-accent-ink"
            style={{ width: `${Math.max(0, Math.min(100, ratio))}%` }}
          />
        </div>
      )}

      <p className="mt-auto mb-0 text-[11.5px] leading-[1.6] text-muted">
        {note}
      </p>
    </m.article>
  );
}

function GrowthChart({
  data,
  admin,
  openRecords,
}: {
  data: DashboardData;
  admin: boolean;
  openRecords: () => void;
}) {
  const gradientId = useId();
  const reducedMotion = useReducedMotion();
  const [selected, setSelected] = useState(Math.max(0, data.growth.length - 1));
  const [tooltip, setTooltip] = useState(false);
  const [chartMode, setChartMode] = useState<"line" | "bars">("line");
  const [modeChanged, setModeChanged] = useState(false);

  useEffect(() => {
    setSelected((prev) =>
      data.growth.length > 0
        ? Math.max(0, Math.min(prev, data.growth.length - 1))
        : 0,
    );
  }, [data.growth.length]);

  useEffect(() => {
    if (!tooltip) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTooltip(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [tooltip]);

  const points = data.growth;
  const maxIndex = Math.max(0, points.length - 1);
  const safeSelected = points.length > 0 ? Math.max(0, Math.min(selected, maxIndex)) : 0;
  const day = points[safeSelected];
  const total = points.reduce(
    (sum, point) => sum + point.customers + (point.resellers ?? 0),
    0,
  );
  const maxPointValue = points.length
    ? Math.max(
        ...points.map((point) =>
          Math.max(point.customers, point.resellers ?? 0),
        ),
      )
    : 0;
  const ceiling = Math.max(1, Math.ceil(maxPointValue / 4)) * 4;
  const barCeiling = Math.max(
    ceiling,
    ...points.map((point) => point.customers + (admin ? (point.resellers ?? 0) : 0)),
  );
  const xSpan = Math.max(1, points.length - 1);
  const x = (index: number) => (index / xSpan) * 640;
  const y = (value: number) => 200 - (value / ceiling) * 184;
  const line = (key: "customers" | "resellers") =>
    points.map((point, index) => `${x(index)},${y(point[key] ?? 0)}`).join(" ");
  const valueText = day
    ? `${fullDate.format(asDate(day.date))}، ${digits(day.customers)} مشتری${
        admin ? `، ${digits(day.resellers ?? 0)} نماینده` : ""
      }`
    : "";
  const axisTickIndices = points.length
    ? Array.from(new Set([0, Math.floor(maxIndex / 2), maxIndex]))
    : [];

  return (
    <>
      <div className="chart-summary mb-3 flex flex-wrap items-center justify-between gap-3 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-baseline gap-2.5">
            <strong className="text-[24px] font-bold text-foreground tabular-nums sm:text-[26px]">
              <NumberTicker value={total} />
            </strong>
            <span className="text-xs text-muted">ثبت جدید در این بازه</span>
          </div>
          <div className="chart-legend flex flex-wrap items-center gap-4 text-xs text-muted">
            <span className="inline-flex items-center gap-2">
              <i className="inline-block w-4 border-t-[3px] border-accent-ink" />
              مشتری
            </span>
            {admin && (
              <span className="inline-flex items-center gap-2">
                <i className="inline-block w-4 border-t-[3px] border-dashed border-teal" />
                نماینده
              </span>
            )}
          </div>
        </div>
        {total > 0 && (
          <AnimatedTabs
            layoutPrefix="growth-chart-mode"
            label="نمای نمودار"
            value={chartMode}
            onChange={(next) => {
              setModeChanged(true);
              setChartMode(next);
            }}
            items={[
              { id: "line", label: "روند خطی" },
              { id: "bars", label: "ستونی روزانه" },
            ]}
          />
        )}
      </div>

      {total === 0 || !day ? (
        <div className="chart-empty grid min-h-[210px] content-center justify-items-center rounded-control border border-dashed border-border-strong bg-surface-tertiary p-6 text-center text-muted">
          <Users size={26} className="mb-2.5 text-accent-ink" aria-hidden="true" />
          <strong className="text-sm font-semibold text-foreground">
            در این بازه ثبت جدیدی ندارید
          </strong>
          <span className="mt-1.5 max-w-[340px] text-xs">
            با ثبت {admin ? "نماینده یا مشتری" : "مشتری"}، روند روزانه اینجا نمایش داده می‌شود.
          </span>
          <MotionButton className="text-button mt-2" onClick={openRecords}>
            مشاهدهٔ {admin ? "نمایندگان" : "مشتریان"}
          </MotionButton>
        </div>
      ) : (
        <>
          <AnimatePresence mode="wait">
            {chartMode === "line" ? (
              <m.div
                key="chart-view-line"
                initial={modeChanged && !reducedMotion ? { opacity: 0, y: 4 } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: reducedMotion ? 0 : -4 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
              >
                <div
                  className="plot grid grid-cols-[28px_minmax(0,1fr)] gap-2 pt-3"
                  dir="ltr"
                >
            <div className="plot-y" aria-hidden="true">
              {[4, 3, 2, 1, 0].map((tick) => (
                <span key={tick}>{digits((ceiling * tick) / 4)}</span>
              ))}
            </div>
            <div
              className="plot-body relative min-w-0"
              onPointerMove={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                if (points.length <= 1 || box.width <= 0) {
                  setSelected(0);
                  setTooltip(true);
                  return;
                }
                setSelected(
                  Math.max(
                    0,
                    Math.min(
                      maxIndex,
                      Math.round(
                        ((event.clientX - box.left) / box.width) * maxIndex,
                      ),
                    ),
                  ),
                );
                setTooltip(true);
              }}
              onPointerLeave={() => setTooltip(false)}
            >
              <svg
                className="block w-full touch-pan-y"
                viewBox="0 0 640 200"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor="var(--chart-area-top)"
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--chart-area-bottom)"
                    />
                  </linearGradient>
                </defs>
                {[0, 1, 2, 3, 4].map((tick) => (
                  <line
                    className="plot-grid"
                    key={tick}
                    x1="0"
                    x2="640"
                    y1={y((ceiling * tick) / 4)}
                    y2={y((ceiling * tick) / 4)}
                  />
                ))}
                <m.g
                  data-motion="chart"
                  initial={reducedMotion ? false : { opacity: 0.35 }}
                  animate={{ opacity: 1 }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.18,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                >
                  <polygon
                    fill={`url(#${gradientId})`}
                    points={`0,200 ${line("customers")} 640,200`}
                  />
                  <m.polyline
                    className="plot-line customers customers-line"
                    points={line("customers")}
                    initial={reducedMotion ? false : { pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{
                      duration: reducedMotion ? 0 : 0.45,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                  />
                  {admin && (
                    <m.polyline
                      className="plot-line resellers resellers-line"
                      points={line("resellers")}
                      initial={reducedMotion ? false : { opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{
                        duration: reducedMotion ? 0 : 0.45,
                        delay: reducedMotion ? 0 : 0.06,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    />
                  )}
                </m.g>
                <line
                  className="plot-guide"
                  x1={x(safeSelected)}
                  x2={x(safeSelected)}
                  y1="16"
                  y2="200"
                />
                <circle
                  className="plot-point-halo"
                  cx={x(safeSelected)}
                  cy={y(day.customers)}
                  r="9"
                />
                <circle
                  className="plot-point"
                  cx={x(safeSelected)}
                  cy={y(day.customers)}
                  r="4"
                />
              </svg>

              <AnimatePresence>
                {tooltip && (
                  <m.div
                    role="tooltip"
                    className="chart-tooltip"
                    dir="rtl"
                    initial={reducedMotion ? false : { opacity: 0, y: -3 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: reducedMotion ? 0 : -2 }}
                    transition={{ duration: reducedMotion ? 0 : 0.12 }}
                    style={{
                      x: "-50%",
                      left: `${Math.max(
                        25,
                        Math.min(75, (safeSelected / xSpan) * 100),
                      )}%`,
                    }}
                  >
                    <strong className="font-semibold text-foreground">
                      {shortDate.format(asDate(day.date))}
                    </strong>
                    <span className="text-muted">
                      {digits(day.customers)} مشتری
                      {admin ? ` / ${digits(day.resellers ?? 0)} نماینده` : ""}
                    </span>
                  </m.div>
                )}
              </AnimatePresence>

              <div
                className="plot-x mt-2.5 flex justify-between gap-2 text-xs text-muted"
                aria-hidden="true"
              >
                {axisTickIndices.map((index) => (
                  <span key={index}>
                    {shortDate.format(asDate(points[index].date))}
                  </span>
                ))}
              </div>
            </div>
          </div>
              </m.div>
            ) : (
              <m.div
                key="chart-view-bars"
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: reducedMotion ? 0 : -4 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                className="pt-3"
                dir="ltr"
              >
                <div className="flex h-[200px] items-end gap-1 rounded-control border border-border bg-surface-tertiary px-2.5 pt-4 pb-2">
                  {points.map((point, index) => {
                    const customers = point.customers;
                    const resellers = admin ? (point.resellers ?? 0) : 0;
                    const totalDay = customers + resellers;
                    const totalPct =
                      totalDay > 0
                        ? Math.min(100, Math.max(8, Math.round((totalDay / barCeiling) * 100)))
                        : 2;
                    const resellerShare =
                      totalDay > 0 ? Math.round((resellers / totalDay) * 100) : 0;
                    const active = index === safeSelected;
                    return (
                      <button
                        key={point.date}
                        type="button"
                        aria-label={`${shortDate.format(asDate(point.date))}: ${digits(customers)} مشتری${admin ? ` و ${digits(resellers)} نماینده` : ""}`}
                        onClick={() => {
                          setSelected(index);
                          setTooltip(true);
                        }}
                        className="group relative flex h-full min-h-0 flex-1 items-end border-0 bg-transparent p-0"
                      >
                        <m.span
                          initial={reducedMotion ? false : { scaleY: 0 }}
                          animate={{ scaleY: 1 }}
                          transition={{
                            duration: reducedMotion ? 0 : 0.28,
                            delay: reducedMotion ? 0 : Math.min(index, 24) * 0.01,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          style={{ height: `${totalPct}%`, originY: 1 }}
                          className="flex w-full flex-col overflow-hidden rounded-t-[4px]"
                        >
                          {resellerShare > 0 && (
                            <span
                              style={{ height: `${resellerShare}%` }}
                              className="w-full shrink-0 bg-teal/85"
                            />
                          )}
                          <span
                            className={`w-full flex-1 transition-colors ${
                              totalDay === 0
                                ? "bg-border/60"
                                : active
                                  ? "bg-accent"
                                  : "bg-accent/65 group-hover:bg-accent"
                            }`}
                          />
                        </m.span>
                      </button>
                    );
                  })}
                </div>
                <div
                  className="plot-x mt-2.5 flex justify-between gap-2 text-xs text-muted"
                  aria-hidden="true"
                >
                  {axisTickIndices.map((index) => (
                    <span key={index}>
                      {shortDate.format(asDate(points[index].date))}
                    </span>
                  ))}
                </div>
              </m.div>
            )}
          </AnimatePresence>

          <label className="chart-picker mt-2.5 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-control border border-border bg-surface-tertiary px-3 py-1 text-xs text-muted">
            <span aria-hidden="true">انتخاب روز</span>
            <input
              type="range"
              dir="ltr"
              aria-label="روز نمودار"
              min="0"
              max={maxIndex}
              value={safeSelected}
              aria-valuetext={valueText}
              aria-describedby="chart-selection"
              onChange={(event) => setSelected(Number(event.target.value))}
              onFocus={() => setTooltip(true)}
              onBlur={() => setTooltip(false)}
            />
            <span className="min-w-[60px] text-end font-medium text-foreground" aria-hidden="true">
              {shortDate.format(asDate(day.date))}
            </span>
          </label>
          <output id="chart-selection" className="sr-only">
            {valueText}
          </output>
        </>
      )}

      <details className="chart-data mt-3 text-xs">
        <summary className="min-h-11 cursor-pointer py-2 font-medium text-accent-ink">
          مشاهدهٔ داده‌های نمودار
        </summary>
        <div
          className="chart-data-scroll mt-1 max-h-[220px] overflow-auto rounded-control border border-border bg-surface-tertiary p-2"
          tabIndex={0}
          role="region"
          aria-label="داده‌های ثبت روزانه"
        >
          <table className="chart-data-table w-full tabular-nums">
            <caption className="sr-only">ثبت روزانه به وقت تهران</caption>
            <thead>
              <tr>
                <th scope="col">روز</th>
                <th scope="col">مشتری</th>
                {admin && <th scope="col">نماینده</th>}
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.date}>
                  <th scope="row">
                    {shortDate.format(asDate(point.date))}
                  </th>
                  <td>{digits(point.customers)}</td>
                  {admin && <td>{digits(point.resellers ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export function Overview({
  me,
  navigate,
}: {
  me: Me;
  navigate: (screen: string) => void;
}) {
  const admin = me.role === "admin";
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const openRecords = () => navigate("records");
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<{ data: DashboardData }>(
      `/dashboard?days=${days}`,
      "GET",
      undefined,
      controller.signal,
    )
      .then((result) => setData(result.data))
      .catch((error) => {
        if (error.name !== "AbortError")
          setError(
            error instanceof ApiError
              ? error.message
              : "ارتباط برقرار نشد؛ دوباره تلاش کنید.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [days, retry]);

  const metricCards: ReactNode[] = [];
  if (data) {
    const resellerTotal = data.resellers ?? 0;
    const resellerActive = data.active_resellers ?? 0;
    const resellerRatio =
      resellerTotal > 0 ? Math.round((resellerActive / resellerTotal) * 100) : 0;
    const customerRatio =
      data.customers > 0
        ? Math.round((data.customers_active / data.customers) * 100)
        : 0;

    if (admin) {
      metricCards.push(
        <StatCard
          key="resellers"
          index={0}
          label="کل نمایندگان"
          value={resellerTotal}
          note={`${digits(resellerActive)} نمایندهٔ فعال`}
          ratio={resellerRatio}
          icon={<Users size={17} aria-hidden="true" />}
        />,
      );
    } else if (data.wallet) {
      metricCards.push(
        <StatCard
          key="wallet"
          index={0}
          label="موجودی کیف پول (تومان)"
          value={data.wallet.available ?? 0}
          note={`رزروشده: ${toman(data.wallet.held ?? 0)}`}
          icon={<Wallet size={17} aria-hidden="true" />}
        />,
      );
    } else {
      metricCards.push(
        <StatCard
          key="wallet"
          index={0}
          label="موجودی کیف پول"
          value="ناموجود"
          note="سرویس کیف پول راه‌اندازی نشده"
          icon={<Wallet size={17} aria-hidden="true" />}
          unavailable
        />,
      );
    }

    metricCards.push(
      <StatCard
        key="customers"
        index={1}
        label="کل مشتریان"
        value={data.customers}
        note={`${digits(data.customers_active)} پروندهٔ فعال، بدون بایگانی‌ها`}
        ratio={customerRatio}
        icon={<Users size={17} aria-hidden="true" />}
      />,
      admin && data.connectix.available && data.connectix.balance ? (
        <StatCard
          key="availability"
          index={2}
          label="موجودی بالادستی (تومان)"
          value={Math.round(data.connectix.balance.wallet_balance)}
          note={`اعتبار باقیمانده: ${toman(data.connectix.balance.available_credit ?? 0)}`}
          icon={<Wallet size={17} aria-hidden="true" />}
        />
      ) : admin && data.wallet ? (
        <StatCard
          key="availability"
          index={2}
          label="مجموع موجودی کیف پول‌ها (تومان)"
          value={data.wallet.total_available ?? 0}
          note={`رزروشده: ${toman(data.wallet.total_held ?? 0)}`}
          icon={<Wallet size={17} aria-hidden="true" />}
        />
      ) : !admin && data.connectix.available && data.connectix.enabled_plans_count !== undefined ? (
        <StatCard
          key="availability"
          index={2}
          label="طرح‌های فعال"
          value={data.connectix.enabled_plans_count}
          note="طرح مجاز برای فروش و ربات"
          icon={<ShieldCheck size={17} aria-hidden="true" />}
        />
      ) : (
        <StatCard
          key="availability"
          index={2}
          label={admin ? "مجموع موجودی کیف پول‌ها" : "اشتراک‌های فعال"}
          value="ناموجود"
          note={
            admin
              ? "سرویس کیف پول راه‌اندازی نشده"
              : "دادهٔ اشتراک از سرور مرکزی دریافت نشده"
          }
          icon={
            admin ? (
              <Wallet size={17} aria-hidden="true" />
            ) : (
              <ShieldCheck size={17} aria-hidden="true" />
            )
          }
          unavailable
        />
      ),
      data.subscriptions ? (
        <StatCard
          key="revenue"
          index={3}
          label={admin ? "فروش ثبت‌شده (تومان)" : "خریدهای موفق (تومان)"}
          value={data.subscriptions.total_sales_toman}
          note={`${digits(data.subscriptions.succeeded_orders)} سفارش · ${digits(data.subscriptions.linked_customers)} اشتراک متصل`}
          icon={<CircleDollarSign size={17} aria-hidden="true" />}
        />
      ) : (
        <StatCard
          key="revenue"
          index={3}
          label={admin ? "درآمد پلتفرم" : "درآمد ماهانه"}
          value="ناموجود"
          note="قرارداد مالی تعریف نشده"
          icon={<CircleDollarSign size={17} aria-hidden="true" />}
          unavailable
        />
      ),
    );
  }

  const pipelineStations = [
    {
      label: "اطلاعات محلی",
      icon: <Users size={16} aria-hidden="true" />,
      status: loading ? "در حال دریافت…" : error ? "دریافت نشد" : data ? "دریافت شد" : "دریافت نشد",
      tone: !error && data ? "ready" : "neutral",
      nodeClass: !error && data
        ? "border-success-border bg-success-soft text-success"
        : "border-border-strong bg-surface-secondary text-muted",
    },
    {
      label: "اتصال سرور مرکزی",
      icon: <ShieldCheck size={16} aria-hidden="true" />,
      status: data?.connectix.available
        ? "متصل"
        : data?.connectix.reason === "connection_failed"
          ? "خطای اتصال"
          : "در انتظار پیکربندی",
      tone: data?.connectix.available
        ? "ready"
        : data?.connectix.reason === "connection_failed"
          ? "error"
          : "pending",
      nodeClass: data?.connectix.available
        ? "border-success-border bg-success-soft text-success"
        : data?.connectix.reason === "connection_failed"
          ? "border-danger-border bg-danger-soft text-danger"
          : "border-warning-border bg-warning-soft text-warning",
    },
    {
      label: "ربات تلگرام",
      icon: <Bot size={16} aria-hidden="true" />,
      status: admin
        ? (data?.telegram?.active ?? 0) > 0
          ? `${digits(data?.telegram?.active ?? 0)} ربات فعال`
          : (data?.telegram?.configured ?? 0) > 0
            ? "ثبت‌شده"
            : "در انتظار راه‌اندازی"
        : data?.telegram?.status === "active"
          ? data.telegram.bot_username
            ? `@${data.telegram.bot_username}`
            : "فعال"
          : data?.telegram?.status === "disabled"
            ? "غیرفعال"
            : "تنظیم‌نشده",
      tone: admin
        ? (data?.telegram?.active ?? 0) > 0
          ? "ready"
          : "neutral"
        : data?.telegram?.status === "active"
          ? "ready"
          : "neutral",
      nodeClass:
        (admin ? (data?.telegram?.active ?? 0) > 0 : data?.telegram?.status === "active")
          ? "border-success-border bg-success-soft text-success"
          : "border-border-strong bg-surface-secondary text-muted",
    },
    {
      label: "همگام‌سازی سرویس",
      icon: <Clock3 size={16} aria-hidden="true" />,
      status: data?.connectix.available ? "فعال" : "انجام نشده",
      tone: data?.connectix.available ? "ready" : "neutral",
      nodeClass: data?.connectix.available
        ? "border-success-border bg-success-soft text-success"
        : "border-border-strong bg-surface-secondary text-muted",
    },
  ];

  return (
    <section
      className="overview mx-auto min-w-0 max-w-[1280px]"
      aria-label={admin ? "داشبورد مدیر سامانه" : "داشبورد نمایندگی"}
    >
      <div className="overview-head flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center sm:gap-6">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            نمای کلی
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {admin
              ? "نمایندگان، مشتریان و فعالیت‌های نکسورا"
              : `${me.reseller?.name ?? "نمایندگی شما"}، خلاصهٔ مشتریان و فعالیت‌ها`}
          </p>
        </div>
        <div className="overview-actions flex w-full shrink-0 items-center gap-2 sm:w-auto [&>.primary]:flex-1 sm:[&>.primary]:flex-none">
          <MotionButton
            className="icon secondary"
            aria-label="تازه‌سازی داشبورد"
            disabled={loading}
            onClick={() => setRetry((value) => value + 1)}
          >
            <RefreshCw size={18} aria-hidden="true" />
          </MotionButton>
          <MotionButton
            className="primary"
            onClick={openRecords}
          >
            مدیریت {admin ? "نمایندگان" : "مشتریان"}
            <ArrowUpLeft size={18} aria-hidden="true" />
          </MotionButton>
        </div>
      </div>

      {error && (
        <StatusBanner
          tone="error"
          className="dashboard-error mt-5"
          action={
            <MotionButton
              className="secondary"
              onClick={() => setRetry((value) => value + 1)}
            >
              تلاش دوباره
            </MotionButton>
          }
        >
          <p className="m-0 text-sm">{error}</p>
        </StatusBanner>
      )}

      {!admin && data?.alerts?.low_balance && (
        <StatusBanner
          tone="warning"
          className="mt-4 text-xs"
          action={
            <button
              type="button"
              className="secondary min-h-8 px-3 py-1 text-xs"
              onClick={() => navigate("wallet")}
            >
              مشاهدهٔ کیف پول
            </button>
          }
        >
          <span>
            <strong>هشدار کمبود موجودی کیف پول:</strong> موجودی قابل استفاده کمتر از حد آستانه (
            {toman(data.alerts.low_balance_threshold_toman)}) است. برای جلوگیری از توقف سفارش‌ها حساب خود را شارژ کنید.
          </span>
        </StatusBanner>
      )}

      {admin &&
        data?.connectix.balance &&
        (data.connectix.balance.is_blocked_by_unpaid_invoice ||
          (data.connectix.balance.unpaid_invoices_amount ?? 0) > 0) && (
          <StatusBanner
            tone={data.connectix.balance.is_blocked_by_unpaid_invoice ? "error" : "warning"}
            className="mt-4 text-xs"
            action={
              <button
                type="button"
                className="secondary min-h-8 px-3 py-1 text-xs"
                onClick={() => navigate("system")}
              >
                بررسی صورتحساب
              </button>
            }
          >
            {data.connectix.balance.is_blocked_by_unpaid_invoice ? (
              <span>
                <strong>خرید از سرور مرکزی مسدود شده است:</strong> به دلیل فاکتور پرداخت‌نشده
                {(data.connectix.balance.unpaid_invoices_amount ?? 0) > 0
                  ? ` (${toman(data.connectix.balance.unpaid_invoices_amount ?? 0)})`
                  : ""}
                ، صدور اشتراک جدید تا زمان تسویه در پنل بالادستی متوقف است.
              </span>
            ) : (
              <span>
                <strong>فاکتور پرداخت‌نشده در سرور مرکزی:</strong> مبلغ{" "}
                {toman(data.connectix.balance.unpaid_invoices_amount ?? 0)} فاکتور تسویه‌نشده ثبت
                شده است؛ پیش از مسدودشدن خریدها نسبت به تسویه اقدام کنید.
              </span>
            )}
          </StatusBanner>
        )}

      <div
        className="stats my-5 grid grid-cols-1 items-stretch gap-3 min-[480px]:grid-cols-2 sm:gap-4 xl:grid-cols-4"
        aria-busy={loading}
      >
        {loading && (
          <span role="status" className="sr-only">
            در حال دریافت وضعیت…
          </span>
        )}
        {[0, 1, 2, 3].map((index) => (
          <div
            className="grid min-h-[144px] min-w-0 items-stretch"
            key={index}
          >
            <AnimatePresence initial={false}>
              {loading && !data ? (
                <m.div
                  key="skeleton"
                  className="metric-card skeleton col-start-1 row-start-1 flex h-full min-h-[144px] min-w-0 flex-col justify-between gap-2 rounded-panel border border-border bg-surface p-4 sm:p-4.5"
                  aria-hidden="true"
                  initial={reducedMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.14 }}
                >
                  <span className="block h-3 w-[65%] rounded bg-surface-secondary" />
                  <strong className="block h-7 w-[40%] rounded bg-surface-secondary" />
                  <span className="block h-3 w-[75%] rounded bg-surface-secondary" />
                </m.div>
              ) : data ? (
                <m.div
                  key="metric"
                  className="col-start-1 row-start-1 h-full min-w-0"
                >
                  {metricCards[index]}
                </m.div>
              ) : null}
            </AnimatePresence>
          </div>
        ))}
      </div>

      <div className="dashboard-grid mb-5 grid min-w-0 grid-cols-1 items-stretch gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <m.section
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: reducedMotion ? 0 : 0.18 }}
          className="panel chart-panel min-h-[480px] min-w-0"
          aria-labelledby="growth-title"
          aria-busy={loading}
          data-motion-section="chart"
        >
          <header className="panel-heading mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id="growth-title"
                className="m-0 text-base font-semibold text-foreground"
              >
                روند ثبت روزانه
              </h2>
              <p className="mt-1 mb-0 text-xs text-muted">
                {data
                  ? `${shortDate.format(asDate(data.period.start_date))} تا ${shortDate.format(asDate(data.period.end_date))}، به وقت تهران`
                  : "تعداد ثبت‌های جدید در نکسورا"}
              </p>
            </div>
            <AnimatedSelect
              name="days"
              label="بازهٔ زمانی گزارش"
              value={String(days)}
              onChange={(value) => setDays(Number(value) as 7 | 30 | 90)}
              options={[
                { value: "7", label: "۷ روز گذشته" },
                { value: "30", label: "۳۰ روز گذشته" },
                { value: "90", label: "۹۰ روز گذشته" },
              ]}
              className="min-w-0 sm:min-w-[136px]"
            />
          </header>
          <AnimatePresence initial={false} mode="wait">
            {loading ? (
              <m.div
                key="chart-loading"
                data-chart-state="loading"
                className="chart-loading skeleton flex min-h-[340px] flex-col justify-evenly gap-6"
                aria-hidden="true"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.14 }}
              >
                <span className="block h-3 w-full rounded bg-surface-secondary" />
                <span className="block h-3 w-full rounded bg-surface-secondary" />
                <span className="block h-3 w-full rounded bg-surface-secondary" />
              </m.div>
            ) : data ? (
              <m.div
                key={`chart-${days}`}
                data-chart-state="data"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.18 }}
              >
                <GrowthChart
                  data={data}
                  admin={admin}
                  openRecords={openRecords}
                />
              </m.div>
            ) : (
              <m.div
                key="chart-error"
                data-chart-state="error"
                className="chart-empty grid min-h-[210px] content-center justify-items-center rounded-control border border-dashed border-border-strong bg-surface-tertiary p-6 text-center text-muted"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.14 }}
              >
                <strong className="text-sm font-semibold text-foreground">
                  گزارش دریافت نشد
                </strong>
                <span className="mt-1.5 text-xs">
                  از «تلاش دوباره» استفاده کنید.
                </span>
              </m.div>
            )}
          </AnimatePresence>
        </m.section>

        <section
          className="panel status-panel flex min-w-0 flex-col"
          aria-labelledby="services-title"
        >
          <header className="panel-heading mb-4 flex items-start justify-between gap-3">
            <div>
              <h2
                id="services-title"
                className="m-0 text-base font-semibold text-foreground"
              >
                وضعیت سرویس‌ها
              </h2>
              <p className="mt-1 mb-0 text-xs text-muted">
                خط اتصال و دسترسی فعلی
              </p>
            </div>
            <span className="grid size-8 place-items-center rounded-control bg-surface-secondary text-muted">
              <Activity size={17} aria-hidden="true" />
            </span>
          </header>

          <ul className="status-list relative m-0 grid list-none gap-2.5 p-0">
            {pipelineStations.map((station, idx) => (
              <li
                key={station.label}
                className="relative flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3 py-2.5"
              >
                <span className="status-label inline-flex items-center gap-2.5 text-[13px] font-medium text-foreground">
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-md border ${station.nodeClass}`}
                    aria-hidden="true"
                  >
                    {station.icon}
                  </span>
                  {station.label}
                </span>
                <span
                  className={`status-value inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11.5px] font-medium ${
                    station.tone === "ready"
                      ? "ready bg-success-soft text-success"
                      : station.tone === "error"
                        ? "bg-danger-soft text-danger"
                        : station.tone === "pending"
                          ? "pending bg-warning-soft text-warning"
                          : "neutral bg-surface-secondary text-muted"
                  }`}
                >
                  {station.tone === "ready" && <StatusPulse active={Boolean(data)} />}
                  {station.status}
                </span>
                {idx < pipelineStations.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute start-[25px] -bottom-2.5 h-2.5 w-px bg-border-strong"
                  />
                )}
              </li>
            ))}
          </ul>

          <div className="mt-auto grid gap-3 border-t border-border pt-4">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
                <span className="block text-[11px] text-muted">ساختار داده</span>
                <strong className="mt-0.5 block font-semibold text-foreground">
                  ایزولهٔ محلی
                </strong>
              </div>
              <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
                <span className="block text-[11px] text-muted">دامنهٔ نشست</span>
                <strong className="mt-0.5 block font-semibold text-foreground">
                  {admin ? "مدیریت سامانه" : "نمایندگی مستقل"}
                </strong>
              </div>
            </div>
            <p className="service-note m-0 text-xs leading-[1.8] text-muted">
              {data?.connectix.available
                ? "اتصال سرور مرکزی برقرار است؛ کیف پول، سفارش‌ها، تعرفه‌ها و ربات به‌صورت زنده همگام‌سازی می‌شوند."
                : "آمار این صفحه مربوط به پرونده‌های ثبت‌شده در نکسورا است."}
            </p>
          </div>
        </section>
      </div>

      <div className="dashboard-grid recent-grid mb-5 grid min-w-0 grid-cols-1 items-stretch gap-5 min-[1200px]:grid-cols-[minmax(0,1fr)_minmax(330px,0.48fr)]">
        <section
          className="panel recent-panel min-h-[260px] min-w-0"
          aria-labelledby="recent-title"
          aria-busy={loading}
        >
          <header className="panel-heading mb-4 flex items-start justify-between gap-3">
            <div>
              <h2
                id="recent-title"
                className="m-0 text-base font-semibold text-foreground"
              >
                {admin ? "آخرین نمایندگان" : "آخرین مشتریان"}
              </h2>
              <p className="mt-1 mb-0 text-xs text-muted">۵ پروندهٔ اخیر</p>
            </div>
            <button className="text-button" onClick={openRecords}>
              مشاهدهٔ همه
              <ArrowUpLeft size={16} aria-hidden="true" />
            </button>
          </header>

          <AnimatePresence initial={false}>
            {loading && !data ? (
              <m.div
                key="records-loading"
                className="chart-loading skeleton flex min-h-[180px] flex-col justify-evenly gap-4"
                aria-hidden="true"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.14 }}
              >
                <span className="block h-3 w-full rounded bg-surface-secondary" />
                <span className="block h-3 w-full rounded bg-surface-secondary" />
                <span className="block h-3 w-full rounded bg-surface-secondary" />
              </m.div>
            ) : data?.recent_records.length ? (
              <m.div
                key="records-table"
                className="recent-table-scroll overflow-x-auto"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
              >
                <table className="recent-table w-full" role="table">
                  <thead>
                    <tr>
                      <th scope="col">
                        {admin ? "نام نماینده" : "نام مشتری"}
                      </th>
                      <th scope="col">وضعیت</th>
                      {admin && <th scope="col">سقف مشتریان</th>}
                      <th scope="col">تاریخ ثبت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent_records.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <span className="record-name flex min-w-0 items-center gap-3 font-medium">
                            <span
                              className="record-avatar grid size-8 shrink-0 place-items-center rounded-md border border-accent-border bg-accent-soft text-xs font-bold text-accent-ink"
                              aria-hidden="true"
                            >
                              {item.name.charAt(0)}
                            </span>
                            <bdi className="truncate">{item.name}</bdi>
                          </span>
                        </td>
                        <td>
                          <span className="mobile-label" aria-hidden="true">
                            وضعیت
                          </span>
                          <span className={`badge ${item.status}`}>
                            {statusLabel[item.status] ?? item.status}
                          </span>
                        </td>
                        {admin && (
                          <td className="tabular-nums">
                            <span className="mobile-label" aria-hidden="true">
                              سقف مشتریان
                            </span>
                            {digits((item as Reseller).max_customers)}
                          </td>
                        )}
                        <td>
                          <span className="mobile-label" aria-hidden="true">
                            تاریخ ثبت
                          </span>
                          <time
                            className="text-xs text-muted tabular-nums"
                            dateTime={item.created_at}
                          >
                            {shortDate.format(asDate(item.created_at))}
                          </time>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </m.div>
            ) : (
              <m.div
                key="records-empty"
                className="compact-empty grid min-h-[160px] content-center justify-items-center rounded-control border border-dashed border-border-strong bg-surface-tertiary p-5 text-center"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.14 }}
              >
                <Users
                  size={24}
                  className="mb-2.5 text-muted"
                  aria-hidden="true"
                />
                <strong className="text-sm font-semibold text-foreground">
                  {data ? "هنوز پرونده‌ای ثبت نشده" : "فهرست دریافت نشد"}
                </strong>
                <p className="mt-1 mb-0 text-xs text-muted">
                  {data
                    ? `از بخش مدیریت، ${admin ? "نماینده" : "مشتری"} ثبت کنید.`
                    : "پس از دریافت گزارش، پرونده‌های اخیر اینجا نمایش داده می‌شوند."}
                </p>
              </m.div>
            )}
          </AnimatePresence>
        </section>

        {admin ? (
          <section
            className="panel activity-panel flex min-w-0 flex-col"
            aria-labelledby="activity-title"
          >
            <header className="panel-heading mb-4 flex items-start justify-between gap-3">
              <h2
                id="activity-title"
                className="m-0 text-base font-semibold text-foreground"
              >
                فعالیت‌های اخیر
              </h2>
              <button
                className="text-button"
                onClick={() => navigate("audit")}
              >
                همهٔ رویدادها
              </button>
            </header>
            {data?.recent_activities?.length ? (
              <ul className="recent-activity relative m-0 grid list-none gap-2.5 p-0">
                {data.recent_activities.map((row, idx) => {
                  const visual = auditVisual(row.action);
                  return (
                    <li
                      key={row.id}
                      className="relative flex items-center gap-3 rounded-control border border-border bg-surface-tertiary px-3 py-2.5"
                    >
                      <span
                        className={`activity-icon grid size-8 shrink-0 place-items-center rounded-md border ${visual.tone}`}
                        aria-hidden="true"
                      >
                        {visual.icon}
                      </span>
                      <div className="min-w-0">
                        <span className="block truncate text-[13px] font-medium text-foreground">
                          {auditLabels[row.action] ?? row.action}
                        </span>
                        <time
                          className="block text-[11.5px] text-muted tabular-nums"
                          dateTime={row.created_at}
                        >
                          {eventDate.format(asDate(row.created_at))}
                        </time>
                      </div>
                      {idx < (data.recent_activities?.length ?? 0) - 1 && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute start-[27px] -bottom-2.5 h-2.5 w-px bg-border-strong"
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="m-0 text-xs text-muted">
                {loading
                  ? "در حال دریافت رویدادها…"
                  : data
                    ? "هنوز رویدادی ثبت نشده است."
                    : "رویدادها دریافت نشدند."}
              </p>
            )}
          </section>
        ) : (
          <section
            className={`panel flex min-w-0 flex-col ${
              data?.connectix.available && data.connectix.enabled_plans?.length
                ? ""
                : "border-dashed border-border-strong bg-surface-tertiary"
            }`}
            aria-labelledby="subscription-title"
          >
            {data?.connectix.available && data.connectix.enabled_plans?.length ? (
              <>
                <header className="mb-4 flex items-center justify-between gap-3">
                  <h2
                    id="subscription-title"
                    className="m-0 text-base font-semibold text-foreground"
                  >
                    طرح‌های مجاز فروش
                  </h2>
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-success-soft px-2 py-0.5 text-[11.5px] font-medium text-success">
                    <StatusPulse active />
                    {digits(data.connectix.enabled_plans.length)} طرح فعال
                  </span>
                </header>
                <ul className="m-0 grid list-none gap-2 overflow-auto p-0" style={{ maxHeight: 320 }}>
                  {data.connectix.enabled_plans.map((plan, idx) => (
                    <li
                      key={`${plan.title}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-tertiary px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold ${
                            plan.type === "Premium"
                              ? "bg-accent-soft text-accent-ink"
                              : "bg-surface-secondary text-muted"
                          }`}
                        >
                          {plan.type === "Premium"
                            ? "ویژه"
                            : plan.type === "Free"
                              ? "رایگان"
                              : plan.type || "طرح"}
                        </span>
                        <strong className="truncate text-[13px] font-medium text-foreground">
                          {plan.title}
                        </strong>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted">
                        <span className="font-semibold text-foreground tabular-nums">
                          {digits(plan.sell_price)}{" "}
                          <small className="font-normal text-muted">تومان</small>
                        </span>
                        {(plan.profit_toman ?? 0) > 0 && (
                          <span className="rounded bg-success-soft px-1.5 py-0.5 text-[11px] font-medium text-success tabular-nums">
                            سود {digits(plan.profit_toman ?? 0)}
                          </span>
                        )}
                        <span>
                          {plan.traffic_amount === "Unlimited" || plan.traffic_amount === null
                            ? "نامحدود"
                            : `${digits(Number(plan.traffic_amount))} گیگابایت`}
                        </span>
                        <span>{plan.full_period_text}</span>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="service-note mt-auto mb-0 border-t border-border pt-4 text-xs leading-[1.8] text-muted">
                  برای تغییر قیمت فروش و مشاهدهٔ سود هر طرح به بخش «طرح‌ها» مراجعه کنید.
                </p>
              </>
            ) : (
              <>
                <header className="mb-4 flex items-center justify-between gap-3">
                  <h2
                    id="subscription-title"
                    className="m-0 text-base font-semibold text-foreground"
                  >
                    اشتراک‌ها و طرح‌ها
                  </h2>
                  <Lock size={16} className="text-muted" aria-hidden="true" />
                </header>
                <dl className="availability-list my-0 grid gap-2.5">
                  <div className="flex items-center justify-between gap-3 rounded-control border border-border bg-surface px-3 py-2.5">
                    <dt className="text-xs text-muted">اشتراک‌های منقضی‌شده</dt>
                    <dd className="m-0 text-xs font-medium text-muted">ناموجود</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-control border border-border bg-surface px-3 py-2.5">
                    <dt className="text-xs text-muted">طرح‌های قابل خرید</dt>
                    <dd className="m-0 text-xs font-medium text-muted">ناموجود</dd>
                  </div>
                </dl>
                <p className="service-note mt-auto mb-0 border-t border-border pt-4 text-xs leading-[1.85] text-muted">
                  پس از برقراری اتصال سرور مرکزی، اطلاعات واقعی اشتراک‌ها و طرح‌های مجاز نمایش داده می‌شود.
                </p>
              </>
            )}
          </section>
        )}
      </div>

      <section
        className={`panel finance-panel min-w-0 p-4 sm:p-5 ${
          data?.subscriptions ? "" : "border-dashed border-border-strong bg-surface-tertiary"
        }`}
        aria-labelledby="finance-title"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            {data?.subscriptions ? (
              <CircleDollarSign size={16} className="shrink-0 text-accent-ink" aria-hidden="true" />
            ) : (
              <Lock size={15} className="shrink-0 text-muted" aria-hidden="true" />
            )}
            <h2
              id="finance-title"
              className="m-0 text-sm font-semibold text-foreground"
            >
              فروش و سفارش‌های سرویس
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <button className="text-button text-xs" onClick={() => navigate("reports")}>
              گزارش مالی
              <ArrowUpLeft size={14} aria-hidden="true" />
            </button>
            <button className="text-button text-xs" onClick={() => navigate("orders")}>
              مشاهدهٔ سفارش‌ها
              <ArrowUpLeft size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <dl className="availability-list my-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="flex flex-col gap-0.5 rounded-control border border-border bg-surface-tertiary px-3 py-2">
            <dt className="text-[11.5px] text-muted">{admin ? "مجموع فروش عمده" : "هزینهٔ خریدها"}</dt>
            <dd className="m-0 text-xs font-semibold text-foreground tabular-nums">
              {data?.subscriptions ? toman(data.subscriptions.total_sales_toman) : "ناموجود"}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 rounded-control border border-border bg-surface-tertiary px-3 py-2">
            <dt className="text-[11.5px] text-muted">{admin ? "سود ناخالص شبکه" : "سود ناخالص شما"}</dt>
            <dd className="m-0 text-xs font-semibold text-success tabular-nums">
              {data?.financial_summary ? toman(data.financial_summary.total_profit_toman) : "ناموجود"}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 rounded-control border border-border bg-surface-tertiary px-3 py-2">
            <dt className="text-[11.5px] text-muted">سفارش‌های موفق / نامشخص</dt>
            <dd className="m-0 text-xs font-semibold text-foreground tabular-nums">
              {data?.subscriptions
                ? `${digits(data.subscriptions.succeeded_orders)} / ${digits(data.subscriptions.unknown_orders)}`
                : "ناموجود"}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 rounded-control border border-border bg-surface-tertiary px-3 py-2">
            <dt className="text-[11.5px] text-muted">اشتراک‌های متصل</dt>
            <dd className="m-0 text-xs font-semibold text-foreground tabular-nums">
              {data?.subscriptions ? digits(data.subscriptions.linked_customers) : "ناموجود"}
            </dd>
          </div>
        </dl>

        <p className="m-0 text-xs text-muted">
          تمام مبالغ به تومان از دفترکل دوطرفه و اسناد قطعی سفارش‌ها محاسبه می‌شوند.
        </p>
      </section>
    </section>
  );
}
