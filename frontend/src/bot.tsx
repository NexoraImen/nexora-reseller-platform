import { useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bot,
  ExternalLink,
  Home,
  KeyRound,
  Plug,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  api,
  digits,
  normalizeDigits,
  type AdminBotRow,
  type BotCustomButton,
  type BotMenuButton,
  type BotUiConfig,
  type Me,
  type TelegramBotItem,
} from "./api";
import { AnimatedTabs, MotionButton } from "./motion-ui";
import { errorText, Field } from "./shared-ui";
import {
  AdornedInput,
  CopyValueField,
  EmptyState,
  FormSection,
  PasswordInput,
  SkeletonRows,
  StatusBanner,
  ToggleSwitch,
} from "./ui-primitives";

const botStatusLabels: Record<string, string> = {
  unconfigured: "تنظیم‌نشده",
  active: "فعال",
  disabled: "غیرفعال",
  error: "خطای اتصال",
};

const DEFAULT_MENU_BUTTONS: BotMenuButton[] = [
  { key: "account", label: "👤 وضعیت حساب", enabled: true },
  { key: "wallet", label: "💰 کیف پول", enabled: true },
  { key: "plans", label: "🏷️ طرح‌ها و سود", enabled: true },
  { key: "buy", label: "🛒 ساخت مشتری و خرید", enabled: true },
  { key: "customers", label: "👥 فهرست مشتریان", enabled: true },
  { key: "search", label: "🔍 جست‌وجوی مشتری", enabled: true },
  { key: "orders", label: "📦 تاریخچهٔ سفارش‌ها", enabled: true },
  { key: "support", label: "🆘 پشتیبانی", enabled: true },
];

const MENU_KEY_HINTS: Record<string, string> = {
  account: "حساب",
  wallet: "کیف پول",
  plans: "طرح‌ها",
  buy: "خرید",
  customers: "مشتریان",
  search: "جست‌وجو",
  orders: "سفارش‌ها",
  support: "پشتیبانی",
};

const ALLOWED_URL_PREFIXES = ["https://", "tg://"];

function defaultUiConfig(): BotUiConfig {
  return {
    menu_buttons: DEFAULT_MENU_BUTTONS.map((item) => ({ ...item })),
    custom_buttons: [],
    support_text: "",
    channel_url: "",
    show_qr_on_delivery: true,
    show_link_on_delivery: true,
  };
}

function normalizeUiConfig(raw?: BotUiConfig | null): BotUiConfig {
  const defaults = defaultUiConfig();
  if (!raw) return defaults;
  const seen = new Set<string>();
  const validKeys = new Set(DEFAULT_MENU_BUTTONS.map((b) => b.key));
  const menu: BotMenuButton[] = [];
  for (const item of raw.menu_buttons ?? []) {
    if (!item || !validKeys.has(item.key) || seen.has(item.key)) continue;
    seen.add(item.key);
    menu.push({
      key: item.key,
      label: item.label || DEFAULT_MENU_BUTTONS.find((d) => d.key === item.key)?.label || item.key,
      enabled: Boolean(item.enabled),
    });
  }
  for (const fallback of DEFAULT_MENU_BUTTONS) {
    if (!seen.has(fallback.key)) menu.push({ ...fallback });
  }
  const custom: BotCustomButton[] = (raw.custom_buttons ?? []).slice(0, 4).map((btn, idx) => ({
    id: btn.id || `custom_${idx + 1}`,
    label: btn.label || "",
    type: btn.type === "url" ? "url" : "text",
    value: btn.value || "",
  }));
  return {
    menu_buttons: menu,
    custom_buttons: custom,
    support_text: raw.support_text ?? "",
    channel_url: raw.channel_url ?? "",
    show_qr_on_delivery: raw.show_qr_on_delivery ?? true,
    show_link_on_delivery: raw.show_link_on_delivery ?? true,
  };
}

function pairItems<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2));
  }
  return rows;
}

type PreviewAction =
  | { kind: "menu" }
  | { kind: "std"; key: string; label: string }
  | { kind: "custom"; button: BotCustomButton }
  | { kind: "channel"; url: string };

function SampleQrGraphic() {
  return (
    <div className="my-2 flex flex-col items-center gap-1.5 rounded-xl border border-border bg-surface p-3 text-center">
      <div className="grid size-24 place-items-center rounded-lg border border-border-strong bg-white p-2 text-[#111827]">
        <QrCode size={72} strokeWidth={1.6} aria-hidden="true" />
      </div>
      <span className="text-[10.5px] text-muted">کد QR اختصاصی اتصال سرویس</span>
    </div>
  );
}

function TelegramBotPreview({
  botFirstName,
  botUsername,
  resellerName,
  status,
  welcomeMessage,
  supportUsername,
  uiConfig,
}: {
  botFirstName: string;
  botUsername: string;
  resellerName: string;
  status: TelegramBotItem["status"];
  welcomeMessage: string;
  supportUsername: string;
  uiConfig: BotUiConfig;
}) {
  const [view, setView] = useState<PreviewAction>({ kind: "menu" });
  const [previewRole, setPreviewRole] = useState<"operator" | "customer">("operator");
  const title = botFirstName.trim() || resellerName.trim() || "ربات فروش نکسورا";
  const handle = botUsername.trim() ? `@${botUsername.trim().replace(/^@/, "")}` : "@your_bot";
  const avatarChar = title.charAt(0) || "ر";

  const enabledMenuButtons = uiConfig.menu_buttons.filter((b) => b.enabled);
  const stdRows = pairItems(enabledMenuButtons);
  const customRows = pairItems(uiConfig.custom_buttons);
  const cleanChannelUrl = uiConfig.channel_url.trim();
  const cleanSupportUser = supportUsername.trim().replace(/^@/, "");

  const renderSimulatedReply = () => {
    if (previewRole === "customer") {
      if (view.kind === "menu") {
        return {
          userPrompt: "/start",
          text:
            welcomeMessage.trim() ||
            `سلام! به ربات فروش ${resellerName || "نکسورا"} خوش آمدید.\nدستورها:\n/plans — مشاهدهٔ طرح‌ها\n/status — وضعیت اشتراک\n/support — پشتیبانی`,
          showDeliveryExtras: false,
        };
      }
      if (view.kind === "std" && view.key === "plans") {
        return {
          userPrompt: "🏷️ مشاهدهٔ طرح‌ها",
          text: "طرح‌های فعال اشتراک (صفحهٔ ۱ از ۱):\n• یک‌ماهه ۳۰ گیگ — ۱۲۰٬۰۰۰ تومان (۳۰ گیگابایت)\n• یک‌ماهه ۱۰۰ گیگ — ۲۸۰٬۰۰۰ تومان (۱۰۰ گیگابایت)\n\nبرای خرید، به پشتیبانی پیام دهید (/support).",
          showDeliveryExtras: false,
        };
      }
      if (view.kind === "std" && view.key === "account") {
        return {
          userPrompt: "📊 وضعیت اشتراک من",
          text: "اشتراک شما: sara_nx42\nوضعیت: فعال ✅\nطرح فعلی: یک‌ماهه ۳۰ گیگ (مصرف: ۶.۰ گیگابایت)\nحجم کل: ۳۰ گیگابایت | باقیمانده: ۲۴.۰ گیگابایت\nتاریخ انقضا: 2027-01-30",
          showDeliveryExtras: true,
        };
      }
    }

    if (view.kind === "menu") {
      return {
        userPrompt: "/start",
        text: `پنل عملیاتی نماینده «${resellerName || "نکسورا"}» در نکسورا\nیکی از بخش‌های زیر را انتخاب کنید:`,
        showDeliveryExtras: false,
      };
    }

    if (view.kind === "channel") {
      return {
        userPrompt: "📢 کانال اطلاع‌رسانی",
        text: `🔗 پیوند کانال اطلاع‌رسانی در تلگرام باز می‌شود:\n${view.url}`,
        showDeliveryExtras: false,
      };
    }

    if (view.kind === "custom") {
      if (view.button.type === "url") {
        return {
          userPrompt: view.button.label || "دکمهٔ لینک",
          text: `🔗 این دکمه کاربر را به نشانی زیر هدایت می‌کند:\n${view.button.value || "https://example.com"}`,
          showDeliveryExtras: false,
        };
      }
      return {
        userPrompt: view.button.label || "دکمهٔ متنی",
        text: view.button.value.trim() || "متن پاسخ دکمهٔ سفارشی هنوز وارد نشده است.",
        showDeliveryExtras: false,
      };
    }

    switch (view.key) {
      case "account":
        return {
          userPrompt: view.label,
          text: `👤 وضعیت حساب نمایندگی\n• نام: ${resellerName || "نمایندگی نمونه"}\n• وضعیت: فعال ✅\n• مشتریان فعال: ۱۲ از ۵۰`,
          showDeliveryExtras: false,
        };
      case "wallet":
        return {
          userPrompt: view.label,
          text: "💰 وضعیت کیف پول\n• موجودی قابل استفاده: ۱٬۲۵۰٬۰۰۰ تومان\n• مبلغ رزروشده: ۰ تومان",
          showDeliveryExtras: false,
        };
      case "plans":
        return {
          userPrompt: view.label,
          text: "🏷️ طرح‌های فعال شما\n1) یک‌ماهه ۳۰ گیگ — ۱۲۰٬۰۰۰ تومان (سود: ۲۵٬۰۰۰)\n2) یک‌ماهه ۱۰۰ گیگ — ۲۸۰٬۰۰۰ تومان (سود: ۵۰٬۰۰۰)",
          showDeliveryExtras: false,
        };
      case "buy":
        return {
          userPrompt: view.label,
          text: "✅ اشتراک جدید با موفقیت صادر شد!\n• مشتری: سارا محمدی\n• طرح: یک‌ماهه ۳۰ گیگ\n• نام کاربری: sara_nx42",
          showDeliveryExtras: true,
        };
      case "customers":
        return {
          userPrompt: view.label,
          text: "👥 فهرست مشتریان اخیر\n• سارا محمدی — فعال ✅ (۲۴ گیگ باقیمانده)\n• رضا کریمی — فعال ✅ (۱۴ روز باقیمانده)",
          showDeliveryExtras: false,
        };
      case "search":
        return {
          userPrompt: view.label,
          text: "🔍 نام مشتری یا نام کاربری سرویس را ارسال کنید تا پروندهٔ او را پیدا کنم.",
          showDeliveryExtras: false,
        };
      case "orders":
        return {
          userPrompt: view.label,
          text: "📦 سفارش‌های اخیر\n• #۴۰۲۱ — یک‌ماهه ۳۰ گیگ — تکمیل‌شده ✅\n• #۴۰۲۰ — سه‌ماهه نامحدود — تکمیل‌شده ✅",
          showDeliveryExtras: false,
        };
      case "support": {
        const body =
          uiConfig.support_text.trim() ||
          "برای پشتیبانی و راهنمایی، از طریق شناسهٔ زیر با ما در ارتباط باشید:";
        const handleLine = cleanSupportUser ? `\n\n📩 پشتیبانی: @${cleanSupportUser}` : "";
        return {
          userPrompt: view.label,
          text: `🆘 پشتیبانی\n${body}${handleLine}`,
          showDeliveryExtras: false,
        };
      }
      default:
        return {
          userPrompt: view.label,
          text: "پاسخ نمونهٔ ربات در این بخش نمایش داده می‌شود.",
          showDeliveryExtras: false,
        };
    }
  };

  const sim = renderSimulatedReply();

  return (
    <aside
      aria-label="پیش‌نمایش زندهٔ ربات"
      className="min-w-0 lg:sticky lg:top-20"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Sparkles size={14} className="text-accent-ink" aria-hidden="true" />
          پیش‌نمایش زندهٔ ربات
        </span>
        <div
          role="group"
          aria-label="نمای پیش‌نمایش ربات"
          className="inline-flex rounded-lg border border-border bg-surface-secondary p-0.5 text-[11px]"
        >
          <button
            type="button"
            aria-pressed={previewRole === "operator"}
            onClick={() => {
              setPreviewRole("operator");
              setView({ kind: "menu" });
            }}
            className={`min-h-7 rounded-md border-0 px-2 py-0.5 font-semibold transition ${
              previewRole === "operator" ? "bg-accent text-white" : "bg-transparent text-muted"
            }`}
          >
            نمای مدیر
          </button>
          <button
            type="button"
            aria-pressed={previewRole === "customer"}
            onClick={() => {
              setPreviewRole("customer");
              setView({ kind: "menu" });
            }}
            className={`min-h-7 rounded-md border-0 px-2 py-0.5 font-semibold transition ${
              previewRole === "customer" ? "bg-accent text-white" : "bg-transparent text-muted"
            }`}
          >
            نمای مشتری
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-[24px] border border-border-strong bg-surface shadow-lg">
        {/* Telegram Top Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-secondary/90 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="grid size-9 shrink-0 place-items-center rounded-full border border-accent-border bg-accent-soft text-sm font-bold text-accent-ink"
              aria-hidden="true"
            >
              {avatarChar}
            </span>
            <div className="min-w-0">
              <strong className="block truncate text-[13px] font-semibold text-foreground">
                {title}
              </strong>
              <div className="flex items-center gap-1.5 text-[11px] text-muted">
                <bdi dir="ltr" className="truncate">
                  {handle}
                </bdi>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    status === "active"
                      ? "font-medium text-success"
                      : status === "error"
                        ? "font-medium text-danger"
                        : status === "disabled"
                          ? "font-medium text-warning"
                          : "text-muted"
                  }
                >
                  {status === "active"
                    ? "ربات فعال"
                    : status === "error"
                      ? "خطای اتصال"
                      : status === "disabled"
                        ? "غیرفعال"
                        : "تنظیم‌نشده"}
                </span>
              </div>
            </div>
          </div>

          {view.kind !== "menu" && (
            <button
              type="button"
              className="secondary min-h-8 shrink-0 gap-1 rounded-full px-2.5 py-1 text-[11px]"
              onClick={() => setView({ kind: "menu" })}
              title="بازگشت به منوی اصلی"
            >
              <RotateCcw size={12} aria-hidden="true" />
              منو
            </button>
          )}
        </div>

        {/* Telegram Chat Canvas */}
        <div className="flex min-h-[390px] flex-col gap-3 bg-surface-tertiary/85 p-3.5">
          {/* Date chip */}
          <div className="mx-auto rounded-full border border-border/70 bg-surface/85 px-2.5 py-0.5 text-[10.5px] text-muted">
            امروز
          </div>

          {/* Outgoing user tap / command */}
          <div className="ms-auto max-w-[82%] rounded-2xl rounded-ee-sm border border-accent-border bg-accent-soft px-3 py-1.5 text-xs font-medium text-foreground shadow-2xs">
            <bdi
              dir={sim.userPrompt.startsWith("/") ? "ltr" : "auto"}
              className="break-words"
            >
              {sim.userPrompt}
            </bdi>
          </div>

          {/* Incoming Bot Message Bubble */}
          <div className="me-auto w-full max-w-[95%]">
            <div className="rounded-2xl rounded-es-sm border border-border bg-surface px-3.5 py-2.5 text-[12.5px] leading-6 text-foreground shadow-2xs">
              <p className="m-0 whitespace-pre-line break-words">{sim.text}</p>

              {sim.showDeliveryExtras && (
                <div className="mt-2">
                  {uiConfig.show_qr_on_delivery && <SampleQrGraphic />}
                  {uiConfig.show_link_on_delivery && (
                    <div className="mt-1.5 rounded-lg border border-border bg-surface-tertiary px-2.5 py-1.5 text-[11px]">
                      <span className="block text-[10px] text-muted">🔗 لینک اشتراک:</span>
                      <code dir="ltr" className="block truncate text-accent-ink">
                        https://sub.example.com/u/sara_nx42
                      </code>
                    </div>
                  )}
                  {!uiConfig.show_qr_on_delivery && !uiConfig.show_link_on_delivery && (
                    <p className="mt-1.5 mb-0 text-[11px] text-muted">
                      (ارسال خودکار کد QR و لینک اشتراک غیرفعال است؛ فقط مشخصات متنی ارسال می‌شود.)
                    </p>
                  )}
                </div>
              )}

              <span className="mt-1 block text-end text-[10px] text-muted tabular-nums">
                ۱۲:۳۰
              </span>
            </div>

            {/* Telegram Inline Keyboard */}
            <div className="mt-1.5 grid gap-1.5">
              {view.kind === "menu" ? (
                <>
                  {previewRole === "customer" ? (
                    <>
                      {[
                        { key: "plans", label: "🏷️ مشاهدهٔ طرح‌ها" },
                        { key: "account", label: "📊 وضعیت اشتراک من" },
                        { key: "support", label: "🆘 پشتیبانی" },
                      ].map((btn) => (
                        <button
                          key={`cust-${btn.key}`}
                          type="button"
                          onClick={() => setView({ kind: "std", key: btn.key, label: btn.label })}
                          className="flex min-h-9 w-full items-center justify-center rounded-xl border border-border-strong/80 bg-surface/95 px-2.5 py-1.5 text-center text-[11.5px] font-medium text-foreground shadow-2xs transition hover:border-accent-border hover:bg-accent-soft/55"
                        >
                          {btn.label}
                        </button>
                      ))}
                    </>
                  ) : (
                    stdRows.map((row, rowIdx) => (
                      <div
                        key={`std-row-${rowIdx}`}
                        className={`grid gap-1.5 ${row.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}
                      >
                        {row.map((btn) => (
                          <button
                            key={btn.key}
                            type="button"
                            onClick={() => setView({ kind: "std", key: btn.key, label: btn.label })}
                            className="flex min-h-9 w-full items-center justify-center rounded-xl border border-border-strong/80 bg-surface/95 px-2.5 py-1.5 text-center text-[11.5px] font-medium text-foreground shadow-2xs transition hover:border-accent-border hover:bg-accent-soft/55"
                          >
                            <span className="truncate">{btn.label}</span>
                          </button>
                        ))}
                      </div>
                    ))
                  )}

                  {customRows.map((row, rowIdx) => (
                    <div
                      key={`custom-row-${rowIdx}`}
                      className={`grid gap-1.5 ${row.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}
                    >
                      {row.map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => setView({ kind: "custom", button: btn })}
                          className="relative flex min-h-9 w-full items-center justify-center gap-1 rounded-xl border border-accent-border/75 bg-accent-soft/45 px-2.5 py-1.5 text-center text-[11.5px] font-medium text-foreground shadow-2xs transition hover:bg-accent-soft/80"
                        >
                          <span className="truncate">{btn.label || "دکمهٔ سفارشی"}</span>
                          {btn.type === "url" && (
                            <ExternalLink
                              size={11}
                              className="shrink-0 text-accent-ink"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      ))}
                    </div>
                  ))}

                  {cleanChannelUrl && (
                    <button
                      type="button"
                      onClick={() => setView({ kind: "channel", url: cleanChannelUrl })}
                      className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-accent-border/75 bg-accent-soft/45 px-2.5 py-1.5 text-center text-[11.5px] font-medium text-foreground shadow-2xs transition hover:bg-accent-soft/80"
                    >
                      <span>📢 کانال اطلاع‌رسانی</span>
                      <ExternalLink size={11} className="shrink-0 text-accent-ink" aria-hidden="true" />
                    </button>
                  )}

                  {enabledMenuButtons.length === 0 &&
                    uiConfig.custom_buttons.length === 0 &&
                    !cleanChannelUrl && (
                      <div className="rounded-xl border border-dashed border-border-strong bg-surface/60 px-3 py-2 text-center text-[11px] text-muted">
                        همهٔ دکمه‌های منو غیرفعال هستند.
                      </div>
                    )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setView({ kind: "menu" })}
                  className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-border-strong/80 bg-surface/95 px-3 py-1.5 text-[11.5px] font-medium text-foreground shadow-2xs transition hover:border-accent-border hover:bg-accent-soft/55"
                >
                  <Home size={13} aria-hidden="true" />
                  بازگشت به منوی اصلی
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Telegram Bottom Composer Mock */}
        <div className="flex items-center justify-between border-t border-border bg-surface-secondary/70 px-3.5 py-2.5 text-[11.5px] text-muted">
          <span>پیام یا دستور…</span>
          <span className="rounded-md border border-border bg-surface px-2 py-0.5 font-mono text-[10.5px]" dir="ltr">
            /start
          </span>
        </div>
      </div>
    </aside>
  );
}

type BotStudioMode = "reseller" | "admin-direct" | "admin-reseller";

function BotStudio({
  mode,
  resellerId,
  resellerName,
  onBack,
  refreshTrigger,
}: {
  mode: BotStudioMode;
  resellerId?: string;
  resellerName: string;
  onBack?: () => void;
  refreshTrigger: number;
}) {
  const [editorTab, setEditorTab] = useState<"studio" | "connection">("studio");
  const [bot, setBot] = useState<TelegramBotItem | null>(null);
  const [resolvedName, setResolvedName] = useState(resellerName);
  const [webhookPath, setWebhookPath] = useState<string | null>(null);
  const [webhookSecret, setWebhookSecret] = useState("");
  const [botToken, setBotToken] = useState("");
  const [ownerTelegramId, setOwnerTelegramId] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [supportUsername, setSupportUsername] = useState("");
  const [uiConfig, setUiConfig] = useState<BotUiConfig>(() => defaultUiConfig());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const canTestAndPair = true;
  const baseEndpoint =
    mode === "reseller"
      ? "/bot"
      : mode === "admin-direct"
        ? "/admin/direct-bot"
        : `/admin/resellers/${resellerId}/bot`;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setMessage("");
    setWebhookSecret("");
    setPairingCode("");
    setBotToken("");

    api<{
      data: {
        bot: TelegramBotItem;
        webhook_path: string | null;
        reseller_name?: string;
      };
    }>(baseEndpoint, "GET", undefined, controller.signal)
      .then((res) => {
        const nextBot = res.data.bot;
        setBot(nextBot);
        if (res.data.reseller_name) setResolvedName(res.data.reseller_name);
        setWebhookPath(res.data.webhook_path);
        setWelcomeMessage(nextBot.welcome_message ?? "");
        setSupportUsername(nextBot.support_username ?? "");
        setOwnerTelegramId(nextBot.owner_telegram_id ? String(nextBot.owner_telegram_id) : "");
        setUiConfig(normalizeUiConfig(nextBot.ui_config));
      })
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [baseEndpoint, refreshTrigger]);

  function updateMenuButton(index: number, patch: Partial<BotMenuButton>) {
    setUiConfig((prev) => ({
      ...prev,
      menu_buttons: prev.menu_buttons.map((item, idx) =>
        idx === index ? { ...item, ...patch } : item,
      ),
    }));
  }

  function moveMenuButton(index: number, direction: -1 | 1) {
    setUiConfig((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.menu_buttons.length) return prev;
      const list = [...prev.menu_buttons];
      const [moved] = list.splice(index, 1);
      list.splice(target, 0, moved);
      return { ...prev, menu_buttons: list };
    });
  }

  function resetMenuButtons() {
    setUiConfig((prev) => ({
      ...prev,
      menu_buttons: DEFAULT_MENU_BUTTONS.map((item) => ({ ...item })),
    }));
  }

  function addCustomButton() {
    setUiConfig((prev) => {
      if (prev.custom_buttons.length >= 4) return prev;
      const id = `custom_${Date.now().toString(36).slice(-6)}`;
      return {
        ...prev,
        custom_buttons: [
          ...prev.custom_buttons,
          { id, label: "", type: "text", value: "" },
        ],
      };
    });
  }

  function updateCustomButton(index: number, patch: Partial<BotCustomButton>) {
    setUiConfig((prev) => ({
      ...prev,
      custom_buttons: prev.custom_buttons.map((btn, idx) =>
        idx === index ? { ...btn, ...patch } : btn,
      ),
    }));
  }

  function removeCustomButton(index: number) {
    setUiConfig((prev) => ({
      ...prev,
      custom_buttons: prev.custom_buttons.filter((_, idx) => idx !== index),
    }));
  }

  async function saveBot(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setMessage("");
    setWebhookSecret("");

    if (!bot?.has_token && !botToken.trim()) {
      setEditorTab("connection");
      setError("وارد کردن توکن ربات تلگرام در تب «تنظیمات اتصال» برای ثبت اولیه الزامی است.");
      return;
    }

    const rawOwner = ownerTelegramId.trim();
    let parsedOwnerId: number | null = null;
    if (rawOwner) {
      const cleanOwner = normalizeDigits(rawOwner).replace(/\s/g, "");
      if (!/^\d+$/.test(cleanOwner)) {
        setEditorTab("connection");
        setError("شناسهٔ عددی تلگرام مدیر باید یک عدد صحیح مثبت باشد.");
        return;
      }
      const numericOwner = Number(cleanOwner);
      if (!Number.isSafeInteger(numericOwner) || numericOwner < 1) {
        setEditorTab("connection");
        setError("شناسهٔ عددی تلگرام مدیر باید عددی صحیح و بزرگ‌تر از صفر باشد.");
        return;
      }
      parsedOwnerId = numericOwner;
    }

    const trimmedChannel = uiConfig.channel_url.trim();
    if (
      trimmedChannel &&
      !ALLOWED_URL_PREFIXES.some((prefix) => trimmedChannel.startsWith(prefix))
    ) {
      setEditorTab("studio");
      setError("لینک کانال تلگرام باید با https:// یا tg:// شروع شود.");
      return;
    }

    for (const item of uiConfig.menu_buttons) {
      const label = item.label.trim();
      if (!label || label.length > 36) {
        setEditorTab("studio");
        setError("عنوان هر دکمهٔ منوی اصلی باید بین ۱ تا ۳۶ نویسه باشد.");
        return;
      }
    }

    for (const btn of uiConfig.custom_buttons) {
      const label = btn.label.trim();
      const val = btn.value.trim();
      if (!label || label.length > 36) {
        setEditorTab("studio");
        setError("عنوان هر دکمهٔ سفارشی باید بین ۱ تا ۳۶ نویسه باشد.");
        return;
      }
      if (!val || val.length > 500) {
        setEditorTab("studio");
        setError("مقدار یا متن پاسخ هر دکمهٔ سفارشی الزامی است (حداکثر ۵۰۰ نویسه).");
        return;
      }
      if (
        btn.type === "url" &&
        !ALLOWED_URL_PREFIXES.some((prefix) => val.startsWith(prefix))
      ) {
        setEditorTab("studio");
        setError(`نشانی دکمهٔ «${label}» باید با https:// یا tg:// شروع شود.`);
        return;
      }
    }

    const cleanUiConfig: BotUiConfig = {
      menu_buttons: uiConfig.menu_buttons.map((item) => ({
        key: item.key,
        label: item.label.trim(),
        enabled: item.enabled,
      })),
      custom_buttons: uiConfig.custom_buttons.map((btn, idx) => ({
        id: btn.id || `custom_${idx + 1}`,
        label: btn.label.trim(),
        type: btn.type,
        value: btn.value.trim(),
      })),
      support_text: uiConfig.support_text.trim(),
      channel_url: trimmedChannel,
      show_qr_on_delivery: uiConfig.show_qr_on_delivery,
      show_link_on_delivery: uiConfig.show_link_on_delivery,
    };

    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        welcome_message: welcomeMessage,
        support_username: supportUsername.replace(/^@/, "").trim(),
        owner_telegram_id: parsedOwnerId,
        ui_config: cleanUiConfig,
      };
      if (botToken.trim()) payload.bot_token = botToken.trim();
      const res = await api<{
        data: { bot: TelegramBotItem; webhook_path: string; webhook_secret?: string };
      }>(baseEndpoint, "PUT", payload);
      setBot(res.data.bot);
      setUiConfig(normalizeUiConfig(res.data.bot.ui_config));
      setWebhookPath(res.data.webhook_path);
      if (res.data.webhook_secret) setWebhookSecret(res.data.webhook_secret);
      setBotToken("");
      setMessage("تنظیمات و شخصی‌سازی ربات تلگرام ذخیره شد.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function runConnectivityTest() {
    if (!canTestAndPair || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const endpoint =
        mode === "admin-direct"
          ? "/admin/direct-bot/test"
          : mode === "admin-reseller"
            ? `/admin/resellers/${resellerId}/bot/test`
            : "/bot/test";
      const res = await api<{
        data: {
          ok: boolean;
          message: string;
          bot: TelegramBotItem;
          webhook_info?: {
            url_set: boolean;
            url_matches: boolean | null;
            pending_update_count: number;
            last_error_message: string;
          } | null;
        };
      }>(endpoint, "POST");
      setBot(res.data.bot);
      if (res.data.ok) {
        const wh = res.data.webhook_info;
        const whNote = wh
          ? wh.url_set
            ? ` (وب‌هوک متصل · صف انتظار: ${digits(wh.pending_update_count)}${wh.last_error_message ? ` · خطا: ${wh.last_error_message}` : ""})`
            : " (هشدار: وب‌هوک هنوز روی تلگرام ثبت نشده است)"
          : "";
        setMessage(`${res.data.message}${whNote}`);
      } else setError(res.data.message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function requestPairingCode() {
    if (!canTestAndPair || busy) return;
    setBusy(true);
    setError("");
    try {
      const endpoint =
        mode === "admin-direct"
          ? "/admin/direct-bot/pairing-code"
          : mode === "admin-reseller"
            ? `/admin/resellers/${resellerId}/bot/pairing-code`
            : "/bot/pairing-code";
      const res = await api<{ data: { code: string; expires_at: string } }>(
        endpoint,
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

  if (loading && !bot) {
    return (
      <section className="panel">
        <SkeletonRows rows={5} />
      </section>
    );
  }

  return (
    <div className="grid gap-4">
      {onBack && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-border bg-surface px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              className="secondary min-h-8 shrink-0 px-3 py-1 text-xs"
              onClick={onBack}
            >
              <ArrowRight size={14} aria-hidden="true" />
              بازگشت به فهرست ربات‌ها
            </button>
            <span className="truncate text-sm font-semibold text-foreground">
              {mode === "admin-direct" ? "ربات شخصی مدیر" : resolvedName}
            </span>
          </div>
          {mode === "admin-direct" && (
            <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-ink">
              پورتفوی مستقیم مدیر
            </span>
          )}
        </div>
      )}

      {message && (
        <StatusBanner
          tone="success"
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
        <StatusBanner tone="error">
          <p className="m-0 text-sm">{error}</p>
        </StatusBanner>
      )}

      {/* Compact Live Status Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="flex items-center justify-between gap-2 rounded-panel border border-border bg-surface px-3.5 py-2.5 text-xs">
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
        <div className="flex items-center justify-between gap-2 rounded-panel border border-border bg-surface px-3.5 py-2.5 text-xs">
          <span className="text-muted">شناسهٔ ربات</span>
          <strong dir="ltr" className="truncate text-foreground">
            {bot?.bot_username ? `@${bot.bot_username}` : "—"}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-panel border border-border bg-surface px-3.5 py-2.5 text-xs">
          <span className="text-muted">حساب مدیر متصل</span>
          <strong dir="ltr" className="truncate text-foreground tabular-nums">
            {bot?.owner_telegram_id ? bot.owner_telegram_id : "متصل‌نشده"}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-panel border border-border bg-surface px-3.5 py-2.5 text-xs">
          <span className="text-muted">پیام‌های دریافتی</span>
          <strong className="tabular-nums text-foreground">
            {digits(bot?.updates_count ?? 0)}
          </strong>
        </div>
      </div>

      {(bot?.status === "error" || (bot?.status as string) === "failed") && bot?.last_error && (
        <StatusBanner tone="error" className="text-xs">
          <span className="block font-medium">آخرین خطای اتصال:</span>
          <span className="mt-0.5 block break-words">{bot.last_error}</span>
        </StatusBanner>
      )}

      {/* Studio Editor + Side-by-Side Live Interactive Phone Preview */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="panel min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <AnimatedTabs
              layoutPrefix={`bot-studio-tabs-${mode}-${resellerId ?? "self"}`}
              label="بخش‌های تنظیم ربات"
              value={editorTab}
              onChange={setEditorTab}
              items={[
                { id: "studio", label: "شخصی‌سازی و دکمه‌ها", icon: <Sliders size={14} /> },
                {
                  id: "connection",
                  label: bot?.has_token ? "تنظیمات اتصال" : "تنظیمات اتصال (توکن)",
                  icon: <Plug size={14} />,
                },
              ]}
            />
            {!bot?.has_token && editorTab === "studio" && (
              <button
                type="button"
                className="text-button text-xs"
                onClick={() => setEditorTab("connection")}
              >
                ثبت توکن BotFather ←
              </button>
            )}
          </div>

          <form className="grid gap-4" onSubmit={saveBot}>
            {editorTab === "studio" ? (
              <>
                <FormSection
                  title="پیام خوش‌آمدگویی و پشتیبانی"
                  description="متن نمایش‌داده‌شده پس از دستور /start و اطلاعات ارتباطی با پشتیبانی و کانال شما"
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
                  <div className="grid gap-3 sm:grid-cols-2">
                    <AdornedInput
                      label="شناسهٔ پشتیبانی تلگرام"
                      dir="ltr"
                      prefix="@"
                      value={supportUsername.replace(/^@/, "")}
                      onChange={(e) => setSupportUsername(e.target.value)}
                      maxLength={64}
                      placeholder="nexora_support"
                    />
                    <AdornedInput
                      label="لینک کانال تلگرام (اختیاری)"
                      dir="ltr"
                      value={uiConfig.channel_url}
                      onChange={(e) =>
                        setUiConfig((prev) => ({ ...prev, channel_url: e.target.value }))
                      }
                      maxLength={250}
                      placeholder="https://t.me/your_channel"
                    />
                  </div>
                  <Field label="متن پاسخ دکمهٔ پشتیبانی (اختیاری)">
                    <textarea
                      rows={2}
                      value={uiConfig.support_text}
                      onChange={(e) =>
                        setUiConfig((prev) => ({ ...prev, support_text: e.target.value }))
                      }
                      maxLength={500}
                      placeholder="پاسخ‌گویی همه‌روزه از ساعت ۹ تا ۲۳ از طریق پشتیبانی تلگرام…"
                    />
                  </Field>
                </FormSection>

                <FormSection
                  title="دکمه‌های منوی اصلی ربات"
                  description="عنوان هر دکمه را ویرایش کنید، نمایش آن را خاموش/روشن نمایید یا ترتیب نمایش را جابه‌جا کنید."
                >
                  <div className="mb-2 flex justify-end">
                    <button
                      type="button"
                      className="text-button text-xs"
                      onClick={resetMenuButtons}
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      بازنشانی چینش پیش‌فرض
                    </button>
                  </div>
                  <div className="grid gap-2">
                    {uiConfig.menu_buttons.map((item, idx) => (
                      <div
                        key={item.key}
                        className={`flex flex-wrap items-center gap-2 rounded-control border px-2.5 py-2 transition sm:flex-nowrap ${
                          item.enabled
                            ? "border-border bg-surface-tertiary"
                            : "border-dashed border-border bg-surface-tertiary/45 opacity-75"
                        }`}
                      >
                        <div className="inline-flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            className="secondary min-h-8 px-1.5 py-1 text-xs"
                            disabled={idx === 0}
                            aria-label={`انتقال دکمهٔ ${MENU_KEY_HINTS[item.key] ?? item.key} به بالا`}
                            onClick={() => moveMenuButton(idx, -1)}
                          >
                            <ArrowUp size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="secondary min-h-8 px-1.5 py-1 text-xs"
                            disabled={idx === uiConfig.menu_buttons.length - 1}
                            aria-label={`انتقال دکمهٔ ${MENU_KEY_HINTS[item.key] ?? item.key} به پایین`}
                            onClick={() => moveMenuButton(idx, 1)}
                          >
                            <ArrowDown size={13} aria-hidden="true" />
                          </button>
                        </div>

                        <input
                          type="text"
                          value={item.label}
                          maxLength={36}
                          aria-label={`عنوان دکمهٔ ${MENU_KEY_HINTS[item.key] ?? item.key}`}
                          onChange={(e) => updateMenuButton(idx, { label: e.target.value })}
                          className="min-h-8 min-w-0 flex-1 text-xs"
                        />

                        <span className="hidden shrink-0 rounded bg-surface-secondary px-1.5 py-0.5 text-[10.5px] text-muted sm:inline">
                          {MENU_KEY_HINTS[item.key] ?? item.key}
                        </span>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.enabled}
                          aria-label={`نمایش دکمهٔ ${MENU_KEY_HINTS[item.key] ?? item.key}`}
                          className="switch-btn shrink-0"
                          onClick={() => updateMenuButton(idx, { enabled: !item.enabled })}
                        >
                          <span className="switch-thumb" />
                        </button>
                      </div>
                    ))}
                  </div>
                </FormSection>

                <FormSection
                  title={`دکمه‌های سفارشی اضافه (${digits(uiConfig.custom_buttons.length)} از ۴)`}
                  description="دکمه‌های دلخواه برای لینک به آموزش، کانال، سایت یا نمایش یک پیام راهنمای فوری"
                >
                  <div className="grid gap-2.5">
                    {uiConfig.custom_buttons.length === 0 ? (
                      <p className="m-0 rounded-control border border-dashed border-border-strong bg-surface-tertiary/60 px-3 py-2.5 text-xs text-muted">
                        دکمهٔ سفارشی اضافه نشده است. می‌توانید تا ۴ دکمهٔ لینکی یا پاسخ متنی اضافه کنید.
                      </p>
                    ) : (
                      uiConfig.custom_buttons.map((btn, idx) => (
                        <div
                          key={btn.id}
                          className="grid gap-2.5 rounded-control border border-border bg-surface-tertiary p-3"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={btn.label}
                              maxLength={36}
                              aria-label={`عنوان دکمهٔ سفارشی ${idx + 1}`}
                              placeholder="عنوان دکمه (مثلاً 📘 راهنمای اتصال)"
                              onChange={(e) => updateCustomButton(idx, { label: e.target.value })}
                              className="min-h-9 min-w-[160px] flex-1 text-xs"
                            />
                            <div className="inline-flex rounded-control border border-border bg-surface p-0.5 text-[11.5px]">
                              <button
                                type="button"
                                className={`min-h-7 rounded-md px-2.5 py-1 font-medium transition ${
                                  btn.type === "text"
                                    ? "bg-accent-soft text-accent-ink"
                                    : "bg-transparent text-muted"
                                }`}
                                onClick={() => updateCustomButton(idx, { type: "text" })}
                              >
                                پاسخ متنی
                              </button>
                              <button
                                type="button"
                                className={`min-h-7 rounded-md px-2.5 py-1 font-medium transition ${
                                  btn.type === "url"
                                    ? "bg-accent-soft text-accent-ink"
                                    : "bg-transparent text-muted"
                                }`}
                                onClick={() => updateCustomButton(idx, { type: "url" })}
                              >
                                لینک اینترنتی/تلگرام
                              </button>
                            </div>
                            <button
                              type="button"
                              className="danger min-h-8 shrink-0 px-2 py-1 text-xs"
                              aria-label={`حذف دکمهٔ سفارشی ${idx + 1}`}
                              onClick={() => removeCustomButton(idx)}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          </div>

                          {btn.type === "url" ? (
                            <input
                              type="url"
                              dir="ltr"
                              value={btn.value}
                              maxLength={500}
                              aria-label={`نشانی دکمهٔ سفارشی ${idx + 1}`}
                              placeholder="https://t.me/... یا https://example.com"
                              onChange={(e) => updateCustomButton(idx, { value: e.target.value })}
                              className="min-h-9 text-xs"
                            />
                          ) : (
                            <textarea
                              rows={2}
                              value={btn.value}
                              maxLength={500}
                              aria-label={`متن پاسخ دکمهٔ سفارشی ${idx + 1}`}
                              placeholder="متنی که هنگام کلیک کاربر روی این دکمه ارسال می‌شود…"
                              onChange={(e) => updateCustomButton(idx, { value: e.target.value })}
                              className="text-xs"
                            />
                          )}
                        </div>
                      ))
                    )}

                    {uiConfig.custom_buttons.length < 4 && (
                      <div>
                        <button
                          type="button"
                          className="secondary min-h-9 px-3 py-1.5 text-xs"
                          onClick={addCustomButton}
                        >
                          <Plus size={14} aria-hidden="true" />
                          افزودن دکمهٔ سفارشی
                        </button>
                      </div>
                    )}
                  </div>
                </FormSection>

                <FormSection
                  title="تنظیمات تحویل اشتراک"
                  description="انتخاب اقلامی که بلافاصله پس از صدور یا تمدید اشتراک در چت تلگرام ارسال می‌شوند"
                >
                  <div className="grid gap-2">
                    <ToggleSwitch
                      label="ارسال خودکار کد QR"
                      description="تصویر کد QR اتصال به‌صورت خودکار پس از ساخت اشتراک ارسال شود."
                      checked={uiConfig.show_qr_on_delivery}
                      onChange={(next) =>
                        setUiConfig((prev) => ({ ...prev, show_qr_on_delivery: next }))
                      }
                    />
                    <ToggleSwitch
                      label="ارسال لینک اشتراک"
                      description="لینک مستقیم اشتراک برای کپی و واردکردن سریع در اپلیکیشن نمایش داده شود."
                      checked={uiConfig.show_link_on_delivery}
                      onChange={(next) =>
                        setUiConfig((prev) => ({ ...prev, show_link_on_delivery: next }))
                      }
                    />
                  </div>
                </FormSection>
              </>
            ) : (
              <>
                <FormSection
                  title="اتصال به BotFather و هویت مدیر"
                  description="توکن به‌صورت رمزنگاری‌شده در سرور ذخیره می‌شود و هرگز پس از ذخیره نمایش داده نمی‌شود."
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
                    showLabel="نمایش توکن"
                    hideLabel="مخفی‌سازی توکن"
                  />
                  <AdornedInput
                    label="شناسهٔ عددی تلگرام مدیر"
                    hint="برای دسترسی کامل به منوی مدیریت از تلگرام (یا از کد جفت‌سازی زیر استفاده کنید)"
                    dir="ltr"
                    inputMode="numeric"
                    value={ownerTelegramId}
                    onChange={(e) => setOwnerTelegramId(e.target.value)}
                    placeholder="مثلاً 123456789"
                    suffix="ID"
                  />

                  {bot?.has_token && canTestAndPair && (
                    <div className="mt-1 flex flex-wrap gap-2">
                      <button
                        className="secondary text-xs"
                        type="button"
                        disabled={busy}
                        onClick={runConnectivityTest}
                      >
                        <Activity size={15} aria-hidden="true" />
                        تست اتصال
                      </button>
                      <button
                        className="secondary text-xs"
                        type="button"
                        disabled={busy}
                        onClick={requestPairingCode}
                      >
                        <KeyRound size={15} aria-hidden="true" />
                        دریافت کد اتصال مدیر
                      </button>
                    </div>
                  )}

                  {pairingCode && (
                    <div className="mt-2 rounded-control border border-accent-border bg-accent-soft/35 p-3">
                      <CopyValueField
                        label="دستور اتصال مدیر (در ربات ارسال کنید، ۱۵ دقیقه اعتبار):"
                        value={pairingCode}
                      />
                    </div>
                  )}

                  <details className="mt-2 rounded-control border border-border bg-surface-tertiary/70 px-3 py-2 text-xs text-muted">
                    <summary className="cursor-pointer font-semibold text-foreground">
                      اگر پیام «ارتباط برقرار نشد» یا خطای اتصال به تلگرام می‌گیرید (راهنمای رفع مشکل)
                    </summary>
                    <div className="mt-2 grid gap-1.5 leading-6">
                      <p className="m-0">
                        هنگام ذخیرهٔ توکن، سرور پنل به <bdi dir="ltr" className="font-mono text-foreground">api.telegram.org</bdi> وصل می‌شود تا توکن را تأیید و وب‌هوک را ثبت کند.
                      </p>
                      <p className="m-0">
                        اگر سرور پنل در ایران یا شبکه‌ای است که دسترسی مستقیم به تلگرام محدود است، یک رلهٔ کلودفلر یا پروکسی بسازید و در فایل <bdi dir="ltr" className="font-mono text-foreground">.env</bdi> سرور، متغیر <bdi dir="ltr" className="font-mono text-foreground">TELEGRAM_API_BASE_URL</bdi> یا <bdi dir="ltr" className="font-mono text-foreground">TELEGRAM_PROXY_URL</bdi> را تنظیم کرده و سرویس را ری‌استارت کنید.
                      </p>
                    </div>
                  </details>
                </FormSection>

                {webhookPath && (
                  <FormSection
                    title="مسیر وب‌هوک اختصاصی"
                    description="در صورت نیاز به تنظیم دستی وب‌هوک، نشانی زیر را به دامنهٔ سرور خود متصل کنید."
                  >
                    <CopyValueField label="مسیر وب‌هوک" value={webhookPath} />
                  </FormSection>
                )}

                <p className="m-0 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs leading-[1.85] text-muted">
                  دستورات مدیر متصل:{" "}
                  <code dir="ltr">
                    /start /account /wallet /plans /buy /customers /search /orders /support
                  </code>
                  <br />
                  دستورات مشتریان: <code dir="ltr">/start /plans /status /support</code>
                </p>
              </>
            )}

            <div className="sticky-save-bar">
              <span className="text-xs text-muted">
                تغییرات بلافاصله در پیش‌نمایش زنده دیده می‌شوند و با ذخیره در ربات واقعی اعمال می‌گردند.
              </span>
              <button className="primary" type="submit" disabled={busy}>
                <ShieldCheck size={16} aria-hidden="true" />
                {busy ? "در حال بررسی و ذخیره…" : "تأیید و ذخیرهٔ ربات"}
              </button>
            </div>
          </form>
        </section>

        <TelegramBotPreview
          botFirstName={bot?.bot_first_name ?? ""}
          botUsername={bot?.bot_username ?? ""}
          resellerName={resolvedName}
          status={bot?.status ?? "unconfigured"}
          welcomeMessage={welcomeMessage}
          supportUsername={supportUsername}
          uiConfig={uiConfig}
        />
      </div>
    </div>
  );
}

type AdminEditingTarget =
  | { type: "direct" }
  | { type: "reseller"; resellerId: string; resellerName: string };

export default function BotPage({ me }: { me: Me }) {
  const admin = me.role === "admin";
  const [adminBots, setAdminBots] = useState<AdminBotRow[]>([]);
  const [editingTarget, setEditingTarget] = useState<AdminEditingTarget | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!admin || editingTarget !== null) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<{ data: AdminBotRow[] }>("/admin/bots", "GET", undefined, controller.signal)
      .then((res) => setAdminBots(res.data))
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [admin, editingTarget, revision]);

  async function toggleAdminBot(row: AdminBotRow) {
    if (busy) return;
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

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="ربات تلگرام اختصاصی">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            ربات تلگرام اختصاصی
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {admin
              ? "پایش سلامت، مدیریت ربات شخصی مدیر و شخصی‌سازی دکمه‌های ربات هر نماینده"
              : "اتصال ربات BotFather، چیدمان دکمه‌ها، پیام خوش‌آمدگویی و پیش‌نمایش زندهٔ تعاملی"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {admin && editingTarget === null && (
            <MotionButton
              className="primary px-3.5"
              onClick={() => setEditingTarget({ type: "direct" })}
            >
              <Bot size={16} aria-hidden="true" />
              ربات شخصی مدیر
            </MotionButton>
          )}
          {(!admin || editingTarget === null) && (
            <MotionButton
              className="secondary px-3.5"
              disabled={admin && editingTarget === null ? loading : false}
              onClick={() => setRevision((v) => v + 1)}
            >
              <RefreshCw size={16} aria-hidden="true" />
              تازه‌سازی
            </MotionButton>
          )}
        </div>
      </header>

      {admin ? (
        editingTarget ? (
          <BotStudio
            mode={editingTarget.type === "direct" ? "admin-direct" : "admin-reseller"}
            resellerId={editingTarget.type === "reseller" ? editingTarget.resellerId : undefined}
            resellerName={
              editingTarget.type === "direct" ? "ربات شخصی مدیر" : editingTarget.resellerName
            }
            onBack={() => {
              setEditingTarget(null);
              setRevision((v) => v + 1);
            }}
            refreshTrigger={revision}
          />
        ) : (
          <>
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
                <span>{message}</span>
              </StatusBanner>
            )}

            {error && (
              <StatusBanner tone="error" className="mb-4">
                <p className="m-0 text-sm">{error}</p>
              </StatusBanner>
            )}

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
                            <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
                              <span>{row.reseller_name}</span>
                              {row.is_direct_admin && (
                                <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-accent-ink">
                                  شخصی مدیر
                                </span>
                              )}
                            </div>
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
                            <div className="row-actions flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                className="secondary min-h-8 px-2.5 py-1 text-xs"
                                onClick={() =>
                                  setEditingTarget(
                                    row.is_direct_admin
                                      ? { type: "direct" }
                                      : {
                                          type: "reseller",
                                          resellerId: row.reseller_id,
                                          resellerName: row.reseller_name,
                                        },
                                  )
                                }
                              >
                                <Sliders size={13} aria-hidden="true" />
                                شخصی‌سازی و پیش‌نمایش
                              </button>
                              {row.bot.has_token && (
                                <MotionButton
                                  className={
                                    row.bot.status === "active"
                                      ? "danger min-h-8 px-2.5 py-1 text-xs"
                                      : "secondary min-h-8 px-2.5 py-1 text-xs"
                                  }
                                  disabled={busy}
                                  onClick={() => toggleAdminBot(row)}
                                >
                                  <Power size={13} aria-hidden="true" />
                                  {row.bot.status === "active" ? "غیرفعال‌سازی" : "فعال‌سازی"}
                                </MotionButton>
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
                  description="با ایجاد حساب نماینده، وضعیت ربات تلگرام اختصاصی آن‌ها اینجا نمایش داده می‌شود. همچنین می‌توانید «ربات شخصی مدیر» را از بالا پیکربندی کنید."
                />
              )}
            </section>
          </>
        )
      ) : (
        <BotStudio
          mode="reseller"
          resellerName={me.reseller?.name ?? "نمایندگی شما"}
          refreshTrigger={revision}
        />
      )}
    </section>
  );
}
