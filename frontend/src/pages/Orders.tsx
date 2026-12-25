import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Ban, CheckCircle2, Clock3, CreditCard, Download, Edit3, Eye, FilterX, Plus, Printer, RefreshCw, Search, ShoppingCart, Truck, Warehouse, X,
} from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAsync, useDebounced, usePaged } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { loadCommunes, loadWilayas, wilayaName, type Commune, type Wilaya } from "../lib/geo";
import { Badge, Button, Card, Drawer, EmptyState, ErrorState, Field, LoadMoreButton, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, useToast } from "../components/ui";
import ManualOrderModal from "../components/ManualOrderModal";
import { STATUS_LABELS, type OrderRow } from "./Dashboard";

type OrderItem = { id: number; name_snapshot: string; sku_snapshot?: string; quantity: number; unit_price: string; total: string; variant?: number | null };
type History = { id: number; from_status: string; to_status: string; actor_email?: string | null; reason?: string; created_at: string };
type Shipment = { id: number; provider: string; tracking_number?: string | null; status: string; created_at: string; last_event_at?: string | null };
type OrderListRow = OrderRow & { items?: { id: number; quantity: number }[]; shipments?: Shipment[] };
type OrderDetail = Omit<OrderListRow, "items"> & {
  items: OrderItem[];
  status_history: History[];
  shipments: Shipment[];
  edit_logs: { id: number; actor_email?: string; reason: string; created_at: string }[];
  download_tokens?: { id: number; active: boolean; expires_at: string }[];
};
type Provider = { provider: string; name: string; verification_status: string; is_configured: boolean; is_default: boolean };
type Overview = { status_counts: Record<string, number>; total: number; pending_shipments: number };

export const ORDER_STATUSES = ["new", "under_review", "confirmed", "preparing", "shipment_created", "out_for_delivery", "delivered", "cancelled", "delivery_failed", "customer_refused", "returned", "return_processing"];
const PAYMENT_STATUSES = ["cod_pending", "pending_verification", "approved", "rejected", "paid"];
const PAYMENT_LABELS: Record<string, string> = { cod_pending: "الدفع عند الاستلام", pending_verification: "بانتظار التحقق", approved: "موافَق عليه", rejected: "مرفوض", paid: "مدفوع" };
const ALL_STATUS_LABELS: Record<string, string> = { ...STATUS_LABELS, return_processing: "قيد الإرجاع", deferred: "مؤجّل" };
const RETURN_TAB = "returned,return_processing";
const DEFERRED_TAB = "delivery_failed,customer_refused";
const SHIPPED_TAB = "shipment_created,out_for_delivery";

const STATUS_TABS: { key: string; label: string }[] = [
  { key: "all", label: "الكل" },
  { key: "new", label: "جديد" },
  { key: "under_review", label: "بانتظار التأكيد" },
  { key: "confirmed", label: "مؤكد" },
  { key: "preparing", label: "قيد التحضير" },
  { key: SHIPPED_TAB, label: "مشحون" },
  { key: "delivered", label: "مسلّم" },
  { key: DEFERRED_TAB, label: "مؤجّل" },
  { key: "cancelled", label: "ملغى" },
  { key: RETURN_TAB, label: "مرتجع" },
];

function statusLabel(s: string) {
  return ALL_STATUS_LABELS[s] ?? s;
}
function latestShipment(o: OrderListRow): Shipment | undefined {
  const s = o.shipments ?? [];
  return s.length ? s[s.length - 1] : undefined;
}
function todayIso(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function csvCell(v: unknown) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function printWaybill(storeName: string, order: OrderDetail, wilayaText: string, communeText: string) {
  const rows = order.items.map((it) => `<tr><td>${it.name_snapshot}</td><td>${it.quantity}</td><td>${Number(it.unit_price).toLocaleString("fr-DZ")} دج</td><td>${Number(it.total).toLocaleString("fr-DZ")} دج</td></tr>`).join("");
  const shipment = order.shipments?.[order.shipments.length - 1];
  const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>بوليصة #${order.number}</title>
<style>body{font-family:system-ui,Tahoma,sans-serif;padding:24px;color:#0F172A}h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;color:#4F46E5;margin:0 0 16px}
.box{border:1px solid #CBD5E1;border-radius:10px;padding:14px;margin-bottom:14px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 20px;font-size:14px}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{border-bottom:1px solid #E2E8F0;padding:8px;text-align:right}th{background:#F8FAFC}
.total{font-size:18px;font-weight:800;color:#4338CA;margin-top:10px;text-align:left}.muted{color:#64748B;font-size:12px}
@media print{body{padding:8px}}</style></head><body>
<h1>${storeName || "Tijara DZ"}</h1><h2>بوليصة توصيل — طلب #${order.number}</h2>
<div class="box"><div class="grid">
<div><b>العميل:</b> ${order.customer_name}</div><div><b>الهاتف:</b> ${order.phone}</div>
<div><b>الولاية:</b> ${wilayaText}</div><div><b>البلدية:</b> ${communeText || "—"}</div>
<div style="grid-column:1/-1"><b>العنوان:</b> ${order.address || "—"}</div>
<div><b>نوع التوصيل:</b> ${order.delivery_method === "stopdesk" ? "مكتب التوصيل" : "المنزل"}</div>
<div><b>شركة الشحن:</b> ${shipment?.provider || "—"} ${shipment?.tracking_number ? `· ${shipment.tracking_number}` : ""}</div>
</div></div>
<table><thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th><th>المجموع</th></tr></thead><tbody>${rows}</tbody></table>
<div class="total">المبلغ المستحق عند الاستلام: ${Number(order.total).toLocaleString("fr-DZ")} دج</div>
<p class="muted">تاريخ الطلب: ${new Date(order.created_at).toLocaleString("ar-DZ")} · التوقيع: ____________________</p>
<script>window.onload=function(){window.print()}</script></body></html>`;
  const win = window.open("", "_blank", "width=720,height=900");
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

export default function OrdersPage() {
  const { storeId, store, can } = useStore();
  const { t, fmtMoney, fmtDate, fmtNumber, locale } = useI18n();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState(params.get("status") ?? "all");
  const [payment, setPayment] = useState("all");
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q);
  const [wilaya, setWilaya] = useState("all");
  const [provider, setProvider] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [communes, setCommunes] = useState<Commune[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [manualOpen, setManualOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const filterParams = useMemo(() => ({
    payment_status: payment,
    q: debouncedQ || undefined,
    wilaya,
    provider,
    from: dateFrom || undefined,
    to: dateTo || undefined,
  }), [payment, debouncedQ, wilaya, provider, dateFrom, dateTo]);

  const list = usePaged<OrderListRow>(
    `/api/v1/stores/${storeId}/orders`,
    { status, ...filterParams },
    [storeId, status, payment, debouncedQ, wilaya, provider, dateFrom, dateTo],
  );
  const overview = useAsync<Overview | null>(
    () => (can("orders.read") ? api<Overview>(`/api/v1/stores/${storeId}/orders/overview?${new URLSearchParams(Object.entries(filterParams).filter(([, v]) => v && v !== "all") as [string, string][]).toString()}`) : Promise.resolve(null)),
    [storeId, payment, debouncedQ, wilaya, provider, dateFrom, dateTo],
  );

  const [selectedId, setSelectedId] = useState<number | null>(params.get("order") ? Number(params.get("order")) : null);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [shipOpen, setShipOpen] = useState(false);
  const [providerChoice, setProviderChoice] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, string | Record<string, number>>>({});
  const [editError, setEditError] = useState("");

  useEffect(() => { loadWilayas().then(setWilayas).catch(() => undefined); loadCommunes().then(setCommunes).catch(() => undefined); }, []);
  useEffect(() => { if (can("shipping.read")) api<Provider[]>(`/api/v1/stores/${storeId}/shipping/providers`).then(setProviders).catch(() => undefined); }, [storeId, can]);
  useEffect(() => { setSelectedIds(new Set()); }, [status, payment, debouncedQ, wilaya, provider, dateFrom, dateTo]);

  const changeStatus = useCallback((next: string) => {
    setStatus(next);
    setParams((p) => { const n = new URLSearchParams(p); if (next === "all") n.delete("status"); else n.set("status", next); return n; }, { replace: true });
  }, [setParams]);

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

  const refreshAll = useCallback(() => { list.reload(); overview.reload(); }, [list, overview]);

  async function act(action: string, path: string, body: unknown, successKey = "common.updated") {
    if (!detail) return;
    setBusy(action);
    try {
      await api(path, { method: "POST", json: body });
      toast.push("success", t(successKey));
      await loadDetail(detail.id);
      refreshAll();
    } catch (e) {
      toast.push("error", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function patchReview(orderId: number) {
    setBusy("review");
    try {
      await api(`/api/v1/stores/${storeId}/orders/${orderId}`, { method: "PATCH", json: { status: "under_review" } });
      toast.push("success", "تم تحويل الطلب إلى «بانتظار التأكيد»");
      if (selectedId === orderId) await loadDetail(orderId);
      refreshAll();
    } catch (e) {
      toast.push("error", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function quickConfirm(orderId: number) {
    setBusy(`confirm-${orderId}`);
    try {
      await api(`/api/v1/stores/${storeId}/orders/${orderId}/confirm`, { method: "POST", json: {} });
      toast.push("success", "تم تأكيد الطلب");
      if (selectedId === orderId) await loadDetail(orderId);
      refreshAll();
    } catch (e) {
      toast.push("error", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function quickPrint(orderId: number) {
    try {
      const d = await api<OrderDetail>(`/api/v1/stores/${storeId}/orders/${orderId}`);
      const ok = printWaybill(store?.name ?? "", d, wilayaName(d.wilaya_code, locale, wilayas), d.commune_code);
      if (!ok) toast.push("error", "تعذّر فتح نافذة الطباعة — اسمح بالنوافذ المنبثقة.");
    } catch (e) {
      toast.push("error", errorMessage(e));
    }
  }

  async function exportCsv(onlyIds?: Set<number>) {
    setExporting(true);
    try {
      const collected: OrderListRow[] = [];
      if (onlyIds) {
        for (const id of onlyIds) {
          try { collected.push(await api<OrderListRow>(`/api/v1/stores/${storeId}/orders/${id}`)); } catch { /* skip */ }
        }
      } else {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries({ status, ...filterParams })) if (v && v !== "all") qs.set(k, String(v));
        qs.set("page_size", "100");
        let next: string | null = `/api/v1/stores/${storeId}/orders?${qs.toString()}`;
        let guard = 0;
        while (next && guard < 10) {
          const page: { results: OrderListRow[]; next?: string | null } = await api(next);
          collected.push(...(page.results ?? []));
          next = page.next ?? null;
          guard += 1;
        }
      }
      const header = ["رقم الطلب", "التاريخ", "العميل", "الهاتف", "الولاية", "البلدية", "المنتجات", "الإجمالي (دج)", "الدفع", "الحالة", "شركة الشحن", "رقم التتبع"];
      const lines = collected.map((o) => [
        o.number, new Date(o.created_at).toISOString().slice(0, 10), o.customer_name, o.phone,
        wilayaName(o.wilaya_code, locale, wilayas), o.commune_code || "",
        (o.items ?? []).reduce((s, i) => s + i.quantity, 0), o.total, PAYMENT_LABELS[o.payment_status] ?? o.payment_status,
        statusLabel(o.status), latestShipment(o)?.provider ?? "", latestShipment(o)?.tracking_number ?? "",
      ].map(csvCell).join(","));
      const blob = new Blob([`\uFEFF${header.join(",")}\n${lines.join("\n")}`], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tijara-orders-${todayIso()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.push("success", `تم تصدير ${collected.length} طلباً إلى CSV`);
    } catch (e) {
      toast.push("error", errorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  async function bulkConfirm() {
    const eligible = list.items.filter((o) => selectedIds.has(o.id) && (o.status === "new" || o.status === "under_review"));
    if (eligible.length === 0) { toast.push("info", "لا توجد طلبات قابلة للتأكيد ضمن التحديد."); return; }
    setBulkBusy(true);
    let ok = 0;
    for (const o of eligible) {
      try { await api(`/api/v1/stores/${storeId}/orders/${o.id}/confirm`, { method: "POST", json: {} }); ok += 1; } catch { /* continue */ }
    }
    setBulkBusy(false);
    setSelectedIds(new Set());
    toast.push(ok === eligible.length ? "success" : "info", `تم تأكيد ${ok} من ${eligible.length} طلب`);
    refreshAll();
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }
  function toggleAll() {
    setSelectedIds((prev) => (prev.size === list.items.length ? new Set() : new Set(list.items.map((o) => o.id))));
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
      refreshAll();
    } catch (e) {
      setEditError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const totalItems = useMemo(() => detail?.items.reduce((s, i) => s + i.quantity, 0) ?? 0, [detail]);
  const defaultProvider = providers.find((p) => p.is_default && p.is_configured)?.provider ?? providers.find((p) => p.is_configured)?.provider ?? "";

  const counts = overview.data?.status_counts ?? {};
  function tabCount(key: string) {
    if (key === "all") return overview.data?.total ?? 0;
    return key.split(",").reduce((s, k) => s + (counts[k] ?? 0), 0);
  }
  const activeFilters = payment !== "all" || wilaya !== "all" || provider !== "all" || dateFrom || dateTo || q;
  function clearFilters() {
    setPayment("all"); setWilaya("all"); setProvider("all"); setDateFrom(""); setDateTo(""); setQ("");
  }
  const canConfirm = can("orders.confirm");
  const canWrite = can("orders.write");
  const canFinance = can("finance.manage");

  return (
    <div>
      <PageHeader
        title={t("orders.title")}
        subtitle={t("orders.subtitle")}
        actions={
          <>
            <Button icon={RefreshCw} onClick={refreshAll} aria-label="تحديث البيانات">تحديث</Button>
            <Button icon={Download} loading={exporting} onClick={() => void exportCsv()}>تصدير CSV</Button>
            {canWrite ? <Button variant="primary" icon={Plus} onClick={() => setManualOpen(true)}>إضافة طلب يدوي</Button> : null}
          </>
        }
      />

      <div className="tj-scroll -mx-1 mb-4 overflow-x-auto px-1 pb-1">
        <div role="tablist" aria-label="حالات الطلبات" className="flex min-w-max gap-1.5">
          {STATUS_TABS.map((tab) => {
            const active = status === tab.key;
            return (
              <button key={tab.key} type="button" role="tab" aria-selected={active} onClick={() => changeStatus(tab.key)}
                className="tj-tap inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 text-sm font-semibold transition-colors"
                style={{ background: active ? "var(--tj-accent)" : "var(--tj-card)", color: active ? "var(--tj-on-accent)" : "var(--tj-text-secondary)", borderColor: active ? "var(--tj-accent)" : "var(--tj-border)" }}>
                {tab.label}
                <span className="rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums" style={{ background: active ? "rgba(255,255,255,.22)" : "var(--tj-surface)", color: active ? "var(--tj-on-accent)" : "var(--tj-text-muted)" }}>
                  {overview.loading ? "…" : fmtNumber(tabCount(tab.key))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <Card className="mb-4" padded={false}>
        <div className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-12">
          <div className="relative lg:col-span-3">
            <Search size={17} className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3" style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
            <input className="tj-input ps-10" placeholder={t("orders.search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("common.search")} />
          </div>
          <select className="tj-select lg:col-span-2" value={payment} onChange={(e) => setPayment(e.target.value)} aria-label={t("orders.payment")}>
            <option value="all">كل وسائل الدفع</option>
            {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{PAYMENT_LABELS[s] ?? s}</option>)}
          </select>
          <select className="tj-select lg:col-span-2" value={wilaya} onChange={(e) => setWilaya(e.target.value)} aria-label={t("orders.wilaya")}>
            <option value="all">كل الولايات</option>
            {wilayas.map((w) => <option key={w.code} value={w.code}>{w.code} — {locale === "ar" ? w.name_ar : locale === "fr" ? w.name_fr : w.name_en}</option>)}
          </select>
          <select className="tj-select lg:col-span-2" value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="شركة الشحن">
            <option value="all">كل شركات الشحن</option>
            {providers.map((p) => <option key={p.provider} value={p.provider}>{p.name}</option>)}
          </select>
          <div className="flex items-center gap-2 lg:col-span-4">
            <input type="date" dir="ltr" className="tj-input min-w-0 flex-1" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} aria-label="من تاريخ" />
            <span style={{ color: "var(--tj-text-muted)" }}>–</span>
            <input type="date" dir="ltr" className="tj-input min-w-0 flex-1" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} aria-label="إلى تاريخ" />
          </div>
        </div>
        {activeFilters ? (
          <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-xs sm:px-4" style={{ borderColor: "var(--tj-border)" }}>
            <span style={{ color: "var(--tj-text-muted)" }}>الفلاتر مفعّلة — النتائج تعكس التحديد الحالي.</span>
            <button type="button" className="inline-flex items-center gap-1.5 font-bold" style={{ color: "var(--tj-accent)" }} onClick={clearFilters}><FilterX size={14} aria-hidden="true" />مسح الفلاتر</button>
          </div>
        ) : null}
      </Card>

      {selectedIds.size > 0 ? (
        <div className="tj-panel mb-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4" role="region" aria-label="إجراءات جماعية">
          <span className="text-sm font-bold">تم تحديد {fmtNumber(selectedIds.size)} طلب</span>
          <div className="flex flex-wrap gap-2">
            {canConfirm ? <Button size="sm" variant="primary" icon={CheckCircle2} loading={bulkBusy} onClick={() => void bulkConfirm()}>تأكيد المحدد</Button> : null}
            <Button size="sm" icon={Download} onClick={() => void exportCsv(selectedIds)}>تصدير المحدد</Button>
            <Button size="sm" variant="ghost" icon={X} onClick={() => setSelectedIds(new Set())}>إلغاء التحديد</Button>
          </div>
        </div>
      ) : null}

      <Card padded={false}>
        <TableWrap>
          <table className="tj-table">
            <thead>
              <tr>
                <th className="w-10">
                  <input type="checkbox" aria-label="تحديد الكل" checked={list.items.length > 0 && selectedIds.size === list.items.length} onChange={toggleAll} />
                </th>
                <th>رقم الطلب</th>
                <th>التاريخ</th>
                <th>العميل / الهاتف</th>
                <th>الولاية / البلدية</th>
                <th>المنتجات</th>
                <th>الإجمالي (دج)</th>
                <th>شركة الشحن</th>
                <th>الحالة</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {list.loading ? (
                <tr><td colSpan={10}><SkeletonRows rows={6} cols={6} /></td></tr>
              ) : list.error ? (
                <tr><td colSpan={10}><ErrorState message={list.error} onRetry={list.reload} /></td></tr>
              ) : list.items.length === 0 ? (
                <tr>
                  <td colSpan={10}>
                    <EmptyState icon={ShoppingCart} title={t("orders.noOrders")} body={activeFilters || status !== "all" ? "جرّب تغيير الفلاتر أو التبويب المحدد." : t("common.emptyBody")} action={canWrite ? <Button variant="primary" icon={Plus} onClick={() => setManualOpen(true)}>إضافة أول طلب</Button> : undefined} />
                  </td>
                </tr>
              ) : list.items.map((o) => {
                const ship = latestShipment(o);
                const itemCount = (o.items ?? []).reduce((s, i) => s + i.quantity, 0);
                const eligible = o.status === "new" || o.status === "under_review";
                return (
                  <tr key={o.id} className="cursor-pointer" onClick={() => openOrder(o.id)}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`تحديد الطلب ${o.number}`} checked={selectedIds.has(o.id)} onChange={() => toggleSelect(o.id)} />
                    </td>
                    <td>
                      <div className="font-bold" dir="ltr" style={{ color: "var(--tj-accent)" }}>#{o.number}</div>
                      <div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{PAYMENT_LABELS[o.payment_status] ?? o.payment_status}</div>
                      {o.funnel || o.funnel_slug ? (
                        <span className="mt-1 inline-flex max-w-full items-center gap-1 truncate rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: "var(--tj-accent-soft, rgba(67,56,202,0.1))", color: "var(--tj-accent)" }} title={o.funnel_title || o.funnel_slug || "فانل"}>
                          فانل · {o.funnel_title || o.funnel_slug}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap text-xs" dir="ltr">{fmtDate(o.created_at)}</td>
                    <td><div className="font-semibold">{o.customer_name}</div><div className="text-xs" dir="ltr" style={{ color: "var(--tj-text-muted)" }}>{o.phone}</div></td>
                    <td className="whitespace-nowrap"><div>{wilayaName(o.wilaya_code, locale, wilayas)}</div><div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{o.commune_code || "—"}</div></td>
                    <td><Badge>{itemCount > 0 ? `${fmtNumber(itemCount)} قطعة` : "—"}</Badge></td>
                    <td className="whitespace-nowrap font-bold tabular-nums">{fmtMoney(o.total)}</td>
                    <td className="whitespace-nowrap text-xs">{ship ? <><span className="font-semibold">{ship.provider}</span><div dir="ltr" style={{ color: "var(--tj-text-muted)" }}>{ship.tracking_number || "—"}</div></> : <span style={{ color: "var(--tj-text-muted)" }}>—</span>}</td>
                    <td><StatusBadge status={o.status} label={statusLabel(o.status)} /></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-1">
                        <button type="button" className="tj-icon-btn h-9 w-9" title={t("common.details")} aria-label={`عرض الطلب ${o.number}`} onClick={() => openOrder(o.id)}><Eye size={16} aria-hidden="true" /></button>
                        {canConfirm && eligible ? <button type="button" className="tj-icon-btn h-9 w-9" title="تأكيد الطلب" aria-label={`تأكيد الطلب ${o.number}`} disabled={busy === `confirm-${o.id}`} onClick={() => void quickConfirm(o.id)}><CheckCircle2 size={16} aria-hidden="true" /></button> : null}
                        <button type="button" className="tj-icon-btn h-9 w-9" title="طباعة بوليصة" aria-label={`طباعة بوليصة الطلب ${o.number}`} onClick={() => void quickPrint(o.id)}><Printer size={16} aria-hidden="true" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
        {list.next ? <LoadMoreButton hasNext={Boolean(list.next)} loading={list.loadingMore} onClick={list.loadMore} label={t("common.loadMore")} /> : null}
      </Card>

      <Drawer
        open={selectedId !== null}
        onClose={() => openOrder(null)}
        title={detail ? `طلب #${detail.number}` : t("orders.title")}
        width="max-w-2xl"
        footer={detail ? (
          <>
            <Button icon={Printer} onClick={() => void quickPrint(detail.id)}>طباعة بوليصة</Button>
            {canFinance && detail.payment_status === "pending_verification" ? <Button icon={CreditCard} loading={busy === "approve"} onClick={() => act("approve", `/api/v1/stores/${storeId}/orders/${detail.id}/approve-payment`, {})}>{t("orders.approvePayment")}</Button> : null}
            {canWrite && detail.status === "new" ? <Button icon={Clock3} loading={busy === "review"} onClick={() => void patchReview(detail.id)}>بانتظار التأكيد</Button> : null}
            {canConfirm && (detail.status === "new" || detail.status === "under_review") ? <Button variant="primary" icon={CheckCircle2} loading={busy === "confirm"} onClick={() => act("confirm", `/api/v1/stores/${storeId}/orders/${detail.id}/confirm`, {})}>{t("orders.confirmOrder")}</Button> : null}
            {can("inventory.write") && detail.status === "confirmed" ? <Button icon={Warehouse} loading={busy === "assemble"} onClick={() => act("assemble", `/api/v1/stores/${storeId}/orders/${detail.id}/assemble`, {}, "common.updated")}>بدء التحضير</Button> : null}
            {can("orders.edit") && detail.status === "new" ? <Button icon={Edit3} onClick={openEdit}>{t("orders.editing")}</Button> : null}
            {can("orders.ship") && ["confirmed", "preparing"].includes(detail.status) ? <Button icon={Truck} onClick={() => { setProviderChoice(defaultProvider); setShipOpen(true); }}>{t("orders.createShipment")}</Button> : null}
            {canWrite && !["cancelled", "delivered", "returned"].includes(detail.status) ? <Button variant="danger" icon={Ban} onClick={() => { setReason(""); setCancelOpen(true); }}>{t("orders.cancelOrder")}</Button> : null}
          </>
        ) : undefined}
      >
        {detailLoading ? <SkeletonRows rows={8} cols={3} /> : detailError ? <ErrorState message={detailError} onRetry={() => selectedId && loadDetail(selectedId)} /> : detail ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={detail.status} label={statusLabel(detail.status)} />
              <Badge tone={detail.payment_status === "paid" || detail.payment_status === "approved" ? "success" : "warning"}>{PAYMENT_LABELS[detail.payment_status] ?? detail.payment_status}</Badge>
              <Badge tone="info">{detail.delivery_method === "stopdesk" ? "مكتب التوصيل" : "توصيل للمنزل"}</Badge>
              {detail.coupon_code ? <Badge>{detail.coupon_code}</Badge> : null}
              <span className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(detail.created_at, true)}</span>
            </div>

            <section className="tj-panel p-4">
              <h3 className="mb-2 text-sm font-bold">{t("orders.customer")}</h3>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.name")}</dt><dd className="font-semibold">{detail.customer_name}</dd></div>
                <div><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.phone")}</dt><dd className="font-semibold" dir="ltr"><a href={`tel:${detail.phone}`} style={{ color: "var(--tj-accent)" }}>{detail.phone}</a></dd></div>
                <div><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("orders.wilaya")}</dt><dd className="font-semibold">{wilayaName(detail.wilaya_code, locale, wilayas)}</dd></div>
                <div><dt className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.commune")}</dt><dd className="font-semibold">{communes.find((c) => c.code === detail.commune_code) ? (locale === "ar" ? communes.find((c) => c.code === detail.commune_code)?.name_ar : communes.find((c) => c.code === detail.commune_code)?.name_fr) || detail.commune_code : detail.commune_code || "—"}</dd></div>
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
                  <div className="flex justify-between"><span style={{ color: "var(--tj-text-secondary)" }}>المجموع الفرعي</span><span className="tabular-nums">{fmtMoney(detail.subtotal)}</span></div>
                  {Number(detail.discount_total) > 0 ? <div className="flex justify-between"><span style={{ color: "var(--tj-text-secondary)" }}>{t("orders.discount")}</span><span className="tabular-nums" style={{ color: "var(--tj-success)" }}>−{fmtMoney(detail.discount_total)}</span></div> : null}
                  <div className="flex justify-between"><span style={{ color: "var(--tj-text-secondary)" }}>{t("orders.deliveryFee")}</span><span className="tabular-nums">{fmtMoney(detail.shipping_total)}</span></div>
                  <div className="flex justify-between border-t pt-1.5 text-base font-extrabold" style={{ borderColor: "var(--tj-border)" }}><span>{t("orders.total")}</span><span className="tabular-nums">{fmtMoney(detail.total)}</span></div>
                </div>
              </div>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold">{t("orders.shipping")}</h3>
              {detail.shipments?.length ? (
                <ul className="space-y-2">
                  {detail.shipments.map((s) => (
                    <li key={s.id} className="tj-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <div><span className="font-bold">{s.provider}</span> · <span dir="ltr">{s.tracking_number || "—"}</span><div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(s.created_at, true)}</div></div>
                      <StatusBadge status={s.status} />
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm" style={{ color: "var(--tj-text-muted)" }}>لم يتم إنشاء شحنة بعد.</p>}
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold">{t("orders.history")}</h3>
              {detail.status_history?.length ? (
                <ol className="relative space-y-3 border-s ps-4" style={{ borderColor: "var(--tj-border-strong)" }}>
                  {detail.status_history.map((h) => (
                    <li key={h.id} className="relative text-sm">
                      <span className="absolute -start-[1.35rem] top-1.5 h-2.5 w-2.5 rounded-full" style={{ background: "var(--tj-accent)" }} />
                      <div className="flex flex-wrap items-center gap-2"><StatusBadge status={h.to_status} label={statusLabel(h.to_status)} /><span className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(h.created_at, true)}</span></div>
                      {h.reason ? <p className="mt-0.5" style={{ color: "var(--tj-text-secondary)" }}>{h.reason}</p> : null}
                    </li>
                  ))}
                </ol>
              ) : <p className="text-sm" style={{ color: "var(--tj-text-muted)" }}>لا يوجد سجل حالات بعد.</p>}
            </section>
          </div>
        ) : null}
      </Drawer>

      <ManualOrderModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        storeId={storeId}
        onCreated={(order) => {
          toast.push("success", `تم إنشاء الطلب #${order.number}`);
          refreshAll();
          openOrder(order.id);
        }}
      />

      <ConfirmCancelModal open={cancelOpen} onClose={() => setCancelOpen(false)} reason={reason} setReason={setReason} loading={busy === "cancel"} onConfirm={async () => { await act("cancel", `/api/v1/stores/${storeId}/orders/${detail!.id}/cancel`, { reason }); setCancelOpen(false); }} />

      <Modal open={shipOpen} onClose={() => setShipOpen(false)} title={t("orders.shipAction")} size="sm" footer={<><Button onClick={() => setShipOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy === "ship"} onClick={async () => { await act("ship", `/api/v1/stores/${storeId}/orders/${detail!.id}/shipment`, { provider: providerChoice || undefined }, "common.created"); setShipOpen(false); }}>{t("common.confirm")}</Button></>}>
        <Field label={t("orders.provider")} htmlFor="ship-provider">
          <select id="ship-provider" className="tj-select" value={providerChoice} onChange={(e) => setProviderChoice(e.target.value)}>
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
                    <input type="number" min={1} className="tj-input w-24" aria-label={it.name_snapshot} value={(editForm.quantities as Record<string, number> | undefined)?.[String(it.id)] ?? it.quantity} onChange={(e) => setEditForm((f) => ({ ...f, quantities: { ...(f.quantities as Record<string, number>), [String(it.id)]: Math.max(0, Number(e.target.value)) } }))} />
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
