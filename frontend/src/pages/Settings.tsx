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
type Plan = { code: string; name: string; price_monthly: string; limits: Record<string, number | boolean> };
type PaymentRequest = { id: number; plan: string; plan_name: string; duration_months: number; reference: string; amount: string; status: string; rejection_reason: string; created_at: string };
type Billing = { subscription: Subscription | null; plans: Plan[]; usage: Record<string, number>; entitlements?: { plan?: string | null; limits: Record<string, number | boolean> }; payment_instructions?: { method: string; note: string } };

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
  const [tracking, setTracking] = useState({ meta: "", tiktok: "", ga4: "" });
  const [sheets, setSheets] = useState({ enabled: false, webhook_url: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (store) {
      setForm((f) => ({ ...f, name: store.name ?? "", slug: store.slug ?? "", email: (store as any).email ?? "", phone: (store as any).phone ?? "", currency: store.currency ?? "DZD", timezone: (store as any).timezone ?? "Africa/Algiers" }));
      const tr = ((store as any).settings?.tracking ?? {}) as { meta_pixel?: { id?: string }; tiktok_pixel?: { id?: string }; ga4?: { measurement_id?: string; id?: string } };
      setTracking({ meta: tr.meta_pixel?.id ?? "", tiktok: tr.tiktok_pixel?.id ?? "", ga4: tr.ga4?.measurement_id ?? tr.ga4?.id ?? "" });
      const gs = ((store as any).settings?.google_sheets ?? {}) as { enabled?: boolean; webhook_url?: string };
      setSheets({ enabled: Boolean(gs.enabled), webhook_url: gs.webhook_url ?? "" });
    }
  }, [store]);
  async function save() {
    setBusy(true); setErr("");
    try {
      const currentSettings = ((store as any)?.settings ?? {}) as Record<string, unknown>;
      const nextTracking: Record<string, unknown> = {};
      if (tracking.meta.trim()) nextTracking.meta_pixel = { id: tracking.meta.trim() };
      if (tracking.tiktok.trim()) nextTracking.tiktok_pixel = { id: tracking.tiktok.trim() };
      if (tracking.ga4.trim()) nextTracking.ga4 = { measurement_id: tracking.ga4.trim() };
      const nextSheets = { enabled: sheets.enabled, webhook_url: sheets.webhook_url.trim() };
      await api(`/api/v1/stores/${storeId}`, { method: "PATCH", json: { ...form, settings: { ...currentSettings, tracking: nextTracking, google_sheets: nextSheets } } });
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
        <div className="mt-4 border-t pt-4" style={{ borderColor: "var(--tj-border)" }}>
          <p className="mb-2 text-sm font-bold">البكسلات الافتراضية للمتجر (Meta / TikTok / GA4)</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Meta Pixel ID" htmlFor="st-meta"><input id="st-meta" dir="ltr" className="tj-input font-mono" value={tracking.meta} disabled={!canWrite} onChange={(e) => setTracking((v) => ({ ...v, meta: e.target.value }))} /></Field>
            <Field label="TikTok Pixel ID" htmlFor="st-tt"><input id="st-tt" dir="ltr" className="tj-input font-mono" value={tracking.tiktok} disabled={!canWrite} onChange={(e) => setTracking((v) => ({ ...v, tiktok: e.target.value }))} /></Field>
            <Field label="GA4 Measurement ID" htmlFor="st-ga4"><input id="st-ga4" dir="ltr" className="tj-input font-mono" value={tracking.ga4} disabled={!canWrite} onChange={(e) => setTracking((v) => ({ ...v, ga4: e.target.value }))} /></Field>
          </div>
        </div>
        <div className="mt-4 border-t pt-4" style={{ borderColor: "var(--tj-border)" }}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-bold">تصدير كل الطلبات إلى Google Sheets</p>
            <Toggle checked={sheets.enabled} onChange={(v) => setSheets((s) => ({ ...s, enabled: v }))} label="تفعيل Google Sheets" />
          </div>
          <Field label="رابط Webhook (Google Apps Script أو Make/Zapier)" htmlFor="st-sheets" hint="تُرسل طلبات المتجر العام والطلبات اليدوية إلى هذا الرابط.">
            <input id="st-sheets" dir="ltr" className="tj-input font-mono" value={sheets.webhook_url} disabled={!canWrite || !sheets.enabled} onChange={(e) => setSheets((s) => ({ ...s, webhook_url: e.target.value }))} placeholder="https://script.google.com/macros/s/.../exec" />
          </Field>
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
  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [upgradePlan, setUpgradePlan] = useState<Plan | null>(null);
  const [form, setForm] = useState({ months: "1", reference: "", amount: "" });
  const [receipt, setReceipt] = useState<File | null>(null);
  const [reqErr, setReqErr] = useState("");
  const [reqBusy, setReqBusy] = useState(false);
  const load = useCallback(() => {
    setError(null);
    api<Billing>(`/api/v1/billing/subscription`).then(setData).catch((e: any) => setError(e?.status === 404 ? null : errorMessage(e)));
    api<PaymentRequest[]>(`/api/v1/billing/payment-requests`).then(setRequests).catch(() => setRequests([]));
  }, [storeId]);
  useEffect(load, [load]);
  async function redeem() {
    setBusy(true);
    try { await api(`/api/v1/billing/redeem-code`, { method: "POST", json: { code: code.trim() } }); toast.push("success", t("settings.codeRedeemed")); setCode(""); load(); } catch (e) { toast.push("error", errorMessage(e)); } finally { setBusy(false); }
  }
  function openUpgrade(plan: Plan) {
    setUpgradePlan(plan);
    setForm({ months: "1", reference: "", amount: String(Number(plan.price_monthly)) });
    setReceipt(null); setReqErr("");
  }
  async function submitRequest() {
    if (!upgradePlan) return;
    setReqBusy(true); setReqErr("");
    try {
      const fd = new FormData();
      fd.append("plan_code", upgradePlan.code);
      fd.append("duration_months", "1");
      fd.append("reference", form.reference.trim());
      fd.append("amount", form.amount.trim());
      if (receipt) fd.append("receipt", receipt);
      await api(`/api/v1/billing/payment-requests`, { method: "POST", form: fd });
      toast.push("success", t("settings.requestSubmitted"));
      setUpgradePlan(null); load();
    } catch (e) { setReqErr(errorMessage(e)); } finally { setReqBusy(false); }
  }
  const sub = data?.subscription;
  const limits = data?.entitlements?.limits ?? {};
  const usageKeys = ["stores", "funnels", "orders_monthly", "staff", "products"];
  const currentPlan = data?.plans.find((p) => p.code === (sub?.plan ?? data?.entitlements?.plan));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="min-w-0 lg:col-span-2">
        <CardTitle>{t("settings.billing")}</CardTitle>
        {error ? <ErrorState message={error} onRetry={load} /> : !data ? <SkeletonRows rows={3} cols={3} /> : (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <div className="tj-panel min-w-0 p-3"><p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("settings.plan")}</p><p className="mt-1 truncate text-lg font-bold">{sub ? (currentPlan?.name ?? sub.plan) : t("settings.noPlanName")}</p></div>
              <div className="tj-panel min-w-0 p-3"><p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("settings.planStatus")}</p><div className="mt-1"><StatusBadge status={sub ? sub.status : "active"} label={t(`settings.requestStatus.${sub ? sub.status : "active"}`)} /></div></div>
              <div className="tj-panel min-w-0 p-3"><p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>{t("settings.endsAt")}</p><p className="mt-1 text-sm font-semibold">{sub?.ends_at ? fmtDate(sub.ends_at) : "—"}</p></div>
            </div>
            {data.usage ? (
              <div className="mb-4">
                <h3 className="mb-2 text-sm font-bold">{t("settings.usage")}</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {usageKeys.filter((k) => k in data.usage).map((k) => {
                    const used = data.usage[k] ?? 0;
                    const rawLimit = limits[k];
                    const max = typeof rawLimit === "number" ? rawLimit : null;
                    const pct = max && max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
                    const full = max !== null && used >= max;
                    return (
                      <div key={k} className="tj-panel min-w-0 p-3">
                        <div className="flex items-center justify-between gap-2 text-xs" style={{ color: "var(--tj-text-muted)" }}>
                          <span>{t(`settings.usage.${k}`)}</span>
                          <span className="tabular-nums font-semibold" style={{ color: full ? "var(--tj-danger)" : "var(--tj-text-secondary)" }}>{max !== null ? `${used} / ${max}` : used}</span>
                        </div>
                        <p className="mt-1 text-xl font-extrabold tabular-nums">{used}</p>
                        {max !== null ? (
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--tj-border)" }} aria-hidden="true">
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: full ? "var(--tj-danger)" : "var(--tj-accent)" }} />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {data.payment_instructions ? (
              <div className="rounded-xl p-3 text-sm" style={{ background: "var(--tj-surface)", border: "1px solid var(--tj-border)" }}>
                <p className="font-semibold">{t("settings.bankTransfer")}</p>
                <p className="mt-1 text-xs" style={{ color: "var(--tj-text-secondary)" }}>{t("settings.bankTransferNote")}</p>
              </div>
            ) : null}
          </>
        )}
      </Card>
      <div className="min-w-0 space-y-4">
        <Card>
          <CardTitle>{t("settings.redeemCode")}</CardTitle>
          <Field label={t("settings.activationCode")} htmlFor="bil-code">
            <div className="flex gap-2">
              <input id="bil-code" dir="ltr" className="tj-input min-w-0 font-mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" />
              <Button variant="primary" icon={CreditCard} loading={busy} onClick={redeem} disabled={!code.trim()}>{t("settings.redeem")}</Button>
            </div>
          </Field>
        </Card>
        {data?.plans?.length ? (
          <Card>
            <CardTitle>{t("settings.plans")}</CardTitle>
            <ul className="space-y-2">
              {data.plans.map((p) => {
                const isCurrent = sub?.plan === p.code;
                return (
                  <li key={p.code} className="tj-panel p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{p.name}</span>
                      <span className="tabular-nums" style={{ color: "var(--tj-text-secondary)" }}>{fmtMoney(p.price_monthly)} / {t("settings.month")}</span>
                    </div>
                    <ul className="mt-2 space-y-1 text-xs" style={{ color: "var(--tj-text-secondary)" }}>
                      {(["stores", "funnels", "orders_monthly"] as const).map((k) => typeof p.limits[k] === "number" ? (
                        <li key={k} className="flex justify-between gap-2"><span>{t(`settings.usage.${k}`)}</span><span className="tabular-nums font-semibold">{String(p.limits[k])}</span></li>
                      ) : null)}
                    </ul>
                    <Button className="mt-3 w-full" size="sm" variant={isCurrent ? "ghost" : "primary"} disabled={isCurrent} onClick={() => openUpgrade(p)}>{isCurrent ? t("settings.currentPlan") : t("settings.upgrade")}</Button>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : null}
        {requests.length ? (
          <Card>
            <CardTitle>{t("settings.paymentRequests")}</CardTitle>
            <ul className="space-y-2">
              {requests.slice(0, 10).map((r) => (
                <li key={r.id} className="tj-panel min-w-0 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{r.plan_name || r.plan} · {r.duration_months} {t("settings.month")}</span>
                    <StatusBadge status={r.status} label={t(`settings.requestStatus.${r.status}`)} />
                  </div>
                  <p dir="ltr" className="mt-1 truncate font-mono text-xs" style={{ color: "var(--tj-text-secondary)" }}>{r.reference}</p>
                  {r.status === "rejected" && r.rejection_reason ? <p className="mt-1 text-xs" style={{ color: "var(--tj-danger)" }}>{r.rejection_reason}</p> : null}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
      <Modal open={!!upgradePlan} onClose={() => setUpgradePlan(null)} title={t("settings.upgradeTitle")} size="sm" footer={<><Button onClick={() => setUpgradePlan(null)}>{t("common.cancel")}</Button><Button variant="primary" loading={reqBusy} onClick={submitRequest} disabled={!form.reference.trim() || Number(form.amount) <= 0}>{t("settings.submitRequest")}</Button></>}>
        {upgradePlan ? (
          <div className="space-y-4">
            <p className="text-sm" style={{ color: "var(--tj-text-secondary)" }}>{t("settings.upgradeFor")} <strong style={{ color: "var(--tj-text)" }}>{upgradePlan.name}</strong> · {fmtMoney(upgradePlan.price_monthly)} / {t("settings.month")}</p>
            <p className="text-xs" style={{ color: "var(--tj-text-muted)" }}>الفوترة شهرية فقط (شهر واحد).</p>
            <Field label={t("settings.amount")} htmlFor="upg-amount">
              <input id="upg-amount" dir="ltr" type="number" min="0" className="tj-input tabular-nums" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />
            </Field>
            <Field label={t("settings.reference")} htmlFor="upg-ref" required hint={t("settings.referenceHint")}>
              <input id="upg-ref" dir="ltr" className="tj-input font-mono" value={form.reference} onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))} placeholder="BaridiMob / CCP ref" />
            </Field>
            <Field label={t("settings.receipt")} htmlFor="upg-receipt" hint={t("settings.receiptHint")}>
              <input id="upg-receipt" type="file" accept="image/png,image/jpeg,image/gif,application/pdf" className="tj-input" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />
            </Field>
            {reqErr ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{reqErr}</p> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
