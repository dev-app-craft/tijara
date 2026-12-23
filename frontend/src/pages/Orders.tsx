import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Ban, CheckCircle2, CreditCard, Edit3, Eye, Search, ShoppingCart, Truck } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useDebounced, usePaged } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { loadWilayas, wilayaName, type Wilaya } from "../lib/geo";
import { Badge, Button, Card, Drawer, EmptyState, ErrorState, Field, LoadMoreButton, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, useToast } from "../components/ui";
import type { OrderRow } from "./Dashboard";

type OrderItem = { id: number; name_snapshot: string; sku_snapshot?: string; quantity: number; unit_price: string; total: string; variant?: number | null };
type History = { id: number; from_status: string; to_status: string; actor_email?: string | null; reason?: string; created_at: string };
type Shipment = { id: number; provider: string; tracking_number?: string | null; status: string; created_at: string; last_event_at?: string | null };
type OrderDetail = OrderRow & {
  items: OrderItem[];
  status_history: History[];
  shipments: Shipment[];
  edit_logs: { id: number; actor_email?: string; reason: string; created_at: string }[];
  download_tokens?: { id: number; active: boolean; expires_at: string }[];
};
type Provider = { provider: string; name: string; verification_status: string; is_configured: boolean; is_default: boolean };

export const ORDER_STATUSES = ["new", "under_review", "confirmed", "preparing", "shipment_created", "out_for_delivery", "delivered", "cancelled", "delivery_failed", "customer_refused", "returned", "return_processing"];
const PAYMENT_STATUSES = ["cod_pending", "pending_verification", "approved", "rejected", "paid"];

export default function OrdersPage() {
  const { storeId, can } = useStore();
  const { t, fmtMoney, fmtDate, locale } = useI18n();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState(params.get("status") ?? "all");
  const [payment, setPayment] = useState("all");
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q);
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);

  const list = usePaged<OrderRow>(`/api/v1/stores/${storeId}/orders`, { status, payment_status: payment, q: debouncedQ || undefined }, [storeId, status, payment]);

  const [selectedId, setSelectedId] = useState<number | null>(params.get("order") ? Number(params.get("order")) : null);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [shipOpen, setShipOpen] = useState(false);
  const [provider, setProvider] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, string | Record<string, number>>>({});
  const [editError, setEditError] = useState("");

  useEffect(() => { loadWilayas().then(setWilayas).catch(() => undefined); }, []);
  useEffect(() => { if (can("shipping.read")) api<Provider[]>(`/api/v1/stores/${storeId}/shipping/providers`).then(setProviders).catch(() => undefined); }, [storeId, can]);

  const loadDetail = useCallback(async (id: number) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const d = await api<OrderDetail>(`/api/v1/stores/${storeId}/orders/${id}`);
      setDetail(d);
    } catch (e) {
      setDetailError(errorMessage(e));
    } finally {
      setDetailLoading(false);
    }
  }, [storeId]);

  const openOrder = useCallback((id: number | null) => {
    setSelectedId(id);
    if (id) {
      setParams((p) => { const n = new URLSearchParams(p); n.set("order", String(id)); return n; }, { replace: true });
      void loadDetail(id);
    } else {
      setParams((p) => { const n = new URLSearchParams(p); n.delete("order"); return n; }, { replace: true });
      setDetail(null);
    }
  }, [loadDetail, setParams]);

  useEffect(() => {
    const fromUrl = params.get("order");
    if (fromUrl && Number(fromUrl) !== selectedId) {
      setSelectedId(Number(fromUrl));
      void loadDetail(Number(fromUrl));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(action: string, path: string, body: unknown, successKey = "common.updated") {
    if (!detail) return;
    setBusy(action);
    try {
      await api(path, { method: "POST", json: body });
      toast.push("success", t(successKey));
      await loadDetail(detail.id);
      list.reload();
    } catch (e) {
      toast.push("error", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  function openEdit() {
    if (!detail) return;
    const quantities: Record<string, number> = {};
    for (const it of detail.items) quantities[String(it.id)] = it.quantity;
    setEditForm({ customer_name: detail.customer_name, phone: detail.phone, email: detail.email ?? "", wilaya_code: detail.wilaya_code, commune_code: detail.commune_code, address: detail.address, customer_note: detail.customer_note ?? "", delivery_method: detail.delivery_method, reason: "", quantities });
    setEditError("");
    setEditOpen(true);
  }

  async function submitEdit() {
    if (!detail) return;
    const { reason: editReason, ...rest } = editForm;
    setBusy("edit");
    setEditError("");
    try {
      await api(`/api/v1/stores/${storeId}/orders/${detail.id}/edit`, { method: "POST", json: { ...rest, reason: editReason } });
      toast.push("success", t("common.saved"));
      setEditOpen(false);
      await loadDetail(detail.id);
      list.reload();
    } catch (e) {
      setEditError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const totalItems = useMemo(() => detail?.items.reduce((s, i) => s + i.quantity, 0) ?? 0, [detail]);
  const defaultProvider = providers.find((p) => p.is_default && p.is_configured)?.provider ?? providers.find((p) => p.is_configured)?.provider ?? "";

  return (
    <div>
      <PageHeader title={t("orders.title")} subtitle={t("orders.subtitle")} />

      <Card className="mb-4" padded={false}>
        <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:p-4">
          <div className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3" style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
            <input className="tj-input ps-10" placeholder={t("orders.search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("common.search")} />
          </div>
          <select className="tj-select sm:w-48" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("orders.status")}>
            <option value="all">{t("orders.status")}: {t("common.all")}</option>
            {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
          </select>
          <select className="tj-select sm:w-48" value={payment} onChange={(e) => setPayment(e.target.value)} aria-label={t("orders.payment")}>
            <option value="all">{t("orders.payment")}: {t("common.all")}</option>
            {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
          </select>
        </div>
      </Card>

      <Card padded={false}>
        {list.loading ? <SkeletonRows rows={6} cols={5} /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.items.length === 0 ? (
          <EmptyState icon={ShoppingCart} title={t("orders.noOrders")} body={t("common.emptyBody")} />
        ) : (
          <>
            <TableWrap>
              <table className="tj-table">
                <thead><tr><th>{t("orders.title")}</th><th>{t("orders.customer")}</th><th>{t("orders.wilaya")}</th><th>{t("orders.items")}</th><th>{t("orders.total")}</th><th>{t("orders.payment")}</th><th>{t("orders.status")}</th><th /></tr></thead>
                <tbody>
                  {list.items.map((o) => (
                    <tr key={o.id} className="cursor-pointer" onClick={() => openOrder(o.id)}>
                      <td><div className="font-bold" dir="ltr" style={{ color: "var(--tj-accent)" }}>#{o.number}</div><div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(o.created_at)}</div></td>
                      <td><div className="font-semibold">{o.customer_name}</div><div className="text-xs" dir="ltr" style={{ color: "var(--tj-text-muted)" }}>{o.phone}</div></td>
                      <td className="whitespace-nowrap">{wilayaName(o.wilaya_code, locale, wilayas)}</td>
                      <td><Badge>{t("orders.itemsCount", { n: o.items_count ?? "—" })}</Badge></td>
                      <td className="whitespace-nowrap font-bold tabular-nums">{fmtMoney(o.total)}</td>
                      <td><StatusBadge status={o.payment_status} label={o.payment_status === "cod_pending" ? t("orders.paymentCod") : undefined} /></td>
                      <td><StatusBadge status={o.status} /></td>
                      <td><Button size="sm" variant="ghost" icon={Eye} onClick={(e) => { e.stopPropagation(); openOrder(o.id); }}>{t("common.details")}</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <LoadMoreButton hasNext={Boolean(list.next)} loading={list.loadingMore} onClick={list.loadMore} label={t("common.loadMore")} />
          </>
        )}
      </Card>

      <Drawer open={selectedId !== null} onClose={() => openOrder(null)} title={detail ? `#${detail.number}` : t("orders.title")} width="max-w-2xl"
        footer={detail ? (
          <>
            {can("orders.write") && detail.payment_status === "pending_verification" ? <Button icon={CreditCard} loading={busy === "approve"} onClick={() => act("approve", `/api/v1/stores/${storeId}/orders/${detail.id}/approve-payment`, {})}>{t("orders.approvePayment")}</Button> : null}
            {can("orders.confirm") && (detail.status === "new" || detail.status === "under_review") ? <Button variant="primary" icon={CheckCircle2} loading={busy === "confirm"} onClick={() => act("confirm", `/api/v1/stores/${storeId}/orders/${detail.id}/confirm`, {})}>{t("orders.confirmOrder")}</Button> : null}
            {can("orders.edit") && detail.status === "new" ? <Button icon={Edit3} onClick={openEdit}>{t("orders.editing")}</Button> : null}
            {can("orders.ship") && ["confirmed", "preparing"].includes(detail.status) ? <Button icon={Truck} onClick={() => { setProvider(defaultProvider); setShipOpen(true); }}>{t("orders.createShipment")}</Button> : null}
            {can("orders.write") && !["cancelled", "delivered", "returned"].includes(detail.status) ? <Button variant="danger" icon={Ban} onClick={() => { setReason(""); setCancelOpen(true); }}>{t("orders.cancelOrder")}</Button> : null}
          </>
        ) : undefined}>
        {detailLoading ? <SkeletonRows rows={8} cols={3} /> : detailError ? <ErrorState message={detailError} onRetry={() => selectedId && loadDetail(selectedId)} /> : detail ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={detail.status} />
              <StatusBadge status={detail.payment_status} />
              <Badge tone="info">{detail.delivery_method === "stopdesk" ? "Stopdesk" : "Home"}</Badge>
              {detail.coupon_code ? <Badge>{detail.coupon_code}</Badge> : null}
              <span className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(detail.created_at, true)}</span>
            </div>

            <section className="tj-panel p-4">
              <h3 className="mb-2 text-sm font-bold">{t("orders.customer")}</h3>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.name")}</dt><dd className="font-semibold">{detail.customer_name}</dd></div>
                <div><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.phone")}</dt><dd className="font-semibold" dir="ltr">{detail.phone}</dd></div>
                <div><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("orders.wilaya")}</dt><dd className="font-semibold">{wilayaName(detail.wilaya_code, locale, wilayas)}</dd></div>
                <div><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.commune")}</dt><dd className="font-semibold">{detail.commune_code || "—"}</dd></div>
                <div className="sm:col-span-2"><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.address")}</dt><dd className="font-semibold">{detail.address || "—"}</dd></div>
                {detail.customer_note ? <div className="sm:col-span-2"><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.notes")}</dt><dd>{detail.customer_note}</dd></div> : null}
              </dl>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold">{t("orders.items")} <span className="font-normal" style={{ color: "var(--tj-text-muted)" }}>({totalItems})</span></h3>
              <div className="tj-panel overflow-hidden">
                <TableWrap>
                  <table className="tj-table">
                    <thead><tr><th>{t("products.name")}</th><th>{t("inventory.sku")}</th><th>×</th><th>{t("products.price")}</th><th>{t("common.total")}</th></tr></thead>
                    <tbody>
                      {detail.items.map((it) => (
                        <tr key={it.id}><td className="font-semibold">{it.name_snapshot}</td><td dir="ltr" className="text-xs">{it.sku_snapshot ?? "—"}</td><td>{it.quantity}</td><td className="tabular-nums">{fmtMoney(it.unit_price)}</td><td className="font-bold tabular-nums">{fmtMoney(it.total)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
                <div className="space-y-1 border-t px-4 py-3 text-sm" style={{ borderColor: "var(--tj-border)" }}>
                  <div className="flex justify-between"><span style={{ color: "var(--tj-text-secondary)" }}>Subtotal</span><span className="tabular-nums">{fmtMoney(detail.subtotal)}</span></div>
                  {Number(detail.discount_total) > 0 ? <div className="flex justify-between"><span style={{ color: "var(--tj-text-secondary)" }}>{t("orders.discount")}</span><span className="tabular-nums" style={{ color: "var(--tj-success)" }}>−{fmtMoney(detail.discount_total)}</span></div> : null}
                  <div className="flex justify-between"><span style={{ color: "var(--tj-text-secondary)" }}>{t("orders.deliveryFee")}</span><span className="tabular-nums">{fmtMoney(detail.shipping_total)}</span></div>
                  <div className="flex justify-between border-t pt-1.5 text-base font-extrabold" style={{ borderColor: "var(--tj-border)" }}><span>{t("orders.total")}</span><span className="tabular-nums">{fmtMoney(detail.total)}</span></div>
                </div>
              </div>
            </section>

            {detail.shipments?.length ? (
              <section>
                <h3 className="mb-2 text-sm font-bold">{t("orders.shipping")}</h3>
                <ul className="space-y-2">
                  {detail.shipments.map((s) => (
                    <li key={s.id} className="tj-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <div><span className="font-bold">{s.provider}</span> · <span dir="ltr">{s.tracking_number || "—"}</span><div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(s.created_at, true)}</div></div>
                      <StatusBadge status={s.status} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {detail.status_history?.length ? (
              <section>
                <h3 className="mb-2 text-sm font-bold">{t("orders.history")}</h3>
                <ol className="relative space-y-3 border-s ps-4" style={{ borderColor: "var(--tj-border-strong)" }}>
                  {detail.status_history.map((h) => (
                    <li key={h.id} className="relative text-sm">
                      <span className="absolute -start-[1.35rem] top-1.5 h-2.5 w-2.5 rounded-full" style={{ background: "var(--tj-accent)" }} />
                      <div className="flex flex-wrap items-center gap-2"><StatusBadge status={h.to_status} /><span className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(h.created_at, true)}</span></div>
                      {h.reason ? <p className="mt-0.5" style={{ color: "var(--tj-text-secondary)" }}>{h.reason}</p> : null}
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}
          </div>
        ) : null}
      </Drawer>

      <ConfirmCancelModal open={cancelOpen} onClose={() => setCancelOpen(false)} reason={reason} setReason={setReason} loading={busy === "cancel"} onConfirm={async () => { await act("cancel", `/api/v1/stores/${storeId}/orders/${detail!.id}/cancel`, { reason }); setCancelOpen(false); }} />

      <Modal open={shipOpen} onClose={() => setShipOpen(false)} title={t("orders.shipAction")} size="sm" footer={<><Button onClick={() => setShipOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy === "ship"} onClick={async () => { await act("ship", `/api/v1/stores/${storeId}/orders/${detail!.id}/shipment`, { provider: provider || undefined }, "common.created"); setShipOpen(false); }}>{t("common.confirm")}</Button></>}>
        <Field label={t("orders.provider")} htmlFor="ship-provider">
          <select id="ship-provider" className="tj-select" value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="">{t("common.choose")}</option>
            {providers.map((p) => <option key={p.provider} value={p.provider} disabled={!p.is_configured}>{p.name}{p.is_configured ? "" : ` (${t("integrations.disconnected")})`}</option>)}
          </select>
        </Field>
        {providers.length > 0 && !defaultProvider ? <p className="mt-2 text-xs" style={{ color: "var(--tj-warning)" }}>{t("shipping.blocked")}</p> : null}
      </Modal>

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title={t("orders.editing")} size="lg" footer={<><Button onClick={() => setEditOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy === "edit"} onClick={submitEdit}>{t("common.save")}</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("common.name")} htmlFor="ed-name" required><input id="ed-name" className="tj-input" value={String(editForm.customer_name ?? "")} onChange={(e) => setEditForm((f) => ({ ...f, customer_name: e.target.value }))} /></Field>
          <Field label={t("common.phone")} htmlFor="ed-phone" required><input id="ed-phone" className="tj-input" dir="ltr" value={String(editForm.phone ?? "")} onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))} /></Field>
          <Field label={t("common.wilaya")} htmlFor="ed-wilaya" required>
            <select id="ed-wilaya" className="tj-select" value={String(editForm.wilaya_code ?? "")} onChange={(e) => setEditForm((f) => ({ ...f, wilaya_code: e.target.value, commune_code: "" }))}>
              <option value="">{t("common.choose")}</option>
              {wilayas.map((w) => <option key={w.code} value={w.code}>{w.code} — {locale === "ar" ? w.name_ar : locale === "fr" ? w.name_fr : w.name_en}</option>)}
            </select>
          </Field>
          <Field label={t("common.commune")} htmlFor="ed-commune" required><input id="ed-commune" className="tj-input" dir="ltr" value={String(editForm.commune_code ?? "")} onChange={(e) => setEditForm((f) => ({ ...f, commune_code: e.target.value }))} /></Field>
          <div className="sm:col-span-2"><Field label={t("common.address")} htmlFor="ed-addr" required><input id="ed-addr" className="tj-input" value={String(editForm.address ?? "")} onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))} /></Field></div>
          <Field label={t("common.notes")} htmlFor="ed-note"><input id="ed-note" className="tj-input" value={String(editForm.customer_note ?? "")} onChange={(e) => setEditForm((f) => ({ ...f, customer_note: e.target.value }))} /></Field>
          <Field label={t("orders.reason")} htmlFor="ed-reason" required><input id="ed-reason" className="tj-input" value={String(editForm.reason ?? "")} onChange={(e) => setEditForm((f) => ({ ...f, reason: e.target.value }))} /></Field>
          <div className="sm:col-span-2">
            <Field label={t("orders.items")}>
              <div className="space-y-2">
                {detail?.items.map((it) => (
                  <div key={it.id} className="tj-panel flex items-center justify-between gap-3 px-3 py-2">
                    <span className="truncate text-sm font-semibold">{it.name_snapshot}</span>
                    <input type="number" min={1} className="tj-input !w-24" aria-label={it.name_snapshot} value={(editForm.quantities as Record<string, number> | undefined)?.[String(it.id)] ?? it.quantity} onChange={(e) => setEditForm((f) => ({ ...f, quantities: { ...(f.quantities as Record<string, number>), [String(it.id)]: Math.max(0, Number(e.target.value)) } }))} />
                  </div>
                ))}
              </div>
            </Field>
          </div>
          {editError ? <p role="alert" className="text-sm font-medium sm:col-span-2" style={{ color: "var(--tj-danger)" }}>{editError}</p> : null}
        </div>
      </Modal>
    </div>
  );
}

function ConfirmCancelModal({ open, onClose, reason, setReason, loading, onConfirm }: { open: boolean; onClose: () => void; reason: string; setReason: (v: string) => void; loading: boolean; onConfirm: () => void }) {
  const { t } = useI18n();
  return (
    <Modal open={open} onClose={onClose} title={t("orders.cancelOrder")} size="sm" footer={<><Button onClick={onClose}>{t("common.back")}</Button><Button variant="danger" loading={loading} onClick={onConfirm} disabled={!reason.trim()}>{t("common.confirm")}</Button></>}>
      <Field label={t("orders.reason")} htmlFor="cancel-reason" required><textarea id="cancel-reason" className="tj-textarea" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}
