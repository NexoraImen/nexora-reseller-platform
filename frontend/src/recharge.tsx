import { useEffect, useState, type FormEvent } from "react";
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

export default function RechargePanel({ admin, canRequest, onChange }: { admin: boolean; canRequest: boolean; onChange: () => void }) {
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
    api<{ data: Recharge[] }>("/wallet/recharge-requests", "GET", undefined, controller.signal)
      .then((res) => setRows(res.data))
      .catch((err) => { if (err.name !== "AbortError") setError(errorText(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = Number(normalizeDigits(amount).replace(/[,٬_\s]/g, ""));
    if (!Number.isSafeInteger(value) || value < 1 || value > 10_000_000_000) {
      setError("مبلغ صحیح بین ۱ تا ۱۰ میلیارد تومان وارد کنید.");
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
    if (!reviewing) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await api(`/admin/recharge-requests/${reviewing.row.id}/review`, "POST", { outcome: reviewing.outcome, review_note: reviewNote.trim() });
      setMessage(reviewing.outcome === "approved" ? "درخواست تأیید و شارژ یک‌بار در دفترکل ثبت شد." : "درخواست رد شد؛ موجودی تغییر نکرد.");
      setReviewing(null); setReviewNote(""); setRevision((v) => v + 1); onChange();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  return <section className="panel mb-5" aria-label="درخواست‌های شارژ">
    <header className="mb-4 flex items-center justify-between gap-3">
      <div><h2 className="m-0 text-base font-semibold text-foreground">درخواست‌های شارژ</h2>
        <p className="mt-1 mb-0 text-xs text-muted">۱۰۰ درخواست اخیر · تأیید دستی پس از احراز واریز؛ درگاه پرداختی فعال نیست.</p></div>
      <MotionButton className="secondary" disabled={loading || busy} onClick={() => setRevision((v) => v + 1)}>تازه‌سازی درخواست‌ها</MotionButton>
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
        <MotionButton className="w-full" type="submit" disabled={busy}>
          {busy ? "در حال ثبت…" : "ثبت درخواست شارژ"}
        </MotionButton>
      </div>
    </form>}
    {loading ? <SkeletonRows rows={2} /> : !rows.length ? <p className="text-sm text-muted">درخواست شارژی ثبت نشده است.</p> :
      <div className="grid gap-3">{rows.map((row) => <article key={row.id} className="rounded-control border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><strong className="text-sm text-foreground">{admin ? `${row.reseller_name} · ` : ""}{digits(row.amount_toman)} تومان</strong>
            <p className="my-1 break-all text-xs text-muted">مرجع: <bdi>{row.reference}</bdi> · {labels[row.status]}</p>
            {row.note && <p className="my-1 break-words text-xs text-muted">{row.note}</p>}
            {row.review_note && <p className="my-1 break-words text-xs text-muted">نتیجهٔ بررسی: {row.review_note}</p>}</div>
          {admin && row.status === "pending" && <div className="flex gap-2">
            <MotionButton disabled={busy} className="secondary" onClick={() => { setReviewing({ row, outcome: "rejected" }); setError(""); }}>رد درخواست</MotionButton>
            <MotionButton disabled={busy} onClick={() => { setReviewing({ row, outcome: "approved" }); setError(""); }}>بررسی و تأیید</MotionButton>
          </div>}
        </div>
      </article>)}</div>}
    {reviewing && <Modal title={reviewing.outcome === "approved" ? "تأیید واریز و شارژ کیف پول" : "رد درخواست شارژ"} close={() => { if (!busy) { setReviewing(null); setReviewNote(""); setError(""); } }}>
      <form onSubmit={review}>
        <p className="text-sm text-foreground">{reviewing.row.reseller_name} · {digits(reviewing.row.amount_toman)} تومان</p>
        <p className="text-xs text-muted">{reviewing.outcome === "approved" ? "فقط پس از احراز مستقل واریز تأیید کنید. ثبت شناسه توسط نماینده، اثبات پرداخت نیست." : "رد درخواست اثری بر موجودی ندارد."}</p>
        {error && <StatusBanner tone="error" className="mb-3">{error}</StatusBanner>}
        <AdornedInput label="شرح بررسی / دلیل تصمیم" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} minLength={4} maxLength={255} required />
        <MotionButton className="mt-4" type="submit" disabled={busy}>{busy ? "در حال ثبت…" : "ثبت تصمیم"}</MotionButton>
      </form>
    </Modal>}
  </section>;
}
