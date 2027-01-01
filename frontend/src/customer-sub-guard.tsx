import { useCallback, useEffect, useRef, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Globe,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
} from "lucide-react";
import {
  api,
  digits,
  normalizeDigits,
  type CustomerSubAccessLogItem,
  type CustomerSubGuardConfig,
  type CustomerSubGuardState,
} from "./api";
import { errorText, Field } from "./shared-ui";
import { SkeletonRows, StatusBanner, ToggleSwitch } from "./ui-primitives";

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

  // Per-customer configurable draft state
  const [guardEnabled, setGuardEnabled] = useState(false);
  const [hwidEnabled, setHwidEnabled] = useState(true);
  const [ipLockEnabled, setIpLockEnabled] = useState(true);
  const [ipMatchMode, setIpMatchMode] = useState<"exact" | "subnet24">("exact");
  const [autoSuspend, setAutoSuspend] = useState(false);
  const [happOnly, setHappOnly] = useState(false);
  const [maxDevicesDraft, setMaxDevicesDraft] = useState("1");

  const refreshControllerRef = useRef<AbortController | null>(null);

  const syncDraftFromState = useCallback((next: CustomerSubGuardState) => {
    setGuardEnabled(Boolean(next.guard_enabled));
    setHwidEnabled(Boolean(next.guard_hwid_enabled));
    setIpLockEnabled(Boolean(next.guard_ip_lock_enabled));
    setIpMatchMode(next.guard_ip_match_mode === "subnet24" ? "subnet24" : "exact");
    setAutoSuspend(Boolean(next.guard_auto_suspend_on_violation));
    setHappOnly(Boolean(next.guard_happ_only));
    setMaxDevicesDraft(String(next.max_sub_devices ?? next.effective_max_devices ?? 1));
  }, []);

  const loadState = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const res = await api<{ data: CustomerSubGuardState }>(endpoint, "GET", undefined, signal);
        if (!signal?.aborted) {
          setState(res.data);
          syncDraftFromState(res.data);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") setError(errorText(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [endpoint, syncDraftFromState],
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
        | "update_config"
        | "inherit_default"
        | "remove_device"
        | "toggle_device_block";
      max_sub_devices?: number | null;
      device_id?: string;
      sub_guard_config?: CustomerSubGuardConfig;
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
      syncDraftFromState(res.data);
      setNotice(successMsg);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function saveCustomerPolicy() {
    const parsedLimit = Math.max(
      1,
      Math.min(20, Number(normalizeDigits(maxDevicesDraft).replace(/\D/g, "")) || 1),
    );
    setMaxDevicesDraft(String(parsedLimit));
    void runAction(
      {
        action: "update_config",
        max_sub_devices: parsedLimit,
        sub_guard_config: {
          guard_enabled: guardEnabled,
          guard_hwid_enabled: hwidEnabled,
          guard_ip_lock_enabled: ipLockEnabled,
          guard_ip_match_mode: ipMatchMode,
          guard_auto_suspend_on_violation: autoSuspend,
          guard_happ_only: happOnly,
        },
      },
      guardEnabled
        ? `محدودیت اختصاصی این مشتری ذخیره شد (سقف ${digits(parsedLimit)} دستگاه/IP).`
        : "محافظت و محدودیت IP برای این مشتری غیرفعال شد.",
    );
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
  const policyLockedForReseller = Boolean(!admin && state.locked_by_admin);
  const canEditPolicy = editable && !policyLockedForReseller;
  const parsedDraftLimit = Math.max(
    1,
    Math.min(20, Number(normalizeDigits(maxDevicesDraft).replace(/\D/g, "")) || 1),
  );
  const policyDirty =
    guardEnabled !== Boolean(state.guard_enabled) ||
    hwidEnabled !== Boolean(state.guard_hwid_enabled) ||
    ipLockEnabled !== Boolean(state.guard_ip_lock_enabled) ||
    ipMatchMode !== (state.guard_ip_match_mode === "subnet24" ? "subnet24" : "exact") ||
    autoSuspend !== Boolean(state.guard_auto_suspend_on_violation) ||
    happOnly !== Boolean(state.guard_happ_only) ||
    parsedDraftLimit !== (state.max_sub_devices ?? state.effective_max_devices ?? 1);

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

      {policyLockedForReseller && (
        <StatusBanner tone="warning" className="text-xs">
          <span>
            <strong>سیاست ضد اشتراک‌گذاری توسط مدیر سامانه قفل شده است.</strong> وضعیت قفل و دستگاه‌های این
            مشتری قابل مشاهده و ریست است، اما تغییر قواعد محدودیت فقط توسط مدیر ممکن است.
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

      {/* Per-Customer Violation & IP-Limit Configuration Card */}
      <div className="grid min-w-0 gap-3 rounded-control border border-border bg-surface-tertiary p-3.5">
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
            <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-muted">
              {state.guard_policy_source === "customer"
                ? "تنظیم اختصاصی این مشتری"
                : state.guard_policy_source === "global_locked"
                  ? "قفل‌شده توسط مدیر"
                  : "پیش‌فرض پنل"}
            </span>
          </div>

          <button
            type="button"
            className="secondary min-h-9 shrink-0 px-2.5 py-1 text-[11.5px]"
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

        {canEditPolicy && (
          <div className="grid min-w-0 gap-3 border-t border-border pt-3">
            <ToggleSwitch
              checked={guardEnabled}
              onChange={setGuardEnabled}
              disabled={busy}
              label="فعال‌سازی محدودیت IP و دستگاه برای این مشتری"
              description="کنترل اختصاصی تخلف، سقف دستگاه و قطع خودکار فقط برای همین اشتراک"
            />

            {guardEnabled && (
              <div className="grid min-w-0 gap-3">
                <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <ToggleSwitch
                    checked={ipLockEnabled}
                    onChange={setIpLockEnabled}
                    disabled={busy}
                    label="ثبت و قفل IP (V2Ray / V2Box)"
                    description="ثبت اولین IP و مسدودی ورود با IP غیرمجاز"
                  />
                  <ToggleSwitch
                    checked={hwidEnabled}
                    onChange={setHwidEnabled}
                    disabled={busy}
                    label="قفل سخت‌افزاری HWID (Happ)"
                    description="قفل روی شناسهٔ سخت‌افزاری گوشی"
                  />
                  <ToggleSwitch
                    checked={autoSuspend}
                    onChange={setAutoSuspend}
                    disabled={busy}
                    label="قطع خودکار ساب در صورت تخلف"
                    description="قفل فوری لینک تا آزادسازی دستی از پنل"
                  />
                  <ToggleSwitch
                    checked={happOnly}
                    onChange={setHappOnly}
                    disabled={busy}
                    label="الزام فقط اپلیکیشن Happ"
                    description="رد کلاینت‌های بدون شناسهٔ دستگاه"
                  />
                </div>

                <div className="grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-2">
                  <Field group label="سقف دستگاه / IP مجاز این مشتری (۱ تا ۲۰)">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 2, 3, 5].map((num) => (
                        <button
                          key={num}
                          type="button"
                          disabled={busy}
                          onClick={() => setMaxDevicesDraft(String(num))}
                          className={`min-h-9 rounded-control border px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${
                            parsedDraftLimit === num
                              ? "border-accent bg-accent-soft text-accent-ink"
                              : "border-border bg-surface text-muted hover:text-foreground"
                          }`}
                        >
                          {digits(num)} کاربره
                        </button>
                      ))}
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        aria-label="عدد دلخواه سقف دستگاه یا IP"
                        disabled={busy}
                        value={maxDevicesDraft}
                        onChange={(e) =>
                          setMaxDevicesDraft(
                            normalizeDigits(e.target.value).replace(/\D/g, "").slice(0, 2),
                          )
                        }
                        onBlur={() => setMaxDevicesDraft(String(parsedDraftLimit))}
                        className="min-h-9 w-16 px-2 py-1 text-center font-mono text-xs"
                      />
                    </div>
                  </Field>

                  <Field group label="دقت تطابق IP (برای V2Ray / V2Box)">
                    <div className="grid grid-cols-2 gap-1 rounded-control border border-border bg-surface p-1">
                      {[
                        { id: "exact" as const, label: "IP دقیق" },
                        { id: "subnet24" as const, label: "رنج /24" },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={ipMatchMode === opt.id}
                          disabled={busy || !ipLockEnabled}
                          onClick={() => setIpMatchMode(opt.id)}
                          className={`min-h-8 rounded px-2 py-1 text-[11.5px] font-semibold ${
                            ipMatchMode === opt.id
                              ? "bg-accent text-white"
                              : "bg-transparent text-muted"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </Field>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="primary min-h-9 px-3.5 py-1.5 text-xs"
                  disabled={busy || (!policyDirty && Boolean(state.has_custom_config))}
                  onClick={saveCustomerPolicy}
                >
                  <Save size={13} aria-hidden="true" />
                  {busy ? "در حال ذخیره…" : "ذخیرهٔ تنظیمات این مشتری"}
                </button>
                {state.has_custom_config && (
                  <button
                    type="button"
                    className="secondary min-h-9 px-3 py-1.5 text-[11.5px]"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        { action: "inherit_default" },
                        "تنظیم اختصاصی حذف شد و این مشتری از پیش‌فرض پنل پیروی می‌کند.",
                      )
                    }
                  >
                    بازگشت به پیش‌فرض پنل
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  className="secondary min-h-9 px-2.5 py-1 text-[11.5px]"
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
                  className="secondary min-h-9 px-2.5 py-1 text-[11.5px]"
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
          </div>
        )}

        {editable && policyLockedForReseller && (
          <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-2.5">
            <button
              type="button"
              className="secondary min-h-9 px-2.5 py-1 text-[11.5px]"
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
              {state.sub_guard_locked ? "آزادسازی قفل" : "قفل دستی ساب"}
            </button>
            <button
              type="button"
              className="secondary min-h-9 px-2.5 py-1 text-[11.5px]"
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
        )}
      </div>

      {/* Registered Devices & IPs */}
      <div className="grid min-w-0 gap-2">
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
          <div className="grid min-w-0 gap-1.5">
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
      <div className="grid min-w-0 gap-2">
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
