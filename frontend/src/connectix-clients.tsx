import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import { Link2, RefreshCw, Search, ShieldAlert, Unlink, X } from "lucide-react";
import {
  api,
  digits,
  type ConnectixUpstreamClient,
  type Reseller,
} from "./api";
import { AnimatedSelect } from "./animated-select";
import { MotionButton } from "./motion-ui";
import { errorText, Field, Modal } from "./shared-ui";
import {
  ConfirmDialog,
  EmptyState,
  PaginationBar,
  SkeletonRows,
  StatusBanner,
} from "./ui-primitives";

type ClientsResponse = {
  data: ConnectixUpstreamClient[];
  meta: {
    available: boolean;
    reason?: string;
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
  };
};

function LinkClientModal({
  client,
  resellers,
  saved,
  close,
}: {
  client: ConnectixUpstreamClient;
  resellers: Reseller[];
  saved: (msg: string) => void;
  close: () => void;
}) {
  const [resellerId, setResellerId] = useState(resellers[0]?.id ?? "");
  const [customerName, setCustomerName] = useState(client.name || client.username);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!resellerId && resellers.length > 0) {
      setResellerId(resellers[0].id);
    }
  }, [resellers, resellerId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!resellerId) {
      setError("یک نماینده انتخاب کنید.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/admin/connectix/clients/link", "POST", {
        reseller_id: resellerId,
        connectix_client_id: client.id,
        connectix_username: client.username,
        name: customerName.trim() || client.username,
      });
      saved(`اکانت «${client.username}» به نماینده متصل شد.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="اتصال اکانت سرویس به نماینده"
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <div className="mb-4 rounded-control border border-border bg-surface-tertiary px-3.5 py-2.5 text-xs">
          <div className="text-muted">نام کاربری سرویس:</div>
          <strong className="mt-0.5 block text-sm text-foreground" dir="ltr">
            {client.username}
          </strong>
        </div>

        <Field label="نمایندهٔ مقصد">
          <AnimatedSelect
            name="reseller"
            label="نمایندهٔ مقصد"
            value={resellerId}
            onChange={setResellerId}
            options={resellers.map((r) => ({ value: r.id, label: r.name }))}
            className="w-full"
          />
        </Field>

        <Field label="نام مشتری در نکسورا">
          <input
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            required
            maxLength={120}
          />
        </Field>

        {error && (
          <p role="alert" className="error mb-3 text-[13px]">
            {error}
          </p>
        )}

        <footer className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
          <button className="primary" type="submit" disabled={busy || !resellers.length}>
            ثبت اتصال
          </button>
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={close}
          >
            انصراف
          </button>
        </footer>
      </form>
    </Modal>
  );
}

export default function ConnectixClientsPage() {
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ClientsResponse | null>(null);
  const [resellers, setResellers] = useState<Reseller[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [linking, setLinking] = useState<ConnectixUpstreamClient | null>(null);
  const [unlinking, setUnlinking] = useState<ConnectixUpstreamClient | null>(null);
  const [busyUnlink, setBusyUnlink] = useState(false);
  const [unlinkError, setUnlinkError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api<{ data: Reseller[] }>("/admin/resellers?per_page=100", "GET", undefined, controller.signal)
      .then((res) => setResellers(res.data))
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      page: String(page),
      per_page: "20",
      q: query,
    });
    api<ClientsResponse>(`/admin/connectix/clients?${params}`, "GET", undefined, controller.signal)
      .then(setResult)
      .catch((err) => {
        if (err.name !== "AbortError") setError(errorText(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, query, revision]);

  async function unlink(client: ConnectixUpstreamClient) {
    if (!client.mapping) return;
    setBusyUnlink(true);
    setError("");
    setUnlinkError("");
    setMessage("");
    try {
      await api("/admin/connectix/clients/unlink", "POST", {
        customer_id: client.mapping.customer_id,
        expected_version: client.mapping.version,
      });
      setUnlinking(null);
      setMessage(`اتصال «${client.username}» از نماینده جدا شد.`);
      setRevision((v) => v + 1);
    } catch (err) {
      setUnlinkError(errorText(err));
    } finally {
      setBusyUnlink(false);
    }
  }

  return (
    <section className="mx-auto min-w-0 max-w-[1280px]" aria-label="اکانت‌های سرویس">
      <header className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="m-0 text-[24px] font-bold text-foreground sm:text-[26px]">
            اکانت‌های سرویس و نگاشت
          </h1>
          <p className="mt-1 mb-0 text-[13.5px] text-muted">
            مشاهدهٔ کاربران سرور مرکزی و اختصاص امن هر اکانت به یک نماینده (اکانت‌های نگاشت‌نشده در قرنطینهٔ مدیر می‌مانند)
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
          <span>{message}</span>
        </StatusBanner>
      )}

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

      <section className="panel">
        <form
          className="mb-5 flex flex-wrap items-center gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(draft.trim());
          }}
        >
          <div className="input-shell min-w-[240px] flex-1">
            <span className="input-adornment" aria-hidden="true">
              <Search size={16} className="text-muted" />
            </span>
            <input
              type="search"
              value={draft}
              maxLength={120}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="جست‌وجوی نام کاربری یا نام مشتری…"
            />
            {draft && (
              <button
                type="button"
                className="input-icon-btn"
                aria-label="پاک‌کردن عبارت جست‌وجو"
                onClick={() => {
                  setDraft("");
                  setQuery("");
                  setPage(1);
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <button className="primary px-4" type="submit">
            جست‌وجو
          </button>
        </form>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : error ? (
          <EmptyState
            icon={<ShieldAlert size={26} className="text-danger" aria-hidden="true" />}
            title="دریافت فهرست اکانت‌ها ناموفق بود"
            description={error}
            action={
              <MotionButton className="secondary" onClick={() => setRevision((v) => v + 1)}>
                تلاش دوباره
              </MotionButton>
            }
          />
        ) : !result?.meta.available ? (
          <EmptyState
            icon={<ShieldAlert size={26} className="text-warning" aria-hidden="true" />}
            title="اتصال سرور مرکزی در دسترس نیست"
            description={
              result?.meta.reason === "not_configured"
                ? "کلید اتصال در تنظیمات سرور قرار داده نشده است."
                : "برقراری ارتباط با سرور مرکزی ناموفق بود."
            }
          />
        ) : result.data.length ? (
          <>
            <div className="table-scroll overflow-x-auto">
              <table className="w-full border-collapse text-start text-[13px]">
                <thead>
                  <tr>
                    <th>نام کاربری</th>
                    <th>طرح فعال</th>
                    <th>وضعیت</th>
                    <th>نگاشت نماینده</th>
                    <th className="text-end">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.map((row) => (
                    <tr key={row.id}>
                      <td className="font-medium text-foreground">
                        <span className="mobile-label" aria-hidden="true">کاربر</span>
                        <div className="min-w-0 text-end md:text-start">
                          <bdi dir="ltr" className="block truncate">{row.username}</bdi>
                          {row.name && (
                            <span className="mt-0.5 block text-xs font-normal text-muted">
                              {row.name}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-muted">
                        <span className="mobile-label" aria-hidden="true">طرح</span>
                        {row.active_plan ? (
                          <div className="min-w-0 text-end md:text-start">
                            <span className="block text-foreground">{row.active_plan.title}</span>
                            <span className="text-[11.5px] tabular-nums">
                              مصرف: {digits(Number(row.active_plan.used_traffic.toFixed(2)))} از{" "}
                              {row.active_plan.traffic_amount === "Unlimited" ||
                              row.active_plan.traffic_amount === null
                                ? "نامحدود"
                                : `${digits(Number(row.active_plan.traffic_amount))} گیگابایت`}
                            </span>
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">وضعیت</span>
                        <span
                          className={`badge ${
                            row.is_expired ? "suspended" : row.is_active ? "active" : "inactive"
                          }`}
                        >
                          {row.is_expired ? "منقضی" : row.is_active ? "فعال" : "غیرفعال"}
                        </span>
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">نگاشت</span>
                        {row.mapping ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent-ink">
                            {row.mapping.reseller_name} · {row.mapping.customer_name}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
                            قرنطینه (نگاشت‌نشده)
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="mobile-label" aria-hidden="true">عملیات</span>
                        <div className="row-actions flex justify-end gap-2">
                          {row.mapping ? (
                            <MotionButton
                              className="danger px-3 py-1.5 text-xs"
                              disabled={busyUnlink}
                              onClick={() => {
                                setUnlinkError("");
                                setUnlinking(row);
                              }}
                            >
                              <Unlink size={14} aria-hidden="true" />
                              قطع اتصال
                            </MotionButton>
                          ) : (
                            <MotionButton
                              className="secondary px-3 py-1.5 text-xs"
                              onClick={() => setLinking(row)}
                            >
                              <Link2 size={14} aria-hidden="true" />
                              اتصال به نماینده
                            </MotionButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <PaginationBar
              page={page}
              totalPages={result.meta.total_pages}
              totalCount={result.meta.total}
              onPrev={() => setPage((p) => p - 1)}
              onNext={() => setPage((p) => p + 1)}
              unit="اکانت"
            />
          </>
        ) : (
          <p className="m-0 py-6 text-center text-sm text-muted">اکانتی در سرور مرکزی یافت نشد.</p>
        )}
      </section>

      <AnimatePresence initial={false}>
        {linking && (
          <LinkClientModal
            client={linking}
            resellers={resellers}
            saved={(msg) => {
              setLinking(null);
              setMessage(msg);
              setRevision((v) => v + 1);
            }}
            close={() => setLinking(null)}
          />
        )}
        {unlinking && (
          <ConfirmDialog
            title="قطع اتصال اکانت سرویس"
            description={`آیا از قطع اتصال اکانت «${unlinking.username}» از نماینده «${unlinking.mapping?.reseller_name ?? ""}» اطمینان دارید؟`}
            details="پس از قطع اتصال، اکانت در سرور مرکزی حذف نمی‌شود و به وضعیت قرنطینه (نگاشت‌نشده) بازمی‌گردد."
            confirmLabel="قطع اتصال"
            busyLabel="در حال قطع اتصال…"
            tone="danger"
            busy={busyUnlink}
            error={unlinkError}
            onConfirm={() => unlink(unlinking)}
            onClose={() => {
              if (!busyUnlink) {
                setUnlinking(null);
                setUnlinkError("");
              }
            }}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
