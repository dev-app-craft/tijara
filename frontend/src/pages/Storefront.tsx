import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Minus, PackagePlus, Plus, Search, ShoppingBag, ShoppingCart, Sparkles, Trash2, X } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { communesOf, loadCommunes, loadWilayas, type Commune, type Wilaya } from "../lib/geo";
import { getVisitorId, initTracking, trackEvent, type TrackingConfig } from "../lib/tracking";
import ConsentBanner from "../components/ConsentBanner";

type PublicProduct = {
  id: number; name: string; slug: string; kind: string; description?: string;
  price: string | null; compare_at_price?: string | null; hide_price?: boolean;
  category_id?: number | null; default_variant_id?: number | null;
  media?: { id: number; url: string; alt?: string | null; kind?: string }[];
};

type StoreData = {
  store: { id: number; name: string; slug: string; currency: string; tracking?: TrackingConfig | null };
  categories: { id: number; name: string; slug: string }[];
  products: PublicProduct[];
};

type PlacedOrder = { number: string; total: string };
type OrderResponse = { number: string; total: string; tracking_event_id?: string; currency?: string };

const emptyCheckout = {
  customer_name: "", phone: "", email: "", wilaya_code: "", commune_code: "", address: "", delivery_method: "home", customer_note: "",
};

type CartItem = { id: number; product_id: number; variant_id: number | null; name: string; quantity: number; unit_price: string; line_total: string };
type Cart = { token: string; status: string; subtotal: string; discount_total: string; total: string; items: CartItem[] };

function moneyLabel(currency: string) {
  return currency === "DZD" ? "دج" : currency;
}

function priceText(v: string | null | undefined) {
  if (v === null || v === undefined) return "";
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString("fr-DZ", { maximumFractionDigits: 2 }) : v;
}

export default function Storefront() {
  const { slug } = useParams();
  const { user, stores, memberships, loading: authLoading } = useAuth();
  const [data, setData] = useState<StoreData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<number | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [cartError, setCartError] = useState("");
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  const [form, setForm] = useState({ ...emptyCheckout });
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [communes, setCommunes] = useState<Commune[]>([]);

  const cartKey = `tj.cart.${slug}`;

  useEffect(() => {
    let alive = true;
    loadWilayas().then((w) => { if (alive) setWilayas(w); }).catch(() => {});
    loadCommunes().catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    setCommunes(form.wilaya_code ? communesOf(form.wilaya_code) : []);
  }, [form.wilaya_code]);

  const tracking = (data?.store.tracking ?? null) as TrackingConfig | null;
  const checkoutTracked = useRef(false);

  function openCheckout() {
    setCheckoutOpen(true);
    if (!slug || !cart || checkoutTracked.current) return;
    checkoutTracked.current = true;
    trackEvent(slug, tracking, "InitiateCheckout", {
      currency: data?.store.currency || "DZD",
      value: Number(cart.total) || 0,
      content_ids: cart.items.map((item) => item.product_id),
      num_items: cart.items.reduce((s, i) => s + i.quantity, 0),
    });
  }

  useEffect(() => {
    setLoading(true);
    setError("");
    setData(null);
    let alive = true;
    api<StoreData>(`/api/v1/storefront/${slug}`)
      .then((d) => {
        if (!alive || !slug) return;
        setData(d);
        const cfg = (d.store.tracking ?? null) as TrackingConfig | null;
        initTracking(slug, cfg);
        trackEvent(slug, cfg, "PageView", { content_name: d.store.name, currency: d.store.currency || "DZD" });
        trackEvent(slug, cfg, "ViewContent", { content_name: d.store.name, currency: d.store.currency || "DZD" });
      })
      .catch((e) => setError(errorMessage(e)))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [slug]);

  useEffect(() => {
    const token = localStorage.getItem(cartKey);
    if (!token || !slug) { setCart(null); return; }
    api<Cart>(`/api/v1/storefront/${slug}/carts/${token}`)
      .then((c) => setCart(c))
      .catch(() => { localStorage.removeItem(cartKey); setCart(null); });
  }, [slug, cartKey]);

  const storeId = data?.store.id;
  const role = useMemo(() => {
    if (!user || !storeId || !stores.some((s) => s.id === storeId)) return null;
    return memberships.find((m) => m.store === storeId)?.role ?? memberships.find((m) => m.store === null && stores.some((s) => s.id === storeId && s.merchant === m.merchant))?.role ?? null;
  }, [user, storeId, stores, memberships]);
  const isOwner = role === "owner";

  const categoriesInUse = useMemo(() => {
    if (!data) return [];
    const ids = new Set(data.products.map((p) => p.category_id).filter((x): x is number => typeof x === "number"));
    return data.categories.filter((c) => ids.has(c.id));
  }, [data]);

  const products = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.products.filter((p) => {
      if (category !== null && p.category_id !== category) return false;
      if (q && !`${p.name} ${p.description ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, query, category]);

  async function addToCart(p: PublicProduct) {
    if (!slug) return;
    setBusyId(p.id);
    setCartError("");
    try {
      let token = localStorage.getItem(cartKey) ?? cart?.token ?? "";
      if (!token) {
        const created = await api<Cart>(`/api/v1/storefront/${slug}/carts`, { method: "POST", json: {} });
        token = created.token;
        localStorage.setItem(cartKey, token);
      }
      const updated = await api<Cart>(`/api/v1/storefront/${slug}/carts/${token}/items`, {
        method: "POST",
        json: { product_id: p.id, variant_id: p.default_variant_id ?? null, quantity: 1 },
      });
      setCart(updated);
      trackEvent(slug, tracking, "AddToCart", { content_name: p.name, content_ids: [p.id], value: Number(p.price) || 0, currency: data?.store.currency || "DZD" });
      setCartOpen(true);
    } catch (e) {
      setCartError(errorMessage(e));
      setCartOpen(true);
    } finally {
      setBusyId(null);
    }
  }

  async function changeQty(item: CartItem, quantity: number) {
    if (!slug || !cart) return;
    setBusyId(item.id);
    setCartError("");
    try {
      const updated = await api<Cart>(`/api/v1/storefront/${slug}/carts/${cart.token}/items/${item.id}`, {
        method: quantity <= 0 ? "DELETE" : "PATCH",
        json: { quantity },
      });
      setCart(updated);
    } catch (e) {
      setCartError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function submitOrder(e: FormEvent) {
    e.preventDefault();
    if (!slug || !cart) return;
    setCartError("");
    setPlacing(true);
    try {
      const order = await api<OrderResponse>(`/api/v1/storefront/${slug}/checkout`, {
        method: "POST",
        json: { ...form, cart_token: cart.token, visitor_id: getVisitorId() },
      });
      setPlaced({ number: order.number, total: order.total });
      trackEvent(slug, tracking, "OrderCreated", {
        content_name: data?.store.name || "",
        content_ids: cart.items.map((item) => item.product_id),
        num_items: cart.items.reduce((s, i) => s + i.quantity, 0),
        value: Number(order.total) || 0,
        currency: order.currency || data?.store.currency || "DZD",
        order_id: order.number,
      }, { eventId: order.tracking_event_id });
      checkoutTracked.current = false;
      localStorage.removeItem(cartKey);
      setCart(null);
      setCheckoutOpen(false);
      setForm({ ...emptyCheckout });
    } catch (err) {
      setCartError(errorMessage(err));
    } finally {
      setPlacing(false);
    }
  }

  const count = cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;
  const unit = data ? moneyLabel(data.store.currency) : "دج";

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F8FAFC] px-4 text-center" dir="rtl">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#4338CA]"><ShoppingBag size={22} aria-hidden="true" /></span>
        <p className="text-sm font-semibold text-[#334155]">{error}</p>
        <Link to="/" className="text-sm font-bold text-[#4338CA]">العودة للرئيسية</Link>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="min-h-screen bg-[#F8FAFC]" dir="rtl" aria-busy="true" aria-label="جارٍ التحميل">
        <div className="h-16 border-b border-[#E2E8F0] bg-white" />
        <div className="mx-auto max-w-6xl px-4 py-8">
          <div className="h-44 rounded-3xl bg-[#E2E8F0]" />
          <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-56 rounded-2xl bg-[#E2E8F0]" />)}
          </div>
        </div>
      </div>
    );
  }

  const empty = data.products.length === 0;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]" dir="rtl">
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <Link to={`/s/${slug}`} className="flex min-w-0 shrink-0 items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4338CA] text-white"><ShoppingBag size={17} aria-hidden="true" /></span>
            <span className="max-w-[38vw] truncate text-base font-extrabold text-black sm:max-w-none">{data.store.name}</span>
          </Link>
          {!empty ? (
            <label className="relative ms-auto hidden min-w-0 flex-1 sm:block sm:max-w-xs">
              <span className="sr-only">البحث في المنتجات</span>
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث عن منتج…" className="h-10 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] pe-9 ps-3 text-sm outline-none focus:border-[#4F46E5]" />
            </label>
          ) : null}
          <button type="button" onClick={() => setCartOpen(true)} className="relative ms-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] sm:ms-0" aria-label={`السلة (${count})`}>
            <ShoppingCart size={18} aria-hidden="true" />
            {count > 0 ? <span className="absolute -end-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#4338CA] px-1 text-[10px] font-bold text-white tabular-nums">{count}</span> : null}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        {empty ? (
          <section className="mx-auto mt-4 max-w-2xl rounded-3xl border border-[#E2E8F0] bg-white px-6 py-12 text-center sm:px-10" aria-labelledby="empty-title">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#4338CA]"><ShoppingBag size={24} aria-hidden="true" /></span>
            <h1 id="empty-title" className="mt-5 text-2xl font-extrabold tracking-tight text-[#0F172A]">
              {isOwner ? "متجرك جاهز، بانتظار أول منتج" : "المتجر قيد الإعداد"}
            </h1>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#475569]">
              {isOwner
                ? "أضف أول منتج ليظهر لزوار متجرك، ويمكنك بعدها تخصيص الهوية والألوان من Funnel Studio."
                : "هذا المتجر لم ينشر منتجاته بعد. عد قريباً لاكتشاف ما سيقدمه."}
            </p>
            {!authLoading && isOwner ? (
              <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
                <Link to={`/app/stores/${data.store.id}/products`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#4338CA] px-5 text-sm font-bold text-white hover:bg-[#3730A3]">
                  <PackagePlus size={17} aria-hidden="true" /> إضافة أول منتج
                </Link>
                <Link to={`/app/stores/${data.store.id}/studio`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-5 text-sm font-bold text-[#4338CA] hover:bg-[#F8FAFC]">
                  <Sparkles size={17} aria-hidden="true" /> تخصيص المتجر في Funnel Studio
                </Link>
              </div>
            ) : null}
          </section>
        ) : (
          <>
            <section className="relative overflow-hidden rounded-3xl px-6 py-10 text-white sm:px-10 sm:py-14" style={{ backgroundColor: "#1E1B4B" }} aria-labelledby="hero-title">
              <div aria-hidden="true" className="pointer-events-none absolute -end-24 -top-24 h-72 w-72 rounded-full" style={{ background: "radial-gradient(circle, rgba(255,255,255,0.09), transparent 65%)" }} />
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#C7D2FE]">متجر جزائري</p>
              <h1 id="hero-title" className="mt-2 max-w-xl text-3xl font-extrabold leading-tight sm:text-4xl">{data.store.name}</h1>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-[#E0E7FF]">تصفّح منتجاتنا وأضفها إلى السلة. الدفع عند الاستلام متاح، والتوصيل متاح حسب تغطية شركة الشحن.</p>
              <a href="#products" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-[#4338CA] hover:bg-[#EEF2FF]">
                تصفّح المنتجات <ArrowRight size={16} className="rotate-180" aria-hidden="true" />
              </a>
            </section>

            <div id="products" className="mt-8">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-lg font-extrabold text-[#0F172A]">المنتجات <span className="text-sm font-semibold text-[#64748B] tabular-nums">({products.length})</span></h2>
                <label className="relative block sm:hidden">
                  <span className="sr-only">البحث في المنتجات</span>
                  <Search size={15} aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث عن منتج…" className="h-10 w-full rounded-xl border border-[#E2E8F0] bg-white pe-9 ps-3 text-sm outline-none focus:border-[#4F46E5]" />
                </label>
              </div>
              {categoriesInUse.length > 0 ? (
                <div className="tj-scroll mt-3 flex gap-2 overflow-x-auto pb-1">
                  <button type="button" onClick={() => setCategory(null)} className={`min-h-9 shrink-0 rounded-full px-4 text-xs font-bold ${category === null ? "bg-[#4338CA] text-white" : "border border-[#E2E8F0] bg-white text-[#475569]"}`}>الكل</button>
                  {categoriesInUse.map((c) => (
                    <button key={c.id} type="button" onClick={() => setCategory(c.id)} className={`min-h-9 shrink-0 rounded-full px-4 text-xs font-bold ${category === c.id ? "bg-[#4338CA] text-white" : "border border-[#E2E8F0] bg-white text-[#475569]"}`}>{c.name}</button>
                  ))}
                </div>
              ) : null}

              {products.length === 0 ? (
                <div className="mt-6 rounded-2xl border border-dashed border-[#E2E8F0] bg-white px-6 py-12 text-center">
                  <p className="text-sm font-semibold text-[#334155]">لا توجد نتائج مطابقة</p>
                  <button type="button" onClick={() => { setQuery(""); setCategory(null); }} className="mt-3 text-sm font-bold text-[#4338CA]">مسح البحث</button>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                  {products.map((p) => (
                    <article key={p.id} className="group flex flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white transition-shadow hover:shadow-[0_10px_30px_-12px_rgba(15,23,42,0.18)]">
                      <div className="relative aspect-square overflow-hidden bg-[#F1F5F9]">
                        {p.media?.[0]?.url && p.media[0].kind === "video" ? (
                          <video src={p.media[0].url} aria-label={p.media[0].alt || p.name} className="h-full w-full object-cover" muted loop playsInline controls preload="metadata" />
                        ) : p.media?.[0]?.url ? (
                          <img src={p.media[0].url} alt={p.media[0].alt || p.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#94A3B8]"><ShoppingBag size={28} aria-hidden="true" /></div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col p-3.5">
                        <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-bold leading-snug text-[#0F172A]">{p.name}</h3>
                        <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                          {p.hide_price || p.price === null ? (
                            <span className="text-xs font-semibold text-[#64748B]">السعر عند الطلب</span>
                          ) : (
                            <>
                              <span className="text-base font-extrabold tabular-nums text-[#4338CA]">{priceText(p.price)} <span className="text-xs font-bold">{unit}</span></span>
                              {p.compare_at_price && Number(p.compare_at_price) > Number(p.price) ? <span className="text-xs font-semibold tabular-nums text-[#94A3B8] line-through">{priceText(p.compare_at_price)} {unit}</span> : null}
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => void addToCart(p)}
                          className="mt-3 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#4338CA] px-3 text-xs font-bold text-white hover:bg-[#3730A3] disabled:opacity-60"
                        >
                          <ShoppingCart size={14} aria-hidden="true" /> {busyId === p.id ? "جارٍ الإضافة…" : "أضف إلى السلة"}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      <footer className="mt-10 border-t border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-[#64748B] sm:flex-row">
          <span className="font-bold text-black">{data.store.name}</span>
          <span>التوصيل متاح حسب تغطية شركة الشحن · الدفع عند الاستلام</span>
          <span className="inline-flex items-center gap-1.5 font-semibold">مدعوم بـ <span className="font-extrabold text-[#4338CA]">Tijara.dz</span></span>
        </div>
      </footer>

      {cartOpen ? (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/45" onMouseDown={(e) => { if (e.target === e.currentTarget) setCartOpen(false); }}>
          <aside role="dialog" aria-modal="true" aria-label="سلة المشتريات" className="absolute inset-y-0 end-0 flex w-[340px] max-w-[92vw] flex-col bg-white shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-[#E2E8F0] px-4">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]"><ShoppingCart size={17} aria-hidden="true" /> سلة المشتريات</h2>
              <button type="button" onClick={() => setCartOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2E8F0] text-[#334155]" aria-label="إغلاق"><X size={17} aria-hidden="true" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {cartError ? <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-[#B91C1C]">{cartError}</p> : null}
              {!cart || cart.items.length === 0 ? (
                <div className="py-10 text-center">
                  <ShoppingCart size={28} aria-hidden="true" className="mx-auto text-[#94A3B8]" />
                  <p className="mt-3 text-sm font-semibold text-[#334155]">سلتك فارغة</p>
                  <p className="mt-1 text-xs text-[#64748B]">أضف منتجات من المتجر لتظهر هنا.</p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {cart.items.map((item) => (
                    <li key={item.id} className="rounded-xl border border-[#E2E8F0] p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold leading-snug text-[#0F172A]">{item.name}</p>
                        <button type="button" disabled={busyId === item.id} onClick={() => void changeQty(item, 0)} className="text-[#94A3B8] hover:text-[#DC2626]" aria-label={`حذف ${item.name}`}><Trash2 size={15} aria-hidden="true" /></button>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="inline-flex items-center rounded-lg border border-[#E2E8F0]">
                          <button type="button" disabled={busyId === item.id} onClick={() => void changeQty(item, item.quantity - 1)} className="flex h-8 w-8 items-center justify-center text-[#334155]" aria-label="تقليل الكمية"><Minus size={13} aria-hidden="true" /></button>
                          <span className="w-8 text-center text-xs font-bold tabular-nums text-[#0F172A]">{item.quantity}</span>
                          <button type="button" disabled={busyId === item.id} onClick={() => void changeQty(item, item.quantity + 1)} className="flex h-8 w-8 items-center justify-center text-[#334155]" aria-label="زيادة الكمية"><Plus size={13} aria-hidden="true" /></button>
                        </div>
                        <span className="text-sm font-extrabold tabular-nums text-[#4338CA]">{priceText(item.line_total)} {unit}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {cart && cart.items.length > 0 ? (
              <div className="border-t border-[#E2E8F0] p-4">
                {!checkoutOpen ? (
                  <>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-[#475569]">المجموع الفرعي</span>
                      <span className="text-lg font-extrabold tabular-nums text-[#0F172A]">{priceText(cart.subtotal)} {unit}</span>
                    </div>
                    <button type="button" onClick={openCheckout} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#4338CA] px-4 text-sm font-extrabold text-white hover:bg-[#3730A3]">
                      <ShoppingBag size={16} aria-hidden="true" /> إتمام الطلب
                    </button>
                  </>
                ) : (
                  <form onSubmit={submitOrder} className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-[#0F172A]">بيانات التوصيل</h3>
                      <button type="button" onClick={() => setCheckoutOpen(false)} className="text-xs font-bold text-[#4338CA]">رجوع</button>
                    </div>
                    <input required value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} placeholder="الاسم الكامل" className="h-10 w-full rounded-xl border border-[#E2E8F0] px-3 text-sm outline-none focus:border-[#4338CA]" />
                    <input required inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="رقم الهاتف" dir="ltr" className="h-10 w-full rounded-xl border border-[#E2E8F0] px-3 text-sm outline-none focus:border-[#4338CA]" />
                    <select required aria-label="الولاية" value={form.wilaya_code} onChange={(e) => setForm({ ...form, wilaya_code: e.target.value, commune_code: "" })} className="h-10 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 text-sm outline-none focus:border-[#4338CA]">
                      <option value="">اختر الولاية</option>
                      {wilayas.map((w) => <option key={w.code} value={w.code}>{w.name_ar}</option>)}
                    </select>
                    <select required aria-label="البلدية" value={form.commune_code} disabled={!form.wilaya_code} onChange={(e) => setForm({ ...form, commune_code: e.target.value })} className="h-10 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 text-sm outline-none focus:border-[#4338CA] disabled:opacity-60">
                      <option value="">اختر البلدية</option>
                      {communes.map((c) => <option key={c.code} value={c.code}>{c.name_ar}</option>)}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setForm({ ...form, delivery_method: "home" })} className={`min-h-10 rounded-xl border px-2 text-xs font-bold ${form.delivery_method === "home" ? "border-[#4338CA] bg-[#EEF2FF] text-[#3730A3]" : "border-[#E2E8F0] text-[#475569]"}`}>إلى المنزل</button>
                      <button type="button" onClick={() => setForm({ ...form, delivery_method: "stopdesk" })} className={`min-h-10 rounded-xl border px-2 text-xs font-bold ${form.delivery_method === "stopdesk" ? "border-[#4338CA] bg-[#EEF2FF] text-[#3730A3]" : "border-[#E2E8F0] text-[#475569]"}`}>إلى المكتب</button>
                    </div>
                    {form.delivery_method === "home" ? (
                      <input required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="العنوان الكامل" className="h-10 w-full rounded-xl border border-[#E2E8F0] px-3 text-sm outline-none focus:border-[#4338CA]" />
                    ) : null}
                    <textarea value={form.customer_note} onChange={(e) => setForm({ ...form, customer_note: e.target.value })} placeholder="ملاحظة (اختياري)" rows={2} className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm outline-none focus:border-[#4338CA]" />
                    <button type="submit" disabled={placing} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#4338CA] px-4 text-sm font-extrabold text-white hover:bg-[#3730A3] disabled:opacity-60">
                      {placing ? "جارٍ إرسال الطلب…" : "تأكيد الطلب (الدفع عند الاستلام)"}
                    </button>
                  </form>
                )}
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}

      {placed ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0F172A]/45 p-4">
          <div role="dialog" aria-modal="true" aria-label="تم استلام الطلب" className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
            <CheckCircle2 size={40} aria-hidden="true" className="mx-auto text-[#16A34A]" />
            <h2 className="mt-3 text-lg font-extrabold text-[#0F172A]">تم استلام طلبك</h2>
            <p className="mt-1 text-sm text-[#475569]">رقم الطلب: <span dir="ltr" className="font-bold">{placed.number}</span></p>
            <p className="mt-1 text-sm text-[#475569]">المجموع: <span className="font-extrabold">{priceText(placed.total)} {unit}</span></p>
            <p className="mt-2 text-xs text-[#64748B]">سنتصل بك لتأكيد الطلب.</p>
            <button type="button" onClick={() => setPlaced(null)} className="mt-4 inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-[#4338CA] px-4 text-sm font-extrabold text-white hover:bg-[#3730A3]">حسناً</button>
          </div>
        </div>
      ) : null}

      <ConsentBanner
        slug={slug ?? ""}
        config={tracking}
        onSaved={() => {
          if (!slug || !data) return;
          trackEvent(slug, tracking, "PageView", { content_name: data.store.name, currency: data.store.currency || "DZD" }, { eventId: `${slug}-pageview-${data.store.id}-consent` });
          trackEvent(slug, tracking, "ViewContent", { content_name: data.store.name, currency: data.store.currency || "DZD" }, { eventId: `${slug}-viewcontent-${data.store.id}-consent` });
        }}
      />
    </div>
  );
}
