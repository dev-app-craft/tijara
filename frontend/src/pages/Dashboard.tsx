import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowRight, BarChart3, CheckCircle2, Clock3, LayoutTemplate, Package, Plus, RotateCcw, ShoppingCart, TrendingUp, Truck, Wallet,
} from "lucide-react";
import { api } from "../lib/api";
import { useAsync } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { loadWilayas, wilayaName, type Wilaya } from "../lib/geo";
import { Badge, Card, CardTitle, EmptyState, ErrorState, PageHeader, SkeletonRows, StatusBadge, TableWrap } from "../components/ui";

export type Kpi = {
  period: { from: string; to: string };
  orders_count: number; delivered_orders_count: number; cancelled_orders_count: number;
  gross_sales: string; delivered_revenue: string; cancelled_total: string;
  returns_count: number; returns_total: string; shipping_collected: string; commissions: string;
  net_revenue: string; cogs: string; expenses_total: string; estimated_profit: string; estimated: boolean; profit_note: string;
};
export type OrderRow = {
  id: number; number: string; status: string; payment_status: string; execution_type: string; fulfillment_type: string;
  customer_name: string; phone: string; email?: string; wilaya_code: string; commune_code: string; address: string;
  delivery_method: string; customer_note?: string; subtotal: string; discount_total: string; shipping_total: string; total: string;
  coupon_code?: string | null; stock_status?: string; assembly_status?: string; placed_at?: string; created_at: string;
  items_count?: number;
  funnel?: number | null;
  funnel_slug?: string | null;
  funnel_title?: string | null;
};
type StockRow = { id: number; warehouse_name: string; product_name: string; variant_name: string; quantity: number; reserved: number; available: number; product_id?: number };
type Overview = {
  status_counts: Record<string, number>; total: number;
  daily: { date: string; orders: number; sales: string }[];
  providers: { provider: string; count: number }[];
  confirmed_count: number; confirmation_rate: number | null; delivery_rate: number | null;
  cod_pending_total: string; pending_shipments: number;
};
type ProductReport = { product_id: number | null; name: string; units: number; revenue: string; orders: number };
type ReturnRow = { id: number; order: number; order_number: string; kind: string; status: string; reason: string; created_at: string };

export const STATUS_LABELS: Record<string, string> = {
  new: "جديد", under_review: "بانتظار التأكيد", confirmed: "مؤكد", preparing: "قيد التحضير",
  shipment_created: "مشحون", out_for_delivery: "قيد التوصيل", delivered: "مسلّم", cancelled: "ملغى",
  delivery_failed: "فشل التسليم", customer_refused: "رفض الاستلام", returned: "مرتجع",
};
const CHART_COLORS: Record<string, string> = {
  new: "#4338CA", under_review: "#818CF8", confirmed: "#0EA5E9", preparing: "#F59E0B",
  shipment_created: "#4F46E5", out_for_delivery: "#14B8A6", delivered: "#10B981", cancelled: "#EF4444",
  delivery_failed: "#F97316", customer_refused: "#DC2626", returned: "#64748B",
};
const RETURN_STATUS: Record<string, string> = { requested: "طلب مرتجع", received: "مستلم", inspected: "قيد الفحص", approved: "موافَق عليه", rejected: "مرفوض", completed: "مكتمل" };

type PeriodKey = "today" | "7d" | "30d" | "month";
const PERIODS: { key: PeriodKey; labelKey: string }[] = [
  { key: "today", labelKey: "dash.period.today" },
  { key: "7d", labelKey: "dash.period.7d" },
  { key: "30d", labelKey: "dash.period.30d" },
  { key: "month", labelKey: "dash.period.month" },
];

function iso(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function periodRange(key: PeriodKey) {
  const now = new Date();
  const to = iso(now);
  if (key === "today") return { from: to, to };
  if (key === "7d") { const d = new Date(now); d.setDate(d.getDate() - 6); return { from: iso(d), to }; }
  if (key === "month") return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to };
  const d = new Date(now); d.setDate(d.getDate() - 29);
  return { from: iso(d), to };
}

function KpiTile({ label, value, hint, icon: Icon, tone = "accent", loading, unavailable }: { label: string; value: string; hint?: string; icon: typeof TrendingUp; tone?: "accent" | "success" | "warning" | "danger"; loading?: boolean; unavailable?: boolean }) {
  const bg = tone === "success" ? "var(--tj-success-soft)" : tone === "warning" ? "var(--tj-warning-soft)" : tone === "danger" ? "var(--tj-danger-soft)" : "var(--tj-accent-soft)";
  const fg = tone === "success" ? "var(--tj-success)" : tone === "warning" ? "var(--tj-warning)" : tone === "danger" ? "var(--tj-danger)" : "var(--tj-accent)";
  return (
    <div className="tj-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold leading-snug" style={{ color: "var(--tj-text-muted)" }}>{label}</p>
          {loading ? <div className="tj-skeleton mt-2 h-8 w-24" /> : (
            <p className="mt-1 truncate text-xl font-extrabold tabular-nums sm:text-2xl" title={value} style={{ color: unavailable ? "var(--tj-text-muted)" : "var(--tj-text)" }} dir="auto">{value}</p>
          )}
          {hint && !loading ? <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--tj-text-secondary)" }}>{hint}</p> : null}
        </div>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: unavailable ? "var(--tj-surface)" : bg, color: unavailable ? "var(--tj-text-muted)" : fg }}>
          <Icon size={18} aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}

function TrendChart({ daily, fmtMoney, emptyLabel }: { daily: { date: string; orders: number; sales: string }[]; fmtMoney: (v: string | number) => string; emptyLabel: string }) {
  const { t } = useI18n();
  const [hover, setHover] = useState<number | null>(null);
  const w = 680, h = 230, padX = 44, padTop = 18, padBottom = 28;
  const points = daily.map((d) => ({ ...d, salesNum: Number(d.sales) || 0 }));
  const maxOrders = Math.max(1, ...points.map((p) => p.orders));
  const maxSales = Math.max(1, ...points.map((p) => p.salesNum));
  const hasData = points.some((p) => p.orders > 0 || p.salesNum > 0);
  const innerW = w - padX * 2 - 12;
  const innerH = h - padTop - padBottom;
  const x = (i: number) => padX + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const ySales = (v: number) => padTop + innerH - (v / maxSales) * innerH;
  const yOrders = (v: number) => padTop + innerH - (v / maxOrders) * innerH;
  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${ySales(p.salesNum).toFixed(1)}`).join(" ");
  const areaPath = points.length > 0 ? `${linePath} L${x(points.length - 1).toFixed(1)},${padTop + innerH} L${x(0).toFixed(1)},${padTop + innerH} Z` : "";

  if (!hasData) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl px-4 py-8 text-center" style={{ background: "var(--tj-surface)" }}>
        <BarChart3 size={30} style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
        <p className="text-sm font-semibold" style={{ color: "var(--tj-text-secondary)" }}>{emptyLabel}</p>
        <p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("dash.chartEmptyHint")}</p>
      </div>
    );
  }

  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  return (
    <div className="relative">
      <div className="mb-2 flex flex-wrap items-center gap-4 text-xs" style={{ color: "var(--tj-text-secondary)" }}>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--tj-accent)" }} />{t("dash.chartSales")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 rounded" style={{ background: "#F59E0B" }} />{t("dash.chartOrders")}</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label={t("dash.chartAria")}>
        <defs>
          <linearGradient id="tjSalesFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--tj-accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--tj-accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={padX} x2={w - 12} y1={padTop + innerH * t} y2={padTop + innerH * t} style={{ stroke: "var(--tj-chart-grid)" }} strokeWidth="1" />
            <text x={padX - 6} y={padTop + innerH * t + 4} textAnchor="end" fontSize="10" style={{ fill: "var(--tj-text-muted)" }}>{Math.round(maxSales * (1 - t)).toLocaleString("en-US")}</text>
          </g>
        ))}
        {points.length > 1 ? <path d={areaPath} fill="url(#tjSalesFill)" /> : null}
        {points.length > 1 ? <path d={linePath} fill="none" stroke="var(--tj-accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" /> : null}
        {points.map((p, i) => p.orders > 0 ? (
          <rect key={`b-${p.date}`} x={x(i) - Math.min(5, innerW / points.length / 3)} y={yOrders(p.orders)} width={Math.min(10, innerW / points.length * 0.6)} height={Math.max(2, padTop + innerH - yOrders(p.orders))} rx="2" fill="#F59E0B" opacity={hover === null || hover === i ? 0.85 : 0.35} />
        ) : null)}
        {points.length === 1 ? <circle cx={x(0)} cy={ySales(points[0].salesNum)} r="5" fill="var(--tj-accent)" /> : null}
        {points.map((p, i) => (
          <g key={p.date}>
            {i % labelEvery === 0 || i === points.length - 1 ? (
              <text x={x(i)} y={h - 8} textAnchor="middle" fontSize="10" style={{ fill: "var(--tj-text-muted)" }}>{p.date.slice(5)}</text>
            ) : null}
            <rect x={x(i) - innerW / Math.max(points.length, 1) / 2} y={padTop} width={innerW / Math.max(points.length, 1)} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <title>{`${p.date} · ${p.orders} طلب · ${fmtMoney(p.sales)}`}</title>
            </rect>
          </g>
        ))}
      </svg>
      {hover !== null && points[hover] ? (
        <div className="tj-panel pointer-events-none absolute top-6 end-2 px-3 py-2 text-xs shadow-lg" style={{ background: "var(--tj-card)" }}>
          <p className="font-bold" dir="ltr">{points[hover].date}</p>
          <p>المبيعات: <span className="font-bold tabular-nums">{fmtMoney(points[hover].sales)}</span></p>
          <p>الطلبات: <span className="font-bold tabular-nums">{points[hover].orders}</span></p>
        </div>
      ) : null}
    </div>
  );
}

function StatusDonut({ counts, total, fmtNumber }: { counts: Record<string, number>; total: number; fmtNumber: (v: number) => string }) {
  const { t } = useI18n();
  const entries = Object.entries(STATUS_LABELS).map(([key, label]) => ({ key, label, count: counts[key] ?? 0 })).filter((e) => e.count > 0);
  if (total === 0 || entries.length === 0) {
    return (
      <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl px-4 py-8 text-center" style={{ background: "var(--tj-surface)" }}>
        <Clock3 size={28} style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
        <p className="text-sm font-semibold" style={{ color: "var(--tj-text-secondary)" }}>{t("dash.noOrdersPeriod")}</p>
      </div>
    );
  }
  const r = 52, c = 2 * Math.PI * r;
  let offset = 0;
  const segments = entries.map((e) => {
    const len = (e.count / total) * c;
    const seg = { ...e, len, offset };
    offset += len;
    return seg;
  });
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative h-[150px] w-[150px] shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" role="img" aria-label={t("dash.donutAria")}>
          <circle cx="70" cy="70" r={r} fill="none" stroke="var(--tj-surface)" strokeWidth="18" />
          {segments.map((s) => (
            <circle key={s.key} cx="70" cy="70" r={r} fill="none" stroke={CHART_COLORS[s.key]} strokeWidth="18" strokeDasharray={`${s.len} ${c - s.len}`} strokeDashoffset={-s.offset}>
              <title>{`${s.label}: ${s.count}`}</title>
            </circle>
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-extrabold tabular-nums">{fmtNumber(total)}</span>
          <span className="text-[11px]" style={{ color: "var(--tj-text-muted)" }}>{t("dash.totalOrders")}</span>
        </div>
      </div>
      <ul className="grid w-full grid-cols-1 gap-1.5 sm:grid-cols-2">
        {segments.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: CHART_COLORS[s.key] }} />
              <span className="truncate font-medium" style={{ color: "var(--tj-text-secondary)" }}>{s.label}</span>
            </span>
            <span className="shrink-0 font-bold tabular-nums">{fmtNumber(s.count)} <span style={{ color: "var(--tj-text-muted)" }}>({Math.round((s.count / total) * 100)}%)</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Dashboard() {
  const { storeId, store, can } = useStore();
  const { t, fmtMoney, fmtNumber, fmtDate, locale } = useI18n();
  const [period, setPeriod] = useState<PeriodKey>("30d");
  const { from, to } = useMemo(() => periodRange(period), [period]);
  const canFinance = can("finance.read");
  const canOrders = can("orders.read");
  const canInventory = can("inventory.read");
  const canReturns = can("returns.read");

  const kpis = useAsync<Kpi | null>(() => (canFinance ? api<Kpi>(`/api/v1/stores/${storeId}/finance/kpis?from=${from}&to=${to}`) : Promise.resolve(null)), [storeId, from, to, canFinance]);
  const overview = useAsync<Overview | null>(() => (canOrders ? api<Overview>(`/api/v1/stores/${storeId}/orders/overview?from=${from}&to=${to}`) : Promise.resolve(null)), [storeId, from, to, canOrders]);
  const topProducts = useAsync<ProductReport[]>(() => (canFinance ? api<{ results: ProductReport[] }>(`/api/v1/stores/${storeId}/reports/products?from=${from}&to=${to}`).then((d) => d.results ?? []) : Promise.resolve([])), [storeId, from, to, canFinance]);
  const recent = useAsync<OrderRow[]>(() => (canOrders ? api<{ results: OrderRow[] }>(`/api/v1/stores/${storeId}/orders?page_size=6`).then((d) => d.results ?? []) : Promise.resolve([])), [storeId, canOrders]);
  const pendingShip = useAsync<OrderRow[]>(() => (canOrders ? api<{ results: OrderRow[] }>(`/api/v1/stores/${storeId}/orders?status=shipment_created,out_for_delivery&page_size=5`).then((d) => d.results ?? []) : Promise.resolve([])), [storeId, canOrders]);
  const inventory = useAsync<StockRow[]>(() => (canInventory ? api<StockRow[]>(`/api/v1/stores/${storeId}/inventory`) : Promise.resolve([])), [storeId, canInventory]);
  const returns = useAsync<ReturnRow[]>(() => (canReturns ? api<ReturnRow[]>(`/api/v1/stores/${storeId}/returns`).catch(() => []) : Promise.resolve([])), [storeId, canReturns]);
  const wilayas = useAsync(() => loadWilayas(), []);
  const wList: Wilaya[] = wilayas.data ?? [];

  const k = kpis.data;
  const ov = overview.data;
  const kLoading = kpis.loading || overview.loading;
  const recentRows = recent.data ?? [];
  const topRows = topProducts.data ?? [];
  const pendingRows = pendingShip.data ?? [];
  const orderedReturns = useMemo(() => (Array.isArray(returns.data) ? [...returns.data].sort((a, b) => b.id - a.id).slice(0, 5) : []), [returns.data]);
  const lowStock = (inventory.data ?? []).filter((r) => r.available <= 5).slice(0, 5);
  const rate = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(1)}%`);
  const tf = (key: string, vars: Record<string, string>) => t(key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

  return (
    <div>
      <PageHeader
        eyebrow={t("nav.group.dashboard")}
        title={t("dash.title")}
        subtitle={`${store?.name ?? ""} · ${t("dash.subtitleSuffix")}`}
        actions={
          <>
            {can("catalog.write") ? <Link to="../products" className="tj-btn"><Plus size={16} aria-hidden="true" />{t("dash.quickProduct")}</Link> : null}
            <Link to="../orders" className="tj-btn tj-btn-primary">{t("dash.quickOrder")}<ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" /></Link>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label={t("dash.periodAria")} className="tj-scroll inline-flex gap-1 overflow-x-auto rounded-2xl p-1" style={{ background: "var(--tj-surface)", border: "1px solid var(--tj-border)" }}>
          {PERIODS.map((p) => {
            const active = p.key === period;
            return (
              <button key={p.key} type="button" role="tab" aria-selected={active} onClick={() => setPeriod(p.key)} className="tj-tap min-h-[36px] whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition-colors" style={{ background: active ? "var(--tj-card)" : "transparent", color: active ? "var(--tj-accent)" : "var(--tj-text-secondary)", boxShadow: active ? "var(--tj-shadow-contact)" : "none" }}>
                {t(p.labelKey)}
              </button>
            );
          })}
        </div>
        <p className="text-xs tabular-nums" style={{ color: "var(--tj-text-muted)" }} dir="ltr">{from} → {to}</p>
      </div>

      {kpis.error || overview.error ? (
        <Card><ErrorState message={kpis.error || overview.error || undefined} onRetry={() => { kpis.reload(); overview.reload(); }} /></Card>
      ) : (
        <>
          <section aria-label={t("dash.kpiAria")} className="tj-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile label={t("dash.kpi.sales")} value={canFinance && k ? fmtMoney(k.gross_sales) : "—"} hint={canFinance && k ? tf("dash.kpi.salesHint", { v: fmtMoney(k.delivered_revenue) }) : t("dash.kpi.unavailable")} unavailable={!canFinance} icon={TrendingUp} loading={kLoading} />
            <KpiTile label={t("dash.kpi.orders")} value={ov ? fmtNumber(ov.total) : "—"} hint={ov ? tf("dash.kpi.ordersHint", { v: fmtNumber(k?.cancelled_orders_count ?? ov.status_counts.cancelled ?? 0) }) : t("dash.kpi.unavailable")} unavailable={!canOrders} icon={ShoppingCart} loading={kLoading} />
            <KpiTile label={t("dash.kpi.delivered")} value={k ? fmtNumber(k.delivered_orders_count) : "—"} hint={k ? tf("dash.kpi.deliveredHint", { v: fmtNumber(k.returns_count) }) : t("dash.kpi.unavailable")} unavailable={!canFinance} icon={CheckCircle2} tone="success" loading={kLoading} />
            <KpiTile label={t("dash.kpi.profit")} value={canFinance && k ? fmtMoney(k.estimated_profit) : "—"} hint={canFinance && k ? (k.estimated ? t("dash.kpi.profitHint") : undefined) : t("dash.kpi.unavailable")} unavailable={!canFinance} icon={Wallet} tone="success" loading={kLoading} />
          </section>
          <section aria-label={t("dash.opsAria")} className="tj-stagger mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile label={t("dash.kpi.confirm")} value={rate(ov?.confirmation_rate)} hint={ov && ov.confirmation_rate === null ? t("dash.kpi.confirmEmpty") : t("dash.kpi.confirmHint")} unavailable={ov?.confirmation_rate == null} icon={CheckCircle2} loading={overview.loading} />
            <KpiTile label={t("dash.kpi.delivery")} value={rate(ov?.delivery_rate)} hint={ov && ov.delivery_rate === null ? t("dash.kpi.deliveryEmpty") : t("dash.kpi.deliveryHint")} unavailable={ov?.delivery_rate == null} icon={Truck} tone="success" loading={overview.loading} />
            <KpiTile label={t("dash.kpi.shipping")} value={canFinance && k ? fmtMoney(k.shipping_collected) : "—"} hint={canFinance && k ? t("dash.kpi.shippingHint") : t("dash.kpi.unavailable")} unavailable={!canFinance} icon={Truck} tone="warning" loading={kLoading} />
            <KpiTile label={t("dash.kpi.cod")} value={ov ? fmtMoney(ov.cod_pending_total) : "—"} hint={ov ? t("dash.kpi.codHint") : t("dash.kpi.unavailable")} unavailable={!ov} icon={Wallet} tone="warning" loading={overview.loading} />
          </section>
        </>
      )}

      <section className="mt-5 grid grid-cols-1 gap-5 [&>*]:min-w-0 xl:grid-cols-5" aria-label={t("dash.chartsAria")}>
        <Card className="xl:col-span-3">
          <CardTitle action={<span className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t(PERIODS.find((p) => p.key === period)?.labelKey ?? "dash.period.30d")}</span>}>{t("dash.trend")}</CardTitle>
          {overview.loading ? <div className="tj-skeleton h-[240px] w-full" /> : overview.error ? <ErrorState message={overview.error} onRetry={overview.reload} /> : (
            <TrendChart daily={ov?.daily ?? []} fmtMoney={fmtMoney} emptyLabel={t("dash.chartEmpty")} />
          )}
        </Card>
        <Card className="xl:col-span-2">
          <CardTitle>{t("dash.statusDist")}</CardTitle>
          {overview.loading ? <div className="tj-skeleton h-[200px] w-full" /> : overview.error ? <ErrorState message={overview.error} onRetry={overview.reload} /> : (
            <StatusDonut counts={ov?.status_counts ?? {}} total={ov?.total ?? 0} fmtNumber={fmtNumber} />
          )}
        </Card>
      </section>

      <section className="mt-5 grid grid-cols-1 gap-5 [&>*]:min-w-0 lg:grid-cols-2" aria-label={t("dash.opsCardsAria")}>
        <Card padded={false}>
          <div className="p-4 sm:p-5"><CardTitle action={<Link to="../orders" className="text-sm font-bold" style={{ color: "var(--tj-accent)" }}>{t("common.viewAll")}</Link>}>{t("dash.recentOrders")}</CardTitle></div>
          {recent.loading ? <SkeletonRows rows={4} cols={4} /> : recent.error ? <ErrorState message={recent.error} onRetry={recent.reload} /> : recentRows.length === 0 ? (
            <EmptyState icon={ShoppingCart} title={t("dash.noOrders")} action={<Link to="../orders" className="tj-btn tj-btn-primary">{t("dash.quickOrder")}</Link>} />
          ) : (
            <TableWrap>
              <table className="tj-table">
                <thead><tr><th>{t("dash.thOrder")}</th><th>{t("dash.thCustomer")}</th><th>{t("dash.thWilaya")}</th><th>{t("dash.thTotal")}</th><th>{t("dash.thStatus")}</th></tr></thead>
                <tbody>
                  {recentRows.map((o) => (
                    <tr key={o.id}>
                      <td><Link to={`../orders?order=${o.id}`} className="font-bold" style={{ color: "var(--tj-accent)" }} dir="ltr">#{o.number}</Link><div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(o.created_at)}</div></td>
                      <td><div className="font-semibold">{o.customer_name}</div><div className="text-xs" style={{ color: "var(--tj-text-muted)" }} dir="ltr">{o.phone}</div></td>
                      <td className="whitespace-nowrap">{wilayaName(o.wilaya_code, locale, wList)}</td>
                      <td className="whitespace-nowrap font-bold tabular-nums">{fmtMoney(o.total)}</td>
                      <td><StatusBadge status={o.status} label={STATUS_LABELS[o.status]} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>

        <Card>
          <CardTitle action={<Link to="../finance" className="text-sm font-bold" style={{ color: "var(--tj-accent)" }}>{t("common.viewAll")}</Link>}>{t("dash.topTitle")}</CardTitle>
          {topProducts.loading ? <SkeletonRows rows={4} cols={2} /> : topProducts.error ? <ErrorState message={topProducts.error} onRetry={topProducts.reload} /> : topRows.length === 0 ? (
            <EmptyState icon={Package} title={t("dash.topEmpty")} />
          ) : (
            <ol className="space-y-2">
              {topRows.slice(0, 5).map((p, i) => (
                <li key={`${p.product_id ?? "x"}-${i}`} className="flex items-center gap-3 rounded-xl px-2 py-2" style={{ background: i === 0 ? "var(--tj-accent-soft)" : "transparent" }}>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold" style={{ background: i === 0 ? "var(--tj-accent)" : "var(--tj-surface)", color: i === 0 ? "#fff" : "var(--tj-text-secondary)" }}>{i + 1}</span>
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{p.name}</p><p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{tf("dash.pieces", { u: fmtNumber(p.units), o: fmtNumber(p.orders) })}</p></div>
                  <span className="shrink-0 text-sm font-bold tabular-nums">{fmtMoney(p.revenue)}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card>
          <CardTitle action={<Link to="../orders?status=shipment_created,out_for_delivery" className="text-sm font-bold" style={{ color: "var(--tj-accent)" }}>{t("common.viewAll")}</Link>}>{t("dash.pendingShip")}</CardTitle>
          {pendingShip.loading ? <SkeletonRows rows={3} cols={2} /> : pendingShip.error ? <ErrorState message={pendingShip.error} onRetry={pendingShip.reload} /> : pendingRows.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold" style={{ background: "var(--tj-success-soft)", color: "var(--tj-success)" }}><CheckCircle2 size={18} aria-hidden="true" />{t("dash.noPendingShip")}</div>
          ) : (
            <ul className="space-y-2">
              {pendingRows.map((o) => (
                <li key={o.id}>
                  <Link to={`../orders?order=${o.id}`} className="tj-panel tj-tap flex items-center justify-between gap-3 px-3 py-2.5">
                    <span className="min-w-0"><span className="block text-sm font-bold" style={{ color: "var(--tj-accent)" }} dir="ltr">#{o.number}</span><span className="block truncate text-xs" style={{ color: "var(--tj-text-muted)" }}>{o.customer_name} · {wilayaName(o.wilaya_code, locale, wList)}</span></span>
                    <StatusBadge status={o.status} label={STATUS_LABELS[o.status]} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle action={<Link to="../inventory" className="text-sm font-bold" style={{ color: "var(--tj-accent)" }}>{t("common.viewAll")}</Link>}>{t("dash.stockAlerts")}</CardTitle>
          {inventory.loading ? <SkeletonRows rows={3} cols={2} /> : inventory.error ? <ErrorState message={inventory.error} onRetry={inventory.reload} /> : lowStock.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold" style={{ background: "var(--tj-success-soft)", color: "var(--tj-success)" }}><CheckCircle2 size={18} aria-hidden="true" />{t("dash.lowStockOk")}</div>
          ) : (
            <ul className="space-y-2">
              {lowStock.map((r) => (
                <li key={r.id} className="tj-panel flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold">{r.product_name}</p><p className="truncate text-xs" style={{ color: "var(--tj-text-muted)" }}>{r.variant_name} · {r.warehouse_name}</p></div>
                  <Badge tone={r.available <= 0 ? "danger" : "warning"}><AlertTriangle size={12} aria-hidden="true" /> {fmtNumber(r.available)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle action={<Link to="../returns" className="text-sm font-bold" style={{ color: "var(--tj-accent)" }}>{t("common.viewAll")}</Link>}>{t("dash.returnRequests")}</CardTitle>
          {returns.loading ? <SkeletonRows rows={3} cols={2} /> : returns.error ? <ErrorState message={returns.error} onRetry={returns.reload} /> : orderedReturns.length === 0 ? (
            <EmptyState icon={RotateCcw} title={t("dash.noReturns")} />
          ) : (
            <ul className="space-y-2">
              {orderedReturns.map((r) => (
                <li key={r.id} className="tj-panel flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold">{tf("dash.returnOrder", { n: String(r.order_number) })}</p><p className="truncate text-xs" style={{ color: "var(--tj-text-muted)" }}>{r.reason || r.kind}</p></div>
                  <Badge tone={r.status === "rejected" ? "danger" : r.status === "completed" ? "success" : "warning"}>{RETURN_STATUS[r.status] ?? r.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle>{t("dash.quickActions")}</CardTitle>
          <div className="grid grid-cols-2 gap-2">
            <Link to="../orders" className="tj-panel tj-tap flex flex-col gap-2 p-3 text-sm font-semibold"><ShoppingCart size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" />{t("dash.quickOrder")}</Link>
            <Link to="../products" className="tj-panel tj-tap flex flex-col gap-2 p-3 text-sm font-semibold"><Package size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" />{t("nav.products")}</Link>
            <Link to="../studio" className="tj-panel tj-tap flex flex-col gap-2 p-3 text-sm font-semibold"><LayoutTemplate size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" />{t("dash.quickStudio")}</Link>
            <Link to="../finance" className="tj-panel tj-tap flex flex-col gap-2 p-3 text-sm font-semibold"><BarChart3 size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" />{t("dash.quickFinance")}</Link>
          </div>
        </Card>
      </section>
    </div>
  );
}
