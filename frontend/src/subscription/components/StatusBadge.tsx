import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, Sparkles } from "lucide-react";
import type { SubscriptionStatus } from "../types";
import { statusMeta } from "../utils/format";

export function StatusBadge({
  status,
  compact = false,
}: {
  status: SubscriptionStatus;
  compact?: boolean;
}) {
  const meta = statusMeta(status);
  const toneVar =
    meta.tone === "ok"
      ? "var(--sub-ok)"
      : meta.tone === "info"
        ? "var(--sub-info)"
        : meta.tone === "warn"
          ? "var(--sub-warn)"
          : meta.tone === "danger"
            ? "var(--sub-danger)"
            : "var(--sub-muted)";

  const Icon =
    status === "active"
      ? CheckCircle2
      : status === "ready"
        ? Sparkles
        : status === "warning"
          ? AlertTriangle
          : status === "expired"
            ? ShieldAlert
            : Clock;

  return (
    <span
      role="status"
      data-status={status}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border font-semibold ${
        compact ? "px-2.5 py-1 text-[11.5px]" : "px-3 py-1.5 text-xs"
      }`}
      style={{
        color: toneVar,
        borderColor: `color-mix(in srgb, ${toneVar} 38%, transparent)`,
        background: `color-mix(in srgb, ${toneVar} 13%, var(--sub-surface-solid))`,
      }}
    >
      <Icon size={compact ? 13 : 14} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{meta.label}</span>
    </span>
  );
}
