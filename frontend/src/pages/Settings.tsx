import { useCallback, useEffect, useState } from "react";
import { CreditCard, Monitor, Moon, Save, ShieldCheck, Sun, UserPlus, Users } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { usePaged } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { useTheme, type ThemeMode } from "../lib/theme";
import { useStore } from "../components/Shell";
import { Badge, Button, Card, CardTitle, EmptyState, ErrorState, Field, Modal, PageHeader, SkeletonRows, StatusBadge, TableWrap, Tabs, Toggle, useToast } from "../components/ui";

type Member = { id: number; user: { id: number; email: string; full_name: string }; role: string; is_active: boolean; created_at: string };
type Audit = { id: number; actor_email: string | null; action: string; object_type: string; object_id: string; reason: string; ip: string | null; created_at: string };
type Subscription = { id: number; plan: string; status: string; starts_at: string | null; ends_at: string | null; cancel_at_period_end: boolean };
type Plan = { code: string; name: string; price_monthly: string; limits: Record<string, number> };
type Billing = { subscription: Subscription | null; plans: Plan[]; usage: Record<string, number>; payment_instructions?: { method: string; note: string } };

const ROLES = ["owner", "manager", "order_staff", "inventory_staff", "finance", "viewer"];

export default function SettingsPage() {
  const { storeId, can } = useStore();
  const { t } = useI18n();
  const [tab, setTab] = useState("store");
  const tabs = [
    { id: "store", label: t("settings.tab.store") },
    { id: "members", label: t("settings.tab.members") },
    ...(can("audit.read") ? [{ id: "audit", label: t("settings.tab.audit") }] : []),
    ...(can("subscription.read") ? [{ id: "billing", label: t("settings.tab.billing") }] : []),
  ];
  return (
    <div>
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === "store" ? <StoreTab storeId={storeId} canWrite={can("store.update")} /> : tab === "members" ? <MembersTab storeId={storeId} canWrite={can("staff.invite")} /> : tab === "audit" ? <AuditTab storeId={storeId} /> : <BillingTab storeId={storeId} />}
    </div>
  );
}

function StoreTab({ storeId, canWrite }: { storeId: number; canWrite: boolean }) {
  const { store, reloadStore } = useStore();
  const { t } = useI18n();
  const { mode, setMode } = useTheme();
  const toast = useToast();
  const [form, setForm] = useState({ name: "", slug: "", email: "", phone: "", currency: "DZD", timezone: "Africa/Algiers" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (store) setForm((f) => ({ ...f, name: store.name ?? "", slug: store.slug ?? "", email: (store as any).email ?? "", phone: (store as any).phone ?? "", currency: store.currency ?? "DZD", timezone: (store as any).timezone ?? "Africa/Algiers" }));
  }, [store]);
  async function save() {
    setBusy(true); setErr("");
    try {
      await api(`/api/v1/stores/${storeId}`, { method: "PATCH", json: form });
      toast.push("success", t("common.saved")); reloadStore();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  const modes: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
    { id: "light", label: t("settings.themeLight"), icon: Sun },
    { id: "dark", label: t("settings.themeDark"), icon: Moon },
    { id: "system", label: t("settings.themeSystem"), icon: Monitor },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardTitle>{t("settings.tab.store")}</CardTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("settings.storeName")} htmlFor="st-name" required><input id="st-name" className="tj-input" value={form.name} disabled={!canWrite} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
          <Field label={t("settings.slug")} htmlFor="st-slug" hint="my-store"><input id="st-slug" dir="ltr" className="tj-input" value={form.slug} disabled={!canWrite} onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))} /></Field>
          <Field label={t("settings.email")} htmlFor="st-email"><input id="st-email" dir="ltr" type="email" className="tj-input" value={form.email} disabled={!canWrite} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></Field>
          <Field label={t("settings.phone")} htmlFor="st-phone"><input id="st-phone" dir="ltr" className="tj-input" value={form.phone} disabled={!canWrite} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></Field>
          <Field label={t("settings.currency")} htmlFor="st-currency"><input id="st-currency" dir="ltr" className="tj-input" value={form.currency} disabled={!canWrite} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))} /></Field>
          <Field label={t("settings.timezone")} htmlFor="st-tz"><input id="st-tz" dir="ltr" className="tj-input" value={form.timezone} disabled={!canWrite} onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))} /></Field>
        </div>
        {err ? <p role="alert" className="mt-3 text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        {canWrite ? <div className="mt-4 flex justify-end"><Button variant="primary" icon={Save} loading={busy} onClick={save} disabled={!form.name}>{t("common.save")}</Button></div> : null}
      </Card>
      <div className="space-y-4">
        <Card>
          <CardTitle>{t("common.theme")}</CardTitle>
          <div className="grid gap-2">
            {modes.map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button key={m.id} type="button" onClick={() => setMode(m.id)} aria-pressed={active} className="tj-tap flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold" style={{ background: active ? "var(--tj-accent-soft)" : "var(--tj-surface)", color: active ? "var(--tj-accent)" : "var(--tj-text)", border: `1px solid ${active ? "var(--tj-accent)" : "var(--tj-border)"}` }}>
                  <span className="flex items-center gap-2"><Icon size={16} aria-hidden="true" />{m.label}</span>
                  {active ? <Badge tone="info">{t("settings.current")}</Badge> : null}
                </button>
              );
            })}
          </div>
        </Card>
        <Card>
          <CardTitle>{t("settings.storeSummary")}</CardTitle>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-2"><dt style={{ color: "var(--tj-text-secondary)" }}>{t("settings.slug")}</dt><dd dir="ltr" className="font-mono text-xs">{store?.slug}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: "var(--tj-text-secondary)" }}>ID</dt><dd dir="ltr" className="tabular-nums">{store?.id}</dd></div>
          </dl>
        </Card>
      </div>
    </div>
  );
}

function MembersTab({ storeId, canWrite }: { storeId: number; canWrite: boolean }) {
  const { t, fmtDate } = useI18n();
  const toast = useToast();
  const [rows, setRows] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api<Member[]>(`/api/v1/stores/${storeId}/members`).then(setRows).catch((e) => setError(errorMessage(e)));
  }, [storeId]);
  useEffect(load, [load]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: "", role: "viewer" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function invite() {
    setBusy(true); setErr("");
    try {
      await api(`/api/v1/stores/${storeId}/members`, { method: "POST", json: form });
      toast.push("success", t("settings.memberAdded")); setOpen(false); setForm({ email: "", role: "viewer" }); load();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  async function update(m: Member, patch: { role?: string; is_active?: boolean }) {
    try { await api(`/api/v1/stores/${storeId}/members/${m.id}`, { method: "PATCH", json: patch }); load(); } catch (e) { toast.push("error", errorMessage(e)); load(); }
  }
  async function remove(m: Member) {
    try { await api(`/api/v1/stores/${storeId}/members/${m.id}`, { method: "DELETE" }); toast.push("success", t("common.deleted")); load(); } catch (e) { toast.push("error", errorMessage(e)); }
  }
  return (
    <>
      <Card padded={false}>
        <div className="flex items-center justify-between gap-2 p-3 sm:p-4">
          <CardTitle>{t("settings.members")}</CardTitle>
          {canWrite ? <Button variant="primary" icon={UserPlus} onClick={() => { setErr(""); setOpen(true); }}>{t("settings.invite")}</Button> : null}
        </div>
        {error ? <ErrorState message={error} onRetry={load} /> : !rows ? <SkeletonRows rows={3} cols={4} /> : rows.length === 0 ? <EmptyState icon={Users} title={t("settings.noMembers")} body={t("common.emptyBody")} /> : (
          <TableWrap>
            <table className="tj-table">
              <thead><tr><th>{t("common.name")}</th><th>{t("common.email")}</th><th>{t("settings.role")}</th><th>{t("common.status")}</th><th>{t("common.date")}</th><th>{t("common.actions")}</th></tr></thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td className="font-semibold">{m.user.full_name || "—"}</td>
                    <td dir="ltr" className="text-xs">{m.user.email}</td>
                    <td>{canWrite ? <select className="tj-select !h-9 !w-auto !py-1 text-xs" value={m.role} onChange={(e) => update(m, { role: e.target.value })} aria-label={t("settings.role")}>{ROLES.map((r) => <option key={r} value={r}>{t(`settings.role.${r}`)}</option>)}</select> : <Badge>{t(`settings.role.${m.role}`)}</Badge>}</td>
                    <td>{canWrite ? <Toggle checked={m.is_active} onChange={(v) => update(m, { is_active: v })} label={t("common.status")} /> : <Badge tone={m.is_active ? "success" : "neutral"}>{m.is_active ? t("integrations.active") : t("integrations.inactive")}</Badge>}</td>
                    <td>{fmtDate(m.created_at)}</td>
                    <td>{canWrite ? <Button size="sm" variant="ghost" onClick={() => remove(m)}>{t("common.delete")}</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title={t("settings.invite")} size="sm" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={busy} onClick={invite} disabled={!form.email}>{t("settings.sendInvite")}</Button></>}>
        <div className="space-y-4">
          <Field label={t("common.email")} htmlFor="mem-email" required hint={t("settings.inviteHint")}><input id="mem-email" dir="ltr" type="email" className="tj-input" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></Field>
          <Field label={t("settings.role")} htmlFor="mem-role"><select id="mem-role" className="tj-select" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>{ROLES.filter((r) => r !== "owner").map((r) => <option key={r} value={r}>{t(`settings.role.${r}`)}</option>)}</select></Field>
          {err ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{err}</p> : null}
        </div>
      </Modal>
    </>
  );
}

function AuditTab({ storeId }: { storeId: number }) {
  const { t, fmtDate } = useI18n();
  const paged = usePaged<Audit>(`/api/v1/stores/${storeId}/audit`, { page_size: "25" }, [storeId]);
  return (
    <Card padded={false}>
      <div className="p-3 sm:p-4"><CardTitle>{t("settings.audit")}</CardTitle></div>
      {paged.error ? <ErrorState message={paged.error} onRetry={paged.reload} /> : paged.loading && paged.items.length === 0 ? <SkeletonRows rows={5} cols={4} /> : paged.items.length === 0 ? <EmptyState icon={ShieldCheck} title={t("settings.noAudit")} body={t("common.emptyBody")} /> : (
        <TableWrap>
          <table className="tj-table">
            <thead><tr><th>{t("settings.action")}</th><th>{t("settings.actor")}</th><th>{t("settings.entity")}</th><th>{t("common.date")}</th></tr></thead>
            <tbody>
              {paged.items.map((a) => (
                <tr key={a.id}>
                  <td><span dir="ltr" className="font-mono text-xs font-semibold">{a.action}</span>{a.reason ? <div className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{a.reason}</div> : null}</td>
                  <td dir="ltr" className="text-xs">{a.actor_email || "—"}</td>
                  <td dir="ltr" className="text-xs">{a.object_type}{a.object_id ? ` #${a.object_id}` : ""}</td>
                  <td>{fmtDate(a.created_at, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {paged.next ? <div className="p-3"><Button onClick={paged.loadMore} loading={paged.loadingMore}>{t("common.loadMore")}</Button></div> : null}
    </Card>
  );
}

function BillingTab({ storeId }: { storeId: number }) {
  const { t, fmtMoney, fmtDate } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setError(null);
    api<Billing>(`/api/v1/billing/subscription`).then(setData).catch((e: any) => setError(e?.status === 404 ? null : errorMessage(e)));
  }, [storeId]);
  useEffect(load, [load]);
  async function redeem() {
    setBusy(true);
    try { await api(`/api/v1/billing/redeem-code`, { method: "POST", json: { code: code.trim() } }); toast.push("success", t("settings.codeRedeemed")); setCode(""); load(); } catch (e) { toast.push("error", errorMessage(e)); } finally { setBusy(false); }
  }
  const sub = data?.subscription;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardTitle>{t("settings.billing")}</CardTitle>
        {error ? <ErrorState message={error} onRetry={load} /> : !data ? <SkeletonRows rows={3} cols={3} /> : (
          <>
            {sub ? (
              <div className="mb-4 grid gap-3 sm:grid-cols-3">
                <div className="tj-panel p-3"><p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("settings.plan")}</p><p className="mt-1 text-lg font-bold">{data.plans.find((p) => p.code === sub.plan)?.name ?? sub.plan}</p></div>
                <div className="tj-panel p-3"><p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("settings.planStatus")}</p><div className="mt-1"><StatusBadge status={sub.status} /></div></div>
                <div className="tj-panel p-3"><p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("settings.endsAt")}</p><p className="mt-1 text-sm font-semibold">{fmtDate(sub.ends_at)}</p></div>
              </div>
            ) : <p className="mb-4 text-sm" style={{ color: "var(--tj-text-secondary)" }}>{t("settings.noBilling")}</p>}
            {data.usage ? (
              <div className="mb-4">
                <h3 className="mb-2 text-sm font-bold">{t("settings.usage")}</h3>
                <div className="grid gap-2 sm:grid-cols-4">
                  {Object.entries(data.usage).map(([k, v]) => <div key={k} className="tj-panel p-3"><p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t(`settings.usage.${k}`)}</p><p className="mt-1 text-xl font-extrabold tabular-nums">{v}</p></div>)}
                </div>
              </div>
            ) : null}
            {data.payment_instructions ? (
              <div className="rounded-xl p-3 text-sm" style={{ background: "var(--tj-surface)", border: "1px solid var(--tj-border)" }}>
                <p className="font-semibold">{data.payment_instructions.method}</p>
                <p className="mt-1 text-xs" style={{ color: "var(--tj-text-secondary)" }}>{data.payment_instructions.note}</p>
              </div>
            ) : null}
          </>
        )}
      </Card>
      <div className="space-y-4">
        <Card>
          <CardTitle>{t("settings.redeemCode")}</CardTitle>
          <Field label={t("settings.activationCode")} htmlFor="bil-code">
            <div className="flex gap-2">
              <input id="bil-code" dir="ltr" className="tj-input font-mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" />
              <Button variant="primary" icon={CreditCard} loading={busy} onClick={redeem} disabled={!code.trim()}>{t("settings.redeem")}</Button>
            </div>
          </Field>
        </Card>
        {data?.plans?.length ? (
          <Card>
            <CardTitle>{t("settings.plans")}</CardTitle>
            <ul className="space-y-2">
              {data.plans.map((p) => (
                <li key={p.code} className="tj-panel flex items-center justify-between p-3 text-sm">
                  <span className="font-semibold">{p.name}</span>
                  <span className="tabular-nums" style={{ color: "var(--tj-text-secondary)" }}>{fmtMoney(p.price_monthly)} / {t("settings.month")}</span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
