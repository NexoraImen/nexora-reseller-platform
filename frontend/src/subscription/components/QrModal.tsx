import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import type { SubscriptionPageData } from "../types";
import { copyTextSafely } from "../utils/format";

export function QrModal({
  open,
  data,
  onClose,
}: {
  open: boolean;
  data: SubscriptionPageData;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function copyUrl() {
    const ok = await copyTextSafely(data.subscription_url);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div
      className="sub-qr-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="کد QR اشتراک"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        className="sub-surface w-full max-w-[380px] space-y-4 p-5"
        style={{ background: "var(--sub-surface-solid)" }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="m-0 truncate text-base font-bold">کد QR اتصال سریع</h2>
            <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--sub-muted)" }}>
              با دوربین اپلیکیشن V2Ray اسکن کنید
            </p>
          </div>
          <button
            type="button"
            className="sub-btn-secondary !min-h-[40px] !w-[40px] !p-0"
            aria-label="بستن پنجرهٔ کد QR"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="flex justify-center">
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            {data.qr_svg_data_uri ? (
              <img
                src={data.qr_svg_data_uri}
                alt={`کد QR اشتراک ${data.brand}`}
                className="block h-[216px] w-[216px] max-w-full"
                data-testid="qr-image"
              />
            ) : (
              <div className="flex h-[200px] w-[200px] items-center justify-center text-xs text-slate-600">
                کد QR در دسترس نیست
              </div>
            )}
          </div>
        </div>

        <div className="sub-surface-soft px-3 py-2 text-center">
          <code
            dir="ltr"
            className="block break-all text-[11.5px]"
            style={{ fontFamily: "var(--sub-mono)", color: "var(--sub-muted)" }}
          >
            {data.subscription_url}
          </code>
        </div>

        <button type="button" className="sub-btn-primary w-full" onClick={copyUrl}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          <span>{copied ? "لینک کپی شد" : "کپی نشانی اشتراک"}</span>
        </button>
      </div>
    </div>
  );
}
