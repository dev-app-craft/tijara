import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, CheckCircle2, Download, FileText, Plus, Receipt, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { api, errorMessage, getToken } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { useAsync } from "../lib/hooks";
import { Badge, Button, Card, CardTitle, EmptyState, ErrorState, Field, Modal, PageHeader, SkeletonRows, StatCard, StatusBadge, TableWrap, useToast } from "../components/ui";
import type { Kpi } from "./Dashboard";

type Settlement = { id: number; order: number; order_number: string; collected_amount: string; transferred_amount: string; shipping_fee: string; commission: string; expected_transfer: string; status: string; statement_ref: string; note: string; collected_at: string; transferred_at: string | null; reconciled_at: string | null; created_at: string };
type Expense = { id: number; category: string; amount: string; incurred_at: string; note: string };
type FinanceDoc = { id: number; kind: string; number: string; snapshot: Record<string, unknown>; created_at: string };
type Report = { from: string; to: string; results: Record<string, unknown>[]; estimated: boolean };

function iso(offsetDays = 0) { const d = new Date(); d.setDate(d.getDate() + offsetDays); return d.toISOString().slice(0, 10); }
const EXPENSE_CATS = ["marketing", "packaging", "wages", "rent", "transport", "other"];

export default function FinancePage() {
  const { storeId, can } = useStore();
  const { t, fmtMoney, fmtNumber } = useI18n();
  const toast = useToast();
  const [from, setFrom] = useState(iso(-29));
  const [to, setTo] = useState(iso(0));
  const [applied, setApplied] = useState({ from, to });
  const kpis = useAsync(() => api<Kpi>(`/api/v1/stores/${storeId}/finance/kpis?from=${applied.from}&to=${applied.to}`), [storeId, applied.from, applied.to]);
  const k = kpis.data;

  const bars = useMemo(() => {
    if (!k) return [];
    return [
      { key: "finance.revenue", value: Number(k.delivered_revenue), tone: "var(--tj-accent)" },
      { key: "finance.refunds", value: Number(k.returns_total), tone: "var(--tj-danger)" },
      { key: "finance.cod", value: Number(k.shipping_collected), tone: "var(--tj-warning)" },
      { key: "finance.net", value: Number(k.estimated_profit), tone: "var(--tj-success)" },
      { key: "finance.expenses", value: Number(k.expenses_total), tone: "var(--tj-text-muted)" },
    ];
  }, [k]);
  const maxBar = Math.max(1, ...bars.map((b) => b.value));

  const [reportType, setReportType] = useState("products");
  const [report, setReport] = useState<Report | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportErr, setReportErr] = useState<string | null>(null);
  const [reportTitle, setReportTitle] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  async function downloadReportPdf() {
    setPdfBusy(true);
    try {
      const token = getToken();
      const res = await fetch(`/api/v1/stores/${storeId}/finance/report.pdf?from=${applied.from}&to=${applied.to}`, { headers: token ? { Authorization: `Token ${token}` } : {} });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `finance-report-${applied.from}-${applied.to}.pdf`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { toast.push("error", errorMessage(e)); }
    finally { setPdfBusy(false); }
  }
  async function runReport() {
    setReportLoading(true); setReportErr(null);
    try { setReport(await api<Report>(`/api/v1/stores/${storeId}/reports/${reportType}?from=${applied.from}&to=${applied.to}`)); }
    catch (e) { setReportErr(errorMessage(e)); setReport(null); } finally { setReportLoading(false); }
  }

  return (
    <div>
      <PageHeader title={t("finance.title")} subtitle={t("finance.subtitle")} actions={
        <div className="flex flex-wrap items-end gap-2">
          <div><label className="tj-label" htmlFor="fin-from">{t("finance.from")}</label><input id="fin-from" type="date" className="tj-input !w-auto" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label className="tj-label" htmlFor="fin-to">{t("finance.to")}</label><input id="fin-to" type="date" className="tj-input !w-auto" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <Button variant="primary" onClick={() => setApplied({ from, to })}>{t("finance.apply")}</Button>
          {can("finance.read") ? <Button icon={Download} loading={pdfBusy} onClick={() => void downloadReportPdf()}>تصدير PDF</Button> : null}
        </div>
      } />

      {kpis.error ? <Card className="mb-5"><ErrorState message={kpis.error} onRetry={kpis.reload} /></Card> : (
        <>
          <div className="tj-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label={t("finance.revenue")} value={fmtMoney(k?.delivered_revenue)} icon={TrendingUp} loading={kpis.loading} hint={`${t("finance.orders")}: ${fmtNumber(k?.orders_count ?? 0)}`} />
            <StatCard label={t("finance.net")} value={fmtMoney(k?.estimated_profit)} icon={Wallet} loading={kpis.loading} hint={k?.estimated ? t("finance.estimated") : undefined} tone="success" />
            <StatCard label={t("finance.refunds")} value={fmtMoney(k?.returns_total)} icon={TrendingDown} tone="danger" loading={kpis.loading} hint={`${t("finance.returns")}: ${fmtNumber(k?.returns_count ?? 0)}`} />
            <StatCard label={t("finance.expenses")} value={fmtMoney(k?.expenses_total)} icon={Receipt} tone="warning" loading={kpis.loading} />
          </div>
          <div className="mt-5 grid gap-5 xl:grid-cols-3">
            <Card className="xl:col-span-1">
              <CardTitle>{t("finance.kpis")} · <span dir="ltr" className="inline-block tabular-nums">{k?.period.from} → {k?.period.to}</span></CardTitle>
              {kpis.loading ? <div className="space-y-3">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="tj-skeleton h-5" />)}</div> : (
                <ul className="space-y-3">
                  {bars.map((b) => {
                    const pct = Math.max(0, Math.min(100, (Math.abs(b.value) / maxBar) * 100));
                    return (
                      <li key={b.key}>
                        <div className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold"><span style={{ color: "var(--tj-text-secondary)" }}>{t(b.key)}</span><span className="tabular-nums">{fmtMoney(b.value)}</span></div>
                        <div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--tj-surface)" }}><div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: b.tone }} /></div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
            <Card className="xl:col-span-2">
              <CardTitle>{t("finance.reports")}</CardTitle>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[160px] flex-1"><Field label={t("finance.reportType")} htmlFor="rep-type"><select id="rep-type" className="tj-select" value={reportType} onChange={(e) => setReportType(e.target.value)}><option value="products">products</option><option value="shipping">shipping</option><option value="store">store</option></select></Field></div>
                <div className="min-w-[180px] flex-1"><Field label={t("finance.reportTitle")} htmlFor="rep-title"><input id="rep-title" className="tj-input" value={reportTitle} onChange={(e) => setReportTitle(e.target.value)} /></Field></div>
                <Button variant="primary" icon={BarChart3} loading={reportLoading} onClick={runReport}>{t("finance.generate")}</Button>
              </div>
              {reportErr ? <div className="mt-3"><ErrorState message={reportErr} onRetry={runReport} /></div> : report ? (
                <div className="mt-4">
                  {reportTitle ? <h3 className="mb-2 text-sm font-bold">{reportTitle}</h3> : null}
                  <ReportTable rows={report.results} fmtMoney={fmtMoney} />
                  <p className="mt-2 text-xs" style={{ color: "var(--tj-text-muted)" }}><span dir="ltr" className="inline-block tabular-nums">{report.from} → {report.to}</span>{report.estimated ? ` · ${t("finance.estimated")}` : ""}</p>
                </div>
              ) : null}
            </Card>
          </div>
        </>
      )}

      {can("settlements.read") ? <SettlementsSection storeId={storeId} canWrite={can("settlements.write")} toastPush={toast.push} /> : null}
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <ExpensesSection storeId={storeId} canWrite={can("finance.manage")} toastPush={toast.push} />
        <DocumentsSection storeId={storeId} toastPush={toast.push} />
        {can("finance.manage") ? <ProductCostsSection storeId={storeId} toastPush={toast.push} /> : null}
      </div>
    </div>
  );
}

function ReportTable({ rows, fmtMoney }: { rows: Record<string, unknown>[]; fmtMoney: (v: number | string | null | undefined) => string }) {
  const { t } = useI18n();
  if (rows.length === 0) return <EmptyState icon={FileText} title={t("common.emptyTitle")} />;
  const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const isMoney = (k: string) => /revenue|sales|total|profit|amount|cost|fee|refund|collected|expense/i.test(k);
  return (
    <TableWrap>
      <table className="tj-table">
        <thead><tr>{cols.map((c) => <th key={c}>{c.replaceAll("_", " ")}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{cols.map((c) => {
              const v = r[c];
              const text = v === null || v === undefined ? "—" : typeof v === "number" && isMoney(c) ? fmtMoney(v) : typeof v === "object" ? JSON.stringify(v) : String(v);
              return <td key={c} className="whitespace-nowrap tabular-nums">{text}</td>;
            })}</tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function SettlementsSection({ storeId, canWrite, toastPush }: { storeId: number; canWrite: boolean; toastPush: (k: "success" | "error" | "info", s: string) => void }) {
  const { t, fmtMoney, fmtDate } = useI18n();
  const [rows, setRows] = useState<Settlement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { setError(null); api<Settlement[]>(`/api/v1/stores/${storeId}/cod-settlements`).then(setRows).catch((e) => setError(errorMessage(e))); }, [storeId]);
  useEffect(load, [load]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ order_id: "", collected_amount: "", shipping_fee: "0", commission: "0", statement_ref: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState<string | null>(null);
  const [transfer, setTransfer] = useState<Settlement | null>(null);
  const [trAmount, setTrAmount] = useState(""); const [trRef, setTrRef] = useState("");

  async function create() {
    setBusy("create"); setErr("");
    try {
      await api(`/api/v1/stores/${storeId}/cod-settlements`, { method: "POST", json: { order_id: Number(form.order_id), collected_amount: form.collected_amount, shipping_fee: form.shipping_fee || "0", commission: form.commission || "0", statement_ref: form.statement_ref } });
      toastPush("success", t("common.created")); setOpen(false); load();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(null); }
  }
  async function submitTransfer() {
    if (!transfer) return;
    setBusy("transfer");
    try {
      await api(`/api/v1/stores/${storeId}/cod-settlements/${transfer.id}/transfer`, { method: "POST", json: { transferred_amount: trAmount, statement_ref: trRef } });
      toastPush("success", t("common.saved")); setTransfer(null); load();
    } catch (e) { toastPush("error", errorMessage(e)); } finally { setBusy(null); }
  }
  async function reconcile(s: Settlement) {
    setBusy(`rec-${s.id}`);
    try { await api(`/api/v1/stores/${storeId}/cod-settlements/${s.id}/reconcile`, { method: "POST", json: { statement_ref: s.statement_ref || "" } }); toastPush("success", t("common.updated")); load(); }
    catch (e) { toastPush("error", errorMessage(e)); } finally { setBusy(null); }
  }

  return (
    <Card className="mt-5" padded={false}>
      <div className="flex items-center justify-between gap-2 p-4 sm:p-5">
        <CardTitle>{t("finance.settlements")}</CardTitle>
        {canWrite ? <Button variant="primary" icon={Plus} onClick={() => { setForm({ order_id: "", collected_amount: "", shipping_fee: "0", commission: "0", statement_ref: "" }); setErr(""); setOpen(true); }}>{t("common.new")}</Button> : null}
      </div>
      {error ? <ErrorState message={error} onRetry={load} /> : !rows ? <SkeletonRows rows={3} cols={5} /> : rows.length === 0 ? <EmptyState icon={Wallet} title={t("finance.noSettlements")} /> : (
        <TableWrap>
          <table className="tj-table">
            <thead><tr><th>{t("shipping.order")}</th><th>Collected</th><th>Expected</th><th>Transferred</th><th>{t("common.status")}</th><th>{t("common.date")}</th><th>{t("common.actions")}</th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="font-bold" dir="ltr">#{s.order_number}</td>
                  <td className="tabular-nums">{fmtMoney(s.collected_amount)}</td>
                  <td className="tabular-nums">{fmtMoney(s.expected_transfer)}</td>
                  <td className="tabular-nums">{fmtMoney(s.transferred_amount)}</td>
                  <td><StatusBadge status={s.status} /></td>
                  <td>{fmtDate(s.created_at)}</td>
                  <td>{canWrite ? <div className="flex gap-1">{s.status !== "reconciled" ? <Button size="sm" variant="ghost" onClick={() => { setTransfer(s); setTrAmount(s.expected_transfer); setTrRef(s.statement_ref || ""); }}>Transfer</Button> : null}{s.status === "transferred" ? <Button size="sm" variant="ghost" icon={CheckCircle2} loading={busy === `rec-${s.id}`} onClick={() => reconcile(s)}>Reconcile</Button> : null}</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={t("common.new")} size="md" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy === "create"} onClick={create} disabled={!form.order_id || !form.collected_amount}>{t("common.save")}</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("returns.orderId")} htmlFor="st-order" required><input id="st-order" type="number" min="1" className="tj-input" dir="ltr" value={form.order_id} onChange={(e) => setForm((f) => ({ ...f, order_id: e.target.value }))} /></Field>
          <Field label="Collected" htmlFor="st-coll" required><input id="st-coll" type="number" min="0" step="0.01" className="tj-input" dir="ltr" value={form.collected_amount} onChange={(e) => setForm((f) => ({ ...f, collected_amount: e.target.value }))} /></Field>
          <Field label={t("orders.deliveryFee")} htmlFor="st-fee"><input id="st-fee" type="number" min="0" step="0.01" className="tj-input" dir="ltr" value={form.shipping_fee} onChange={(e) => setForm((f) => ({ ...f, shipping_fee: e.target.value }))} /></Field>
          <Field label="Commission" htmlFor="st-com"><input id="st-com" type="number" min="0" step="0.01" className="tj-input" dir="ltr" value={form.commission} onChange={(e) => setForm((f) => ({ ...f, commission: e.target.value }))} /></Field>
          <div className="sm:col-span-2"><Field label="Statement ref" htmlFor="st-ref"><input id="st-ref" className="tj-input" dir="ltr" value={form.statement_ref} onChange={(e) => setForm((f) => ({ ...f, statement_ref: e.target.value }))} /></Field></div>
          {err ? <p role="alert" className="text-sm font-medium sm:col-span-2" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        </div>
      </Modal>
      <Modal open={Boolean(transfer)} onClose={() => setTransfer(null)} title="Transfer" size="sm" footer={<><Button onClick={() => setTransfer(null)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy === "transfer"} onClick={submitTransfer} disabled={!trAmount}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <Field label="Transferred amount" htmlFor="tr-amt" required><input id="tr-amt" type="number" min="0" step="0.01" className="tj-input" dir="ltr" value={trAmount} onChange={(e) => setTrAmount(e.target.value)} /></Field>
          <Field label="Statement ref" htmlFor="tr-ref"><input id="tr-ref" className="tj-input" dir="ltr" value={trRef} onChange={(e) => setTrRef(e.target.value)} /></Field>
        </div>
      </Modal>
    </Card>
  );
}

function ExpensesSection({ storeId, canWrite, toastPush }: { storeId: number; canWrite: boolean; toastPush: (k: "success" | "error" | "info", s: string) => void }) {
  const { t, fmtMoney, fmtDate } = useI18n();
  const [rows, setRows] = useState<Expense[] | null>(null); const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { setError(null); api<Expense[]>(`/api/v1/stores/${storeId}/expenses`).then(setRows).catch((e) => setError(errorMessage(e))); }, [storeId]);
  useEffect(load, [load]);
  const [open, setOpen] = useState(false); const [form, setForm] = useState({ category: "other", amount: "", incurred_at: iso(0), note: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true); setErr("");
    try { await api(`/api/v1/stores/${storeId}/expenses`, { method: "POST", json: { ...form, amount: form.amount || "0.01" } }); toastPush("success", t("common.created")); setOpen(false); load(); }
    catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Card padded={false}>
      <div className="flex items-center justify-between gap-2 p-4 sm:p-5"><CardTitle>{t("finance.expenses")}</CardTitle>{canWrite ? <Button variant="primary" icon={Plus} onClick={() => { setForm({ category: "other", amount: "", incurred_at: iso(0), note: "" }); setErr(""); setOpen(true); }}>{t("finance.addExpense")}</Button> : null}</div>
      {error ? <ErrorState message={error} onRetry={load} /> : !rows ? <SkeletonRows rows={3} cols={3} /> : rows.length === 0 ? <EmptyState icon={Receipt} title={t("finance.noExpenses")} /> : (
        <TableWrap>
          <table className="tj-table"><thead><tr><th>{t("finance.category")}</th><th>{t("finance.amount")}</th><th>{t("common.date")}</th><th>{t("finance.label")}</th></tr></thead><tbody>{rows.map((e) => <tr key={e.id}><td><Badge>{e.category}</Badge></td><td className="font-bold tabular-nums">{fmtMoney(e.amount)}</td><td>{fmtDate(e.incurred_at)}</td><td className="text-sm">{e.note || "—"}</td></tr>)}</tbody></table>
        </TableWrap>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={t("finance.addExpense")} size="sm" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={create} disabled={!form.amount}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("finance.category")} htmlFor="ex-cat"><select id="ex-cat" className="tj-select" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>{EXPENSE_CATS.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
          <Field label={t("finance.amount")} htmlFor="ex-amt" required><input id="ex-amt" type="number" min="0.01" step="0.01" className="tj-input" dir="ltr" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} /></Field>
          <Field label={t("common.date")} htmlFor="ex-date" required><input id="ex-date" type="date" className="tj-input" dir="ltr" value={form.incurred_at} onChange={(e) => setForm((f) => ({ ...f, incurred_at: e.target.value }))} /></Field>
          <Field label={t("finance.label")} htmlFor="ex-note"><input id="ex-note" className="tj-input" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} /></Field>
          {err ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        </div>
      </Modal>
    </Card>
  );
}

function DocumentsSection({ storeId, toastPush }: { storeId: number; toastPush: (k: "success" | "error" | "info", s: string) => void }) {
  const { t, fmtDate } = useI18n();
  const [rows, setRows] = useState<FinanceDoc[] | null>(null); const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { setError(null); api<FinanceDoc[]>(`/api/v1/stores/${storeId}/documents`).then(setRows).catch((e) => setError(errorMessage(e))); }, [storeId]);
  useEffect(load, [load]);
  const [open, setOpen] = useState(false); const [form, setForm] = useState({ kind: "monthly_financial", from: iso(-29).slice(0, 7), to: iso(0), return_request_id: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true); setErr("");
    try {
      const payload: Record<string, unknown> = form.kind === "monthly_financial" ? { kind: form.kind, from: `${form.from}-01`, to: form.to } : { kind: form.kind, return_request_id: Number(form.return_request_id) };
      await api(`/api/v1/stores/${storeId}/documents`, { method: "POST", json: payload });
      toastPush("success", t("common.created")); setOpen(false); load();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  async function download(doc: FinanceDoc) {
    try {
      const token = getToken();
      const res = await fetch(`/api/v1/stores/${storeId}/documents/${doc.id}/pdf`, { headers: token ? { Authorization: `Token ${token}` } : {} });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `${doc.number}.pdf`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { toastPush("error", errorMessage(e)); }
  }
  return (
    <Card padded={false}>
      <div className="flex items-center justify-between gap-2 p-4 sm:p-5"><CardTitle>{t("finance.documents")}</CardTitle><Button variant="primary" icon={Plus} onClick={() => { setForm({ kind: "monthly_financial", from: iso(-29).slice(0, 7), to: iso(0), return_request_id: "" }); setErr(""); setOpen(true); }}>{t("common.new")}</Button></div>
      {error ? <ErrorState message={error} onRetry={load} /> : !rows ? <SkeletonRows rows={3} cols={3} /> : rows.length === 0 ? <EmptyState icon={FileText} title={t("finance.noDocuments")} /> : (
        <TableWrap>
          <table className="tj-table"><thead><tr><th>#</th><th>{t("products.couponType")}</th><th>{t("common.date")}</th><th>{t("common.actions")}</th></tr></thead><tbody>{rows.map((d) => <tr key={d.id}><td dir="ltr" className="font-semibold">{d.number}</td><td><Badge>{d.kind}</Badge></td><td>{fmtDate(d.created_at)}</td><td><Button size="sm" icon={Download} onClick={() => download(d)}>{t("finance.download")}</Button></td></tr>)}</tbody></table>
        </TableWrap>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={t("common.new")} size="sm" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={create}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("finance.reportType")} htmlFor="doc-kind"><select id="doc-kind" className="tj-select" value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}><option value="monthly_financial">monthly_financial</option><option value="return">return</option><option value="exchange">exchange</option></select></Field>
          {form.kind === "monthly_financial" ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("finance.from")} htmlFor="doc-from"><input id="doc-from" type="month" className="tj-input" dir="ltr" value={form.from} onChange={(e) => setForm((f) => ({ ...f, from: e.target.value }))} /></Field>
              <Field label={t("finance.to")} htmlFor="doc-to"><input id="doc-to" type="date" className="tj-input" dir="ltr" value={form.to} onChange={(e) => setForm((f) => ({ ...f, to: e.target.value }))} /></Field>
            </div>
          ) : <Field label={t("returns.request")} htmlFor="doc-rr" required><input id="doc-rr" type="number" min="1" className="tj-input" dir="ltr" value={form.return_request_id} onChange={(e) => setForm((f) => ({ ...f, return_request_id: e.target.value }))} /></Field>}
          {err ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        </div>
      </Modal>
    </Card>
  );
}

type CostRow = { id: number; product: number; product_name?: string; cost: string; effective_from: string };

function ProductCostsSection({ storeId, toastPush }: { storeId: number; toastPush: (k: "success" | "error" | "info", s: string) => void }) {
  const { t, fmtMoney } = useI18n();
  const [rows, setRows] = useState<CostRow[] | null>(null);
  const [products, setProducts] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [productId, setProductId] = useState("");
  const [cost, setCost] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(iso());
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState("");

  const load = useCallback(() => {
    setError(null);
    api<CostRow[]>(`/api/v1/stores/${storeId}/product-costs`).then(setRows).catch((e) => setError(errorMessage(e)));
  }, [storeId]);
  useEffect(load, [load]);
  useEffect(() => {
    api<{ results: { id: number; name: string }[] }>(`/api/v1/stores/${storeId}/products?page_size=100`)
      .then((d) => setProducts((d.results ?? []).map((p) => ({ id: p.id, name: p.name }))))
      .catch(() => setProducts([]));
  }, [storeId]);

  async function save() {
    setBusy(true); setFormErr("");
    try {
      await api(`/api/v1/stores/${storeId}/product-costs`, { method: "POST", json: { product_id: Number(productId), cost, effective_from: effectiveFrom } });
      toastPush("success", t("common.saved"));
      setCost(""); setProductId(""); load();
    } catch (e) { setFormErr(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <Card className="mt-5" padded={false}>
      <div className="p-4 sm:p-5">
        <CardTitle>تكلفة المنتج (product-costs) — لحساب صافي الربح الحقيقي</CardTitle>
        <div className="mt-3 grid gap-3 sm:grid-cols-4">
          <Field label="المنتج" htmlFor="pc-product" required>
            <select id="pc-product" className="tj-select" value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">—</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="التكلفة (دج)" htmlFor="pc-cost" required>
            <input id="pc-cost" dir="ltr" type="number" min="0" step="0.01" className="tj-input tabular-nums" value={cost} onChange={(e) => setCost(e.target.value)} />
          </Field>
          <Field label="تاريخ السريان" htmlFor="pc-date" required>
            <input id="pc-date" dir="ltr" type="date" className="tj-input" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
          </Field>
          <div className="flex items-end"><Button variant="primary" icon={Plus} loading={busy} disabled={!productId || !cost || !effectiveFrom} onClick={save} className="w-full">{t("common.save")}</Button></div>
        </div>
        {formErr ? <p role="alert" className="mt-2 text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{formErr}</p> : null}
      </div>
      {error ? <ErrorState message={error} onRetry={load} /> : !rows ? <SkeletonRows rows={3} cols={3} /> : rows.length === 0 ? <EmptyState icon={Receipt} title="لا توجد تكاليف مسجلة" /> : (
        <TableWrap>
          <table className="tj-table">
            <thead><tr><th>المنتج</th><th>التكلفة</th><th>تاريخ السريان</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.product_name ?? `#${r.product}`}</td>
                  <td className="tabular-nums">{fmtMoney(r.cost)}</td>
                  <td className="tabular-nums">{r.effective_from}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}
