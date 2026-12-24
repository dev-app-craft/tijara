import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle, BarChart3, Bell, LayoutDashboard, LayoutTemplate, Package, RotateCcw, Search, Settings, ShoppingCart, Truck, Users, Warehouse,
} from "lucide-react";
import { api } from "../lib/api";
import { useDebounced } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "./Shell";

type OrderHit = { id: number; number: string; customer_name: string; phone: string; total: string; status: string };
type ProductHit = { id: number; name: string; price: string };
type Overview = { status_counts: Record<string, number>; pending_shipments: number; total: number };
type StockRow = { id: number; product_name: string; variant_name: string; available: number };
type ReturnRow = { id: number; status: string; order_number: string };

const PAGES = [
  { slug: "dashboard", label: "لوحة التحكم", icon: LayoutDashboard, perm: "store.read" },
  { slug: "orders", label: "الطلبات", icon: ShoppingCart, perm: "orders.read" },
  { slug: "products", label: "المنتجات", icon: Package, perm: "catalog.read" },
  { slug: "inventory", label: "المخزون", icon: Warehouse, perm: "inventory.read" },
  { slug: "studio", label: "Funnel Studio", icon: LayoutTemplate, perm: "funnels.read" },
  { slug: "shipping", label: "الشحن", icon: Truck, perm: "shipping.read" },
  { slug: "returns", label: "المرتجعات", icon: RotateCcw, perm: "returns.read" },
  { slug: "crm", label: "العملاء", icon: Users, perm: "customers.read" },
  { slug: "finance", label: "المالية", icon: BarChart3, perm: "finance.read" },
  { slug: "settings", label: "الإعدادات", icon: Settings, perm: "store.read" },
];

function useOutsideClose(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  return ref;
}

export function GlobalSearch() {
  const { storeId, can } = useStore();
  const { fmtMoney } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [orders, setOrders] = useState<OrderHit[]>([]);
  const [products, setProducts] = useState<ProductHit[]>([]);
  const [loading, setLoading] = useState(false);
  const debounced = useDebounced(q.trim(), 250);
  const ref = useOutsideClose(open, () => setOpen(false));

  const pages = useMemo(() => {
    const needle = debounced.toLowerCase();
    return PAGES.filter((p) => can(p.perm) && (!needle || p.label.toLowerCase().includes(needle) || p.slug.includes(needle))).slice(0, 4);
  }, [debounced, can]);

  useEffect(() => {
    if (debounced.length < 2) {
      setOrders([]);
      setProducts([]);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    Promise.all([
      can("orders.read") ? api<{ results: OrderHit[] }>(`/api/v1/stores/${storeId}/orders?q=${encodeURIComponent(debounced)}&page_size=5`).then((d) => d.results ?? []).catch(() => []) : Promise.resolve([]),
      can("catalog.read") ? api<{ results: ProductHit[] }>(`/api/v1/stores/${storeId}/products?q=${encodeURIComponent(debounced)}&page_size=5`).then((d) => d.results ?? []).catch(() => []) : Promise.resolve([]),
    ]).then(([o, p]) => {
      if (!alive) return;
      setOrders(o);
      setProducts(p);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [debounced, storeId, can]);

  function go(path: string) {
    setOpen(false);
    setMobileOpen(false);
    setQ("");
    navigate(path);
  }

  const hasResults = pages.length > 0 || orders.length > 0 || products.length > 0;
  const input = (
    <>
      <Search size={17} className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3" style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
      <input
        type="search"
        className="tj-input min-h-[40px]! ps-10 text-sm"
        placeholder="بحث عن طلب، منتج، أو صفحة…"
        aria-label="بحث عام"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") { setOpen(false); setMobileOpen(false); }
          if (e.key === "Enter" && pages[0]) go(`/app/stores/${storeId}/${pages[0].slug}`);
        }}
      />
    </>
  );
  const panel = (
    <div className="tj-card p-2" style={{ boxShadow: "var(--tj-shadow-pop)", background: "var(--tj-card)" }} role="listbox" aria-label="نتائج البحث">
      {loading ? <p className="px-3 py-2 text-xs" style={{ color: "var(--tj-text-muted)" }}>جارٍ البحث…</p> : null}
      {!loading && !hasResults ? <p className="px-3 py-3 text-sm" style={{ color: "var(--tj-text-muted)" }}>لا توجد نتائج لـ «{q}»</p> : null}
      {orders.length > 0 ? (
        <div className="mb-1">
          <p className="px-2 py-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--tj-text-muted)" }}>الطلبات</p>
          {orders.map((o) => (
            <button key={o.id} type="button" className="tj-tap flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-start text-sm hover:bg-[var(--tj-surface)]" onClick={() => go(`/app/stores/${storeId}/orders?order=${o.id}`)}>
              <span className="min-w-0">
                <span className="font-bold" style={{ color: "var(--tj-accent)" }} dir="ltr">#{o.number}</span>
                <span className="ms-2 truncate font-semibold">{o.customer_name}</span>
                <span className="block text-xs" dir="ltr" style={{ color: "var(--tj-text-muted)" }}>{o.phone}</span>
              </span>
              <span className="shrink-0 text-xs font-bold tabular-nums">{fmtMoney(o.total)}</span>
            </button>
          ))}
        </div>
      ) : null}
      {products.length > 0 ? (
        <div className="mb-1">
          <p className="px-2 py-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--tj-text-muted)" }}>المنتجات</p>
          {products.map((p) => (
            <button key={p.id} type="button" className="tj-tap flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-start text-sm hover:bg-[var(--tj-surface)]" onClick={() => go(`/app/stores/${storeId}/products?product=${p.id}`)}>
              <span className="truncate font-semibold">{p.name}</span>
              <span className="shrink-0 text-xs font-bold tabular-nums">{fmtMoney(p.price)}</span>
            </button>
          ))}
        </div>
      ) : null}
      {pages.length > 0 ? (
        <div>
          <p className="px-2 py-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--tj-text-muted)" }}>الصفحات</p>
          {pages.map((p) => {
            const Icon = p.icon;
            return (
              <button key={p.slug} type="button" className="tj-tap flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-start text-sm font-semibold hover:bg-[var(--tj-surface)]" onClick={() => go(`/app/stores/${storeId}/${p.slug}`)}>
                <Icon size={16} aria-hidden="true" style={{ color: "var(--tj-text-secondary)" }} />
                {p.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      <div ref={ref} className="relative hidden flex-1 md:block md:max-w-md">
        {input}
        {open && (q.length > 0 || loading) ? (
          <div className="absolute inset-x-0 top-[calc(100%+6px)] z-50 max-h-[70vh] overflow-y-auto">{panel}</div>
        ) : null}
      </div>
      <span className="md:hidden">
        <button type="button" className="tj-icon-btn" aria-label="بحث عام" onClick={() => setMobileOpen(true)}>
          <Search size={18} aria-hidden="true" />
        </button>
      </span>
      {mobileOpen ? (
        <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 p-3 pt-16 md:hidden" onClick={() => setMobileOpen(false)}>
          <div ref={ref} className="relative w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            {input}
            {q.length > 0 || loading ? <div className="absolute inset-x-0 top-[calc(100%+6px)] z-10 max-h-[65vh] overflow-y-auto">{panel}</div> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

type Notice = { key: string; label: string; detail: string; to: string; tone: "warning" | "info" | "danger" };

export function NotificationsMenu() {
  const { storeId, can } = useStore();
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));

  async function load() {
    setLoading(true);
    const list: Notice[] = [];
    try {
      if (can("orders.read")) {
        const ov = await api<Overview>(`/api/v1/stores/${storeId}/orders/overview`);
        const newCount = ov.status_counts?.new ?? 0;
        if (newCount > 0) list.push({ key: "new", label: `${newCount} طلب جديد بانتظار المعالجة`, detail: "انتقل إلى تبويب «جديد» لتأكيدها أو إلغائها", to: `/app/stores/${storeId}/orders?status=new`, tone: "info" });
        if (ov.pending_shipments > 0) list.push({ key: "ship", label: `${ov.pending_shipments} شحنة معلّقة قيد التسليم`, detail: "تابع الشحنات مع شركة التوصيل", to: `/app/stores/${storeId}/orders?status=shipment_created`, tone: "warning" });
      }
      if (can("inventory.read")) {
        const stock = await api<StockRow[]>(`/api/v1/stores/${storeId}/inventory`).catch(() => []);
        const low = stock.filter((r) => r.available <= 5);
        if (low.length > 0) list.push({ key: "stock", label: `${low.length} منتج بمخزون منخفض`, detail: low.slice(0, 3).map((r) => `${r.product_name} (${r.available})`).join("، "), to: `/app/stores/${storeId}/inventory`, tone: "danger" });
      }
      if (can("returns.read")) {
        const ret = await api<ReturnRow[]>(`/api/v1/stores/${storeId}/returns`).catch(() => []);
        const pending = (Array.isArray(ret) ? ret : []).filter((r) => r.status === "requested" || r.status === "received").length;
        if (pending > 0) list.push({ key: "returns", label: `${pending} طلب مرتجع جديد`, detail: "راجع المرتجعات واتخذ القرار", to: `/app/stores/${storeId}/returns`, tone: "warning" });
      }
    } catch {
      /* keep whatever loaded */
    }
    setNotices(list);
    setLoading(false);
  }

  useEffect(() => {
    if (!open) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, storeId]);

  return (
    <div ref={ref} className="relative">
      <button type="button" className="tj-icon-btn relative" aria-label="الإشعارات" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Bell size={18} aria-hidden="true" />
        {notices.length > 0 ? <span className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-extrabold" style={{ background: "var(--tj-danger)", color: "#fff" }}>{notices.length}</span> : null}
      </button>
      {open ? (
        <div className="tj-card absolute end-0 top-[calc(100%+6px)] z-50 w-[320px] max-w-[90vw] p-2" style={{ boxShadow: "var(--tj-shadow-pop)", background: "var(--tj-card)" }} role="menu" aria-label="الإشعارات">
          <div className="flex items-center justify-between px-2 py-1.5">
            <p className="text-sm font-bold">الإشعارات</p>
            <button type="button" className="text-xs font-semibold" style={{ color: "var(--tj-accent)" }} onClick={() => void load()}>تحديث</button>
          </div>
          {loading ? (
            <div className="space-y-2 p-2">
              <div className="tj-skeleton h-10 w-full" />
              <div className="tj-skeleton h-10 w-full" />
            </div>
          ) : notices.length === 0 ? (
            <p className="px-2 py-5 text-center text-sm" style={{ color: "var(--tj-text-muted)" }}>لا توجد إشعارات حالياً</p>
          ) : (
            <ul className="space-y-1">
              {notices.map((n) => (
                <li key={n.key}>
                  <Link to={n.to} onClick={() => setOpen(false)} className="tj-tap flex items-start gap-2.5 rounded-xl px-2 py-2.5 hover:bg-[var(--tj-surface)]">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: n.tone === "danger" ? "var(--tj-danger-soft)" : n.tone === "warning" ? "var(--tj-warning-soft)" : "var(--tj-info-soft)", color: n.tone === "danger" ? "var(--tj-danger)" : n.tone === "warning" ? "var(--tj-warning)" : "var(--tj-info)" }}>
                      <AlertTriangle size={16} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{n.label}</span>
                      <span className="block truncate text-xs" style={{ color: "var(--tj-text-muted)" }}>{n.detail}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
