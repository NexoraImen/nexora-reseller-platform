import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useIsPresent, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { X } from "lucide-react";
import { ApiError } from "./api";
import { MotionButton } from "./motion-ui";

export function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "ارتباط برقرار نشد؛ دوباره تلاش کنید.";
}

export function Field({
  label,
  hint,
  error,
  required,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  htmlFor?: string;
  children: ReactNode;
}) {
  const labelClasses = `text-[12.5px] font-medium text-muted ${
    required ? "after:mr-1 after:text-danger after:content-['*']" : ""
  }`.trim();

  const feedback = error ? (
    <span className="text-[11.5px] font-medium text-danger" role="alert">
      {error}
    </span>
  ) : hint ? (
    <span className="text-[11.5px] leading-5 text-muted/85">{hint}</span>
  ) : null;

  if (htmlFor) {
    return (
      <div className="field mb-3 grid gap-1.5 [&>input]:w-full [&>select]:w-full [&>textarea]:w-full">
        <label htmlFor={htmlFor} className={labelClasses}>
          {label}
        </label>
        {children}
        {feedback}
      </div>
    );
  }

  return (
    <div className="field mb-3 grid gap-1.5">
      <label className="grid gap-1.5 [&>input]:w-full [&>select]:w-full [&>textarea]:w-full">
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
  const isPresent = useIsPresent();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    ref.current
      ?.querySelector<HTMLInputElement>("input, select, textarea")
      ?.focus();
    const backdropFrame = requestAnimationFrame(() =>
      ref.current?.setAttribute("data-backdrop-visible", "true"),
    );
    return () => {
      cancelAnimationFrame(backdropFrame);
      ref.current?.close();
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
          ? "app-dialog drawer fixed inset-y-0 start-0 m-0 h-dvh max-h-dvh w-[min(320px,calc(100vw-32px))] rounded-none border-y-0 border-s-0 border-e border-border bg-shell p-5 open:flex open:flex-col"
          : `app-dialog m-auto max-h-[90dvh] rounded-panel border border-border-strong bg-surface p-5 sm:p-6 ${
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
              y: reducedMotion ? 0 : 4,
            }
      }
      exit={
        reducedMotion
          ? { opacity: 0 }
          : { opacity: 0, x: drawer ? 5 : 0, y: 4 }
      }
      transition={{
        duration: reducedMotion ? 0 : 0.22,
        ease: [0.16, 1, 0.3, 1],
      }}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-labelledby="modal-title"
    >
      <header className="mb-4 flex items-center justify-between gap-3 border-b border-border pb-3.5">
        <h2
          id="modal-title"
          className="m-0 min-w-0 text-base font-semibold text-foreground"
        >
          {title}
        </h2>
        <MotionButton
          type="button"
          className="icon secondary"
          aria-label="بستن"
          onClick={close}
        >
          <X size={18} aria-hidden="true" />
        </MotionButton>
      </header>
      {children}
    </m.dialog>,
    document.body,
  );
}
