import type { SubscriptionStatus, SubscriptionTemplateId } from "../types";

function statusAccent(template: SubscriptionTemplateId, status: SubscriptionStatus): string {
  if (status === "expired") return "#f43f5e";
  if (status === "warning") return "#f59e0b";
  if (status === "ready") return "#38bdf8";
  switch (template) {
    case "aurora-ribbon":
      return "#06b6d4";
    case "cyber-tunnel":
      return "#38bdf8";
    case "porcelain-prism":
      return "#0f766e";
    case "solar-ring":
      return "#e5a93c";
    default:
      return "#10b981";
  }
}

export function FallbackVisual({
  template,
  status,
  remainingPercent,
}: {
  template: SubscriptionTemplateId;
  status: SubscriptionStatus;
  remainingPercent: number | null;
}) {
  const accent = statusAccent(template, status);
  const pct = Math.max(4, Math.min(100, remainingPercent ?? 72));
  const circumference = 2 * Math.PI * 62;
  const dashOffset = circumference * (1 - pct / 100);
  const isLight = template === "porcelain-prism";

  return (
    <div
      data-webgl-fallback="true"
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
      style={{
        background: isLight
          ? `radial-gradient(circle at 50% 45%, ${accent}1c 0%, #eef1ed 72%)`
          : `radial-gradient(circle at 50% 45%, ${accent}26 0%, var(--sub-stage-bg) 72%)`,
      }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 240 180"
        className="h-[88%] w-auto max-w-[92%]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {template === "aurora-ribbon" ? (
          <>
            <path
              d="M16 122 C66 56, 118 148, 224 64"
              stroke={accent}
              strokeWidth="2.4"
              strokeOpacity="0.88"
            />
            <path
              d="M16 138 C76 74, 134 156, 224 84"
              stroke={accent}
              strokeWidth="1.6"
              strokeOpacity="0.45"
            />
            <path
              d="M16 106 C72 42, 128 134, 224 46"
              stroke={accent}
              strokeWidth="1.2"
              strokeOpacity="0.32"
            />
          </>
        ) : template === "cyber-tunnel" ? (
          <>
            {[64, 48, 34, 22, 12].map((r, idx) => (
              <polygon
                key={r}
                points={`120,${90 - r} ${120 + r * 0.87},${90 - r * 0.5} ${120 + r * 0.87},${90 + r * 0.5} 120,${90 + r} ${120 - r * 0.87},${90 + r * 0.5} ${120 - r * 0.87},${90 - r * 0.5}`}
                stroke={accent}
                strokeWidth={1.8 - idx * 0.22}
                strokeOpacity={0.28 + idx * 0.16}
              />
            ))}
            <circle cx="120" cy="90" r="4.5" fill={accent} />
          </>
        ) : template === "porcelain-prism" ? (
          <>
            <polygon
              points="120,24 172,90 120,156 68,90"
              fill={accent}
              fillOpacity="0.12"
              stroke={accent}
              strokeWidth="1.8"
            />
            <line x1="120" y1="24" x2="120" y2="156" stroke={accent} strokeOpacity="0.55" />
            <line x1="68" y1="90" x2="172" y2="90" stroke={accent} strokeOpacity="0.4" />
            <ellipse
              cx="120"
              cy="90"
              rx="82"
              ry="24"
              stroke={accent}
              strokeOpacity="0.28"
              strokeDasharray="4 4"
            />
          </>
        ) : template === "solar-ring" ? (
          <>
            <ellipse cx="120" cy="90" rx="74" ry="26" stroke={accent} strokeWidth="2" strokeOpacity="0.82" />
            <ellipse
              cx="120"
              cy="90"
              rx="58"
              ry="58"
              stroke={accent}
              strokeWidth="1.5"
              strokeOpacity="0.32"
              strokeDasharray="6 5"
            />
            <ellipse
              cx="120"
              cy="90"
              rx="42"
              ry="68"
              transform="rotate(-28 120 90)"
              stroke={accent}
              strokeWidth="1.6"
              strokeOpacity="0.6"
            />
            <circle cx="120" cy="90" r="10" fill={accent} />
          </>
        ) : (
          <>
            <circle
              cx="120"
              cy="90"
              r="62"
              stroke={accent}
              strokeOpacity="0.2"
              strokeWidth="4"
            />
            <circle
              cx="120"
              cy="90"
              r="62"
              stroke={accent}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 120 90)"
            />
            <circle
              cx="120"
              cy="90"
              r="40"
              fill={accent}
              fillOpacity="0.14"
              stroke={accent}
              strokeOpacity="0.45"
              strokeWidth="1.4"
            />
            <circle cx="120" cy="90" r="14" fill={accent} fillOpacity="0.85" />
          </>
        )}
      </svg>
    </div>
  );
}
