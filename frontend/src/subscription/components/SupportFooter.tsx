import { Send, ShieldCheck } from "lucide-react";
import type { SubscriptionPageData } from "../types";

export function SupportFooter({ data }: { data: SubscriptionPageData }) {
  const hasSupport = Boolean(data.support_username);
  return (
    <footer className="sub-surface flex flex-col items-stretch justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{
            background: "var(--sub-accent-soft)",
            color: "var(--sub-accent)",
          }}
          aria-hidden="true"
        >
          <ShieldCheck size={18} />
        </span>
        <div className="min-w-0">
          <div className="truncate text-[13px] font-bold" style={{ color: "var(--sub-text)" }}>
            {hasSupport ? `پشتیبانی اختصاصی ${data.brand}` : `اتصال امن و اختصاصی ${data.brand}`}
          </div>
          <div className="mt-0.5 text-xs" style={{ color: "var(--sub-muted)" }}>
            {hasSupport
              ? "برای تمدید سرویس یا راهنمایی اتصال پیام دهید"
              : "این لینک اختصاصی شماست؛ از اشتراک‌گذاری عمومی آن خودداری کنید"}
          </div>
        </div>
      </div>

      {hasSupport && (
        <a
          href={`https://t.me/${encodeURIComponent(data.support_username)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="sub-btn-secondary w-full shrink-0 no-underline sm:w-auto"
          data-testid="support-link"
        >
          <Send size={15} aria-hidden="true" />
          <span>پشتیبانی تلگرام</span>
        </a>
      )}
    </footer>
  );
}
