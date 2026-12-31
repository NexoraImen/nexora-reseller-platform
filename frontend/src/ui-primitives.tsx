import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Search,
  X,
} from "lucide-react";

import { copyToClipboard, Field, Modal } from "./shared-ui";
import { formatIntegerInput, normalizeDigits } from "./api";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div className="grid min-w-0 gap-1">
        <h2 className="m-0 text-lg font-bold tracking-tight text-foreground sm:text-xl">
          {title}
        </h2>
        {description ? (
          <p className="m-0 max-w-2xl text-xs leading-6 text-muted sm:text-[13px]">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export function FormSection({
  title,
  description,
  icon,
  children,
  className = "",
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`form-section min-w-0 max-w-full ${className}`.trim()}>
      <div className="form-section-head">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h3 className="m-0 flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
            {icon ? <span className="shrink-0 text-accent">{icon}</span> : null}
            <span className="min-w-0 break-words">{title}</span>
          </h3>
          {description ? (
            <p className="m-0 break-words text-xs leading-5 text-muted">{description}</p>
          ) : null}
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-1 [&>*]:min-w-0">{children}</div>
    </section>
  );
}

export interface AdornedInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> {
  label?: string;
  hint?: string;
  error?: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
  trailingAction?: ReactNode;
  invalid?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  inputClassName?: string;
}

export function AdornedInput({
  label,
  hint,
  error,
  prefix,
  suffix,
  trailingAction,
  invalid,
  id,
  className = "",
  disabled,
  readOnly,
  required,
  inputRef,
  inputClassName,
  ...inputProps
}: AdornedInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  const shell = (
    <div
      className={`input-shell ${className}`.trim()}
      data-disabled={disabled ? "true" : undefined}
      data-invalid={invalid || error ? "true" : undefined}
      data-readonly={readOnly ? "true" : undefined}
    >
      {prefix ? (
        <span className="input-adornment input-adornment-prefix">{prefix}</span>
      ) : null}
      <input
        ref={inputRef}
        id={inputId}
        className={inputClassName}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        aria-invalid={invalid || Boolean(error) ? true : undefined}
        {...inputProps}
      />
      {suffix ? (
        <span className="input-adornment input-adornment-suffix">{suffix}</span>
      ) : null}
      {trailingAction}
    </div>
  );

  if (!label) {
    return shell;
  }

  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      htmlFor={inputId}
    >
      {shell}
    </Field>
  );
}

type MoneyInputProps = Omit<
  AdornedInputProps,
  "value" | "defaultValue" | "onChange" | "type"
> & {
  value?: string | number;
  defaultValue?: string | number;
  onValueChange?: (digits: string) => void;
};

function caretAfterDigitCount(value: string, digitCount: number) {
  if (!digitCount) return 0;
  let seen = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (/[0-9۰-۹٠-٩]/.test(value[index])) {
      seen += 1;
      if (seen === digitCount) return index + 1;
    }
  }
  return value.length;
}

export function MoneyInput({
  value,
  defaultValue,
  onValueChange,
  inputMode,
  dir,
  placeholder,
  inputClassName,
  onFocus,
  onBlur,
  ...inputProps
}: MoneyInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingDigitCaret = useRef<number | null>(null);
  const focused = useRef(false);
  const controlled = value !== undefined;
  const [displayValue, setDisplayValue] = useState(() =>
    formatIntegerInput(value ?? defaultValue),
  );

  useEffect(() => {
    if (!controlled) return;
    const nextRaw = normalizeDigits(String(value ?? "")).replace(/\D/g, "");
    const curRaw = normalizeDigits(displayValue).replace(/\D/g, "");
    if (nextRaw !== curRaw || !focused.current) {
      setDisplayValue(formatIntegerInput(value));
    }
  }, [controlled, value]);

  useLayoutEffect(() => {
    const digitCount = pendingDigitCaret.current;
    if (digitCount === null) return;
    const position = caretAfterDigitCount(displayValue, digitCount);
    inputRef.current?.setSelectionRange(position, position);
    pendingDigitCaret.current = null;
  }, [displayValue]);

  return (
    <AdornedInput
      {...inputProps}
      inputRef={inputRef}
      inputClassName={`tabular-nums ${inputClassName ?? ""}`.trim()}
      dir={dir ?? "ltr"}
      inputMode={inputMode ?? "numeric"}
      placeholder={placeholder ?? "۱۰۰٬۰۰۰"}
      value={displayValue}
      onFocus={(event) => {
        focused.current = true;
        onFocus?.(event);
      }}
      onBlur={(event) => {
        focused.current = false;
        if (controlled) setDisplayValue(formatIntegerInput(value));
        onBlur?.(event);
      }}
      onChange={(event) => {
        const entered = event.currentTarget.value;
        const caret = event.currentTarget.selectionStart ?? entered.length;
        const digitCount = normalizeDigits(entered.slice(0, caret)).replace(/\D/g, "").length;
        const rawDigits = normalizeDigits(entered).replace(/\D/g, "");
        pendingDigitCaret.current = digitCount;
        setDisplayValue(formatIntegerInput(rawDigits));
        onValueChange?.(rawDigits);
      }}
    />
  );
}

export function SearchInput({
  label,
  value,
  onChange,
  placeholder,
  ariaLabel,
  onClear,
  className = "",
}: {
  label?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  onClear?: () => void;
  className?: string;
}) {
  const id = useId();
  const clear = () => {
    onChange("");
    onClear?.();
  };

  const control = (
    <div className={`input-shell ${className}`.trim()}>
      <span className="input-adornment" aria-hidden="true">
        <Search className="h-4 w-4 text-muted" />
      </span>
      <input
        id={id}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? label}
      />
      {value ? (
        <button
          type="button"
          className="input-icon-btn"
          aria-label="پاک‌کردن عبارت جست‌وجو"
          onClick={clear}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );

  if (!label) {
    return control;
  }

  return (
    <Field label={label} htmlFor={id}>
      {control}
    </Field>
  );
}

export function PasswordInput({
  label,
  hint,
  error,
  value,
  onChange,
  placeholder,
  autoComplete,
  minLength,
  maxLength,
  pattern,
  inputMode,
  required,
  id,
  revealed,
  onRevealedChange,
  showLabel = "نمایش گذرواژه",
  hideLabel = "مخفی‌سازی گذرواژه",
}: {
  label: string;
  hint?: string;
  error?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"];
  required?: boolean;
  id?: string;
  revealed?: boolean;
  onRevealedChange?: (next: boolean) => void;
  showLabel?: string;
  hideLabel?: string;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [internalVisible, setInternalVisible] = useState(false);
  const isControlled = revealed !== undefined;
  const visible = isControlled ? revealed : internalVisible;

  const toggleVisible = () => {
    const next = !visible;
    if (!isControlled) setInternalVisible(next);
    onRevealedChange?.(next);
  };

  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      htmlFor={inputId}
    >
      <div
        dir="ltr"
        className="input-shell"
        data-invalid={error ? "true" : undefined}
      >
        <input
          id={inputId}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={maxLength}
          pattern={pattern}
          inputMode={inputMode}
          required={required}
          dir="ltr"
          className="text-left"
          aria-invalid={error ? true : undefined}
        />
        <button
          type="button"
          className="input-icon-btn"
          aria-label={visible ? hideLabel : showLabel}
          onClick={toggleVisible}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </Field>
  );
}

export function ToggleSwitch({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const labelId = useId();

  return (
    <div
      className="check-tile"
      data-checked={checked ? "true" : "false"}
      data-disabled={disabled ? "true" : undefined}
      onClick={() => {
        if (!disabled) {
          onChange(!checked);
        }
      }}
    >
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span id={labelId} className="break-words text-[13px] font-medium text-foreground">
          {label}
        </span>
        {description ? (
          <span className="break-words text-[11.5px] leading-5 text-muted">{description}</span>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        className="switch-btn mt-0.5"
        onClick={(event) => {
          event.stopPropagation();
          if (!disabled) {
            onChange(!checked);
          }
        }}
      >
        <span className="switch-thumb" />
      </button>
    </div>
  );
}

export function StatusBanner({
  tone,
  children,
  action,
  className = "",
}: {
  tone: "success" | "error" | "warning";
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const toneClass =
    tone === "success"
      ? "status-banner-success"
      : tone === "warning"
        ? "status-banner-warning"
        : "status-banner-error";
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "warning"
        ? AlertTriangle
        : AlertCircle;

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`status-banner ${toneClass} ${className}`.trim()}
    >
      <Icon
        className={`mt-1 h-4 w-4 shrink-0 ${
          tone === "success"
            ? "text-success"
            : tone === "warning"
              ? "text-warning"
              : "text-danger"
        }`}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">{children}</div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon ? (
        <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl border border-border bg-surface text-accent shadow-xs">
          {icon}
        </div>
      ) : null}
      <strong className="text-sm font-semibold text-foreground">{title}</strong>
      {description ? (
        <p className="mt-1 max-w-md text-xs leading-6 text-muted">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-2.5 py-2" aria-busy="true" aria-label="در حال بارگذاری">
      {Array.from({ length: rows }, (_, idx) => (
        <div
          key={idx}
          className="grid grid-cols-12 items-center gap-3 rounded-[10px] border border-border/60 bg-surface-secondary/45 px-3 py-3"
        >
          <div className="skeleton-bar col-span-4 h-3.5" />
          <div className="skeleton-bar col-span-3 h-3" />
          <div className="skeleton-bar col-span-3 h-3" />
          <div className="skeleton-bar col-span-2 h-6" />
        </div>
      ))}
    </div>
  );
}

export function PaginationBar({
  page,
  totalPages,
  totalCount,
  onPrev,
  onNext,
  unit = "مورد",
}: {
  page: number;
  totalPages: number;
  totalCount: number;
  onPrev: () => void;
  onNext: () => void;
  unit?: string;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-3">
      <div className="flex items-center gap-2 text-xs text-muted tabular-nums">
        <span>
          صفحه{" "}
          <strong className="text-foreground">
            {page.toLocaleString("fa-IR")}
          </strong>{" "}
          از{" "}
          <strong className="text-foreground">
            {totalPages.toLocaleString("fa-IR")}
          </strong>
        </span>
        <span aria-hidden="true">•</span>
        <span>
          {totalCount.toLocaleString("fa-IR")} {unit}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="secondary min-h-10 gap-1 px-3 py-1.5 text-xs sm:min-h-9"
          disabled={page <= 1}
          onClick={onPrev}
        >
          <ChevronRight className="h-3.5 w-3.5" />
          قبلی
        </button>
        <button
          type="button"
          className="secondary min-h-10 gap-1 px-3 py-1.5 text-xs sm:min-h-9"
          disabled={page >= totalPages}
          onClick={onNext}
        >
          بعدی
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function CopyValueField({
  label,
  value,
  hint,
  onCopied,
}: {
  label: string;
  value: string;
  hint?: string;
  onCopied?: () => void;
}) {
  const inputId = useId();
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    const ok = await copyToClipboard(value);
    if (ok) {
      setStatus("copied");
      onCopied?.();
    } else {
      setStatus("error");
    }
    timerRef.current = window.setTimeout(() => {
      setStatus("idle");
      timerRef.current = null;
    }, 2000);
  };

  return (
    <Field
      label={label}
      hint={hint}
      error={
        status === "error"
          ? "کپی خودکار ممکن نشد؛ متن را انتخاب و دستی کپی کنید."
          : undefined
      }
      htmlFor={inputId}
    >
      <div dir="ltr" className="input-shell" data-readonly="true">
        <input
          id={inputId}
          type="text"
          readOnly
          dir="ltr"
          className="text-left font-mono text-xs"
          value={value}
          onClick={(event) => event.currentTarget.select()}
        />
        <button
          type="button"
          dir="rtl"
          className="secondary min-h-9 shrink-0 gap-1 px-2.5 py-1 text-xs"
          onClick={() => {
            void handleCopy();
          }}
        >
          {status === "copied" ? (
            <>
              <Check className="h-3.5 w-3.5 text-success" />
              کپی شد
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              کپی
            </>
          )}
        </button>
      </div>
    </Field>
  );
}

export function ConfirmDialog({
  title,
  description,
  details,
  confirmLabel,
  busyLabel = "در حال انجام…",
  tone = "danger",
  busy,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  details?: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  tone?: "danger" | "primary";
  busy?: boolean;
  error?: string;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  return (
    <Modal title={title} close={onClose}>
      <div className="grid gap-3">
        <StatusBanner tone={tone === "danger" ? "error" : "warning"}>
          <p className="m-0 text-sm leading-6 text-foreground">{description}</p>
        </StatusBanner>
        {details ? (
          <div className="rounded-[10px] border border-border bg-surface-secondary/70 px-3.5 py-2.5 text-xs leading-6 text-muted">
            {details}
          </div>
        ) : null}
        {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
        <div className="actions mt-2 flex justify-end gap-2 border-t border-border/80 pt-3">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={onClose}
          >
            انصراف
          </button>
          <button
            type="button"
            className={tone === "danger" ? "danger" : "primary"}
            disabled={busy}
            onClick={() => {
              void onConfirm();
            }}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
