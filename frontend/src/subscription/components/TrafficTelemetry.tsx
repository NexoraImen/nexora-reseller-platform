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

  const cells = [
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

  return (
    <section aria-label="اطلاعات حجم و اعتبار اشتراک" className="min-w-0 space-y-3.5">
      {/* Primary Prominent Readout */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium" style={{ color: "var(--sub-muted)" }}>
            حجم باقی‌مانده
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-2 tabular-nums">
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

        <div className="min-w-0 text-end tabular-nums">
          <div className="text-xs font-medium" style={{ color: "var(--sub-muted)" }}>
            زمان باقی‌مانده
          </div>
          <div
            className="mt-1 text-lg font-bold sm:text-xl"
            data-testid="days-remaining"
            style={{ color: time.days_remaining === 0 ? "var(--sub-danger)" : "var(--sub-text)" }}
          >
            {daysText}
          </div>
        </div>
      </div>

      {/* Progress Gauge */}
      <div className="space-y-1.5">
        <div
          className="h-2.5 w-full overflow-hidden rounded-full"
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
            }}
          />
        </div>
        <div
          className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
          style={{ color: "var(--sub-muted)" }}
        >
          <span>
            {traffic.is_unlimited
              ? "حجم بدون محدودیت"
              : traffic.remaining_percent !== null
                ? `${faDigits(Math.round(pctValue))}٪ حجم باقی‌مانده`
                : "وضعیت مصرف در دسترس نیست"}
          </span>
          {time.expire_at && <span>انقضا: {formatPersianDateCompact(time.expire_at)}</span>}
        </div>
      </div>

      {/* Structured Detail Matrix */}
      <dl
        className={`m-0 grid min-w-0 gap-2 ${
          layout === "hud"
            ? "grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-3"
            : "grid-cols-1 min-[360px]:grid-cols-2"
        }`}
      >
        {cells.map((cell, idx) => {
          const Icon = cell.icon;
          const isOrphanLast = cells.length % 2 === 1 && idx === cells.length - 1;
          const spanClass =
            layout === "hud"
              ? isOrphanLast
                ? "min-[380px]:col-span-2 lg:col-span-2"
                : ""
              : isOrphanLast
                ? "min-[360px]:col-span-2"
                : "";
          return (
            <div
              key={cell.id}
              className={`sub-surface-soft flex min-w-0 items-start gap-2.5 px-3 py-2.5 ${spanClass}`}
            >
              <span
                className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                style={{
                  background: "var(--sub-accent-soft)",
                  color: "var(--sub-accent)",
                }}
                aria-hidden="true"
              >
                <Icon size={14} />
              </span>
              <div className="min-w-0 flex-1">
                <dt className="text-[11.5px] font-medium" style={{ color: "var(--sub-muted)" }}>
                  {cell.label}
                </dt>
                <dd
                  className="m-0 mt-0.5 break-words text-[13px] font-bold tabular-nums sm:text-sm"
                  style={{ color: "var(--sub-text)" }}
                >
                  {cell.value}
                </dd>
              </div>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
