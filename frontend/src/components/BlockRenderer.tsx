import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  Award, BadgeCheck, BatteryCharging, Check, ChevronDown, Clock, Gift, HandCoins, Headphones, Heart,
  PackageCheck, Quote, RotateCcw, ShieldCheck, Sparkles, Star, Truck, Wallet, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import FunnelFormBlock, { type FunnelOffer, type FunnelOrderPayload, type FunnelPricing, type FunnelShipping } from "./FunnelFormBlock";
import { DEFAULT_THEME, contrastText, formatDzd, normalizeTheme, radiusPx, scopeCss, themeStyle, type ThemeConfig } from "../lib/funnelTheme";

export type Block = { id?: string; type: string; props: Record<string, any> };
export type FormContext = {
  onSubmit: (payload: FunnelOrderPayload) => void;
  submitting?: boolean;
  error?: string;
  pricing?: FunnelPricing;
  shipping?: FunnelShipping;
  productName?: string;
  productImage?: string;
  offers?: FunnelOffer[];
  selectedOfferIndex?: number | null;
  onSelectOffer?: (index: number | null) => void;
};
export type Tokens = { colors?: Record<string, string>; font?: string; radius?: string; spacing?: string };

export function youtubeEmbedUrl(url?: string): string | null {
  if (!url) return null;
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

export const BLOCK_TYPES: { type: string; label: string; fields: { key: string; label: string; kind: "text" | "textarea" | "number" | "bool" }[] }[] = [
  { type: "hero", label: "واجهة رئيسية (Hero)", fields: [
    { key: "heading", label: "العنوان", kind: "text" }, { key: "subheading", label: "العنوان الفرعي", kind: "textarea" },
    { key: "cta_label", label: "نص الزر", kind: "text" }, { key: "cta_href", label: "رابط الزر", kind: "text" }, { key: "image_url", label: "رابط الصورة", kind: "text" },
  ] },
  { type: "heading", label: "عنوان", fields: [{ key: "text", label: "النص", kind: "text" }] },
  { type: "text", label: "نص / HTML", fields: [{ key: "html", label: "HTML (يُنقّى)", kind: "textarea" }] },
  { type: "image", label: "صورة", fields: [{ key: "url", label: "الرابط", kind: "text" }, { key: "alt", label: "وصف الصورة", kind: "text" }, { key: "caption", label: "تعليق", kind: "text" }] },
  { type: "cta", label: "زر إجراء", fields: [{ key: "label", label: "النص", kind: "text" }, { key: "href", label: "الرابط", kind: "text" }] },
  { type: "product_card", label: "بطاقة منتج", fields: [{ key: "product_id", label: "معرّف المنتج", kind: "number" }] },
  { type: "features", label: "المزايا", fields: [{ key: "title", label: "العنوان", kind: "text" }] },
  { type: "benefits", label: "مميزات المنتج", fields: [{ key: "title", label: "العنوان", kind: "text" }] },
  { type: "faq", label: "الأسئلة الشائعة", fields: [{ key: "title", label: "العنوان", kind: "text" }] },
  { type: "testimonials", label: "آراء العملاء", fields: [{ key: "title", label: "العنوان", kind: "text" }] },
  { type: "trust_badges", label: "شارات الثقة", fields: [{ key: "title", label: "العنوان", kind: "text" }] },
  { type: "gallery", label: "معرض صور", fields: [{ key: "title", label: "العنوان", kind: "text" }, { key: "columns", label: "الأعمدة", kind: "number" }] },
  { type: "ticker", label: "شريط متحرك", fields: [{ key: "text", label: "النص", kind: "text" }, { key: "separator", label: "الفاصل", kind: "text" }] },
  { type: "custom_html", label: "HTML/CSS مخصص", fields: [{ key: "html", label: "HTML", kind: "textarea" }, { key: "css", label: "CSS", kind: "textarea" }] },
  { type: "shipping_info", label: "معلومات التوصيل", fields: [{ key: "title", label: "العنوان", kind: "text" }] },
  { type: "spacer", label: "مساحة فارغة", fields: [{ key: "height", label: "الارتفاع (px)", kind: "number" }] },
  { type: "divider", label: "فاصل", fields: [] },
  { type: "video", label: "فيديو", fields: [{ key: "url", label: "رابط الفيديو (YouTube / MP4)", kind: "text" }, { key: "title", label: "العنوان", kind: "text" }, { key: "poster", label: "صورة الغلاف", kind: "text" }] },
  { type: "slider", label: "سلايدر صور", fields: [{ key: "title", label: "العنوان", kind: "text" }, { key: "interval", label: "المدة (ثانية)", kind: "number" }] },
  { type: "countdown", label: "عدّاد تنازلي", fields: [{ key: "ends_at", label: "تاريخ الانتهاء", kind: "text" }, { key: "label", label: "النص", kind: "text" }] },
  { type: "price", label: "بطاقة سعر", fields: [{ key: "price", label: "السعر", kind: "number" }, { key: "compare_at_price", label: "السعر القديم", kind: "number" }, { key: "badge", label: "شارة الخصم", kind: "text" }, { key: "label", label: "التسمية", kind: "text" }, { key: "cta_label", label: "نص الزر", kind: "text" }] },
  { type: "form", label: "نموذج طلب", fields: [{ key: "title", label: "العنوان", kind: "text" }, { key: "submit_label", label: "نص الإرسال", kind: "text" }] },
  { type: "button", label: "زر", fields: [{ key: "label", label: "النص", kind: "text" }, { key: "href", label: "الرابط أو #form", kind: "text" }, { key: "color", label: "اللون", kind: "text" }] },
];

const ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles, truck: Truck, shield: ShieldCheck, "shield-check": ShieldCheck, "hand-coins": HandCoins,
  "badge-check": BadgeCheck, clock: Clock, refresh: RotateCcw, "rotate-ccw": RotateCcw, package: PackageCheck,
  heart: Heart, battery: BatteryCharging, zap: Zap, award: Award, wallet: Wallet, gift: Gift,
  headphones: Headphones, check: Check, star: Star,
};

function SliderBlock({ images, interval, radius }: { images: any[]; interval?: number; radius: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const slides = images
    .map((img) => (typeof img === "string" ? { src: img, alt: "" } : { src: img?.url, alt: img?.alt || "" }))
    .filter((s) => s.src);
  const count = slides.length;

  function goTo(index: number) {
    const el = trackRef.current;
    if (!el || count === 0) return;
    const next = ((index % count) + count) % count;
    const child = el.children[next] as HTMLElement | undefined;
    el.scrollTo({ left: child ? child.offsetLeft - el.offsetLeft : 0, behavior: "smooth" });
    setActive(next);
  }

  useEffect(() => {
    if (count < 2) return;
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const ms = Math.max(2, Number(interval) || 4) * 1000;
    const timer = window.setInterval(() => {
      const el = trackRef.current;
      if (!el) return;
      const next = (active + 1) % count;
      const child = el.children[next] as HTMLElement | undefined;
      el.scrollTo({ left: child ? child.offsetLeft - el.offsetLeft : 0, behavior: "smooth" });
      setActive(next);
    }, ms);
    return () => window.clearInterval(timer);
  }, [active, count, interval]);

  if (count === 0) return null;
  return (
    <div className="relative">
      <div
        ref={trackRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const children = Array.from(el.children) as HTMLElement[];
          let best = 0;
          let bestDist = Infinity;
          children.forEach((c, i) => {
            const d = Math.abs(c.offsetLeft - el.offsetLeft - el.scrollLeft);
            if (d < bestDist) { bestDist = d; best = i; }
          });
          if (best !== active) setActive(best);
        }}
        className="tj-scroll tj-slider flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2"
        dir="ltr"
      >
        {slides.map((slide, idx) => (
          <img
            key={idx}
            src={slide.src}
            alt={slide.alt || `صورة ${idx + 1}`}
            loading="lazy"
            className="h-56 w-[88%] shrink-0 snap-center object-cover shadow-[0_12px_30px_-18px_rgba(15,23,42,0.35)] sm:h-64"
            style={{ borderRadius: radius }}
          />
        ))}
      </div>
      {count > 1 ? (
        <div className="mt-3 flex items-center justify-center gap-1.5">
          {slides.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={(e) => { e.stopPropagation(); goTo(idx); }}
              aria-label={`عرض الصورة ${idx + 1}`}
              aria-pressed={idx === active}
              className="h-2 rounded-full transition-all duration-300"
              style={{ width: idx === active ? 22 : 8, background: idx === active ? "var(--ftr-primary)" : "#CBD5E1" }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function BlockIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = ICONS[String(name || "").toLowerCase()] || Sparkles;
  return <Icon className={className || "h-5 w-5"} aria-hidden="true" />;
}

function Stars({ rating = 5, className = "h-4 w-4" }: { rating?: number; className?: string }) {
  const full = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return (
    <span role="img" className="inline-flex items-center gap-0.5" aria-label={`التقييم ${full} من 5`} dir="ltr">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={className} style={{ color: n <= full ? "#F59E0B" : "#E2E8F0", fill: n <= full ? "#F59E0B" : "none" }} aria-hidden="true" />
      ))}
    </span>
  );
}

function PriceRow({ price, compareAt, badge, primary, showBadge = true }: { price: number; compareAt?: number; badge?: string; primary: string; showBadge?: boolean }) {
  const old = Number(compareAt) || 0;
  const pct = old > price && price > 0 ? Math.round((1 - price / old) * 100) : 0;
  const label = badge || (pct > 0 ? `وفّر ${pct}%` : "");
  const ctaBg = "var(--ftr-cta, #F97316)";
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <span className="text-3xl font-black tracking-tight tabular-nums" style={{ color: primary }}>{formatDzd(price)}</span>
      {old > price ? <span className="text-base font-semibold line-through tabular-nums" style={{ color: "var(--ftr-muted, #475569)" }}>{formatDzd(old)}</span> : null}
      {showBadge && label ? (
        <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-extrabold" style={{ background: ctaBg, color: "var(--ftr-cta-text, #0F172A)" }}>{label}</span>
      ) : null}
    </div>
  );
}

function Gallery({ images, badge, radius, primary }: { images: string[]; badge?: string; radius: string; primary: string }) {
  const [active, setActive] = useState(0);
  const list = images.filter(Boolean);
  if (list.length === 0) return null;
  const current = Math.min(active, list.length - 1);
  const pct = badge && /%/.test(badge) ? badge : badge;
  return (
    <div className="relative">
      <div className="relative overflow-hidden bg-white" style={{ borderRadius: radius, border: "1px solid #EEF2F7" }}>
        <img src={list[current]} alt={badge ? `صورة المنتج — ${badge}` : "صورة المنتج"} className="aspect-square w-full object-cover" loading="eager" />
        {pct ? (
          <span className="absolute end-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold shadow-lg" style={{ background: "var(--ftr-cta, #F97316)", color: "var(--ftr-cta-text, #0F172A)" }}>
            <Zap className="h-3.5 w-3.5" aria-hidden="true" /> {pct}
          </span>
        ) : null}
      </div>
      {list.length > 1 ? (
        <div className="tj-scroll mt-2.5 flex gap-2 overflow-x-auto pb-1" dir="ltr">
          {list.map((src, idx) => (
            <button
              key={idx}
              type="button"
              onClick={(e) => { e.stopPropagation(); setActive(idx); }}
              aria-label={`عرض الصورة ${idx + 1}`}
              aria-pressed={idx === current}
              className="h-16 w-16 shrink-0 overflow-hidden border-2 bg-white transition"
              style={{ borderRadius: `calc(${radius} * 0.65)`, borderColor: idx === current ? primary : "#E2E8F0" }}
            >
              <img src={src} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Countdown({ endsAt, label, color, surface }: { endsAt?: string; label?: string; color?: string; surface?: string }) {
  const target = endsAt ? new Date(endsAt).getTime() : NaN;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!Number.isFinite(target)) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [target]);
  if (!Number.isFinite(target)) return null;
  const diff = Math.max(0, target - now);
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  const cells = [[days, "يوم"], [hours, "ساعة"], [minutes, "دقيقة"], [seconds, "ثانية"]] as const;
  return (
    <section className="px-4 py-5 text-center">
      {label && <p className="mb-3 text-sm font-bold" style={{ color }}>{label}</p>}
      <div className="inline-flex flex-wrap justify-center gap-2" dir="ltr">
        {cells.map(([value, unit]) => (
          <div key={unit} className="min-w-[58px] border px-2.5 py-2" style={{ background: surface || "#FFFFFF", borderColor: "#E2E8F0", borderRadius: "var(--ftr-radius-sm)" }}>
            <p className="text-2xl font-black tabular-nums" style={{ color }}>{String(value).padStart(2, "0")}</p>
            <p className="text-[10px] font-semibold" style={{ color }}>{unit}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function SectionTitle({ children, subtitle }: { children: ReactNode; subtitle?: string }) {
  return (
    <div className="mb-4 text-center">
      <h3 className="text-xl font-extrabold tracking-tight sm:text-2xl" style={{ color: "var(--ftr-text, #0F172A)" }}>{children}</h3>
      {subtitle ? <p className="mx-auto mt-1.5 max-w-md text-sm" style={{ color: "var(--ftr-muted, #475569)" }}>{subtitle}</p> : null}
      <span className="mx-auto mt-3 block h-1 w-12 rounded-full" style={{ background: "var(--ftr-primary, #4338CA)" }} />
    </div>
  );
}

function tokenStyle(tokens: Tokens): CSSProperties {
  const c = tokens?.colors || {};
  return {
    ["--ftr-primary" as any]: c.primary || "#4338CA",
    ["--ftr-cta" as any]: c.cta || c.primary || "#F97316",
    ["--ftr-bg" as any]: c.bg || "#ffffff",
    ["--ftr-surface" as any]: c.surface || "#F5F6FF",
    ["--ftr-text" as any]: c.text || "#0F172A",
    ["--ftr-muted" as any]: c.muted || "#475569",
    ["--ftr-radius" as any]: tokens?.radius || "14px",
    ["--ftr-radius-sm" as any]: "10px",
  } as CSSProperties;
}

export default function BlockRenderer({
  blocks, tokens, selectedId, onSelect, formContext, theme, customCss,
}: {
  blocks: Block[];
  tokens: Tokens;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  formContext?: FormContext;
  theme?: ThemeConfig;
  customCss?: string;
}) {
  const activeTheme = theme ? normalizeTheme(theme) : null;
  const fallback = normalizeTheme({
    ...DEFAULT_THEME,
    ...(tokens?.colors?.primary ? { primary_color: tokens.colors.primary } : {}),
    ...(tokens?.colors?.bg ? { bg_color: tokens.colors.bg } : {}),
    ...(tokens?.colors?.text ? { text_color: tokens.colors.text } : {}),
    ...(tokens?.radius ? { radius: tokens.radius === "8px" ? "sm" : tokens.radius === "20px" ? "lg" : "md" } : {}),
  });
  const t = activeTheme || fallback;
  const primary = t.primary_color;
  const cta = t.cta_color;
  const surface = tokens?.colors?.surface || "#F8FAFC";
  const muted = "#475569";
  const radius = `${radiusPx(t.radius)}px`;
  const ctaText = contrastText(cta);
  const primaryText = contrastText(primary);

  const style: CSSProperties = {
    ...tokenStyle(tokens),
    ...themeStyle(t),
    ["--ftr-primary" as any]: primary,
    ["--ftr-cta" as any]: cta,
    ["--ftr-cta-text" as any]: ctaText,
    ["--ftr-primary-text" as any]: primaryText,
    ["--ftr-surface" as any]: surface,
    ["--ftr-muted" as any]: muted,
    ["--ftr-radius" as any]: radius,
    ["--ftr-radius-sm" as any]: `${Math.max(0, Math.round(radiusPx(t.radius) * 0.65))}px`,
  } as CSSProperties;

  const scopedCustomCss = customCss ? scopeCss(customCss, ".funnel-scope") : "";
  const maxW = "mx-auto w-full max-w-xl";
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (onSelect) return;
    const root = rootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(".tj-reveal"));
    if (nodes.length === 0) return;
    root.classList.add("tj-reveal-ready");
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || typeof IntersectionObserver === "undefined") {
      nodes.forEach((el) => el.classList.add("tj-visible"));
      return () => root.classList.remove("tj-reveal-ready");
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("tj-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    nodes.forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      root.classList.remove("tj-reveal-ready");
    };
  }, [blocks, onSelect]);

  return (
    <div ref={rootRef} dir="rtl" style={style} className="funnel-scope min-h-full bg-white" onClick={() => onSelect?.("")}>
      {scopedCustomCss ? <style>{scopedCustomCss}</style> : null}
      {blocks.map((b, i) => {
        const id = b.id || `b${i + 1}`;
        const p = b.props || {};
        const active = selectedId === id;
        const select = (e: React.MouseEvent) => { if (onSelect) { e.stopPropagation(); onSelect(id); } };

        const content = (() => {
          if (b.type === "hero") {
            const images: string[] = [
              ...((Array.isArray(p.images) ? p.images : []).map((x: any) => (typeof x === "string" ? x : x?.url))),
              p.image_url, formContext?.productImage,
            ].filter(Boolean) as string[];
            const priceNow = Number(formContext?.pricing?.price ?? p.price ?? 0) || 0;
            const priceOld = Number(formContext?.pricing?.compare_at_price ?? p.compare_at_price ?? 0) || 0;
            const pct = priceOld > priceNow && priceNow > 0 ? Math.round((1 - priceNow / priceOld) * 100) : 0;
            const quick: string[] = Array.isArray(p.benefits) && p.benefits.length
              ? p.benefits
              : ["الدفع عند الاستلام", "توصيل 58 ولاية", "معاينة قبل الدفع"];
            const quickIcons = [HandCoins, Truck, ShieldCheck];
            return (
              <section className="px-4 pb-6 pt-4" style={{ background: `linear-gradient(180deg, ${t.bg_color} 0%, ${surface} 100%)` }}>
                <div className={maxW}>
                  <div className="text-center">
                    <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl" style={{ color: t.text_color }}>
                      {p.heading || formContext?.productName || "عنوان الصفحة"}
                    </h1>
                    {p.subheading && <p className="mx-auto mt-2 max-w-md text-sm leading-6" style={{ color: muted }}>{p.subheading}</p>}
                  </div>
                  {images.length > 0 ? (
                    <div className="mt-4">
                      <Gallery images={images} badge={p.badge || (pct > 0 ? `وفّر ${pct}%` : "")} radius={radius} primary={primary} />
                    </div>
                  ) : null}
                  <div className="mt-4 space-y-2 text-center">
                    {p.rating ? (
                      <div className="flex items-center justify-center gap-2">
                        <Stars rating={Number(p.rating)} />
                        <span className="text-xs font-semibold" style={{ color: muted }} dir="ltr">{Number(p.rating).toFixed(1)} / 5</span>
                      </div>
                    ) : null}
                    {priceNow > 0 ? (
                      <PriceRow price={priceNow} compareAt={priceOld} badge={p.badge} primary={primary} showBadge={images.length === 0} />
                    ) : null}
                    {formContext?.pricing?.note ? <p className="text-xs font-medium" style={{ color: muted }}>{formContext.pricing.note}</p> : null}
                  </div>
                  <ul className="mt-4 grid grid-cols-3 gap-2">
                    {quick.slice(0, 3).map((text, idx) => {
                      const Icon = quickIcons[idx] || Sparkles;
                      return (
                        <li key={idx} className="flex flex-col items-center gap-1.5 border bg-white px-2 py-2.5 text-center" style={{ borderColor: "#E2E8F0", borderRadius: "var(--ftr-radius-sm)" }}>
                          <Icon className="h-5 w-5" style={{ color: primary }} aria-hidden="true" />
                          <span className="text-[11px] font-bold leading-4" style={{ color: t.text_color }}>{text}</span>
                        </li>
                      );
                    })}
                  </ul>
                  {p.cta_label ? (
                    <a
                      href={p.cta_href || "#form"}
                      className="mt-4 flex min-h-[52px] w-full items-center justify-center px-6 text-base font-extrabold shadow-[0_14px_28px_-12px_rgba(249,115,22,0.6)] transition active:scale-[0.99]"
                      style={{ background: cta, color: ctaText, borderRadius: radius }}
                    >
                      {p.cta_label}
                    </a>
                  ) : null}
                </div>
              </section>
            );
          }
          if (b.type === "heading") {
            return (
              <div className="px-4 pb-2 pt-6"><h2 className="text-xl font-extrabold tracking-tight sm:text-2xl" style={{ color: t.text_color }}>{p.text || "عنوان"}</h2></div>
            );
          }
          if (b.type === "text") {
            return (
              <div className={`${maxW} px-4 py-5 text-[15px] leading-8 [&_h1]:text-2xl [&_h1]:font-black [&_h2]:text-xl [&_h2]:font-extrabold [&_h3]:font-bold [&_p]:mb-2 [&_strong]:font-extrabold [&_ul]:list-disc [&_ul]:pe-5`} style={{ color: t.text_color }} dangerouslySetInnerHTML={{ __html: p.html || "" }} />
            );
          }
          if (b.type === "image" && p.url) {
            return (
              <figure className={`${maxW} px-4 py-5`}>
                <img src={p.url} alt={p.alt || ""} className="w-full object-cover" style={{ borderRadius: radius }} loading="lazy" />
                {p.caption && <figcaption className="mt-2 text-center text-sm" style={{ color: muted }}>{p.caption}</figcaption>}
              </figure>
            );
          }
          if (b.type === "cta" && p.label) {
            return (
              <div className="px-4 py-5 text-center">
                <a href={p.href || "#form"} className="inline-flex min-h-[48px] items-center px-7 text-base font-extrabold shadow-lg" style={{ background: cta, color: ctaText, borderRadius: radius }}>{p.label}</a>
              </div>
            );
          }
          if (b.type === "product_card") {
            return (
              <div className={`${maxW} px-4 py-5`}>
                <div className="border bg-white p-5" style={{ borderColor: "#E2E8F0", borderRadius: radius }}>
                  <p className="text-sm" style={{ color: muted }}>منتج #{p.product_id || "—"}</p>
                  <p className="mt-1 font-bold" style={{ color: t.text_color }}>بطاقة المنتج تُحمَّل من المتجر</p>
                </div>
              </div>
            );
          }
          if (b.type === "features" || b.type === "benefits") {
            const items: any[] = Array.isArray(p.items) ? p.items : [];
            return (
              <section className={`${maxW} px-4 py-8`} style={{ background: b.type === "benefits" ? surface : undefined, borderRadius: b.type === "benefits" ? radius : undefined }}>
                {p.title ? <SectionTitle subtitle={p.subtitle}>{p.title}</SectionTitle> : null}
                <div className="grid grid-cols-2 gap-3">
                  {items.map((it, idx) => (
                    <div key={idx} className="flex flex-col gap-2 border bg-white p-3.5 shadow-[0_10px_24px_-20px_rgba(15,23,42,0.4)]" style={{ borderColor: "#EEF2F7", borderRadius: "var(--ftr-radius-sm)" }}>
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-full" style={{ background: `${primary}14`, color: primary }}>
                        <BlockIcon name={it.icon} className="h-4.5 w-4.5" />
                      </span>
                      <p className="text-sm font-bold leading-5" style={{ color: t.text_color }}>{it.title || it.text || ""}</p>
                      {it.description && <p className="text-xs leading-5" style={{ color: muted }}>{it.description}</p>}
                    </div>
                  ))}
                </div>
              </section>
            );
          }
          if (b.type === "ticker") {
            const items: string[] = Array.isArray(p.items) && p.items.length ? p.items : (p.text ? [p.text] : ["دفع عند الاستلام", "توصيل 58 ولاية", "ضمان الاستبدال"]);
            const sep = p.separator || "•";
            return (
              <div className="w-full py-2.5" style={{ background: primary, color: primaryText }}>
                <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-3 text-center text-[12px] font-bold">
                  {items.map((it, idx) => (
                    <span key={idx} className="inline-flex items-center gap-2">
                      {idx > 0 ? <span style={{ opacity: 0.6 }} aria-hidden="true">{sep}</span> : null}
                      <span>{it}</span>
                    </span>
                  ))}
                </div>
              </div>
            );
          }
          if (b.type === "gallery") {
            const imgs: string[] = (Array.isArray(p.images) ? p.images : []).map((x: any) => (typeof x === "string" ? x : x?.url)).filter(Boolean);
            if (imgs.length === 0) return null;
            return (
              <section className={`${maxW} px-4 py-7`}>
                {p.title ? <SectionTitle subtitle={p.subtitle}>{p.title}</SectionTitle> : null}
                <div className="grid grid-cols-2 gap-2.5">
                  {imgs.map((src, idx) => (
                    <img
                      key={idx}
                      src={src}
                      alt={`صورة المنتج ${idx + 1}`}
                      loading="lazy"
                      className={`w-full object-cover ${imgs.length >= 3 && idx === 0 ? "col-span-2 aspect-[16/10]" : "aspect-square"}`}
                      style={{ borderRadius: radius }}
                    />
                  ))}
                </div>
              </section>
            );
          }
          if (b.type === "testimonials") {
            const items: any[] = Array.isArray(p.items) ? p.items : [];
            return (
              <section className={`${maxW} px-4 py-8`} style={{ background: surface }}>
                {p.title ? <SectionTitle subtitle={p.subtitle}>{p.title}</SectionTitle> : null}
                <div className="space-y-3">
                  {items.map((it, idx) => {
                    const name = String(it.name || "عميل");
                    const avatar = it.avatar || it.image;
                    return (
                      <figure key={idx} className="relative border bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.45)]" style={{ borderColor: "#EEF2F7", borderRadius: radius }}>
                        <Quote className="absolute end-3 top-3 h-5 w-5 opacity-15" style={{ color: primary }} aria-hidden="true" />
                        <figcaption className="flex items-center gap-3">
                          {avatar ? (
                            <img src={avatar} alt={name} className="h-10 w-10 shrink-0 rounded-full object-cover" loading="lazy" />
                          ) : (
                            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-extrabold" style={{ background: `${primary}1A`, color: primary }}>
                              {name.trim().charAt(0) || "ع"}
                            </span>
                          )}
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-bold" style={{ color: t.text_color }}>{name}</span>
                            <span className="mt-0.5 flex items-center gap-2">
                              <Stars rating={Number(it.rating) || 5} className="h-3.5 w-3.5" />
                              {it.city ? <span className="text-[11px]" style={{ color: muted }}>{it.city}</span> : null}
                            </span>
                          </span>
                        </figcaption>
                        <blockquote className="mt-3 text-sm leading-6" style={{ color: t.text_color }}>{String(it.text || "")}</blockquote>
                      </figure>
                    );
                  })}
                </div>
              </section>
            );
          }
          if (b.type === "faq") {
            const items: any[] = Array.isArray(p.items) ? p.items : [];
            return (
              <section className={`${maxW} px-4 py-8`}>
                {p.title ? <SectionTitle subtitle={p.subtitle}>{p.title}</SectionTitle> : null}
                <div className="space-y-2.5">
                  {items.map((it, idx) => (
                    <details key={idx} className="group border bg-white px-4 py-3.5 shadow-[0_8px_24px_-20px_rgba(15,23,42,0.35)] transition-shadow open:shadow-[0_14px_34px_-22px_rgba(15,23,42,0.4)]" style={{ borderColor: "#EEF2F7", borderRadius: "var(--ftr-radius-sm)" }}>
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold" style={{ color: t.text_color }}>
                        <span>{it.question || it.text || ""}</span>
                        <ChevronDown className="h-4 w-4 shrink-0 transition group-open:rotate-180" style={{ color: primary }} aria-hidden="true" />
                      </summary>
                      {it.answer && <div className="mt-2.5 border-t pt-2.5 text-sm leading-6" style={{ borderColor: "#EEF2F7", color: muted }} dangerouslySetInnerHTML={{ __html: it.answer }} />}
                    </details>
                  ))}
                </div>
              </section>
            );
          }
          if (b.type === "trust_badges") {
            const defaults = [
              { title: "الدفع عند الاستلام", description: "ادفع نقداً عند استلام طلبك", icon: "hand-coins" },
              { title: "معاينة قبل الدفع", description: "افتح الطلب وتأكد منه أولاً", icon: "package" },
              { title: "توصيل سريع", description: "لجميع الولايات الـ 58", icon: "truck" },
              { title: "استبدال مضمون", description: "حماية كاملة لمشترياتك", icon: "refresh" },
            ];
            const items: any[] = Array.isArray(p.items) && p.items.length ? p.items : defaults;
            return (
              <section className={`${maxW} px-4 py-7`} style={{ background: surface }}>
                {p.title ? <SectionTitle>{p.title}</SectionTitle> : null}
                <div className="grid grid-cols-2 gap-2.5">
                  {items.map((it, idx) => (
                    <div key={idx} className="flex items-center gap-2.5 border bg-white p-3" style={{ borderColor: "#EEF2F7", borderRadius: "var(--ftr-radius-sm)" }}>
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: `${primary}14`, color: primary }}>
                        <BlockIcon name={it.icon} className="h-4.5 w-4.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-extrabold leading-4" style={{ color: t.text_color }}>{it.title}</span>
                        {it.description && <span className="mt-0.5 block text-[11px] leading-4" style={{ color: muted }}>{it.description}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            );
          }
          if (b.type === "custom_html") {
            const scopeClass = `tj-custom-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
            const blockCss = p.css ? scopeCss(p.css, `.${scopeClass}`) : "";
            return (
              <section className={`${maxW} px-4 py-4`}>
                {blockCss ? <style>{blockCss}</style> : null}
                <div className={scopeClass} dangerouslySetInnerHTML={{ __html: p.html || "" }} />
              </section>
            );
          }
          if (b.type === "shipping_info") {
            return (
              <section className={`${maxW} px-4 py-7`}>
                <h3 className="mb-3 text-lg font-extrabold" style={{ color: t.text_color }}>{p.title || "معلومات التوصيل"}</h3>
                <ul className="space-y-2" style={{ color: muted }}>
                  {((p.items as string[]) || []).map((it, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-sm leading-6">
                      <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: primary }} aria-hidden="true" />
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          }
          if (b.type === "video" && p.url) {
            const embed = youtubeEmbedUrl(p.url);
            return (
              <section className={`${maxW} px-4 py-6`}>
                {p.title && <SectionTitle>{p.title}</SectionTitle>}
                {embed ? (
                  <div className="mx-auto w-full overflow-hidden bg-black" style={{ borderRadius: radius, aspectRatio: "16 / 9" }}>
                    <iframe src={embed} title={p.title || "فيديو"} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen className="h-full w-full border-0" />
                  </div>
                ) : (
                  <video src={p.url} poster={p.poster || undefined} controls autoPlay={Boolean(p.autoplay)} muted={p.muted !== false} loop={Boolean(p.loop)} playsInline className="mx-auto w-full" style={{ borderRadius: radius }} />
                )}
                {p.cta_label && (
                  <div className="mt-4 text-center">
                    <a href="#form" className="inline-flex min-h-[48px] items-center px-6 font-extrabold" style={{ background: cta, color: ctaText, borderRadius: radius }}>{p.cta_label}</a>
                  </div>
                )}
              </section>
            );
          }
          if (b.type === "slider") {
            const imgs: any[] = Array.isArray(p.images) ? p.images : [];
            return (
              <section className={`${maxW} px-4 py-10`}>
                {p.title && <SectionTitle>{p.title}</SectionTitle>}
                <SliderBlock images={imgs} interval={p.interval} radius={radius} />
              </section>
            );
          }
          if (b.type === "countdown") {
            return <Countdown endsAt={p.ends_at} label={p.label} color={t.text_color} surface="#FFFFFF" />;
          }
          if (b.type === "price") {
            const now = Number(p.price) || Number(formContext?.pricing?.price) || 0;
            const old = Number(p.compare_at_price) || Number(formContext?.pricing?.compare_at_price) || 0;
            return (
              <section className={`${maxW} px-4 py-6 text-center`}>
                {p.label && <p className="text-sm font-bold" style={{ color: muted }}>{p.label}</p>}
                <div className="mt-2">
                  <PriceRow price={now} compareAt={old} badge={p.badge} primary={primary} />
                </div>
                {p.note && <p className="mt-2 text-sm" style={{ color: muted }}>{p.note}</p>}
                {p.cta_label && (
                  <a href={p.cta_href || "#form"} className="mt-4 inline-flex min-h-[50px] items-center px-8 text-base font-extrabold shadow-lg" style={{ background: cta, color: ctaText, borderRadius: radius }}>{p.cta_label}</a>
                )}
              </section>
            );
          }
          if (b.type === "form") {
            const submit = formContext?.onSubmit || (() => undefined);
            return (
              <FunnelFormBlock
                title={p.title}
                submitLabel={p.submit_label || p.button_label}
                primary={primary}
                cta={cta}
                radius={radius}
                surface={surface}
                text={t.text_color}
                muted={muted}
                pricing={formContext?.pricing}
                shipping={formContext?.shipping}
                onSubmit={submit}
                submitting={formContext?.submitting}
                error={formContext?.error}
                offers={formContext?.offers}
                selectedOfferIndex={formContext?.selectedOfferIndex}
                onSelectOffer={formContext?.onSelectOffer}
              />
            );
          }
          if (b.type === "button" && p.label) {
            const btnColor = /^#[0-9a-fA-F]{3,8}$/.test(String(p.color || "")) ? String(p.color) : cta;
            const outline = p.style === "outline";
            return (
              <div className="px-4 py-4" style={{ textAlign: p.align === "start" ? "start" : p.align === "end" ? "end" : "center" }}>
                <a
                  href={p.href || "#form"}
                  className="inline-flex min-h-[48px] items-center justify-center px-6 text-base font-extrabold shadow-md"
                  style={{ background: outline ? "transparent" : btnColor, color: outline ? btnColor : contrastText(btnColor), border: outline ? `2px solid ${btnColor}` : "none", borderRadius: radius, width: p.full_width ? "100%" : undefined }}
                >
                  {p.label}
                </a>
                {p.note && <p className="mt-2 text-xs" style={{ color: muted }}>{p.note}</p>}
              </div>
            );
          }
          if (b.type === "spacer") return <div style={{ height: Number(p.height) || 40 }} />;
          if (b.type === "divider") return <hr className="mx-4 my-2" style={{ borderColor: "#E2E8F0" }} />;
          return null;
        })();

        if (!content) return null;
        return (
          <div
            key={id}
            onClick={select}
            className={`${onSelect ? "tj-block-enter cursor-pointer transition ring-inset hover:ring-2 hover:ring-[color:var(--ftr-primary)]/40" : "tj-reveal"} ${active ? "ring-2 ring-[color:var(--ftr-primary)]" : ""}`}
          >
            {content}
          </div>
        );
      })}
      {blocks.length === 0 && <div className="p-10 text-center text-sm" style={{ color: muted }}>أضف مكوّناً لبدء بناء الصفحة.</div>}
    </div>
  );
}
