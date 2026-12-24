import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import {
  ArrowDown, ArrowUp, Check, Eye, Globe, History, LayoutTemplate, Palette, Plus, Rocket,
  Save, Trash2, Undo2, X, Upload,
} from "lucide-react";
import { api, errorMessage } from "../lib/api";
import BlockRenderer, { BLOCK_TYPES, type Block, type Tokens } from "../components/BlockRenderer";

type Template = { code: string; name: string; name_ar: string; description: string; description_ar?: string; tokens: Tokens };

const TEMPLATE_DESCRIPTION_AR: Record<string, string> = {
  premium_luxury: "لوحة داكنة أنيقة، عناوين بخط كلاسيكي، ومسافات واسعة.",
  modern_minimal: "خلفية بيضاء، خطوط سوداء، وتفاصيل خفيفة.",
  high_conversion: "ألوان بارزة للأزرار، كتل إلحاح، وإثبات اجتماعي في المقدمة.",
  modern_store: "واجهة متجر متوازنة بلمسات خضراء.",
  hybrid: "متجر مع أقسام صفحة هبوط في صفحة واحدة.",
};
type Page = {
  id: number; slug: string; title: string; kind: string; status: string;
  draft_content: { blocks: Block[] }; draft_settings: Record<string, any>;
  custom_html: string; custom_css: string; product: number | null; variant_id: string; offer_code: string;
  published_version: number | null; pending_version: number | null; publish_requested_at: string | null; published_at: string | null;
};
type Product = { id: number; name: string; slug: string };
type Design = { template: string; tokens: Tokens; auto_publish: boolean; templates?: Template[] };

const TABS = [
  { key: "design", label: "التصميم", icon: Palette },
  { key: "pages", label: "الصفحات والـ Funnel", icon: LayoutTemplate },
  { key: "domains", label: "النطاقات", icon: Globe },
] as const;

function itemsToText(block: Block): string {
  const items = (block.props.items as any[]) || [];
  return items.map((it) => (typeof it === "string" ? it : it.question ?? it.title ?? it.text ?? "")).join("\n");
}
function textToItems(block: Block, text: string) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (block.type === "faq") return lines.map((l, i) => ({ question: l, answer: ((block.props.items as any[])?.[i]?.answer) || "" }));
  if (block.type === "shipping_info") return lines;
  return lines.map((l, i) => ({ title: l, description: ((block.props.items as any[])?.[i]?.description) || "" }));
}

export default function Studio() {
  const { storeId } = useParams();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("design");
  const [design, setDesign] = useState<Design | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [domains, setDomains] = useState<{ subdomain: string; domains: any[] } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<Page | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [versions, setVersions] = useState<any[]>([]);
  const [newDomain, setNewDomain] = useState("");

  const base = `/api/v1/stores/${storeId}/storefront`;

  async function loadAll() {
    try {
      const [d, p, pr, dm] = await Promise.all([
        api<Design>(`${base}/design`),
        api<Page[]>(`${base}/pages`),
        api<any>(`/api/v1/stores/${storeId}/products`).catch(() => ({ results: [] })),
        api<{ subdomain: string; domains: any[] }>(`${base}/domains`),
      ]);
      setDesign(d);
      setPages(p);
      setProducts(Array.isArray(pr) ? pr : pr.results || []);
      setDomains(dm);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => {
    void loadAll();
  }, [storeId]);

  function flash(msg: string) {
    setNotice(msg);
    setError("");
    setTimeout(() => setNotice(""), 2500);
  }

  async function saveDesign() {
    if (!design) return;
    setBusy(true);
    try {
      const d = await api<Design>(`${base}/design`, { method: "PATCH", json: { template: design.template, tokens: design.tokens, auto_publish: design.auto_publish } });
      setDesign({ ...d, templates: design.templates });
      flash("تم حفظ التصميم");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function switchTemplate(code: string) {
    if (!design) return;
    try {
      const d = await api<Design>(`${base}/design`, { method: "PATCH", json: { template: code } });
      setDesign({ ...d, templates: design.templates });
      flash("تم تبديل القالب مع الحفاظ على المحتوى والطلبات");
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  function openPage(p: Page) {
    setActive({ ...p });
    setBlocks(p.draft_content?.blocks || []);
    setSelected(null);
    setVersionList(p.id);
  }

  async function setVersionList(pageId: number) {
    try {
      const v = await api<any[]>(`${base}/pages/${pageId}/versions`);
      setVersions(v);
    } catch {
      setVersions([]);
    }
  }

  async function createPage() {
    try {
      const p = await api<Page>(`${base}/pages`, { method: "POST", json: { title: "صفحة هبوط جديدة", kind: "landing", content: { blocks: [] } } });
      setPages((prev) => [p, ...prev]);
      openPage(p);
      flash("تم إنشاء الصفحة");
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function saveDraft() {
    if (!active) return;
    setBusy(true);
    try {
      const p = await api<Page>(`${base}/pages/${active.id}`, {
        method: "PATCH",
        json: {
          title: active.title, slug: active.slug, kind: active.kind, product: active.product || null,
          content: { blocks }, settings: active.draft_settings || {},
          custom_html: active.custom_html, custom_css: active.custom_css,
        },
      });
      setActive(p);
      setPages((prev) => prev.map((x) => (x.id === p.id ? p : x)));
      await setVersionList(p.id);
      flash(`تم حفظ المسودة (إصدار ${p.published_version ?? "جديد"} محفوظ في السجل)`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!active) return;
    try {
      const p = await api<Page>(`${base}/pages/${active.id}/publish`, { method: "POST", json: {} });
      setActive(p);
      setPages((prev) => prev.map((x) => (x.id === p.id ? p : x)));
      flash((p as any).approval_required ? "أُرسل طلب النشر بانتظار موافقة المالك" : "نُشرت الصفحة");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function approve() {
    if (!active) return;
    try {
      const p = await api<Page>(`${base}/pages/${active.id}/approve-publish`, { method: "POST", json: {} });
      setActive(p);
      setPages((prev) => prev.map((x) => (x.id === p.id ? p : x)));
      flash("تمت الموافقة والنشر");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function unpublish() {
    if (!active) return;
    try {
      const p = await api<Page>(`${base}/pages/${active.id}/unpublish`, { method: "POST", json: {} });
      setActive(p);
      setPages((prev) => prev.map((x) => (x.id === p.id ? p : x)));
      flash("أُلغِي نشر الصفحة");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function rollback(version: number) {
    if (!active) return;
    try {
      const p = await api<Page>(`${base}/pages/${active.id}/rollback`, { method: "POST", json: { version } });
      setActive(p);
      setPages((prev) => prev.map((x) => (x.id === p.id ? p : x)));
      flash("تمت الاستعادة من السجل");
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  function addBlock(type: string) {
    const def = BLOCK_TYPES.find((b) => b.type === type);
    const props: Record<string, any> = {};
    if (type === "hero") Object.assign(props, { heading: "عنوان جذاب", subheading: "وصف مختصر للمنتج أو العرض" });
    if (type === "heading") props.text = "عنوان القسم";
    if (type === "text") props.html = "<p>اكتب النص هنا…</p>";
    if (type === "cta") props.label = "اشترِ الآن";
    if (type === "features") props.items = [{ title: "جودة مضمونة", description: "" }, { title: "توصيل سريع", description: "" }];
    if (type === "faq") props.items = [{ question: "ما مدة التوصيل؟", answer: "خلال 48 ساعة" }];
    if (type === "shipping_info") props.items = ["توصيل إلى 69 ولاية", "الدفع عند الاستلام"];
    const id = `b${Date.now().toString(36)}`;
    setBlocks((prev) => [...prev, { id, type, props }]);
    setSelected(id);
    void def;
  }
  function updateBlock(id: string, key: string, value: any) {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, props: { ...b.props, [key]: value } } : b)));
  }
  function moveBlock(idx: number, dir: -1 | 1) {
    setBlocks((prev) => {
      const next = [...prev];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
  }
  function removeBlock(idx: number) {
    setBlocks((prev) => prev.filter((_, i) => i !== idx));
  }

  const selectedBlock = useMemo(() => blocks.find((b) => (b.id || "") === selected) || null, [blocks, selected]);
  const selectedDef = selectedBlock ? BLOCK_TYPES.find((b) => b.type === selectedBlock.type) : null;

  async function addDomain() {
    try {
      await api(`${base}/domains`, { method: "POST", json: { hostname: newDomain } });
      setNewDomain("");
      await loadAll();
      flash("أُضيف النطاق (بانتظار التحقق عبر DNS)");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function removeDomain(id: number) {
    try {
      await api(`${base}/domains/${id}`, { method: "DELETE" });
      await loadAll();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (!design) return <div className="p-8 text-[color:var(--tj-text-secondary)]">{error || "جارٍ التحميل…"}</div>;

  return (
    <div className="flex flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <LayoutTemplate className="text-[color:var(--tj-accent-strong)] shrink-0" size={22} />
          <h1 className="text-xl font-extrabold tracking-tight text-[color:var(--tj-text)] truncate">Funnel Studio</h1>
        </div>
        <nav className="flex gap-1 overflow-x-auto" aria-label="أقسام الاستوديو">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)} className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold ${tab === t.key ? "bg-[color:var(--tj-accent)] text-[color:var(--tj-on-accent)]" : "text-[color:var(--tj-text-secondary)] hover:bg-black/5"}`}>
              <t.icon size={15} /> <span className="hidden sm:inline">{t.label}</span>
            </button>
          ))}
        </nav>
      </div>

      {(error || notice) && (
        <div className={`max-w-7xl mx-auto w-full px-4 pt-3`} role="status" aria-live="polite">
          {error && <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700 flex items-center justify-between"><span>{error}</span><button onClick={() => setError("")}><X size={15} /></button></div>}
          {notice && <div className="rounded-lg bg-[color:var(--tj-accent-strong)]/10 border border-[color:var(--tj-border)] px-3 py-2 text-sm text-[color:var(--tj-accent-strong)] flex items-center gap-2"><Check size={15} />{notice}</div>}
        </div>
      )}

      {tab === "design" && (
        <main className="max-w-7xl mx-auto w-full px-4 py-6 grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <section className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-5">
              <h2 className="font-bold text-[color:var(--tj-text)] mb-4">القالب</h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(design.templates || []).map((t) => (
                  <button key={t.code} onClick={() => void switchTemplate(t.code)} className={`text-right rounded-xl border-2 p-4 transition ${design.template === t.code ? "border-[color:var(--tj-accent)] bg-[color:var(--tj-accent-strong)]/10" : "border-[color:var(--tj-border)] hover:border-[color:var(--tj-border)]"}`}>
                    <div className="h-16 rounded-lg mb-3" style={{ background: `linear-gradient(135deg, ${t.tokens.colors?.bg}, ${t.tokens.colors?.primary})` }} />
                    <p className="font-semibold text-[color:var(--tj-text)]">{t.name_ar}</p>
                    <p className="text-xs text-[color:var(--tj-text-secondary)] mt-1">{t.description_ar || TEMPLATE_DESCRIPTION_AR[t.code] || t.description}</p>
                  </button>
                ))}
              </div>
            </section>
            <section className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-5">
              <h2 className="font-bold text-[color:var(--tj-text)] mb-4">الألوان</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {(["primary", "bg", "surface", "text"] as const).map((k) => (
                  <label key={k} className="flex items-center justify-between gap-3 text-sm text-[color:var(--tj-text)]">
                    <span>${{ primary: "اللون الأساسي", bg: "الخلفية", surface: "الأسطح", text: "النص" }[k]}</span>
                    <input type="color" value={(design.tokens.colors?.[k] as string) || "#000000"} onChange={(e) => setDesign({ ...design, tokens: { ...design.tokens, colors: { ...(design.tokens.colors || {}), [k]: e.target.value } } })} className="h-9 w-16 rounded border border-[color:var(--tj-border)]" />
                  </label>
                ))}
              </div>
              <label className="mt-5 flex items-start gap-3 text-sm text-[color:var(--tj-text)]">
                <input type="checkbox" checked={design.auto_publish} onChange={(e) => setDesign({ ...design, auto_publish: e.target.checked })} className="mt-1 accent-[color:var(--tj-accent)]" />
                <span>نشر تلقائي (بدون موافقة المالك) — متاح للمالك فقط. افتراضياً تتطلب الصفحات موافقة إنسان قبل النشر.</span>
              </label>
              <button onClick={() => void saveDesign()} disabled={busy} className="tj-tap mt-5 inline-flex items-center gap-2 rounded-xl bg-[color:var(--tj-accent-strong)] text-[color:var(--tj-on-accent)] px-4 py-2.5 text-sm font-semibold hover:brightness-110 disabled:opacity-60">
                <Save size={15} /> حفظ التصميم
              </button>
            </section>
          </div>
          <aside className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-4">
            <p className="text-xs text-[color:var(--tj-text-secondary)] mb-2">معاينة حيّة للقالب</p>
            <div className="rounded-lg overflow-hidden border border-[color:var(--tj-border)]">
              <BlockRenderer tokens={{ ...design.tokens, colors: { ...(design.tokens.colors || {}), primary: "#4338CA" } }} blocks={[{ id: "p1", type: "hero", props: { heading: "متجرك الجزائري", subheading: "توصيل 69 ولاية والدفع عند الاستلام", cta_label: "تسوّق الآن" } }, { id: "p2", type: "cta", props: { label: "اطلب الآن" } }]} />
            </div>
          </aside>
        </main>
      )}

      {tab === "pages" && (
        <main className="max-w-7xl mx-auto w-full px-4 py-6 grid lg:grid-cols-[280px_1fr] gap-6">
          <aside className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-4 h-fit">
            <button onClick={() => void createPage()} className="w-full flex items-center justify-center gap-2 rounded-lg bg-[color:var(--tj-text)] text-[color:var(--tj-card)] px-3 py-2 text-sm font-medium hover:opacity-90"><Plus size={15} /> صفحة جديدة</button>
            <ul className="mt-4 space-y-2">
              {pages.map((p) => (
                <li key={p.id}>
                  <button onClick={() => openPage(p)} className={`w-full text-right rounded-lg border px-3 py-2.5 ${active?.id === p.id ? "border-[color:var(--tj-accent)] bg-[color:var(--tj-accent-strong)]/10" : "border-[color:var(--tj-border)] hover:bg-black/5"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm text-[color:var(--tj-text)] truncate">{p.title}</span>
                      <span className={`text-[10px] rounded-full px-2 py-0.5 shrink-0 ${p.status === "published" ? "bg-[color:var(--tj-accent-strong)]/15 text-[color:var(--tj-accent-strong)]" : p.status === "unpublished" ? "bg-amber-100 text-amber-700" : "bg-black/5 text-[color:var(--tj-text-secondary)]"}`}>{p.status === "published" ? "منشورة" : p.status === "unpublished" ? "ملغاة" : "مسودة"}</span>
                    </div>
                    <p className="text-xs text-[color:var(--tj-text-secondary)] mt-0.5">/s/{design && design.template ? "" : ""}{p.slug} {p.pending_version ? "· نشر معلّق" : ""}</p>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          {!active ? (
            <div className="bg-[color:var(--tj-card)] rounded-xl border border-dashed border-[color:var(--tj-border)] p-10 text-center text-[color:var(--tj-text-secondary)]">اختر صفحة أو أنشئ صفحة جديدة لتحرير محتواها.</div>
          ) : (
            <div className="grid xl:grid-cols-[1fr_380px] gap-6">
              <div className="space-y-4">
                <section className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-4 grid sm:grid-cols-2 gap-3">
                  <label className="text-xs text-[color:var(--tj-text-secondary)]">العنوان<input className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm text-[color:var(--tj-text)]" value={active.title} onChange={(e) => setActive({ ...active, title: e.target.value })} /></label>
                  <label className="text-xs text-[color:var(--tj-text-secondary)]">الرابط (slug)<input className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm text-[color:var(--tj-text)]" value={active.slug} onChange={(e) => setActive({ ...active, slug: e.target.value })} /></label>
                  <label className="text-xs text-[color:var(--tj-text-secondary)]">النوع
                    <select className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm" value={active.kind} onChange={(e) => setActive({ ...active, kind: e.target.value })}>
                      <option value="landing">Landing</option><option value="product">Product</option><option value="home">Home</option><option value="custom">Custom</option>
                    </select>
                  </label>
                  <label className="text-xs text-[color:var(--tj-text-secondary)]">المنتج المرتبط
                    <select className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm" value={active.product || ""} onChange={(e) => setActive({ ...active, product: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">— بدون —</option>
                      {products.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                    </select>
                  </label>
                </section>

                <section className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-4">
                  <div className="flex flex-wrap gap-1.5 mb-4">
                    {BLOCK_TYPES.map((bt) => (
                      <button key={bt.type} onClick={() => addBlock(bt.type)} className="rounded-full border border-[color:var(--tj-border)] px-3 py-1 text-xs text-[color:var(--tj-text)] hover:bg-black/5">+ {bt.label}</button>
                    ))}
                  </div>
                  <ul className="space-y-2">
                    {blocks.map((b, i) => (
                      <li key={b.id || i} onClick={() => setSelected(b.id || null)} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 cursor-pointer ${selected === b.id ? "border-[color:var(--tj-accent)] bg-[color:var(--tj-accent-strong)]/10" : "border-[color:var(--tj-border)]"}`}>
                        <span className="text-sm font-medium text-[color:var(--tj-text)] truncate">{BLOCK_TYPES.find((x) => x.type === b.type)?.label || b.type} <span className="text-xs text-[color:var(--tj-text-secondary)]">#{b.id}</span></span>
                        <span className="flex items-center gap-1 shrink-0">
                          <button onClick={(e) => { e.stopPropagation(); moveBlock(i, -1); }} disabled={i === 0} className="p-1.5 rounded hover:bg-[color:var(--tj-card)] disabled:opacity-30" aria-label="أعلى"><ArrowUp size={14} /></button>
                          <button onClick={(e) => { e.stopPropagation(); moveBlock(i, 1); }} disabled={i === blocks.length - 1} className="p-1.5 rounded hover:bg-[color:var(--tj-card)] disabled:opacity-30" aria-label="أسفل"><ArrowDown size={14} /></button>
                          <button onClick={(e) => { e.stopPropagation(); removeBlock(i); }} className="p-1.5 rounded hover:bg-red-50 text-red-600" aria-label="حذف"><Trash2 size={14} /></button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {selectedBlock && selectedDef && (
                    <div className="mt-4 rounded-lg bg-black/5 p-4 space-y-3">
                      <p className="text-sm font-semibold text-[color:var(--tj-text)]">{selectedDef.label}</p>
                      {selectedDef.fields.map((f) => (
                        <label key={f.key} className="block text-xs text-[color:var(--tj-text-secondary)]">{f.label}
                          {f.kind === "textarea" ? (
                            <textarea rows={3} className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm text-[color:var(--tj-text)]" value={selectedBlock.props[f.key] ?? ""} onChange={(e) => updateBlock(selectedBlock.id!, f.key, e.target.value)} />
                          ) : (
                            <input type={f.kind === "number" ? "number" : "text"} className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm text-[color:var(--tj-text)]" value={selectedBlock.props[f.key] ?? ""} onChange={(e) => updateBlock(selectedBlock.id!, f.key, f.kind === "number" ? Number(e.target.value) : e.target.value)} />
                          )}
                        </label>
                      ))}
                      {(selectedBlock.type === "features" || selectedBlock.type === "faq" || selectedBlock.type === "shipping_info") && (
                        <label className="block text-xs text-[color:var(--tj-text-secondary)]">العناصر (سطر لكل عنصر)
                          <textarea rows={4} className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm text-[color:var(--tj-text)]" value={itemsToText(selectedBlock)} onChange={(e) => updateBlock(selectedBlock.id!, "items", textToItems(selectedBlock, e.target.value))} />
                        </label>
                      )}
                    </div>
                  )}
                </section>

                <section className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-4 grid gap-3">
                  <label className="text-xs text-[color:var(--tj-text-secondary)]">HTML مخصص (يُنقّى: بدون سكربتات أو أحداث)
                    <textarea rows={3} dir="ltr" className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-xs font-mono" value={active.custom_html} onChange={(e) => setActive({ ...active, custom_html: e.target.value })} />
                  </label>
                  <label className="text-xs text-[color:var(--tj-text-secondary)]">CSS مخصص (يُنقّى)
                    <textarea rows={3} dir="ltr" className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-xs font-mono" value={active.custom_css} onChange={(e) => setActive({ ...active, custom_css: e.target.value })} />
                  </label>
                  <label className="text-xs text-[color:var(--tj-text-secondary)]">عنوان SEO
                    <input className="mt-1 w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm" value={active.draft_settings?.title || ""} onChange={(e) => setActive({ ...active, draft_settings: { ...(active.draft_settings || {}), title: e.target.value } })} />
                  </label>
                </section>

                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void saveDraft()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-[color:var(--tj-text)] text-[color:var(--tj-card)] px-4 py-2 text-sm font-medium hover:opacity-90 disabled:opacity-60"><Save size={15} /> حفظ المسودة</button>
                  <button onClick={() => void publish()} className="tj-tap inline-flex items-center gap-1.5 rounded-xl bg-[color:var(--tj-accent-strong)] text-[color:var(--tj-on-accent)] px-4 py-2.5 text-sm font-medium hover:brightness-110"><Rocket size={15} /> نشر</button>
                  {active.pending_version && <button onClick={() => void approve()} className="tj-tap inline-flex items-center gap-1.5 rounded-xl bg-[color:var(--tj-accent-strong)] text-[color:var(--tj-on-accent)] px-4 py-2.5 text-sm font-medium hover:brightness-110"><Check size={15} /> موافقة المالك والنشر</button>}
                  {active.status === "published" && <button onClick={() => void unpublish()} className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--tj-border)] px-4 py-2 text-sm text-[color:var(--tj-text)] hover:bg-black/5"><X size={15} /> إلغاء النشر</button>}
                  {active.status === "published" && <a href={`/s/preview/p/${active.slug}`} onClick={(e) => e.preventDefault()} className="hidden" />}
                </div>

                <section className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-4">
                  <h3 className="text-sm font-semibold text-[color:var(--tj-text)] flex items-center gap-1.5 mb-2"><History size={15} /> سجل الإصدارات</h3>
                  <ul className="space-y-1.5 max-h-56 overflow-auto">
                    {versions.map((v) => (
                      <li key={v.version} className="flex items-center justify-between text-xs text-[color:var(--tj-text-secondary)] border-b border-slate-100 pb-1.5">
                        <span>v{v.version} · {v.note || "—"} {v.published_at ? "· منشور" : ""}</span>
                        <button onClick={() => void rollback(v.version)} className="inline-flex items-center gap-1 text-[color:var(--tj-accent-strong)] hover:underline"><Undo2 size={12} /> استعادة</button>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <div className="xl:sticky xl:top-20 h-fit">
                <div className="flex items-center justify-between mb-2 text-xs text-[color:var(--tj-text-secondary)]"><span className="flex items-center gap-1"><Eye size={13} /> معاينة المسودة</span><span>{(active.draft_settings?.title || active.title)}</span></div>
                <div className="rounded-xl overflow-hidden border border-[color:var(--tj-border)] bg-[color:var(--tj-card)] max-h-[80vh] overflow-y-auto">
                  <BlockRenderer blocks={blocks} tokens={design.tokens} selectedId={selected} onSelect={setSelected} />
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      {tab === "domains" && (
        <main className="max-w-3xl mx-auto w-full px-4 py-6 space-y-4">
          <section className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-5">
            <h2 className="font-bold text-[color:var(--tj-text)] mb-1">النطاق الفرعي</h2>
            <p className="text-sm text-[color:var(--tj-text-secondary)] mb-3">العنوان الافتراضي لمتجرك</p>
            <code className="rounded-lg bg-black/5 px-3 py-1.5 text-sm">{domains?.subdomain}</code>
          </section>
          <section className="bg-[color:var(--tj-card)] rounded-xl border border-[color:var(--tj-border)] p-5">
            <h2 className="font-bold text-[color:var(--tj-text)] mb-3">نطاق مخصص</h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input dir="ltr" className="min-w-0 flex-1 rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm" placeholder="shop.example.dz" value={newDomain} onChange={(e) => setNewDomain(e.target.value)} />
              <button onClick={() => void addDomain()} className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[color:var(--tj-text)] text-[color:var(--tj-card)] px-4 py-2 text-sm font-medium"><Upload size={15} /> إضافة</button>
            </div>
            <ul className="mt-4 space-y-2">
              {(domains?.domains || []).map((d) => (
                <li key={d.id} className="rounded-lg border border-[color:var(--tj-border)] p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium" dir="ltr">{d.hostname}</span>
                    <span className={`text-xs rounded-full px-2 py-0.5 ${d.verified_at ? "bg-[color:var(--tj-accent-strong)]/15 text-[color:var(--tj-accent-strong)]" : "bg-amber-100 text-amber-700"}`}>{d.verified_at ? "مُتحقق" : "بانتظار DNS"}</span>
                  </div>
                  {!d.verified_at && (
                    <div className="mt-2 text-xs text-[color:var(--tj-text-secondary)] break-all">
                      أضف سجل TXT: <code className="bg-black/5 px-1.5 py-0.5" dir="ltr">_tijara-verify.{d.hostname}</code> = <code className="bg-black/5 px-1.5 py-0.5" dir="ltr">{d.verification_token}</code>
                    </div>
                  )}
                  <button onClick={() => void removeDomain(d.id)} className="mt-2 text-xs text-red-600 inline-flex items-center gap-1"><Trash2 size={12} /> إزالة</button>
                </li>
              ))}
            </ul>
          </section>
        </main>
      )}
    </div>
  );
}
