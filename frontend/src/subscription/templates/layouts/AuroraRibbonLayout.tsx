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
      {/* Immersive Atmospheric Aurora Panorama melting directly into Brand Bar */}
      <header className="sub-surface relative overflow-hidden">
        <SceneStage
          template="aurora-ribbon"
          status={data.status}
          remainingPercent={data.traffic.remaining_percent}
          className="!rounded-none"
        />
        <div
          className="relative -mt-14 flex flex-wrap items-end justify-between gap-3 px-4 pt-10 pb-4 sm:px-6 sm:pb-5"
          style={{
            background:
              "linear-gradient(180deg, rgba(4, 13, 23, 0) 0%, rgba(7, 20, 35, 0.88) 46%, rgba(9, 23, 39, 0.96) 100%)",
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border backdrop-blur-md"
              style={{
                background: "var(--sub-accent-soft)",
                borderColor: "var(--sub-accent-border)",
                color: "var(--sub-accent)",
              }}
              aria-hidden="true"
            >
              <Waves size={20} />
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

      {/* Balanced Dual-Column Atmospheric Glass Split */}
      <main className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
        <div className="sub-surface p-4 sm:p-6">
          <TrafficTelemetry data={data} layout="strip" />
        </div>
        <div className="sub-surface p-4 sm:p-6">
          <ConnectHub data={data} onOpenQr={onOpenQr} compactGrid />
        </div>
      </main>

      <SupportFooter data={data} />
    </div>
  );
}
