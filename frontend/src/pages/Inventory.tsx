import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownUp, Boxes, Plus, Search, Warehouse } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { Badge, Button, Card, CardTitle, EmptyState, ErrorState, Field, Modal, PageHeader, SkeletonRows, TableWrap, Toggle, useToast } from "../components/ui";

type WarehouseRow = { id: number; name: string; is_pickup: boolean; is_active: boolean; created_at: string };
type StockRow = { id: number; warehouse: number; warehouse_name: string; variant: number; product_name: string; variant_name: string; quantity: number; reserved: number; available: number; updated_at: string };

export default function InventoryPage() {
  const { storeId, can } = useStore();
  const { t, fmtNumber, fmtDate } = useI18n();
  const toast = useToast();
  const canWrite = can("inventory.write");

  const [warehouses, setWarehouses] = useState<WarehouseRow[] | null>(null);
  const [warehousesError, setWarehousesError] = useState<string | null>(null);
  const [levels, setLevels] = useState<StockRow[] | null>(null);
  const [levelsError, setLevelsError] = useState<string | null>(null);
  const [whFilter, setWhFilter] = useState("all");
  const [q, setQ] = useState("");

  const loadWarehouses = useCallback(() => {
    setWarehousesError(null);
    api<WarehouseRow[]>(`/api/v1/stores/${storeId}/warehouses`).then(setWarehouses).catch((e) => setWarehousesError(errorMessage(e)));
  }, [storeId]);
  const loadLevels = useCallback(() => {
    setLevelsError(null);
    api<StockRow[]>(`/api/v1/stores/${storeId}/inventory${whFilter !== "all" ? `?warehouse=${whFilter}` : ""}`).then(setLevels).catch((e) => setLevelsError(errorMessage(e)));
  }, [storeId, whFilter]);
  useEffect(loadWarehouses, [loadWarehouses]);
  useEffect(loadLevels, [loadLevels]);

  const [whOpen, setWhOpen] = useState(false);
  const [whName, setWhName] = useState("");
  const [whPickup, setWhPickup] = useState(false);
  const [whErr, setWhErr] = useState("");
  const [busy, setBusy] = useState(false);

  const [adjust, setAdjust] = useState<StockRow | null>(null);
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  const [adjErr, setAdjErr] = useState("");

  const filtered = useMemo(() => {
    const list = levels ?? [];
    const needle = q.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((r) => `${r.product_name} ${r.variant_name}`.toLowerCase().includes(needle));
  }, [levels, q]);

  async function createWarehouse() {
    setBusy(true); setWhErr("");
    try {
      await api(`/api/v1/stores/${storeId}/warehouses`, { method: "POST", json: { name: whName, is_pickup: whPickup } });
      toast.push("success", t("common.created"));
      setWhOpen(false); setWhName(""); setWhPickup(false);
      loadWarehouses();
    } catch (e) { setWhErr(errorMessage(e)); } finally { setBusy(false); }
  }

  async function submitAdjust() {
    if (!adjust) return;
    setBusy(true); setAdjErr("");
    try {
      await api(`/api/v1/stores/${storeId}/warehouses/${adjust.warehouse}/adjust`, { method: "POST", json: { variant_id: adjust.variant, delta: Number(delta), note } });
      toast.push("success", t("common.updated"));
      setAdjust(null); setDelta(""); setNote("");
      loadLevels();
    } catch (e) { setAdjErr(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title={t("inventory.title")} subtitle={t("inventory.subtitle")} actions={canWrite ? <Button variant="primary" icon={Plus} onClick={() => { setWhName(""); setWhPickup(false); setWhErr(""); setWhOpen(true); }}>{t("inventory.newWarehouse")}</Button> : undefined} />

      <Card className="mb-5">
        <CardTitle>{t("inventory.warehouses")}</CardTitle>
        {warehousesError ? <ErrorState message={warehousesError} onRetry={loadWarehouses} /> : !warehouses ? <SkeletonRows rows={2} cols={3} /> : warehouses.length === 0 ? (
          <EmptyState icon={Warehouse} title={t("inventory.noWarehouses")} action={canWrite ? <Button variant="primary" icon={Plus} onClick={() => { setWhName(""); setWhPickup(false); setWhErr(""); setWhOpen(true); }}>{t("inventory.newWarehouse")}</Button> : undefined} />
        ) : (
          <div className="tj-stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {warehouses.map((w) => (
              <div key={w.id} className="tj-panel flex items-center justify-between gap-3 p-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}><Warehouse size={18} aria-hidden="true" /></span>
                  <div><div className="font-bold">{w.name}</div><div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{fmtDate(w.created_at)}</div></div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge w={w} />
                  {w.is_pickup ? <Badge tone="info">Pickup</Badge> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card padded={false}>
        <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:p-4">
          <div className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3" style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
            <input className="tj-input ps-10" placeholder={t("products.search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("common.search")} />
          </div>
          <select className="tj-select sm:w-52" value={whFilter} onChange={(e) => setWhFilter(e.target.value)} aria-label={t("inventory.warehouse")}>
            <option value="all">{t("inventory.warehouse")}: {t("common.all")}</option>
            {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
        {levelsError ? <ErrorState message={levelsError} onRetry={loadLevels} /> : !levels ? <SkeletonRows rows={5} cols={5} /> : levels.length === 0 ? (
          <EmptyState icon={Boxes} title={t("inventory.noLevels")} body={t("common.emptyBody")} />
        ) : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("inventory.product")}</th><th>{t("inventory.sku")}</th><th>{t("inventory.warehouse")}</th><th>{t("inventory.onHand")}</th><th>{t("inventory.reserved")}</th><th>{t("inventory.available")}</th><th>{t("common.actions")}</th></tr></thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold">{r.product_name}</td>
                    <td>{r.variant_name}</td>
                    <td>{r.warehouse_name}</td>
                    <td className="tabular-nums">{fmtNumber(r.quantity)}</td>
                    <td className="tabular-nums">{fmtNumber(r.reserved)}</td>
                    <td><Badge tone={r.available <= 0 ? "danger" : r.available <= 5 ? "warning" : "success"}>{fmtNumber(r.available)}</Badge></td>
                    <td>{canWrite ? <Button size="sm" icon={ArrowDownUp} onClick={() => { setAdjust(r); setDelta(""); setNote(""); setAdjErr(""); }}>{t("inventory.adjust")}</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      <Modal open={whOpen} onClose={() => setWhOpen(false)} title={t("inventory.newWarehouse")} size="sm" footer={<><Button onClick={() => setWhOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={createWarehouse} disabled={!whName.trim()}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("inventory.warehouseName")} htmlFor="wh-name" required><input id="wh-name" className="tj-input" value={whName} onChange={(e) => setWhName(e.target.value)} /></Field>
          <div className="flex items-center gap-3"><Toggle checked={whPickup} onChange={setWhPickup} label="Pickup" /><span className="text-sm font-semibold">Pickup point</span></div>
          {whErr ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{whErr}</p> : null}
        </div>
      </Modal>

      <Modal open={Boolean(adjust)} onClose={() => setAdjust(null)} title={t("inventory.adjust")} size="sm" footer={<><Button onClick={() => setAdjust(null)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={submitAdjust} disabled={!delta || Number.isNaN(Number(delta))}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <div className="tj-panel p-3 text-sm"><div className="font-bold">{adjust?.product_name}</div><div style={{ color: "var(--tj-text-secondary)" }}>{adjust?.variant_name} · {adjust?.warehouse_name}</div><div className="mt-1">{t("inventory.available")}: <strong className="tabular-nums">{adjust ? fmtNumber(adjust.available) : ""}</strong></div></div>
          <Field label={t("inventory.delta")} htmlFor="adj-delta" required><input id="adj-delta" type="number" step="1" className="tj-input" dir="ltr" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="-1 / +10" /></Field>
          <Field label={t("inventory.reason")} htmlFor="adj-note"><input id="adj-note" className="tj-input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {adjErr ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{adjErr}</p> : null}
        </div>
      </Modal>
    </div>
  );
}

function StatusBadge({ w }: { w: WarehouseRow }) {
  return w.is_active ? <span className="tj-badge tj-badge-success">Active</span> : <span className="tj-badge">Inactive</span>;
}
