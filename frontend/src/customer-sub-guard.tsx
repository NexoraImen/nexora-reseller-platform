import { useCallback, useEffect, useRef, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Globe,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
} from "lucide-react";
import {
  api,
  digits,
  type CustomerSubAccessLogItem,
  type CustomerSubGuardState,
} from "./api";
import { errorText } from "./shared-ui";
import { SkeletonRows, StatusBanner } from "./ui-primitives";

const ACCESS_ACTION_META: Record<
  CustomerSubAccessLogItem["action"],
  { label: string; tone: string }
> = {
  registered: { label: "ثبت دستگاه / IP جدید", tone: "bg-accent-soft text-accent-ink" },
  allowed: { label: "دسترسی مجاز", tone: "bg-success-soft text-success" },
  blocked_locked: { label: "مسدود (اشتراک قفل‌شده)", tone: "bg-danger-soft text-danger" },
  blocked_hwid_limit: { label: "مسدود (سقف دستگاه Happ)", tone: "bg-danger-soft text-danger" },
  blocked_ip_limit: { label: "مسدود (ورود با IP غیرمجاز)", tone: "bg-danger-soft text-danger" },
  blocked_happ_only: { label: "مسدود (الزام اپلیکیشن Happ)", tone: "bg-warning-soft text-warning" },
  blocked_manual: { label: "مسدود دستی", tone: "bg-danger-soft text-danger" },
};

export function CustomerSubGuardPanel({
  customerId,
  admin,
  canManage,
}: {
  customerId: string;
  admin: boolean;
  canManage: boolean;
}) {
  const endpoint = admin
    ? `/admin/customers/${customerId}/sub-guard`
    : `/customers/${customerId}/sub-guard`;

  const [state, setState] = useState<CustomerSubGuardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refreshControllerRef = useRef<AbortController | null>(null);

  const loadState = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const res = await api<{ data: CustomerSubGuardState }>(endpoint, "GET", undefined, signal);
        if (!signal?.aborted) setState(res.data);
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") setError(errorText(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [endpoint],
  );

  useEffect(() => {
    setState(null);
    const controller = new AbortController();
    refreshControllerRef.current?.abort();
    refreshControllerRef.current = controller;
    void loadState(controller.signal);
    return () => controller.abort();
  }, [loadState]);

  async function runAction(
    payload: {
      action:
        | "reset_all"
        | "unlock"
        | "lock"
        | "set_limit"
        | "remove_device"
        | "toggle_device_block";
      max_sub_devices?: number | null;
      device_id?: string;
    },
    successMsg: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{ data: CustomerSubGuardState }>(endpoint, "POST", payload);
      setState(res.data);
      setNotice(successMsg);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading && !state) {
    return <SkeletonRows rows={4} />;
  }

  if (!state) {
    return (
      <StatusBanner tone="error" className="text-xs">
        {error || "اطلاعات دستگاه‌ها و قفل IP دریافت نشد."}
      </StatusBanner>
    );
  }

  const editable = admin || canManage;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3.5 text-xs">
      {notice && (
        <StatusBanner tone="success" className="text-xs">
          {notice}
        </StatusBanner>
      )}
      {error && (
        <StatusBanner tone="error" className="text-xs">
          {error}
        </StatusBanner>
      )}

      {!state.guard_enabled && (
        <StatusBanner tone="warning" className="text-xs">
          <span>
            <strong>قفل دستگاه/IP در تنظیمات پنل غیرفعال است.</strong> برای ثبت خودکار IP و قفل
            تک‌کاربره (Happ HWID + V2Ray/V2Box IP)، از بخش{" "}
            <strong>
              {admin ? "سیستم و تنظیمات ← فیلتر و کاستومایز ساب" : "مشتریان ← برند و فیلتر ساب V2Ray"}
            </strong>{" "}
            گزینهٔ قفل دستگاه و IP را فعال کنید.
          </span>
        </StatusBanner>
      )}

      {state.sub_guard_locked && (
        <StatusBanner tone="error" className="text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert size={15} aria-hidden="true" />
              این اشتراک به‌دلیل ورود از IP یا دستگاه غیرمجاز قفل و قطع شده است.
            </span>
            {editable && (
              <button
                type="button"
                className="primary min-h-8 px-3 py-1 text-xs"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    { action: "reset_all" },
                    "قفل اشتراک باز شد و تمام IPها/دستگاه‌های قبلی ریست شدند.",
                  )
                }
              >
                <Unlock size={13} aria-hidden="true" />
                بازکردن قفل و ریست IPها
              </button>
            )}
          </div>
        </StatusBanner>
      )}

      {/* Summary & Quick Controls */}
      <div className="grid gap-3 rounded-control border border-border bg-surface-tertiary p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
                state.sub_guard_locked
                  ? "bg-danger-soft text-danger"
                  : state.guard_enabled
                    ? "bg-success-soft text-success"
                    : "bg-surface text-muted"
              }`}
            >
              {state.sub_guard_locked ? (
                <>
                  <Lock size={12} aria-hidden="true" />
                  مسدود / قفل‌شده
                </>
              ) : state.guard_enabled ? (
                <>
                  <ShieldCheck size={12} aria-hidden="true" />
                  محافظت فعال ({digits(state.registered_count)} از {digits(state.effective_max_devices)})
                </>
              ) : (
                "محافظت غیرفعال"
              )}
            </span>
            {state.guard_enabled && (
              <span className="text-[11px] text-muted">
                {state.guard_hwid_enabled ? "Happ HWID" : ""}
                {state.guard_hwid_enabled && state.guard_ip_lock_enabled ? " + " : ""}
                {state.guard_ip_lock_enabled
                  ? `قفل IP (${state.guard_ip_match_mode === "subnet24" ? "رنج /24" : "دقیق"})`
                  : ""}
                {state.guard_auto_suspend_on_violation ? " · قطع کامل هنگام تخلف" : ""}
              </span>
            )}
          </div>

          <button
            type="button"
            className="secondary min-h-9 px-2.5 py-1 text-[11.5px]"
            disabled={loading || busy}
            onClick={() => {
              refreshControllerRef.current?.abort();
              const ctrl = new AbortController();
              refreshControllerRef.current = ctrl;
              void loadState(ctrl.signal);
            }}
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} aria-hidden="true" />
            بروزرسانی
          </button>
        </div>

        {editable && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted">سقف دستگاه/IP این مشتری:</span>
              {[
                { label: "پیش‌فرض", val: null },
                { label: "۱ کاربره", val: 1 },
                { label: "۲ کاربره", val: 2 },
                { label: "۳ کاربره", val: 3 },
                { label: "۵ کاربره", val: 5 },
              ].map((opt) => {
                const active = state.max_sub_devices === opt.val;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        { action: "set_limit", max_sub_devices: opt.val },
                        opt.val === null
                          ? "سقف دستگاه این مشتری به حالت پیش‌فرض پنل برگشت."
                          : `سقف مجاز این مشتری روی ${digits(opt.val)} دستگاه/IP تنظیم شد.`,
                      )
                    }
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? "border-accent bg-accent-soft text-accent-ink"
                        : "border-border bg-surface text-muted hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="secondary min-h-8 px-2.5 py-1 text-[11.5px]"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    { action: state.sub_guard_locked ? "unlock" : "lock" },
                    state.sub_guard_locked
                      ? "قفل اشتراک باز شد."
                      : "لینک ساب این مشتری به‌صورت دستی قفل شد.",
                  )
                }
              >
                {state.sub_guard_locked ? (
                  <>
                    <Unlock size={12} aria-hidden="true" />
                    آزادسازی قفل
                  </>
                ) : (
                  <>
                    <Lock size={12} aria-hidden="true" />
                    قفل دستی ساب
                  </>
                )}
              </button>
              <button
                type="button"
                className="secondary min-h-8 px-2.5 py-1 text-[11.5px]"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    { action: "reset_all" },
                    "همهٔ دستگاه‌ها و IPهای ثبت‌شده پاک و قفل اشتراک آزاد شد.",
                  )
                }
              >
                <RotateCcw size={12} aria-hidden="true" />
                ریست همهٔ IP/دستگاه‌ها
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Registered Devices & IPs */}
      <div className="grid gap-2">
        <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-foreground">
          <Smartphone size={14} className="text-accent-ink" aria-hidden="true" />
          دستگاه‌ها و IPهای ثبت‌شده ({digits(state.devices.length)})
        </h3>
        {state.devices.length === 0 ? (
          <p className="m-0 rounded-control border border-dashed border-border bg-surface-tertiary p-3 text-center text-muted">
            هنوز هیچ دستگاه یا IP برای این مشتری ثبت نشده است (به‌محض اولین آپدیت ساب در Happ، V2Ray یا
            V2Box اینجا ثبت می‌شود).
          </p>
        ) : (
          <div className="grid gap-1.5">
            {state.devices.map((dev) => (
              <div
                key={dev.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-control border px-3 py-2 ${
                  dev.is_blocked
                    ? "border-danger/40 bg-danger-soft/40"
                    : "border-border bg-surface"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                        dev.lock_type === "hwid"
                          ? "bg-accent-soft text-accent-ink"
                          : "bg-surface-tertiary text-foreground"
                      }`}
                    >
                      {dev.lock_type === "hwid" ? (
                        <>
                          <Smartphone size={11} aria-hidden="true" />
                          HWID
                        </>
                      ) : (
                        <>
                          <Globe size={11} aria-hidden="true" />
                          IP
                        </>
                      )}
                    </span>
                    <bdi dir="ltr" className="font-mono text-xs font-bold text-foreground">
                      {dev.lock_type === "ip" ? dev.identifier : dev.last_ip || dev.identifier}
                    </bdi>
                    {dev.app_name && (
                      <span className="rounded bg-surface-tertiary px-1.5 py-0.5 font-mono text-[10.5px] text-muted">
                        {dev.app_name}
                      </span>
                    )}
                    {dev.is_blocked && (
                      <span className="rounded bg-danger-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-danger">
                        مسدود
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    {dev.lock_type === "hwid" && (
                      <span dir="ltr" className="font-mono text-[10.5px]">
                        ID: {dev.identifier.slice(0, 14)}…
                      </span>
                    )}
                    {(dev.device_model || dev.device_os) && (
                      <span>
                        {[dev.device_model, dev.device_os].filter(Boolean).join(" · ")}
                      </span>
                    )}
                    <span className="tabular-nums">{digits(dev.hit_count)} بار آپدیت</span>
                    <span>
                      آخرین اتصال: {new Date(dev.last_seen_at).toLocaleString("fa-IR")}
                    </span>
                  </div>
                </div>

                {editable && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      className="secondary min-h-8 px-2 py-1 text-[11px]"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          { action: "toggle_device_block", device_id: dev.id },
                          dev.is_blocked
                            ? "مسدودی این دستگاه/IP برداشته شد."
                            : "این دستگاه/IP مسدود شد.",
                        )
                      }
                    >
                      {dev.is_blocked ? (
                        <>
                          <CheckCircle2 size={12} aria-hidden="true" />
                          آزاد
                        </>
                      ) : (
                        <>
                          <Ban size={12} aria-hidden="true" />
                          مسدود
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="danger min-h-8 px-2 py-1 text-[11px]"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          { action: "remove_device", device_id: dev.id },
                          "دستگاه/IP حذف شد و ظرفیت آزاد گردید.",
                        )
                      }
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      حذف
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Access & Blocked Attempts Log */}
      <div className="grid gap-2">
        <h3 className="m-0 text-xs font-bold text-foreground">
          گزارش آخرین تلاش‌های دریافت ساب ({digits(state.recent_logs.length)})
        </h3>
        {state.recent_logs.length === 0 ? (
          <p className="m-0 text-xs text-muted">هنوز درخواستی ثبت نشده است.</p>
        ) : (
          <div className="max-h-52 overflow-y-auto rounded-control border border-border bg-surface-tertiary p-2">
            <div className="grid gap-1">
              {state.recent_logs.map((log) => {
                const meta = ACCESS_ACTION_META[log.action] ?? {
                  label: log.action,
                  tone: "bg-surface text-muted",
                };
                return (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded bg-surface px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <bdi dir="ltr" className="font-mono font-semibold text-foreground">
                        {log.client_ip || "—"}
                      </bdi>
                      <span className="rounded bg-surface-tertiary px-1.5 py-0.5 font-mono text-[10px] text-muted">
                        {log.app_name || "—"}
                      </span>
                      {log.device_model && (
                        <span className="text-[10.5px] text-muted">{log.device_model}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${meta.tone}`}>
                        {meta.label}
                      </span>
                      <span className="tabular-nums text-muted">
                        {new Date(log.created_at).toLocaleString("fa-IR")}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
