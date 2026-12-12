import { Diamond } from "lucide-react";
import type { SubscriptionPageData } from "../../types";
import { statusMeta } from "../../utils/format";
import { ConnectHub } from "../../components/ConnectHub";
import { StatusBadge } from "../../components/StatusBadge";
import { SupportFooter } from "../../components/SupportFooter";
import { TrafficTelemetry } from "../../components/TrafficTelemetry";
import { SceneStage } from "../../three/SceneStage";

export function PorcelainPrismLayout({
  data,
  onOpenQr,
}: {
  data: SubscriptionPageData;
  onOpenQr: () => void;
}) {
  const meta = statusMeta(data.status);
  return (
    <div className="sub-container space-y-5">
      {/* Airy Daylight Header */}
      <header
        className="flex flex-wrap items-center justify-between gap-3 border-b pb-4"
        style={{ borderColor: "var(--sub-border)" }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border bg-white"
            style={{
              borderColor: "var(--sub-border-strong)",
              color: "var(--sub-accent)",
            }}
            aria-hidden="true"
          >
            <Diamond size={18} />
          </span>
          <div className="min-w-0">
            <h1 className="sub-brand-title m-0 truncate">{data.brand}</h1>
            <p className="m-0 mt-0.5 truncate text-xs" style={{ color: "var(--sub-muted)" }}>
              {meta.summary}
            </p>
          </div>
        </div>
        <StatusBadge status={data.status} />
      </header>

      {/* Architectural Daylight Showcase: Telemetry + Crystal Prism side by side */}
      <main className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        <div className="sub-surface flex flex-col justify-between p-4 sm:p-6 lg:col-span-7">
          <TrafficTelemetry data={data} layout="clean" />
        </div>

        <div className="sub-surface flex flex-col justify-center overflow-hidden p-2.5 lg:col-span-5">
          <SceneStage
            template="porcelain-prism"
            status={data.status}
            remainingPercent={data.traffic.remaining_percent}
            tall
          />
        </div>

        <div className="sub-surface p-4 sm:p-6 lg:col-span-12">
          <ConnectHub data={data} onOpenQr={onOpenQr} />
        </div>
      </main>

      <SupportFooter data={data} />
    </div>
  );
}
