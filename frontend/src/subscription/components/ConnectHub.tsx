import { useEffect, useRef, useState } from "react";
import {
  ArrowUpLeft,
  Check,
  Copy,
  Info,
  Laptop,
  QrCode,
  Smartphone,
  TabletSmartphone,
} from "lucide-react";
import type { ClientPlatform, SubscriptionPageData } from "../types";
import { copyTextSafely, detectClientPlatform, PLATFORM_APPS } from "../utils/format";

const PLATFORM_TABS: readonly { id: ClientPlatform; label: string; icon: typeof Smartphone }[] = [
  { id: "ios", label: "آیفون", icon: Smartphone },
  { id: "android", label: "اندروید", icon: TabletSmartphone },
  { id: "desktop", label: "ویندوز و مک", icon: Laptop },
];

export function ConnectHub({
  data,
  onOpenQr,
}: {
  data: SubscriptionPageData;
  onOpenQr: () => void;
}) {
  const [platform, setPlatform] = useState<ClientPlatform>(() => detectClientPlatform());
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [activeHint, setActiveHint] = useState<string>("");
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

      {/* Direct Subscription URL Field */}
      <div className="sub-surface-soft flex min-w-0 items-center justify-between gap-2 px-3 py-2">
        <span className="shrink-0 text-[11.5px] font-medium" style={{ color: "var(--sub-muted)" }}>
          نشانی اشتراک
        </span>
        <code
          dir="ltr"
          className="min-w-0 flex-1 truncate text-end text-xs"
          style={{ fontFamily: "var(--sub-mono)", color: "var(--sub-text)" }}
          title={data.subscription_url}
        >
          {data.subscription_url}
        </code>
      </div>

      {/* Platform Switcher + Verified Deep Links */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-sm font-bold" style={{ color: "var(--sub-text)" }}>
            اتصال سریع با اپلیکیشن
          </h2>
          <div
            role="tablist"
            aria-label="انتخاب سیستم‌عامل"
            className="sub-surface-soft inline-flex max-w-full flex-wrap gap-1 p-1"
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
                  onClick={() => {
                    setPlatform(tab.id);
                    setActiveHint("");
                  }}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[9px] border-0 px-2.5 py-1.5 text-xs font-semibold transition-colors"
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
          className={`grid min-w-0 gap-2 ${
            apps.length === 3
              ? "grid-cols-1 min-[520px]:grid-cols-3"
              : "grid-cols-1 min-[380px]:grid-cols-2"
          }`}
        >
          {apps.map((app) => (
            <a
              key={app.id}
              href={app.buildHref(data.subscription_url, data.brand)}
              onClick={() => setActiveHint(app.fallbackHint)}
              className="sub-surface-soft flex min-h-[54px] min-w-0 items-center justify-between gap-2.5 px-3 py-2.5 no-underline transition-[border-color,transform] duration-150 hover:-translate-y-0.5"
              style={{ color: "var(--sub-text)" }}
            >
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-bold" dir="ltr">
                  {app.name}
                </div>
                <div className="mt-0.5 truncate text-[11.5px]" style={{ color: "var(--sub-muted)" }}>
                  {app.caption}
                </div>
              </div>
              <span
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{
                  background: "var(--sub-accent-soft)",
                  color: "var(--sub-accent)",
                }}
                aria-hidden="true"
              >
                <ArrowUpLeft size={15} />
              </span>
            </a>
          ))}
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
      </div>
    </section>
  );
}
