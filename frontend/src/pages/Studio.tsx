import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowDown, ArrowUp, Check, ChevronRight, Eye, Globe, History, LayoutTemplate, Palette, Plus, Rocket,
  Save, Trash2, Undo2, X, Upload,
} from "lucide-react";
import { api, errorMessage } from "../lib/api";
import BlockRenderer, { BLOCK_TYPES, type Block, type Tokens } from "../components/BlockRenderer";

type Template = { code: string; name: string; name_ar: string; description: string; tokens: Tokens };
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
    if (type === "shipping_info") props.items = ["توصيل إلى 58 ولاية", "الدفع عند الاستلام"];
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

  if (!design) return <div className="p-8 text-slate-500">{error || "جارٍ التحميل…"}</div>;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link to="/app" className="text-slate-500 hover:text-slate-800 shrink-0"><ChevronRight size={18} className="rotate-180" /></Link>
            <LayoutTemplate className="text-emerald-600 shrink-0" size={20} />
            <span className="font-bold text-slate-900 truncate">Funnel Studio</span>
          </div>
          <nav className="flex gap-1">
            {TABS.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm ${tab === t.key ? "bg-emerald-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                <t.icon size={15} /> <span className="hidden sm:inline">{t.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>

      {(error || notice) && (
        <div className={`max-w-7xl mx-auto w-full px-4 pt-3`}>
          {error && <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700 flex items-center justify-between"><span>{error}</span><button onClick={() => setError("")}><X size={15} /></button></div>}
          {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-800 flex items-center gap-2"><Check size={15} />{notice}</div>}
        </div>
      )}

      {tab === "design" && (
        <main className="max-w-7xl mx-auto w-full px-4 py-6 grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <section className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="font-bold text-slate-900 mb-4">القالب</h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(design.templates || []).map((t) => (
                  <button key={t.code} onClick={() => void switchTemplate(t.code)} className={`text-right rounded-xl border-2 p-4 transition ${design.template === t.code ? "border-emerald-600 bg-emerald-50" : "border-slate-200 hover:border-slate-300"}`}>
                    <div className="h-16 rounded-lg mb-3" style={{ background: `linear-gradient(135deg, ${t.tokens.colors?.bg}, ${t.tokens.colors?.primary})` }} />
                    <p className="font-semibold text-slate-900">{t.name_ar}</p>
                    <p className="text-xs text-slate-500 mt-1">{t.description}</p>
                  </button>
                ))}
              </div>
            </section>
            <section className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="font-bold text-slate-900 mb-4">الألوان</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {(["primary", "bg", "surface", "text"] as const).map((k) => (
                  <label key={k} className="flex items-center justify-between gap-3 text-sm text-slate-700">
                    <span>${{ primary: "اللون الأساسي", bg: "الخلفية", surface: "الأسطح", text: "النص" }[k]}</span>
                    <input type="color" value={(design.tokens.colors?.[k] as string) || "#000000"} onChange={(e) => setDesign({ ...design, tokens: { ...design.tokens, colors: { ...(design.tokens.colors || {}), [k]: e.target.value } } })} className="h-9 w-16 rounded border border-slate-300" />
                  </label>
                ))}
              </div>
              <label className="mt-5 flex items-start gap-3 text-sm text-slate-700">
                <input type="checkbox" checked={design.auto_publish} onChange={(e) => setDesign({ ...design, auto_publish: e.target.checked })} className="mt-1 accent-emerald-600" />
                <span>نشر تلقائي (بدون موافقة المالك) — متاح للمالك فقط. افتراضياً تتطلب الصفحات موافقة إنسان قبل النشر.</span>
              </label>
              <button onClick={() => void saveDesign()} disabled={busy} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60">
                <Save size={15} /> حفظ التصميم
              </button>
            </section>
          </div>
          <aside className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500 mb-2">معاينة حيّة للقالب</p>
            <div className="rounded-lg overflow-hidden border border-slate-200">
              <BlockRenderer tokens={design.tokens} blocks={[{ id: "p1", type: "hero", props: { heading: "متجرك الجزائري", subheading: "توصيل 58 ولاية والدفع عند الاستلام", cta_label: "تسوّق الآن" } }, { id: "p2", type: "cta", props: { label: "اطلب الآن" } }]} />
            </div>
          </aside>
        </main>
      )}

      {tab === "pages" && (
        <main className="max-w-7xl mx-auto w-full px-4 py-6 grid lg:grid-cols-[280px_1fr] gap-6">
          <aside className="bg-white rounded-xl border border-slate-200 p-4 h-fit">
            <button onClick={() => void createPage()} className="w-full flex items-center justify-center gap-2 rounded-lg bg-slate-900 text-white px-3 py-2 text-sm font-medium hover:bg-slate-800"><Plus size={15} /> صفحة جديدة</button>
            <ul className="mt-4 space-y-2">
              {pages.map((p) => (
                <li key={p.id}>
                  <button onClick={() => openPage(p)} className={`w-full text-right rounded-lg border px-3 py-2.5 ${active?.id === p.id ? "border-emerald-500 bg-emerald-50" : "border-slate-200 hover:bg-slate-50"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm text-slate-900 truncate">{p.title}</span>
                      <span className={`text-[10px] rounded-full px-2 py-0.5 shrink-0 ${p.status === "published" ? "bg-emerald-100 text-emerald-700" : p.status === "unpublished" ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{p.status === "published" ? "منشورة" : p.status === "unpublished" ? "ملغاة" : "مسودة"}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">/s/{design && design.template ? "" : ""}{p.slug} {p.pending_version ? "· نشر معلّق" : ""}</p>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          {!active ? (
            <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">اختر صفحة أو أنشئ صفحة جديدة لتحرير محتواها.</div>
          ) : (
            <div className="grid xl:grid-cols-[1fr_380px] gap-6">
              <div className="space-y-4">
                <section className="bg-white rounded-xl border border-slate-200 p-4 grid sm:grid-cols-2 gap-3">
                  <label className="text-xs text-slate-500">العنوان<input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900" value={active.title} onChange={(e) => setActive({ ...active, title: e.target.value })} /></label>
                  <label className="text-xs text-slate-500">الرابط (slug)<input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900" value={active.slug} onChange={(e) => setActive({ ...active, slug: e.target.value })} /></label>
                  <label className="text-xs text-slate-500">النوع
                    <select className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={active.kind} onChange={(e) => setActive({ ...active, kind: e.target.value })}>
                      <option value="landing">Landing</option><option value="product">Product</option><option value="home">Home</option><option value="custom">Custom</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-500">المنتج المرتبط
                    <select className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={active.product || ""} onChange={(e) => setActive({ ...active, product: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">— بدون —</option>
                      {products.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                    </select>
                  </label>
                </section>

                <section className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap gap-1.5 mb-4">
                    {BLOCK_TYPES.map((bt) => (
                      <button key={bt.type} onClick={() => addBlock(bt.type)} className="rounded-full border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:bg-slate-100">+ {bt.label}</button>
                    ))}
                  </div>
                  <ul className="space-y-2">
                    {blocks.map((b, i) => (
                      <li key={b.id || i} onClick={() => setSelected(b.id || null)} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 cursor-pointer ${selected === b.id ? "border-emerald-500 bg-emerald-50" : "border-slate-200"}`}>
                        <span className="text-sm font-medium text-slate-800 truncate">{BLOCK_TYPES.find((x) => x.type === b.type)?.label || b.type} <span className="text-xs text-slate-400">#{b.id}</span></span>
                        <span className="flex items-center gap-1 shrink-0">
                          <button onClick={(e) => { e.stopPropagation(); moveBlock(i, -1); }} disabled={i === 0} className="p-1.5 rounded hover:bg-white disabled:opacity-30" aria-label="أعلى"><ArrowUp size={14} /></button>
                          <button onClick={(e) => { e.stopPropagation(); moveBlock(i, 1); }} disabled={i === blocks.length - 1} className="p-1.5 rounded hover:bg-white disabled:opacity-30" aria-label="أسفل"><ArrowDown size={14} /></button>
                          <button onClick={(e) => { e.stopPropagation(); removeBlock(i); }} className="p-1.5 rounded hover:bg-red-50 text-red-600" aria-label="حذف"><Trash2 size={14} /></button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {selectedBlock && selectedDef && (
                    <div className="mt-4 rounded-lg bg-slate-50 p-4 space-y-3">
                      <p className="text-sm font-semibold text-slate-800">{selectedDef.label}</p>
                      {selectedDef.fields.map((f) => (
                        <label key={f.key} className="block text-xs text-slate-500">{f.label}
                          {f.kind === "textarea" ? (
                            <textarea rows={3} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900" value={selectedBlock.props[f.key] ?? ""} onChange={(e) => updateBlock(selectedBlock.id!, f.key, e.target.value)} />
                          ) : (
                            <input type={f.kind === "number" ? "number" : "text"} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900" value={selectedBlock.props[f.key] ?? ""} onChange={(e) => updateBlock(selectedBlock.id!, f.key, f.kind === "number" ? Number(e.target.value) : e.target.value)} />
                          )}
                        </label>
                      ))}
                      {(selectedBlock.type === "features" || selectedBlock.type === "faq" || selectedBlock.type === "shipping_info") && (
                        <label className="block text-xs text-slate-500">العناصر (سطر لكل عنصر)
                          <textarea rows={4} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900" value={itemsToText(selectedBlock)} onChange={(e) => updateBlock(selectedBlock.id!, "items", textToItems(selectedBlock, e.target.value))} />
                        </label>
                      )}
                    </div>
                  )}
                </section>

                <section className="bg-white rounded-xl border border-slate-200 p-4 grid gap-3">
                  <label className="text-xs text-slate-500">HTML مخصص (يُنقّى: بدون سكربتات أو أحداث)
                    <textarea rows={3} dir="ltr" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" value={active.custom_html} onChange={(e) => setActive({ ...active, custom_html: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-500">CSS مخصص (يُنقّى)
                    <textarea rows={3} dir="ltr" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" value={active.custom_css} onChange={(e) => setActive({ ...active, custom_css: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-500">عنوان SEO
                    <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={active.draft_settings?.title || ""} onChange={(e) => setActive({ ...active, draft_settings: { ...(active.draft_settings || {}), title: e.target.value } })} />
                  </label>
                </section>

                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void saveDraft()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800 disabled:opacity-60"><Save size={15} /> حفظ المسودة</button>
                  <button onClick={() => void publish()} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-700"><Rocket size={15} /> نشر</button>
                  {active.pending_version && <button onClick={() => void approve()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 text-white px-4 py-2 text-sm font-medium hover:bg-blue-700"><Check size={15} /> موافقة المالك والنشر</button>}
                  {active.status === "published" && <button onClick={() => void unpublish()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"><X size={15} /> إلغاء النشر</button>}
                  {active.status === "published" && <a href={`/s/preview/p/${active.slug}`} onClick={(e) => e.preventDefault()} className="hidden" />}
                </div>

                <section className="bg-white rounded-xl border border-slate-200 p-4">
                  <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5 mb-2"><History size={15} /> سجل الإصدارات</h3>
                  <ul className="space-y-1.5 max-h-56 overflow-auto">
                    {versions.map((v) => (
                      <li key={v.version} className="flex items-center justify-between text-xs text-slate-600 border-b border-slate-100 pb-1.5">
                        <span>v{v.version} · {v.note || "—"} {v.published_at ? "· منشور" : ""}</span>
                        <button onClick={() => void rollback(v.version)} className="inline-flex items-center gap-1 text-emerald-700 hover:underline"><Undo2 size={12} /> استعادة</button>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <div className="xl:sticky xl:top-20 h-fit">
                <div className="flex items-center justify-between mb-2 text-xs text-slate-500"><span className="flex items-center gap-1"><Eye size={13} /> معاينة المسودة</span><span>{(active.draft_settings?.title || active.title)}</span></div>
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-white max-h-[80vh] overflow-y-auto">
                  <BlockRenderer blocks={blocks} tokens={design.tokens} selectedId={selected} onSelect={setSelected} />
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      {tab === "domains" && (
        <main className="max-w-3xl mx-auto w-full px-4 py-6 space-y-4">
          <section className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-bold text-slate-900 mb-1">النطاق الفرعي</h2>
            <p className="text-sm text-slate-500 mb-3">العنوان الافتراضي لمتجرك</p>
            <code className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm">{domains?.subdomain}</code>
          </section>
          <section className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-bold text-slate-900 mb-3">نطاق مخصص</h2>
            <div className="flex gap-2">
              <input dir="ltr" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="shop.example.dz" value={newDomain} onChange={(e) => setNewDomain(e.target.value)} />
              <button onClick={() => void addDomain()} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium"><Upload size={15} /> إضافة</button>
            </div>
            <ul className="mt-4 space-y-2">
              {(domains?.domains || []).map((d) => (
                <li key={d.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium" dir="ltr">{d.hostname}</span>
                    <span className={`text-xs rounded-full px-2 py-0.5 ${d.verified_at ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{d.verified_at ? "مُتحقق" : "بانتظار DNS"}</span>
                  </div>
                  {!d.verified_at && (
                    <div className="mt-2 text-xs text-slate-500 break-all">
                      أضف سجل TXT: <code className="bg-slate-100 px-1.5 py-0.5" dir="ltr">_tijara-verify.{d.hostname}</code> = <code className="bg-slate-100 px-1.5 py-0.5" dir="ltr">{d.verification_token}</code>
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
