import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Star, Users } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useDebounced, usePaged } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { Badge, Button, Card, EmptyState, ErrorState, Field, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, Tabs, useToast } from "../components/ui";

type Customer = { id: number; name: string; phone: string; email: string; notes: string; tags: string[]; orders_count: number; created_at: string };
type Review = { id: number; product_name: string; rating: number; comment: string; status: string; reward_coupon_code: string | null; created_at: string };

function segmentOf(c: Customer) {
  if (c.orders_count === 0) return "new";
  if (c.orders_count >= 3) return "vip";
  return "active";
}

export default function CrmPage() {
  const { storeId, can } = useStore();
  const { t } = useI18n();
  const [tab, setTab] = useState("customers");
  return (
    <div>
      <PageHeader title={t("crm.title")} subtitle={t("crm.subtitle")} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "customers", label: t("crm.tab.customers") }, { id: "reviews", label: t("crm.tab.reviews") }]} />
      {tab === "customers" ? <CustomersTab storeId={storeId} canWrite={can("customers.write")} /> : <ReviewsTab storeId={storeId} canModerate={can("reviews.moderate")} />}
    </div>
  );
}

function CustomersTab({ storeId, canWrite }: { storeId: number; canWrite: boolean }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q);
  const [segment, setSegment] = useState("all");
  const list = usePaged<Customer>(`/api/v1/stores/${storeId}/customers`, { q: debouncedQ || undefined }, [storeId, debouncedQ]);
  const { items: rows, error, loading, reload: load, next, loadMore, loadingMore } = list;

  const filtered = useMemo(() => rows.filter((c) => segment === "all" || segmentOf(c) === segment), [rows, segment]);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", email: "", notes: "", tags: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setErr("");
    try {
      await api(`/api/v1/stores/${storeId}/customers`, { method: "POST", json: { ...form, tags: form.tags.split(",").map((s) => s.trim()).filter(Boolean) } });
      toast.push("success", t("common.created")); setOpen(false); load();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <Card className="mb-4" padded={false}>
        <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:p-4">
          <div className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3" style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
            <input className="tj-input ps-10" placeholder={t("common.search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("common.search")} />
          </div>
          <select className="tj-select sm:w-44" value={segment} onChange={(e) => setSegment(e.target.value)} aria-label={t("crm.segment")}>
            <option value="all">{t("crm.segment")}: {t("crm.segmentAll")}</option>
            <option value="new">{t("crm.segmentNew")}</option><option value="active">{t("crm.segmentActive")}</option><option value="vip">{t("crm.segmentVip")}</option>
          </select>
          {canWrite ? <Button variant="primary" onClick={() => { setForm({ name: "", phone: "", email: "", notes: "", tags: "" }); setErr(""); setOpen(true); }}>{t("common.new")}</Button> : null}
        </div>
      </Card>
      <Card padded={false}>
        {error ? <ErrorState message={error} onRetry={load} /> : loading && rows.length === 0 ? <SkeletonRows rows={5} cols={4} /> : filtered.length === 0 ? <EmptyState icon={Users} title={t("crm.noCustomers")} body={t("common.emptyBody")} /> : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("common.name")}</th><th>{t("common.phone")}</th><th>{t("common.email")}</th><th>{t("crm.ordersCount")}</th><th>{t("crm.segment")}</th><th>{t("common.date")}</th></tr></thead>
              <tbody>
                {filtered.map((c) => (
                  <tr key={c.id}>
                    <td><div className="font-semibold">{c.name}</div>{c.tags.length ? <div className="mt-0.5 flex flex-wrap gap-1">{c.tags.slice(0, 3).map((tag) => <Badge key={tag}>{tag}</Badge>)}</div> : null}</td>
                    <td dir="ltr">{c.phone}</td>
                    <td dir="ltr" className="text-xs">{c.email || "—"}</td>
                    <td className="tabular-nums font-bold">{c.orders_count}</td>
                    <td><Badge tone={segmentOf(c) === "vip" ? "info" : "neutral"}>{t(`crm.segment${segmentOf(c)[0].toUpperCase()}${segmentOf(c).slice(1)}`)}</Badge></td>
                    <td>{fmtDate(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        {next ? <div className="flex justify-center p-3"><Button loading={loadingMore} onClick={loadMore}>{t("common.loadMore")}</Button></div> : null}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title={t("common.new")} size="sm" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={submit} disabled={!form.name || !form.phone}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("common.name")} htmlFor="cu-name" required><input id="cu-name" className="tj-input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
          <Field label={t("common.phone")} htmlFor="cu-phone" required><input id="cu-phone" className="tj-input" dir="ltr" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></Field>
          <Field label={t("common.email")} htmlFor="cu-email"><input id="cu-email" type="email" className="tj-input" dir="ltr" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></Field>
          <Field label="Tags" htmlFor="cu-tags" hint="a, b, c"><input id="cu-tags" className="tj-input" value={form.tags} onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))} /></Field>
          <Field label={t("common.notes")} htmlFor="cu-notes"><textarea id="cu-notes" className="tj-textarea" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} /></Field>
          {err ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        </div>
      </Modal>
    </>
  );
}

function ReviewsTab({ storeId, canModerate }: { storeId: number; canModerate: boolean }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [status, setStatus] = useState("all");
  const [rows, setRows] = useState<Review[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api<Review[]>(`/api/v1/stores/${storeId}/reviews${status !== "all" ? `?status=${status}` : ""}`).then(setRows).catch((e) => setError(errorMessage(e)));
  }, [storeId, status]);
  useEffect(load, [load]);
  async function moderate(r: Review, decision: "approved" | "rejected") {
    try {
      await api(`/api/v1/stores/${storeId}/reviews/${r.id}/moderate`, { method: "POST", json: { decision } });
      toast.push("success", t("common.updated")); load();
    } catch (e) { toast.push("error", errorMessage(e)); }
  }
  return (
    <>
      <div className="mb-3 flex justify-end">
        <select className="tj-select !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("crm.reviewStatus")}>
          <option value="all">{t("crm.reviewStatus")}: {t("common.all")}</option>
          <option value="pending">pending</option><option value="approved">approved</option><option value="rejected">rejected</option>
        </select>
      </div>
      <Card padded={false}>
        {error ? <ErrorState message={error} onRetry={load} /> : !rows ? <SkeletonRows rows={4} cols={4} /> : rows.length === 0 ? <EmptyState icon={Star} title={t("crm.noReviews")} body={t("common.emptyBody")} /> : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("crm.product")}</th><th>{t("crm.rating")}</th><th>Comment</th><th>{t("common.date")}</th><th>{t("crm.reviewStatus")}</th><th>{t("common.actions")}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold">{r.product_name}</td>
                    <td><span className="inline-flex items-center gap-1 font-bold" dir="ltr"><Star size={14} style={{ color: "var(--tj-warning)" }} aria-hidden="true" />{r.rating}/5</span></td>
                    <td className="max-w-[320px] text-sm">{r.comment || "—"}{r.reward_coupon_code ? <Badge tone="info" className="ms-2">{r.reward_coupon_code}</Badge> : null}</td>
                    <td>{fmtDate(r.created_at)}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td>{canModerate && r.status === "pending" ? <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => moderate(r, "approved")}>{t("crm.approve")}</Button><Button size="sm" variant="ghost" onClick={() => moderate(r, "rejected")}>{t("crm.reject")}</Button></div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </>
  );
}
