import type { CSSProperties } from "react";

export type Block = { id?: string; type: string; props: Record<string, any> };
export type Tokens = { colors?: Record<string, string>; font?: string; radius?: string; spacing?: string };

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
  { type: "faq", label: "الأسئلة الشائعة", fields: [{ key: "title", label: "العنوان", kind: "text" }] },
  { type: "shipping_info", label: "معلومات التوصيل", fields: [{ key: "title", label: "العنوان", kind: "text" }] },
  { type: "spacer", label: "مساحة فارغة", fields: [{ key: "height", label: "الارتفاع (px)", kind: "number" }] },
  { type: "divider", label: "فاصل", fields: [] },
];

function tokenStyle(tokens: Tokens): CSSProperties {
  const c = tokens?.colors || {};
  return {
    ["--tj-primary" as any]: c.primary || "#0F766E",
    ["--tj-bg" as any]: c.bg || "#ffffff",
    ["--tj-surface" as any]: c.surface || "#F0FDFA",
    ["--tj-text" as any]: c.text || "#111827",
    ["--tj-muted" as any]: c.muted || "#6B7280",
    ["--tj-radius" as any]: tokens?.radius || "8px",
    fontFamily: tokens?.font === "serif" ? "Georgia, 'Noto Naskh Arabic', serif" : undefined,
  } as CSSProperties;
}

export default function BlockRenderer({ blocks, tokens, selectedId, onSelect }: { blocks: Block[]; tokens: Tokens; selectedId?: string | null; onSelect?: (id: string) => void }) {
  const c = (tokens?.colors || {}) as Record<string, string>;
  const primary = c.primary || "#0F766E";
  const radius = tokens?.radius || "8px";
  const pad = tokens?.spacing === "xl" ? "py-20 px-6" : tokens?.spacing === "lg" ? "py-14 px-6" : "py-10 px-5";

  return (
    <div dir="rtl" style={tokenStyle(tokens)} className="min-h-full" >
      {blocks.map((b, i) => {
        const id = b.id || `b${i + 1}`;
        const p = b.props || {};
        const active = selectedId === id;
        return (
          <div
            key={id}
            onClick={(e) => { if (onSelect) { e.stopPropagation(); onSelect(id); } }}
            className={`tj-block-enter ${onSelect ? "cursor-pointer transition ring-inset hover:ring-2 hover:ring-[color:var(--tj-accent)]" : ""} ${active ? "ring-2 ring-[color:var(--tj-accent)]" : ""}`}
          >
            {b.type === "hero" && (
              <section className={`${pad} text-center`} style={{ background: `linear-gradient(135deg, ${c.surface || "#F0FDFA"}, ${c.bg || "#fff"})` }}>
                <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight" style={{ color: c.text }}>{p.heading || "عنوان الصفحة"}</h1>
                {p.subheading && <p className="mt-4 text-base sm:text-lg max-w-2xl mx-auto" style={{ color: c.muted }}>{p.subheading}</p>}
                {p.image_url && <img src={p.image_url} alt="" className="mt-6 mx-auto rounded-xl max-h-72 object-cover" />}
                {p.cta_label && (
                  <a href={p.cta_href || "#"} className="inline-block mt-6 px-6 py-3 font-semibold text-white shadow" style={{ background: primary, borderRadius: radius }}>{p.cta_label}</a>
                )}
              </section>
            )}
            {b.type === "heading" && (
              <div className="px-5 pt-8 pb-2"><h2 className="text-2xl sm:text-3xl font-bold" style={{ color: c.text }}>{p.text || "عنوان"}</h2></div>
            )}
            {b.type === "text" && (
              <div className={`${pad} leading-8`} style={{ color: c.text }} dangerouslySetInnerHTML={{ __html: p.html || "" }} />
            )}
            {b.type === "image" && p.url && (
              <figure className="px-5 py-6"><img src={p.url} alt={p.alt || ""} className="rounded-xl w-full object-cover" style={{ borderRadius: radius }} />{p.caption && <figcaption className="mt-2 text-sm text-center" style={{ color: c.muted }}>{p.caption}</figcaption>}</figure>
            )}
            {b.type === "cta" && p.label && (
              <div className="px-5 py-6 text-center"><a href={p.href || "#"} className="inline-block px-6 py-3 font-semibold text-white" style={{ background: primary, borderRadius: radius }}>{p.label}</a></div>
            )}
            {b.type === "product_card" && (
              <div className="px-5 py-6"><div className="rounded-xl border p-5 max-w-sm" style={{ borderColor: c.surface, background: c.surface }}>
                <p className="text-sm" style={{ color: c.muted }}>منتج #{p.product_id || "—"}</p>
                <p className="font-bold mt-1" style={{ color: c.text }}>بطاقة المنتج تُحمَّل من المتجر</p>
              </div></div>
            )}
            {b.type === "features" && (
              <section className={`${pad}`}>
                {p.title && <h3 className="text-xl font-bold text-center mb-5" style={{ color: c.text }}>{p.title}</h3>}
                <div className="grid sm:grid-cols-3 gap-4 max-w-4xl mx-auto">
                  {((p.items as any[]) || []).map((it, idx) => (
                    <div key={idx} className="p-4" style={{ background: c.surface, borderRadius: radius }}>
                      <p className="font-semibold" style={{ color: c.text }}>{it.title || it.text || ""}</p>
                      {it.description && <p className="text-sm mt-1" style={{ color: c.muted }}>{it.description}</p>}
                    </div>
                  ))}
                </div>
              </section>
            )}
            {b.type === "faq" && (
              <section className={`${pad} max-w-3xl mx-auto`}>
                {p.title && <h3 className="text-xl font-bold mb-4" style={{ color: c.text }}>{p.title}</h3>}
                {((p.items as any[]) || []).map((it, idx) => (
                  <details key={idx} className="mb-2 rounded-lg p-4" style={{ background: c.surface, borderRadius: radius }}>
                    <summary className="font-semibold cursor-pointer" style={{ color: c.text }}>{it.question || it.text || ""}</summary>
                    {it.answer && <div className="mt-2 text-sm" style={{ color: c.muted }} dangerouslySetInnerHTML={{ __html: it.answer }} />}
                  </details>
                ))}
              </section>
            )}
            {b.type === "shipping_info" && (
              <section className={`${pad} max-w-3xl mx-auto`}>
                <h3 className="text-lg font-bold mb-3" style={{ color: c.text }}>{p.title || "معلومات التوصيل"}</h3>
                <ul className="list-disc pr-5 space-y-1" style={{ color: c.muted }}>{((p.items as string[]) || []).map((it, idx) => <li key={idx}>{it}</li>)}</ul>
              </section>
            )}
            {b.type === "spacer" && <div style={{ height: Number(p.height) || 48 }} />}
            {b.type === "divider" && <hr className="mx-5" style={{ borderColor: c.surface }} />}
          </div>
        );
      })}
      {blocks.length === 0 && <div className="p-10 text-center text-sm" style={{ color: c.muted }}>أضف مكوّناً لبدء بناء الصفحة.</div>}
    </div>
  );
}
