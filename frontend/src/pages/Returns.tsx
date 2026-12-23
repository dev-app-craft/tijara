import { useCallback, useEffect, useState } from "react";
import { Check, ClipboardCheck, PackageOpen, Plus, RotateCcw, Wallet, X } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { Badge, Button, Card, Drawer, EmptyState, ErrorState, Field, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, Toggle, useToast } from "../components/ui";

type ReturnItem = { id: number; order_item_id: number; name_snapshot: string; quantity: number; inspection_result: string; restock: boolean; restocked: boolean };
type ReturnRow = { id: number; order: number; order_number: string; kind: string; status: string; reason: string; inspection_note: string; decision_reason: string; items: ReturnItem[]; exchange: unknown; refunds: { id: number; amount: string; method: string; reference?: string; created_at: string }[]; refunds_total: string; created_at: string; updated_at: string };
type OrderDetail = { id: number; number: string; items: { id: number; name_snapshot: string; quantity: number }[] };

const KINDS = ["refusal", "delivery_failed", "wrong_address", "post_delivery", "damaged", "mismatch", "partial"];
const STATUSES = ["requested", "received", "inspected", "approved", "rejected", "completed"];

export default function ReturnsPage() {
  const { storeId, can } = useStore();
  const { t, fmtMoney, fmtDate } = useI18n();
  const toast = useToast();
  const [status, setStatus] = useState("all");
  const [rows, setRows] = useState<ReturnRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReturnRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<ReturnRow[]>(`/api/v1/stores/${storeId}/returns${status !== "all" ? `?status=${status}` : ""}`).then(setRows).catch((e) => setError(errorMessage(e)));
  }, [storeId, status]);
  useEffect(load, [load]);

  const refreshSelected = async (id: number) => {
    try { const d = await api<ReturnRow>(`/api/v1/stores/${storeId}/returns/${id}`); setSelected(d); } catch { /* list reload shows the error */ }
    load();
  };
  async function act(name: string, path: string, body: unknown) {
    if (!selected) return;
    setBusy(name);
    try {
      await api(`/api/v1/stores/${storeId}/returns/${selected.id}/${path}`, { method: "POST", json: body });
      toast.push("success", t("common.updated"));
      await refreshSelected(selected.id);
    } catch (e) { toast.push("error", errorMessage(e)); } finally { setBusy(null); }
  }

  // Create
  const [createOpen, setCreateOpen] = useState(false);
  const [orderId, setOrderId] = useState("");
  const [kind, setKind] = useState("post_delivery");
  const [reason, setReason] = useState("");
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [orderErr, setOrderErr] = useState("");
  const [pick, setPick] = useState<Record<string, string>>({});
  const [createErr, setCreateErr] = useState("");

  async function lookupOrder() {
    setOrderErr(""); setOrder(null);
    try {
      const o = await api<OrderDetail>(`/api/v1/stores/${storeId}/orders/${Number(orderId)}`);
      setOrder(o);
      const p: Record<string, string> = {};
      for (const it of o.items) p[String(it.id)] = "0";
      setPick(p);
    } catch (e) { setOrderErr(errorMessage(e)); }
  }
  async function submitCreate() {
    const items = Object.entries(pick).filter(([, q]) => Number(q) > 0).map(([id, q]) => ({ order_item_id: Number(id), quantity: Number(q) }));
    if (!order || items.length === 0) { setCreateErr(t("returns.pickItems")); return; }
    setBusy("create"); setCreateErr("");
    try {
      await api(`/api/v1/stores/${storeId}/returns`, { method: "POST", json: { order_id: order.id, kind, items, reason } });
      toast.push("success", t("common.created"));
      setCreateOpen(false); load();
    } catch (e) { setCreateErr(errorMessage(e)); } finally { setBusy(null); }
  }

  // Inspect
  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspectItems, setInspectItems] = useState<Record<number, { inspection_result: string; restock: boolean }>>({});
  const [inspectNote, setInspectNote] = useState("");
  function openInspect() {
    if (!selected) return;
    const m: Record<number, { inspection_result: string; restock: boolean }> = {};
    for (const it of selected.items) m[it.id] = { inspection_result: it.inspection_result || "saleable", restock: true };
    setInspectItems(m); setInspectNote(""); setInspectOpen(true);
  }
  async function submitInspect() {
    if (!selected) return;
    setBusy("inspect");
    try {
      await api(`/api/v1/stores/${storeId}/returns/${selected.id}/inspect`, { method: "POST", json: { note: inspectNote, items: Object.entries(inspectItems).map(([id, v]) => ({ id: Number(id), ...v })) } });
      toast.push("success", t("common.saved"));
      setInspectOpen(false); await refreshSelected(selected.id);
    } catch (e) { toast.push("error", errorMessage(e)); } finally { setBusy(null); }
  }

  // Refund
  const [refundOpen, setRefundOpen] = useState(false);
  const [refund, setRefund] = useState({ amount: "", method: "offline", reference: "" });
  async function submitRefund() {
    if (!selected) return;
    setBusy("refund");
    try {
      await api(`/api/v1/stores/${storeId}/returns/${selected.id}/refunds`, { method: "POST", json: { amount: refund.amount, method: refund.method, reference: refund.reference } });
      toast.push("success", t("common.saved"));
      setRefundOpen(false); await refreshSelected(selected.id);
    } catch (e) { toast.push("error", errorMessage(e)); } finally { setBusy(null); }
  }

  return (
    <div>
      <PageHeader title={t("returns.title")} subtitle={t("returns.subtitle")} actions={
        <>
          <select className="tj-select !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("common.status")}>
            <option value="all">{t("common.status")}: {t("common.all")}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {can("returns.write") ? <Button variant="primary" icon={Plus} onClick={() => { setOrderId(""); setKind("post_delivery"); setReason(""); setOrder(null); setOrderErr(""); setCreateErr(""); setCreateOpen(true); }}>{t("returns.new")}</Button> : null}
        </>
      } />

      <Card padded={false}>
        {error ? <ErrorState message={error} onRetry={load} /> : !rows ? <SkeletonRows rows={5} cols={5} /> : rows.length === 0 ? (
          <EmptyState icon={RotateCcw} title={t("returns.noReturns")} body={t("common.emptyBody")} />
        ) : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("returns.request")}</th><th>{t("shipping.order")}</th><th>{t("returns.reason")}</th><th>{t("returns.refundTotal")}</th><th>{t("common.date")}</th><th>{t("common.status")}</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="cursor-pointer" onClick={() => { setSelected(r); setBusy(null); }}>
                    <td className="font-bold">#{r.id} <span className="text-xs font-normal" style={{ color: "var(--tj-text-muted)" }}>{r.kind.replaceAll("_", " ")}</span></td>
                    <td className="font-semibold" dir="ltr">#{r.order_number}</td>
                    <td className="max-w-[240px] truncate" title={r.reason}>{r.reason || "—"}</td>
                    <td className="tabular-nums font-bold">{fmtMoney(r.refunds_total)}</td>
                    <td>{fmtDate(r.created_at)}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td><Button size="sm" variant="ghost">{t("common.details")}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} title={selected ? `${t("returns.request")} #${selected.id}` : ""}
        footer={selected ? (
          <>
            {selected.status === "requested" && can("returns.write") ? <Button loading={busy === "receive"} icon={PackageOpen} onClick={() => act("receive", "receive", {})}>{t("returns.inspect")} · Receive</Button> : null}
            {selected.status === "received" && can("returns.inspect") ? <Button variant="primary" icon={ClipboardCheck} onClick={openInspect}>{t("returns.inspect")}</Button> : null}
            {selected.status === "inspected" && can("returns.approve") ? <><Button variant="primary" icon={Check} loading={busy === "approve"} onClick={() => act("approve", "approve", { reason: "" })}>{t("returns.approve")}</Button><Button variant="danger" icon={X} loading={busy === "reject"} onClick={() => act("reject", "reject", { reason: "" })}>{t("returns.reject")}</Button></> : null}
            {selected.status === "approved" && can("returns.write") ? <Button variant="primary" icon={Check} loading={busy === "complete"} onClick={() => act("complete", "complete", {})}>{t("returns.complete")}</Button> : null}
            {["approved", "completed"].includes(selected.status) && can("finance.manage") ? <Button icon={Wallet} onClick={() => { setRefund({ amount: selected.refunds_total, method: "offline", reference: "" }); setRefundOpen(true); }}>{t("returns.refund")}</Button> : null}
          </>
        ) : undefined}>
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selected.status} />
              <Badge tone="info">{selected.kind.replaceAll("_", " ")}</Badge>
              <span className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(selected.created_at, true)}</span>
            </div>
            <section className="tj-panel p-4 text-sm space-y-2">
              <div className="flex justify-between"><span style={{ color: "var(--tj-text-secondary)" }}>{t("shipping.order")}</span><span className="font-bold" dir="ltr">#{selected.order_number}</span></div>
              <div><div style={{ color: "var(--tj-text-secondary)" }}>{t("returns.reason")}</div><div>{selected.reason || "—"}</div></div>
              {selected.inspection_note ? <div><div style={{ color: "var(--tj-text-secondary)" }}>{t("returns.inspectNote")}</div><div>{selected.inspection_note}</div></div> : null}
              {selected.decision_reason ? <div><div style={{ color: "var(--tj-text-secondary)" }}>{t("common.notes")}</div><div>{selected.decision_reason}</div></div> : null}
            </section>
            <section>
              <h3 className="mb-2 text-sm font-bold">{t("returns.items")}</h3>
              <ul className="space-y-2">
                {selected.items.map((it) => (
                  <li key={it.id} className="tj-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                    <div><span className="font-semibold">{it.name_snapshot}</span> <span style={{ color: "var(--tj-text-muted)" }}>× {it.quantity}</span></div>
                    <div className="flex items-center gap-1.5">
                      {it.inspection_result ? <StatusBadge status={it.inspection_result === "damaged" ? "failed" : it.inspection_result === "missing" ? "cancelled" : "active"} label={it.inspection_result} /> : null}
                      {it.restock ? <Badge tone="info">{t("returns.restock")}</Badge> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
            {selected.refunds?.length ? (
              <section>
                <h3 className="mb-2 text-sm font-bold">{t("returns.refund")}</h3>
                <ul className="space-y-2">
                  {selected.refunds.map((r) => <li key={r.id} className="tj-panel flex justify-between px-3 py-2 text-sm"><span>{fmtDate(r.created_at)} · {r.method}</span><strong className="tabular-nums">{fmtMoney(r.amount)}</strong></li>)}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </Drawer>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("returns.new")} size="md" footer={<><Button onClick={() => setCreateOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy === "create"} onClick={submitCreate}>{t("common.create")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("returns.orderId")} htmlFor="ret-order" required>
            <div className="flex gap-2">
              <input id="ret-order" className="tj-input" dir="ltr" type="number" min="1" value={orderId} onChange={(e) => setOrderId(e.target.value)} />
              <Button onClick={lookupOrder} disabled={!orderId}>{t("common.search")}</Button>
            </div>
            {orderErr ? <p className="mt-1 text-xs font-medium" style={{ color: "var(--tj-danger)" }}>{orderErr}</p> : null}
          </Field>
          <Field label={t("returns.reason")} htmlFor="ret-kind"><select id="ret-kind" className="tj-select" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k} value={k}>{k.replaceAll("_", " ")}</option>)}</select></Field>
          {order ? (
            <Field label={t("returns.pickItems")}>
              <div className="space-y-2">
                {order.items.map((it) => (
                  <div key={it.id} className="tj-panel flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="truncate font-semibold">{it.name_snapshot} <span style={{ color: "var(--tj-text-muted)" }}>({it.quantity})</span></span>
                    <input type="number" min={0} max={it.quantity} className="tj-input !w-24" aria-label={it.name_snapshot} value={pick[String(it.id)] ?? "0"} onChange={(e) => setPick((p) => ({ ...p, [String(it.id)]: e.target.value }))} />
                  </div>
                ))}
              </div>
            </Field>
          ) : null}
          <Field label={t("common.notes")} htmlFor="ret-reason"><textarea id="ret-reason" className="tj-textarea" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {createErr ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{createErr}</p> : null}
        </div>
      </Modal>

      <Modal open={inspectOpen} onClose={() => setInspectOpen(false)} title={t("returns.inspect")} size="md" footer={<><Button onClick={() => setInspectOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy === "inspect"} onClick={submitInspect}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          {selected?.items.map((it) => {
            const cur = inspectItems[it.id] ?? { inspection_result: "saleable", restock: true };
            return (
              <div key={it.id} className="tj-panel grid gap-3 p-3 sm:grid-cols-[1fr_auto_auto] sm:items-center">
                <span className="text-sm font-semibold">{it.name_snapshot} × {it.quantity}</span>
                <select className="tj-select" aria-label={t("returns.inspectNote")} value={cur.inspection_result} onChange={(e) => setInspectItems((m) => ({ ...m, [it.id]: { ...cur, inspection_result: e.target.value } }))}>
                  {["saleable", "damaged", "missing", "maintenance"].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <span className="flex items-center gap-2 text-sm"><Toggle checked={cur.restock} onChange={(v) => setInspectItems((m) => ({ ...m, [it.id]: { ...cur, restock: v } }))} label={t("returns.restock")} />{t("returns.restock")}</span>
              </div>
            );
          })}
          <Field label={t("returns.inspectNote")} htmlFor="ins-note"><textarea id="ins-note" className="tj-textarea" value={inspectNote} onChange={(e) => setInspectNote(e.target.value)} /></Field>
        </div>
      </Modal>

      <Modal open={refundOpen} onClose={() => setRefundOpen(false)} title={t("returns.refund")} size="sm" footer={<><Button onClick={() => setRefundOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy === "refund"} onClick={submitRefund} disabled={!refund.amount}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("returns.refundAmount")} htmlFor="ref-amt" required><input id="ref-amt" type="number" min="0.01" step="0.01" className="tj-input" dir="ltr" value={refund.amount} onChange={(e) => setRefund((r) => ({ ...r, amount: e.target.value }))} /></Field>
          <Field label={t("returns.method")} htmlFor="ref-method"><select id="ref-method" className="tj-select" value={refund.method} onChange={(e) => setRefund((r) => ({ ...r, method: e.target.value }))}><option value="offline">Offline</option><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="store_credit">Store credit</option></select></Field>
          <Field label="Reference" htmlFor="ref-ref"><input id="ref-ref" className="tj-input" dir="ltr" value={refund.reference} onChange={(e) => setRefund((r) => ({ ...r, reference: e.target.value }))} /></Field>
        </div>
      </Modal>
    </div>
  );
}
