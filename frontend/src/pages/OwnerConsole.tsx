import { useCallback, useEffect, useState } from "react";
import { Navigate, Link } from "react-router-dom";
import { ArrowLeft, Check, ShieldCheck, X } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Badge, Button, Card, CardTitle, EmptyState, ErrorState, Field, Modal, SkeletonRows, TableWrap, useToast } from "../components/ui";

type PaymentRequest = {
  id: number;
  merchant: number;
  merchant_name: string | null;
  plan: string;
  plan_name: string;
  duration_months: number;
  reference: string;
  amount: string;
  status: string;
  rejection_reason: string;
  created_at: string;
};

export default function OwnerConsole() {
  const { user, loading } = useAuth();
  const { t, fmtMoney, fmtDate } = useI18n();
  const toast = useToast();
  const [items, setItems] = useState<PaymentRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<PaymentRequest | null>(null);
  const [reason, setReason] = useState("");
  const [rejectErr, setRejectErr] = useState("");
  const [rejectBusy, setRejectBusy] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<{ results: PaymentRequest[] }>("/api/v1/owner-console/payment-requests")
      .then((d) => setItems(d.results))
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => { if (user?.is_superuser) load(); }, [load, user]);

  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.is_superuser) return <Navigate to="/app" replace />;

  async function approve(p: PaymentRequest) {
    setBusyId(p.id);
    try {
      await api(`/api/v1/owner-console/payment-requests/${p.id}/approve`, { method: "POST", json: {} });
      toast.push("success", t("owner.approved"));
      load();
    } catch (e) { toast.push("error", errorMessage(e)); } finally { setBusyId(null); }
  }

  async function reject() {
    if (!rejecting) return;
    setRejectBusy(true); setRejectErr("");
    try {
      await api(`/api/v1/owner-console/payment-requests/${rejecting.id}/reject`, { method: "POST", json: { reason: reason.trim() } });
      toast.push("success", t("owner.rejected"));
      setRejecting(null); setReason(""); load();
    } catch (e) { setRejectErr(errorMessage(e)); } finally { setRejectBusy(false); }
  }

  return (
    <div className="min-h-screen" style={{ background: "var(--tj-canvas)" }}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6" style={{ borderColor: "var(--tj-border)", background: "var(--tj-card)" }}>
        <div className="flex items-center gap-2">
          <ShieldCheck size={20} style={{ color: "var(--tj-accent)" }} aria-hidden="true" />
          <h1 className="text-lg font-extrabold" style={{ color: "var(--tj-text)" }}>{t("owner.title")}</h1>
        </div>
        <Link to="/app" className="tj-btn tj-btn-ghost !min-h-[36px] text-sm"><ArrowLeft size={16} aria-hidden="true" className="rtl:rotate-180" /> {t("owner.back")}</Link>
      </header>
      <main className="mx-auto max-w-5xl p-4 sm:p-6">
        <Card padded={false}>
          <div className="p-3 sm:p-4"><CardTitle>{t("owner.pending")}</CardTitle></div>
          {error ? <ErrorState message={error} onRetry={load} /> : !items ? <SkeletonRows rows={4} cols={5} /> : items.length === 0 ? (
            <EmptyState icon={ShieldCheck} title={t("owner.empty")} body={t("owner.emptyBody")} />
          ) : (
            <TableWrap>
              <table className="tj-table">
                <thead><tr><th>{t("owner.merchant")}</th><th>{t("settings.plan")}</th><th>{t("owner.duration")}</th><th>{t("owner.amount")}</th><th>{t("owner.reference")}</th><th>{t("common.date")}</th><th>{t("owner.actions")}</th></tr></thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.id}>
                      <td className="font-semibold">{p.merchant_name ?? `#${p.merchant}`}</td>
                      <td><Badge>{p.plan_name || p.plan}</Badge></td>
                      <td className="tabular-nums">{p.duration_months} {t("settings.month")}</td>
                      <td className="tabular-nums">{fmtMoney(p.amount)}</td>
                      <td><span dir="ltr" className="font-mono text-xs">{p.reference}</span></td>
                      <td className="whitespace-nowrap text-xs">{fmtDate(p.created_at)}</td>
                      <td>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="primary" icon={Check} loading={busyId === p.id} onClick={() => approve(p)}>{t("owner.approve")}</Button>
                          <Button size="sm" variant="ghost" icon={X} onClick={() => { setRejecting(p); setReason(""); setRejectErr(""); }}>{t("owner.reject")}</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>
      </main>
      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title={t("owner.rejectTitle")} size="sm" footer={<><Button onClick={() => setRejecting(null)}>{t("common.cancel")}</Button><Button variant="primary" loading={rejectBusy} onClick={reject} disabled={!reason.trim()}>{t("owner.reject")}</Button></>}>
        <Field label={t("owner.reason")} htmlFor="rej-reason" required>
          <textarea id="rej-reason" className="tj-input min-h-[90px]" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {rejectErr ? <p role="alert" className="mt-2 text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{rejectErr}</p> : null}
      </Modal>
    </div>
  );
}
