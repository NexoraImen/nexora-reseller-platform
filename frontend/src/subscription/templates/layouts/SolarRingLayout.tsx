import { Compass } from "lucide-react";
import type { SubscriptionPageData } from "../../types";
import { statusMeta } from "../../utils/format";
import { ConnectHub } from "../../components/ConnectHub";
import { StatusBadge } from "../../components/StatusBadge";
import { SupportFooter } from "../../components/SupportFooter";
import { TrafficTelemetry } from "../../components/TrafficTelemetry";
import { SceneStage } from "../../three/SceneStage";

export function SolarRingLayout({
  data,
  onOpenQr,
}: {
  data: SubscriptionPageData;
  onOpenQr: () => void;
}) {
  const meta = statusMeta(data.status);
  return (
    <div className="sub-container max-w-[980px] space-y-4">
      {/* Executive Black-Card VIP Pass with Brushed Gold Metallic Frame */}
      <section className="sub-surface sub-vip-frame overflow-hidden">
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 sm:px-7"
          style={{ borderColor: "var(--sub-border)" }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border"
              style={{
                background: "var(--sub-accent-soft)",
                borderColor: "var(--sub-accent-border)",
                color: "var(--sub-accent)",
              }}
              aria-hidden="true"
            >
              <Compass size={20} />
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

        <div className="grid min-w-0 grid-cols-1 gap-5 p-4 sm:p-7 lg:grid-cols-12 lg:items-center">
          <div className="overflow-hidden rounded-2xl lg:col-span-5">
            <SceneStage
              template="solar-ring"
              status={data.status}
              remainingPercent={data.traffic.remaining_percent}
              tall
              className="!rounded-none"
            />
          </div>
          <div className="min-w-0 lg:col-span-7">
            <TrafficTelemetry data={data} layout="vip" />
          </div>
        </div>
      </section>

      <main className="sub-surface p-5 sm:p-7">
        <ConnectHub data={data} onOpenQr={onOpenQr} />
      </main>

      <SupportFooter data={data} />
    </div>
  );
}
