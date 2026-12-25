import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { api, errorMessage } from "../lib/api";
import { CheckCircle2, Eye, HandCoins, ShieldCheck, Truck } from "lucide-react";
import BlockRenderer, { type Block, type Tokens } from "../components/BlockRenderer";
import type { FunnelOffer, FunnelOrderPayload } from "../components/FunnelFormBlock";
import { contrastText, formatDzd, normalizeTheme, scopeCss, themeStyle, type ThemeConfig } from "../lib/funnelTheme";
import { getVisitorId, initTracking, trackEvent, type TrackingConfig } from "../lib/tracking";
import ConsentBanner from "../components/ConsentBanner";

type PublicPage = {
  store: { id: number; name: string; slug: string; currency: string };
  page: { slug: string; title: string; version: number; noindex: boolean };
  template: string;
  tokens: Tokens;
  blocks: Block[];
  custom_html: string;
  custom_css: string;
  tracking?: TrackingConfig | null;
  link: { product: { id: number; name: string; slug: string } | null };
};

type PublicFunnel = {
  id: number;
  title: string;
  slug: string;
  product: { id: number; name: string; slug: string; price: string; image: string } | null;
  store: { id: number; name: string; slug: string; currency: string };
  sales_config: Record<string, any>;
  page_config: { seo?: { title?: string; description?: string; og_image?: string }; meta_pixel?: { id?: string }; tiktok_pixel?: { id?: string }; ga4?: { measurement_id?: string }; gtm?: { id?: string } };
  tracking?: TrackingConfig | null;
  theme_config?: Partial<ThemeConfig>;
  custom_css?: string;
  blocks: Block[];
  thank_you_blocks: Block[];
  visit_recorded?: boolean;
  preview?: boolean;
};

type ViewData =
  | { kind: "page"; page: PublicPage }
  | { kind: "funnel"; funnel: PublicFunnel };

const FUNNEL_TOKENS: Tokens = {
  colors: { primary: "#4338CA", bg: "#FFFFFF", surface: "#F8FAFC", text: "#0F172A", muted: "#475569" },
  radius: "16px",
  spacing: "lg",
};

function visitorId() {
  return getVisitorId();
}

export default function PageView() {
  const { slug, pageSlug } = useParams();
  const [searchParams] = useSearchParams();
  const preview = searchParams.get("preview") === "1";
  const [data, setData] = useState<ViewData | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [placed, setPlaced] = useState<{ number: string } | null>(null);
  const [selectedOfferIndex, setSelectedOfferIndex] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPlaced(null);
    setOrderError("");
    setSubmitting(false);
    setData(null);
    setError("");
    setSelectedOfferIndex(null);
    const query = preview ? "?preview=1" : "";
    api<PublicFunnel>(`/api/v1/storefront/${slug}/funnels/${pageSlug}${query}`, {
      headers: visitorId() && !preview ? { "X-Visitor-Id": visitorId() } : undefined,
    })
      .then((funnel) => {
        if (cancelled) return;
        setData({ kind: "funnel", funnel });
        const rawOffers: any[] = Array.isArray(funnel.sales_config?.offers) ? funnel.sales_config.offers : [];
        const defaultIdx = rawOffers.findIndex((o) => o?.is_default && Number(o?.price) > 0);
        if (defaultIdx >= 0) setSelectedOfferIndex(defaultIdx);
        const funnelTracking = (funnel.tracking || funnel.page_config) as TrackingConfig | undefined;
        const storeSlugForTracking = funnel.store?.slug || slug || "";
        initTracking(storeSlugForTracking, funnelTracking);
        const defaultValue = Number(rawOffers.find((o) => o?.is_default && Number(o?.price) > 0)?.price ?? funnel.sales_config?.pricing?.price) || 0;
        const value = defaultValue;
        trackEvent(storeSlugForTracking, funnelTracking, "PageView", { content_name: funnel.title, currency: funnel.store?.currency || "DZD" });
        trackEvent(storeSlugForTracking, funnelTracking, "ViewContent", {
          content_name: funnel.product?.name || funnel.title,
          content_ids: funnel.product ? [funnel.product.id] : undefined,
          value,
          currency: funnel.store?.currency || "DZD",
        });
        const seo = funnel.page_config?.seo;
        document.title = seo?.title || funnel.title;
        if (seo?.description) {
          const meta = document.querySelector('meta[name="description"]') || (() => {
            const el = document.createElement("meta");
            el.setAttribute("name", "description");
            document.head.appendChild(el);
            return el;
          })();
          meta.setAttribute("content", seo.description);
        }
        if (seo?.og_image) {
          const meta = document.querySelector('meta[property="og:image"]') || (() => {
            const el = document.createElement("meta");
            el.setAttribute("property", "og:image");
            document.head.appendChild(el);
            return el;
          })();
          meta.setAttribute("content", seo.og_image);
        }
      })
      .catch(async () => {
        try {
          const page = await api<PublicPage>(`/api/v1/storefront/${slug}/pages/${pageSlug}`);
          if (cancelled) return;
          setData({ kind: "page", page });
          const pageTracking = (page.tracking || null) as TrackingConfig | null;
          initTracking(page.store.slug || slug || "", pageTracking);
          trackEvent(page.store.slug || slug || "", pageTracking, "PageView", { content_name: page.page.title, currency: page.store.currency || "DZD" });
          if (page.link.product) {
            trackEvent(page.store.slug || slug || "", pageTracking, "ViewContent", {
              content_name: page.link.product.name,
              content_ids: [page.link.product.id],
              currency: page.store.currency || "DZD",
            });
          }
          if (page.page.title) document.title = page.page.title;
        } catch (pageErr) {
          if (!cancelled) setError(errorMessage(pageErr));
        }
      });
    return () => { cancelled = true; };
  }, [slug, pageSlug, preview]);

  if (error) return <div className="min-h-screen flex items-center justify-center p-6 text-[color:var(--tj-text-secondary)]">{error}</div>;
  if (!data) return <div className="min-h-screen flex items-center justify-center p-6 text-[color:var(--tj-text-secondary)]">جارٍ التحميل…</div>;

  if (data.kind === "page") {
    const page = data.page;
    return (
      <div className="min-h-screen" style={{ background: page.tokens?.colors?.bg || "#fff" }}>
        <style>{page.custom_css}</style>
        <header className="border-b" style={{ borderColor: page.tokens?.colors?.surface }}>
          <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between">
            <span className="font-bold" style={{ color: page.tokens?.colors?.text }}>{page.store.name}</span>
            {page.link.product && <span className="text-sm" style={{ color: page.tokens?.colors?.primary }}>{page.link.product.name}</span>}
          </div>
        </header>
        <div className="max-w-5xl mx-auto">
          <BlockRenderer blocks={page.blocks} tokens={page.tokens} />
          {page.custom_html && (
            <div className="px-5 py-6" style={{ color: page.tokens?.colors?.text }} dangerouslySetInnerHTML={{ __html: page.custom_html }} />
          )}
        </div>
        <footer className="py-8 text-center text-xs" style={{ color: page.tokens?.colors?.muted }}>
          {page.store.name} · Tijara DZ
        </footer>
        <ConsentBanner
          slug={page.store.slug || slug || ""}
          config={page.tracking}
          onSaved={() => {
            const s = page.store.slug || slug || "";
            trackEvent(s, page.tracking, "PageView", { content_name: page.page.title, currency: page.store.currency || "DZD" });
            if (page.link.product) {
              trackEvent(s, page.tracking, "ViewContent", { content_name: page.link.product.name, content_ids: [page.link.product.id], currency: page.store.currency || "DZD" });
            }
          }}
        />
      </div>
    );
  }

  const funnel = data.funnel;
  const theme = normalizeTheme(funnel.theme_config);
  const storeSlug = funnel.store?.slug || slug || "";
  const pricingRaw = funnel.sales_config?.pricing || {};
  const productPrice = Number(funnel.product?.price ?? 0) || 0;
  const price = pricingRaw.mode === "custom" && Number(pricingRaw.price) > 0 ? Number(pricingRaw.price) : productPrice;
  const compareAt = Number(pricingRaw.compare_at_price) || 0;
  const shipping = funnel.sales_config?.shipping || {};
  const rawOffers: any[] = Array.isArray(funnel.sales_config?.offers) ? funnel.sales_config.offers : [];
  const offers: FunnelOffer[] = rawOffers
    .map((o, index) => ({
      index,
      title: String(o?.title || "").trim(),
      quantity: Math.max(1, Number(o?.quantity) || 1),
      price: Number(o?.price) || 0,
      compare_at_price: Number(o?.compare_at_price) || 0,
      badge: String(o?.badge || "").trim(),
      free_shipping: Boolean(o?.free_shipping),
      note: String(o?.note || "").trim(),
    }))
    .filter((o) => o.price > 0);
  const selectedOffer = selectedOfferIndex === null ? null : offers.find((o) => o.index === selectedOfferIndex) || null;
  const activePrice = selectedOffer ? selectedOffer.price : price;
  const activeCompare = selectedOffer ? selectedOffer.compare_at_price : compareAt;
  const hasForm = funnel.blocks.some((b) => b.type === "form");
  const blocks: Block[] = hasForm
    ? funnel.blocks
    : [...funnel.blocks, { id: "auto-cod-form", type: "form", props: { title: "اطلب الآن — الدفع عند الاستلام", submit_label: "اشتر الآن" } }];
  const scopedCss = funnel.custom_css ? scopeCss(funnel.custom_css, ".funnel-scope") : "";

  async function submitOrder(payload: FunnelOrderPayload) {
    setSubmitting(true);
    setOrderError("");
    try {
      const res = await api<{ number: string; tracking_event_id?: string }>(`/api/v1/storefront/${storeSlug}/funnels/${funnel.slug}/order`, {
        method: "POST",
        headers: { "X-Visitor-Id": getVisitorId() },
        json: payload,
      });
      setPlaced({ number: res.number });
      const funnelTracking = (funnel.tracking || funnel.page_config) as TrackingConfig | undefined;
      const chosen = payload.offer_index != null ? offers.find((o) => o.index === payload.offer_index) : selectedOffer;
      trackEvent(storeSlug, funnelTracking, "OrderCreated", {
        content_name: funnel.product?.name || funnel.title,
        content_ids: funnel.product ? [funnel.product.id] : undefined,
        value: chosen ? chosen.price : price,
        currency: funnel.store?.currency || "DZD",
        order_id: res.number,
      }, { eventId: res.tracking_event_id });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setOrderError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  function scrollToForm() {
    const el = document.getElementById("form");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="funnel-scope min-h-screen bg-white" style={themeStyle(theme)}>
      {scopedCss ? <style>{scopedCss}</style> : null}
      {funnel.preview || preview ? (
        <div className="w-full bg-slate-900 px-3 py-1.5 text-center text-[11px] font-bold text-white">
          <span className="inline-flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            وضع المعاينة — لا تُحتسب الزيارات ولا يظهر الإعلان للزوار
          </span>
        </div>
      ) : null}
      {theme.header_footer && theme.announcement_text ? (
        <div className="w-full px-3 py-2 text-center text-xs font-bold text-white" style={{ background: theme.primary_color }}>
          <span className="mx-auto inline-flex max-w-xl flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
            <HandCoins className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{theme.announcement_text}</span>
          </span>
        </div>
      ) : null}
      {theme.header_footer ? (
        <header className="sticky top-0 z-20 border-b backdrop-blur-md" style={{ borderColor: "#EEF2F7", background: `${theme.bg_color}E8` }}>
          <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4">
            <span className="truncate font-extrabold" style={{ color: theme.text_color }}>{funnel.store.name}</span>
            {funnel.product ? <span className="truncate text-xs font-semibold" style={{ color: theme.primary_color }}>{funnel.product.name}</span> : null}
          </div>
        </header>
      ) : null}

      <main className={theme.sticky_cta && !placed && hasForm ? "pb-24 lg:pb-0" : undefined}>
        {placed ? (
          <div className="mx-auto max-w-xl px-4 pb-10 pt-8">
            <div className="flex items-start gap-3 rounded-[var(--ftr-radius)] p-4" style={{ background: "#ECFDF5", color: "#065F46" }}>
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="min-w-0 text-sm">
                <p className="font-extrabold">تم استلام طلبك بنجاح</p>
                <p className="mt-1 break-words">رقم الطلب: <span dir="ltr" className="font-mono font-semibold">{placed.number}</span> — سنتصل بك قريباً لتأكيد الطلب.</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[{ Icon: HandCoins, t: "الدفع عند الاستلام" }, { Icon: Truck, t: "تأكيد هاتفي سريع" }, { Icon: ShieldCheck, t: "معاينة قبل الدفع" }].map(({ Icon, t }) => (
                <div key={t} className="border bg-white px-2 py-3" style={{ borderColor: "#E2E8F0", borderRadius: "var(--ftr-radius-sm)" }}>
                  <Icon className="mx-auto h-5 w-5" style={{ color: theme.primary_color }} aria-hidden="true" />
                  <p className="mt-1.5 text-[11px] font-bold leading-4" style={{ color: theme.text_color }}>{t}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        {placed && funnel.thank_you_blocks.length > 0 ? (
          <BlockRenderer blocks={funnel.thank_you_blocks} tokens={FUNNEL_TOKENS} theme={theme} customCss={funnel.custom_css} />
        ) : null}
        {placed && funnel.thank_you_blocks.length === 0 ? (
          <div className="px-5 py-6 text-center">
            <h1 className="text-2xl font-extrabold" style={{ color: theme.text_color }}>شكراً لك!</h1>
            <p className="mt-2 text-sm" style={{ color: "#475569" }}>سيتواصل معك فريق {funnel.store.name} لتأكيد التفاصيل.</p>
          </div>
        ) : null}
        {!placed ? (
          <BlockRenderer
            blocks={blocks}
            tokens={FUNNEL_TOKENS}
            theme={theme}
            customCss={funnel.custom_css}
            formContext={{
              onSubmit: (p) => void submitOrder(p),
              submitting,
              error: orderError,
              pricing: { price: activePrice, compare_at_price: activeCompare, note: pricingRaw.note || "" },
              shipping: {
                mode: shipping.mode, cost: Number(shipping.cost) || 0, free_threshold: Number(shipping.free_threshold) || 0,
                home_cost: Number(shipping.home_cost) || 0, stopdesk_cost: Number(shipping.stopdesk_cost) || 0,
              },
              offers,
              selectedOfferIndex,
              onSelectOffer: setSelectedOfferIndex,
              productName: funnel.product?.name || funnel.title,
              productImage: funnel.product?.image || "",
            }}
          />
        ) : null}
      </main>

      {theme.sticky_cta && !placed && hasForm ? (
        <div className="fixed inset-x-0 bottom-0 z-30 px-3 pb-3 lg:hidden" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
          <button
            type="button"
            onClick={scrollToForm}
            className="tj-sticky-cta mx-auto flex min-h-[54px] w-full max-w-xl items-center justify-between gap-3 px-5 shadow-[0_18px_36px_-14px_rgba(15,23,42,0.45)] transition-transform duration-200 active:scale-[0.98]"
            style={{ background: theme.cta_color, color: contrastText(theme.cta_color), borderRadius: "var(--ftr-radius)" }}
          >
            <span className="flex flex-col text-start leading-tight">
              <span className="text-sm font-extrabold">اشتر الآن — الدفع عند الاستلام</span>
              <span className="text-[11px] font-medium opacity-90">توصيل لجميع الولايات</span>
            </span>
            {activePrice > 0 ? (
              <span className="shrink-0 rounded-full bg-white/20 px-3 py-1.5 text-sm font-extrabold tabular-nums">
                {formatDzd(activePrice)}
              </span>
            ) : null}
          </button>
        </div>
      ) : null}

      {theme.header_footer ? (
        <footer className="border-t px-4 py-7 text-center text-xs" style={{ borderColor: "#E2E8F0", color: "#475569" }}>
          <p className="font-bold" style={{ color: theme.text_color }}>{funnel.store.name}</p>
          <p className="mt-1">الدفع عند الاستلام • توصيل 58 ولاية • ضمان الاستبدال</p>
          <p className="mt-1 opacity-80">مدعوم بواسطة Tijara DZ</p>
        </footer>
      ) : null}
      <ConsentBanner
        slug={storeSlug}
        config={(funnel.tracking || funnel.page_config) as TrackingConfig | undefined}
        onSaved={() => {
          const ft = (funnel.tracking || funnel.page_config) as TrackingConfig | undefined;
          trackEvent(storeSlug, ft, "PageView", { content_name: funnel.title, currency: funnel.store?.currency || "DZD" });
          trackEvent(storeSlug, ft, "ViewContent", {
            content_name: funnel.product?.name || funnel.title,
            content_ids: funnel.product ? [funnel.product.id] : undefined,
            value: price,
            currency: funnel.store?.currency || "DZD",
          });
        }}
      />
    </div>
  );
}
