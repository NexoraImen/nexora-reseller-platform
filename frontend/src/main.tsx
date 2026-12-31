import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AnimatePresence,
  domMax,
  LazyMotion,
  MotionConfig,
  useReducedMotion,
} from "motion/react";
import * as m from "motion/react-m";
import {
  BarChart3,
  Bot,
  ChevronRight,
  FileText,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Tags,
  Users,
  Wallet,
} from "lucide-react";
import { api, ApiError, type Me } from "./api";
import Login from "./login";
import { MotionButton } from "./motion-ui";
import { errorText, Modal } from "./shared-ui";
import { SkeletonRows, StatusBanner } from "./ui-primitives";
const Overview = lazy(() => import("./dashboard").then((m) => ({ default: m.Overview })));
const Records = lazy(() => import("./records"));
const AuditPage = lazy(() => import("./audit"));
const WalletPage = lazy(() => import("./wallet"));
const OrdersPage = lazy(() => import("./orders"));
const PlansPage = lazy(() => import("./plans"));
const BotPage = lazy(() => import("./bot"));
const ReportsPage = lazy(() => import("./reports"));
const ConnectixClientsPage = lazy(() => import("./connectix-clients"));
const SystemPage = lazy(() => import("./system"));
import "./styles.css";

const screenPermissions: Record<string, string> = {
  overview: "customers.read",
  records: "customers.read",
  orders: "orders.read",
  plans: "plans.read",
  bot: "bot.manage",
  wallet: "wallet.read",
  reports: "reports.read",
};

const resellerScreenOrder = [
  "overview",
  "records",
  "orders",
  "plans",
  "bot",
  "wallet",
  "reports",
] as const;

function canAccessScreen(
  role: Me["role"],
  permissions: string[],
  screenId: string,
): boolean {
  if (role === "admin") return true;
  if (screenId === "orders") {
    return (
      permissions.includes("orders.read") ||
      (permissions.includes("customers.create") &&
        permissions.includes("subscriptions.create")) ||
      permissions.includes("subscriptions.renew")
    );
  }
  const required = screenPermissions[screenId];
  return Boolean(required && permissions.includes(required));
}

type ThemeMode = "dark" | "light";

function getInitialTheme(): ThemeMode {
  try {
    return localStorage.getItem("nexora-theme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function applyTheme(theme: ThemeMode) {
  if (theme === "dark") {
    document.documentElement.dataset.theme = "dark";
  } else {
    delete document.documentElement.dataset.theme;
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", theme === "dark" ? "#080b12" : "#f4f3fa");
  }
  try {
    localStorage.setItem("nexora-theme", theme);
  } catch {
    // Storage unavailable in restricted browser modes
  }
}

function App() {
  const reducedMotion = useReducedMotion();
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [screen, setScreen] = useState("overview");
  const [createCustomerIntent, setCreateCustomerIntent] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!drawer) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setDrawer(false);
    };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [drawer]);

  async function restore() {
    setError("");
    setReady(false);
    try {
      setMe((await api<{ data: Me }>("/me")).data);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401))
        setError(errorText(error));
    } finally {
      setReady(true);
    }
  }

  useEffect(() => {
    void restore();
  }, []);

  useEffect(() => {
    if (!me) return;
    const perms = me.reseller?.permissions ?? [];
    if (canAccessScreen(me.role, perms, screen)) return;
    const firstAllowed = resellerScreenOrder.find((id) =>
      canAccessScreen(me.role, perms, id),
    );
    if (firstAllowed) setScreen(firstAllowed);
  }, [me, screen]);

  async function exit() {
    setLogoutBusy(true);
    try {
      await api("/auth/logout", "POST");
      setDrawer(false);
      setCreateCustomerIntent(0);
      setMe(null);
      setScreen("overview");
    } catch (error) {
      setError(errorText(error));
    } finally {
      setLogoutBusy(false);
    }
  }

  function navigate(next: string) {
    if (next !== "orders") setCreateCustomerIntent(0);
    setScreen(next);
    setDrawer(false);
  }

  function startCustomerProvisioning() {
    setCreateCustomerIntent((value) => value + 1);
    setScreen("orders");
    setDrawer(false);
  }

  const toggleTheme = () =>
    setTheme((current) => (current === "dark" ? "light" : "dark"));

  if (!ready)
    return (
      <main
        className="login grid min-h-dvh w-full place-items-center bg-background p-4 text-sm text-muted sm:p-6"
        role="status"
      >
        در حال بررسی نشست…
      </main>
    );

  if (!me)
    return error ? (
      <main className="login grid min-h-dvh w-full place-items-center bg-background p-4 sm:p-6">
        <div role="alert" className="panel grid w-full max-w-[400px] gap-4">
          <p className="m-0 text-sm text-danger">{error}</p>
          <button className="primary" onClick={restore}>
            تلاش دوباره
          </button>
        </div>
      </main>
    ) : (
      <Login onLogin={setMe} theme={theme} onToggleTheme={toggleTheme} />
    );

  const screenTitle =
    screen === "overview"
      ? "نمای کلی"
      : screen === "orders"
        ? "سفارش‌ها"
        : screen === "plans"
          ? "طرح‌ها"
          : screen === "bot"
            ? "ربات تلگرام"
            : screen === "wallet"
              ? "کیف پول"
              : screen === "reports"
                ? "گزارش‌ها"
                : screen === "connectix"
                  ? "اکانت‌های سرویس"
                  : screen === "audit"
                    ? "رویدادها"
                    : screen === "system"
                      ? "سیستم و تنظیمات"
                      : me.role === "admin"
                        ? "نمایندگان"
                        : "مشتریان";

  return (
    <div
      className={`shell grid min-h-dvh grid-cols-[minmax(0,1fr)] bg-background transition-[grid-template-columns] duration-200 ${
        sidebarCollapsed
          ? "lg:grid-cols-[80px_minmax(0,1fr)]"
          : "lg:grid-cols-[240px_minmax(0,1fr)]"
      }`}
    >
      <a
        className="skip fixed -top-24 start-3 z-[100] rounded-control border border-border-strong bg-surface px-4 py-2 text-sm text-foreground focus:top-3"
        href="#main"
      >
        رفتن به محتوا
      </a>
      <aside
        className={`sidebar desktop sticky top-0 hidden h-dvh w-full flex-col overflow-x-hidden overflow-y-auto border-e border-border bg-shell py-5 lg:flex ${
          sidebarCollapsed ? "px-2" : "px-4"
        }`}
      >
        <div
          className={`mb-5 flex items-center gap-2 ${
            sidebarCollapsed ? "flex-col justify-center" : "justify-between"
          }`}
        >
          <div
            className="brand flex items-center gap-2.5 text-[18px] font-bold tracking-[2px] text-foreground"
            dir="ltr"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-control border border-accent-border bg-accent-soft text-accent-ink">
              <ShieldCheck size={20} aria-hidden="true" />
            </span>
            <AnimatePresence initial={false}>
              {!sidebarCollapsed && (
                <m.span
                  initial={reducedMotion ? false : { opacity: 0, width: 0 }}
                  animate={{ opacity: 1, width: "auto" }}
                  exit={{ opacity: 0, width: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.15 }}
                  className="overflow-hidden whitespace-nowrap"
                >
                  NEXORA
                </m.span>
              )}
            </AnimatePresence>
          </div>
          <m.button
            type="button"
            className="secondary icon"
            aria-label={
              sidebarCollapsed ? "گسترش نوار کناری" : "جمع کردن نوار کناری"
            }
            aria-expanded={!sidebarCollapsed}
            onClick={() => setSidebarCollapsed((value) => !value)}
            whileHover={{
              x: reducedMotion ? 0 : sidebarCollapsed ? -2 : 2,
            }}
            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
          >
            <ChevronRight
              className={sidebarCollapsed ? "rotate-180" : ""}
              size={18}
              aria-hidden="true"
            />
          </m.button>
        </div>

        <Navigation
          screen={screen}
          admin={me.role === "admin"}
          permissions={me.reseller?.permissions ?? []}
          navigate={navigate}
          compact={sidebarCollapsed}
        />
      </aside>

      <div className="workspace flex min-w-0 flex-col">
        <header className="topbar sticky top-0 z-10 flex min-h-16 items-center justify-between gap-2 border-b border-border/90 bg-shell/90 px-3 py-2.5 backdrop-blur-md sm:gap-3 sm:px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <MotionButton
              className="secondary icon mobile inline-flex shrink-0 lg:hidden"
              hoverY={0}
              aria-label="بازکردن منو"
              aria-expanded={drawer}
              aria-haspopup="dialog"
              onClick={() => setDrawer(true)}
            >
              <Menu size={20} aria-hidden="true" />
            </MotionButton>
            <div className="workspace-label flex min-w-0 items-center gap-2 text-xs text-muted sm:gap-2.5">
              <span className="hidden text-muted xl:inline">
                {me.role === "admin" ? "فضای مدیریت نکسورا" : "پنل نمایندگی"}
              </span>
              <span
                className="topbar-divider hidden text-border-strong xl:inline"
                aria-hidden="true"
              >
                /
              </span>
              <strong className="truncate text-[13px] font-semibold text-foreground">
                {screenTitle}
              </strong>
            </div>
          </div>

          <div className="account flex shrink-0 items-center gap-1.5 sm:gap-2 lg:gap-3">
            <MotionButton
              type="button"
              className="icon secondary shrink-0"
              aria-label={theme === "dark" ? "تغییر به پوستهٔ روشن" : "تغییر به پوستهٔ تیره"}
              onClick={toggleTheme}
            >
              <AnimatePresence initial={false} mode="wait">
                <m.span
                  key={theme}
                  initial={reducedMotion ? false : { opacity: 0, rotate: -25 }}
                  animate={{ opacity: 1, rotate: 0 }}
                  exit={{ opacity: 0, rotate: 25 }}
                  transition={{ duration: reducedMotion ? 0 : 0.14 }}
                  className="grid place-items-center"
                >
                  {theme === "dark" ? (
                    <Sun size={18} aria-hidden="true" />
                  ) : (
                    <Moon size={18} aria-hidden="true" />
                  )}
                </m.span>
              </AnimatePresence>
            </MotionButton>
            <div className="flex min-w-0 items-center gap-1.5 rounded-control border border-border bg-surface px-2 py-1 shadow-2xs sm:gap-2 sm:px-2.5 sm:py-1.5">
              <span
                className="account-avatar grid size-7 shrink-0 place-items-center rounded-md border border-accent-border bg-accent-soft text-xs font-bold text-accent-ink"
                aria-hidden="true"
              >
                {me.username.charAt(0).toUpperCase()}
              </span>
              <bdi
                className="max-w-[76px] truncate text-[13px] font-medium text-foreground sm:max-w-[150px]"
                title={me.username}
              >
                {me.username}
              </bdi>
              <span className="hidden rounded-full border border-border bg-surface-secondary px-2 py-0.5 text-[10.5px] font-medium text-muted sm:inline-flex">
                {me.role === "admin" ? "مدیر" : "نماینده"}
              </span>
            </div>
            <MotionButton
              className="secondary shrink-0 whitespace-nowrap px-2.5 text-[13px] sm:px-3"
              aria-label="خروج"
              disabled={logoutBusy}
              onClick={exit}
            >
              <LogOut size={16} aria-hidden="true" />
              <span className="hidden sm:inline">خروج</span>
            </MotionButton>
          </div>
        </header>

        <main
          id="main"
          className="mx-auto w-full min-w-0 max-w-[1500px] flex-1 px-3 py-4 sm:px-5 sm:py-6 lg:px-8"
          tabIndex={-1}
        >
          {error && (
            <StatusBanner tone="error" className="mb-4">
              {error}
            </StatusBanner>
          )}
          <m.div
            key={screen}
            className="min-w-0"
            data-motion-screen={screen}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: reducedMotion ? 0 : 0.18,
              ease: [0.16, 1, 0.3, 1],
            }}
          >
            {!canAccessScreen(me.role, me.reseller?.permissions ?? [], screen) ? (
              <StatusBanner tone="error">مجوز دسترسی به این بخش برای حساب شما فعال نیست.</StatusBanner>
            ) : screen === "overview" ? (
              <Overview me={me} navigate={navigate} />
            ) : (
              <Suspense
                fallback={
                  <div
                    className="panel min-h-[280px] text-sm text-muted"
                    role="status"
                  >
                    <p className="mt-0 mb-3 text-xs text-muted">در حال بارگذاری…</p>
                    <SkeletonRows rows={5} />
                  </div>
                }
              >
                {screen === "orders" ? (
                  <OrdersPage
                    me={me}
                    createCustomerIntent={createCustomerIntent}
                    onCustomerIntentHandled={() => setCreateCustomerIntent(0)}
                  />
                ) : screen === "plans" ? (
                  <PlansPage me={me} />
                ) : screen === "bot" ? (
                  <BotPage me={me} />
                ) : screen === "wallet" ? (
                  <WalletPage me={me} />
                ) : screen === "reports" ? (
                  <ReportsPage me={me} />
                ) : screen === "connectix" && me.role === "admin" ? (
                  <ConnectixClientsPage />
                ) : screen === "system" && me.role === "admin" ? (
                  <SystemPage />
                ) : screen === "audit" ? (
                  <AuditPage />
                ) : (
                  <Records me={me} onCreateCustomer={startCustomerProvisioning} />
                )}
              </Suspense>
            )}
          </m.div>
        </main>

        <footer className="app-footer flex flex-wrap justify-between gap-3 border-t border-border bg-shell/60 px-4 py-3.5 text-xs text-muted lg:px-8">
          <span>نکسورا</span>
          <span>مدیریت متمرکز، دسترسی مستقل</span>
        </footer>
      </div>

      <AnimatePresence initial={false}>
        {drawer && (
          <Modal title="منوی اصلی" close={() => setDrawer(false)} drawer>
            <Navigation
              screen={screen}
              admin={me.role === "admin"}
              permissions={me.reseller?.permissions ?? []}
              navigate={navigate}
              layoutPrefix="drawer-nav"
            />
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}

function Navigation({
  screen,
  admin,
  permissions,
  navigate,
  compact = false,
  layoutPrefix = "sidebar-nav",
}: {
  screen: string;
  admin: boolean;
  permissions: string[];
  navigate: (value: string) => void;
  compact?: boolean;
  layoutPrefix?: string;
}) {
  const reducedMotion = useReducedMotion();
  const navItems = [
    {
      id: "overview",
      label: "نمای کلی",
      icon: <LayoutDashboard size={18} aria-hidden="true" />,
    },
    {
      id: "records",
      label: admin ? "نمایندگان" : "مشتریان",
      icon: <Users size={18} aria-hidden="true" />,
    },
    {
      id: "orders",
      label: "سفارش‌ها",
      icon: <ShoppingBag size={18} aria-hidden="true" />,
    },
    {
      id: "plans",
      label: "طرح‌ها",
      icon: <Tags size={18} aria-hidden="true" />,
    },
    {
      id: "bot",
      label: "ربات تلگرام",
      icon: <Bot size={18} aria-hidden="true" />,
    },
    {
      id: "wallet",
      label: "کیف پول",
      icon: <Wallet size={18} aria-hidden="true" />,
    },
    {
      id: "reports",
      label: "گزارش‌ها",
      icon: <BarChart3 size={18} aria-hidden="true" />,
    },
    ...(admin
      ? [
          {
            id: "connectix",
            label: "اکانت‌های سرویس",
            icon: <Link2 size={18} aria-hidden="true" />,
          },
          {
            id: "audit",
            label: "رویدادها",
            icon: <FileText size={18} aria-hidden="true" />,
          },
          {
            id: "system",
            label: "سیستم و تنظیمات",
            icon: <Settings size={18} aria-hidden="true" />,
          },
        ]
      : []),
  ];

  return (
    <>
      <AnimatePresence initial={false}>
        {!compact && (
          <m.p
            className="nav-label mt-0 mb-4 rounded-control border border-border bg-surface-tertiary px-3 py-2 text-xs text-muted"
            initial={reducedMotion ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.15 }}
          >
            {admin ? "مدیریت نمایندگان و مشتریان" : "مدیریت مشتریان نمایندگی"}
          </m.p>
        )}
      </AnimatePresence>

      <nav className="grid gap-1.5" aria-label="ناوبری اصلی">
        {navItems
          .filter(({ id }) =>
            canAccessScreen(admin ? "admin" : "reseller", permissions, id),
          )
          .map(({ id, label, icon }) => {
          const active = screen === id;
          return (
            <m.button
              key={id}
              whileHover={reducedMotion ? undefined : { x: -2 }}
              whileTap={reducedMotion ? undefined : { scale: 0.98 }}
              className={`nav-link relative w-full overflow-hidden px-3 text-[13.5px] ${
                compact ? "justify-center" : "justify-start"
              } ${
                active
                  ? "selected font-semibold text-accent-ink"
                  : "border-transparent bg-transparent font-medium text-muted hover:border-border hover:bg-surface-secondary hover:text-foreground"
              }`}
              aria-label={label}
              title={compact ? label : undefined}
              aria-current={active ? "page" : undefined}
              onClick={() => navigate(id)}
            >
              {active && (
                <m.span
                  layoutId={`${layoutPrefix}-active`}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-control border border-accent-border bg-accent-soft"
                  transition={{
                    type: "spring",
                    stiffness: 420,
                    damping: 32,
                    duration: reducedMotion ? 0 : undefined,
                  }}
                />
              )}
              <span className="relative z-10 inline-flex shrink-0">
                {icon}
              </span>
              <AnimatePresence initial={false}>
                {!compact && (
                  <m.span
                    initial={reducedMotion ? false : { opacity: 0, width: 0 }}
                    animate={{ opacity: 1, width: "auto" }}
                    exit={{ opacity: 0, width: 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.15 }}
                    className="relative z-10 overflow-hidden whitespace-nowrap"
                  >
                    {label}
                  </m.span>
                )}
              </AnimatePresence>
            </m.button>
          );
        })}
      </nav>

      <AnimatePresence initial={false}>
        {!compact && (
          <m.div
            key="sidebar-note"
            className="mt-auto pt-4"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.15 }}
          >
            <div className="sidebar-note flex items-center gap-3 overflow-hidden rounded-control border border-border bg-surface-tertiary p-3 text-xs text-muted">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-ink">
                <ShieldCheck size={16} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <strong className="block truncate font-semibold text-foreground">
                  فضای کاری نکسورا
                </strong>
                <small className="block text-[11.5px] text-muted">
                  {admin ? "مدیر سامانه" : "نماینده"}
                </small>
              </span>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user">
    <LazyMotion features={domMax} strict>
      {document.querySelector('meta[name="nexora-preview"]') && (
        <div role="note" className="border-b border-warning/30 bg-warning-soft px-4 py-2 text-center text-xs leading-6 text-foreground">
          {document.querySelector('meta[name="nexora-preview"]')?.getAttribute("content") === "connected"
            ? "نسخهٔ بررسی محلی نکسورا"
            : "پیش‌نمایش محلی با داده‌های آزمایشی"}
        </div>
      )}
      <App />
    </LazyMotion>
  </MotionConfig>,
);
