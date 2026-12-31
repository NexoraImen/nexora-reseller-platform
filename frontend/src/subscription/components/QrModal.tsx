import { useEffect, useRef, useState } from "react";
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
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setCopyState("idle");
      return undefined;
    }
    const previous = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (ev.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;

  async function copyUrl() {
    const ok = await copyTextSafely(data.subscription_url);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setCopyState(ok ? "copied" : "error");
    timerRef.current = window.setTimeout(() => setCopyState("idle"), 2400);
  }

  return (
    <div
      className="sub-qr-backdrop overflow-y-auto py-4"
      role="dialog"
      aria-modal="true"
      aria-label="کد QR اشتراک"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="sub-surface my-auto max-h-[90dvh] w-full max-w-[380px] space-y-4 overflow-y-auto p-5"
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
            ref={closeBtnRef}
            type="button"
            className="sub-btn-secondary !min-h-[44px] !w-[44px] !p-0"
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

        <div className="sub-surface-soft px-3 py-2">
          <input
            type="text"
            readOnly
            dir="ltr"
            aria-label="نشانی اشتراک"
            value={data.subscription_url}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full border-0 bg-transparent text-center text-[11.5px] outline-none"
            style={{ fontFamily: "var(--sub-mono)", color: "var(--sub-muted)" }}
          />
        </div>

        <button type="button" className="sub-btn-primary w-full" onClick={copyUrl}>
          {copyState === "copied" ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <Copy size={16} aria-hidden="true" />
          )}
          <span>
            {copyState === "copied"
              ? "لینک کپی شد"
              : copyState === "error"
                ? "کپی خودکار نشد — نشانی بالا را انتخاب و کپی کنید"
                : "کپی نشانی اشتراک"}
          </span>
        </button>
      </div>
    </div>
  );
}
