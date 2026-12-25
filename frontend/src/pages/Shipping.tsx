import { useState } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck, KeyRound, ShieldAlert, ShieldX, Truck } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAsync, usePaged } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { loadWilayas, wilayaName, type Wilaya } from "../lib/geo";
import { Badge, Button, Card, CardTitle, EmptyState, ErrorState, Field, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, useToast } from "../components/ui";
import type { OrderRow } from "./Dashboard";

type Provider = { provider: string; name: string; verification_status: string; is_configured: boolean; is_default: boolean; supports_cancel: boolean; supports_webhook: boolean; mode?: string; credential_keys?: string[]; mock_allowed?: boolean };

const CREDENTIAL_FIELDS: Record<string, { key: string; label: string }[]> = {
  zr_express: [{ key: "tenant", label: "X-Tenant" }, { key: "api_key", label: "X-Api-Key" }],
  yalidine: [{ key: "api_id", label: "API ID" }, { key: "api_token", label: "API Token" }],
  ecotrack: [{ key: "domain", label: "Domaine" }, { key: "api_token", label: "API Token" }],
};

function providerFields(provider: string) {
  return CREDENTIAL_FIELDS[provider] ?? [{ key: "api_key", label: "API Key" }];
}

export default function ShippingPage() {
  const { storeId } = useStore();
  const { t, fmtMoney, fmtDate, locale } = useI18n();
  const providers = useAsync(() => api<Provider[]>(`/api/v1/stores/${storeId}/shipping/providers`), [storeId]);
  const inTransit = usePaged<OrderRow>(`/api/v1/stores/${storeId}/orders`, { status: "shipment_created", page_size: "10" }, [storeId]);
  const outForDelivery = usePaged<OrderRow>(`/api/v1/stores/${storeId}/orders`, { status: "out_for_delivery", page_size: "10" }, [storeId]);
  const wilayas = useAsync(() => loadWilayas(), []);
  const rows = [...inTransit.items, ...outForDelivery.items];
  const wList: Wilaya[] = wilayas.data ?? [];
  const loading = inTransit.loading || outForDelivery.loading;
  const toast = useToast();
  const [editing, setEditing] = useState<Provider | null>(null);
  const [credValues, setCredValues] = useState<Record<string, string>>({});
  const [masked, setMasked] = useState<Record<string, string>>({});
  const [mode, setMode] = useState("live");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState("");

  async function openConfig(p: Provider) {
    setEditing(p); setCredValues({}); setMasked({}); setMode(p.mode ?? "live"); setActive(p.is_configured); setSaveErr("");
    try {
      const existing = await api<{ credentials_masked: Record<string, string>; settings: Record<string, unknown>; is_active: boolean }>(`/api/v1/stores/${storeId}/shipping/integrations/${p.provider}`);
      setMasked(existing.credentials_masked ?? {});
      setMode(existing.settings?.mode === "mock" ? "mock" : "live");
      setActive(existing.is_active);
    } catch { /* not configured yet */ }
  }

  async function saveConfig() {
    if (!editing) return;
    setSaving(true); setSaveErr("");
    try {
      const credentials: Record<string, string> = {};
      for (const f of providerFields(editing.provider)) {
        const v = (credValues[f.key] ?? "").trim();
        if (v) credentials[f.key] = v;
      }
      await api(`/api/v1/stores/${storeId}/shipping/integrations/${editing.provider}`, {
        method: "PUT",
        json: { credentials, settings: { ...(mode === "mock" ? { mode: "mock" } : { mode: "live" }) }, is_active: active },
      });
      toast.push("success", t("common.saved"));
      setEditing(null);
      providers.reload();
    } catch (e) { setSaveErr(errorMessage(e)); } finally { setSaving(false); }
  }

  return (
    <div>
      <PageHeader title={t("shipping.title")} subtitle={t("shipping.subtitle")} actions={<Link to="../orders" className="tj-btn"><Truck size={16} aria-hidden="true" />{t("shipping.goOrders")}</Link>} />

      <Card className="mb-5">
        <CardTitle>{t("shipping.providers")}</CardTitle>
        {providers.loading ? <SkeletonRows rows={3} cols={3} /> : providers.error ? <ErrorState message={providers.error} onRetry={providers.reload} /> : (providers.data ?? []).length === 0 ? (
          <EmptyState icon={Truck} title={t("common.emptyTitle")} body={t("common.emptyBody")} />
        ) : (
          <div className="tj-stagger grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {(providers.data ?? []).map((p) => {
              const verified = p.verification_status === "VERIFIED_OFFICIAL";
              const blocked = p.verification_status.includes("BLOCKED") || p.verification_status.includes("UNVERIFIED");
              return (
                <div key={p.provider} className="tj-panel flex flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-base font-bold" style={{ color: "var(--tj-text)" }}>{p.name}</div>
                      <div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("shipping.code")}: {p.provider}</div>
                    </div>
                    {verified ? <span className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: "var(--tj-success-soft)", color: "var(--tj-success)" }}><BadgeCheck size={20} aria-hidden="true" /></span> : blocked ? <span className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: "var(--tj-warning-soft)", color: "var(--tj-warning)" }}><ShieldAlert size={20} aria-hidden="true" /></span> : <span className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: "var(--tj-danger-soft)", color: "var(--tj-danger)" }}><ShieldX size={20} aria-hidden="true" /></span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge status={p.verification_status} label={verified ? t("shipping.verified") : blocked ? t("shipping.blocked") : p.verification_status.replaceAll("_", " ").toLowerCase()} />
                    <Badge tone={p.is_configured ? "success" : "neutral"}>{p.is_configured ? t("integrations.connected") : t("integrations.disconnected")}</Badge>
                    {p.is_default ? <Badge tone="info">{t("shipping.default")}</Badge> : null}
                  </div>
                  {blocked ? <p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("shipping.disabledForCarrier")}</p> : null}
                  <dl className="grid grid-cols-2 gap-1 text-xs" style={{ color: "var(--tj-text-secondary)" }}>
                    <div>{t("shipping.supportsCod")}: <strong>{t("common.yes")}</strong></div>
                    <div>{t("shipping.supportsCancel")}: <strong>{p.supports_cancel ? t("common.yes") : t("common.no")}</strong></div>
                    <div>{t("shipping.supportsWebhooks")}: <strong>{p.supports_webhook ? t("common.yes") : t("common.no")}</strong></div>
                  </dl>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                    <Badge tone={p.mode === "mock" ? "warning" : "info"}>{p.mode === "mock" ? t("shipping.modeMock") : t("shipping.modeLive")}</Badge>
                    {p.provider !== "mock" ? <Button size="sm" icon={KeyRound} onClick={() => openConfig(p)}>{t("shipping.configure")}</Button> : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!providers.loading && !providers.error ? <p className="mt-4 text-xs" style={{ color: "var(--tj-text-muted)" }}>Yalidine / Ecotrack — {t("shipping.disabledForCarrier")}</p> : null}
      </Card>

      <Card padded={false}>
        <div className="p-4 pb-0 sm:p-5 sm:pb-0"><CardTitle>{t("shipping.shipments")}</CardTitle></div>
        {loading ? <SkeletonRows rows={4} cols={5} /> : inTransit.error || outForDelivery.error ? <ErrorState message={inTransit.error ?? outForDelivery.error ?? ""} onRetry={() => { inTransit.reload(); outForDelivery.reload(); }} /> : rows.length === 0 ? (
          <EmptyState icon={Truck} title={t("shipping.noShipments")} body={t("common.emptyBody")} action={<Link to="../orders" className="tj-btn tj-btn-primary">{t("shipping.goOrders")}</Link>} />
        ) : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("shipping.order")}</th><th>{t("orders.customer")}</th><th>{t("orders.wilaya")}</th><th>{t("shipping.fee")}</th><th>{t("common.date")}</th><th>{t("common.status")}</th></tr></thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id}>
                    <td><Link to={`../orders?order=${o.id}`} className="font-bold" style={{ color: "var(--tj-accent)" }} dir="ltr">#{o.number}</Link></td>
                    <td><div className="font-semibold">{o.customer_name}</div><div className="text-xs" dir="ltr" style={{ color: "var(--tj-text-muted)" }}>{o.phone}</div></td>
                    <td>{wilayaName(o.wilaya_code, locale, wList)}</td>
                    <td className="tabular-nums">{fmtMoney(o.shipping_total)}</td>
                    <td>{fmtDate(o.created_at)}</td>
                    <td><StatusBadge status={o.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        {!loading && rows.length > 0 && (inTransit.next || outForDelivery.next) ? (
          <div className="flex justify-center gap-2 p-4">
            {inTransit.next ? <Button loading={inTransit.loadingMore} onClick={inTransit.loadMore}>{t("common.loadMore")}</Button> : null}
            {outForDelivery.next ? <Button loading={outForDelivery.loadingMore} onClick={outForDelivery.loadMore}>{t("common.loadMore")}</Button> : null}
          </div>
        ) : null}
      </Card>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing ? t("shipping.editTitle", { name: editing.name }) : ""} size="sm" footer={<><Button onClick={() => setEditing(null)}>{t("common.cancel")}</Button><Button variant="primary" loading={saving} onClick={saveConfig}>{t("common.save")}</Button></>}>
        {editing ? (
          <div className="space-y-4">
            <Field label={t("shipping.modeSetting")} htmlFor="ship-mode">
              <select id="ship-mode" className="tj-select" value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="live">{t("shipping.modeLive")}</option>
                {editing.mock_allowed ? <option value="mock">{t("shipping.modeMock")}</option> : null}
              </select>
            </Field>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm">{t("shipping.activate")}</span>
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} aria-label={t("shipping.activate")} />
            </div>
            {providerFields(editing.provider).map((f) => (
              <Field key={f.key} label={f.label} htmlFor={`cred-${f.key}`} hint={masked[f.key] ? t("shipping.maskedHint", { v: masked[f.key] }) : t("shipping.emptyHint")}>
                <input id={`cred-${f.key}`} dir="ltr" className="tj-input font-mono" value={credValues[f.key] ?? ""} onChange={(e) => setCredValues((c) => ({ ...c, [f.key]: e.target.value }))} autoComplete="off" placeholder={masked[f.key] ?? ""} />
              </Field>
            ))}
            {saveErr ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{saveErr}</p> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
