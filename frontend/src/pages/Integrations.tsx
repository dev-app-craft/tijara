import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, KeyRound, Play, Plus, RefreshCw, Trash2, Webhook } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAsync, usePaged } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useStore } from "../components/Shell";
import { Badge, Button, Card, CardTitle, EmptyState, ErrorState, Field, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, Tabs, Toggle, useToast } from "../components/ui";

type Endpoint = { id: number; url: string; events: string[]; is_active: boolean; secret_set: boolean; created_at: string; updated_at: string };
type Delivery = { id: number; endpoint: number; event_uid: string; event_type: string; status: string; attempts: number; max_attempts: number; last_status: number | null; last_error: string; response_code: number | null; delivered_at: string | null; created_at: string };
type Integration = { id: number; provider: string; public_id: string; is_active: boolean; settings: Record<string, unknown>; server_secret_set: boolean; updated_at: string };
type Connection = { id: number; name: string; level: string; scopes: string[]; is_active: boolean; rate_limit_per_minute: number; created_at?: string };
type Approval = { id: number; connection: number; tool: string; arguments_preview: string; status: string; created_at: string };

const PROVIDERS: { code: string; label: string; serverSide: boolean; hint: string }[] = [
  { code: "ga4", label: "Google Analytics 4", serverSide: true, hint: "G-XXXXXXXXXX" },
  { code: "gtm", label: "Google Tag Manager", serverSide: false, hint: "GTM-XXXXXXX" },
  { code: "meta_pixel", label: "Meta Pixel", serverSide: false, hint: "000000000000000" },
  { code: "meta_capi", label: "Meta Conversions API", serverSide: true, hint: "Pixel ID" },
  { code: "tiktok_pixel", label: "TikTok Pixel", serverSide: false, hint: "CXXXXXXXXXXXXXXXXXXX" },
  { code: "tiktok_events", label: "TikTok Events API", serverSide: true, hint: "Pixel ID" },
  { code: "snapchat_pixel", label: "Snapchat Pixel", serverSide: false, hint: "xxxxxxxx-xxxx-xxxx" },
];

const EVENTS = ["order.created", "order.confirmed", "order.shipped", "order.delivered", "order.cancelled", "return.requested", "return.completed", "payment.approved", "shipment.updated"];

export default function IntegrationsPage() {
  const { storeId, can } = useStore();
  const { t } = useI18n();
  const [tab, setTab] = useState("webhooks");
  return (
    <div>
      <PageHeader title={t("integrations.title")} subtitle={t("integrations.subtitle")} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "webhooks", label: t("integrations.tab.webhooks") },
          { id: "tracking", label: t("integrations.tab.tracking") },
          { id: "api", label: t("integrations.tab.api") },
        ]}
      />
      {tab === "webhooks" ? <WebhooksTab storeId={storeId} canWrite={can("webhooks.write")} /> : tab === "tracking" ? <TrackingTab storeId={storeId} canWrite={can("marketing.write")} /> : <ApiTab storeId={storeId} canManage={can("mcp.manage")} />}
    </div>
  );
}

function WebhooksTab({ storeId, canWrite }: { storeId: number; canWrite: boolean }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [endpoints, setEndpoints] = useState<Endpoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api<Endpoint[]>(`/api/v1/stores/${storeId}/webhooks`).then(setEndpoints).catch((e) => setError(errorMessage(e)));
  }, [storeId]);
  useEffect(load, [load]);
  const deliveries = usePaged<Delivery>(`/api/v1/stores/${storeId}/webhooks/deliveries`, { page_size: "15" }, [storeId]);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ url: "", secret: "", events: [] as string[], is_active: true });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true); setErr("");
    try {
      await api(`/api/v1/stores/${storeId}/webhooks`, { method: "POST", json: form });
      toast.push("success", t("common.created")); setOpen(false); load();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  async function toggle(ep: Endpoint) {
    try { await api(`/api/v1/stores/${storeId}/webhooks/${ep.id}`, { method: "PATCH", json: { is_active: !ep.is_active } }); load(); } catch (e) { toast.push("error", errorMessage(e)); }
  }
  async function remove(ep: Endpoint) {
    try { await api(`/api/v1/stores/${storeId}/webhooks/${ep.id}`, { method: "DELETE" }); toast.push("success", t("common.deleted")); load(); } catch (e) { toast.push("error", errorMessage(e)); }
  }
  async function retry(d: Delivery) {
    try { await api(`/api/v1/stores/${storeId}/webhooks/deliveries/${d.id}/retry`, { method: "POST", json: {} }); toast.push("success", t("integrations.retried")); deliveries.reload(); } catch (e) { toast.push("error", errorMessage(e)); }
  }

  return (
    <>
      <Card className="mb-4" padded={false}>
        <div className="flex items-center justify-between gap-2 p-3 sm:p-4">
          <CardTitle>{t("integrations.tab.webhooks")}</CardTitle>
          {canWrite ? <Button variant="primary" icon={Plus} onClick={() => { setForm({ url: "", secret: "", events: [], is_active: true }); setErr(""); setOpen(true); }}>{t("integrations.newEndpoint")}</Button> : null}
        </div>
        {error ? <ErrorState message={error} onRetry={load} /> : !endpoints ? <SkeletonRows rows={3} cols={4} /> : endpoints.length === 0 ? <EmptyState icon={Webhook} title={t("integrations.noEndpoints")} body={t("integrations.webhookHint")} /> : (
          <ul className="divide-y" style={{ borderColor: "var(--tj-border)" }}>
            {endpoints.map((ep) => (
              <li key={ep.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                <div className="min-w-0">
                  <p dir="ltr" className="truncate text-sm font-semibold" style={{ color: "var(--tj-text)" }}>{ep.url}</p>
                  <div className="mt-1 flex flex-wrap gap-1">{ep.events.slice(0, 5).map((ev) => <Badge key={ev}>{ev}</Badge>)}{ep.events.length > 5 ? <Badge>+{ep.events.length - 5}</Badge> : null}</div>
                  <p className="mt-1 text-xs" style={{ color: "var(--tj-text-muted)" }}>{ep.secret_set ? t("integrations.secretSet") : t("integrations.secretNotSet")} · {fmtDate(ep.created_at)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={ep.is_active ? "success" : "neutral"}>{ep.is_active ? t("integrations.active") : t("integrations.inactive")}</Badge>
                  {canWrite ? <Toggle checked={ep.is_active} onChange={() => toggle(ep)} label={t("integrations.active")} /> : null}
                  {canWrite ? <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove(ep)} aria-label={t("common.delete")} /> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card padded={false}>
        <div className="flex items-center justify-between p-3 sm:p-4">
          <CardTitle>{t("integrations.deliveries")}</CardTitle>
          <Button size="sm" variant="ghost" icon={RefreshCw} onClick={deliveries.reload} aria-label={t("common.retry")} />
        </div>
        {deliveries.error ? <ErrorState message={deliveries.error} onRetry={deliveries.reload} /> : deliveries.loading && deliveries.items.length === 0 ? <SkeletonRows rows={3} cols={5} /> : deliveries.items.length === 0 ? <EmptyState icon={Webhook} title={t("integrations.noDeliveries")} body={t("common.emptyBody")} /> : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("integrations.event")}</th><th>{t("common.status")}</th><th>{t("integrations.attempts")}</th><th>{t("integrations.response")}</th><th>{t("common.date")}</th><th>{t("common.actions")}</th></tr></thead>
              <tbody>
                {deliveries.items.map((d) => (
                  <tr key={d.id}>
                    <td><div className="font-semibold" dir="ltr">{d.event_type}</div><div className="text-xs" style={{ color: "var(--tj-text-muted)" }} dir="ltr">{d.event_uid}</div></td>
                    <td><StatusBadge status={d.status} /></td>
                    <td className="tabular-nums">{d.attempts}/{d.max_attempts}</td>
                    <td dir="ltr" className="text-xs">{d.response_code ?? "—"}{d.last_error ? <div style={{ color: "var(--tj-danger)" }}>{d.last_error.slice(0, 60)}</div> : null}</td>
                    <td>{fmtDate(d.created_at, true)}</td>
                    <td>{canWrite && (d.status === "failed" || d.status === "dead_letter") ? <Button size="sm" variant="ghost" icon={Play} onClick={() => retry(d)}>{t("integrations.retry")}</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        {deliveries.next ? <div className="p-3"><Button onClick={deliveries.loadMore} loading={deliveries.loadingMore}>{t("common.loadMore")}</Button></div> : null}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={t("integrations.newEndpoint")} footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={create} disabled={!form.url || form.secret.length < 16 || form.events.length === 0}>{t("common.save")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("integrations.url")} htmlFor="wh-url" required hint={<span dir="ltr" className="inline-block break-all">https://example.com/webhooks/tijara</span>}><input id="wh-url" dir="ltr" className="tj-input" value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} /></Field>
          <Field label={t("integrations.secret")} htmlFor="wh-secret" required hint={t("integrations.secretHint")}><input id="wh-secret" dir="ltr" type="password" autoComplete="new-password" className="tj-input" value={form.secret} onChange={(e) => setForm((f) => ({ ...f, secret: e.target.value }))} /></Field>
          <fieldset>
            <legend className="tj-label">{t("integrations.events")}</legend>
            <div className="flex flex-wrap gap-2">
              {EVENTS.map((ev) => {
                const on = form.events.includes(ev);
                return <button key={ev} type="button" dir="ltr" onClick={() => setForm((f) => ({ ...f, events: on ? f.events.filter((x) => x !== ev) : [...f.events, ev] }))} className="tj-tap rounded-full px-3 py-1.5 text-xs font-semibold" style={{ background: on ? "var(--tj-accent)" : "var(--tj-surface)", color: on ? "var(--tj-on-accent)" : "var(--tj-text-secondary)", border: "1px solid var(--tj-border)" }}>{ev}</button>;
              })}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-sm"><Toggle checked={form.is_active} onChange={(v) => setForm((f) => ({ ...f, is_active: v }))} label={t("integrations.active")} />{t("integrations.active")}</label>
          {err ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        </div>
      </Modal>
    </>
  );
}

function TrackingTab({ storeId, canWrite }: { storeId: number; canWrite: boolean }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const list = useAsync(() => api<Integration[]>(`/api/v1/stores/${storeId}/marketing/integrations`), [storeId]);
  const byProvider = new Map((list.data ?? []).map((i) => [i.provider, i]));
  const [edit, setEdit] = useState<{ provider: (typeof PROVIDERS)[number]; public_id: string; server_secret: string; is_active: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save() {
    if (!edit) return;
    setBusy(true); setErr("");
    try {
      await api(`/api/v1/stores/${storeId}/marketing/integrations/${edit.provider.code}`, { method: "PUT", json: { public_id: edit.public_id, ...(edit.server_secret ? { server_secret: edit.server_secret } : {}), is_active: edit.is_active } });
      toast.push("success", t("common.saved")); setEdit(null); list.reload();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <>
      {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : (
        <div className="tj-stagger grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {PROVIDERS.map((p) => {
            const cur = byProvider.get(p.code);
            return (
              <Card key={p.code} className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold" style={{ color: "var(--tj-text)" }}>{p.label}</h3>
                    <p dir="ltr" className="mt-0.5 text-xs" style={{ color: "var(--tj-text-muted)" }}>{p.code}</p>
                  </div>
                  <Badge tone={cur?.is_active ? "success" : "neutral"}>{cur?.is_active ? t("integrations.connected") : t("integrations.disconnected")}</Badge>
                </div>
                <div className="text-sm" style={{ color: "var(--tj-text-secondary)" }}>
                  {cur ? <><div dir="ltr" className="truncate font-mono text-xs">{cur.public_id}</div>{cur.server_secret_set ? <div className="mt-1 inline-flex items-center gap-1 text-xs"><CheckCircle2 size={13} aria-hidden="true" />{t("integrations.serverSecretSet")}</div> : null}<div className="mt-1 text-xs">{fmtDate(cur.updated_at)}</div></> : <span className="text-xs">{t("integrations.notConfigured")}</span>}
                </div>
                {canWrite ? <Button size="sm" icon={Plus} onClick={() => { setEdit({ provider: p, public_id: cur?.public_id ?? "", server_secret: "", is_active: cur?.is_active ?? true }); setErr(""); }}>{cur ? t("common.edit") : t("integrations.connect")}</Button> : null}
              </Card>
            );
          })}
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.provider.label ?? ""} size="sm" footer={<><Button onClick={() => setEdit(null)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={save} disabled={!edit?.public_id}>{t("common.save")}</Button></>}>
        {edit ? (
          <div className="space-y-4">
            <Field label={t("integrations.pixelId")} htmlFor="tr-public" required hint={edit.provider.hint}><input id="tr-public" dir="ltr" className="tj-input" value={edit.public_id} onChange={(e) => setEdit({ ...edit, public_id: e.target.value })} /></Field>
            {edit.provider.serverSide ? <Field label={t("integrations.accessToken")} htmlFor="tr-secret" hint={t("integrations.secretKeepHint")}><input id="tr-secret" dir="ltr" type="password" autoComplete="new-password" className="tj-input" value={edit.server_secret} onChange={(e) => setEdit({ ...edit, server_secret: e.target.value })} /></Field> : null}
            <label className="flex items-center gap-2 text-sm"><Toggle checked={edit.is_active} onChange={(v) => setEdit({ ...edit, is_active: v })} label={t("integrations.active")} />{t("integrations.active")}</label>
            {err ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}

function ApiTab({ storeId, canManage }: { storeId: number; canManage: boolean }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const load = useCallback(() => {
    setError(null);
    api<Connection[]>(`/api/v1/stores/${storeId}/mcp/connections`).then(setConnections).catch((e) => setError(errorMessage(e)));
    api<Approval[]>(`/api/v1/stores/${storeId}/mcp/approvals?status=pending`).then((r) => setApprovals(Array.isArray(r) ? r : [])).catch(() => setApprovals([]));
  }, [storeId]);
  useEffect(load, [load]);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const [created, setCreated] = useState<{ name: string; token?: string } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function createConn() {
    setBusy(true);
    try {
      const r = await api<Connection & { token?: string }>(`/api/v1/stores/${storeId}/mcp/connections`, { method: "POST", json: { name: name || "MCP client", level: "read_only", scopes: [] } });
      setCreated({ name: r.name, token: r.token }); setName(""); load();
    } catch (e) { toast.push("error", errorMessage(e)); } finally { setBusy(false); }
  }
  async function revoke(c: Connection) {
    try { await api(`/api/v1/stores/${storeId}/mcp/connections/${c.id}/revoke`, { method: "POST", json: {} }); toast.push("success", t("common.updated")); load(); } catch (e) { toast.push("error", errorMessage(e)); }
  }
  async function decide(a: Approval, ok: boolean) {
    try { await api(`/api/v1/stores/${storeId}/mcp/approvals/${a.id}/${ok ? "approve" : "reject"}`, { method: "POST", json: {} }); toast.push("success", t("common.updated")); load(); } catch (e) { toast.push("error", errorMessage(e)); }
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast.push("success", t("common.copied")); } catch { toast.push("error", t("common.copyFailed")); }
  }
  return (
    <div className="space-y-4">
      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
          <CardTitle>{t("integrations.apiTitle")}</CardTitle>
          <p className="mb-3 text-sm" style={{ color: "var(--tj-text-secondary)" }}>{t("integrations.apiBody")}</p>
          <div className="flex min-w-0 flex-wrap gap-2">
            <a className="tj-btn max-w-full min-w-0 whitespace-normal text-left" href="/api/schema/" target="_blank" rel="noreferrer" title={`${origin}/api/schema/`}><span dir="ltr" className="block min-w-0 break-all">{origin}/api/schema/</span></a>
            <a className="tj-btn tj-btn-ghost" href="/api/docs/" target="_blank" rel="noreferrer">{t("integrations.schemaLink")}</a>
          </div>
        </Card>
        <Card className="min-w-0 overflow-hidden">
          <CardTitle>{t("integrations.mcpTitle")}</CardTitle>
          <p className="mb-3 text-sm" style={{ color: "var(--tj-text-secondary)" }}>{t("integrations.mcpBody")}</p>
          <div className="flex min-w-0 items-center gap-2">
            <code dir="ltr" className="min-w-0 flex-1 break-all rounded-xl px-3 py-2 text-xs" style={{ background: "var(--tj-surface)", border: "1px solid var(--tj-border)" }}>{origin}/api/mcp/</code>
            <Button size="sm" variant="ghost" icon={Copy} onClick={() => copy(`${origin}/api/mcp/`)} aria-label={t("common.copy")} />
          </div>
        </Card>
      </div>

      <Card padded={false} className="w-full min-w-0 overflow-hidden">
        <div className="flex min-w-0 flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <CardTitle>{t("integrations.mcpConnections")}</CardTitle>
          {canManage ? <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row"><input className="tj-input min-w-0 flex-1 sm:w-56 sm:flex-none" placeholder={t("integrations.connectionName")} value={name} onChange={(e) => setName(e.target.value)} aria-label={t("integrations.connectionName")} /><Button variant="primary" icon={Plus} loading={busy} onClick={createConn} className="shrink-0 justify-center">{t("integrations.newConnection")}</Button></div> : null}
        </div>
        {created?.token ? (
          <div className="mx-3 mb-3 rounded-xl p-3 text-sm sm:mx-4" style={{ background: "var(--tj-success-soft)", color: "var(--tj-success)" }}>
            <p className="font-semibold">{t("integrations.tokenOnce")}</p>
            <div className="mt-2 flex items-center gap-2"><code dir="ltr" className="flex-1 truncate rounded-lg bg-white/60 px-2 py-1 text-xs text-black">{created.token}</code><Button size="sm" variant="ghost" icon={Copy} onClick={() => copy(created.token!)} aria-label={t("common.copy")} /></div>
          </div>
        ) : null}
        {error ? <ErrorState message={error} onRetry={load} /> : !connections ? <SkeletonRows rows={3} cols={4} /> : connections.length === 0 ? <EmptyState icon={KeyRound} title={t("integrations.noConnections")} body={t("integrations.noConnectionsBody")} /> : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("common.name")}</th><th>{t("integrations.level")}</th><th>{t("integrations.rateLimit")}</th><th>{t("common.status")}</th><th>{t("common.actions")}</th></tr></thead>
              <tbody>
                {connections.map((c) => (
                  <tr key={c.id}>
                    <td className="font-semibold">{c.name}<div className="text-xs font-normal" style={{ color: "var(--tj-text-muted)" }} dir="ltr">{c.scopes.join(", ") || "—"}</div></td>
                    <td><Badge>{c.level}</Badge></td>
                    <td className="tabular-nums">{c.rate_limit_per_minute}/min</td>
                    <td><Badge tone={c.is_active ? "success" : "danger"}>{c.is_active ? t("integrations.active") : t("integrations.revoked")}</Badge></td>
                    <td>{canManage && c.is_active ? <Button size="sm" variant="ghost" onClick={() => revoke(c)}>{t("integrations.revoke")}</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      <Card padded={false} className="w-full min-w-0 overflow-hidden">
        <div className="p-3 sm:p-4"><CardTitle>{t("integrations.pendingApprovals")}</CardTitle></div>
        {approvals.length === 0 ? <EmptyState icon={CheckCircle2} title={t("integrations.noApprovals")} body={t("common.emptyBody")} /> : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("integrations.tool")}</th><th>{t("integrations.arguments")}</th><th>{t("common.date")}</th><th>{t("common.actions")}</th></tr></thead>
              <tbody>
                {approvals.map((a) => (
                  <tr key={a.id}>
                    <td className="font-semibold" dir="ltr">{a.tool}</td>
                    <td dir="ltr" className="max-w-[320px] truncate text-xs">{a.arguments_preview}</td>
                    <td>{fmtDate(a.created_at, true)}</td>
                    <td>{canManage ? <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => decide(a, true)}>{t("crm.approve")}</Button><Button size="sm" variant="ghost" onClick={() => decide(a, false)}>{t("crm.reject")}</Button></div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
