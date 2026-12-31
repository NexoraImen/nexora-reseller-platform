import { useEffect, useRef, useState } from "react";
import {
  ArrowUpLeft,
  Check,
  ChevronDown,
  Copy,
  Info,
  Laptop,
  QrCode,
  Rocket,
  Shield,
  Smartphone,
  Sparkles,
  TabletSmartphone,
  Terminal,
  Zap,
} from "lucide-react";
import type { ClientPlatform, SubscriptionPageData } from "../types";
import { copyTextSafely, detectClientPlatform, PLATFORM_APPS } from "../utils/format";

const PLATFORM_TABS: readonly { id: ClientPlatform; label: string; icon: typeof Smartphone }[] = [
  { id: "ios", label: "آیفون", icon: Smartphone },
  { id: "android", label: "اندروید", icon: TabletSmartphone },
  { id: "desktop", label: "ویندوز و مک", icon: Laptop },
];

function appVisual(appId: string): { bg: string; color: string; icon: typeof Zap } {
  if (appId.includes("streisand")) return { bg: "rgba(59, 130, 246, 0.16)", color: "#60a5fa", icon: Shield };
  if (appId.includes("happ")) return { bg: "rgba(16, 185, 129, 0.16)", color: "#34d399", icon: Zap };
  if (appId.includes("hiddify")) return { bg: "rgba(168, 85, 247, 0.16)", color: "#c084fc", icon: Sparkles };
  if (appId.includes("shadowrocket")) return { bg: "rgba(245, 158, 11, 0.16)", color: "#fbbf24", icon: Rocket };
  if (appId.includes("v2ray")) return { bg: "rgba(6, 182, 212, 0.16)", color: "#22d3ee", icon: Terminal };
  return { bg: "rgba(99, 102, 241, 0.16)", color: "#818cf8", icon: Shield };
}

export function ConnectHub({
  data,
  onOpenQr,
  compactGrid = false,
}: {
  data: SubscriptionPageData;
  onOpenQr: () => void;
  compactGrid?: boolean;
}) {
  const [platform, setPlatform] = useState<ClientPlatform>(() => detectClientPlatform());
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [activeHint, setActiveHint] = useState<string>("");
  const [guideOpen, setGuideOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    const ok = await copyTextSafely(data.subscription_url);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setCopyState(ok ? "copied" : "error");
    timerRef.current = window.setTimeout(() => setCopyState("idle"), 2400);
  }

  const apps = PLATFORM_APPS[platform];

  return (
    <section aria-label="اتصال به سرویس و مدیریت لینک" className="min-w-0 space-y-4">
      {/* Primary Actions: Copy Link + QR Code */}
      <div className="flex flex-col gap-2.5 min-[360px]:flex-row">
        <button
          type="button"
          className="sub-btn-primary w-full min-[360px]:flex-1"
          onClick={handleCopy}
          data-testid="copy-sub-btn"
        >
          {copyState === "copied" ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <Copy size={16} aria-hidden="true" />
          )}
          <span>
            {copyState === "copied"
              ? "لینک اشتراک کپی شد"
              : copyState === "error"
                ? "کپی خودکار نشد — دستی کپی کنید"
                : "کپی لینک اشتراک"}
          </span>
        </button>

        <button
          type="button"
          className="sub-btn-secondary w-full min-[360px]:w-auto"
          onClick={onOpenQr}
          data-testid="open-qr-btn"
        >
          <QrCode size={16} aria-hidden="true" />
          <span>کد QR</span>
        </button>
      </div>

      {/* Direct Subscription URL Readout (selectable for manual copy fallback) */}
      <div className="sub-surface-soft flex min-w-0 items-center justify-between gap-2.5 px-3 py-2">
        <span className="shrink-0 text-[11.5px] font-medium" style={{ color: "var(--sub-muted)" }}>
          نشانی اشتراک
        </span>
        <input
          type="text"
          readOnly
          dir="ltr"
          aria-label="نشانی مستقیم اشتراک"
          value={data.subscription_url}
          onFocus={(e) => e.currentTarget.select()}
          title={data.subscription_url}
          className="min-w-0 flex-1 border-0 bg-transparent text-end text-xs outline-none"
          style={{ fontFamily: "var(--sub-mono)", color: "var(--sub-text)" }}
        />
      </div>

      {/* Platform Switcher + Branded App Deep Links */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-sm font-bold" style={{ color: "var(--sub-text)" }}>
            اتصال سریع با یک کلیک
          </h2>
          <div
            role="tablist"
            aria-label="انتخاب سیستم‌عامل"
            className="sub-surface-soft inline-flex max-w-full flex-wrap gap-1 p-1"
            onKeyDown={(e) => {
              const idx = PLATFORM_TABS.findIndex((t) => t.id === platform);
              if (idx === -1) return;
              let nextIdx = -1;
              if (e.key === "ArrowLeft") nextIdx = (idx + 1) % PLATFORM_TABS.length;
              else if (e.key === "ArrowRight")
                nextIdx = (idx - 1 + PLATFORM_TABS.length) % PLATFORM_TABS.length;
              else if (e.key === "Home") nextIdx = 0;
              else if (e.key === "End") nextIdx = PLATFORM_TABS.length - 1;
              if (nextIdx !== -1) {
                e.preventDefault();
                const nextTab = PLATFORM_TABS[nextIdx];
                setPlatform(nextTab.id);
                setActiveHint("");
                const btns = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                btns[nextIdx]?.focus();
              }
            }}
          >
            {PLATFORM_TABS.map((tab) => {
              const Icon = tab.icon;
              const selected = platform === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => {
                    setPlatform(tab.id);
                    setActiveHint("");
                  }}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-[9px] border-0 px-3 py-1.5 text-xs font-semibold transition-colors"
                  style={{
                    background: selected ? "var(--sub-accent)" : "transparent",
                    color: selected ? "var(--sub-accent-contrast)" : "var(--sub-muted)",
                  }}
                >
                  <Icon size={13} aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          role="tabpanel"
          className={`grid min-w-0 gap-2.5 ${
            apps.length === 3 && !compactGrid
              ? "grid-cols-1 min-[520px]:grid-cols-3"
              : "grid-cols-1 min-[380px]:grid-cols-2"
          }`}
        >
          {apps.map((app) => {
            const emblem = appVisual(app.id);
            const EmblemIcon = emblem.icon;
            return (
              <a
                key={app.id}
                href={app.buildHref(data.subscription_url, data.brand)}
                onClick={() => setActiveHint(app.fallbackHint)}
                className="sub-surface-soft flex min-h-[58px] min-w-0 items-center justify-between gap-2.5 px-3 py-2.5 no-underline transition-[border-color,transform] duration-150 hover:-translate-y-0.5"
                style={{ color: "var(--sub-text)" }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{ background: emblem.bg, color: emblem.color }}
                    aria-hidden="true"
                  >
                    <EmblemIcon size={16} />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-bold" dir="ltr">
                      {app.name}
                    </div>
                    <div className="mt-0.5 truncate text-[11px]" style={{ color: "var(--sub-muted)" }}>
                      {app.caption}
                    </div>
                  </div>
                </div>
                <ArrowUpLeft
                  size={15}
                  className="shrink-0 opacity-70"
                  style={{ color: "var(--sub-accent)" }}
                  aria-hidden="true"
                />
              </a>
            );
          })}
        </div>

        {activeHint && (
          <div
            role="status"
            className="sub-surface-soft flex items-start gap-2 px-3 py-2.5 text-xs leading-6"
            style={{
              borderColor: "var(--sub-accent-border)",
              color: "var(--sub-text)",
            }}
          >
            <Info
              size={15}
              className="mt-1 shrink-0"
              style={{ color: "var(--sub-accent)" }}
              aria-hidden="true"
            />
            <span className="min-w-0">
              اگر برنامه به‌صورت خودکار باز نشد، ابتدا «کپی لینک اشتراک» را بزنید. {activeHint}
            </span>
          </div>
        )}

        {/* Collapsible 15-second onboarding helper */}
        <div className="border-t pt-2.5" style={{ borderColor: "var(--sub-border)" }}>
          <button
            type="button"
            aria-expanded={guideOpen}
            onClick={() => setGuideOpen((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-1 py-1.5 text-xs font-semibold"
            style={{ color: "var(--sub-muted)" }}
          >
            <span>راهنمای کوتاه اتصال (در ۳ مرحله)</span>
            <ChevronDown
              size={15}
              className={`transition-transform duration-200 ${guideOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>
          {guideOpen && (
            <ol
              className="m-0 mt-2 space-y-1.5 ps-4 text-xs leading-6"
              style={{ color: "var(--sub-muted)" }}
            >
              <li>یکی از اپلیکیشن‌های بالا را روی گوشی یا کامپیوتر خود نصب کنید.</li>
              <li>روی نام اپلیکیشن کلیک کنید یا دکمهٔ «کپی لینک اشتراک» را بزنید و داخل برنامه اضافه کنید.</li>
              <li>در اپلیکیشن یک‌بار دکمهٔ «به‌روزرسانی اشتراک (Update)» را بزنید و متصل شوید.</li>
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
