import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { communeName, loadCommunes, loadWilayas, type Commune, type Wilaya } from "../lib/geo";
import { Button, Field, Modal } from "./ui";

type ProductHit = { id: number; name: string; price: string };
type ItemRow = { key: number; product_id: string; name: string; unit_price: string; quantity: string };

let nextKey = 1;
const newItem = (): ItemRow => ({ key: nextKey++, product_id: "", name: "", unit_price: "", quantity: "1" });

export default function ManualOrderModal({ open, onClose, onCreated, storeId }: { open: boolean; onClose: () => void; onCreated: (order: { id: number; number: string }) => void; storeId: number }) {
  const { t, fmtMoney, locale } = useI18n();
  const [products, setProducts] = useState<ProductHit[]>([]);
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [communes, setCommunes] = useState<Commune[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [wilaya, setWilaya] = useState("");
  const [commune, setCommune] = useState("");
  const [address, setAddress] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState("home");
  const [shipping, setShipping] = useState("");
  const [discount, setDiscount] = useState("");
  const [note, setNote] = useState("");
  const [items, setItems] = useState<ItemRow[]>([newItem()]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    loadWilayas().then(setWilayas).catch(() => undefined);
    loadCommunes().then(setCommunes).catch(() => undefined);
    api<{ results: ProductHit[] } | ProductHit[]>(`/api/v1/stores/${storeId}/products?page_size=100`)
      .then((d) => setProducts(Array.isArray(d) ? d : d.results ?? []))
      .catch(() => undefined);
  }, [open, storeId]);

  const communeOptions = useMemo(() => communes.filter((c) => c.wilaya_code === wilaya), [communes, wilaya]);
  const subtotal = items.reduce((sum, it) => sum + (Number(it.unit_price) || 0) * (Number(it.quantity) || 0), 0);
  const total = Math.max(0, subtotal + (Number(shipping) || 0) - (Number(discount) || 0));

  function reset() {
    setCustomerName(""); setPhone(""); setEmail(""); setWilaya(""); setCommune(""); setAddress("");
    setDeliveryMethod("home"); setShipping(""); setDiscount(""); setNote(""); setItems([newItem()]); setError("");
  }

  function updateItem(key: number, patch: Partial<ItemRow>) {
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function submit() {
    setError("");
    if (customerName.trim().length < 2) { setError("اسم العميل مطلوب."); return; }
    if (phone.trim().length < 9) { setError("رقم هاتف صحيح مطلوب."); return; }
    if (!wilaya) { setError("اختر الولاية."); return; }
    if (deliveryMethod === "home" && address.trim().length < 5) { setError("العنوان مطلوب للتوصيل إلى المنزل."); return; }
    if (items.some((it) => !it.name.trim() && !it.product_id)) { setError("اختر منتجاً أو أدخل اسم منتج لكل سطر."); return; }
    if (items.some((it) => Number(it.quantity) < 1)) { setError("الكمية يجب أن تكون 1 على الأقل."); return; }
    setBusy(true);
    try {
      const order = await api<{ id: number; number: string }>(`/api/v1/stores/${storeId}/orders`, {
        method: "POST",
        json: {
          customer_name: customerName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          wilaya_code: wilaya,
          commune_code: commune,
          address: address.trim(),
          delivery_method: deliveryMethod,
          customer_note: note.trim(),
          shipping_total: shipping || "0",
          discount_total: discount || "0",
          items: items.map((it) => ({
            product_id: it.product_id ? Number(it.product_id) : undefined,
            name: it.name.trim() || undefined,
            unit_price: it.unit_price || undefined,
            quantity: Number(it.quantity) || 1,
          })),
        },
      });
      reset();
      onCreated(order);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="إضافة طلب يدوي"
      size="lg"
      footer={<><Button onClick={onClose}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={submit}>حفظ الطلب</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("common.name")} htmlFor="mo-name" required>
          <input id="mo-name" className="tj-input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label={t("common.phone")} htmlFor="mo-phone" required>
          <input id="mo-phone" className="tj-input" dir="ltr" inputMode="tel" placeholder="05XXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="البريد الإلكتروني (اختياري)" htmlFor="mo-email">
          <input id="mo-email" type="email" className="tj-input" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="نوع التوصيل" htmlFor="mo-delivery">
          <select id="mo-delivery" className="tj-select" value={deliveryMethod} onChange={(e) => setDeliveryMethod(e.target.value)}>
            <option value="home">توصيل للمنزل</option>
            <option value="stopdesk">مكتب التوصيل (Stopdesk)</option>
          </select>
        </Field>
        <Field label={t("common.wilaya")} htmlFor="mo-wilaya" required>
          <select id="mo-wilaya" className="tj-select" value={wilaya} onChange={(e) => { setWilaya(e.target.value); setCommune(""); }}>
            <option value="">{t("common.choose")}</option>
            {wilayas.map((w) => <option key={w.code} value={w.code}>{w.code} — {locale === "ar" ? w.name_ar : locale === "fr" ? w.name_fr : w.name_en}</option>)}
          </select>
        </Field>
        <Field label={t("common.commune")} htmlFor="mo-commune">
          <select id="mo-commune" className="tj-select" value={commune} onChange={(e) => setCommune(e.target.value)} disabled={!wilaya}>
            <option value="">{t("common.choose")}</option>
            {communeOptions.map((c) => <option key={c.code} value={c.code}>{communeName(c.code, locale) || c.code}</option>)}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("common.address")} htmlFor="mo-address" required={deliveryMethod === "home"}>
            <input id="mo-address" className="tj-input" value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
        </div>

        <div className="sm:col-span-2">
          <Field label={t("orders.items")} required>
            <div className="space-y-2">
              {items.map((it, index) => (
                <div key={it.key} className="tj-panel grid grid-cols-12 gap-2 p-2">
                  <select
                    className="tj-select col-span-12 sm:col-span-5"
                    aria-label={`منتج السطر ${index + 1}`}
                    value={it.product_id}
                    onChange={(e) => {
                      const p = products.find((x) => String(x.id) === e.target.value);
                      updateItem(it.key, { product_id: e.target.value, name: p?.name ?? "", unit_price: p?.price ?? it.unit_price });
                    }}
                  >
                    <option value="">منتج مخصص…</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {fmtMoney(p.price)}</option>)}
                  </select>
                  <input className="tj-input col-span-6 sm:col-span-3" placeholder="اسم المنتج" aria-label={`اسم المنتج ${index + 1}`} value={it.name} disabled={Boolean(it.product_id)} onChange={(e) => updateItem(it.key, { name: e.target.value })} />
                  <input className="tj-input col-span-3 sm:col-span-2" type="number" min={0} step="0.01" placeholder="السعر" aria-label={`السعر ${index + 1}`} value={it.unit_price} disabled={Boolean(it.product_id)} onChange={(e) => updateItem(it.key, { unit_price: e.target.value })} />
                  <input className="tj-input col-span-2 sm:col-span-1" type="number" min={1} aria-label={`الكمية ${index + 1}`} value={it.quantity} onChange={(e) => updateItem(it.key, { quantity: e.target.value })} />
                  <button type="button" className="tj-icon-btn col-span-1" aria-label="حذف السطر" disabled={items.length === 1} onClick={() => setItems((rows) => rows.filter((r) => r.key !== it.key))}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
              <Button size="sm" icon={Plus} onClick={() => setItems((rows) => [...rows, newItem()])}>إضافة منتج</Button>
            </div>
          </Field>
        </div>

        <Field label="تكلفة الشحن (دج)" htmlFor="mo-shipping">
          <input id="mo-shipping" type="number" min={0} step="0.01" className="tj-input" value={shipping} onChange={(e) => setShipping(e.target.value)} />
        </Field>
        <Field label="الخصم (دج)" htmlFor="mo-discount">
          <input id="mo-discount" type="number" min={0} step="0.01" className="tj-input" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("common.notes")} htmlFor="mo-note">
            <input id="mo-note" className="tj-input" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </div>

      <div className="tj-panel mt-4 flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        <span style={{ color: "var(--tj-text-secondary)" }}>المجموع الفرعي: <span className="font-bold tabular-nums">{fmtMoney(subtotal)}</span></span>
        <span>الإجمالي (COD): <span className="text-lg font-extrabold tabular-nums" style={{ color: "var(--tj-accent)" }}>{fmtMoney(total)}</span></span>
      </div>
      {error ? <p role="alert" className="mt-3 text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{error}</p> : null}
    </Modal>
  );
}
