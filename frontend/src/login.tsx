import { useId, useState, type FormEvent } from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import {
  Database,
  Eye,
  EyeOff,
  FileCheck2,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from "lucide-react";
import { api, type Me } from "./api";
import { MotionButton } from "./motion-ui";
import { errorText, Field } from "./shared-ui";
import { StatusBanner } from "./ui-primitives";

export default function Login({
  onLogin,
  theme = "light",
  onToggleTheme,
}: {
  onLogin: (me: Me) => void;
  theme?: "dark" | "light";
  onToggleTheme?: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const usernameId = useId();
  const passwordId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      await api("/auth/login", "POST", Object.fromEntries(data));
      onLogin((await api<{ data: Me }>("/me")).data);
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login grid min-h-dvh w-full bg-background lg:grid-cols-[minmax(0,1.05fr)_minmax(440px,0.95fr)]">
      <aside className="relative hidden flex-col justify-between border-e border-border bg-shell p-10 xl:p-14 lg:flex">
        <div className="relative flex items-center justify-between gap-4">
          <div className="flex items-center gap-3" dir="ltr">
            <span className="grid size-10 place-items-center rounded-control border border-accent-border bg-accent-soft text-accent-ink">
              <ShieldCheck size={22} aria-hidden="true" />
            </span>
            <span className="text-lg font-bold tracking-[2.5px] text-foreground">
              NEXORA
            </span>
          </div>
          <span className="rounded-md border border-border bg-surface-secondary px-3 py-1 text-xs font-medium text-muted">
            کنسول عملیاتی چندمستأجره
          </span>
        </div>

        <div className="relative my-auto max-w-[520px] py-10">
          <h2 className="mb-3 text-[28px] leading-[1.4] font-bold text-foreground">
            مدیریت یکپارچهٔ نمایندگان و مشتریان با تفکیک کامل داده‌ها
          </h2>
          <p className="mb-8 text-sm leading-[1.9] text-muted">
            هر نمایندگی در فضای ایزولهٔ خود فعالیت می‌کند و مدیر سامانه بر دسترسی‌ها، سهمیه‌ها و گزارش رویدادها نظارت متمرکز دارد.
          </p>
          <ul className="m-0 grid list-none gap-3 p-0">
            <li className="flex items-start gap-3.5 rounded-panel border border-border bg-surface p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-control bg-accent-soft text-accent-ink">
                <Database size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <strong className="block text-[13.5px] font-semibold text-foreground">
                  ایزوله‌سازی سطری PostgreSQL
                </strong>
                <span className="text-xs text-muted">
                  مرز دسترسی نمایندگان در لایهٔ دیتابیس و سرویس‌های بک‌اند اعمال می‌شود.
                </span>
              </div>
            </li>
            <li className="flex items-start gap-3.5 rounded-panel border border-border bg-surface p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-control bg-teal-soft text-teal">
                <Lock size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <strong className="block text-[13.5px] font-semibold text-foreground">
                  کنترل سهمیه، مجوز و نشست
                </strong>
                <span className="text-xs text-muted">
                  تغییر مجوز یا تعلیق نماینده در همان لحظه روی نشست‌های فعال اعمال می‌گردد.
                </span>
              </div>
            </li>
            <li className="flex items-start gap-3.5 rounded-panel border border-border bg-surface p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-control bg-success-soft text-success">
                <FileCheck2 size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <strong className="block text-[13.5px] font-semibold text-foreground">
                  ثبت ممیزی تغییرناپذیر
                </strong>
                <span className="text-xs text-muted">
                  رویدادهای ایجاد، ویرایش و بایگانی بدون افشای داده‌های حساس ثبت می‌شوند.
                </span>
              </div>
            </li>
          </ul>
        </div>

        <div className="relative flex items-center justify-between gap-4 border-t border-border pt-5 text-xs text-muted">
          <span>آمادهٔ احراز هویت محلی</span>
          <span>زیرساخت یکپارچهٔ نکسورا</span>
        </div>
      </aside>

      <section className="relative flex min-h-dvh flex-col items-center justify-center p-4 sm:p-8">
        <div className="mb-5 flex w-full max-w-[420px] items-center justify-between lg:hidden">
          <div className="flex items-center gap-2.5" dir="ltr">
            <span className="grid size-9 place-items-center rounded-control border border-accent-border bg-accent-soft text-accent-ink">
              <ShieldCheck size={20} aria-hidden="true" />
            </span>
            <span className="text-base font-bold tracking-[2px] text-foreground">
              NEXORA
            </span>
          </div>
          <span className="rounded-md border border-border bg-surface-secondary px-2.5 py-1 text-[11px] font-medium text-muted">
            کنسول عملیاتی
          </span>
        </div>

        <m.form
          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="panel w-full max-w-[420px] border-border-strong p-6 sm:p-8"
          onSubmit={submit}
        >
          <div className="mb-6 flex items-start justify-between gap-3">
            <div>
              <h1 className="m-0 text-xl font-bold text-foreground">
                ورود به پنل مدیریت
              </h1>
              <p className="mt-1.5 mb-0 text-[13px] text-muted">
                مدیریت نمایندگان و مشتریان نکسورا
              </p>
            </div>
            {onToggleTheme && (
              <MotionButton
                type="button"
                className="icon secondary shrink-0"
                aria-label={theme === "dark" ? "تغییر به پوستهٔ روشن" : "تغییر به پوستهٔ تیره"}
                onClick={onToggleTheme}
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
            )}
          </div>

          <Field
            label="نام کاربری"
            htmlFor={usernameId}
            required
          >
            <div className="input-shell" dir="ltr">
              <span className="input-adornment input-adornment-prefix" aria-hidden="true">
                <User size={15} />
              </span>
              <input
                id={usernameId}
                name="username"
                autoComplete="username"
                dir="ltr"
                required
                maxLength={150}
                placeholder="admin"
              />
            </div>
          </Field>

          <Field
            label="گذرواژه"
            htmlFor={passwordId}
            required
            hint="ورود به پنل با نشست امن و تفکیک دسترسی انجام می‌شود."
          >
            <div className="input-shell" dir="ltr">
              <span className="input-adornment input-adornment-prefix" aria-hidden="true">
                <Lock size={15} />
              </span>
              <input
                id={passwordId}
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                dir="ltr"
                required
                maxLength={128}
                placeholder="••••••••"
              />
              <button
                type="button"
                className="input-icon-btn"
                aria-label={showPassword ? "مخفی‌سازی گذرواژه" : "نمایش گذرواژه"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? (
                  <EyeOff size={17} aria-hidden="true" />
                ) : (
                  <Eye size={17} aria-hidden="true" />
                )}
              </button>
            </div>
          </Field>

          {error && (
            <StatusBanner tone="error" className="mb-4 text-[13px]">
              {error}
            </StatusBanner>
          )}

          <MotionButton disabled={busy} className="primary w-full">
            {busy ? "در حال ورود…" : "ورود به حساب"}
          </MotionButton>

          <p className="mt-4 mb-0 border-t border-border pt-4 text-center text-xs text-muted">
            حساب‌ها توسط مدیر سامانه ساخته می‌شوند.
          </p>
        </m.form>
      </section>
    </main>
  );
}
