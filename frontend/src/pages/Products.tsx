import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Archive, Edit3, ImagePlus, Package, Plus, Search, Tag, Trash2 } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useDebounced, usePaged } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, LoadMoreButton, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, Tabs, Toggle, useToast } from "../components/ui";

type Category = { id: number; name: string; slug: string; parent: number | null; position: number; is_active: boolean; created_at?: string };
type Variant = { id: number; name: string; sku: string; price_override: string | null; stock_quantity: number; is_default: boolean; is_active: boolean };
type Media = { id: number; url: string; alt: string; kind: string };
type Product = {
  id: number; name: string; slug: string; kind: string; status: string; description: string;
  price: string; compare_at_price: string | null; discount_percent: string; tax_rate: string;
  category: number | null; category_name: string | null; hide_price: boolean; stock_mode: string;
  variants: Variant[]; media: Media[]; created_at: string;
};
type Coupon = { id: number; code: string; kind: "fixed" | "percent"; value: string; min_purchase: string; max_uses: number | null; used_count: number; per_customer_limit: number; valid_from: string | null; valid_until: string | null; is_active: boolean; created_at: string };

type VariantDraft = { id?: number; name: string; sku: string; price_override: string; stock_quantity: string };

export default function ProductsPage() {
  const { storeId, can } = useStore();
  const { t } = useI18n();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const tab = requestedTab === "categories" || requestedTab === "coupons" ? requestedTab : "products";
  const setTab = (next: string) => setSearchParams(next === "products" ? {} : { tab: next }, { replace: true });

  return (
    <div>
      <PageHeader title={t("products.title")} subtitle={t("products.subtitle")} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "products", label: t("products.tab.products") }, { id: "categories", label: t("products.tab.categories") }, { id: "coupons", label: t("products.tab.coupons") }]} />
      {tab === "products" ? <ProductsTab storeId={storeId} canWrite={can("catalog.write")} toastPush={toast.push} /> : null}
      {tab === "categories" ? <CategoriesTab storeId={storeId} canWrite={can("catalog.write")} toastPush={toast.push} /> : null}
      {tab === "coupons" ? <CouponsTab storeId={storeId} canWrite={can("catalog.write")} toastPush={toast.push} /> : null}
    </div>
  );
}

function ProductsTab({ storeId, canWrite, toastPush }: { storeId: number; canWrite: boolean; toastPush: (k: "success" | "error" | "info", s: string) => void }) {
  const { t, fmtMoney, fmtNumber } = useI18n();
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q);
  const [status, setStatus] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [cats, setCats] = useState<Category[]>([]);
  const list = usePaged<Product>(`/api/v1/stores/${storeId}/products`, { q: debouncedQ || undefined, status, category_id: categoryFilter }, [storeId, status, categoryFilter]);
  useEffect(() => { api<Category[]>(`/api/v1/stores/${storeId}/categories`).then(setCats).catch(() => undefined); }, [storeId]);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({ name: "", kind: "simple", category: "", price: "", compare_at_price: "", discount_percent: "0", tax_rate: "0", status: "draft", description: "" });
  const [variants, setVariants] = useState<VariantDraft[]>([{ name: "Default", sku: "", price_override: "", stock_quantity: "0" }]);
  const [file, setFile] = useState<File | null>(null);
  const [mediaList, setMediaList] = useState<Media[]>([]);
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaKind, setMediaKind] = useState("auto");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<Product | null>(null);

  function openCreate() {
    setEditing(null);
    setForm({ name: "", kind: "simple", category: "", price: "", compare_at_price: "", discount_percent: "0", tax_rate: "0", status: "draft", description: "" });
    setVariants([{ name: "Default", sku: "", price_override: "", stock_quantity: "0" }]);
    setFile(null); setMediaList([]); setMediaUrl(""); setMediaKind("auto"); setErr(""); setOpen(true);
  }
  function openEdit(p: Product) {
    setEditing(p);
    setForm({ name: p.name, kind: p.kind, category: p.category ? String(p.category) : "", price: p.price, compare_at_price: p.compare_at_price ?? "", discount_percent: p.discount_percent, tax_rate: p.tax_rate, status: p.status, description: p.description });
    setVariants(p.variants.length ? p.variants.map((v) => ({ id: v.id, name: v.name, sku: v.sku, price_override: v.price_override ?? "", stock_quantity: String(v.stock_quantity) })) : [{ name: "Default", sku: "", price_override: "", stock_quantity: "0" }]);
    setFile(null); setMediaList(p.media ?? []); setMediaUrl(""); setMediaKind("auto"); setErr(""); setOpen(true);
  }

  async function deleteMedia(mediaId: number) {
    if (!editing) return;
    try {
      await api(`/api/v1/stores/${storeId}/products/${editing.id}/media/${mediaId}`, { method: "DELETE" });
      setMediaList((m) => m.filter((x) => x.id !== mediaId));
      toastPush("success", t("common.deleted"));
      list.reload();
    } catch (e) { toastPush("error", errorMessage(e)); }
  }

  async function uploadMedia(productId: number, f: File) {
    const fd = new FormData();
    fd.append("file", f);
    fd.append("alt", f.name.replace(/\.[^.]+$/, ""));
    const token = localStorage.getItem("tijara_token");
    const res = await fetch(`/api/v1/stores/${storeId}/products/${productId}/media`, { method: "POST", headers: token ? { Authorization: `Token ${token}` } : {}, body: fd });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error?.message || `Upload failed (${res.status})`);
    }
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true); setErr("");
    try {
      const payload: Record<string, unknown> = {
        name: form.name, kind: form.kind, price: form.price || "0", compare_at_price: form.compare_at_price || null,
        discount_percent: form.discount_percent || "0", tax_rate: form.tax_rate || "0", status: form.status, description: form.description,
        category_id: form.category ? Number(form.category) : null,
      };
      if (form.kind === "variable" && !editing) payload.variants_input = variants.map((v) => ({ name: v.name || "Default", sku: v.sku || undefined, price_override: v.price_override || null, stock_quantity: Number(v.stock_quantity) || 0, is_default: v === variants[0], is_active: true }));
      if (!editing && form.kind === "simple" && variants[0]?.sku) payload.variants_input = [{ name: variants[0].name || "Default", sku: variants[0].sku, price_override: variants[0].price_override || null, stock_quantity: Number(variants[0].stock_quantity) || 0, is_default: true, is_active: true }];
      let productId: number;
      if (editing) {
        await api(`/api/v1/stores/${storeId}/products/${editing.id}`, { method: "PATCH", json: payload });
        productId = editing.id;
      } else {
        const created = await api<Product>(`/api/v1/stores/${storeId}/products`, { method: "POST", json: payload });
        productId = created.id;
      }
      if (editing) {
        for (const v of variants) {
          if (!v.id) continue;
          await api(`/api/v1/stores/${storeId}/products/${productId}/variants/${v.id}`, { method: "PATCH", json: { price_override: v.price_override || null, stock_quantity: Number(v.stock_quantity) || 0 } });
        }
      }
      if (file) {
        try { await uploadMedia(productId, file); } catch (e) { toastPush("error", errorMessage(e)); }
      }
      if (mediaUrl.trim()) {
        try {
          const body: Record<string, unknown> = { url: mediaUrl.trim(), alt: form.name };
          if (mediaKind !== "auto") body.kind = mediaKind;
          await api(`/api/v1/stores/${storeId}/products/${productId}/media`, { method: "POST", json: body });
        } catch (e) { toastPush("error", errorMessage(e)); }
      }
      toastPush("success", editing ? t("common.saved") : t("common.created"));
      setOpen(false);
      list.reload();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function patchStatus(p: Product, next: string) {
    try {
      await api(`/api/v1/stores/${storeId}/products/${p.id}`, { method: "PATCH", json: { status: next } });
      toastPush("success", t("common.updated"));
      list.reload();
    } catch (e) { toastPush("error", errorMessage(e)); }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/v1/stores/${storeId}/products/${deleting.id}`, { method: "DELETE" });
      toastPush("success", t("common.deleted"));
      setDeleting(null);
      list.reload();
    } catch (e) { toastPush("error", errorMessage(e)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <Card className="mb-4" padded={false}>
        <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:p-4">
          <div className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3" style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
            <input className="tj-input ps-10" placeholder={t("products.search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("common.search")} />
          </div>
          <select className="tj-select sm:w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("products.status")}>
            <option value="all">{t("products.status")}: {t("common.all")}</option>
            <option value="draft">{t("products.draft")}</option><option value="active">{t("products.active")}</option>
          </select>
          <select className="tj-select sm:w-48" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label={t("products.category")}>
            <option value="all">{t("products.category")}: {t("common.all")}</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {canWrite ? <Button variant="primary" icon={Plus} onClick={openCreate}>{t("products.new")}</Button> : null}
        </div>
      </Card>

      <Card padded={false}>
        {list.loading ? <SkeletonRows rows={6} cols={5} /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.items.length === 0 ? (
          <EmptyState icon={Package} title={t("products.noProducts")} body={t("products.noProductsBody")} action={canWrite ? <Button variant="primary" icon={Plus} onClick={openCreate}>{t("products.new")}</Button> : undefined} />
        ) : (
          <>
            <TableWrap>
              <table className="tj-table">
                <thead><tr><th>{t("products.name")}</th><th>{t("products.category")}</th><th>{t("products.price")}</th><th>{t("products.stock")}</th><th>{t("products.status")}</th><th>{t("common.actions")}</th></tr></thead>
                <tbody>
                  {list.items.map((p) => {
                    const stock = p.variants.reduce((s, v) => s + v.stock_quantity, 0);
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className="flex items-center gap-3">
                            {p.media[0] && p.media[0].kind !== "video" ? <img src={p.media[0].url} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" style={{ border: "1px solid var(--tj-border)" }} /> : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}><Package size={18} aria-hidden="true" /></span>}
                            <div className="min-w-0"><div className="truncate font-semibold">{p.name}</div><div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{p.kind} {p.variants[0]?.sku ? `· ${p.variants[0].sku}` : ""}</div></div>
                          </div>
                        </td>
                        <td>{p.category_name ?? "—"}</td>
                        <td className="whitespace-nowrap font-bold tabular-nums">{fmtMoney(p.price)}{p.compare_at_price ? <span className="ms-1.5 text-xs font-normal line-through" style={{ color: "var(--tj-text-muted)" }}>{fmtMoney(p.compare_at_price)}</span> : null}</td>
                        <td><Badge tone={stock <= 5 ? "warning" : "neutral"}>{fmtNumber(stock)}</Badge></td>
                        <td><StatusBadge status={p.status} /></td>
                        <td>
                          <div className="flex items-center gap-1">
                            {canWrite ? (
                              <>
                                <Button size="sm" variant="ghost" icon={Edit3} onClick={() => openEdit(p)}>{t("common.edit")}</Button>
                                {p.status === "draft" ? <Button size="sm" variant="ghost" icon={Tag} onClick={() => patchStatus(p, "active")}>{t("products.active")}</Button> : <Button size="sm" variant="ghost" icon={Archive} onClick={() => patchStatus(p, "draft")}>{t("products.draft")}</Button>}
                                <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setDeleting(p)} aria-label={t("common.delete")} />
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
            <LoadMoreButton hasNext={Boolean(list.next)} loading={list.loadingMore} onClick={list.loadMore} label={t("common.loadMore")} />
          </>
        )}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? t("products.editTitle") : t("products.new")} size="lg" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={() => void submit()}>{t("common.save")}</Button></>}>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <div className="sm:col-span-2"><Field label={t("products.name")} htmlFor="pr-name" required><input id="pr-name" className="tj-input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required maxLength={200} /></Field></div>
          <Field label={t("products.type")} htmlFor="pr-kind">
            <select id="pr-kind" className="tj-select" value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))} disabled={Boolean(editing)}>
              <option value="simple">{t("products.physical")}</option>
              <option value="variable">{t("products.variants")}</option>
              <option value="digital">{t("products.digital")}</option>
              <option value="custom">Custom</option>
              <option value="bundle">Bundle</option>
            </select>
          </Field>
          <Field label={t("products.category")} htmlFor="pr-cat">
            <select id="pr-cat" className="tj-select" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
              <option value="">{t("common.none")}</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={t("products.price")} htmlFor="pr-price" required><input id="pr-price" type="number" min="0" step="0.01" className="tj-input" dir="ltr" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} required /></Field>
          <Field label={t("products.compare")} htmlFor="pr-compare"><input id="pr-compare" type="number" min="0" step="0.01" className="tj-input" dir="ltr" value={form.compare_at_price} onChange={(e) => setForm((f) => ({ ...f, compare_at_price: e.target.value }))} /></Field>
          <Field label={t("products.statusLabel")} htmlFor="pr-status">
            <select id="pr-status" className="tj-select" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}><option value="draft">{t("products.draft")}</option><option value="active">{t("products.active")}</option></select>
          </Field>
          <Field label={t("products.imageUrl")} htmlFor="pr-image">
            <label htmlFor="pr-image" className="tj-btn w-full !justify-start"><ImagePlus size={16} aria-hidden="true" /><span className="truncate">{file ? file.name : t("common.choose")}</span></label>
            <input id="pr-image" type="file" accept="image/*,video/mp4,video/webm" className="tj-sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="أو رابط صورة / فيديو" htmlFor="pr-media-url">
            <div className="flex gap-2">
              <input id="pr-media-url" className="tj-input min-w-0 flex-1" dir="ltr" placeholder="https://.../image.jpg أو .mp4" value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} />
              <select className="tj-select !w-24" aria-label="نوع الوسائط" value={mediaKind} onChange={(e) => setMediaKind(e.target.value)}>
                <option value="auto">تلقائي</option><option value="image">صورة</option><option value="video">فيديو</option>
              </select>
            </div>
          </Field>
          {editing ? (
            <div className="sm:col-span-2">
              <h3 className="mb-2 text-sm font-bold">وسائط المنتج</h3>
              {mediaList.length === 0 ? <p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>لا توجد وسائط بعد.</p> : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {mediaList.map((m) => (
                    <div key={m.id} className="tj-panel relative overflow-hidden p-2">
                      {m.kind === "video" ? <video src={m.url} className="h-24 w-full rounded-lg object-cover" muted playsInline preload="metadata" /> : <img src={m.url} alt={m.alt} className="h-24 w-full rounded-lg object-cover" />}
                      <div className="mt-1 flex items-center justify-between gap-1"><Badge>{m.kind === "video" ? "فيديو" : "صورة"}</Badge><Button size="sm" variant="ghost" icon={Trash2} onClick={() => void deleteMedia(m.id)} aria-label={t("common.delete")} /></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
          <div className="sm:col-span-2"><Field label={t("products.description")} htmlFor="pr-desc"><textarea id="pr-desc" className="tj-textarea" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} /></Field></div>

          {(!editing || editing.kind === "variable") && (
            <div className="sm:col-span-2">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-bold">{t("products.variants")}</h3>{!editing && form.kind === "variable" ? <Button size="sm" icon={Plus} onClick={() => setVariants((v) => [...v, { name: "", sku: "", price_override: "", stock_quantity: "0" }])}>{t("products.addVariant")}</Button> : null}</div>
              <div className="space-y-2">
                {variants.map((v, i) => (
                  <div key={i} className="tj-panel grid gap-2 p-3 sm:grid-cols-4">
                    <input className="tj-input" placeholder={t("products.variantTitle")} aria-label={t("products.variantTitle")} value={v.name} disabled={Boolean(editing)} onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                    <input className="tj-input" placeholder={t("products.variantSku")} aria-label={t("products.variantSku")} dir="ltr" value={v.sku} disabled={Boolean(editing)} onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, sku: e.target.value } : x))} />
                    <input className="tj-input" type="number" min="0" step="0.01" placeholder={t("products.variantPrice")} aria-label={t("products.variantPrice")} dir="ltr" value={v.price_override} onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, price_override: e.target.value } : x))} />
                    <input className="tj-input" type="number" min="0" placeholder={t("products.variantStock")} aria-label={t("products.variantStock")} dir="ltr" value={v.stock_quantity} onChange={(e) => setVariants((vs) => vs.map((x, j) => j === i ? { ...x, stock_quantity: e.target.value } : x))} />
                  </div>
                ))}
              </div>
              {form.kind === "variable" && !editing ? <p className="mt-2 text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("common.create")}: {t("products.variants")}</p> : null}
            </div>
          )}
          {err ? <p role="alert" className="text-sm font-medium sm:col-span-2" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete} title={t("common.delete")} body={deleting?.name} danger confirmLabel={t("common.delete")} loading={busy} />
    </>
  );
}

function CategoriesTab({ storeId, canWrite, toastPush }: { storeId: number; canWrite: boolean; toastPush: (k: "success" | "error" | "info", s: string) => void }) {
  const { t, fmtDate } = useI18n();
  const [items, setItems] = useState<Category[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = () => { setError(null); api<Category[]>(`/api/v1/stores/${storeId}/categories`).then(setItems).catch((e) => setError(errorMessage(e))); };
  useEffect(load, [storeId]);

  async function submit() {
    setBusy(true); setErr("");
    try {
      await api(`/api/v1/stores/${storeId}/categories`, { method: "POST", json: { name, parent: parent ? Number(parent) : null } });
      toastPush("success", t("common.created"));
      setOpen(false); setName(""); setParent(""); load();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <Card padded={false}>
        <div className="flex items-center justify-between gap-2 p-3 sm:p-4">
          <span className="text-sm font-semibold" style={{ color: "var(--tj-text-secondary)" }}>{items ? `${items.length}` : ""}</span>
          {canWrite ? <Button variant="primary" icon={Plus} onClick={() => { setName(""); setParent(""); setErr(""); setOpen(true); }}>{t("products.newCategory")}</Button> : null}
        </div>
        {error ? <ErrorState message={error} onRetry={load} /> : !items ? <SkeletonRows rows={4} cols={3} /> : items.length === 0 ? <EmptyState icon={Tag} title={t("products.noCategories")} /> : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("common.name")}</th><th>{t("products.slug")}</th><th>{t("products.categoryParent")}</th><th>{t("common.status")}</th><th>{t("common.date")}</th></tr></thead>
              <tbody>{items.map((c) => <tr key={c.id}><td className="font-semibold">{c.name}</td><td dir="ltr" className="text-xs">{c.slug}</td><td>{c.parent ? items.find((x) => x.id === c.parent)?.name ?? c.parent : "—"}</td><td><StatusBadge status={c.is_active ? "active" : "draft"} /></td><td>{fmtDate(c.created_at)}</td></tr>)}</tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title={t("products.newCategory")} size="sm" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={submit} disabled={!name.trim()}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("products.categoryName")} htmlFor="cat-name" required><input id="cat-name" className="tj-input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={t("products.categoryParent")} htmlFor="cat-parent"><select id="cat-parent" className="tj-select" value={parent} onChange={(e) => setParent(e.target.value)}><option value="">{t("common.none")}</option>{(items ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          {err ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        </div>
      </Modal>
    </>
  );
}

function CouponsTab({ storeId, canWrite, toastPush }: { storeId: number; canWrite: boolean; toastPush: (k: "success" | "error" | "info", s: string) => void }) {
  const { t, fmtMoney, fmtDate } = useI18n();
  const list = usePaged<Coupon>(`/api/v1/stores/${storeId}/coupons`, {}, [storeId]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: "", kind: "percent", value: "", min_purchase: "0", max_uses: "", per_customer_limit: "1", valid_until: "", is_active: true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    setBusy(true); setErr("");
    try {
      await api(`/api/v1/stores/${storeId}/coupons`, { method: "POST", json: { code: form.code, kind: form.kind, value: form.value, min_purchase: form.min_purchase || "0", max_uses: form.max_uses ? Number(form.max_uses) : null, per_customer_limit: Number(form.per_customer_limit) || 1, valid_until: form.valid_until ? new Date(form.valid_until).toISOString() : null, is_active: form.is_active } });
      toastPush("success", t("common.created"));
      setOpen(false); list.reload();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  async function toggle(c: Coupon) {
    try { await api(`/api/v1/stores/${storeId}/coupons/${c.id}`, { method: "PATCH", json: { is_active: !c.is_active } }); list.reload(); toastPush("success", t("common.updated")); }
    catch (e) { toastPush("error", errorMessage(e)); }
  }

  const empty = !list.loading && !list.error && list.items.length === 0;
  return (
    <>
      <Card padded={false}>
        <div className="flex items-center justify-between gap-2 p-3 sm:p-4">
          <span className="text-sm font-semibold" style={{ color: "var(--tj-text-secondary)" }}>{t("products.tab.coupons")}</span>
          {canWrite ? <Button variant="primary" icon={Plus} onClick={() => { setForm({ code: "", kind: "percent", value: "", min_purchase: "0", max_uses: "", per_customer_limit: "1", valid_until: "", is_active: true }); setErr(""); setOpen(true); }}>{t("products.newCoupon")}</Button> : null}
        </div>
        {list.loading ? <SkeletonRows rows={4} cols={4} /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : empty ? <EmptyState icon={Tag} title={t("products.noCoupons")} /> : (
          <>
            <TableWrap>
              <table className="tj-table">
                <thead><tr><th>{t("products.couponCode")}</th><th>{t("products.couponType")}</th><th>{t("products.couponValue")}</th><th>{t("products.couponMin")}</th><th>{t("products.couponMax")}</th><th>{t("products.couponExpires")}</th><th>{t("common.status")}</th></tr></thead>
                <tbody>
                  {list.items.map((c) => (
                    <tr key={c.id}>
                      <td className="font-bold" dir="ltr">{c.code}</td>
                      <td>{c.kind === "percent" ? t("products.couponPercent") : t("products.couponFixed")}</td>
                      <td className="tabular-nums">{c.kind === "percent" ? `${c.value}%` : fmtMoney(c.value)}</td>
                      <td className="tabular-nums">{fmtMoney(c.min_purchase)}</td>
                      <td>{c.max_uses ? t("products.used", { n: c.used_count, m: c.max_uses }) : t("products.unlimited")}</td>
                      <td>{c.valid_until ? fmtDate(c.valid_until) : "—"}</td>
                      <td>{canWrite ? <Toggle checked={c.is_active} onChange={() => toggle(c)} label={t("common.status")} /> : <StatusBadge status={c.is_active ? "active" : "draft"} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <LoadMoreButton hasNext={Boolean(list.next)} loading={list.loadingMore} onClick={list.loadMore} label={t("common.loadMore")} />
          </>
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title={t("products.newCoupon")} size="md" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={submit} disabled={!form.code || !form.value}>{t("common.save")}</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("products.couponCode")} htmlFor="cp-code" required><input id="cp-code" className="tj-input" dir="ltr" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} /></Field>
          <Field label={t("products.couponType")} htmlFor="cp-kind"><select id="cp-kind" className="tj-select" value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}><option value="percent">{t("products.couponPercent")}</option><option value="fixed">{t("products.couponFixed")}</option></select></Field>
          <Field label={t("products.couponValue")} htmlFor="cp-val" required><input id="cp-val" type="number" min="0" step="0.01" className="tj-input" dir="ltr" value={form.value} onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))} /></Field>
          <Field label={t("products.couponMin")} htmlFor="cp-min"><input id="cp-min" type="number" min="0" step="0.01" className="tj-input" dir="ltr" value={form.min_purchase} onChange={(e) => setForm((f) => ({ ...f, min_purchase: e.target.value }))} /></Field>
          <Field label={t("products.couponMax")} htmlFor="cp-max"><input id="cp-max" type="number" min="0" className="tj-input" dir="ltr" placeholder={t("products.unlimited")} value={form.max_uses} onChange={(e) => setForm((f) => ({ ...f, max_uses: e.target.value }))} /></Field>
          <Field label={t("products.couponExpires")} htmlFor="cp-exp"><input id="cp-exp" type="date" className="tj-input" dir="ltr" value={form.valid_until} onChange={(e) => setForm((f) => ({ ...f, valid_until: e.target.value }))} /></Field>
          <div className="flex items-center gap-3 sm:col-span-2"><Toggle checked={form.is_active} onChange={(v) => setForm((f) => ({ ...f, is_active: v }))} label={t("products.active")} /><span className="text-sm font-semibold">{t("products.active")}</span></div>
          {err ? <p role="alert" className="text-sm font-medium sm:col-span-2" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        </div>
      </Modal>
    </>
  );
}
