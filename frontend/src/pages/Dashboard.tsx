import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, BarChart3, CheckCircle2, LayoutTemplate, Package, Plus, ShoppingCart, TrendingUp, Truck, Wallet } from "lucide-react";
import { api } from "../lib/api";
import { useAsync, usePaged } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { loadWilayas, wilayaName, type Wilaya } from "../lib/geo";
import { Badge, Card, CardTitle, EmptyState, ErrorState, PageHeader, SkeletonRows, StatCard, StatusBadge, TableWrap } from "../components/ui";

export type Kpi = {
  period: { from: string; to: string };
  orders_count: number; delivered_orders_count: number; cancelled_orders_count: number;
  gross_sales: string; delivered_revenue: string; cancelled_total: string;
  returns_count: number; returns_total: string; shipping_collected: string; commissions: string;
  net_revenue: string; cogs: string; expenses_total: string; estimated_profit: string; estimated: boolean; profit_note: string;
};
type StockRow = { id: number; warehouse_name: string; product_name: string; variant_name: string; quantity: number; reserved: number; available: number };

function today(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export default function Dashboard() {
  const { storeId, store, can } = useStore();
  const { t, fmtMoney, fmtNumber, fmtDate, locale } = useI18n();
  const from = today(-29);
  const to = today(0);

  const kpis = useAsync(() => api<Kpi>(`/api/v1/stores/${storeId}/finance/kpis?from=${from}&to=${to}`), [storeId]);
  const recent = usePaged<OrderRow>(`/api/v1/stores/${storeId}/orders`, { page_size: "6" }, [storeId]);
  const inventory = useAsync(() => api<StockRow[]>(`/api/v1/stores/${storeId}/inventory`), [storeId]);
  const wilayas = useAsync(() => loadWilayas(), []);

  const lowStock = (inventory.data ?? []).filter((r) => r.available <= 5).slice(0, 6);
  const wList: Wilaya[] = wilayas.data ?? [];
  const k = kpis.data;

  return (
    <div>
      <PageHeader title={t("dash.title")} subtitle={`${t("dash.subtitle")} · ${store?.name ?? ""}`} actions={
        <>
          {can("catalog.write") ? <Link to={`../products`} className="tj-btn"><Plus size={16} aria-hidden="true" />{t("dash.quickProduct")}</Link> : null}
          <Link to="../orders" className="tj-btn tj-btn-primary">{t("dash.quickOrder")}<ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" /></Link>
        </>
      } />

      {kpis.error ? <Card><ErrorState message={kpis.error} onRetry={kpis.reload} /></Card> : (
        <div className="tj-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label={t("dash.revenue")} value={fmtMoney(k?.delivered_revenue)} icon={TrendingUp} loading={kpis.loading} hint={`${t("finance.orders")}: ${fmtNumber(k?.orders_count ?? 0)}`} />
          <StatCard label={t("dash.delivered")} value={fmtNumber(k?.delivered_orders_count ?? 0)} icon={CheckCircle2} tone="success" loading={kpis.loading} hint={`${t("finance.returns")}: ${fmtNumber(k?.returns_count ?? 0)}`} />
          <StatCard label={t("dash.net")} value={fmtMoney(k?.estimated_profit)} icon={Wallet} tone="accent" loading={kpis.loading} hint={k?.estimated ? "≈" : undefined} />
          <StatCard label={t("finance.cod")} value={fmtMoney(k?.shipping_collected)} icon={Truck} tone="warning" loading={kpis.loading} hint={`${t("finance.refunds")}: ${fmtMoney(k?.returns_total)}`} />
        </div>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" padded={false}>
          <div className="p-4 sm:p-5"><CardTitle action={<Link to="../orders" className="text-sm font-bold" style={{ color: "var(--tj-accent)" }}>{t("common.viewAll")}</Link>}>{t("dash.recentOrders")}</CardTitle></div>
          {recent.loading ? <SkeletonRows rows={4} cols={4} /> : recent.error ? <ErrorState message={recent.error} onRetry={recent.reload} /> : recent.items.length === 0 ? (
            <EmptyState icon={ShoppingCart} title={t("dash.noOrders")} action={<Link to="../orders" className="tj-btn tj-btn-primary">{t("dash.quickOrder")}</Link>} />
          ) : (
            <TableWrap>
              <table className="tj-table">
                <thead><tr><th>{t("orders.title")}</th><th>{t("orders.customer")}</th><th>{t("orders.wilaya")}</th><th>{t("orders.total")}</th><th>{t("orders.status")}</th></tr></thead>
                <tbody>
                  {recent.items.map((o) => (
                    <tr key={o.id}>
                      <td><Link to={`../orders?order=${o.id}`} className="font-bold" style={{ color: "var(--tj-accent)" }} dir="ltr">#{o.number}</Link><div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(o.created_at)}</div></td>
                      <td><div className="font-semibold">{o.customer_name}</div><div className="text-xs" style={{ color: "var(--tj-text-muted)" }} dir="ltr">{o.phone}</div></td>
                      <td className="whitespace-nowrap">{wilayaName(o.wilaya_code, locale, wList)}</td>
                      <td className="whitespace-nowrap font-bold tabular-nums">{fmtMoney(o.total)}</td>
                      <td><StatusBadge status={o.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <CardTitle>{t("dash.stockAlerts")}</CardTitle>
            {inventory.loading ? <SkeletonRows rows={3} cols={2} /> : inventory.error ? <ErrorState message={inventory.error} onRetry={inventory.reload} /> : lowStock.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold" style={{ background: "var(--tj-success-soft)", color: "var(--tj-success)" }}><CheckCircle2 size={18} aria-hidden="true" />{t("dash.lowStockOk")}</div>
            ) : (
              <ul className="space-y-2">
                {lowStock.map((r) => (
                  <li key={r.id} className="tj-panel flex items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0"><p className="truncate text-sm font-semibold">{r.product_name}</p><p className="truncate text-xs" style={{ color: "var(--tj-text-muted)" }}>{r.variant_name} · {r.warehouse_name}</p></div>
                    <Badge tone="warning"><AlertTriangle size={12} aria-hidden="true" /> {fmtNumber(r.available)}</Badge>
                  </li>
                ))}
                <li><Link to="../inventory" className="inline-block pt-1 text-sm font-bold" style={{ color: "var(--tj-accent)" }}>{t("common.viewAll")}</Link></li>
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
        </div>
      </div>
    </div>
  );
}

export type OrderRow = {
  id: number; number: string; status: string; payment_status: string; execution_type: string; fulfillment_type: string;
  customer_name: string; phone: string; email?: string; wilaya_code: string; commune_code: string; address: string;
  delivery_method: string; customer_note?: string; subtotal: string; discount_total: string; shipping_total: string; total: string;
  coupon_code?: string | null; stock_status?: string; assembly_status?: string; placed_at?: string; created_at: string;
  items_count?: number;
};
