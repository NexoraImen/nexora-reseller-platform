import { useEffect, useState } from "react";
import { BarChart3, RefreshCw, TrendingUp } from "lucide-react";
import { api, digits, type Me, type ReportsSummaryData } from "./api";
import { AnimatedSelect } from "./animated-select";
import { MotionButton, NumberTicker } from "./motion-ui";
import { errorText } from "./shared-ui";
import { SkeletonRows, StatusBanner } from "./ui-primitives";

const dateFmt = new Intl.DateTimeFormat("fa-IR", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});

export default function ReportsPage({ me }: { me: Me }) {
  const admin = me.role === "admin";
  const [days, setDays] = useState<7 | 30 | 90 | 365>(30);
  const [data, setData] = useState<ReportsSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<{ data: ReportsSummaryData }>(
      `/reports?days=${days}`,
      "GET",
      undefined,
      controller.signal,
    )
      .then((res) => setData(res.data))
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [days, revision]);

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="گزارش‌های مالی و عملیاتی">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            گزارش‌های مالی و عملیاتی
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            {admin
              ? "عملکرد فروش عمده، سود نمایندگان، وضعیت سفارش‌ها و خطاهای عملیاتی"
              : "آمار فروش، هزینهٔ همکاری، سود خالص و وضعیت سفارش‌های نمایندگی شما"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AnimatedSelect
            name="report_days"
            label="بازهٔ گزارش"
            value={String(days)}
            onChange={(val) => setDays(Number(val) as 7 | 30 | 90 | 365)}
            options={[
              { value: "7", label: "۷ روز گذشته" },
              { value: "30", label: "۳۰ روز گذشته" },
              { value: "90", label: "۹۰ روز گذشته" },
              { value: "365", label: "یک سال اخیر" },
            ]}
            className="min-w-[140px]"
          />
          <MotionButton
            className="secondary px-3.5"
            disabled={loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={16} aria-hidden="true" />
            تازه‌سازی
          </MotionButton>
        </div>
      </header>

      {error && (
        <StatusBanner
          tone="error"
          className="mb-4"
          action={
            <MotionButton className="secondary" onClick={() => setRevision((v) => v + 1)}>
              تلاش دوباره
            </MotionButton>
          }
        >
          <p className="m-0 text-sm">{error}</p>
        </StatusBanner>
      )}

      {loading && !data ? (
        <div className="panel">
          <SkeletonRows rows={5} />
        </div>
      ) : data && (
        <>
          {!admin && data.low_balance_alert?.is_low && (
            <StatusBanner tone="warning" className="mb-4 text-xs">
              <span>
                موجودی فعلی شما ({digits(data.low_balance_alert.available_toman)} تومان) کمتر از آستانهٔ هشدار ({digits(data.low_balance_alert.threshold_toman)} تومان) است.
              </span>
            </StatusBanner>
          )}
          {admin && data.low_balance_alerts && data.low_balance_alerts.length > 0 && (
            <StatusBanner tone="warning" className="mb-4 text-xs">
              <span>
                <strong>هشدار کمبود موجودی ({digits(data.low_balance_alerts.length)} نماینده):</strong>{" "}
                {data.low_balance_alerts
                  .map((item) => `${item.reseller_name} (${digits(item.wallet_available_toman)} تومان)`)
                  .join("، ")}
              </span>
            </StatusBanner>
          )}

          <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <article className="panel stat-surface flex flex-col gap-1.5">
              <span className="text-xs text-muted">{admin ? "درآمد عمده‌فروشی" : "فروش کل به مشتریان"}</span>
              <strong className="text-2xl font-bold text-foreground tabular-nums">
                <NumberTicker value={admin ? data.financial.wholesale_toman : data.financial.retail_toman} />{" "}
                <small className="text-xs font-normal text-muted">تومان</small>
              </strong>
              <span className="text-xs text-muted tabular-nums">
                {digits(data.orders.succeeded)} سفارش موفق در {digits(data.period.days)} روز
              </span>
            </article>

            <article className="panel stat-surface flex flex-col gap-1.5">
              <span className="text-xs text-muted">{admin ? "فروش خردهٔ کل شبکه" : "هزینهٔ خرید شما (همکاری)"}</span>
              <strong className="text-2xl font-bold text-foreground tabular-nums">
                <NumberTicker value={admin ? data.financial.retail_toman : data.financial.wholesale_toman} />{" "}
                <small className="text-xs font-normal text-muted">تومان</small>
              </strong>
              <span className="text-xs text-muted">محاسبه‌شده از نرخ لحظهٔ ثبت سفارش</span>
            </article>

            <article className="panel stat-surface flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{admin ? "سود ناخالص نمایندگان" : "سود خالص شما"}</span>
                <TrendingUp size={16} className="text-success" aria-hidden="true" />
              </div>
              <strong className="text-2xl font-bold text-success tabular-nums">
                <NumberTicker value={data.financial.profit_toman} />{" "}
                <small className="text-xs font-normal text-muted">تومان</small>
              </strong>
              <span className="text-xs text-muted tabular-nums">
                حاشیهٔ سود: {digits(data.financial.profit_margin_percent)}٪
              </span>
            </article>

            <article className="panel stat-surface flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>تفکیک وضعیت سفارش‌ها</span>
                <BarChart3 size={16} className="text-accent-ink" aria-hidden="true" />
              </div>
              <div className="mt-1 flex flex-wrap gap-2 text-xs tabular-nums">
                <span className="rounded bg-success-soft px-2 py-0.5 text-success">
                  موفق: {digits(data.orders.succeeded)}
                </span>
                <span className="rounded bg-danger-soft px-2 py-0.5 text-danger">
                  ناموفق: {digits(data.orders.failed)}
                </span>
                <span className="rounded bg-warning-soft px-2 py-0.5 text-warning">
                  نامشخص: {digits(data.orders.unknown)}
                </span>
              </div>
              <span className="text-xs text-muted tabular-nums">کل سفارش‌ها: {digits(data.orders.total)}</span>
            </article>
          </div>

          {admin && data.per_reseller && (
            <section className="panel mb-5">
              <h2 className="m-0 mb-3 text-base font-semibold text-foreground">
                گزارش فروش و موجودی نمایندگان
              </h2>
              {data.per_reseller.length ? (
                <div className="table-scroll overflow-x-auto">
                  <table className="report-sales-table w-full border-collapse text-start text-[13px]">
                    <caption className="sr-only">گزارش فروش و موجودی نمایندگان</caption>
                    <thead>
                      <tr>
                        <th scope="col">نماینده</th>
                        <th scope="col" className="text-end">موجودی کیف پول</th>
                        <th scope="col" className="text-end">سفارش موفق</th>
                        <th scope="col" className="text-end">فروش عمده (تومان)</th>
                        <th scope="col" className="text-end">فروش خرده (تومان)</th>
                        <th scope="col" className="text-end">سود نماینده (تومان)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.per_reseller.map((r) => (
                        <tr key={r.reseller_id}>
                          <td className="min-w-[140px] font-medium text-foreground">
                            <span className="mobile-label" aria-hidden="true">نماینده</span>
                            {r.reseller_name}
                          </td>
                          <td className="whitespace-nowrap text-end tabular-nums">
                            <span className="mobile-label" aria-hidden="true">موجودی کیف پول</span>
                            <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                              <span className={r.is_low_balance ? "font-semibold text-warning" : "text-foreground"}>
                                <bdi dir="ltr">{digits(r.wallet_available_toman)}</bdi> تومان
                              </span>
                              {r.is_low_balance && (
                                <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10.5px] text-warning">
                                  موجودی کم
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="whitespace-nowrap text-end tabular-nums">
                            <span className="mobile-label" aria-hidden="true">سفارش موفق</span>
                            <span className="text-muted">{digits(r.orders)}</span>
                          </td>
                          <td className="whitespace-nowrap text-end tabular-nums">
                            <span className="mobile-label" aria-hidden="true">فروش عمده (تومان)</span>
                            {digits(r.wholesale_toman)}
                          </td>
                          <td className="whitespace-nowrap text-end tabular-nums">
                            <span className="mobile-label" aria-hidden="true">فروش خرده (تومان)</span>
                            {digits(r.retail_toman)}
                          </td>
                          <td className={r.profit_toman > 0
                            ? "whitespace-nowrap text-end font-semibold tabular-nums text-success"
                            : "whitespace-nowrap text-end font-semibold tabular-nums text-muted"}>
                            <span className="mobile-label" aria-hidden="true">سود نماینده (تومان)</span>
                            {digits(r.profit_toman)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="m-0 text-xs text-muted">نماینده‌ای ثبت نشده است.</p>
              )}
            </section>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="panel min-w-0">
              <h2 className="m-0 mb-3 text-base font-semibold text-foreground">
                پرفروش‌ترین طرح‌ها در بازهٔ انتخابی
              </h2>
              {data.per_plan.length ? (
                <div className="table-scroll overflow-x-auto">
                  <table className="w-full border-collapse text-start text-[13px]">
                    <thead>
                      <tr>
                        <th>طرح</th>
                        <th>تعداد</th>
                        <th>همکاری</th>
                        <th>فروش</th>
                        <th>سود</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.per_plan.map((p) => (
                        <tr key={`${p.plan_id}-${p.plan_title}`}>
                          <td className="font-medium text-foreground">
                            <span className="mobile-label" aria-hidden="true">طرح</span>
                            {p.plan_title}
                          </td>
                          <td className="tabular-nums">
                            <span className="mobile-label" aria-hidden="true">تعداد</span>
                            {digits(p.orders)}
                          </td>
                          <td className="tabular-nums">
                            <span className="mobile-label" aria-hidden="true">همکاری</span>
                            {digits(p.wholesale_toman)}
                          </td>
                          <td className="tabular-nums">
                            <span className="mobile-label" aria-hidden="true">فروش</span>
                            {digits(p.retail_toman)}
                          </td>
                          <td className="font-semibold text-success tabular-nums">
                            <span className="mobile-label" aria-hidden="true">سود</span>
                            {digits(p.profit_toman)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="m-0 py-4 text-xs text-muted">در این بازه سفارش موفقی ثبت نشده است.</p>
              )}
            </section>

            <section className="panel min-w-0">
              <h2 className="m-0 mb-3 text-base font-semibold text-foreground">
                خطاهای عملیاتی و وضعیت سرویس‌ها
              </h2>
              {data.operational_errors.length ? (
                <ul className="m-0 grid list-none gap-2 p-0">
                  {data.operational_errors.map((errItem) => (
                    <li
                      key={errItem.id}
                      className="rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <strong className="font-semibold text-foreground">{errItem.title}</strong>
                          {admin && errItem.reseller_name && (
                            <span className="ms-2 text-[11px] text-muted">
                              ({errItem.reseller_name})
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-muted tabular-nums">
                          {dateFmt.format(new Date(errItem.created_at))}
                        </span>
                      </div>
                      <p className="mt-1 mb-0 text-danger">{errItem.message}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 py-4 text-xs text-muted">خطای عملیاتی ثبت‌شده‌ای وجود ندارد.</p>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
