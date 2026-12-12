import { Shield } from "lucide-react";
import type { SubscriptionPageData } from "../../types";
import { faDigits, statusMeta } from "../../utils/format";
import { ConnectHub } from "../../components/ConnectHub";
import { StatusBadge } from "../../components/StatusBadge";
import { SupportFooter } from "../../components/SupportFooter";
import { TrafficTelemetry } from "../../components/TrafficTelemetry";
import { SceneStage } from "../../three/SceneStage";

export function ObsidianOrbLayout({
  data,
  onOpenQr,
}: {
  data: SubscriptionPageData;
  onOpenQr: () => void;
}) {
  const meta = statusMeta(data.status);
  const pctLabel = data.traffic.is_unlimited
    ? "ترافیک نامحدود"
    : data.traffic.remaining_percent !== null
      ? `${faDigits(Math.round(data.traffic.remaining_percent))}٪ باقی‌مانده`
      : "سرویس اختصاصی";

  return (
    <div className="sub-container space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
            style={{
              background: "var(--sub-surface-solid)",
              borderColor: "var(--sub-accent-border)",
              color: "var(--sub-accent)",
            }}
            aria-hidden="true"
          >
            <Shield size={19} />
          </div>
          <div className="min-w-0">
            <h1 className="sub-brand-title m-0 truncate">{data.brand}</h1>
            <p className="m-0 mt-0.5 truncate text-xs" style={{ color: "var(--sub-muted)" }}>
              {meta.summary}
            </p>
          </div>
        </div>
        <StatusBadge status={data.status} />
      </header>

      <main className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        {/* Seamless 3D Obsidian Showcase + Floating Glass HUD Pill + Desktop Quick QR */}
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:col-span-5">
          <div className="sub-surface relative overflow-hidden">
            <SceneStage
              template="obsidian-orb"
              status={data.status}
              remainingPercent={data.traffic.remaining_percent}
              tall
              className="!rounded-none"
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-4 py-3 text-xs"
              style={{
                background:
                  "linear-gradient(180deg, transparent 0%, rgba(5, 8, 13, 0.88) 100%)",
              }}
            >
              <span className="truncate font-semibold" style={{ color: "var(--sub-text)" }}>
                {data.plan.title || data.brand}
              </span>
              <span
                className="shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums"
                style={{
                  background: "var(--sub-accent-soft)",
                  borderColor: "var(--sub-accent-border)",
                  color: "var(--sub-accent)",
                }}
              >
                {pctLabel}
              </span>
            </div>
          </div>

          {data.qr_svg_data_uri && (
            <div className="sub-surface hidden items-center justify-between gap-4 p-4 lg:flex">
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-bold">اسکن سریع روی گوشی</div>
                <p className="m-0 text-xs leading-6" style={{ color: "var(--sub-muted)" }}>
                  برای انتقال سریع اشتراک به گوشی دوم، این کد QR را با اپلیکیشن V2Ray اسکن کنید.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenQr}
                className="shrink-0 cursor-pointer rounded-xl border-0 bg-white p-2 shadow-sm transition-transform hover:scale-105"
                aria-label="بزرگ‌نمایی کد QR اشتراک"
              >
                <img
                  src={data.qr_svg_data_uri}
                  alt={`کد QR اشتراک ${data.brand}`}
                  className="block h-24 w-24"
                />
              </button>
            </div>
          )}
        </div>

        {/* Core Subscription Ledger & Actions */}
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:col-span-7">
          <div className="sub-surface p-4 sm:p-6">
            <TrafficTelemetry data={data} layout="ledger" />
          </div>
          <div className="sub-surface p-4 sm:p-6">
            <ConnectHub data={data} onOpenQr={onOpenQr} />
          </div>
        </div>
      </main>

      <SupportFooter data={data} />
    </div>
  );
}
