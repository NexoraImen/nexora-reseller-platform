import { Check } from "lucide-react";
import {
  resolveTemplateId,
  SUBSCRIPTION_TEMPLATE_LIST,
} from "./subscription/templates/registry";
import type { SubscriptionTemplateId, TemplateDefinition } from "./subscription/types";

function TemplateThumb({ tpl, brandLabel }: { tpl: TemplateDefinition; brandLabel: string }) {
  const isLight = tpl.mode === "light";
  const accent = tpl.accentHex;
  const mutedLine = isLight ? "rgba(15,23,42,0.16)" : "rgba(255,255,255,0.16)";
  const surfaceBg = isLight ? "#ffffff" : tpl.surfaceHex;

  return (
    <div
      className="relative overflow-hidden rounded-[9px] border p-2"
      style={{
        background: tpl.bgHex,
        borderColor: tpl.borderHex,
        color: tpl.textHex,
      }}
      aria-hidden="true"
    >
      {/* Top mini brand & status row */}
      <div className="mb-2 flex items-center justify-between gap-1.5">
        <span className="truncate text-[10px] font-bold opacity-90">{brandLabel || "VIP"}</span>
        <span
          className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[8.5px] font-semibold"
          style={{
            background: `${accent}22`,
            color: accent,
          }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
          فعال
        </span>
      </div>

      {/* Mini composition uniquely matching each template */}
      <div
        className={`grid gap-1.5 ${
          tpl.id === "aurora-ribbon" ? "grid-cols-1" : "grid-cols-12 items-center"
        }`}
      >
        <div
          className={`flex items-center justify-center rounded-md border ${
            tpl.id === "aurora-ribbon" ? "h-10 w-full" : "col-span-5 h-12"
          }`}
          style={{
            background: isLight
              ? `radial-gradient(circle at 50% 45%, ${accent}1a, #eef1ed 80%)`
              : `radial-gradient(circle at 50% 45%, ${accent}2e, ${tpl.bgHex} 82%)`,
            borderColor: tpl.borderHex,
          }}
        >
          <svg viewBox="0 0 64 42" className="h-8 w-auto" fill="none">
            {tpl.id === "obsidian-orb" && (
              <>
                <circle cx="32" cy="21" r="13" stroke={accent} strokeWidth="2" strokeDasharray="62 20" />
                <circle cx="32" cy="21" r="7" fill={accent} fillOpacity="0.28" stroke={accent} strokeWidth="1" />
                <circle cx="32" cy="21" r="3" fill={accent} />
              </>
            )}
            {tpl.id === "aurora-ribbon" && (
              <>
                <path d="M4 28 C18 10, 34 36, 60 12" stroke={accent} strokeWidth="2" />
                <path d="M4 33 C20 18, 36 39, 60 19" stroke={tpl.secondaryHex} strokeWidth="1.2" strokeOpacity="0.6" />
              </>
            )}
            {tpl.id === "cyber-tunnel" && (
              <>
                {[15, 10, 5].map((r) => (
                  <polygon
                    key={r}
                    points={`32,${21 - r} ${32 + r * 0.87},${21 - r * 0.5} ${32 + r * 0.87},${21 + r * 0.5} 32,${21 + r} ${32 - r * 0.87},${21 + r * 0.5} ${32 - r * 0.87},${21 - r * 0.5}`}
                    stroke={accent}
                    strokeWidth="1.3"
                    strokeOpacity="0.85"
                  />
                ))}
                <circle cx="32" cy="21" r="2" fill={tpl.secondaryHex} />
              </>
            )}
            {tpl.id === "porcelain-prism" && (
              <>
                <polygon
                  points="32,5 46,21 32,37 18,21"
                  fill={accent}
                  fillOpacity="0.18"
                  stroke={accent}
                  strokeWidth="1.5"
                />
                <line x1="32" y1="5" x2="32" y2="37" stroke={accent} strokeOpacity="0.55" />
              </>
            )}
            {tpl.id === "solar-ring" && (
              <>
                <ellipse cx="32" cy="21" rx="18" ry="7" stroke={accent} strokeWidth="1.6" />
                <ellipse cx="32" cy="21" rx="11" ry="15" transform="rotate(-24 32 21)" stroke={tpl.secondaryHex} strokeWidth="1.2" />
                <circle cx="32" cy="21" r="3" fill={accent} />
              </>
            )}
          </svg>
        </div>

        <div
          className={`space-y-1.5 rounded-md border p-1.5 ${
            tpl.id === "aurora-ribbon" ? "w-full" : "col-span-7"
          }`}
          style={{ background: surfaceBg, borderColor: tpl.borderHex }}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="h-1.5 w-10 rounded-full" style={{ background: mutedLine }} />
            <span className="h-1.5 w-6 rounded-full" style={{ background: accent }} />
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: mutedLine }}>
            <div className="h-full w-3/4 rounded-full" style={{ background: accent }} />
          </div>
          <div className="flex gap-1">
            <span className="h-2.5 flex-1 rounded-[4px]" style={{ background: accent }} />
            <span className="h-2.5 w-5 rounded-[4px]" style={{ background: mutedLine }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function TemplatePickerGrid({
  value,
  onChange,
  brandLabel = "ParsNet VIP",
  compact = false,
  inputName,
}: {
  value: string | undefined;
  onChange: (next: SubscriptionTemplateId) => void;
  brandLabel?: string;
  compact?: boolean;
  inputName?: string;
}) {
  const selectedId = resolveTemplateId(value);

  return (
    <div className="grid min-w-0 grid-cols-1 gap-2">
      {inputName && <input type="hidden" name={inputName} value={selectedId} />}
      <div
        role="radiogroup"
        aria-label="انتخاب قالب صفحهٔ اشتراک سه‌بعدی V2Ray"
        className={`grid min-w-0 gap-2 ${
          compact
            ? "grid-cols-1 sm:grid-cols-2"
            : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        }`}
      >
        {SUBSCRIPTION_TEMPLATE_LIST.map((tpl) => {
          const active = tpl.id === selectedId;
          return (
            <button
              key={tpl.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(tpl.id)}
              className={`group flex min-w-0 flex-col gap-2 rounded-control border p-2.5 text-start transition-colors ${
                active
                  ? "border-accent bg-accent-soft/75 ring-1 ring-accent"
                  : "border-border bg-surface hover:border-border-strong hover:bg-surface-secondary"
              }`}
            >
              <TemplateThumb tpl={tpl} brandLabel={brandLabel} />
              <div className="flex min-w-0 items-center justify-between gap-2">
                <div className="min-w-0">
                  <strong className="block truncate text-xs font-bold text-foreground">
                    {tpl.nameFa}
                  </strong>
                  <span className="block truncate text-[11px] text-muted">
                    {tpl.taglineFa}
                  </span>
                </div>
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] ${
                    active
                      ? "border-accent bg-accent text-white"
                      : "border-border-strong bg-surface-tertiary text-transparent"
                  }`}
                  aria-hidden="true"
                >
                  <Check size={12} />
                </span>
              </div>
              <p className="m-0 text-[11px] leading-5 text-muted">{tpl.descriptionFa}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
