import { useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  Bot,
  KeyRound,
  Power,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  digits,
  normalizeDigits,
  type AdminBotRow,
  type Me,
  type TelegramBotItem,
} from "./api";
import { MotionButton } from "./motion-ui";
import { errorText, Field } from "./shared-ui";
import {
  AdornedInput,
  CopyValueField,
  EmptyState,
  FormSection,
  PasswordInput,
  SkeletonRows,
  StatusBanner,
} from "./ui-primitives";

const botStatusLabels: Record<string, string> = {
  unconfigured: "تنظیم‌نشده",
  active: "فعال",
  disabled: "غیرفعال",
  error: "خطای اتصال",
};

export default function BotPage({ me }: { me: Me }) {
  const admin = me.role === "admin";
  const [adminBots, setAdminBots] = useState<AdminBotRow[]>([]);
  const [bot, setBot] = useState<TelegramBotItem | null>(null);
  const [webhookPath, setWebhookPath] = useState<string | null>(null);
  const [webhookSecret, setWebhookSecret] = useState("");
  const [botToken, setBotToken] = useState("");
  const [ownerTelegramId, setOwnerTelegramId] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [supportUsername, setSupportUsername] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    if (admin) {
      api<{ data: AdminBotRow[] }>("/admin/bots", "GET", undefined, controller.signal)
        .then((res) => setAdminBots(res.data))
        .catch((err) => {
          if (err.name !== "AbortError") setError(errorText(err));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else {
      api<{ data: { bot: TelegramBotItem; webhook_path: string | null } }>(
        "/bot",
        "GET",
        undefined,
        controller.signal,
      )
        .then((res) => {
          setBot(res.data.bot);
          setWebhookPath(res.data.webhook_path);
          setWelcomeMessage(res.data.bot.welcome_message ?? "");
          setSupportUsername(res.data.bot.support_username ?? "");
          setOwnerTelegramId(
            res.data.bot.owner_telegram_id ? String(res.data.bot.owner_telegram_id) : "",
          );
        })
        .catch((err) => {
          if (err.name !== "AbortError") setError(errorText(err));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    return () => controller.abort();
  }, [admin, revision]);

  async function saveResellerBot(event: FormEvent) {
    event.preventDefault();
    if (!bot?.has_token && !botToken.trim()) {
      setError("وارد کردن توکن ربات تلگرام برای ثبت اولیه الزامی است.");
      return;
    }
    const rawOwner = ownerTelegramId.trim();
    let parsedOwnerId: number | null = null;
    if (rawOwner) {
      const cleanOwner = normalizeDigits(rawOwner).replace(/\s/g, "");
      if (!/^\d+$/.test(cleanOwner)) {
        setError("شناسهٔ عددی تلگرام مدیر باید یک عدد صحیح مثبت باشد.");
        return;
      }
      const numericOwner = Number(cleanOwner);
      if (!Number.isSafeInteger(numericOwner) || numericOwner < 1) {
        setError("شناسهٔ عددی تلگرام مدیر باید عددی صحیح و بزرگ‌تر از صفر باشد.");
        return;
      }
      parsedOwnerId = numericOwner;
    }
    setBusy(true);
    setError("");
    setMessage("");
    setWebhookSecret("");
    try {
      const payload: Record<string, unknown> = {
        welcome_message: welcomeMessage,
        support_username: supportUsername,
        owner_telegram_id: parsedOwnerId,
      };
      if (botToken.trim()) payload.bot_token = botToken.trim();
      const res = await api<{
        data: { bot: TelegramBotItem; webhook_path: string; webhook_secret?: string };
      }>("/bot", "PUT", payload);
      setBot(res.data.bot);
      setWebhookPath(res.data.webhook_path);
      if (res.data.webhook_secret) setWebhookSecret(res.data.webhook_secret);
      setBotToken("");
      setMessage("تنظیمات ربات تلگرام ذخیره و با رمزنگاری امن نگهداری شد.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function runConnectivityTest() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await api<{ data: { ok: boolean; message: string; bot: TelegramBotItem } }>(
        "/bot/test",
        "POST",
      );
      setBot(res.data.bot);
      if (res.data.ok) setMessage(res.data.message);
      else setError(res.data.message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleAdminBot(row: AdminBotRow) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const next = row.bot.status === "active" ? "disabled" : "active";
      await api(`/admin/resellers/${row.reseller_id}/bot/status`, "POST", { status: next });
      setMessage(`وضعیت ربات «${row.reseller_name}» به‌روزرسانی شد.`);
      setRevision((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function requestPairingCode() {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ data: { code: string; expires_at: string } }>(
        "/bot/pairing-code",
        "POST",
        {},
      );
      setPairingCode(`/link ${res.data.code}`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="ربات تلگرام اختصاصی">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            ربات تلگرام اختصاصی
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {admin
              ? "پایش سلامت، وضعیت اتصال و فعال/غیرفعال‌سازی ربات هر نماینده (توکن‌ها رمزنگاری‌شده هستند)"
              : "اتصال ربات ساخته شده در BotFather، شخصی‌سازی پیام خوش‌آمدگویی و تست اتصال"}
          </p>
        </div>
        <MotionButton
          className="secondary px-3.5"
          disabled={loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          <RefreshCw size={16} aria-hidden="true" />
          تازه‌سازی
        </MotionButton>
      </header>

      {message && (
        <StatusBanner
          tone="success"
          className="mb-4"
          action={
            <button className="text-button text-xs" type="button" onClick={() => setMessage("")}>
              بستن
            </button>
          }
        >
          <div className="grid gap-2">
            <span>{message}</span>
            {webhookSecret && (
              <div className="grid gap-1.5 rounded-control border border-border bg-surface p-3 text-xs">
                <CopyValueField
                  label="کلید یک‌بارنمایش وب‌هوک (در هدر X-Telegram-Bot-Api-Secret-Token استفاده شود)"
                  value={webhookSecret}
                />
              </div>
            )}
          </div>
        </StatusBanner>
      )}

      {error && (
        <StatusBanner tone="error" className="mb-4">
          <p className="m-0 text-sm">{error}</p>
        </StatusBanner>
      )}

      {admin ? (
        <section className="panel">
          {loading ? (
            <SkeletonRows rows={4} />
          ) : adminBots.length ? (
            <div className="table-scroll overflow-x-auto">
              <table className="w-full border-collapse text-start text-[13px]">
                <thead>
                  <tr>
                    <th>نماینده</th>
                    <th>ربات تلگرام</th>
                    <th>وضعیت</th>
                    <th>پیام‌های پردازش‌شده</th>
                    <th className="text-end">کنترل</th>
                  </tr>
                </thead>
                <tbody>
                  {adminBots.map((row) => (
                    <tr key={row.reseller_id}>
                      <td className="font-medium text-foreground">
                        <span className="mobile-label" aria-hidden="true">نماینده</span>
                        {row.reseller_name}
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">ربات</span>
                        {row.bot.bot_username ? (
                          <div className="grid gap-0.5">
                            <bdi dir="ltr" className="font-medium text-foreground">
                              @{row.bot.bot_username}
                            </bdi>
                            <span className="text-[11px] text-muted" dir="ltr">
                              {row.bot.token_hint}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted">ثبت نشده</span>
                        )}
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">وضعیت</span>
                        <div className="min-w-0 text-end md:text-start">
                          <span
                            className={`badge ${
                              row.bot.status === "active"
                                ? "active"
                                : row.bot.status === "error" || (row.bot.status as string) === "failed"
                                  ? "archived"
                                  : "inactive"
                            }`}
                          >
                            {botStatusLabels[row.bot.status] ?? row.bot.status}
                          </span>
                          {(row.bot.status === "error" || (row.bot.status as string) === "failed") &&
                            row.bot.last_error && (
                              <span className="mt-1 block max-w-[240px] break-words text-[11px] text-danger">
                                {row.bot.last_error}
                              </span>
                            )}
                        </div>
                      </td>
                      <td className="tabular-nums text-muted">
                        <span className="mobile-label" aria-hidden="true">رویدادها</span>
                        {digits(row.bot.updates_count)}
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">کنترل</span>
                        <div className="row-actions flex justify-end">
                          {row.bot.has_token ? (
                            <MotionButton
                              className={row.bot.status === "active" ? "danger px-3 py-1.5 text-xs" : "secondary px-3 py-1.5 text-xs"}
                              disabled={busy}
                              onClick={() => toggleAdminBot(row)}
                            >
                              <Power size={14} aria-hidden="true" />
                              {row.bot.status === "active" ? "غیرفعال‌سازی" : "فعال‌سازی"}
                            </MotionButton>
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={<Bot size={24} aria-hidden="true" />}
              title="هنوز نماینده‌ای ثبت نشده است"
              description="با ایجاد حساب نماینده، وضعیت ربات تلگرام اختصاصی آن‌ها اینجا نمایش داده می‌شود."
            />
          )}
        </section>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
          <section className="panel">
            <h2 className="m-0 mb-4 text-base font-semibold text-foreground">
              پیکربندی ربات تلگرام
            </h2>
            <form className="grid gap-3.5" onSubmit={saveResellerBot}>
              <FormSection
                title="اتصال به BotFather و هویت مدیر"
                description="توکن به‌صورت رمزنگاری‌شده در سرور ذخیره می‌شود و برای اتصال مدیر می‌توانید کد جفت‌سازی بسازید."
              >
                <PasswordInput
                  label={
                    bot?.has_token
                      ? `توکن ربات جدید (اختیاری — توکن فعلی: ${bot.token_hint})`
                      : "توکن ربات از ربات‌ساز تلگرام (الزامی)"
                  }
                  value={botToken}
                  onChange={setBotToken}
                  placeholder="123456:ABC-DEF..."
                  autoComplete="off"
                  required={!bot?.has_token}
                  showLabel="نمایش توکن"
                  hideLabel="مخفی‌سازی توکن"
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <AdornedInput
                    label="شناسهٔ عددی تلگرام مدیر نمایندگی"
                    hint="برای دسترسی کامل به منوی مدیریت از تلگرام"
                    dir="ltr"
                    inputMode="numeric"
                    value={ownerTelegramId}
                    onChange={(e) => setOwnerTelegramId(e.target.value)}
                    placeholder="مثلاً 123456789"
                    suffix="ID"
                  />
                  <AdornedInput
                    label="شناسهٔ پشتیبانی تلگرام"
                    hint="برای دکمهٔ پشتیبانی مشتریان داخل ربات"
                    dir="ltr"
                    prefix="@"
                    value={supportUsername.replace(/^@/, "")}
                    onChange={(e) => setSupportUsername(e.target.value)}
                    maxLength={64}
                    placeholder="nexora_support"
                  />
                </div>
              </FormSection>

              <FormSection
                title="متن و تجربهٔ خوش‌آمدگویی"
                description="پیام نخست پس از اجرای دستور /start توسط کاربران ربات"
              >
                <Field label="پیام خوش‌آمدگویی ربات (/start)">
                  <textarea
                    rows={3}
                    value={welcomeMessage}
                    onChange={(e) => setWelcomeMessage(e.target.value)}
                    maxLength={1000}
                    placeholder="سلام! به ربات فروش اشتراک خوش آمدید..."
                  />
                </Field>
              </FormSection>

              <div className="mt-1 flex flex-wrap gap-2">
                <button className="primary" type="submit" disabled={busy}>
                  <ShieldCheck size={16} aria-hidden="true" />
                  {busy ? "در حال بررسی و ذخیره…" : "تأیید و ذخیرهٔ ربات"}
                </button>
                {bot?.has_token && (
                  <>
                    <button
                      className="secondary"
                      type="button"
                      disabled={busy}
                      onClick={runConnectivityTest}
                    >
                      <Activity size={16} aria-hidden="true" />
                      تست اتصال
                    </button>
                    <button
                      className="secondary"
                      type="button"
                      disabled={busy}
                      onClick={requestPairingCode}
                    >
                      <KeyRound size={16} aria-hidden="true" />
                      دریافت کد اتصال مدیر
                    </button>
                  </>
                )}
              </div>
              {pairingCode && (
                <div className="mt-2 rounded-control border border-accent-border bg-accent-soft/35 p-3">
                  <CopyValueField
                    label="دستور اتصال مدیر (در ربات ارسال کنید، ۱۵ دقیقه اعتبار):"
                    value={pairingCode}
                  />
                </div>
              )}
            </form>
          </section>

          <section className="panel flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="m-0 text-base font-semibold text-foreground">وضعیت فعلی</h2>
              <Bot size={18} className="text-accent-ink" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs">
              <span className="text-muted">وضعیت ربات</span>
              <span
                className={`badge ${
                  bot?.status === "active"
                    ? "active"
                    : bot?.status === "error" || (bot?.status as string) === "failed"
                      ? "archived"
                      : "inactive"
                }`}
              >
                {botStatusLabels[bot?.status ?? "unconfigured"] ?? bot?.status}
              </span>
            </div>
            {(bot?.status === "error" || (bot?.status as string) === "failed") &&
              bot?.last_error && (
                <StatusBanner tone="error" className="text-xs">
                  <span className="block font-medium">آخرین خطای اتصال:</span>
                  <span className="mt-0.5 block break-words">{bot.last_error}</span>
                </StatusBanner>
              )}
            <div className="flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs">
              <span className="text-muted">شناسهٔ ربات</span>
              <strong dir="ltr" className="text-foreground">
                {bot?.bot_username ? `@${bot.bot_username}` : "—"}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs">
              <span className="text-muted">حساب مدیر متصل</span>
              <strong dir="ltr" className="text-foreground tabular-nums">
                {bot?.owner_telegram_id ? bot.owner_telegram_id : "متصل‌نشده"}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs">
              <span className="text-muted">پیام‌های دریافتی</span>
              <strong className="tabular-nums text-foreground">
                {digits(bot?.updates_count ?? 0)}
              </strong>
            </div>
            {webhookPath && (
              <div className="rounded-control border border-border bg-surface-tertiary p-3 text-xs">
                <span className="block text-muted">مسیر وب‌هوک اختصاصی:</span>
                <code dir="ltr" className="mt-1 block break-all text-[11.5px] text-foreground">
                  {webhookPath}
                </code>
              </div>
            )}
            <p className="mt-auto mb-0 text-xs leading-[1.8] text-muted">
              دستورات مدیر متصل: <code dir="ltr">/start /account /wallet /plans /buy /customers /search /orders /support</code>
              <br />
              دستورات مشتریان: <code dir="ltr">/start /plans /status /support</code>
            </p>
          </section>
        </div>
      )}
    </section>
  );
}
