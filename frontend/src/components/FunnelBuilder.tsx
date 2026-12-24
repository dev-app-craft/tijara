import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, Check, ClipboardList, Code2, Copy, GalleryHorizontal, GripVertical, Heading, HelpCircle, Images,
  Loader2, Megaphone, MessageSquareQuote, MousePointerClick, PlayCircle, Plus, ShieldCheck, Smartphone, Sparkles, Tag, Timer, Trash2, Type, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import BlockRenderer, { type Block, type FormContext, type Tokens } from "./BlockRenderer";
import { normalizeTheme, type ThemeConfig } from "../lib/funnelTheme";

type FunnelLike = {
  id: number;
  store: number;
  slug: string;
  title: string;
  product: { id: number; name: string; price?: string; image?: string } | null;
  sales_config?: Record<string, any>;
  theme_config?: Partial<ThemeConfig>;
  custom_css?: string;
  blocks: Block[];
  thank_you_blocks: Block[];
};

const TOKENS: Tokens = {
  colors: { primary: "#4338CA", bg: "#FFFFFF", surface: "#EEF2FF", text: "#0F172A", muted: "#64748B" },
  radius: "14px",
  spacing: "lg",
};

type StepKey = "landing" | "thankyou";

const TYPE_META: Record<string, { label: string; icon: LucideIcon }> = {
  video: { label: "فيديو", icon: PlayCircle },
  slider: { label: "سلايدر صور", icon: Images },
  countdown: { label: "العد التنازلي", icon: Timer },
  price: { label: "السعر", icon: Tag },
  form: { label: "الفورم", icon: ClipboardList },
  button: { label: "زر", icon: MousePointerClick },
  heading: { label: "عنوان", icon: Heading },
  text: { label: "نص", icon: Type },
  hero: { label: "واجهة", icon: Heading },
  image: { label: "صورة", icon: Images },
  cta: { label: "زر دعوة", icon: MousePointerClick },
  ticker: { label: "شريط متحرك", icon: Megaphone },
  gallery: { label: "معرض صور", icon: GalleryHorizontal },
  benefits: { label: "مميزات المنتج", icon: Sparkles },
  testimonials: { label: "آراء العملاء", icon: MessageSquareQuote },
  faq: { label: "الأسئلة الشائعة", icon: HelpCircle },
  trust_badges: { label: "شارات الثقة", icon: ShieldCheck },
  custom_html: { label: "HTML/CSS مخصص", icon: Code2 },
};

const ADD_TYPES: { type: string; label: string; icon: LucideIcon; hint: string }[] = [
  { type: "video", label: "فيديو", icon: PlayCircle, hint: "YouTube أو MP4" },
  { type: "slider", label: "سلايدر صور", icon: Images, hint: "صور قابلة للتمرير" },
  { type: "countdown", label: "العد التنازلي", icon: Timer, hint: "تاريخ ومدة الانتهاء" },
  { type: "price", label: "السعر", icon: Tag, hint: "السعر والخصم" },
  { type: "form", label: "الفورم", icon: ClipboardList, hint: "نموذج الطلب المباشر" },
  { type: "button", label: "زر", icon: MousePointerClick, hint: "زر إجراء" },
  { type: "heading", label: "عنوان", icon: Heading, hint: "عنوان نصي" },
  { type: "text", label: "نص", icon: Type, hint: "فقرة نصية" },
  { type: "gallery", label: "معرض صور", icon: GalleryHorizontal, hint: "شبكة صور متجاوبة" },
  { type: "benefits", label: "مميزات المنتج", icon: Sparkles, hint: "أيقونات وعنوان ووصف" },
  { type: "testimonials", label: "آراء العملاء", icon: MessageSquareQuote, hint: "تقييم بالنجوم" },
  { type: "faq", label: "الأسئلة الشائعة", icon: HelpCircle, hint: "أسئلة قابلة للطي" },
  { type: "trust_badges", label: "شارات الثقة", icon: ShieldCheck, hint: "شارات الدفع عند الاستلام" },
  { type: "ticker", label: "شريط متحرك", icon: Megaphone, hint: "شريط فواصل بين الأقسام" },
  { type: "custom_html", label: "HTML/CSS مخصص", icon: Code2, hint: "كود آمن مُعزول" },
];

function newId() {
  return `blk-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function defaultProps(type: string, ctx: { productPrice: number; funnelSlug: string }): Record<string, any> {
  switch (type) {
    case "video":
      return { title: "", url: "" };
    case "slider":
      return { title: "", images: [] };
    case "countdown":
      return { label: "ينتهي العرض خلال", ends_at: new Date(Date.now() + 2 * 86400000).toISOString() };
    case "price":
      return { label: "عرض خاص", price: ctx.productPrice || 0, compare_at_price: null, badge: "", currency: "دج", cta_label: "اطلب الآن", cta_href: "#form" };
    case "form":
      return { title: "اطلب الآن", submit_label: "أرسل الطلب", funnel_slug: ctx.funnelSlug };
    case "button":
      return { label: "اطلب الآن", href: "#form", color: "", style: "solid", align: "center", full_width: false };
    case "heading":
      return { text: "" };
    case "text":
      return { html: "" };
    case "hero":
      return {
        heading: "", subheading: "", cta_label: "اشتر الآن", cta_href: "#form", rating: 4.8,
        benefits: ["الدفع عند الاستلام", "توصيل 58 ولاية", "معاينة قبل الدفع"], images: [],
      };
    case "ticker":
      return { items: ["دفع عند الاستلام", "توصيل 58 ولاية", "ضمان الاستبدال"], separator: "•" };
    case "gallery":
      return { title: "صور المنتج", columns: 2, images: [] };
    case "benefits":
      return { title: "لماذا هذا المنتج؟", subtitle: "مزايا تجعله اختيارك الأول", items: [{ icon: "sparkles", title: "جودة عالية", description: "مواد متينة تدوم طويلاً" }] };
    case "testimonials":
      return { title: "ماذا يقول عملاؤنا؟", subtitle: "آراء حقيقية من زبائن الجزائر", items: [{ name: "أمين ب.", city: "الجزائر", rating: 5, text: "منتج ممتاز والتوصيل كان سريعاً، دفعت عند الاستلام." }] };
    case "faq":
      return { title: "أسئلة شائعة", items: [{ question: "هل الدفع عند الاستلام؟", answer: "نعم، تدفع نقداً عند استلام الطلب بعد معاينته." }] };
    case "trust_badges":
      return {
        title: "",
        items: [
          { icon: "hand-coins", title: "الدفع عند الاستلام", description: "ادفع نقداً عند الباب" },
          { icon: "package", title: "معاينة قبل الدفع", description: "افتح الطلب وتأكد منه" },
          { icon: "truck", title: "توصيل سريع", description: "لجميع الولايات الـ 58" },
          { icon: "refresh", title: "استبدال مضمون", description: "حماية كاملة لمشترياتك" },
        ],
      };
    case "custom_html":
      return { html: '<div class="promo-box">\n  <h3>عرض خاص</h3>\n  <p>اكتب هنا أي كود HTML مخصص.</p>\n</div>', css: ".promo-box{padding:16px;border:1px dashed #4338CA;border-radius:14px;text-align:center}" };
    default:
      return {};
  }
}

function normalizeBlocks(raw: unknown): Block[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((b) => b && typeof b === "object" && typeof (b as any).type === "string").map((b: any) => ({
    id: typeof b.id === "string" && b.id ? b.id : newId(),
    type: b.type,
    props: b.props && typeof b.props === "object" ? { ...b.props } : {},
  }));
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function toDatetimeLocal(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocal(v: string) {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

function numVal(v: unknown) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const inputCls = "tj-input w-full";
const labelCls = "mb-1 block text-xs font-semibold text-[color:var(--tj-text-secondary)]";
const iconBtn = "tj-tap inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[color:var(--tj-border)] bg-[color:var(--tj-surface)] text-[color:var(--tj-text-secondary)] hover:text-[color:var(--tj-text)] disabled:opacity-40";

function parseTypedLines(text: string, keys: string[]): Record<string, string>[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split("|").map((s) => s.trim());
      const out: Record<string, string> = {};
      keys.forEach((k, i) => { out[k] = parts[i] || ""; });
      return out;
    });
}

function parseTestimonialLines(text: string): Record<string, any>[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split("|").map((s) => s.trim());
      const name = parts[0] || "";
      const rest = parts.slice(1);
      // Support both: name | city | rating | avatar | text  and  name | rating | text
      if (rest.length >= 4) {
        return { name, city: rest[0], rating: Number(rest[1]) || 5, avatar: rest[2], text: rest.slice(3).join(" | ") };
      }
      if (rest.length === 3) {
        const rating = Number(rest[0]);
        if (Number.isFinite(rating) && rating >= 1 && rating <= 5) {
          return { name, city: "", rating, avatar: "", text: rest.slice(1).join(" | ") };
        }
        return { name, city: rest[0], rating: 5, avatar: rest[1], text: rest[2] };
      }
      if (rest.length === 2) {
        return { name, city: rest[0], rating: 5, avatar: "", text: rest[1] };
      }
      return { name, city: "", rating: 5, avatar: "", text: rest[0] || "" };
    });
}

function BlockFields({
  block, onChange, funnelSlug,
}: {
  block: Block;
  onChange: (patch: Record<string, any>) => void;
  funnelSlug: string;
}) {
  const p = block.props || {};

  if (block.type === "video") {
    return (
      <div className="space-y-3">
        <label className="block"><span className={labelCls}>رابط الفيديو (YouTube أو MP4)</span>
          <input dir="ltr" className={inputCls} value={p.url || ""} onChange={(e) => onChange({ url: e.target.value })} placeholder="https://www.youtube.com/watch?v=..." />
        </label>
        <label className="block"><span className={labelCls}>العنوان (اختياري)</span>
          <input className={inputCls} value={p.title || ""} onChange={(e) => onChange({ title: e.target.value })} placeholder="شاهد الفيديو" />
        </label>
      </div>
    );
  }

  if (block.type === "slider") {
    const images: string[] = Array.isArray(p.images) ? p.images.map((img: any) => (typeof img === "string" ? img : img?.url || "")) : [];
    const setImages = (next: string[]) => onChange({ images: next });
    return (
      <div className="space-y-3">
        <label className="block"><span className={labelCls}>العنوان (اختياري)</span>
          <input className={inputCls} value={p.title || ""} onChange={(e) => onChange({ title: e.target.value })} />
        </label>
        <div>
          <span className={labelCls}>روابط الصور</span>
          <div className="space-y-2">
            {images.map((url, idx) => (
              <div key={idx} className="flex min-w-0 items-center gap-1.5">
                <input dir="ltr" className={`${inputCls} min-w-0 flex-1`} value={url} placeholder={`https://... صورة ${idx + 1}`} onChange={(e) => { const next = [...images]; next[idx] = e.target.value; setImages(next); }} />
                <button type="button" className={iconBtn} aria-label="تحريك الصورة للأعلى" disabled={idx === 0} onClick={() => setImages(moveItem(images, idx, idx - 1))}><ArrowUp className="h-4 w-4" /></button>
                <button type="button" className={iconBtn} aria-label="تحريك الصورة للأسفل" disabled={idx === images.length - 1} onClick={() => setImages(moveItem(images, idx, idx + 1))}><ArrowDown className="h-4 w-4" /></button>
                <button type="button" className={iconBtn} aria-label="حذف الصورة" onClick={() => setImages(images.filter((_, i) => i !== idx))}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
          <button type="button" className="tj-btn tj-btn-sm tj-tap mt-2 gap-1" onClick={() => setImages([...images, ""])}>
            <Plus className="h-4 w-4" aria-hidden="true" /> إضافة صورة
          </button>
        </div>
      </div>
    );
  }

  if (block.type === "countdown") {
    const endsAt = p.ends_at || "";
    const expired = endsAt && new Date(endsAt).getTime() < Date.now();
    return (
      <div className="space-y-3">
        <label className="block"><span className={labelCls}>العنوان</span>
          <input className={inputCls} value={p.label || ""} onChange={(e) => onChange({ label: e.target.value })} placeholder="ينتهي العرض خلال" />
        </label>
        <label className="block"><span className={labelCls}>تاريخ ووقت الانتهاء</span>
          <input dir="ltr" type="datetime-local" className={inputCls} value={toDatetimeLocal(endsAt)} onChange={(e) => onChange({ ends_at: fromDatetimeLocal(e.target.value) })} />
        </label>
        {expired ? <p className="text-xs font-medium text-[color:var(--tj-warning)]">التاريخ المحدد في الماضي؛ سيظهر العدّاد منتهياً (00:00:00).</p> : null}
      </div>
    );
  }

  if (block.type === "price") {
    const price = Number(p.price) || 0;
    const old = Number(p.compare_at_price) || 0;
    const pct = old > price && price > 0 ? Math.round((1 - price / old) * 100) : 0;
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block"><span className={labelCls}>السعر الحالي</span>
          <input dir="ltr" type="number" min="0" step="0.01" className={inputCls} value={p.price ?? ""} onChange={(e) => onChange({ price: numVal(e.target.value) ?? 0 })} />
        </label>
        <label className="block"><span className={labelCls}>السعر القديم</span>
          <input dir="ltr" type="number" min="0" step="0.01" className={inputCls} value={p.compare_at_price ?? ""} onChange={(e) => onChange({ compare_at_price: numVal(e.target.value) })} />
        </label>
        <label className="block"><span className={labelCls}>شارة الخصم (اتركها فارغة للحساب التلقائي)</span>
          <input className={inputCls} value={p.badge || ""} onChange={(e) => onChange({ badge: e.target.value })} placeholder={pct > 0 ? `وفّر ${pct}%` : "مثال: خصم 30%"} />
        </label>
        <label className="block"><span className={labelCls}>التسمية</span>
          <input className={inputCls} value={p.label || ""} onChange={(e) => onChange({ label: e.target.value })} />
        </label>
        <label className="block"><span className={labelCls}>نص زر الطلب</span>
          <input className={inputCls} value={p.cta_label || ""} onChange={(e) => onChange({ cta_label: e.target.value })} />
        </label>
        <label className="block"><span className={labelCls}>رابط زر الطلب</span>
          <input dir="ltr" className={inputCls} value={p.cta_href ?? "#form"} onChange={(e) => onChange({ cta_href: e.target.value })} />
        </label>
      </div>
    );
  }

  if (block.type === "form") {
    return (
      <div className="space-y-3">
        <p className="rounded-lg bg-[color:var(--tj-primary-soft)] px-3 py-2 text-xs text-[color:var(--tj-text-secondary)]">
          نموذج الطلب مرتبط تلقائياً بهذا الفانل (<span dir="ltr" className="font-mono">{funnelSlug}</span>)، وكل طلب يُحتسب في إحصائياته.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className={labelCls}>عنوان النموذج</span>
            <input className={inputCls} value={p.title || ""} onChange={(e) => onChange({ title: e.target.value, funnel_slug: funnelSlug })} />
          </label>
          <label className="block"><span className={labelCls}>نص زر الإرسال</span>
            <input className={inputCls} value={p.submit_label || ""} onChange={(e) => onChange({ submit_label: e.target.value, funnel_slug: funnelSlug })} />
          </label>
        </div>
      </div>
    );
  }

  if (block.type === "button") {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block"><span className={labelCls}>نص الزر</span>
          <input className={inputCls} value={p.label || ""} onChange={(e) => onChange({ label: e.target.value })} />
        </label>
        <label className="block"><span className={labelCls}>الإجراء (التمرير للفورم #form أو رابط)</span>
          <input dir="ltr" className={inputCls} value={p.href || ""} onChange={(e) => onChange({ href: e.target.value })} placeholder="#form" />
        </label>
        <label className="block"><span className={labelCls}>اللون</span>
          <div className="flex items-center gap-2">
            <input type="color" aria-label="اختيار اللون" className="h-9 w-12 cursor-pointer rounded-lg border border-[color:var(--tj-border)] bg-transparent" value={/^#[0-9a-fA-F]{6}$/.test(String(p.color || "")) ? p.color : "#4338CA"} onChange={(e) => onChange({ color: e.target.value })} />
            <input dir="ltr" className={inputCls} value={p.color || ""} onChange={(e) => onChange({ color: e.target.value })} placeholder="افتراضي (#4338CA)" />
          </div>
        </label>
        <label className="block"><span className={labelCls}>النمط</span>
          <select className={`${inputCls} tj-select`} value={p.style === "outline" ? "outline" : "solid"} onChange={(e) => onChange({ style: e.target.value })}>
            <option value="solid">ممتلئ</option>
            <option value="outline">محدّد</option>
          </select>
        </label>
        <label className="block"><span className={labelCls}>المحاذاة</span>
          <select className={`${inputCls} tj-select`} value={p.align || "center"} onChange={(e) => onChange({ align: e.target.value })}>
            <option value="center">وسط</option>
            <option value="start">بداية</option>
            <option value="end">نهاية</option>
          </select>
        </label>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-[color:var(--tj-text)]">
          <input type="checkbox" checked={Boolean(p.full_width)} onChange={(e) => onChange({ full_width: e.target.checked })} /> عرض كامل
        </label>
      </div>
    );
  }

  if (block.type === "heading") {
    return (
      <label className="block"><span className={labelCls}>نص العنوان</span>
        <input className={inputCls} value={p.text || p.heading || ""} onChange={(e) => onChange(block.props?.heading !== undefined && p.text === undefined ? { heading: e.target.value } : { text: e.target.value })} />
      </label>
    );
  }

  if (block.type === "text") {
    return (
      <label className="block"><span className={labelCls}>النص</span>
        <textarea rows={3} className="tj-textarea w-full" value={p.html || p.text || ""} onChange={(e) => onChange({ html: e.target.value })} />
      </label>
    );
  }

  if (block.type === "hero") {
    const images: string[] = (Array.isArray(p.images) ? p.images : []).map((x: any) => (typeof x === "string" ? x : x?.url || "")).filter(Boolean);
    const benefits: string[] = Array.isArray(p.benefits) ? p.benefits : [];
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className={labelCls}>العنوان البيعي</span><input className={inputCls} value={p.heading || ""} onChange={(e) => onChange({ heading: e.target.value })} /></label>
          <label className="block"><span className={labelCls}>الوصف</span><input className={inputCls} value={p.subheading || ""} onChange={(e) => onChange({ subheading: e.target.value })} /></label>
          <label className="block"><span className={labelCls}>نص الزر</span><input className={inputCls} value={p.cta_label || ""} onChange={(e) => onChange({ cta_label: e.target.value })} /></label>
          <label className="block"><span className={labelCls}>رابط الزر</span><input dir="ltr" className={inputCls} value={p.cta_href || "#form"} onChange={(e) => onChange({ cta_href: e.target.value })} /></label>
          <label className="block"><span className={labelCls}>التقييم (1 إلى 5 — اتركه فارغاً لإخفاء النجوم)</span><input dir="ltr" type="number" min="0" max="5" step="0.1" className={inputCls} value={p.rating ?? ""} onChange={(e) => onChange({ rating: numVal(e.target.value) })} /></label>
          <label className="block"><span className={labelCls}>شارة الخصم (اختياري)</span><input className={inputCls} value={p.badge || ""} onChange={(e) => onChange({ badge: e.target.value })} placeholder="تُحسب تلقائياً من السعر" /></label>
        </div>
        <label className="block"><span className={labelCls}>روابط صور المعرض (سطر لكل صورة)</span>
          <textarea dir="ltr" rows={3} className="tj-textarea w-full font-mono text-xs" value={images.join("\n")} onChange={(e) => onChange({ images: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} placeholder="https://..." />
        </label>
        <label className="block"><span className={labelCls}>المميزات السريعة (سطر لكل ميزة — حتى 3)</span>
          <textarea rows={3} className="tj-textarea w-full" value={benefits.join("\n")} onChange={(e) => onChange({ benefits: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 3) })} placeholder={"الدفع عند الاستلام\nتوصيل 58 ولاية\nمعاينة قبل الدفع"} />
        </label>
      </div>
    );
  }

  if (block.type === "custom_html") {
    return (
      <div className="space-y-3">
        <p className="rounded-lg bg-[color:var(--tj-primary-soft)] px-3 py-2 text-xs text-[color:var(--tj-text-secondary)]">
          الكود يُعقَّم في الخادم: تُحذف <span dir="ltr" className="font-mono">&lt;script&gt;</span> ومعالجات <span dir="ltr" className="font-mono">on*</span>، وتبقى CSS معزولة داخل هذا القسم فقط.
        </p>
        <label className="block"><span className={labelCls}>كود HTML</span>
          <textarea dir="ltr" rows={6} spellCheck={false} className="tj-textarea w-full font-mono text-xs" value={p.html || ""} onChange={(e) => onChange({ html: e.target.value })} />
        </label>
        <label className="block"><span className={labelCls}>أنماط CSS (معزولة داخل القسم)</span>
          <textarea dir="ltr" rows={5} spellCheck={false} className="tj-textarea w-full font-mono text-xs" value={p.css || ""} onChange={(e) => onChange({ css: e.target.value })} />
        </label>
      </div>
    );
  }

  if (block.type === "ticker") {
    const items: string[] = Array.isArray(p.items) ? p.items : [];
    return (
      <div className="space-y-3">
        <label className="block"><span className={labelCls}>عبارات الشريط (سطر لكل عبارة)</span>
          <textarea rows={3} className="tj-textarea w-full" value={items.join("\n")} onChange={(e) => onChange({ items: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} placeholder={"دفع عند الاستلام\nتوصيل 58 ولاية\nضمان الاستبدال"} />
        </label>
        <label className="block"><span className={labelCls}>الفاصل بين العبارات</span>
          <input className={inputCls} value={p.separator || "•"} onChange={(e) => onChange({ separator: e.target.value })} />
        </label>
      </div>
    );
  }

  if (block.type === "gallery") {
    const images: string[] = (Array.isArray(p.images) ? p.images : []).map((x: any) => (typeof x === "string" ? x : x?.url || "")).filter(Boolean);
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className={labelCls}>العنوان</span><input className={inputCls} value={p.title || ""} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <label className="block"><span className={labelCls}>عدد الصور في الصف</span>
            <select className={`${inputCls} tj-select`} value={Number(p.columns) === 3 ? "3" : "2"} onChange={(e) => onChange({ columns: Number(e.target.value) })}>
              <option value="2">صورتان</option>
              <option value="3">ثلاث صور</option>
            </select>
          </label>
        </div>
        <label className="block"><span className={labelCls}>روابط الصور (سطر لكل صورة)</span>
          <textarea dir="ltr" rows={4} className="tj-textarea w-full font-mono text-xs" value={images.join("\n")} onChange={(e) => onChange({ images: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} placeholder="https://..." />
        </label>
      </div>
    );
  }

  if (block.type === "benefits") {
    const items: any[] = Array.isArray(p.items) ? p.items : [];
    const text = items.map((it) => [it.icon || "sparkles", it.title || "", it.description || ""].join(" | ")).join("\n");
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className={labelCls}>العنوان</span><input className={inputCls} value={p.title || ""} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <label className="block"><span className={labelCls}>العنوان الفرعي</span><input className={inputCls} value={p.subtitle || ""} onChange={(e) => onChange({ subtitle: e.target.value })} /></label>
        </div>
        <label className="block"><span className={labelCls}>المميزات — كل سطر: الأيقونة | العنوان | الوصف</span>
          <textarea rows={4} className="tj-textarea w-full font-mono text-xs" dir="ltr" value={text} onChange={(e) => onChange({ items: parseTypedLines(e.target.value, ["icon", "title", "description"]) })} placeholder="battery | بطارية تدوم | شحن سريع خلال ساعة" />
          <span className="mt-1 block text-[11px] text-[color:var(--tj-text-secondary)]">أيقونات متاحة: sparkles, truck, shield, hand-coins, badge-check, clock, refresh, package, heart, battery, zap, award, wallet, gift, headphones, star, check</span>
        </label>
      </div>
    );
  }

  if (block.type === "testimonials") {
    const items: any[] = Array.isArray(p.items) ? p.items : [];
    const text = items.map((it) => [it.name || "", it.city || "", it.rating ?? 5, it.avatar || "", it.text || ""].join(" | ")).join("\n");
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className={labelCls}>العنوان</span><input className={inputCls} value={p.title || ""} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <label className="block"><span className={labelCls}>العنوان الفرعي</span><input className={inputCls} value={p.subtitle || ""} onChange={(e) => onChange({ subtitle: e.target.value })} /></label>
        </div>
        <label className="block"><span className={labelCls}>الآراء — كل سطر: الاسم | المدينة | التقييم | رابط الصورة (اختياري) | النص</span>
          <textarea rows={5} className="tj-textarea w-full font-mono text-xs" dir="ltr" value={text} onChange={(e) => onChange({ items: parseTestimonialLines(e.target.value) })} placeholder="أمين ب. | الجزائر | 5 | https://... | منتج ممتاز والتوصيل سريع" />
        </label>
      </div>
    );
  }

  if (block.type === "faq") {
    const items: any[] = Array.isArray(p.items) ? p.items : [];
    const text = items.map((it) => [it.question || "", it.answer || ""].join(" | ")).join("\n");
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className={labelCls}>العنوان</span><input className={inputCls} value={p.title || ""} onChange={(e) => onChange({ title: e.target.value })} /></label>
          <label className="block"><span className={labelCls}>العنوان الفرعي</span><input className={inputCls} value={p.subtitle || ""} onChange={(e) => onChange({ subtitle: e.target.value })} /></label>
        </div>
        <label className="block"><span className={labelCls}>الأسئلة — كل سطر: السؤال | الجواب</span>
          <textarea rows={4} className="tj-textarea w-full text-xs" value={text} onChange={(e) => onChange({ items: parseTypedLines(e.target.value, ["question", "answer"]) })} placeholder="هل الدفع عند الاستلام؟ | نعم، تدفع نقداً عند استلام الطلب" />
        </label>
      </div>
    );
  }

  if (block.type === "trust_badges") {
    const items: any[] = Array.isArray(p.items) ? p.items : [];
    const text = items.map((it) => [it.icon || "shield", it.title || "", it.description || ""].join(" | ")).join("\n");
    return (
      <div className="space-y-3">
        <label className="block"><span className={labelCls}>العنوان (اختياري)</span><input className={inputCls} value={p.title || ""} onChange={(e) => onChange({ title: e.target.value })} /></label>
        <label className="block"><span className={labelCls}>الشارات — كل سطر: الأيقونة | العنوان | الوصف</span>
          <textarea rows={4} className="tj-textarea w-full font-mono text-xs" dir="ltr" value={text} onChange={(e) => onChange({ items: parseTypedLines(e.target.value, ["icon", "title", "description"]) })} placeholder="hand-coins | الدفع عند الاستلام | ادفع نقداً عند الباب" />
        </label>
      </div>
    );
  }

  if (block.type === "image") {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block"><span className={labelCls}>رابط الصورة</span><input dir="ltr" className={inputCls} value={p.url || ""} onChange={(e) => onChange({ url: e.target.value })} /></label>
        <label className="block"><span className={labelCls}>النص البديل</span><input className={inputCls} value={p.alt || ""} onChange={(e) => onChange({ alt: e.target.value })} /></label>
      </div>
    );
  }

  if (block.type === "cta") {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block"><span className={labelCls}>نص الزر</span><input className={inputCls} value={p.label || ""} onChange={(e) => onChange({ label: e.target.value })} /></label>
        <label className="block"><span className={labelCls}>الرابط</span><input dir="ltr" className={inputCls} value={p.href || ""} onChange={(e) => onChange({ href: e.target.value })} /></label>
      </div>
    );
  }

  return <p className="text-xs text-[color:var(--tj-text-secondary)]">لا توجد خصائص قابلة للتعديل لهذا القسم.</p>;
}

function blockSummary(block: Block): string {
  const p = block.props || {};
  switch (block.type) {
    case "video": return p.title || p.url || "لم يتم ضبط رابط الفيديو";
    case "slider": return `${Array.isArray(p.images) ? p.images.filter(Boolean).length : 0} صورة`;
    case "countdown": return p.label || "عدّاد تنازلي";
    case "price": return p.price ? `${p.price} ${p.currency || "دج"}` : "حدّد السعر";
    case "form": return p.title || "نموذج الطلب";
    case "button": return p.label || "زر";
    case "heading": return p.text || p.heading || "عنوان";
    case "text": return (p.html || p.text || "نص").replace(/<[^>]+>/g, "").slice(0, 60);
    case "hero": return p.heading || "واجهة";
    case "image": return p.alt || p.url || "صورة";
    case "cta": return p.label || "زر دعوة";
    case "ticker": return (Array.isArray(p.items) ? p.items : []).join(" • ").slice(0, 60) || "شريط متحرك";
    case "gallery": return p.title || `${Array.isArray(p.images) ? p.images.length : 0} صورة`;
    case "benefits": return p.title || `${Array.isArray(p.items) ? p.items.length : 0} ميزة`;
    case "testimonials": return p.title || `${Array.isArray(p.items) ? p.items.length : 0} رأي`;
    case "faq": return p.title || `${Array.isArray(p.items) ? p.items.length : 0} سؤال`;
    case "trust_badges": return p.title || `${Array.isArray(p.items) ? p.items.length : 0} شارة ثقة`;
    case "custom_html": return p.html ? p.html.replace(/<[^>]+>/g, " ").trim().slice(0, 48) || "HTML/CSS مخصص" : "HTML/CSS مخصص";
    default: return block.type;
  }
}

function PhonePreview({
  blocks, step, theme, customCss, formContext,
}: {
  blocks: Block[];
  step: StepKey;
  theme: ThemeConfig;
  customCss: string;
  formContext?: FormContext;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [blocks, step]);

  return (
    <div className="relative mx-auto w-full max-w-[320px] py-6">
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[82%] w-[86%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] bg-[#4338CA]/15 blur-3xl dark:bg-[#4F46E5]/35" />
      <div
        className="relative mx-auto aspect-[797/1596] w-[292px] max-w-full"
        style={{
          filter: "drop-shadow(0 26px 32px rgba(15,23,42,0.22)) drop-shadow(0 10px 10px rgba(15,23,42,0.14)) drop-shadow(0 0 26px rgba(67,56,202,0.22))",
        }}
      >
        <div className="absolute inset-0 overflow-hidden" style={{ borderRadius: "17% / 8.5%", boxShadow: "0 0 0 1px rgba(15,23,42,0.06), 0 18px 40px -12px rgba(15,23,42,0.35)" }}>
          <div
            ref={scrollRef}
            onClickCapture={(e) => { if ((e.target as HTMLElement).closest("a")) e.preventDefault(); }}
            className="tj-scroll absolute overflow-y-auto bg-white"
            style={{ left: "6.2%", right: "6.2%", top: "3.45%", bottom: "3.4%", borderRadius: "40px", paddingTop: "52px", background: "#FFFFFF" }}
          >
            {blocks.length > 0 ? (
              <BlockRenderer blocks={blocks} tokens={TOKENS} theme={theme} customCss={customCss} formContext={formContext} />
            ) : (
              <div className="flex min-h-[420px] flex-col items-center justify-center gap-2 px-5 text-center text-slate-500">
                <Smartphone className="h-8 w-8 text-indigo-300" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-700">{step === "landing" ? "أضف أول قسم لتبدأ بناء صفحة الهبوط" : "أضف أقسام صفحة الشكر"}</p>
                <p className="text-xs">ستظهر المعاينة هنا لحظياً كما يراها الزبون.</p>
              </div>
            )}
          </div>
        </div>
        <img
          src="/mockups/iphone-frame.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute inset-0 z-10 h-full w-full select-none"
        />
      </div>
    </div>
  );
}

export default function FunnelBuilder({
  funnel, onUpdated, theme, customCss,
}: {
  funnel: FunnelLike;
  storeSlug?: string;
  onUpdated: (updated: any) => void;
  theme?: ThemeConfig;
  customCss?: string;
}) {
  const [landing, setLanding] = useState<Block[]>(() => normalizeBlocks(funnel.blocks));
  const [thanks, setThanks] = useState<Block[]>(() => normalizeBlocks(funnel.thank_you_blocks));
  const [step, setStep] = useState<StepKey>("landing");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  const [menuOpen, setMenuOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const onUpdatedRef = useRef(onUpdated);
  onUpdatedRef.current = onUpdated;
  const pendingRef = useRef<Record<string, unknown>>({});
  const timerRef = useRef<number | null>(null);
  const latestRef = useRef({ landing, thanks, store: funnel.store, id: funnel.id });
  latestRef.current = { landing, thanks, store: funnel.store, id: funnel.id };

  const productPrice = useMemo(() => Number(funnel.product?.price ?? 0) || 0, [funnel.product?.price]);
  const activeTheme = useMemo(() => normalizeTheme(theme || funnel.theme_config), [theme, funnel.theme_config]);
  const activeCss = customCss !== undefined ? customCss : (funnel.custom_css || "");
  const previewForm = useMemo<FormContext>(() => {
    const pricingRaw = funnel.sales_config?.pricing || {};
    const shipping = funnel.sales_config?.shipping || {};
    return {
      onSubmit: () => undefined,
      pricing: { price: productPrice, compare_at_price: Number(pricingRaw.compare_at_price) || 0, note: pricingRaw.note || "" },
      shipping: {
        mode: shipping.mode, cost: Number(shipping.cost) || 0, free_threshold: Number(shipping.free_threshold) || 0,
        home_cost: Number(shipping.home_cost) || 0, stopdesk_cost: Number(shipping.stopdesk_cost) || 0,
      },
      productName: funnel.product?.name || funnel.title,
      productImage: funnel.product?.image || "",
    };
  }, [funnel.sales_config, funnel.product?.name, funnel.product?.image, funnel.title, productPrice]);

  useEffect(() => {
    setLanding(normalizeBlocks(funnel.blocks));
    setThanks(normalizeBlocks(funnel.thank_you_blocks));
    setSelectedId(null);
    setStep("landing");
    setSaveError("");
    setSavedAt(null);
    pendingRef.current = {};
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  }, [funnel.id]);

  const flush = useCallback(async () => {
    const payload = pendingRef.current;
    if (!Object.keys(payload).length) return;
    pendingRef.current = {};
    setSaving(true);
    try {
      const updated = await api(`/api/v1/stores/${latestRef.current.store}/funnels/${latestRef.current.id}`, { method: "PATCH", json: payload });
      onUpdatedRef.current(updated);
      setSavedAt(Date.now());
      setSaveError("");
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }, []);

  const queueSave = useCallback((payload: Record<string, unknown>, immediate = false) => {
    pendingRef.current = { ...pendingRef.current, ...payload };
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (immediate) {
      void flush();
    } else {
      timerRef.current = window.setTimeout(() => { timerRef.current = null; void flush(); }, 400);
    }
  }, [flush]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const payload = pendingRef.current;
    if (Object.keys(payload).length) {
      pendingRef.current = {};
      api(`/api/v1/stores/${latestRef.current.store}/funnels/${latestRef.current.id}`, { method: "PATCH", json: payload })
        .then((updated) => onUpdatedRef.current(updated))
        .catch(() => {});
    }
  }, []);

  const isLanding = step === "landing";
  const activeBlocks = isLanding ? landing : thanks;

  function commit(next: { landing?: Block[]; thanks?: Block[] }, immediate = true) {
    if (next.landing) {
      setLanding(next.landing);
      queueSave({ blocks: next.landing }, immediate);
    }
    if (next.thanks) {
      setThanks(next.thanks);
      queueSave({ thank_you_blocks: next.thanks }, immediate);
    }
  }

  function setActive(next: Block[], immediate: boolean) {
    if (isLanding) commit({ landing: next }, immediate);
    else commit({ thanks: next }, immediate);
  }

  function addBlock(type: string) {
    const block: Block = { id: newId(), type, props: defaultProps(type, { productPrice, funnelSlug: funnel.slug }) };
    const next = [...activeBlocks, block];
    setActive(next, true);
    setSelectedId(block.id || null);
    setMenuOpen(false);
  }

  function updateBlockProps(id: string, patch: Record<string, any>) {
    const next = activeBlocks.map((b) => (b.id === id ? { ...b, props: { ...b.props, ...patch } } : b));
    setActive(next, false);
  }

  function moveBlock(from: number, to: number) {
    setActive(moveItem(activeBlocks, from, to), true);
  }

  function duplicateBlock(index: number) {
    const src = activeBlocks[index];
    const copy: Block = { id: newId(), type: src.type, props: JSON.parse(JSON.stringify(src.props || {})) };
    const next = [...activeBlocks];
    next.splice(index + 1, 0, copy);
    setActive(next, true);
    setSelectedId(copy.id || null);
  }

  function deleteBlock(index: number) {
    const removed = activeBlocks[index];
    const next = activeBlocks.filter((_, i) => i !== index);
    setActive(next, true);
    if (removed?.id === selectedId) setSelectedId(null);
  }

  function handleDrop(target: number) {
    if (dragIndex === null) return;
    moveBlock(dragIndex, target);
    setDragIndex(null);
    setDragOver(null);
  }

  const saveLabel = saving ? "جارٍ الحفظ…" : saveError ? "تعذّر الحفظ" : savedAt ? "تم الحفظ" : "الحفظ تلقائي";
  const previewBlocks = isLanding ? landing : thanks;

  return (
    <div className="grid min-w-0 gap-5 pb-24 lg:grid-cols-[minmax(0,1fr)_370px] lg:pb-2">
      {/* Mobile toggle */}
      <div className="flex gap-1.5 rounded-xl bg-[color:var(--tj-surface)] p-1 lg:hidden">
        <button type="button" onClick={() => setMobileView("edit")} aria-pressed={mobileView === "edit"} className={`tj-tap flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${mobileView === "edit" ? "bg-[color:var(--tj-card)] text-[color:var(--tj-primary)] shadow-sm" : "text-[color:var(--tj-text-secondary)]"}`}>
          التعديل
        </button>
        <button type="button" onClick={() => setMobileView("preview")} aria-pressed={mobileView === "preview"} className={`tj-tap flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${mobileView === "preview" ? "bg-[color:var(--tj-card)] text-[color:var(--tj-primary)] shadow-sm" : "text-[color:var(--tj-text-secondary)]"}`}>
          معاينة
        </button>
      </div>

      {/* Editor column */}
      <div className={`min-w-0 space-y-3 ${mobileView === "preview" ? "hidden lg:block" : ""}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 gap-1.5 rounded-xl bg-[color:var(--tj-surface)] p-1">
            <button type="button" onClick={() => { setStep("landing"); setSelectedId(null); }} aria-pressed={step === "landing"} className={`tj-tap rounded-lg px-3 py-1.5 text-sm font-semibold ${step === "landing" ? "bg-[color:var(--tj-card)] text-[color:var(--tj-primary)] shadow-sm" : "text-[color:var(--tj-text-secondary)]"}`}>
              صفحة الهبوط
            </button>
            <button type="button" onClick={() => { setStep("thankyou"); setSelectedId(null); }} aria-pressed={step === "thankyou"} className={`tj-tap rounded-lg px-3 py-1.5 text-sm font-semibold ${step === "thankyou" ? "bg-[color:var(--tj-card)] text-[color:var(--tj-primary)] shadow-sm" : "text-[color:var(--tj-text-secondary)]"}`}>
              صفحة الشكر
            </button>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium" aria-live="polite" style={{ color: saveError ? "var(--tj-danger)" : "var(--tj-text-secondary)" }}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : savedAt && !saveError ? <Check className="h-3.5 w-3.5" style={{ color: "#047857" }} aria-hidden="true" /> : null}
            {saveLabel}
          </span>
        </div>

        {saveError ? <p role="alert" className="rounded-lg px-3 py-2 text-xs" style={{ background: "var(--tj-danger-soft)", color: "var(--tj-danger)" }}>{saveError}</p> : null}

        <div className="relative">
          <button type="button" className="tj-btn tj-btn-sm tj-tap w-full gap-1.5 sm:w-auto" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
            {menuOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
            إضافة قسم
          </button>
          {menuOpen ? (
            <div className="mt-2 grid grid-cols-2 gap-2 rounded-xl border border-[color:var(--tj-border)] bg-[color:var(--tj-card)] p-2 shadow-lg sm:grid-cols-4">
              {ADD_TYPES.map((t) => (
                <button key={t.type} type="button" aria-label={`إضافة قسم ${t.label}`} onClick={() => addBlock(t.type)} className="tj-tap flex items-center gap-2 rounded-lg border border-[color:var(--tj-border)] bg-[color:var(--tj-surface)] px-2.5 py-2 text-start text-sm font-semibold text-[color:var(--tj-text)] hover:border-[color:var(--tj-primary)]">
                  <t.icon className="h-4 w-4 shrink-0 text-[color:var(--tj-primary)]" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate">{t.label}</span>
                    <span className="block truncate text-[10px] font-normal text-[color:var(--tj-text-secondary)]">{t.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {activeBlocks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[color:var(--tj-border)] bg-[color:var(--tj-card)] px-4 py-10 text-center">
            <p className="text-sm font-semibold text-[color:var(--tj-text)]">{isLanding ? "لا توجد أقسام بعد في صفحة الهبوط" : "لا توجد أقسام بعد في صفحة الشكر"}</p>
            <p className="mt-1 text-xs text-[color:var(--tj-text-secondary)]">اضغط «إضافة قسم» لاختيار فيديو أو سلايدر أو عدّاد أو سعر أو فورم أو زر.</p>
          </div>
        ) : (
          <ul className="space-y-2" aria-label={isLanding ? "أقسام صفحة الهبوط" : "أقسام صفحة الشكر"}>
            {activeBlocks.map((block, index) => {
              const meta = TYPE_META[block.type] || { label: block.type, icon: Type };
              const Icon = meta.icon;
              const isOpen = block.id === selectedId;
              return (
                <li
                  key={block.id || index}
                  onDragOver={(e) => { if (dragIndex !== null) { e.preventDefault(); setDragOver(index); } }}
                  onDrop={(e) => { e.preventDefault(); handleDrop(index); }}
                  className={`rounded-xl border bg-[color:var(--tj-card)] transition-colors ${dragOver === index && dragIndex !== index ? "border-[color:var(--tj-primary)] ring-2 ring-[color:var(--tj-primary)]/20" : isOpen ? "border-[color:var(--tj-primary)]" : "border-[color:var(--tj-border)]"}`}
                >
                  <div className="flex min-w-0 items-center gap-1.5 p-2">
                    <button
                      type="button"
                      draggable
                      aria-label={`سحب القسم ${index + 1} لإعادة الترتيب`}
                      title="اسحب لإعادة الترتيب"
                      onDragStart={(e) => { setDragIndex(index); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", String(index)); } catch { /* noop */ } }}
                      onDragEnd={() => { setDragIndex(null); setDragOver(null); }}
                      className={`${iconBtn} cursor-grab active:cursor-grabbing`}
                    >
                      <GripVertical className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => setSelectedId(isOpen ? null : block.id || null)} aria-expanded={isOpen} className="tj-tap flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-start">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--tj-primary-soft)] text-[color:var(--tj-primary)]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[color:var(--tj-text)]">{meta.label}</span>
                        <span className="block truncate text-xs text-[color:var(--tj-text-secondary)]">{blockSummary(block)}</span>
                      </span>
                    </button>
                    <button type="button" className={iconBtn} aria-label="تحريك للأعلى" disabled={index === 0} onClick={() => moveBlock(index, index - 1)}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
                    <button type="button" className={iconBtn} aria-label="تحريك للأسفل" disabled={index === activeBlocks.length - 1} onClick={() => moveBlock(index, index + 1)}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
                    <button type="button" className={iconBtn} aria-label="تكرار القسم" onClick={() => duplicateBlock(index)}><Copy className="h-4 w-4" aria-hidden="true" /></button>
                    <button type="button" className={`${iconBtn} hover:!text-[color:var(--tj-danger)]`} aria-label="حذف القسم" onClick={() => deleteBlock(index)}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                  </div>
                  {isOpen && block.id ? (
                    <div className="border-t border-[color:var(--tj-border)] p-3">
                      <BlockFields block={block} funnelSlug={funnel.slug} onChange={(patch) => updateBlockProps(block.id as string, patch)} />
                      {isLanding && block.type === "form" && block.props?.funnel_slug !== funnel.slug ? (
                        <button type="button" className="tj-btn tj-btn-sm tj-tap mt-2" onClick={() => updateBlockProps(block.id as string, { funnel_slug: funnel.slug })}>ربط الفورم بهذا الفانل</button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-[11px] text-[color:var(--tj-text-secondary)]">اسحب المقبض لإعادة الترتيب، أو استخدم الأسهم. كل تعديل يُحفظ تلقائياً عبر الـ API.</p>
      </div>

      {/* Preview column */}
      <div className={`min-w-0 self-start lg:sticky lg:top-6 ${mobileView === "edit" ? "hidden lg:block" : ""}`}>
        <div className="rounded-2xl border border-[color:var(--tj-border)] bg-[color:var(--tj-card)] p-3">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[color:var(--tj-text)]">
              <Smartphone className="h-4 w-4 text-[color:var(--tj-primary)]" aria-hidden="true" /> معاينة حية
            </span>
            <div className="flex gap-1 rounded-lg bg-[color:var(--tj-surface)] p-0.5 text-xs font-semibold">
              <button type="button" onClick={() => setStep("landing")} aria-pressed={step === "landing"} className={`tj-tap rounded-md px-2 py-1 ${step === "landing" ? "bg-[color:var(--tj-card)] text-[color:var(--tj-primary)] shadow-sm" : "text-[color:var(--tj-text-secondary)]"}`}>الهبوط</button>
              <button type="button" onClick={() => setStep("thankyou")} aria-pressed={step === "thankyou"} className={`tj-tap rounded-md px-2 py-1 ${step === "thankyou" ? "bg-[color:var(--tj-card)] text-[color:var(--tj-primary)] shadow-sm" : "text-[color:var(--tj-text-secondary)]"}`}>الشكر</button>
            </div>
          </div>
          <PhonePreview
            blocks={
              step === "landing" && !previewBlocks.some((b) => b.type === "form")
                ? [...previewBlocks, { id: "auto-cod-form", type: "form", props: { title: "اطلب الآن — الدفع عند الاستلام", submit_label: "اشتر الآن" } }]
                : previewBlocks
            }
            step={step}
            theme={activeTheme}
            customCss={activeCss}
            formContext={previewForm}
          />
          <p className="mt-1 text-center text-[11px] text-[color:var(--tj-text-secondary)]">معاينة تقريبية — تظهر التعديلات فوراً</p>
        </div>
      </div>
    </div>
  );
}
