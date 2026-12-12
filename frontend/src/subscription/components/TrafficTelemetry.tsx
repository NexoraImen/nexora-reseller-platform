import { Calendar, Gauge, HardDrive, Layers, Users } from "lucide-react";
import type { SubscriptionPageData } from "../types";
import {
  faDigits,
  formatGb,
  formatGbShort,
  formatPersianDate,
  formatPersianDateCompact,
} from "../utils/format";

export function TrafficTelemetry({
  data,
  layout = "ledger",
}: {
  data: SubscriptionPageData;
  layout?: "ledger" | "strip" | "hud" | "clean" | "vip";
}) {
  const { traffic, time, plan, status } = data;
  const barColor =
    status === "expired"
      ? "var(--sub-danger)"
      : status === "warning"
        ? "var(--sub-warn)"
        : status === "ready"
          ? "var(--sub-info)"
          : "var(--sub-accent)";

  const pctValue = traffic.is_unlimited
    ? 100
    : traffic.remaining_percent !== null
      ? Math.max(0, Math.min(100, traffic.remaining_percent))
      : 0;

  const remainingShort = traffic.is_unlimited
    ? { num: "نامحدود", unit: "ترافیک آزاد" }
    : formatGbShort(traffic.remaining_gb);

  const daysText =
    time.days_remaining === null
      ? "نامشخص"
      : time.days_remaining === 0
        ? "پایان اعتبار"
        : `${faDigits(time.days_remaining)} روز`;

  const ringR = 22;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = ringCirc * (1 - (traffic.remaining_percent === null && !traffic.is_unlimited ? 0 : pctValue) / 100);

  const rows = [
    {
      id: "used",
      label: "حجم مصرف‌شده",
      value: formatGb(traffic.used_gb),
      icon: HardDrive,
    },
    {
      id: "total",
      label: "کل حجم مجاز",
      value: traffic.is_unlimited ? "نامحدود" : formatGb(traffic.total_gb),
      icon: Gauge,
    },
    {
      id: "expiry",
      label: "تاریخ انقضا",
      value: layout === "hud" ? formatPersianDateCompact(time.expire_at) : formatPersianDate(time.expire_at),
      icon: Calendar,
    },
    {
      id: "plan",
      label: "طرح فعال",
      value: plan.title || "نامشخص",
      icon: Layers,
    },
    ...(plan.count_of_devices
      ? [
          {
            id: "devices",
            label: "تعداد دستگاه مجاز",
            value: `${faDigits(plan.count_of_devices)} دستگاه`,
            icon: Users,
          },
        ]
      : []),
  ];

  const segments = 20;
  const litSegments = Math.round(((traffic.remaining_percent === null && !traffic.is_unlimited ? 0 : pctValue) / 100) * segments);

  return (
    <section aria-label="اطلاعات حجم و اعتبار اشتراک" className="min-w-0 space-y-4">
      {/* Editorial Hero Metric Row + Circular Precision Gauge */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          {/* Precision SVG Circular Percentage Gauge */}
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
            <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90" aria-hidden="true">
              <circle
                cx="28"
                cy="28"
                r={ringR}
                fill="none"
                stroke="var(--sub-border-strong)"
                strokeWidth="3.5"
              />
              <circle
                cx="28"
                cy="28"
                r={ringR}
                fill="none"
                stroke={barColor}
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                style={{ transition: "stroke-dashoffset 0.55s cubic-bezier(0.16,1,0.3,1)" }}
              />
            </svg>
            <span className="absolute text-[11px] font-extrabold tabular-nums">
              {traffic.is_unlimited
                ? "∞"
                : traffic.remaining_percent !== null
                  ? `${faDigits(Math.round(pctValue))}٪`
                  : "—"}
            </span>
          </div>

          <div className="min-w-0">
            <div className="text-xs font-medium" style={{ color: "var(--sub-muted)" }}>
              حجم باقی‌مانده
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5 tabular-nums">
              <span className="sub-hero-metric" data-testid="remaining-traffic">
                {remainingShort.num}
              </span>
              {remainingShort.unit && (
                <span className="text-xs font-semibold sm:text-sm" style={{ color: "var(--sub-muted)" }}>
                  {remainingShort.unit}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="min-w-0 text-end tabular-nums">
          <div className="text-xs font-medium" style={{ color: "var(--sub-muted)" }}>
            زمان باقی‌مانده
          </div>
          <div
            className="mt-0.5 text-xl font-extrabold sm:text-2xl"
            data-testid="days-remaining"
            style={{ color: time.days_remaining === 0 ? "var(--sub-danger)" : "var(--sub-text)" }}
          >
            {daysText}
          </div>
        </div>
      </div>

      {/* Template-Tailored Progress Gauge: Segmented LED for Cyber HUD, Luminous Bar for others */}
      <div className="space-y-2">
        {layout === "hud" ? (
          <div
            className="grid grid-cols-20 gap-1"
            role="progressbar"
            aria-label="درصد حجم باقی‌مانده"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pctValue)}
          >
            {Array.from({ length: segments }, (_, i) => (
              <span
                key={i}
                className="h-2.5 rounded-[3px] transition-opacity duration-300"
                style={{
                  background: i < litSegments ? barColor : "var(--sub-surface-soft)",
                  opacity: i < litSegments ? 1 : 0.65,
                }}
              />
            ))}
          </div>
        ) : (
          <div
            className="relative h-2.5 w-full overflow-hidden rounded-full"
            style={{ background: "var(--sub-surface-soft)" }}
            role="progressbar"
            aria-label="درصد حجم باقی‌مانده"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pctValue)}
          >
            <div
              className="h-full rounded-full transition-[width] duration-500"
              style={{
                width: `${traffic.remaining_percent === null && !traffic.is_unlimited ? 0 : pctValue}%`,
                background: barColor,
                boxShadow: `0 0 14px ${barColor}`,
              }}
            />
          </div>
        )}

        <div
          className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
          style={{ color: "var(--sub-muted)" }}
        >
          <span>
            {traffic.is_unlimited
              ? "حجم بدون محدودیت فعال است"
              : traffic.remaining_percent !== null
                ? `${faDigits(Math.round(pctValue))}٪ از سهمیهٔ کل باقی مانده`
                : "وضعیت مصرف در دسترس نیست"}
          </span>
          {time.expire_at && <span>انقضا: {formatPersianDateCompact(time.expire_at)}</span>}
        </div>
      </div>

      {/* Clean Hairline Editorial Ledger (zero nested-card clutter) */}
      <dl className="sub-ledger-grid m-0">
        {rows.map((row, idx) => {
          const Icon = row.icon;
          const isOrphanLast = rows.length % 2 === 1 && idx === rows.length - 1;
          return (
            <div
              key={row.id}
              className={`sub-ledger-cell ${isOrphanLast ? "min-[480px]:col-span-2" : ""}`}
            >
              <dt className="flex min-w-0 items-center gap-2 text-xs font-medium" style={{ color: "var(--sub-muted)" }}>
                <Icon size={14} className="shrink-0" style={{ color: "var(--sub-accent)" }} aria-hidden="true" />
                <span className="truncate">{row.label}</span>
              </dt>
              <dd
                className="m-0 min-w-0 truncate text-end text-[13px] font-bold tabular-nums sm:text-sm"
                style={{ color: "var(--sub-text)" }}
              >
                {row.value}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
