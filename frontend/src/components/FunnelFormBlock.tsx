import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Building2, Check, Home, MapPin, Phone, ShoppingBag, Truck, User } from "lucide-react";
import { loadCommunes, loadWilayas, communesOf, type Wilaya } from "../lib/geo";
import { contrastText, formatDzd } from "../lib/funnelTheme";

export type FunnelOrderPayload = {
  customer_name: string;
  phone: string;
  wilaya_code: string;
  commune_code: string;
  address: string;
  delivery_method: "home" | "stopdesk";
  website?: string;
  offer_index?: number;
  form_opened_at?: number;
};

export type FunnelOffer = {
  index: number;
  title: string;
  quantity: number;
  price: number;
  compare_at_price: number;
  badge: string;
  free_shipping: boolean;
  note: string;
};

export type FunnelPricing = { price?: number; compare_at_price?: number; note?: string; title?: string };
export type FunnelShipping = {
  mode?: string;
  cost?: number;
  free_threshold?: number;
  home_cost?: number;
  stopdesk_cost?: number;
};

const fieldBase =
  "w-full rounded-[var(--ftr-radius-sm)] border bg-white px-3.5 py-3 text-sm outline-none transition focus:border-[color:var(--ftr-primary)] focus:ring-4 focus:ring-[color:var(--ftr-primary)]/15";

export default function FunnelFormBlock({
  title, submitLabel, primary, cta, radius, surface, text, muted, onSubmit, submitting, error, pricing, shipping,
  offers = [], selectedOfferIndex = null, onSelectOffer,
}: {
  title?: string;
  submitLabel?: string;
  primary: string;
  cta?: string;
  radius: string;
  surface?: string;
  text?: string;
  muted?: string;
  onSubmit: (payload: FunnelOrderPayload) => void;
  submitting?: boolean;
  error?: string;
  pricing?: FunnelPricing;
  shipping?: FunnelShipping;
  offers?: FunnelOffer[];
  selectedOfferIndex?: number | null;
  onSelectOffer?: (index: number | null) => void;
}) {
  const openedAt = useRef(Math.floor(Date.now() / 1000));
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [form, setForm] = useState<FunnelOrderPayload>({
    customer_name: "", phone: "", wilaya_code: "", commune_code: "", address: "", delivery_method: "home", website: "",
  });
  const [localError, setLocalError] = useState("");
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let alive = true;
    loadWilayas().then((w) => { if (alive) setWilayas(w); }).catch(() => {});
    loadCommunes().catch(() => {});
    return () => { alive = false; };
  }, []);

  const communes = useMemo(() => (form.wilaya_code ? communesOf(form.wilaya_code) : []), [form.wilaya_code]);

  function update<K extends keyof FunnelOrderPayload>(key: K, value: FunnelOrderPayload[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const selectedOffer = selectedOfferIndex === null ? null : offers.find((o) => o.index === selectedOfferIndex) || null;
  const productPrice = selectedOffer ? selectedOffer.price : Math.max(0, Number(pricing?.price) || 0);
  const comparePrice = selectedOffer ? selectedOffer.compare_at_price : Math.max(0, Number(pricing?.compare_at_price) || 0);
  const freeThreshold = Math.max(0, Number(shipping?.free_threshold) || 0);
  const rawHome = Number(shipping?.home_cost ?? shipping?.cost ?? 0) || 0;
  const rawStop = Number(shipping?.stopdesk_cost ?? shipping?.cost ?? 0) || 0;
  const freeShipping = Boolean(selectedOffer?.free_shipping) || (freeThreshold > 0 && productPrice >= freeThreshold);
  const homeCost = freeShipping ? 0 : Math.max(0, rawHome);
  const stopCost = freeShipping ? 0 : Math.max(0, rawStop);
  const deliveryCost = form.delivery_method === "home" ? homeCost : stopCost;
  const total = productPrice + deliveryCost;

  const errors: Partial<Record<keyof FunnelOrderPayload, string>> = {};
  if (touched.customer_name && form.customer_name.trim().length < 2) errors.customer_name = "أدخل الاسم الكامل (حرفان على الأقل).";
  const cleanPhone = form.phone.replace(/[\s-]/g, "");
  if (touched.phone && !/^\d{9,15}$/.test(cleanPhone)) errors.phone = "رقم غير صحيح — أدخل 9 إلى 15 رقماً.";
  if (touched.wilaya_code && !form.wilaya_code) errors.wilaya_code = "اختر ولايتك.";
  if (touched.commune_code && !form.commune_code) errors.commune_code = "اختر البلدية.";
  if (touched.address && form.delivery_method === "home" && form.address.trim().length < 5) errors.address = "أدخل عنواناً واضحاً (5 أحرف على الأقل).";

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError("");
    const name = form.customer_name.trim();
    const phone = form.phone.replace(/[\s-]/g, "");
    if (name.length < 2) return setLocalError("يرجى إدخال الاسم الكامل.");
    if (!/^\d{9,15}$/.test(phone)) return setLocalError("يرجى إدخال رقم هاتف صحيح (9 إلى 15 رقماً).");
    if (!form.wilaya_code) return setLocalError("يرجى اختيار الولاية.");
    if (!form.commune_code) return setLocalError("يرجى اختيار البلدية.");
    if (form.delivery_method === "home" && form.address.trim().length < 5) return setLocalError("يرجى إدخال عنوان واضح (5 أحرف على الأقل).");
    const payload: FunnelOrderPayload = {
      ...form,
      customer_name: name,
      phone,
      address: form.address.trim(),
      form_opened_at: openedAt.current,
    };
    if (selectedOffer) payload.offer_index = selectedOffer.index;
    onSubmit(payload);
  }

  const shownError = localError || error;
  const options = [
    { value: "home" as const, label: "إلى المنزل", hint: "التوصيل إلى باب منزلك", cost: homeCost, Icon: Home },
    { value: "stopdesk" as const, label: "إلى المكتب", hint: "استلام من مكتب التوصيل", cost: stopCost, Icon: Building2 },
  ];

  const inputStyle = { borderColor: "#E2E8F0", color: text || "#0F172A", fontFamily: "inherit" };

  return (
    <section id="form" className="mx-auto w-full max-w-xl scroll-mt-6 px-4 py-8">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="relative overflow-hidden rounded-[var(--ftr-radius)] border bg-white p-4 shadow-[0_18px_45px_-24px_rgba(15,23,42,0.35)] sm:p-6"
        style={{ borderColor: "#E2E8F0", color: text || "#0F172A" }}
      >
        <div className="mb-5 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold" style={{ background: `${primary}14`, color: primary }}>
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" /> الدفع عند الاستلام
          </span>
          <h3 className="mt-3 text-xl font-extrabold tracking-tight sm:text-2xl">{title || "املأ معلومات التوصيل"}</h3>
          <p className="mt-1 text-xs font-medium" style={{ color: muted || "#475569" }}>ادفع نقداً عند استلام الطلب — التوصيل متوفر لـ 58 ولاية.</p>
        </div>

        {offers.length > 0 ? (
          <div className="mb-5">
            <span className="mb-2 block text-sm font-bold">اختر العرض المناسب</span>
            <div className="grid gap-2.5" role="radiogroup" aria-label="العروض">
              {offers.map((offer) => {
                const active = selectedOfferIndex === offer.index;
                return (
                  <button
                    key={offer.index}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onSelectOffer?.(offer.index)}
                    className="flex w-full items-start justify-between gap-3 rounded-[var(--ftr-radius-sm)] border-2 p-3 text-start transition"
                    style={{
                      borderColor: active ? primary : "#E2E8F0",
                      background: active ? `${primary}0D` : "#FFFFFF",
                      boxShadow: active ? `0 0 0 3px ${primary}1F` : "none",
                    }}
                  >
                    <span className="flex min-w-0 items-start gap-2.5">
                      <span
                        className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                        style={{ borderColor: active ? primary : "#CBD5E1", background: active ? primary : "#FFFFFF", color: "#FFFFFF" }}
                        aria-hidden="true"
                      >
                        {active ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-extrabold">{offer.title || `${offer.quantity} قطع`}</span>
                          {offer.badge ? (
                            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: `${primary}18`, color: primary }}>{offer.badge}</span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-[11px] font-medium" style={{ color: muted || "#475569" }}>
                          {offer.quantity > 1 ? `${offer.quantity} قطع` : "قطعة واحدة"}
                          {offer.free_shipping ? " • توصيل مجاني" : ""}
                        </span>
                        {offer.note ? <span className="mt-1 block text-[11px] leading-4" style={{ color: muted || "#475569" }}>{offer.note}</span> : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-end">
                      <span className="block text-sm font-extrabold tabular-nums" style={{ color: primary }}>{formatDzd(offer.price)}</span>
                      {offer.compare_at_price > offer.price ? (
                        <span className="block text-[11px] tabular-nums line-through" style={{ color: muted || "#94A3B8" }}>{formatDzd(offer.compare_at_price)}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="space-y-3.5">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">الاسم الكامل *</span>
            <span className="relative block">
              <User className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: muted || "#94A3B8" }} aria-hidden="true" />
              <input
                required
                name="customer_name"
                autoComplete="name"
                value={form.customer_name}
                onChange={(e) => update("customer_name", e.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, customer_name: true }))}
                className={`${fieldBase} ps-10`}
                style={inputStyle}
                placeholder="مثال: محمد أمين"
                aria-invalid={Boolean(errors.customer_name)}
              />
            </span>
            {errors.customer_name ? <span className="mt-1 block text-xs font-medium text-red-600">{errors.customer_name}</span> : null}
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">رقم الهاتف *</span>
            <span className="relative block">
              <Phone className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: muted || "#94A3B8" }} aria-hidden="true" />
              <input
                required
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                dir="ltr"
                value={form.phone}
                onChange={(e) => update("phone", e.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, phone: true }))}
                className={`${fieldBase} ps-10 text-start tabular-nums`}
                style={inputStyle}
                placeholder="05XXXXXXXX"
                aria-invalid={Boolean(errors.phone)}
              />
            </span>
            {errors.phone ? <span className="mt-1 block text-xs font-medium text-red-600">{errors.phone}</span> : null}
          </label>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="block min-w-0">
              <span className="mb-1.5 block text-sm font-semibold">الولاية *</span>
              <span className="relative block">
                <MapPin className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: muted || "#94A3B8" }} aria-hidden="true" />
                <select
                  required
                  name="wilaya_code"
                  value={form.wilaya_code}
                  onChange={(e) => setForm((p) => ({ ...p, wilaya_code: e.target.value, commune_code: "" }))}
                  onBlur={() => setTouched((t) => ({ ...t, wilaya_code: true }))}
                  className={`${fieldBase} appearance-none ps-10`}
                  style={inputStyle}
                  aria-invalid={Boolean(errors.wilaya_code)}
                >
                  <option value="">اختر الولاية</option>
                  {wilayas.map((w) => <option key={w.code} value={w.code}>{w.code} — {w.name_ar}</option>)}
                </select>
              </span>
              {errors.wilaya_code ? <span className="mt-1 block text-xs font-medium text-red-600">{errors.wilaya_code}</span> : null}
            </label>
            <label className="block min-w-0">
              <span className="mb-1.5 block text-sm font-semibold">البلدية *</span>
              <select
                required
                name="commune_code"
                value={form.commune_code}
                onChange={(e) => update("commune_code", e.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, commune_code: true }))}
                className={fieldBase}
                style={inputStyle}
                disabled={!form.wilaya_code}
                aria-invalid={Boolean(errors.commune_code)}
              >
                <option value="">{form.wilaya_code ? "اختر البلدية" : "اختر الولاية أولاً"}</option>
                {communes.map((c) => <option key={c.code} value={c.code}>{c.name_ar}</option>)}
              </select>
              {errors.commune_code ? <span className="mt-1 block text-xs font-medium text-red-600">{errors.commune_code}</span> : null}
            </label>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-semibold">طريقة التوصيل *</span>
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="طريقة التوصيل">
              {options.map(({ value, label, hint, cost, Icon }) => {
                const active = form.delivery_method === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => update("delivery_method", value)}
                    className="relative flex min-h-[76px] flex-col items-start gap-1 rounded-[var(--ftr-radius-sm)] border-2 p-3 text-start transition"
                    style={{
                      borderColor: active ? primary : "#E2E8F0",
                      background: active ? `${primary}0D` : "#FFFFFF",
                      boxShadow: active ? `0 0 0 3px ${primary}1F` : "none",
                    }}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                        <Icon className="h-4 w-4" style={{ color: active ? primary : muted || "#475569" }} aria-hidden="true" />
                        {label}
                      </span>
                      <span
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                        style={{ borderColor: active ? primary : "#CBD5E1", background: active ? primary : "#FFFFFF", color: "#FFFFFF" }}
                        aria-hidden="true"
                      >
                        {active ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
                      </span>
                    </span>
                    <span className="text-[11px] leading-4" style={{ color: muted || "#475569" }}>{hint}</span>
                    <span className="mt-auto text-xs font-bold tabular-nums" style={{ color: cost === 0 ? "#047857" : primary }}>
                      {cost === 0 ? "توصيل مجاني" : formatDzd(cost)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">العنوان {form.delivery_method === "home" ? "*" : "(اختياري)"}</span>
            <textarea
              required={form.delivery_method === "home"}
              name="address"
              rows={2}
              value={form.address}
              onChange={(e) => update("address", e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, address: true }))}
              className={fieldBase}
              style={inputStyle}
              placeholder="الحي، الشارع، رقم المنزل..."
              aria-invalid={Boolean(errors.address)}
            />
            {errors.address ? <span className="mt-1 block text-xs font-medium text-red-600">{errors.address}</span> : null}
          </label>

          <div aria-hidden="true" className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label>
              Website
              <input tabIndex={-1} autoComplete="off" name="website" value={form.website || ""} onChange={(e) => update("website", e.target.value)} />
            </label>
          </div>
        </div>

        <div className="mt-5 rounded-[var(--ftr-radius-sm)] border p-3.5" style={{ background: surface || "#F8FAFC", borderColor: "#E2E8F0" }}>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: muted || "#475569" }}>
              <ShoppingBag className="h-4 w-4" aria-hidden="true" /> {selectedOffer ? selectedOffer.title || `${selectedOffer.quantity} قطع` : "المنتجات"}
            </span>
            <span className="font-bold tabular-nums">{formatDzd(productPrice)}</span>
          </div>
          {comparePrice > productPrice ? (
            <p className="mt-0.5 text-start text-[11px] tabular-nums" style={{ color: muted || "#475569" }}>
              بدل <span className="line-through">{formatDzd(comparePrice)}</span> — توفير {formatDzd(comparePrice - productPrice)}
            </p>
          ) : null}
          <div className="mt-2 flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: muted || "#475569" }}>
              <Truck className="h-4 w-4" aria-hidden="true" /> التوصيل ({form.delivery_method === "home" ? "إلى المنزل" : "إلى المكتب"})
            </span>
            <span className="font-bold tabular-nums" style={{ color: deliveryCost === 0 ? "#047857" : undefined }}>
              {deliveryCost === 0 ? "مجاني" : formatDzd(deliveryCost)}
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t pt-3" style={{ borderColor: "#E2E8F0" }}>
            <span className="text-base font-extrabold">المجموع</span>
            <span className="text-xl font-extrabold tabular-nums" style={{ color: primary }}>{formatDzd(total)}</span>
          </div>
        </div>

        {shownError ? (
          <p role="alert" className="mt-3 rounded-lg px-3 py-2 text-sm font-medium" style={{ background: "#FEF2F2", color: "#B91C1C" }}>{shownError}</p>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 px-6 text-base font-extrabold text-white shadow-[0_14px_28px_-12px_rgba(249,115,22,0.65)] transition active:scale-[0.99] disabled:opacity-60"
          style={{ background: cta || primary, borderRadius: radius, color: contrastText(cta || primary) }}
        >
          {submitting ? "جارٍ إرسال الطلب…" : (submitLabel || "اشتر الآن")}
          {!submitting ? (
            <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold tabular-nums">{formatDzd(total)}</span>
          ) : null}
        </button>
        <p className="mt-2.5 text-center text-[11px] font-medium" style={{ color: muted || "#475569" }}>
          الدفع نقداً عند الاستلام — معاينة المنتج قبل الدفع متاحة.
        </p>
      </form>
    </section>
  );
}
