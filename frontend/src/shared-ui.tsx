import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useIsPresent, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { X } from "lucide-react";
import { ApiError } from "./api";
import { MotionButton } from "./motion-ui";

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below when Clipboard API is blocked or unavailable
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function extractFieldErrors(fields: unknown, baseMessage: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const text = raw.trim();
    if (!text || text === baseMessage || seen.has(text)) return;
    seen.add(text);
    out.push(text);
  };
  const visit = (node: unknown, depth: number) => {
    if (depth > 3 || node == null || out.length >= 2) return;
    if (typeof node === "string") {
      push(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item, depth + 1);
        if (out.length >= 2) break;
      }
      return;
    }
    if (typeof node === "object") {
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (key === "order") continue;
        if (key === "detail" && typeof value === "string" && value.trim() === baseMessage) {
          continue;
        }
        visit(value, depth + 1);
        if (out.length >= 2) break;
      }
    }
  };
  visit(fields, 0);
  return out;
}

export function errorText(error: unknown) {
  if (!(error instanceof ApiError)) {
    return "ارتباط برقرار نشد؛ دوباره تلاش کنید.";
  }
  const base = (error.message || "").trim();
  const details = extractFieldErrors(error.fields, base);
  if (details.length > 0) {
    return details.join(" — ");
  }
  return base || "درخواست انجام نشد؛ دوباره تلاش کنید.";
}

export function Field({
  label,
  hint,
  error,
  required,
  htmlFor,
  group = false,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  htmlFor?: string;
  group?: boolean;
  children: ReactNode;
}) {
  const labelClasses = `text-[12.5px] font-medium text-muted ${
    required ? "after:ms-1 after:text-danger after:content-['*']" : ""
  }`.trim();

  const feedback = error ? (
    <span className="text-[11.5px] font-medium text-danger" role="alert">
      {error}
    </span>
  ) : hint ? (
    <span className="text-[11.5px] leading-5 text-muted/85">{hint}</span>
  ) : null;

  if (group) {
    return (
      <div className="field mb-3 grid min-w-0 grid-cols-1 gap-1.5 [&>*]:min-w-0">
        <span className={labelClasses}>{label}</span>
        {children}
        {feedback}
      </div>
    );
  }

  if (htmlFor) {
    return (
      <div className="field mb-3 grid min-w-0 grid-cols-1 gap-1.5 [&>*]:min-w-0 [&>input]:w-full [&>select]:w-full [&>textarea]:w-full">
        <label htmlFor={htmlFor} className={labelClasses}>
          {label}
        </label>
        {children}
        {feedback}
      </div>
    );
  }

  return (
    <div className="field mb-3 grid min-w-0 grid-cols-1 gap-1.5 [&>*]:min-w-0">
      <label className="grid min-w-0 grid-cols-1 gap-1.5 [&>*]:min-w-0 [&>input]:w-full [&>select]:w-full [&>textarea]:w-full">
        <span className={labelClasses}>{label}</span>
        {children}
      </label>
      {feedback}
    </div>
  );
}

export function Modal({
  title,
  children,
  close,
  drawer = false,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  drawer?: boolean;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const isPresent = useIsPresent();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
    dialog
      ?.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="combobox"]:not([disabled])',
      )
      ?.focus();
    const backdropFrame = requestAnimationFrame(() =>
      dialog?.setAttribute("data-backdrop-visible", "true"),
    );
    return () => {
      cancelAnimationFrame(backdropFrame);
      if (dialog?.open) dialog.close();
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    if (!isPresent) ref.current?.removeAttribute("data-backdrop-visible");
  }, [isPresent]);

  return createPortal(
    <m.dialog
      ref={ref}
      data-exiting={!isPresent || undefined}
      aria-hidden={!isPresent}
      inert={!isPresent}
      className={
        drawer
          ? "app-dialog drawer bg-shell"
          : `app-dialog bg-surface ${
              wide ? "w-[min(760px,calc(100vw-24px))]" : "w-[min(460px,calc(100vw-32px))]"
            }`
      }
      initial={
        reducedMotion
          ? false
          : { opacity: 0, x: drawer ? 6 : 0, y: drawer ? 0 : 6 }
      }
      animate={
        isPresent
          ? { opacity: 1, x: 0, y: 0 }
          : {
              opacity: 0,
              x: drawer && !reducedMotion ? 5 : 0,
              y: drawer || reducedMotion ? 0 : 4,
            }
      }
      exit={
        reducedMotion
          ? { opacity: 0 }
          : { opacity: 0, x: drawer ? 5 : 0, y: drawer ? 0 : 4 }
      }
      transition={{
        duration: reducedMotion ? 0 : 0.22,
        ease: [0.16, 1, 0.3, 1],
      }}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-labelledby={titleId}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
        <h2
          id={titleId}
          className="m-0 min-w-0 truncate text-[15px] font-semibold text-foreground sm:text-base"
        >
          {title}
        </h2>
        <MotionButton
          type="button"
          className="icon secondary shrink-0"
          aria-label="بستن"
          onClick={close}
        >
          <X size={18} aria-hidden="true" />
        </MotionButton>
      </header>
      <div className="modal-scroll-body block min-h-0 flex-auto overflow-x-hidden overflow-y-auto px-4 py-3.5 sm:px-6 sm:py-4 [&>*]:min-w-0 [&>*]:max-w-full">
        {children}
      </div>
    </m.dialog>,
    document.body,
  );
}
