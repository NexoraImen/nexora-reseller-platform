import { Waves } from "lucide-react";
import type { SubscriptionPageData } from "../../types";
import { statusMeta } from "../../utils/format";
import { ConnectHub } from "../../components/ConnectHub";
import { StatusBadge } from "../../components/StatusBadge";
import { SupportFooter } from "../../components/SupportFooter";
import { TrafficTelemetry } from "../../components/TrafficTelemetry";
import { SceneStage } from "../../three/SceneStage";

export function AuroraRibbonLayout({
  data,
  onOpenQr,
}: {
  data: SubscriptionPageData;
  onOpenQr: () => void;
}) {
  const meta = statusMeta(data.status);
  return (
    <div className="sub-container space-y-4">
      {/* Panoramic Atmospheric Aurora Hero */}
      <header className="sub-surface relative overflow-hidden">
        <SceneStage
          template="aurora-ribbon"
          status={data.status}
          remainingPercent={data.traffic.remaining_percent}
          className="!rounded-none"
        />
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3.5 sm:px-6"
          style={{
            borderColor: "var(--sub-border)",
            background: "var(--sub-surface)",
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                background: "var(--sub-accent-soft)",
                borderColor: "var(--sub-accent-border)",
                color: "var(--sub-accent)",
              }}
              aria-hidden="true"
            >
              <Waves size={19} />
            </span>
            <div className="min-w-0">
              <h1 className="sub-brand-title m-0 truncate">{data.brand}</h1>
              <p className="m-0 mt-0.5 truncate text-xs" style={{ color: "var(--sub-muted)" }}>
                {meta.summary}
              </p>
            </div>
          </div>
          <StatusBadge status={data.status} />
        </div>
      </header>

      {/* Balanced Dual-Column Split on Tablet & Desktop */}
      <main className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
        <div className="sub-surface p-4 sm:p-5">
          <TrafficTelemetry data={data} layout="strip" />
        </div>
        <div className="sub-surface p-4 sm:p-5">
          <ConnectHub data={data} onOpenQr={onOpenQr} />
        </div>
      </main>

      <SupportFooter data={data} />
    </div>
  );
}
