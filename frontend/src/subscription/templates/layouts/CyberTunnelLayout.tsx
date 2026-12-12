import { Activity } from "lucide-react";
import type { SubscriptionPageData } from "../../types";
import { statusMeta } from "../../utils/format";
import { ConnectHub } from "../../components/ConnectHub";
import { StatusBadge } from "../../components/StatusBadge";
import { SupportFooter } from "../../components/SupportFooter";
import { TrafficTelemetry } from "../../components/TrafficTelemetry";
import { SceneStage } from "../../three/SceneStage";

export function CyberTunnelLayout({
  data,
  onOpenQr,
}: {
  data: SubscriptionPageData;
  onOpenQr: () => void;
}) {
  const meta = statusMeta(data.status);
  return (
    <div className="sub-container space-y-3.5">
      {/* Precision Top Telemetry Strip */}
      <header className="sub-surface flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
            style={{
              background: "var(--sub-accent-soft)",
              borderColor: "var(--sub-accent-border)",
              color: "var(--sub-accent)",
            }}
            aria-hidden="true"
          >
            <Activity size={17} />
          </span>
          <div className="min-w-0">
            <h1 className="sub-brand-title m-0 truncate">{data.brand}</h1>
            <p className="m-0 truncate text-[11.5px]" style={{ color: "var(--sub-muted)" }}>
              {meta.summary}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.plan.title && (
            <span
              className="sub-surface-soft hidden px-2.5 py-1 text-[11.5px] font-semibold sm:inline-flex"
              style={{ color: "var(--sub-muted)" }}
            >
              {data.plan.title}
            </span>
          )}
          <StatusBadge status={data.status} compact />
        </div>
      </header>

      {/* Main Optical Tunnel + Telemetry HUD */}
      <main className="grid min-w-0 grid-cols-1 gap-3.5 lg:grid-cols-12">
        <div className="sub-surface p-4 sm:p-5 lg:col-span-7">
          <TrafficTelemetry data={data} layout="hud" />
        </div>

        <div className="sub-surface overflow-hidden p-1.5 lg:col-span-5">
          <SceneStage
            template="cyber-tunnel"
            status={data.status}
            remainingPercent={data.traffic.remaining_percent}
            tall
          />
        </div>

        <div className="sub-surface p-4 sm:p-5 lg:col-span-12">
          <ConnectHub data={data} onOpenQr={onOpenQr} />
        </div>
      </main>

      <SupportFooter data={data} />
    </div>
  );
}
