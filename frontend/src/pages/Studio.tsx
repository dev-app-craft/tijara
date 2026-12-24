import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import {
  ArrowRight, CheckCircle2, Copy, Eye, Globe, Info, LayoutTemplate, Link2, Palette, Pencil, Plus,
  RefreshCw, RotateCcw, Search, ShoppingBag, Trash2, TrendingUp,
} from "lucide-react";
import { api, errorMessage } from "../lib/api";
import FunnelBuilder from "../components/FunnelBuilder";
import {
  DEFAULT_THEME, THEME_FONTS, THEME_RADII, isHexColor, normalizeTheme, type ThemeConfig, type ThemeRadius,
} from "../lib/funnelTheme";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, Toggle, useToast } from "../components/ui";
import StorefrontDesign from "./StorefrontDesign";

function WipBadge({ label = "قيد التطوير" }: { label?: string }) {
  return <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: "#FEF3C7", color: "#92400E" }}>{label}</span>;
}

type ProductRef = { id: number; name: string; slug: string; price: string; image: string };
type Product = { id: number; name: string; price: string };
type Funnel = {
  id: number;
  store: number;
  store_slug: string;
  product: ProductRef | null;
  product_name: string;
  title: string;
  slug: string;
  status: "draft" | "published";
  sales_config: SalesConfig;
  page_config: PageConfig;
  theme_config?: Partial<ThemeConfig>;
  custom_css?: string;
  blocks: { id?: string; type: string; props: Record<string, unknown> }[];
  thank_you_blocks: { id?: string; type: string; props: Record<string, unknown> }[];
  visits_count: number;
  orders_count: number;
  confirmed_orders_count: number;
  conversion_rate: number;
  public_path: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

type Offer = {
  title: string;
  quantity: number;
  price: number | string | null;
  compare_at_price: number | string | null;
  badge: string;
  free_shipping: boolean;
  is_default: boolean;
  note: string;
};

type SalesConfig = {
  pricing?: { mode?: "product" | "custom"; price?: number | string | null; compare_at_price?: number | string | null; note?: string };
  offers?: Offer[];
  cross_sell_product_id?: number | null;
  exit_intent?: { enabled?: boolean; title?: string; body?: string; offer_text?: string; coupon_code?: string; discount_percent?: number | string | null };
  shipping?: { mode?: "store" | "custom"; cost?: number | string | null; free_threshold?: number | string | null; home_cost?: number | string | null; stopdesk_cost?: number | string | null; note?: string };
};

type PageConfig = {
  meta_pixel?: { id?: string };
  tiktok_pixel?: { id?: string };
  ga4?: { measurement_id?: string };
  google_sheets?: { enabled?: boolean; sheet_url?: string; webhook_url?: string };
  spam_protection?: { honeypot?: boolean; min_seconds?: number; rate_limit_per_minute?: number };
  seo?: { title?: string; description?: string; og_image?: string };
};

const EMPTY_SALES: SalesConfig = {
  pricing: { mode: "product", price: null, compare_at_price: null, note: "" },
  offers: [],
  cross_sell_product_id: null,
  exit_intent: { enabled: false, title: "", body: "", offer_text: "", coupon_code: "", discount_percent: null },
  shipping: { mode: "store", cost: null, free_threshold: null, home_cost: null, stopdesk_cost: null, note: "" },
};

const EMPTY_PAGE: PageConfig = {
  meta_pixel: { id: "" },
  tiktok_pixel: { id: "" },
  ga4: { measurement_id: "" },
  google_sheets: { enabled: false, sheet_url: "", webhook_url: "" },
  spam_protection: { honeypot: true, min_seconds: 2, rate_limit_per_minute: 30 },
  seo: { title: "", description: "", og_image: "" },
};

function normalizeSales(raw: SalesConfig | undefined): Required<SalesConfig> {
  const base = EMPTY_SALES as Required<SalesConfig>;
  return {
    pricing: { ...base.pricing, ...(raw?.pricing || {}) },
    offers: (raw?.offers || []).map((o) => ({
      title: o.title || "", quantity: o.quantity || 1, price: o.price ?? "", compare_at_price: o.compare_at_price ?? "",
      badge: o.badge || "", free_shipping: Boolean(o.free_shipping), is_default: Boolean(o.is_default), note: o.note || "",
    })),
    cross_sell_product_id: raw?.cross_sell_product_id ?? null,
    exit_intent: { ...base.exit_intent, ...(raw?.exit_intent || {}) },
    shipping: { ...base.shipping, ...(raw?.shipping || {}) },
  };
}

function normalizePage(raw: PageConfig | undefined): Required<PageConfig> & Record<string, any> {
  const base = EMPTY_PAGE as Required<PageConfig>;
  return {
    meta_pixel: { ...base.meta_pixel, ...(raw?.meta_pixel || {}) },
    tiktok_pixel: { ...base.tiktok_pixel, ...(raw?.tiktok_pixel || {}) },
    ga4: { ...base.ga4, ...(raw?.ga4 || {}) },
    google_sheets: { ...base.google_sheets, ...(raw?.google_sheets || {}) },
    spam_protection: { ...base.spam_protection, ...(raw?.spam_protection || {}) },
    seo: { ...base.seo, ...(raw?.seo || {}) },
  };
}

function numOrNull(v: number | string | null | undefined) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function productImageFrom(f: Funnel) {
  return f.product?.image || "";
}

function formatPrice(value: string | number | null | undefined, currency: string) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${n.toLocaleString("fr-DZ")} ${currency}`;
}

export default function Studio() {
  const { storeId } = useParams();
  const { stores } = useAuth();
  return <StudioInner key={storeId} storeId={Number(storeId)} storeSlug={stores.find((s) => s.id === Number(storeId))?.slug || ""} />;
}

function StudioInner({ storeId, storeSlug }: { storeId: number; storeSlug: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const [section, setSection] = useState<"funnels" | "design">("funnels");
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newProduct, setNewProduct] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Funnel | null>(null);
  const [deleting, setDeleting] = useState(false);

  const base = `/api/v1/stores/${storeId}/funnels`;

  const loadFunnels = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<Funnel[]>(base);
      setFunnels(Array.isArray(data) ? data : []);
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    void loadFunnels();
    api<any>(`/api/v1/stores/${storeId}/products`).then((r) => setProducts(Array.isArray(r) ? r : r.results || [])).catch(() => setProducts([]));
  }, [loadFunnels, storeId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return funnels.filter((f) => {
      if (statusFilter !== "all" && f.status !== statusFilter) return false;
      if (!q) return true;
      return (f.title || "").toLowerCase().includes(q) || (f.slug || "").toLowerCase().includes(q) || (f.product_name || "").toLowerCase().includes(q);
    });
  }, [funnels, search, statusFilter]);

  const counts = useMemo(() => ({
    all: funnels.length,
    published: funnels.filter((f) => f.status === "published").length,
    draft: funnels.filter((f) => f.status === "draft").length,
  }), [funnels]);

  function openCreate() {
    setNewTitle("");
    setNewSlug("");
    setNewProduct("");
    setCreateError("");
    setCreateOpen(true);
  }

  async function submitCreate() {
    if (!newTitle.trim()) {
      setCreateError("العنوان مطلوب.");
      return;
    }
    setCreating(true);
    setCreateError("");
    try {
      const created = await api<Funnel>(base, {
        method: "POST",
        json: { title: newTitle.trim(), slug: newSlug.trim() || undefined, product: newProduct ? Number(newProduct) : null },
      });
      setFunnels((prev) => [created, ...prev]);
      setCreateOpen(false);
      toast.push("success", "تم إنشاء الفانل.");
      setEditingId(created.id);
    } catch (e) {
      setCreateError(errorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  async function deleteFunnel() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`${base}/${deleteTarget.id}`, { method: "DELETE" });
      setFunnels((prev) => prev.filter((f) => f.id !== deleteTarget.id));
      toast.push("success", "تم حذف الفانل.");
      setDeleteTarget(null);
    } catch (e) {
      toast.push("error", errorMessage(e));
    } finally {
      setDeleting(false);
    }
  }

  async function copyLink(f: Funnel) {
    const url = `${window.location.origin}/s/${f.store_slug || storeSlug}/p/${f.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.push("success", "تم نسخ رابط الفانل.");
    } catch {
      toast.push("error", "تعذّر النسخ؛ انسخ الرابط يدوياً: " + url);
    }
  }

  const editing = editingId ? funnels.find((f) => f.id === editingId) || null : null;

  if (section === "design") {
    return (
      <div>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button size="sm" icon={ArrowRight} onClick={() => setSection("funnels")}>العودة إلى الفانلات</Button>
          <span className="text-xs" style={{ color: "var(--tj-text-muted)" }}>تصميم المتجر والصفحات والنطاقات</span>
        </div>
        <StorefrontDesign />
      </div>
    );
  }

  if (editing) {
    return (
      <FunnelEditor
        funnel={editing}
        products={products}
        storeSlug={storeSlug || editing.store_slug}
        onBack={() => setEditingId(null)}
        onUpdated={(f) => {
          setFunnels((prev) => prev.map((item) => (item.id === f.id ? f : item)));
        }}
        onRefresh={loadFunnels}
      />
    );
  }

  return (
    <div>
      <PageHeader
        title="Funnel Studio"
        subtitle="قوائم فانلات مخصّصة لكل منتج مع الزيارات والطلبات ونسبة التحويل الحقيقية."
        actions={(
          <>
            <Button icon={LayoutTemplate} onClick={() => setSection("design")}>تصميم المتجر</Button>
            <Button icon={RefreshCw} onClick={() => void loadFunnels()} aria-label="تحديث القائمة" />
            <Button variant="primary" icon={Plus} onClick={openCreate}>إضافة فانل</Button>
          </>
        )}
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card padded={false} className="p-4">
          <p className="text-xs font-semibold" style={{ color: "var(--tj-text-muted)" }}>إجمالي الفانلات</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums" style={{ color: "var(--tj-text)" }}>{counts.all}</p>
        </Card>
        <Card padded={false} className="p-4">
          <p className="text-xs font-semibold" style={{ color: "var(--tj-text-muted)" }}>منشورة</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums" style={{ color: "var(--tj-success)" }}>{counts.published}</p>
        </Card>
        <Card padded={false} className="p-4">
          <p className="text-xs font-semibold" style={{ color: "var(--tj-text-muted)" }}>مسودات</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums" style={{ color: "var(--tj-warning)" }}>{counts.draft}</p>
        </Card>
      </div>

      <div className="tj-card mb-4 flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search size={16} className="pointer-events-none absolute top-1/2 -translate-y-1/2" style={{ insetInlineStart: 12, color: "var(--tj-text-muted)" }} aria-hidden="true" />
          <input
            className="tj-input min-w-0 w-full ps-10"
            placeholder="ابحث بالعنوان أو الرابط أو المنتج…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="بحث في الفانلات"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {([["all", "الكل"], ["published", "منشور"], ["draft", "مسودة"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatusFilter(value)}
              className="tj-btn tj-btn-sm"
              style={statusFilter === value ? { background: "var(--tj-accent-soft)", color: "var(--tj-accent)", borderColor: "var(--tj-accent)" } : undefined}
            >
              {label}
              <span className="ms-1 text-xs opacity-70">{counts[value]}</span>
            </button>
          ))}
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={() => void loadFunnels()} /> : null}

      {loading ? (
        <Card><SkeletonRows rows={5} cols={6} /></Card>
      ) : filtered.length === 0 && !error ? (
        <Card>
          <EmptyState
            icon={LayoutTemplate}
            title={funnels.length === 0 ? "لا توجد فانلات بعد" : "لا توجد نتائج"}
            body={funnels.length === 0 ? "أنشئ أول فانل لمنتج وابدأ بجمع الزيارات والطلبات." : "جرّب تغيير البحث أو الفلتر."}
            action={funnels.length === 0 ? <Button variant="primary" icon={Plus} onClick={openCreate}>إضافة فانل</Button> : undefined}
          />
        </Card>
      ) : (
        <>
          <div className="hidden md:block">
            <TableWrap>
              <table className="w-full min-w-[900px] text-sm">
                <thead>
                  <tr className="text-start text-xs font-semibold" style={{ color: "var(--tj-text-muted)" }}>
                    <th className="px-3 py-3 text-start">الفانل</th>
                    <th className="px-3 py-3 text-start">المنتج</th>
                    <th className="px-3 py-3 text-start">السعر</th>
                    <th className="px-3 py-3 text-start">الزيارات</th>
                    <th className="px-3 py-3 text-start">الطلبات / التحويل</th>
                    <th className="px-3 py-3 text-start">تم التأكيد</th>
                    <th className="px-3 py-3 text-end">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((f) => (
                    <tr key={f.id} className="border-t" style={{ borderColor: "var(--tj-border)" }}>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          {productImageFrom(f) ? (
                            <img src={productImageFrom(f)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" style={{ border: "1px solid var(--tj-border)" }} />
                          ) : (
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}>
                              <LayoutTemplate size={18} aria-hidden="true" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <button type="button" className="block max-w-[220px] truncate text-start font-semibold hover:underline" style={{ color: "var(--tj-text)" }} onClick={() => setEditingId(f.id)}>
                              {f.title}
                            </button>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <span className="truncate text-xs" dir="ltr" style={{ color: "var(--tj-text-muted)", maxWidth: 190 }}>/{f.slug}</span>
                              <StatusBadge status={f.status} label={f.status === "published" ? "منشور" : "مسودة"} />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="block max-w-[160px] truncate" style={{ color: "var(--tj-text-secondary)" }}>{f.product_name || "—"}</span>
                      </td>
                      <td className="px-3 py-3 tabular-nums" style={{ color: "var(--tj-text)" }}>{formatPrice(f.product?.price, "دج")}</td>
                      <td className="px-3 py-3 tabular-nums" style={{ color: "var(--tj-text)" }}>{f.visits_count}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums font-semibold" style={{ color: "var(--tj-text)" }}>{f.orders_count}</span>
                          <Badge tone={f.conversion_rate > 0 ? "info" : "neutral"}>{f.conversion_rate}%</Badge>
                        </div>
                      </td>
                      <td className="px-3 py-3 tabular-nums" style={{ color: f.confirmed_orders_count > 0 ? "var(--tj-success)" : "var(--tj-text-muted)" }}>{f.confirmed_orders_count}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditingId(f.id)} aria-label="تعديل">تعديل</Button>
                          <Button size="sm" variant="ghost" icon={Eye} onClick={() => window.open(`/s/${f.store_slug || storeSlug}/p/${f.slug}?preview=1`, "_blank", "noopener")} aria-label="معاينة الصفحة" />
                          <Button size="sm" variant="ghost" icon={Copy} onClick={() => void copyLink(f)} aria-label="نسخ الرابط" />
                          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setDeleteTarget(f)} aria-label="حذف" />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>

          <div className="grid gap-3 md:hidden">
            {filtered.map((f) => (
              <Card key={f.id} className="min-w-0">
                <div className="flex items-start gap-3">
                  {productImageFrom(f) ? (
                    <img src={productImageFrom(f)} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" style={{ border: "1px solid var(--tj-border)" }} />
                  ) : (
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}>
                      <LayoutTemplate size={20} aria-hidden="true" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" className="truncate text-start font-bold" style={{ color: "var(--tj-text)" }} onClick={() => setEditingId(f.id)}>{f.title}</button>
                      <StatusBadge status={f.status} label={f.status === "published" ? "منشور" : "مسودة"} />
                    </div>
                    <p className="truncate text-xs" dir="ltr" style={{ color: "var(--tj-text-muted)" }}>/{f.slug}</p>
                    <p className="mt-1 truncate text-xs" style={{ color: "var(--tj-text-secondary)" }}>{f.product_name || "بدون منتج"} · {formatPrice(f.product?.price, "دج")}</p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl p-2.5 text-center" style={{ background: "var(--tj-surface)" }}>
                  <div><p className="text-[11px]" style={{ color: "var(--tj-text-muted)" }}>الزيارات</p><p className="text-sm font-bold tabular-nums">{f.visits_count}</p></div>
                  <div><p className="text-[11px]" style={{ color: "var(--tj-text-muted)" }}>الطلبات</p><p className="text-sm font-bold tabular-nums">{f.orders_count} · {f.conversion_rate}%</p></div>
                  <div><p className="text-[11px]" style={{ color: "var(--tj-text-muted)" }}>تم التأكيد</p><p className="text-sm font-bold tabular-nums" style={{ color: "var(--tj-success)" }}>{f.confirmed_orders_count}</p></div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <Button size="sm" icon={Pencil} onClick={() => setEditingId(f.id)}>تعديل</Button>
                  <Button size="sm" icon={Eye} onClick={() => window.open(`/s/${f.store_slug || storeSlug}/p/${f.slug}?preview=1`, "_blank", "noopener")}>معاينة الصفحة</Button>
                  <Button size="sm" icon={Copy} onClick={() => void copyLink(f)}>نسخ الرابط</Button>
                  <Button size="sm" variant="danger" icon={Trash2} onClick={() => setDeleteTarget(f)}>حذف</Button>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="إضافة فانل جديد"
        size="sm"
        footer={<><Button onClick={() => setCreateOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={creating} onClick={() => void submitCreate()}>إنشاء وفتح المحرر</Button></>}
      >
        <div className="space-y-3">
          <Field label="المنتج" hint="اختياري؛ يمكن ربط الفانل بمنتج من المتجر.">
            <select className="tj-select w-full" value={newProduct} onChange={(e) => setNewProduct(e.target.value)}>
              <option value="">بدون منتج</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatPrice(p.price, "دج")}</option>)}
            </select>
          </Field>
          <Field label="عنوان الفانل" required>
            <input className="tj-input w-full" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="مثال: عرض الساعة الذكية" maxLength={200} />
          </Field>
          <Field label="الرابط (slug)" hint="اتركه فارغاً ليُولَّد تلقائياً من العنوان.">
            <input className="tj-input w-full" dir="ltr" value={newSlug} onChange={(e) => setNewSlug(e.target.value)} placeholder="watch-offer" maxLength={100} />
          </Field>
          {createError ? <p className="text-xs font-medium" style={{ color: "var(--tj-danger)" }}>{createError}</p> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void deleteFunnel()}
        title="حذف الفانل"
        body={deleteTarget ? `سيتم حذف «${deleteTarget.title}» نهائياً مع سجل زياراته.` : ""}
        confirmLabel="حذف"
        danger
        loading={deleting}
      />
    </div>
  );
}

const THEME_COLOR_FIELDS: { key: "primary_color" | "cta_color" | "bg_color" | "text_color"; label: string; hint: string }[] = [
  { key: "primary_color", label: "اللون الأساسي (الهوية)", hint: "العناوين، الأسعار والأيقونات." },
  { key: "cta_color", label: "لون أزرار الشراء", hint: "زر «اشتر الآن» والزر العائم." },
  { key: "bg_color", label: "خلفية الصفحة", hint: "عادةً الأبيض." },
  { key: "text_color", label: "لون النصوص", hint: "النصوص الأساسية." },
];

function FunnelEditor({
  funnel, products, storeSlug, onBack, onUpdated, onRefresh,
}: {
  funnel: Funnel;
  products: Product[];
  storeSlug: string;
  onBack: () => void;
  onUpdated: (f: Funnel) => void;
  onRefresh: () => Promise<void>;
}) {
  const toast = useToast();
  const [tab, setTab] = useState("info");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState(funnel.title);
  const [slug, setSlug] = useState(funnel.slug);
  const [productId, setProductId] = useState(funnel.product?.id ? String(funnel.product.id) : "");
  const [sales, setSales] = useState<Required<SalesConfig>>(() => normalizeSales(funnel.sales_config));
  const [pageConfig, setPageConfig] = useState(() => normalizePage(funnel.page_config));
  const [theme, setTheme] = useState<ThemeConfig>(() => normalizeTheme(funnel.theme_config));
  const [customCss, setCustomCss] = useState(funnel.custom_css || "");
  const [themeDirty, setThemeDirty] = useState(false);

  useEffect(() => {
    setTitle(funnel.title);
    setSlug(funnel.slug);
    setProductId(funnel.product?.id ? String(funnel.product.id) : "");
    setSales(normalizeSales(funnel.sales_config));
    setPageConfig(normalizePage(funnel.page_config));
  }, [funnel]);

  useEffect(() => {
    setTheme(normalizeTheme(funnel.theme_config));
    setCustomCss(funnel.custom_css || "");
    setThemeDirty(false);
  }, [funnel.id]);

  function updateTheme(patch: Partial<ThemeConfig>) {
    setTheme((prev) => ({ ...prev, ...patch }));
    setThemeDirty(true);
  }

  async function saveDesign() {
    const clean = normalizeTheme(theme);
    setTheme(clean);
    setThemeDirty(false);
    await patch({ theme_config: clean, custom_css: customCss }, "تم حفظ تصميم الصفحة.");
  }

  async function patch(payload: Record<string, unknown>, successText: string) {
    setSaving(true);
    setError("");
    try {
      const updated = await api<Funnel>(`/api/v1/stores/${funnel.store}/funnels/${funnel.id}`, { method: "PATCH", json: payload });
      onUpdated(updated);
      toast.push("success", successText);
    } catch (e) {
      setError(errorMessage(e));
      toast.push("error", errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function saveInfo() {
    await patch({ title: title.trim(), slug: slug.trim(), product: productId ? Number(productId) : null }, "تم حفظ معلومات الفانل.");
  }

  async function togglePublish() {
    const action = funnel.status === "published" ? "unpublish" : "publish";
    setSaving(true);
    setError("");
    try {
      const updated = await api<Funnel>(`/api/v1/stores/${funnel.store}/funnels/${funnel.id}/${action}`, { method: "POST", json: {} });
      onUpdated(updated);
      toast.push("success", action === "publish" ? "تم نشر الفانل." : "تم إلغاء النشر.");
      if (action === "publish") await onRefresh();
    } catch (e) {
      setError(errorMessage(e));
      toast.push("error", errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  function salesPayload(): SalesConfig {
    return {
      pricing: { mode: sales.pricing.mode || "product", price: numOrNull(sales.pricing.price), compare_at_price: numOrNull(sales.pricing.compare_at_price), note: sales.pricing.note || "" },
      offers: (sales.offers || []).map((o) => ({
        title: o.title || "", quantity: Number(o.quantity) || 1, price: numOrNull(o.price), compare_at_price: numOrNull(o.compare_at_price),
        badge: o.badge || "", free_shipping: Boolean(o.free_shipping), is_default: Boolean(o.is_default), note: o.note || "",
      })),
      cross_sell_product_id: sales.cross_sell_product_id ? Number(sales.cross_sell_product_id) : null,
      exit_intent: {
        enabled: Boolean(sales.exit_intent.enabled), title: sales.exit_intent.title || "", body: sales.exit_intent.body || "",
        offer_text: sales.exit_intent.offer_text || "", coupon_code: sales.exit_intent.coupon_code || "",
        discount_percent: numOrNull(sales.exit_intent.discount_percent),
      },
      shipping: {
        mode: sales.shipping.mode || "store", cost: numOrNull(sales.shipping.cost), free_threshold: numOrNull(sales.shipping.free_threshold),
        home_cost: numOrNull(sales.shipping.home_cost), stopdesk_cost: numOrNull(sales.shipping.stopdesk_cost), note: sales.shipping.note || "",
      },
    };
  }

  async function saveSales() {
    await patch({ sales_config: salesPayload() }, "تم حفظ إعدادات البيع.");
  }

  async function savePage() {
    const payload: PageConfig = {
      meta_pixel: { id: pageConfig.meta_pixel?.id || "" },
      tiktok_pixel: { id: pageConfig.tiktok_pixel?.id || "" },
      ga4: { measurement_id: pageConfig.ga4?.measurement_id || "" },
      google_sheets: {
        enabled: Boolean(pageConfig.google_sheets?.enabled), sheet_url: pageConfig.google_sheets?.sheet_url || "",
        webhook_url: pageConfig.google_sheets?.webhook_url || "",
      },
      spam_protection: {
        honeypot: pageConfig.spam_protection?.honeypot !== false,
        min_seconds: Number(pageConfig.spam_protection?.min_seconds || 0),
        rate_limit_per_minute: Number(pageConfig.spam_protection?.rate_limit_per_minute || 30),
      },
      seo: { title: pageConfig.seo?.title || "", description: pageConfig.seo?.description || "", og_image: pageConfig.seo?.og_image || "" },
    };
    await patch({ page_config: payload }, "تم حفظ الطلبات والصفحة.");
  }

  function updateOffer(index: number, patchObj: Partial<Offer>) {
    setSales((prev) => ({ ...prev, offers: prev.offers.map((o, i) => (i === index ? { ...o, ...patchObj } : o)) }));
  }

  function addOffer() {
    setSales((prev) => ({
      ...prev,
      offers: [...prev.offers, { title: "", quantity: prev.offers.length + 1, price: "", compare_at_price: "", badge: "", free_shipping: false, is_default: prev.offers.length === 0, note: "" }],
    }));
  }

  function removeOffer(index: number) {
    setSales((prev) => ({ ...prev, offers: prev.offers.filter((_, i) => i !== index) }));
  }

  const publicUrl = `${window.location.origin}/s/${storeSlug}/p/${funnel.slug}`;
  const editorTabs = [
    { id: "info", label: "معلومات" },
    { id: "sales", label: "البيع" },
    { id: "page", label: "الطلبات والصفحة" },
    { id: "design", label: "التصميم" },
    { id: "builder", label: "الباني والخطوات" },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="sm" icon={ArrowRight} onClick={onBack}>الفانلات</Button>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold sm:text-xl" style={{ color: "var(--tj-text)" }}>{funnel.title}</h1>
            <p className="truncate text-xs" dir="ltr" style={{ color: "var(--tj-text-muted)" }}>{publicUrl}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={funnel.status} label={funnel.status === "published" ? "منشور" : "مسودة"} />
          <Button
            icon={Eye}
            onClick={() => window.open(`/s/${storeSlug}/p/${funnel.slug}?preview=1`, "_blank", "noopener")}
          >معاينة الصفحة</Button>
          <Button variant={funnel.status === "published" ? "default" : "primary"} icon={Globe} loading={saving} onClick={() => void togglePublish()}>
            {funnel.status === "published" ? "إلغاء النشر" : "نشر الفانل"}
          </Button>
        </div>
      </div>

      {error ? <div className="mb-3 rounded-xl p-3 text-sm" style={{ background: "var(--tj-danger-soft)", color: "var(--tj-danger)" }}>{error}</div> : null}

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Card padded={false} className="p-3"><p className="text-[11px]" style={{ color: "var(--tj-text-muted)" }}>الزيارات</p><p className="text-lg font-extrabold tabular-nums">{funnel.visits_count}</p></Card>
        <Card padded={false} className="p-3"><p className="text-[11px]" style={{ color: "var(--tj-text-muted)" }}>الطلبات</p><p className="text-lg font-extrabold tabular-nums">{funnel.orders_count}</p></Card>
        <Card padded={false} className="p-3"><p className="text-[11px]" style={{ color: "var(--tj-text-muted)" }}>نسبة التحويل</p><p className="text-lg font-extrabold tabular-nums">{funnel.conversion_rate}%</p></Card>
        <Card padded={false} className="p-3"><p className="text-[11px]" style={{ color: "var(--tj-text-muted)" }}>تم التأكيد</p><p className="text-lg font-extrabold tabular-nums" style={{ color: "var(--tj-success)" }}>{funnel.confirmed_orders_count}</p></Card>
      </div>

      <div className="tj-scroll mb-4 flex gap-1 overflow-x-auto rounded-2xl p-1" style={{ background: "var(--tj-surface)", border: "1px solid var(--tj-border)" }} aria-label="تبويبات محرر الفانل">
        {editorTabs.map((item) => {
          const active = item.id === tab;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setTab(item.id)}
              className="tj-tap inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold"
              style={{ background: active ? "var(--tj-card)" : "transparent", color: active ? "var(--tj-accent)" : "var(--tj-text-secondary)", boxShadow: active ? "var(--tj-shadow-contact)" : "none" }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "info" ? (
        <Card>
          <div className="mb-4 flex items-center gap-2"><Info size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" /><h2 className="font-bold">معلومات الفانل</h2></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="عنوان الفانل" required>
              <input className="tj-input w-full" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </Field>
            <Field label="الرابط (slug)" hint="أحرف لاتينية وأرقام وشرطات فقط.">
              <input className="tj-input w-full" dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value)} maxLength={100} />
            </Field>
            <Field label="المنتج">
              <select className="tj-select w-full" value={productId} onChange={(e) => setProductId(e.target.value)}>
                <option value="">بدون منتج</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="الرابط العام" hint="يُستخدم بعد النشر فقط.">
              <div className="flex min-w-0 items-center gap-2">
                <input className="tj-input min-w-0 w-full" dir="ltr" readOnly value={`/s/${storeSlug}/p/${slug}`} />
                <Button size="sm" icon={Copy} onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/s/${storeSlug}/p/${slug}`).then(() => toast.push("success", "تم نسخ الرابط.")).catch(() => toast.push("error", "تعذّر النسخ."))} aria-label="نسخ الرابط" />
              </div>
            </Field>
          </div>
          <div className="mt-5 flex justify-end">
            <Button variant="primary" loading={saving} icon={CheckCircle2} onClick={() => void saveInfo()}>حفظ المعلومات</Button>
          </div>
        </Card>
      ) : null}

      {tab === "sales" ? (
        <div className="space-y-4">
          <Card>
            <div className="mb-4 flex items-center gap-2"><ShoppingBag size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" /><h2 className="font-bold">التسعير المخصّص</h2></div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="نمط السعر">
                <select className="tj-select w-full" value={sales.pricing.mode || "product"} onChange={(e) => setSales({ ...sales, pricing: { ...sales.pricing, mode: e.target.value as "product" | "custom" } })}>
                  <option value="product">سعر المنتج</option>
                  <option value="custom">سعر مخصّص للفانل</option>
                </select>
              </Field>
              <Field label="السعر (دج)">
                <input className="tj-input w-full" type="number" min="0" step="0.01" value={sales.pricing.price ?? ""} onChange={(e) => setSales({ ...sales, pricing: { ...sales.pricing, price: e.target.value } })} disabled={(sales.pricing.mode || "product") === "product"} />
              </Field>
              <Field label="السعر قبل الخصم (دج)">
                <input className="tj-input w-full" type="number" min="0" step="0.01" value={sales.pricing.compare_at_price ?? ""} onChange={(e) => setSales({ ...sales, pricing: { ...sales.pricing, compare_at_price: e.target.value } })} disabled={(sales.pricing.mode || "product") === "product"} />
              </Field>
            </div>
            <div className="mt-4">
              <Field label="ملاحظة التسعير">
                <input className="tj-input w-full" value={sales.pricing.note || ""} onChange={(e) => setSales({ ...sales, pricing: { ...sales.pricing, note: e.target.value } })} maxLength={240} />
              </Field>
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">العروض والباقات</h2>
              <Button size="sm" icon={Plus} onClick={addOffer}>إضافة عرض</Button>
            </div>
            {sales.offers.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--tj-text-muted)" }}>لا توجد عروض بعد؛ أضف باقة (1، 2، 3 قطع) مع سعر خاص.</p>
            ) : (
              <div className="space-y-3">
                {sales.offers.map((offer, index) => (
                  <div key={index} className="rounded-xl border p-3" style={{ borderColor: "var(--tj-border)" }}>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <Field label="عنوان العرض"><input className="tj-input w-full" value={offer.title} onChange={(e) => updateOffer(index, { title: e.target.value })} placeholder="2 قطع" /></Field>
                      <Field label="الكمية"><input className="tj-input w-full" type="number" min="1" value={offer.quantity} onChange={(e) => updateOffer(index, { quantity: Number(e.target.value) })} /></Field>
                      <Field label="السعر (دج)"><input className="tj-input w-full" type="number" min="0" step="0.01" value={offer.price ?? ""} onChange={(e) => updateOffer(index, { price: e.target.value })} /></Field>
                      <Field label="قبل الخصم (دج)"><input className="tj-input w-full" type="number" min="0" step="0.01" value={offer.compare_at_price ?? ""} onChange={(e) => updateOffer(index, { compare_at_price: e.target.value })} /></Field>
                      <Field label="الشارة"><input className="tj-input w-full" value={offer.badge} onChange={(e) => updateOffer(index, { badge: e.target.value })} placeholder="الأكثر طلباً" maxLength={40} /></Field>
                      <Field label="ملاحظة"><input className="tj-input w-full" value={offer.note} onChange={(e) => updateOffer(index, { note: e.target.value })} maxLength={240} /></Field>
                      <div className="flex items-center gap-4 pt-6">
                        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={offer.free_shipping} onChange={(e) => updateOffer(index, { free_shipping: e.target.checked })} />توصيل مجاني</label>
                        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={offer.is_default} onChange={(e) => updateOffer(index, { is_default: e.target.checked })} />افتراضي</label>
                      </div>
                      <div className="flex items-end">
                        <Button size="sm" variant="danger" icon={Trash2} onClick={() => removeOffer(index)}>حذف</Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 font-bold">البيع الإضافي والشحن وعرض المغادرة</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="منتج الكروس سيل (Cross-sell) — قيد التطوير" hint="يُحفظ الإعداد فقط حالياً ولا يُقترح على الزائر بعد.">
                <select className="tj-select w-full" value={sales.cross_sell_product_id ? String(sales.cross_sell_product_id) : ""} onChange={(e) => setSales({ ...sales, cross_sell_product_id: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">بدون</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="نمط الشحن">
                <select className="tj-select w-full" value={sales.shipping.mode || "store"} onChange={(e) => setSales({ ...sales, shipping: { ...sales.shipping, mode: e.target.value as "store" | "custom" } })}>
                  <option value="store">إعدادات المتجر</option>
                  <option value="custom">شحن مخصّص للفانل</option>
                </select>
              </Field>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-4">
              <Field label="تكلفة الشحن (دج)"><input className="tj-input w-full" type="number" min="0" step="0.01" value={sales.shipping.cost ?? ""} onChange={(e) => setSales({ ...sales, shipping: { ...sales.shipping, cost: e.target.value } })} disabled={sales.shipping.mode !== "custom"} /></Field>
              <Field label="شحن مجاني فوق (دج)"><input className="tj-input w-full" type="number" min="0" step="0.01" value={sales.shipping.free_threshold ?? ""} onChange={(e) => setSales({ ...sales, shipping: { ...sales.shipping, free_threshold: e.target.value } })} disabled={sales.shipping.mode !== "custom"} /></Field>
              <Field label="توصيل للمنزل (دج)"><input className="tj-input w-full" type="number" min="0" step="0.01" value={sales.shipping.home_cost ?? ""} onChange={(e) => setSales({ ...sales, shipping: { ...sales.shipping, home_cost: e.target.value } })} disabled={sales.shipping.mode !== "custom"} /></Field>
              <Field label="مكتب التوصيل (دج)"><input className="tj-input w-full" type="number" min="0" step="0.01" value={sales.shipping.stopdesk_cost ?? ""} onChange={(e) => setSales({ ...sales, shipping: { ...sales.shipping, stopdesk_cost: e.target.value } })} disabled={sales.shipping.mode !== "custom"} /></Field>
            </div>
            <div className="mt-4 rounded-xl p-3" style={{ background: "var(--tj-surface)" }}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold" style={{ color: "var(--tj-text)" }}>عرض عند مغادرة الصفحة (Exit-intent) <WipBadge /></p>
                  <p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>يُحفظ الإعداد فقط حالياً ولا تظهر النافذة للزائر بعد.</p>
                </div>
                <Toggle checked={Boolean(sales.exit_intent.enabled)} onChange={(v) => setSales({ ...sales, exit_intent: { ...sales.exit_intent, enabled: v } })} label="تفعيل عرض المغادرة" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="عنوان العرض"><input className="tj-input w-full" value={sales.exit_intent.title || ""} onChange={(e) => setSales({ ...sales, exit_intent: { ...sales.exit_intent, title: e.target.value } })} disabled={!sales.exit_intent.enabled} /></Field>
                <Field label="كود الخصم"><input className="tj-input w-full" dir="ltr" value={sales.exit_intent.coupon_code || ""} onChange={(e) => setSales({ ...sales, exit_intent: { ...sales.exit_intent, coupon_code: e.target.value } })} disabled={!sales.exit_intent.enabled} /></Field>
                <Field label="نسبة الخصم %"><input className="tj-input w-full" type="number" min="0" max="100" value={sales.exit_intent.discount_percent ?? ""} onChange={(e) => setSales({ ...sales, exit_intent: { ...sales.exit_intent, discount_percent: e.target.value } })} disabled={!sales.exit_intent.enabled} /></Field>
                <Field label="نص العرض"><input className="tj-input w-full" value={sales.exit_intent.offer_text || ""} onChange={(e) => setSales({ ...sales, exit_intent: { ...sales.exit_intent, offer_text: e.target.value } })} disabled={!sales.exit_intent.enabled} /></Field>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <Button variant="primary" loading={saving} icon={CheckCircle2} onClick={() => void saveSales()}>حفظ إعدادات البيع</Button>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "page" ? (
        <div className="space-y-4">
          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <TrendingUp size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" />
              <h2 className="font-bold">البكسلات والتتبّع</h2>
              <WipBadge />
            </div>
            <p className="-mt-2 mb-4 text-xs" style={{ color: "var(--tj-text-muted)" }}>تُحفظ المعرّفات فقط حالياً ولا تُحمّل سكربتات البكسل في صفحة الزائر بعد.</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Meta Pixel ID">
                <input className="tj-input w-full" dir="ltr" value={pageConfig.meta_pixel?.id || ""} onChange={(e) => setPageConfig({ ...pageConfig, meta_pixel: { id: e.target.value } })} placeholder="1234567890" />
              </Field>
              <Field label="TikTok Pixel ID">
                <input className="tj-input w-full" dir="ltr" value={pageConfig.tiktok_pixel?.id || ""} onChange={(e) => setPageConfig({ ...pageConfig, tiktok_pixel: { id: e.target.value } })} placeholder="CXXXXXXXX" />
              </Field>
              <Field label="GA4 Measurement ID">
                <input className="tj-input w-full" dir="ltr" value={pageConfig.ga4?.measurement_id || ""} onChange={(e) => setPageConfig({ ...pageConfig, ga4: { measurement_id: e.target.value } })} placeholder="G-XXXXXXX" />
              </Field>
            </div>
          </Card>

          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-2"><Link2 size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" /><h2 className="font-bold">Google Sheets وحماية الطلبات</h2></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border p-3" style={{ borderColor: "var(--tj-border)" }}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">ربط Google Sheets <WipBadge /></p>
                  <Toggle checked={Boolean(pageConfig.google_sheets?.enabled)} onChange={(v) => setPageConfig({ ...pageConfig, google_sheets: { ...pageConfig.google_sheets, enabled: v } })} label="تفعيل Google Sheets" />
                </div>
                <Field label="رابط جدول Google Sheets">
                  <input className="tj-input w-full" dir="ltr" value={pageConfig.google_sheets?.sheet_url || ""} onChange={(e) => setPageConfig({ ...pageConfig, google_sheets: { ...pageConfig.google_sheets, sheet_url: e.target.value } })} placeholder="https://docs.google.com/spreadsheets/..." disabled={!pageConfig.google_sheets?.enabled} />
                </Field>
                <div className="mt-3">
                  <Field label="رابط Webhook (اختياري)">
                    <input className="tj-input w-full" dir="ltr" value={pageConfig.google_sheets?.webhook_url || ""} onChange={(e) => setPageConfig({ ...pageConfig, google_sheets: { ...pageConfig.google_sheets, webhook_url: e.target.value } })} placeholder="https://..." disabled={!pageConfig.google_sheets?.enabled} />
                  </Field>
                </div>
              </div>
              <div className="rounded-xl border p-3" style={{ borderColor: "var(--tj-border)" }}>
                <p className="mb-1 text-sm font-semibold">الحماية من السبام</p>
                <p className="mb-3 text-[11px]" style={{ color: "var(--tj-text-muted)" }}>مفعّلة فعلياً: حقل الفخ، أقل مدة للإرسال، وحد الطلبات في الدقيقة.</p>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-sm">حقل الفخ (Honeypot)</span>
                  <Toggle checked={pageConfig.spam_protection?.honeypot !== false} onChange={(v) => setPageConfig({ ...pageConfig, spam_protection: { ...pageConfig.spam_protection, honeypot: v } })} label="حقل الفخ" />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="أقل مدة للطلب (ثانية)">
                    <input className="tj-input w-full" type="number" min="0" max="120" value={pageConfig.spam_protection?.min_seconds ?? 2} onChange={(e) => setPageConfig({ ...pageConfig, spam_protection: { ...pageConfig.spam_protection, min_seconds: Number(e.target.value) } })} />
                  </Field>
                  <Field label="حد الطلبات/دقيقة">
                    <input className="tj-input w-full" type="number" min="1" max="1000" value={pageConfig.spam_protection?.rate_limit_per_minute ?? 30} onChange={(e) => setPageConfig({ ...pageConfig, spam_protection: { ...pageConfig.spam_protection, rate_limit_per_minute: Number(e.target.value) } })} />
                  </Field>
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <div className="mb-4 flex items-center gap-2"><Search size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" /><h2 className="font-bold">تحسين محركات البحث (SEO)</h2></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="عنوان SEO">
                <input className="tj-input w-full" value={pageConfig.seo?.title || ""} onChange={(e) => setPageConfig({ ...pageConfig, seo: { ...pageConfig.seo, title: e.target.value } })} maxLength={160} />
              </Field>
              <Field label="صورة OG (رابط)">
                <input className="tj-input w-full" dir="ltr" value={pageConfig.seo?.og_image || ""} onChange={(e) => setPageConfig({ ...pageConfig, seo: { ...pageConfig.seo, og_image: e.target.value } })} placeholder="https://..." />
              </Field>
              <div className="sm:col-span-2">
                <Field label="وصف SEO">
                  <textarea className="tj-textarea w-full" rows={3} value={pageConfig.seo?.description || ""} onChange={(e) => setPageConfig({ ...pageConfig, seo: { ...pageConfig.seo, description: e.target.value } })} maxLength={320} />
                </Field>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <Button variant="primary" loading={saving} icon={CheckCircle2} onClick={() => void savePage()}>حفظ الطلبات والصفحة</Button>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "design" ? (
        <div className="space-y-4">
          <Card>
            <div className="mb-4 flex items-center gap-2"><Palette size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" /><h2 className="font-bold">هوية الصفحة</h2></div>
            <div className="grid gap-4 sm:grid-cols-2">
              {THEME_COLOR_FIELDS.map((f) => {
                const value = theme[f.key];
                const valid = isHexColor(value);
                return (
                  <Field key={f.key} label={f.label} hint={f.hint} error={valid ? undefined : "صيغة غير صحيحة — استخدم مثل #4338CA."}>
                    <div className="flex min-w-0 items-center gap-2">
                      <input
                        type="color"
                        aria-label={`${f.label} — منتقي اللون`}
                        className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-[color:var(--tj-border)] bg-transparent p-1"
                        value={valid ? value : "#000000"}
                        onChange={(e) => updateTheme({ [f.key]: e.target.value } as Partial<ThemeConfig>)}
                      />
                      <input
                        dir="ltr"
                        className="tj-input min-w-0 w-full font-mono text-xs"
                        value={value}
                        maxLength={7}
                        onChange={(e) => updateTheme({ [f.key]: e.target.value.trim() } as Partial<ThemeConfig>)}
                        placeholder="#4338CA"
                      />
                    </div>
                  </Field>
                );
              })}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="الخط العربي">
                <select className="tj-select w-full" value={theme.font_family} onChange={(e) => updateTheme({ font_family: e.target.value })}>
                  {THEME_FONTS.map((font) => <option key={font.id} value={font.id}>{font.label}</option>)}
                </select>
              </Field>
              <Field label="تدوير الحواف">
                <select className="tj-select w-full" value={theme.radius} onChange={(e) => updateTheme({ radius: e.target.value as ThemeRadius })}>
                  {THEME_RADII.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="شريط الإعلان العلوي" hint="اتركه فارغاً لإخفائه، مثل: توصيل لجميع الولايات | الدفع عند الاستلام">
                  <input className="tj-input w-full" value={theme.announcement_text} maxLength={120} onChange={(e) => updateTheme({ announcement_text: e.target.value })} />
                </Field>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-3">
              <div className="flex items-center gap-3">
                <Toggle checked={theme.sticky_cta} onChange={(v) => updateTheme({ sticky_cta: v })} label="زر عائم سفلي" />
                <div>
                  <p className="text-sm font-semibold">زر عائم سفلي (Sticky CTA)</p>
                  <p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>يرافق الزائر على الهاتف وينقله لنموذج الطلب.</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Toggle checked={theme.header_footer} onChange={(v) => updateTheme({ header_footer: v })} label="ترويسة وتذييل" />
                <div>
                  <p className="text-sm font-semibold">ترويسة وتذييل الصفحة</p>
                  <p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>اسم المتجر وشريط الإعلان وروابط الثقة.</p>
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <div className="mb-2 flex items-center gap-2"><Palette size={18} style={{ color: "var(--tj-accent)" }} aria-hidden="true" /><h2 className="font-bold">CSS مخصص</h2></div>
            <p className="mb-3 text-xs" style={{ color: "var(--tj-text-secondary)" }}>
              يُحقن هذا الأنماط داخل نطاق <span dir="ltr" className="font-mono">.funnel-scope</span> فقط، فلا يؤثر على باقي الموقع. استخدم <span dir="ltr" className="font-mono">.funnel-scope</span> أو <span dir="ltr" className="font-mono">body</span> للإشارة إلى الصفحة.
            </p>
            <textarea
              dir="ltr"
              spellCheck={false}
              rows={9}
              aria-label="CSS مخصص للفانل"
              className="tj-textarea w-full font-mono text-xs leading-5"
              value={customCss}
              onChange={(e) => { setCustomCss(e.target.value); setThemeDirty(true); }}
              placeholder={".funnel-scope h1 { letter-spacing: -0.02em; }"}
            />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <Button
                icon={RotateCcw}
                onClick={() => {
                  setTheme(DEFAULT_THEME);
                  setCustomCss("");
                  setThemeDirty(true);
                }}
              >
                استعادة الافتراضي
              </Button>
              <div className="flex items-center gap-2">
                {themeDirty ? <span className="text-xs font-medium" style={{ color: "var(--tj-text-secondary)" }}>تغييرات غير محفوظة</span> : null}
                <Button variant="primary" loading={saving} icon={CheckCircle2} onClick={() => void saveDesign()}>حفظ التصميم</Button>
              </div>
            </div>
            <p className="mt-3 text-xs" style={{ color: "var(--tj-text-muted)" }}>
              لتجربة التصميم مباشرةً داخل موك آب الآيفون، افتح تبويب «الباني والخطوات».
            </p>
          </Card>
        </div>
      ) : null}

      {tab === "builder" ? (
        <FunnelBuilder funnel={funnel} storeSlug={storeSlug} onUpdated={onUpdated} theme={theme} customCss={customCss} />
      ) : null}
    </div>
  );
}
