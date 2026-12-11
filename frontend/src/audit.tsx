import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import {
  Activity,
  Archive,
  KeyRound,
  RefreshCw,
  SlidersHorizontal,
  UserPlus,
} from "lucide-react";
import { api, auditLabels } from "./api";
import { MotionButton } from "./motion-ui";
import { errorText } from "./shared-ui";
import {
  EmptyState,
  PageHeader,
  PaginationBar,
  SkeletonRows,
  StatusBanner,
} from "./ui-primitives";

const dateFmt = new Intl.DateTimeFormat("fa-IR", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});

function auditMeta(action: string) {
  switch (action) {
    case "reseller.created":
    case "customer.created":
      return {
        icon: <UserPlus size={16} aria-hidden="true" />,
        tone: "border-success-border bg-success-soft text-success",
      };
    case "reseller.password_reset":
      return {
        icon: <KeyRound size={16} aria-hidden="true" />,
        tone: "border-warning-border bg-warning-soft text-warning",
      };
    case "customer.archived":
      return {
        icon: <Archive size={16} aria-hidden="true" />,
        tone: "border-danger-border bg-danger-soft text-danger",
      };
    case "reseller.updated":
    case "customer.updated":
      return {
        icon: <SlidersHorizontal size={16} aria-hidden="true" />,
        tone: "border-accent-border bg-accent-soft text-accent-ink",
      };
    default:
      return {
        icon: <Activity size={16} aria-hidden="true" />,
        tone: "border-border-strong bg-surface-secondary text-muted",
      };
  }
}

export default function AuditPage() {
  const reducedMotion = useReducedMotion();
  const [rows, setRows] = useState<
    {
      id: string;
      action: string;
      created_at: string;
      reseller_id: string;
      changed_fields?: string[];
    }[]
  >([]);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<{ data: typeof rows; meta: { total: number; total_pages: number } }>(
      `/admin/audit-logs?page=${page}`,
      "GET",
      undefined,
      controller.signal,
    )
      .then((result) => {
        setRows(result.data);
        setTotalPages(result.meta.total_pages);
        setTotalCount(result.meta.total);
      })
      .catch((error) => {
        if (error.name !== "AbortError") setError(errorText(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, revision]);

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="رویدادهای سامانه">
      <PageHeader
        title="رویدادهای سامانه"
        description="ثبت تغییرناپذیر رویدادهای مدیریتی و نمایندگان"
        actions={
          <MotionButton
            className="secondary px-3.5"
            disabled={loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={16} aria-hidden="true" />
            تازه‌سازی
          </MotionButton>
        }
      />

      <section className="panel">
        {loading ? (
          <div role="status">
            <span className="sr-only">در حال دریافت رویدادها…</span>
            <SkeletonRows rows={6} />
          </div>
        ) : error ? (
          <StatusBanner
            tone="error"
            action={
              <MotionButton className="secondary" onClick={() => setRevision((v) => v + 1)}>
                تلاش دوباره
              </MotionButton>
            }
          >
            <p className="m-0 text-sm">{error}</p>
          </StatusBanner>
        ) : rows.length ? (
          <ul className="audit m-0 grid list-none gap-2.5 p-0">
            {rows.map((row, idx) => {
              const meta = auditMeta(row.action);
              return (
                <m.li
                  key={row.id}
                  initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.2,
                    delay: reducedMotion ? 0 : Math.min(idx, 10) * 0.025,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-border bg-surface-secondary/55 px-3.5 py-3 transition-colors hover:border-border-strong"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`grid size-8 shrink-0 place-items-center rounded-md border ${meta.tone}`}
                      aria-hidden="true"
                    >
                      {meta.icon}
                    </span>
                    <div className="min-w-0">
                      <span className="block text-[13.5px] font-medium text-foreground">
                        {auditLabels[row.action] ?? row.action}
                      </span>
                      {Array.isArray(row.changed_fields) &&
                        row.changed_fields.length > 0 && (
                          <span className="mt-0.5 block text-xs text-muted" dir="ltr">
                            {row.changed_fields.join(", ")}
                          </span>
                        )}
                    </div>
                  </div>
                  <time
                    className="text-xs text-muted tabular-nums"
                    dateTime={row.created_at}
                  >
                    {dateFmt.format(new Date(row.created_at))}
                  </time>
                </m.li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<Activity size={24} aria-hidden="true" />}
            title="رویدادی ثبت نشده است"
            description="تغییرات حساب‌ها، مجوزها و سفارش‌ها به‌صورت خودکار اینجا ثبت می‌شوند."
          />
        )}

        {!loading && !error && rows.length > 0 && (
          <PaginationBar
            page={page}
            totalPages={totalPages}
            totalCount={totalCount}
            onPrev={() => setPage(page - 1)}
            onNext={() => setPage(page + 1)}
            unit="رویداد"
          />
        )}
      </section>
    </section>
  );
}
