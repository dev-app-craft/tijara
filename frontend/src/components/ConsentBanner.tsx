import { useState } from "react";
import { hasTracking, isConsentRequired, readConsent, saveConsent, type TrackingConfig } from "../lib/tracking";

type Props = {
  slug: string;
  config: TrackingConfig | null | undefined;
  onSaved?: (choice: { analytics: boolean; marketing: boolean }) => void;
};

const TEXT = {
  ar: {
    title: "خصوصية الزوار والتتبع",
    body: "نستخدم أدوات تحليل وتسويق لتحسين تجربة التسوق وقياس الحملات. لن نحمّل أي أداة تتبع قبل موافقتك، ويمكنك اختيار ما تسمح به.",
    analytics: "التحليلات (Google Analytics / Tag Manager)",
    marketing: "التسويق (Meta Pixel / TikTok Pixel)",
    acceptAll: "قبول الكل",
    rejectAll: "رفض غير الضروري",
    save: "حفظ الاختيار",
  },
  fr: {
    title: "Confidentialité et suivi",
    body: "Nous utilisons des outils d'analyse et de marketing pour améliorer votre expérience et mesurer nos campagnes. Aucun outil n'est chargé avant votre accord.",
    analytics: "Analyses (Google Analytics / Tag Manager)",
    marketing: "Marketing (Meta Pixel / TikTok Pixel)",
    acceptAll: "Tout accepter",
    rejectAll: "Refuser le non essentiel",
    save: "Enregistrer mes choix",
  },
  en: {
    title: "Privacy and tracking",
    body: "We use analytics and marketing tools to improve shopping and measure campaigns. No tracking tool loads before you agree.",
    analytics: "Analytics (Google Analytics / Tag Manager)",
    marketing: "Marketing (Meta Pixel / TikTok Pixel)",
    acceptAll: "Accept all",
    rejectAll: "Reject non-essential",
    save: "Save choices",
  },
} as const;

function currentLocale(): keyof typeof TEXT {
  try {
    const saved = localStorage.getItem("tijara_locale");
    if (saved === "fr" || saved === "en" || saved === "ar") return saved;
  } catch {
    // ignore
  }
  return "ar";
}

export default function ConsentBanner({ slug, config, onSaved }: Props) {
  const locale = currentLocale();
  const labels = TEXT[locale];
  const initial = readConsent(slug);
  const [hidden, setHidden] = useState(Boolean(initial));
  const [analytics, setAnalytics] = useState(initial?.analytics ?? false);
  const [marketing, setMarketing] = useState(initial?.marketing ?? false);

  if (!config || !hasTracking(config) || !isConsentRequired(config) || hidden) return null;

  const apply = (choice: { analytics: boolean; marketing: boolean }) => {
    saveConsent(slug, config, choice);
    setHidden(true);
    onSaved?.(choice);
  };

  return (
    <div
      role="dialog"
      aria-label={labels.title}
      aria-live="polite"
      dir={locale === "ar" ? "rtl" : "ltr"}
      className="fixed inset-x-0 bottom-0 z-[80] mx-auto w-full max-w-3xl p-3 sm:p-4"
    >
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-2xl">
        <p className="text-sm font-bold text-[#0F172A]">{labels.title}</p>
        <p className="mt-1 text-xs leading-5 text-[#475569]">{labels.body}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs text-[#0F172A]">
            <input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} />
            <span>{labels.analytics}</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs text-[#0F172A]">
            <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
            <span>{labels.marketing}</span>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => apply({ analytics: true, marketing: true })}
            className="rounded-xl bg-[#4338CA] px-3 py-2 text-xs font-semibold text-white"
          >
            {labels.acceptAll}
          </button>
          <button
            type="button"
            onClick={() => apply({ analytics: false, marketing: false })}
            className="rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs font-semibold text-[#0F172A]"
          >
            {labels.rejectAll}
          </button>
          <button
            type="button"
            onClick={() => apply({ analytics, marketing })}
            className="rounded-xl border border-[#4338CA] px-3 py-2 text-xs font-semibold text-[#4338CA]"
          >
            {labels.save}
          </button>
        </div>
      </div>
    </div>
  );
}
