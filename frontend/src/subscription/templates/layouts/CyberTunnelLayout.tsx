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
      {/* Precision Fiber Telemetry Header */}
      <header className="sub-surface flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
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

      {/* Main Optical Tunnel + Segmented Telemetry HUD */}
      <main className="grid min-w-0 grid-cols-1 gap-3.5 lg:grid-cols-12 lg:items-stretch">
        <div className="sub-surface flex flex-col justify-center p-4 sm:p-6 lg:col-span-7">
          <TrafficTelemetry data={data} layout="hud" />
        </div>

        <div className="sub-surface relative overflow-hidden lg:col-span-5">
          <SceneStage
            template="cyber-tunnel"
            status={data.status}
            remainingPercent={data.traffic.remaining_percent}
            tall
            className="!rounded-none"
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between px-3.5 py-2 text-[11px]"
            style={{
              background: "linear-gradient(180deg, transparent, rgba(4,6,10,0.86))",
              color: "var(--sub-muted)",
              fontFamily: "var(--sub-mono)",
            }}
            dir="ltr"
          >
            <span>ENCRYPTED TUNNEL</span>
            <span
              style={{
                color:
                  data.status === "expired"
                    ? "#fb7185"
                    : data.status === "warning"
                      ? "#fbbf24"
                      : data.status === "unavailable"
                        ? "var(--sub-muted)"
                        : "var(--sub-accent)",
              }}
            >
              {data.status === "expired"
                ? "TLS 1.3 · EXPIRED"
                : data.status === "warning"
                  ? "TLS 1.3 · WARNING"
                  : data.status === "ready"
                    ? "TLS 1.3 · READY"
                    : data.status === "unavailable"
                      ? "TLS 1.3 · OFFLINE"
                      : "TLS 1.3 · ACTIVE"}
            </span>
          </div>
        </div>

        <div className="sub-surface p-4 sm:p-6 lg:col-span-12">
          <ConnectHub data={data} onOpenQr={onOpenQr} />
        </div>
      </main>

      <SupportFooter data={data} />
    </div>
  );
}
