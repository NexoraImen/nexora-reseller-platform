import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import { api, digits, normalizeDigits } from "./api";
import { MotionButton } from "./motion-ui";
import { errorText, Field, Modal } from "./shared-ui";
import { AdornedInput, MoneyInput, SkeletonRows, StatusBanner } from "./ui-primitives";

type Recharge = {
  id: string;
  reseller_name: string;
  amount_toman: number;
  reference: string;
  note: string;
  status: "pending" | "approved" | "rejected";
  review_note: string;
  created_at: string;
};
const labels = { pending: "در انتظار بررسی", approved: "تأییدشده", rejected: "ردشده" };
const statusBadge: Record<Recharge["status"], string> = {
  pending: "suspended",
  approved: "active",
  rejected: "archived",
};
const dateFmt = new Intl.DateTimeFormat("fa-IR", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});

export default function RechargePanel({
  admin,
  canRequest,
  onChange,
  refreshKey,
}: {
  admin: boolean;
  canRequest: boolean;
  onChange: () => void;
  refreshKey?: number;
}) {
  const [rows, setRows] = useState<Recharge[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [reviewing, setReviewing] = useState<{ row: Recharge; outcome: "approved" | "rejected" } | null>(null);
  const [reviewNote, setReviewNote] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<{ data: Recharge[] }>("/wallet/recharge-requests", "GET", undefined, controller.signal)
      .then((res) => setRows(res.data))
      .catch((err) => { if (err.name !== "AbortError") setError(errorText(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, refreshKey]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const value = Number(normalizeDigits(amount).replace(/[,٬_\s]/g, ""));
    if (!Number.isSafeInteger(value) || value < 1 || value > 10_000_000_000) {
      setError("مبلغ صحیح بین ۱ تا ۱۰ میلیارد تومان وارد کنید.");
      return;
    }
    if (reference.trim().length < 4) {
      setError("شناسهٔ پیگیری واریز باید حداقل ۴ نویسه باشد.");
      return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      await api("/wallet/recharge-requests", "POST", { amount_toman: value, reference: reference.trim(), note: note.trim() });
      setMessage("درخواست ثبت شد؛ افزایش موجودی پس از بررسی و تأیید مدیر انجام می‌شود.");
      setAmount(""); setReference(""); setNote(""); setRevision((v) => v + 1);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  async function review(event: FormEvent) {
    event.preventDefault();
    if (busy || !reviewing) return;
    if (reviewNote.trim().length < 4) {
      setError("شرح بررسی باید حداقل ۴ نویسه باشد.");
      return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      await api(`/admin/recharge-requests/${reviewing.row.id}/review`, "POST", { outcome: reviewing.outcome, review_note: reviewNote.trim() });
      setMessage(reviewing.outcome === "approved" ? "درخواست تأیید و شارژ یک‌بار در دفترکل ثبت شد." : "درخواست رد شد؛ موجودی تغییر نکرد.");
      setReviewing(null); setReviewNote(""); setRevision((v) => v + 1); onChange();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  return <section className="panel mb-5" aria-label="درخواست‌های شارژ">
    <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="m-0 text-base font-semibold text-foreground">درخواست‌های شارژ</h2>
        <p className="mt-1 mb-0 text-xs text-muted">۱۰۰ درخواست اخیر · تأیید دستی پس از احراز واریز؛ درگاه پرداختی فعال نیست.</p></div>
      <MotionButton className="secondary shrink-0" disabled={loading || busy} onClick={() => setRevision((v) => v + 1)}>تازه‌سازی درخواست‌ها</MotionButton>
    </header>
    {error && !reviewing && <StatusBanner tone="error" className="mb-3">{error}</StatusBanner>}
    {message && <StatusBanner tone="success" className="mb-3">{message}</StatusBanner>}
    {!admin && canRequest && <form onSubmit={submit} className="mb-5 grid items-end gap-x-4 gap-y-3 md:grid-cols-2 [&_.field]:mb-0">
      <MoneyInput
        label="مبلغ درخواست (تومان)"
        value={amount}
        onValueChange={setAmount}
        required
      />
      <AdornedInput
        label="شناسهٔ پیگیری واریز"
        value={reference}
        onChange={(event) => setReference(event.target.value)}
        minLength={4}
        maxLength={100}
        required
      />
      <Field label="توضیح درخواست">
        <textarea
          rows={2}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={255}
          placeholder="توضیح کوتاه برای مدیر"
        />
      </Field>
      <div className="flex items-end">
        <MotionButton className="primary w-full" type="submit" disabled={busy}>
          {busy ? "در حال ثبت…" : "ثبت درخواست شارژ"}
        </MotionButton>
      </div>
    </form>}
    {loading ? <SkeletonRows rows={2} /> : !rows.length ? <p className="text-sm text-muted">درخواست شارژی ثبت نشده است.</p> :
      <div className="grid gap-3">{rows.map((row) => <article key={row.id} className="rounded-control border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <strong className="text-sm text-foreground">{admin ? `${row.reseller_name} · ` : ""}{digits(row.amount_toman)} تومان</strong>
            <p className="my-1 flex flex-wrap items-center gap-x-2 gap-y-1 break-all text-xs text-muted">
              <span>مرجع: <bdi>{row.reference}</bdi></span>
              <span className={`badge ${statusBadge[row.status] ?? "inactive"}`}>
                {labels[row.status] ?? row.status}
              </span>
              {row.created_at && (
                <time className="tabular-nums" dateTime={row.created_at}>
                  · {dateFmt.format(new Date(row.created_at))}
                </time>
              )}
            </p>
            {row.note && <p className="my-1 break-words text-xs text-muted">{row.note}</p>}
            {row.review_note && <p className="my-1 break-words text-xs text-muted">نتیجهٔ بررسی: {row.review_note}</p>}
          </div>
          {admin && row.status === "pending" && <div className="flex flex-wrap gap-2">
            <MotionButton disabled={busy} className="secondary" onClick={() => { setReviewing({ row, outcome: "rejected" }); setError(""); }}>رد درخواست</MotionButton>
            <MotionButton disabled={busy} className="primary" onClick={() => { setReviewing({ row, outcome: "approved" }); setError(""); }}>بررسی و تأیید</MotionButton>
          </div>}
        </div>
      </article>)}</div>}
    <AnimatePresence initial={false}>
      {reviewing && <Modal title={reviewing.outcome === "approved" ? "تأیید واریز و شارژ کیف پول" : "رد درخواست شارژ"} close={() => { if (!busy) { setReviewing(null); setReviewNote(""); setError(""); } }}>
        <form onSubmit={review}>
          <p className="text-sm text-foreground">{reviewing.row.reseller_name} · {digits(reviewing.row.amount_toman)} تومان</p>
          <p className="text-xs text-muted">{reviewing.outcome === "approved" ? "فقط پس از احراز مستقل واریز تأیید کنید. ثبت شناسه توسط نماینده، اثبات پرداخت نیست." : "رد درخواست اثری بر موجودی ندارد."}</p>
          {error && <StatusBanner tone="error" className="mb-3">{error}</StatusBanner>}
          <AdornedInput label="شرح بررسی / دلیل تصمیم" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} minLength={4} maxLength={255} required />
          <footer className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
            <MotionButton className="primary" type="submit" disabled={busy}>{busy ? "در حال ثبت…" : "ثبت تصمیم"}</MotionButton>
            <button
              className="secondary"
              type="button"
              disabled={busy}
              onClick={() => { setReviewing(null); setReviewNote(""); setError(""); }}
            >
              انصراف
            </button>
          </footer>
        </form>
      </Modal>}
    </AnimatePresence>
  </section>;
}
